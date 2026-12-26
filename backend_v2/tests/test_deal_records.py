"""A deal's save: its status default and log, its validation, its owner assignment, its SLA, its
delete cleanup and its contact rows (specs/SALES.md §3-§5, milestone 5).

Ported (REBUILD_PLAN S14) with expected answers unchanged from the Deal halves the Lead
milestone left: `backend/tests/test_status_lifecycle.py:72-76`, `:174-189`, `:208-212`;
`test_crm_behaviour.py:167-180`, `:487-491`; `test_owner_assignment.py:65-70`;
`test_doc_caches.py:277-295`; `test_sla_selection.py:89-93` (the Deal half);
`test_sla_timing.py:233-243`. Fixture changes only: `sales/0002`'s rows; `save(user=...)`.
"""

from datetime import datetime, time, timedelta
from unittest.mock import patch
from zoneinfo import ZoneInfo

import pytest

from activities.assignment import get_assigned_users
from sales.models import (
    CRMDeal,
    CRMDealStatus,
    CRMLead,
    CRMLeadStatus,
    CRMLostReason,
    CRMProducts,
    CRMStatusChangeLog,
)

pytestmark = pytest.mark.django_db


@pytest.fixture
def deal_statuses():
    return {key: CRMDealStatus.objects.get(pk=pk) for key, pk in (
        ("qualification", "Qualification"), ("won", "Won"), ("lost", "Lost"),
    )}


def _deal(user, **values):
    deal = CRMDeal(**values)
    deal.save(user=user)
    return deal


def _log(doc):
    return list(CRMStatusChangeLog.objects.filter(parenttype=doc.DOCTYPE, parent=str(doc.pk)).order_by("idx"))


# --- `test_status_lifecycle.py` --------------------------------------------------------------


def test_a_new_deal_defaults_to_Qualification(alice, deal_statuses):
    assert _deal(alice).status_id == "Qualification"


def test_deals_log_transitions_too(alice, deal_statuses):
    deal = _deal(alice, status=deal_statuses["qualification"])
    reloaded = CRMDeal.objects.get(pk=deal.pk)
    reloaded.status = deal_statuses["won"]
    reloaded.save(user=alice)
    rows = _log(reloaded)
    assert getattr(rows[0], "to") == "Won"
    assert getattr(rows[-1], "from") == "Won"


def test_a_deal_log_records_the_deal_status_type(alice, deal_statuses):
    assert _log(_deal(alice, status=deal_statuses["won"]))[0].from_type == "Won"


# --- `test_crm_behaviour.py` -----------------------------------------------------------------


def test_lost_deal_requires_a_reason(alice, deal_statuses):
    """`crm_deal.py:261`. Says "deal", not "lead"."""
    from core.exceptions import ValidationError

    with pytest.raises(ValidationError) as caught:
        _deal(alice, status=deal_statuses["lost"])
    assert caught.value.message == "Please specify a reason for losing the deal."


def test_lost_deal_with_other_requires_notes(alice, deal_statuses):
    """`crm_deal.py:263`."""
    from core.exceptions import ValidationError

    with pytest.raises(ValidationError) as caught:
        _deal(alice, status=deal_statuses["lost"], lost_reason=CRMLostReason.objects.get(pk="Other"))
    assert caught.value.message == "Please specify the reason for losing the deal."


def test_deal_gets_a_naming_series_pk(alice, deal_statuses):
    from datetime import timezone

    deal = _deal(alice, status=deal_statuses["qualification"])
    assert deal.name.startswith(f"CRM-DEAL-{datetime.now(timezone.utc).year}-")


# --- `test_owner_assignment.py:65-70` ---------------------------------------------------------


def test_a_new_deal_is_assigned_to_its_owner(alice, make_user, deal_statuses):
    owner = make_user("owner@example.com", first_name="Owner", roles=["Sales User"])
    deal = _deal(alice, deal_owner=owner, status=deal_statuses["qualification"])
    assert get_assigned_users(deal.DOCTYPE, deal.pk) == [owner.name]


# --- `test_doc_caches.py:277-295` -------------------------------------------------------------


def test_a_deals_rows_are_untouched_when_a_lead_of_the_same_id_goes(alice, deal_statuses):
    """`parenttype` matters: the same `parent` string can belong to either doctype."""
    deal = _deal(alice, deal_owner=alice, status=deal_statuses["qualification"])
    lead = CRMLead(first_name="Ada", lead_owner=alice, status=CRMLeadStatus.objects.get(pk="New"))
    lead.save(user=alice)
    for parenttype, parent in (("CRM Deal", deal.pk), ("CRM Lead", lead.pk)):
        CRMProducts(parenttype=parenttype, parent=str(parent), idx=1, product_name="Widget", rate=10).save(user=alice)
    lead.delete()
    assert CRMProducts.objects.filter(parenttype="CRM Deal", parent=str(deal.pk)).exists()


# --- the SLA: `test_sla_selection.py:89-93`, `test_sla_timing.py:233-243` ----------------------


def test_new_deals_default_communication_status_to_open(alice, deal_statuses):
    assert _deal(alice, status=deal_statuses["qualification"], first_name="Deal").communication_status_id == "Open"


def test_deal_uses_the_same_sla_engine(alice, administrator, deal_statuses, settings):
    from sla.models import CRMServiceDay, CRMServiceLevelAgreement, CRMServiceLevelPriority

    settings.TIME_ZONE = "Asia/Kolkata"
    ist, utc = ZoneInfo("Asia/Kolkata"), ZoneInfo("UTC")
    sla = CRMServiceLevelAgreement(sla_name="CRM Deal SLA", apply_on="CRM Deal", enabled=True, default=True)
    sla.save(user=administrator)
    CRMServiceLevelPriority(parent_sla=sla, priority_id="Open", default_priority=True, first_response_time=3600).save(user=administrator)
    for index, workday in enumerate(("Monday", "Tuesday", "Wednesday", "Thursday", "Friday"), start=1):
        CRMServiceDay(parent_sla=sla, workday=workday, start_time=time(9), end_time=time(17), idx=index).save(user=administrator)

    created = datetime(2026, 10, 14, 10, tzinfo=ist).astimezone(utc)
    with patch("sla.engine.timezone.now", return_value=created):
        deal = _deal(alice, status=deal_statuses["qualification"], first_name="Ada")
    assert deal.response_by == created + timedelta(hours=1)
    assert deal.sla_status == "First Response Due"
