"""A task's assignment notifies its assignee and lands on the task's lead (FINDINGS 18;
specs/ACTIVITIES.md §3.2, act-1; Codex R-55 F2).

Ported (REBUILD_PLAN S14) from `backend/tests/test_assignment_notifications.py` tests 4 and 6
(`:68-88`, `:98-110`); expected answers unchanged. Tests 1, 2, 3 and 5 are SALES'
(`test_lead_assignment.py`). The old bell, `crm.api.notifications.get_notifications`, is
`GET /api/v1/notifications/inbox/`. New: the assignee hears the bell's `crm_notification`
event after the commit (PE-47), and nobody else does.
"""

import pytest

from activities.models import CRMTask
from core import realtime
from notifications.models import CRMNotification
from sales.models import CRMLead

pytestmark = pytest.mark.django_db


@pytest.fixture
def lead(alice):
    row = CRMLead(first_name="ZZ Solo", lead_owner=alice)
    row.save(user=alice)
    return row


def _notifications(user):
    return CRMNotification.objects.filter(to_user=user, type="Assignment").order_by("creation")


def _task(user, **fields):
    task = CRMTask(**fields)
    task.save(user=user)
    return task


def test_a_task_notification_names_the_task_and_lands_on_its_lead(alice, bob, lead):
    task = _task(
        alice,
        title="ZZ Call back",
        status="Todo",
        priority="Medium",
        assigned_to=bob,
        reference_doctype="CRM Lead",
        reference_docname=lead.name,
    )

    row = _notifications(bob).get()
    assert row.message == f"{alice.full_name} assigned a CRM Task {task.pk} to you"
    assert "assigned a new task" in row.notification_text
    assert "ZZ Call back" in row.notification_text
    assert row.notification_type_doctype == "CRM Task"
    assert row.notification_type_doc == str(task.pk)
    assert row.reference_doctype == "CRM Lead"
    assert row.reference_name == lead.name
    lead.refresh_from_db()
    assert lead.lead_owner_id == alice.name, "a task assignment does not touch the lead's owner"


def test_the_bell_routes_a_task_assignment_to_the_tasks_tab(alice, bob, lead, api_as):
    _task(
        alice, title="ZZ Route", status="Todo", priority="Medium", assigned_to=bob,
        reference_doctype="CRM Lead", reference_docname=lead.name,
    )
    response = api_as(bob).get("/api/v1/notifications/inbox/")
    assert response.status_code == 200
    (row,) = response.json()["message"]
    assert row["type"] == "Assignment"
    assert row["hash"] == "#tasks"
    assert row["reference_doctype"] == "lead"
    assert row["reference_name"] == lead.name


def test_the_assignee_hears_the_bell_event_after_the_commit(
    alice, bob, lead, monkeypatch, django_capture_on_commit_callbacks
):
    published = []
    monkeypatch.setattr(realtime, "publish", lambda event, **kwargs: published.append((event, kwargs)))
    with django_capture_on_commit_callbacks(execute=False) as callbacks:
        _task(
            alice, title="ZZ Event", status="Todo", priority="Medium", assigned_to=bob,
            reference_doctype="CRM Lead", reference_docname=lead.name,
        )
        assert not [p for p in published if p[0] == "crm_notification"], "not before the commit"
    for callback in callbacks:
        callback()
    events = [kwargs for event, kwargs in published if event == "crm_notification"]
    assert events == [{"user": bob.name}]
