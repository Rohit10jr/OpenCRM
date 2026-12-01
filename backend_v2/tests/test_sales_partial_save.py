"""A Lead's or Deal's partial save (`update_fields`) runs what the old one runs (Codex R-44 on
SALES milestone 5; old `core_sales.py:684-705`, `:1008-1042`).

The old saves always validate, write the status change log when the status moved, and sync
the owner; only the helpers that read the save's kwargs skip on a partial save: the `Open`
default and the SLA selection (`set_sla_before_validation`), the transaction, the SLA engine
(`apply_sla`), Deal's exchange rate (`update_exchange_rate`) and the Assignment Rules
(`run_assignment_rules`). New tests: no old test pins the partial path for Lead or Deal.
"""

from unittest.mock import patch

import pytest

from activities.assignment import get_assigned_users
from core.exceptions import ValidationError
from sales.models import CRMDeal, CRMDealStatus, CRMLead, CRMLeadStatus, CRMStatusChangeLog

pytestmark = pytest.mark.django_db


def _lead(user, **values):
    lead = CRMLead(status=CRMLeadStatus.objects.get(pk="New"), first_name="Ada", **values)
    lead.save(user=user)
    return CRMLead.objects.get(pk=lead.pk)


def _deal(user, **values):
    deal = CRMDeal(status=CRMDealStatus.objects.get(pk="Qualification"), **values)
    deal.save(user=user)
    return CRMDeal.objects.get(pk=deal.pk)


def test_a_partial_save_still_validates(alice):
    lead = _lead(alice)
    lead.status = CRMLeadStatus.objects.get(pk="Junk")
    with pytest.raises(ValidationError) as caught:
        lead.save(user=alice, update_fields=["status"])
    assert caught.value.message == "Please specify a reason for losing the lead."


def test_a_partial_status_change_is_logged(alice):
    lead = _lead(alice)
    lead.status = CRMLeadStatus.objects.get(pk="Contacted")
    lead.save(user=alice, update_fields=["status"])
    rows = CRMStatusChangeLog.objects.filter(parent=lead.pk).order_by("idx")
    assert [getattr(row, "from") for row in rows] == ["New", "Contacted"]


def test_a_partial_owner_change_assigns_the_new_owner(alice, bob):
    lead = _lead(alice, lead_owner=alice)
    lead.lead_owner = bob
    lead.save(user=alice, update_fields=["lead_owner"])
    assert bob.name in get_assigned_users("CRM Lead", lead.pk)


def test_a_partial_save_runs_no_assignment_rule_and_no_sla(alice):
    lead = _lead(alice)
    with patch("activities.engine.run_after_save") as rules, patch("sla.engine.apply_sla") as sla:
        lead.first_name = "Augusta"
        lead.save(user=alice, update_fields=["first_name"])
    rules.assert_not_called()
    sla.assert_not_called()


def test_a_full_save_runs_both(alice):
    lead = _lead(alice)
    with patch("activities.engine.run_after_save") as rules, patch("sla.engine.apply_sla") as sla:
        lead.first_name = "Augusta"
        lead.save(user=alice)
    rules.assert_called_once()
    sla.assert_called_once()


def test_a_deals_partial_save_keeps_its_exchange_rate(alice, monkeypatch):
    deal = _deal(alice, currency="USD")
    calls = []
    monkeypatch.setattr(CRMDeal, "update_exchange_rate", lambda self, user: calls.append(user))
    deal.next_step = "Call"
    deal.save(user=alice, update_fields=["next_step"])
    assert calls == []
    deal.save(user=alice)
    assert calls == [alice]


def test_a_deals_partial_save_still_resolves_its_primary_contact(alice):
    """`set_primary_email_mobile_no` runs on every update (old `:1019-1021`): with no contacts
    the details are cleared, even on a partial save that does not write them."""
    deal = _deal(alice)
    deal.email = "stale@acme.com"
    deal.save(user=alice, update_fields=["next_step"])
    assert deal.email == ""
