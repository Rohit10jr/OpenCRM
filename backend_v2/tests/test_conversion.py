"""Converting a lead into a deal: the service (specs/SALES.md §3, milestone 7).

Ported (REBUILD_PLAN S14) from `backend/tests/test_conversion.py:28-315` (all 22 tests);
expected answers unchanged. Fixture changes only:

- the statuses New, Qualified and Qualification are the rows the migrations write (`get`,
  not `create`), so the `statuses` fixture no longer needs `administrator`;
- `objects.create` inside `session_user(x)` becomes `Model(...).save(user=x)`, child rows
  included; a Contact given rows is reloaded and saved again so its mirror columns follow;
- `convert_to_deal(lead)` becomes `convert_to_deal(lead, user=alice)` (S16);
- `lead.assign_agent(name)` takes the acting user: `by=alice.name`;
- the SLA test saves its agreement and priority as `administrator` (the old one wrote them
  outside any session), so it takes that fixture;
- imports move to `sales`, `contacts`, `sla`, `activities` and `core`; the monkeypatched
  module is `sales.conversion`.
"""

import pytest

from contacts.models import Contact, ContactEmail, ContactPhone, CRMOrganization
from core.exceptions import ValidationError
from sales.conversion import contact_exists, convert_to_deal
from sales.models import (
    CRMContacts,
    CRMDeal,
    CRMDealStatus,
    CRMLead,
    CRMLeadStatus,
    CRMStatusChangeLog,
)
from sla.models import CRMServiceLevelAgreement, CRMServiceLevelPriority

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def statuses():
    return {
        "new": CRMLeadStatus.objects.get(pk="New"),
        "qualified": CRMLeadStatus.objects.get(pk="Qualified"),
        "deal": CRMDealStatus.objects.get(pk="Qualification"),
    }


@pytest.fixture
def lead(alice, statuses):
    lead = CRMLead(
        first_name="Ada",
        last_name="Lovelace",
        email="ada@example.com",
        mobile_no="555-0100",
        organization="Acme Corp",
        website="acme.example",
        job_title="CTO",
        lead_owner=alice,
        status=statuses["new"],
    )
    lead.save(user=alice)
    return lead


def _contact(user, emails=(), phones=(), **values):
    """A Contact with its email rows (`(email_id, is_primary)`) and phone rows, saved again
    once the rows exist so `email_id` / `mobile_no` follow them."""
    contact = Contact(**values)
    contact.save(user=user)
    for email_id, is_primary in emails:
        ContactEmail(parent_contact=contact, email_id=email_id, is_primary=is_primary).save(user=user)
    for phone in phones:
        ContactPhone(parent_contact=contact, phone=phone).save(user=user)
    contact.refresh_from_db()
    contact.save(user=user)
    return contact


# --- the happy path ---------------------------------------------------------------


def test_conversion_creates_a_deal(alice, lead):
    deal = convert_to_deal(lead, user=alice)

    assert isinstance(deal, CRMDeal)
    assert deal.lead_id == lead.pk


def test_the_lead_is_marked_converted_and_qualified(alice, lead):
    convert_to_deal(lead, user=alice)

    lead.refresh_from_db()
    assert lead.converted is True
    assert lead.status_id == "Qualified"


def test_a_contact_is_created_from_the_lead(alice, lead):
    convert_to_deal(lead, user=alice)

    contact = Contact.objects.get(first_name="Ada", last_name="Lovelace")
    assert contact.email_id == "ada@example.com"
    assert ContactPhone.objects.filter(parent_contact=contact, phone="555-0100").exists()


def test_an_organization_is_created_from_the_lead(alice, lead):
    deal = convert_to_deal(lead, user=alice)

    org = CRMOrganization.objects.get(pk="Acme Corp")
    assert org.website == "acme.example"
    assert deal.organization_id == "Acme Corp"


def test_the_contact_is_linked_to_the_deal_as_primary(alice, lead):
    deal = convert_to_deal(lead, user=alice)

    row = CRMContacts.objects.get(parent_deal=deal)
    assert row.is_primary is True
    deal.refresh_from_db()
    assert deal.email == "ada@example.com"


# --- field mapping -----------------------------------------------------------------


def test_lead_owner_becomes_deal_owner(alice, lead):
    """The one renamed field - ``LEAD_DEAL_FIELD_MAP`` (``crm_lead.py:18``)."""
    deal = convert_to_deal(lead, user=alice)

    assert deal.deal_owner_id == alice.name


def test_ordinary_fields_carry_over(alice, lead):
    deal = convert_to_deal(lead, user=alice)

    assert deal.first_name == "Ada"
    assert deal.last_name == "Lovelace"
    assert deal.job_title == "CTO"
    assert deal.website == "acme.example"


def test_restricted_fields_do_not_carry_over(alice, lead):
    """``crm_lead.py:307-329`` - identity, status and SLA columns are excluded.

    The deal gets its own status from ``validate_status``, not the lead's.
    """
    deal = convert_to_deal(lead, user=alice)

    assert deal.status_id == "Qualification"
    assert deal.pk != lead.pk
    assert deal.sla_id is None


def test_the_assign_cache_is_not_cloned(alice, lead):
    """Not upstream's concern - Frappe keeps ``_assign`` off the fields list entirely.

    Ours is a real column shared by both models, so an unfiltered copy would hand the
    deal the lead's assignee cache before its own assignment ran.
    """
    deal = convert_to_deal(lead, user=alice)

    deal.refresh_from_db()
    assert deal._assign == [alice.name]


# --- reuse of existing records ------------------------------------------------------


def test_an_existing_contact_is_reused(alice, lead):
    _contact(alice, emails=[("ada@example.com", True)], first_name="Ada", last_name="Lovelace")

    convert_to_deal(lead, user=alice)

    assert Contact.objects.filter(first_name="Ada").count() == 1


def test_an_existing_organization_is_reused(alice, lead):
    CRMOrganization(organization_name="Acme Corp", website="old.example").save(user=alice)
    deal = convert_to_deal(lead, user=alice)

    assert CRMOrganization.objects.filter(organization_name="Acme Corp").count() == 1
    assert deal.organization_id == "Acme Corp"
    # Reuse, not overwrite: the existing record keeps its own values.
    assert CRMOrganization.objects.get(pk="Acme Corp").website == "old.example"


def test_a_lead_with_no_organization_converts_without_one(alice, statuses):
    # lead_owner is the access column (decision 19) - a lead without one is
    # invisible to its own creator, so the permission check would reject it.
    bare = CRMLead(first_name="Solo", email="solo@example.com", status=statuses["new"], lead_owner=alice)
    bare.save(user=alice)
    deal = convert_to_deal(bare, user=alice)

    assert deal.organization_id is None


# --- contact_exists -----------------------------------------------------------------


def test_contact_exists_finds_by_email(alice, lead):
    existing = _contact(alice, emails=[("ada@example.com", False)], first_name="Ada")

    assert contact_exists(lead, throw=False) == existing.pk


def test_contact_exists_raises_with_the_upstream_message(alice, lead):
    _contact(alice, emails=[("ada@example.com", False)], first_name="Ada")

    with pytest.raises(ValidationError, match="Contact already exists with Email: ada@example.com"):
        contact_exists(lead, throw=True)


def test_contact_exists_falls_back_to_mobile(alice, lead):
    existing = _contact(alice, phones=["555-0100"], first_name="Ada")

    assert contact_exists(lead, throw=False) == existing.pk


def test_contact_exists_returns_false_when_nothing_matches(alice, lead):
    assert contact_exists(lead, throw=False) is False


# --- SLA carry-over ------------------------------------------------------------------


def test_the_sla_block_transfers_only_once_responded(alice, lead, administrator):
    """``crm_lead.py:355-366``. The SLA columns are excluded from the generic copy and
    re-added *only* when the lead already has a first response."""
    from django.utils import timezone

    CRMLead.objects.filter(pk=lead.pk).update(
        first_responded_on=timezone.now(), first_response_time=120
    )
    lead.refresh_from_db()

    # Once SLA selection runs on insert, the copied response survives only when the new
    # deal has an applicable policy; no match deliberately clears it (crm_deal.py:209-213).
    deal_sla = CRMServiceLevelAgreement(sla_name="Deal SLA", apply_on="CRM Deal", enabled=True)
    deal_sla.save(user=administrator)
    if lead.communication_status_id:
        CRMServiceLevelPriority(
            parent_sla=deal_sla,
            priority_id=lead.communication_status_id,
            first_response_time=3600,
        ).save(user=administrator)

    deal = convert_to_deal(lead, user=alice)

    assert deal.first_responded_on is not None
    assert deal.first_response_time == 120


def test_no_sla_block_without_a_first_response(alice, lead):
    deal = convert_to_deal(lead, user=alice)

    assert deal.first_responded_on is None


# --- assignment carry-over ------------------------------------------------------------


def test_lead_assignees_transfer_to_the_deal(alice, lead, make_user):
    helper = make_user("helper@example.com", roles=["Sales User"])
    lead.assign_agent(helper.name, by=alice.name)
    deal = convert_to_deal(lead, user=alice)

    from activities.assignment import get_assigned_users

    assert helper.name in get_assigned_users("CRM Deal", deal.pk)


# --- the status-log consequence --------------------------------------------------------


def test_the_move_to_qualified_writes_no_status_log(alice, lead):
    """Upstream sets the status with ``db_set``, which skips ``validate`` - so
    ``add_status_change_log`` never runs for the conversion. Faithful, and surprising
    enough to pin: the lead's history shows no move to Qualified.
    """
    before = CRMStatusChangeLog.objects.filter(parenttype="CRM Lead", parent=lead.pk).count()

    convert_to_deal(lead, user=alice)

    after = CRMStatusChangeLog.objects.filter(parenttype="CRM Lead", parent=lead.pk).count()
    assert after == before


# --- overrides and atomicity -------------------------------------------------------------


def test_caller_overrides_win(alice, lead, make_user):
    other = make_user("other@example.com", roles=["Sales User"])
    deal = convert_to_deal(lead, user=alice, deal={"deal_owner_id": other.name})

    assert deal.deal_owner_id == other.name


def test_a_failure_rolls_the_whole_conversion_back(alice, lead, monkeypatch):
    """A lead marked converted with no deal is worse than a failed conversion."""
    import sales.conversion as conversion

    def boom(*args, **kwargs):
        raise RuntimeError("deal creation failed")

    monkeypatch.setattr(conversion, "create_deal", boom)

    with pytest.raises(RuntimeError):
        convert_to_deal(lead, user=alice)

    lead.refresh_from_db()
    assert lead.converted is False
    assert not CRMDeal.objects.filter(lead_id=lead.pk).exists()
    assert not CRMOrganization.objects.filter(organization_name="Acme Corp").exists()
