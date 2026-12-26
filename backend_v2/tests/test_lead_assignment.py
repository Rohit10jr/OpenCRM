"""A lead is assigned to its owner, and an assignment moves its owner (specs/SALES.md §3-§5,
milestone 3).

Ported (REBUILD_PLAN S14) from `backend/tests/test_owner_assignment.py` (the Lead cases) and
`backend/tests/test_assignment_notifications.py` tests 1, 2, 3 and 5 (`:30-66`, `:91-96`);
expected answers unchanged. Fixture changes only: the statuses are `sales/0002`'s rows;
`objects.create` inside `session_user` becomes `save(user=...)`; `assign_agent`,
`assign_to_user` and `cancel_assignment` take the acting user (`by`, S16) where the old ones
read the session. The Deal cases come with milestone 5, tests 4 and 6 with ACTIVITIES.
"""

import pytest

from activities.assignment import assign_to_user, cancel_assignment, get_assigned_users
from activities.models import ToDo
from notifications.models import CRMNotification
from sales.models import CRMLead, CRMLeadStatus

pytestmark = pytest.mark.django_db


@pytest.fixture
def owner(make_user):
    return make_user("owner@example.com", first_name="Owner", roles=["Sales User"])


@pytest.fixture
def other(make_user):
    return make_user("other@example.com", first_name="Other", roles=["Sales User"])


@pytest.fixture
def statuses():
    return {"lead": CRMLeadStatus.objects.get(pk="New")}


def _lead(user, **values):
    lead = CRMLead(**values)
    lead.save(user=user)
    return lead


def _assignees(doc):
    return get_assigned_users(doc.DOCTYPE, doc.pk)


# --- `test_owner_assignment.py` -------------------------------------------------------------


def test_a_new_lead_is_assigned_to_its_owner(alice, owner, statuses):
    lead = _lead(alice, first_name="Ada", lead_owner=owner, status=statuses["lead"])
    assert _assignees(lead) == [owner.name]


def test_the_assign_cache_is_updated_too(alice, owner, statuses):
    """`_assign` is what the list view renders; the ToDo signal keeps it in sync."""
    lead = _lead(alice, first_name="Ada", lead_owner=owner, status=statuses["lead"])
    lead.refresh_from_db()
    assert lead._assign == [owner.name]


def test_a_lead_with_no_owner_is_not_assigned(alice, statuses):
    lead = _lead(alice, first_name="Ada", status=statuses["lead"])
    assert _assignees(lead) == []


def test_changing_the_owner_assigns_the_new_one(alice, owner, other, statuses):
    lead = _lead(alice, first_name="Ada", lead_owner=owner, status=statuses["lead"])
    reloaded = CRMLead.objects.get(pk=lead.pk)
    reloaded.lead_owner = other
    reloaded.save(user=alice)
    assert other.name in _assignees(reloaded)


def test_the_previous_owner_keeps_their_assignment(alice, owner, other, statuses):
    """Upstream only *adds*; `assign_agent` never removes a ToDo."""
    lead = _lead(alice, first_name="Ada", lead_owner=owner, status=statuses["lead"])
    reloaded = CRMLead.objects.get(pk=lead.pk)
    reloaded.lead_owner = other
    reloaded.save(user=alice)
    assert set(_assignees(reloaded)) == {owner.name, other.name}


def test_saving_without_changing_the_owner_creates_no_duplicate(alice, owner, statuses):
    lead = _lead(alice, first_name="Ada", lead_owner=owner, status=statuses["lead"])
    reloaded = CRMLead.objects.get(pk=lead.pk)
    reloaded.first_name = "Ada Updated"
    reloaded.save(user=alice)
    assert ToDo.objects.filter(reference_name=lead.pk).count() == 1


def test_reassigning_the_same_owner_creates_no_duplicate(alice, owner, statuses):
    """`assign_agent` returns early when the agent is already an assignee."""
    lead = _lead(alice, first_name="Ada", lead_owner=owner, status=statuses["lead"])
    lead.assign_agent(owner.name, by=alice.name)
    lead.assign_agent(owner.name, by=alice.name)
    assert ToDo.objects.filter(reference_name=lead.pk, allocated_to=owner).count() == 1


def test_the_todo_matches_upstreams_shape(alice, owner, statuses):
    """`frappe/desk/form/assign_to.py:85-97`."""
    lead = _lead(alice, first_name="Ada", lead_owner=owner, status=statuses["lead"])
    todo = ToDo.objects.get(reference_name=lead.pk)
    assert todo.reference_type == "CRM Lead"
    assert todo.allocated_to_id == owner.name
    assert todo.status == "Open"
    assert todo.priority == "Medium"
    assert todo.assigned_by_id == alice.name
    assert todo.date is not None
    assert "CRM Lead" in todo.description


def test_share_with_agent_is_a_no_op(alice, owner, statuses):
    """Pins the seam. If DocShare is ever ported, replace this test, don't delete it."""
    lead = _lead(alice, first_name="Ada", lead_owner=owner, status=statuses["lead"])
    assert lead.share_with_agent(owner.name) is None


# --- `test_assignment_notifications.py` 1, 2, 3, 5 ------------------------------------------


@pytest.fixture
def lead(alice, statuses):
    return _lead(alice, first_name="ZZ Solo", lead_owner=alice)


def _notifications(user):
    return CRMNotification.objects.filter(to_user=user, type="Assignment").order_by("creation")


def test_assigning_a_lead_notifies_the_assignee_and_makes_them_owner(alice, bob, lead):
    assign_to_user("CRM Lead", lead.name, bob.name, by=alice.name)

    row = _notifications(bob).get()
    assert row.from_user_id == alice.name
    assert row.message == f"{alice.full_name} assigned a CRM Lead {lead.name} to you"
    assert "assigned a lead" in row.notification_text
    assert "ZZ Solo" in row.notification_text
    assert row.notification_type_doctype == "CRM Lead"
    assert row.notification_type_doc == lead.name
    assert row.reference_doctype == "CRM Lead"
    assert row.reference_name == lead.name
    lead.refresh_from_db()
    assert lead.lead_owner_id == bob.name, "crm/api/todo.py:after_insert mirrors assign_to"


def test_cancelling_the_assignment_notifies_and_clears_the_owner(alice, bob, lead):
    assign_to_user("CRM Lead", lead.name, bob.name, by=alice.name)
    cancel_assignment("CRM Lead", lead.name, [bob.name], by=alice.name)

    rows = list(_notifications(bob))
    assert len(rows) == 2
    assert rows[1].message == f"Your assignment on CRM Lead {lead.name} has been removed by {alice.full_name}"
    assert "has been removed by" in rows[1].notification_text
    lead.refresh_from_db()
    assert lead.lead_owner_id is None


def test_assigning_yourself_is_not_a_notification(alice, lead):
    assign_to_user("CRM Lead", lead.name, alice.name, by=alice.name)
    assert not _notifications(alice).exists()


def test_the_same_assignment_is_not_notified_twice(alice, bob, lead):
    assign_to_user("CRM Lead", lead.name, bob.name, by=alice.name)
    assign_to_user("CRM Lead", lead.name, bob.name, by=alice.name)
    assert _notifications(bob).count() == 1
