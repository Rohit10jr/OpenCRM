"""A lead's save: its status default, its status change log and its validation (specs/SALES.md
§3-§4, milestone 3).

Ported (REBUILD_PLAN S14) from `backend/tests/test_status_lifecycle.py` (the Lead cases:
`:66-171`, `:191-206`); expected answers unchanged. Fixture changes only: the statuses and
the lost reason are the rows `sales/0002` writes (`get`, not `create`), and where a test needs
"New" to be missing it deletes it. `objects.create` inside `session_user` becomes
`save(user=...)`. The Deal cases come with milestone 5.
"""

import pytest

from sales.models import CRMLead, CRMLeadStatus, CRMLostReason, CRMStatusChangeLog

pytestmark = pytest.mark.django_db


@pytest.fixture
def lead_statuses():
    return {
        "new": CRMLeadStatus.objects.get(pk="New"),
        "contacted": CRMLeadStatus.objects.get(pk="Contacted"),
        "junk": CRMLeadStatus.objects.get(pk="Junk"),
    }


@pytest.fixture
def lost_reason():
    return CRMLostReason.objects.get(pk="Budget Constraints")


def _lead(user, **values):
    lead = CRMLead(**values)
    lead.save(user=user)
    return lead


def _log(doc):
    return list(
        CRMStatusChangeLog.objects.filter(parenttype=doc.DOCTYPE, parent=str(doc.pk)).order_by("idx")
    )


# --- validate_status: the default on create --------------------------------------------------


def test_a_new_lead_defaults_to_New(alice, lead_statuses):
    assert _lead(alice, first_name="Ada").status_id == "New"


def test_the_default_falls_back_to_the_first_open_status(alice, administrator):
    """`crm_lead.py:105-108` - when "New" does not exist, take any Open status."""
    CRMLeadStatus.objects.filter(pk="New").delete()
    fresh = CRMLeadStatus(lead_status="Fresh", type="Open")
    fresh.save(user=administrator)
    assert _lead(alice, first_name="Ada").status_id == "Fresh"


def test_an_explicit_status_is_not_overridden(alice, lead_statuses):
    assert _lead(alice, first_name="Ada", status=lead_statuses["contacted"]).status_id == "Contacted"


def test_the_default_does_not_apply_on_update(alice, lead_statuses):
    """`is_new()` guards it - clearing the status later must not silently reset it."""
    lead = _lead(alice, first_name="Ada", status=lead_statuses["contacted"])
    reloaded = CRMLead.objects.get(pk=lead.pk)
    reloaded.first_name = "Ada B"
    reloaded.save(user=alice)
    assert reloaded.status_id == "Contacted"


# --- add_status_change_log -------------------------------------------------------------------


def test_creating_a_lead_opens_one_log_row(alice, lead_statuses):
    lead = _lead(alice, first_name="Ada", status=lead_statuses["new"])
    rows = _log(lead)
    assert len(rows) == 1
    assert getattr(rows[0], "from") == "New"
    assert getattr(rows[0], "to") == ""
    assert rows[0].from_date is not None
    assert rows[0].to_date is None
    assert rows[0].log_owner_id == alice.name


def test_a_transition_closes_the_open_row_and_opens_a_new_one(alice, lead_statuses):
    lead = _lead(alice, first_name="Ada", status=lead_statuses["new"])
    reloaded = CRMLead.objects.get(pk=lead.pk)
    reloaded.status = lead_statuses["contacted"]
    reloaded.save(user=alice)

    rows = _log(reloaded)
    assert len(rows) == 2
    closed, open_row = rows
    assert getattr(closed, "from") == "New"
    assert getattr(closed, "to") == "Contacted"
    assert closed.to_date is not None
    assert closed.duration is not None and closed.duration >= 0
    assert getattr(open_row, "from") == "Contacted"
    assert getattr(open_row, "to") == ""
    assert open_row.to_date is None


def test_an_earlier_row_keeps_its_identity_and_stamps(alice, bob, lead_statuses):
    """PE-52: the open row is updated in place and a new one appended; `backend/` rebuilt
    every row on each change, renaming them and restamping them with the current user."""
    lead = _lead(alice, first_name="Ada", status=lead_statuses["new"])
    first = _log(lead)[0]

    reloaded = CRMLead.objects.get(pk=lead.pk)
    reloaded.status = lead_statuses["contacted"]
    reloaded.save(user=bob)
    closed = _log(reloaded)[0]
    # The row the change closes keeps its name and creation stamps; the closing is bob's.
    assert (closed.name, closed.owner_id, closed.creation) == (first.name, alice.name, first.creation)
    assert closed.modified_by_id == bob.name
    assert getattr(closed, "to") == "Contacted"

    again = CRMLead.objects.get(pk=lead.pk)
    again.status = lead_statuses["new"]
    again.save(user=alice)
    earlier = _log(again)[0]
    # A row closed before this change is left exactly as it was.
    assert (earlier.name, earlier.owner_id, earlier.creation, earlier.modified, earlier.modified_by_id) == (
        closed.name, closed.owner_id, closed.creation, closed.modified, closed.modified_by_id
    )


def test_saving_without_a_status_change_adds_no_row(alice, lead_statuses):
    lead = _lead(alice, first_name="Ada", status=lead_statuses["new"])
    reloaded = CRMLead.objects.get(pk=lead.pk)
    reloaded.first_name = "Ada B"
    reloaded.save(user=alice)
    assert len(_log(reloaded)) == 1


def test_several_transitions_chain(alice, lead_statuses, lost_reason):
    lead = _lead(alice, first_name="Ada", status=lead_statuses["new"])
    for status in ("contacted", "junk"):
        reloaded = CRMLead.objects.get(pk=lead.pk)
        reloaded.status = lead_statuses[status]
        if status == "junk":
            reloaded.lost_reason = lost_reason
        reloaded.save(user=alice)

    rows = _log(CRMLead.objects.get(pk=lead.pk))
    assert [getattr(r, "from") for r in rows] == ["New", "Contacted", "Junk"]
    assert [getattr(r, "to") for r in rows] == ["Contacted", "Junk", ""]


def test_a_lead_log_records_the_lead_status_type(alice, lead_statuses, lost_reason):
    """**Diverges from upstream, on purpose** (the old port's choice): upstream resolves the
    type against CRM Deal Status for leads too, writing an empty `from_type`."""
    lead = _lead(alice, first_name="Ada", status=lead_statuses["junk"], lost_reason=lost_reason)
    assert _log(lead)[0].from_type == "Lost"


