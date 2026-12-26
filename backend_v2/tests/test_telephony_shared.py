"""The shared call-log path and phone resolution (specs/ACTIVITIES.md §3.7, §4; act-3).

Ported (REBUILD_PLAN S14) from ``backend/tests/test_telephony_shared.py``: parse and compare
`:64-80`, `get_contact` `:96-212`, links `:298-340` (20 of 24); expected answers unchanged.
`record_call` `:221-272` (4) is INTEGRATIONS' (spec §8 row 8), so the `call` fixture saves a
manual call through the model as `record_call` did, as Administrator. The modules are
`activities.phone` and `activities.call_logs`; the link and resolve helpers take the acting
user (S16). Documents are saved through the model as their user; the lead and deal statuses
are `sales/0002`'s.

Provider-neutral, so these run with every integration off, which is the default: the manual
"Log a call" flow and the number resolution both work without Twilio or Exotel configured.
"""

from __future__ import annotations

import pytest

from activities import call_logs as path
from activities import phone

pytestmark = pytest.mark.django_db


@pytest.fixture
def lead_status():
    """`sales/0002`'s "New" (the old fixture created it)."""
    from sales.models import CRMLeadStatus

    return CRMLeadStatus.objects.get(pk="New")


@pytest.fixture
def lead(alice, lead_status):
    from sales.models import CRMLead

    row = CRMLead(first_name="Ada", lead_owner=alice, mobile_no="+91 98765 43210")
    row.save(user=alice)
    return row


@pytest.fixture
def call(administrator):
    from activities.models import CRMCallLog

    log = CRMCallLog(
        id="CA-test-0001",
        telephony_medium="Manual",
        type="Incoming",
        status="Completed",
        **{"from": "+919876543210", "to": "+911111111111"},
    )
    log.save(user=administrator)
    return log


def _contact(administrator, first_name, **fields):
    from contacts.models import Contact

    return Contact.objects.create_for_user(user=administrator, first_name=first_name, **fields)


def _phone_row(administrator, contact, number):
    from contacts.models import ContactPhone

    ContactPhone(parent_contact=contact, phone=number, idx=1).save(user=administrator)


# ---------------------------------------------------------------------------
# parse / compare
# ---------------------------------------------------------------------------


def test_a_malformed_number_returns_rather_than_raises():
    """It runs on an inbound webhook. An exception here turns a junk caller ID into a 500."""
    result = phone.parse_phone_number("not a number")
    assert result["success"] is False
    assert "error" in result


def test_the_same_number_in_different_formats_compares_equal():
    assert phone.are_same_phone_number("+91 98765-43210", "09876543210") is True
    assert phone.are_same_phone_number("+919876543210", "(98765) 43210") is True


def test_different_numbers_do_not_compare_equal():
    assert phone.are_same_phone_number("+919876543210", "+919876543211") is False


def test_validation_can_be_relaxed_for_an_unparseable_caller():
    """``validate=False`` is upstream's ``exact_match`` path.

    ``+91 1111111111`` parses and normalises fine but is not a real allocation, so
    `is_valid_number` rejects it. With validation on the pair does not match; with it off
    the comparison is purely "do these normalise to the same E.164".
    """
    assert phone.are_same_phone_number("+911111111111", "01111111111", validate=True) is False
    assert phone.are_same_phone_number("+911111111111", "01111111111", validate=False) is True


# ---------------------------------------------------------------------------
# get_contact — the two-stage match
# ---------------------------------------------------------------------------


def test_an_unknown_number_returns_the_number_not_none(db):
    """Callers branch on ``.get("name")``; returning None would break them.

    The echoed value is the **national** number, not what was passed in — upstream hands
    `get_contact` the national part when the number parses (`api.py:161`) and the fallback
    echoes its own argument.
    """
    result = phone.get_contact_by_phone_number("+919999999999")
    assert result.get("name") is None
    assert result["mobile_no"] == "9999999999"


def test_an_empty_number_is_handled(db):
    assert phone.get_contact("") == {"mobile_no": ""}


def test_a_lead_is_found_by_its_mobile_number(lead):
    result = phone.get_contact_by_phone_number("+91 98765 43210")
    assert result.get("lead") == lead.pk
    assert result.get("full_name") == lead.lead_name


def test_a_lead_is_found_despite_stored_punctuation(alice, lead_status):
    """Stage 1 normalises the **stored** value column-side, not just the search term."""
    from sales.models import CRMLead

    stored = CRMLead(first_name="Punct", lead_owner=alice, mobile_no="+91 (98765)-43211")
    stored.save(user=alice)
    assert phone.get_contact_by_phone_number("+919876543211").get("lead") == stored.pk


def test_a_converted_lead_is_not_matched(alice, lead_status):
    """``.where(Lead.converted == 0)`` — a converted lead's number belongs to its contact."""
    from sales.models import CRMLead

    gone = CRMLead(first_name="Gone", lead_owner=alice, mobile_no="+919876543212", converted=True)
    gone.save(user=alice)
    assert phone.get_contact_by_phone_number("+919876543212").get("lead") is None
    assert CRMLead.objects.filter(pk=gone.pk).exists()


def test_a_contact_is_found_through_its_secondary_number(administrator):
    """Upstream searches the ``phone_nos`` child rows, not ``mobile_no``, precisely so a
    call from a secondary number resolves (`api.py:307-309`)."""
    contact = _contact(administrator, "Jane", mobile_no="+919000000000")
    _phone_row(administrator, contact, "+919876543213")

    assert phone.get_contact_by_phone_number("+919876543213").get("name") == contact.pk


def test_a_digit_run_alone_does_not_match(administrator):
    """Stage 1 over-matches on purpose; stage 2 must throw the over-match away.

    The stored number is chosen so it **does** survive stage 1: normalised it is
    ``9198765432100``, which contains the searched ``9876543210`` as a substring. It is a
    different (and invalid) number, so `are_same_phone_number` must reject it.
    """
    contact = _contact(administrator, "Coincidence")
    _phone_row(administrator, contact, "+9198765432100")

    assert phone.get_contact_by_phone_number("+919876543210").get("name") is None


def test_a_deals_primary_contact_wins_over_a_lead(alice, administrator, lead_status):
    """Upstream returns from inside the contact loop before ever querying leads."""
    from sales.models import CRMContacts, CRMDeal, CRMDealStatus, CRMLead

    number = "+919876543214"
    CRMLead(first_name="Loser", lead_owner=alice, mobile_no=number).save(user=alice)

    deal = CRMDeal(deal_owner=alice, status=CRMDealStatus.objects.get(pk="Qualification"))
    deal.save(user=administrator)
    contact = _contact(administrator, "Winner")
    _phone_row(administrator, contact, number)
    CRMContacts(parent_deal=deal, contact=contact, is_primary=True, idx=1).save(user=administrator)

    result = phone.get_contact_by_phone_number(number)
    assert result.get("deal") == deal.pk
    assert result.get("name") == contact.pk


def test_the_tuple_order_is_docname_then_doctype(lead):
    """Upstream's order, and the handlers unpack it that way."""
    docname, doctype = phone.get_contact_lead_or_deal_from_number("+919876543210")
    assert (docname, doctype) == (lead.pk, "CRM Lead")


def test_an_unknown_number_resolves_to_a_pair_of_nones(db):
    assert phone.get_contact_lead_or_deal_from_number("+919999999999") == (None, None)


# ---------------------------------------------------------------------------
# links
# ---------------------------------------------------------------------------


def test_linking_is_idempotent(call, lead, administrator):
    """Webhooks get redelivered; two links to the same document would double the timeline."""
    assert path.link_with_reference_doc(call, "CRM Lead", lead.pk, user=administrator) is True
    assert path.link_with_reference_doc(call, "CRM Lead", lead.pk, user=administrator) is False
    assert len(path.get_links(call)) == 1


def test_a_call_can_link_to_several_documents(call, lead, administrator):
    from activities.models import FCRMNote

    note = FCRMNote(title="Call Note", content="Discussed pricing")
    note.save(user=administrator)
    path.link_with_reference_doc(call, "CRM Lead", lead.pk, user=administrator)
    path.link_with_reference_doc(call, "FCRM Note", note.pk, user=administrator)

    assert {link["link_doctype"] for link in path.get_links(call)} == {"CRM Lead", "FCRM Note"}


def test_an_empty_link_is_refused(call, administrator):
    assert path.link_with_reference_doc(call, "CRM Lead", "", user=administrator) is False
    assert path.link_with_reference_doc(call, "", "x", user=administrator) is False
    assert path.get_links(call) == []


def test_resolving_sets_both_the_reference_and_the_link(call, lead, administrator):
    """The reference columns are the primary association; the link table is the looser
    'also mentions' set. Upstream writes both and they are not the same thing."""
    docname, doctype = path.resolve_and_link(call, "+919876543210", user=administrator)

    assert (docname, doctype) == (lead.pk, "CRM Lead")
    call.refresh_from_db()
    assert call.reference_doctype == "CRM Lead"
    assert call.reference_docname == lead.pk
    assert path.get_links(call)[0]["link_name"] == lead.pk


def test_an_unresolvable_number_still_leaves_the_call_logged(call, administrator):
    """A provider problem must never break CRUD. An unknown caller is normal."""
    assert path.resolve_and_link(call, "+919999999999", user=administrator) == (None, None)
    call.refresh_from_db()
    assert call.reference_docname == ""


def test_the_reference_write_does_not_restamp_modified_by(call, lead, alice):
    """It runs from a webhook, where the acting user is whatever authenticated — often
    nobody. `save()` would put that in `modified_by`. (The old test set alice as the
    ambient user; v2 has none, and `set_reference` takes no user.)"""
    from activities.models import CRMCallLog

    before = CRMCallLog.objects.values_list("modified_by", flat=True).get(pk=call.pk)
    path.set_reference(call, "CRM Lead", lead.pk)
    after = CRMCallLog.objects.values_list("modified_by", flat=True).get(pk=call.pk)
    assert after == before
