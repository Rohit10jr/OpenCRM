"""A task's `assigned_to` is an assignment (FINDINGS 15; specs/ACTIVITIES.md §3.2, act-1).

Ported (REBUILD_PLAN S14) from `backend/tests/test_task_assignment.py`, expected answers
unchanged. The old `/api/resource/CRM Task` is `tasks/`, `frappe.client.set_value` is the
record's PATCH, and the bulk update is `tasks/bulk-update/`. Saving a model takes the acting
user (S16) where the old tests used `session_user`.
"""

import json

import pytest

from activities.assignment import assign_to_user
from activities.models import CRMTask, ToDo

pytestmark = pytest.mark.django_db

TASKS = "/api/v1/tasks/"


def _task(user, **fields):
    task = CRMTask(**fields)
    task.save(user=user)
    return task


def _todos(task, user):
    return ToDo.objects.filter(reference_type="CRM Task", reference_name=str(task.pk), allocated_to=user)


def test_a_new_task_is_assigned_to_its_assignee(alice, bob):
    task = _task(alice, title="ZZ Call back", status="Todo", priority="Medium", assigned_to=bob)
    task.refresh_from_db()
    assert task._assign == [bob.name]
    todo = _todos(task, bob).get()
    assert todo.status == "Open"
    assert todo.description == "ZZ Call back"


def test_a_task_without_an_assignee_gets_no_todo(alice):
    task = _task(alice, title="ZZ Loose", status="Backlog", priority="Low")
    task.refresh_from_db()
    assert task._assign == []
    assert not ToDo.objects.filter(reference_type="CRM Task", reference_name=str(task.pk)).exists()


def test_changing_the_assignee_moves_the_assignment(alice, bob):
    task = _task(alice, title="ZZ Move", status="Todo", priority="Medium", assigned_to=bob)
    task = CRMTask.objects.get(pk=task.pk)
    task.assigned_to = alice
    task.save(user=alice)
    task.refresh_from_db()
    assert task._assign == [alice.name]
    assert _todos(task, bob).get().status == "Cancelled"
    assert _todos(task, alice).get().status == "Open"


def test_set_value_clearing_the_assignee_cancels_the_assignment(auth_api, alice, bob):
    task = _task(alice, title="ZZ Clear", status="Todo", priority="Medium", assigned_to=bob)

    response = auth_api.patch(f"{TASKS}{task.pk}/", {"assigned_to": None}, format="json")

    assert response.status_code == 200, response.content[:300]
    task.refresh_from_db()
    assert task.assigned_to is None
    assert task._assign == []
    assert _todos(task, bob).get().status == "Cancelled"


def test_bulk_update_clearing_the_assignee_cancels_both_assignments(auth_api, alice, bob):
    tasks = [
        _task(alice, title=f"ZZ Bulk clear {index}", status="Todo", priority="Medium", assigned_to=bob)
        for index in range(2)
    ]

    response = auth_api.post(
        f"{TASKS}bulk-update/",
        {"docnames": [task.pk for task in tasks], "action": "update", "data": {"assigned_to": None}},
        format="json",
    )

    assert response.status_code == 200, response.content[:300]
    assert response.json()["message"] == []
    for task in tasks:
        task.refresh_from_db()
        assert task.assigned_to is None
        assert task._assign == []
        assert _todos(task, bob).get().status == "Cancelled"


def test_clearing_a_task_that_never_had_an_assignee_changes_nothing(auth_api, alice):
    task = _task(alice, title="ZZ Never assigned", status="Backlog", priority="Low")

    response = auth_api.patch(f"{TASKS}{task.pk}/", {"assigned_to": None}, format="json")

    assert response.status_code == 200, response.content[:300]
    task.refresh_from_db()
    assert task.assigned_to is None
    assert task._assign == []
    assert not ToDo.objects.filter(reference_type="CRM Task", reference_name=str(task.pk)).exists()


def test_clearing_assigned_to_keeps_a_separate_manual_assignment(auth_api, alice, bob, make_user):
    carol = make_user("carol@example.com")
    task = _task(alice, title="ZZ Keep manual", status="Todo", priority="Medium", assigned_to=bob)
    assign_to_user("CRM Task", task.pk, carol.name, by=alice.name)

    response = auth_api.patch(f"{TASKS}{task.pk}/", {"assigned_to": None}, format="json")

    assert response.status_code == 200, response.content[:300]
    task.refresh_from_db()
    assert task.assigned_to is None
    assert task._assign == [carol.name]
    assert _todos(task, bob).get().status == "Cancelled"
    assert _todos(task, carol).get().status == "Open"


def test_saving_without_changing_the_assignee_adds_nothing(alice, bob):
    task = _task(alice, title="ZZ Same", status="Todo", priority="Medium", assigned_to=bob)
    task = CRMTask.objects.get(pk=task.pk)
    task.status = "In Progress"
    task.save(user=alice)
    assert _todos(task, bob).count() == 1


def test_the_document_route_assigns_too(auth_api, alice, bob):
    response = auth_api.post(
        TASKS,
        {"title": "ZZ Via API", "status": "Todo", "priority": "Medium", "assigned_to": bob.name},
        format="json",
    )
    assert response.status_code == 200, response.content[:300]
    name = response.json()["message"]["name"]
    # `_assign` is a JSON string on the wire, as upstream sends it (FINDINGS 40).
    assert json.loads(auth_api.get(f"{TASKS}{name}/").json()["message"]["_assign"]) == [bob.name]

    response = auth_api.patch(f"{TASKS}{name}/", {"assigned_to": alice.name}, format="json")
    assert response.status_code == 200, response.content[:300]
    assert json.loads(auth_api.get(f"{TASKS}{name}/").json()["message"]["_assign"]) == [alice.name]
