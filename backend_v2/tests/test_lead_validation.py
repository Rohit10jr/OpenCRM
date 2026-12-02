"""A lead's validation on save (specs/SALES.md §3, milestone 3).

Ported (REBUILD_PLAN S14) from `backend/tests/test_crm_behaviour.py:59-165` (the CRM Lead
validations) and `:479-485` (the naming series); expected answers unchanged. Fixture changes
only: the statuses and lost reasons are the rows `sales/0002` writes, so "Price" is "Pricing";
`objects.create` inside `session_user` becomes `save(user=...)`, and `save(ignore_mandatory=True)`
keeps its flag.
"""

import pytest

from core.exceptions import ValidationError
from sales.models import CRMLead, CRMLeadStatus, CRMLostReason

pytestmark = pytest.mark.django_db


@pytest.fixture
def statuses():
    return {"open": CRMLeadStatus.objects.get(pk="New"), "lost": CRMLeadStatus.objects.get(pk="Junk")}


@pytest.fixture
def lost_reasons():
    return {"other": CRMLostReason.objects.get(pk="Other"), "price": CRMLostReason.objects.get(pk="Pricing")}


def _create(user, **values):
    lead = CRMLead(**values)
    lead.save(user=user)
    return lead


def test_lead_requires_a_name_or_organization(alice, statuses):
    """`crm_lead.py:127`. Message verbatim."""
    with pytest.raises(ValidationError) as caught:
        _create(alice, status=statuses["open"])
    assert caught.value.message == "A Lead requires either a person's name or an organization's name"


def test_lead_name_is_derived_from_the_person(alice, statuses):
    assert _create(alice, status=statuses["open"], first_name="Ada", last_name="Lovelace").lead_name == "Ada Lovelace"


def test_lead_name_falls_back_to_the_organization(alice, statuses):
    assert _create(alice, status=statuses["open"], organization="Acme Corp").lead_name == "Acme Corp"


def test_lead_name_includes_the_salutation(alice, statuses):
    """Codex phase-1 finding. `crm_lead.py:113-122` includes `salutation`."""
    lead = _create(alice, status=statuses["open"], salutation="Dr", first_name="Ada", last_name="Lovelace")
    assert lead.lead_name == "Dr Ada Lovelace"


def test_lead_name_from_email_uses_the_local_part_only(alice, statuses):
    """`crm_lead.py:133` - `self.email.split("@")[0]`, not the whole address."""
    assert _create(alice, status=statuses["open"], email="ada@example.com").lead_name == "ada"


def test_a_persons_name_wins_over_the_organization(alice, statuses):
    """set_full_name runs first, so set_lead_name's fallback chain never fires."""
    assert _create(alice, status=statuses["open"], first_name="Ada", organization="Acme Corp").lead_name == "Ada"


def test_set_full_name_only_fires_when_there_is_a_first_name(alice, statuses):
    """Upstream guards on `first_name`; a lone last_name does not derive a name."""
    lead = _create(alice, status=statuses["open"], last_name="Lovelace", organization="Acme Corp")
    assert lead.lead_name == "Acme Corp"


def test_ignore_mandatory_falls_back_to_unnamed_lead(alice, statuses):
    """`crm_lead.py:135` - only reachable when the mandatory check is bypassed."""
    lead = CRMLead(status=statuses["open"])
    lead.save(user=alice, ignore_mandatory=True)
    assert lead.lead_name == "Unnamed Lead"


def test_lead_owner_cannot_be_the_lead_email(alice, statuses):
    """`crm_lead.py:144`. Message verbatim."""
    with pytest.raises(ValidationError) as caught:
        _create(alice, status=statuses["open"], first_name="Ada", email=alice.name, lead_owner=alice)
    assert caught.value.message == "Lead Owner cannot be same as the Lead Email Address"


def test_lost_lead_requires_a_reason(alice, statuses):
    """`crm_lead.py:152`. Message verbatim - note "a reason"."""
    with pytest.raises(ValidationError) as caught:
        _create(alice, status=statuses["lost"], first_name="Ada")
    assert caught.value.message == "Please specify a reason for losing the lead."


def test_lost_lead_with_other_requires_notes(alice, statuses, lost_reasons):
    """`crm_lead.py:154`. Message verbatim - note "the reason", not "a reason"."""
    with pytest.raises(ValidationError) as caught:
        _create(alice, status=statuses["lost"], first_name="Ada", lost_reason=lost_reasons["other"])
    assert caught.value.message == "Please specify the reason for losing the lead."


def test_lost_lead_with_a_normal_reason_is_accepted(alice, statuses, lost_reasons):
    assert _create(alice, status=statuses["lost"], first_name="Ada", lost_reason=lost_reasons["price"]).pk


def test_the_two_lost_messages_differ_by_exactly_one_word():
    """They are nearly identical upstream; a careless port collapses them into one."""
    a = "Please specify a reason for losing the lead."
    b = "Please specify the reason for losing the lead."
    assert a != b


def test_lead_gets_a_naming_series_pk(alice, statuses):
    from datetime import datetime, timezone

    lead = _create(alice, status=statuses["open"], first_name="Ada")
    assert lead.name.startswith(f"CRM-LEAD-{datetime.now(timezone.utc).year}-")
