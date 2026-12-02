"""CRM Task's rule through every route (specs/ACTIVITIES.md §6 matrix, act-1).

PE-55: a CRM role first, then nothing more: `backend/` registers no rule for CRM Task, and a
task **never follows its lead or deal** (upstream's role table, `crm_task.json:99-134`; spec
§4). So a Sales User reads and writes a task naming a lead or deal she may not see, and a
caller with no CRM role lists nothing and is refused every record route, create, the shared
actions and the list view. No rename: `crm_task.json` sets no `allow_rename` (PE-24).
New tests: `backend/` has no rule to test.
"""

import json

import pytest

from activities.models import CRMTask
from sales.models import CRMDeal, CRMDealStatus, CRMLead

pytestmark = pytest.mark.django_db

TASKS = "/api/v1/tasks/"
CALLERS = ["outsider", "alice", "sales_manager", "system_manager", "administrator"]
ROUTES = [
    "list", "search_get", "search_post", "value", "read", "patch", "permissions", "delete",
    "create", "bulk_delete", "bulk_update", "export", "list_view", "linked_documents",
]


@pytest.fixture
def outsider(make_user):
    """Signed in, with no CRM role."""
    return make_user("outsider@example.com")


@pytest.fixture
def sales_manager(make_user):
    return make_user("salesman@example.com", roles=["Sales Manager"])


@pytest.fixture
def system_manager(make_user):
    return make_user("sysman@example.com", roles=["System Manager"])


@pytest.fixture
def hidden_parents(make_user):
    """A lead and a deal owned by someone else, which alice (a Sales User) may not see."""
    stranger = make_user("stranger@example.com", roles=["Sales User"])
    lead = CRMLead(first_name="ZZ Hidden", lead_owner=stranger)
    lead.save(user=stranger)
    deal = CRMDeal(status=CRMDealStatus.objects.get(pk="Qualification"), deal_owner=stranger)
    deal.save(user=stranger)
    return lead, deal


@pytest.fixture
def task(administrator, hidden_parents):
    lead, _deal = hidden_parents
    row = CRMTask(title="ZZ Matrix task", status="Todo", reference_doctype="CRM Lead", reference_docname=lead.pk)
    row.save(user=administrator)
    return row


def _call(client, route, name):
    if route == "list":
        return client.get(TASKS, {"fields": json.dumps(["name", "title"])})
    if route == "search_get":
        return client.get(f"{TASKS}search/", {"txt": str(name)})
    if route == "search_post":
        return client.post(f"{TASKS}search/", {"txt": str(name)}, format="json")
    if route == "value":
        return client.get(f"{TASKS}value/", {"fieldname": "title", "filters": json.dumps({"name": name})})
    if route == "read":
        return client.get(f"{TASKS}{name}/")
    if route == "patch":
        return client.patch(f"{TASKS}{name}/", {"status": "Done"}, format="json")
    if route == "permissions":
        return client.get(f"{TASKS}{name}/permissions/")
    if route == "delete":
        return client.delete(f"{TASKS}{name}/")
    if route == "create":
        return client.post(TASKS, {"title": "ZZ Created"}, format="json")
    if route == "bulk_delete":
        return client.post(f"{TASKS}bulk-delete/", {"items": [name]}, format="json")
    if route == "bulk_update":
        return client.post(
            f"{TASKS}bulk-update/",
            {"docnames": [name], "action": "update", "data": {"status": "Done"}},
            format="json",
        )
    if route == "export":
        return client.get(f"{TASKS}export/", {"fields": json.dumps(["name", "title"]), "file_format_type": "CSV"})
    if route == "list_view":
        return client.post(
            f"{TASKS}list-view/",
            {"filters": {}, "order_by": "modified desc", "view": {"view_type": "list"}},
            format="json",
        )
    return client.get(f"{TASKS}{name}/linked-documents/")


@pytest.mark.parametrize("route", ROUTES)
@pytest.mark.parametrize("caller", CALLERS)
def test_every_task_route_for_each_caller(request, api_as, task, caller, route):
    """Every CRM role uses the task whatever lead it names (a hidden one here); a caller with
    no CRM role is refused, and the database is unchanged after a refused write."""
    response = _call(api_as(request.getfixturevalue(caller)), route, task.pk)
    body = response.json() if route != "export" else None
    exists = CRMTask.objects.filter(pk=task.pk).exists()

    if caller != "outsider":
        assert response.status_code == 200, (route, response.content[:300])
        if route in ("list", "search_get", "search_post"):
            assert any(str(task.pk) == str(row.get("name", row.get("value"))) for row in body["message"]), route
        elif route == "value":
            assert body["message"] == {"title": "ZZ Matrix task"}
        elif route in ("delete", "bulk_delete"):
            assert not exists
        elif route in ("export", "list_view"):
            assert "ZZ Matrix task" in response.content.decode(), route
        elif route in ("patch", "bulk_update"):
            assert CRMTask.objects.get(pk=task.pk).status == "Done"
        return

    assert exists
    assert CRMTask.objects.get(pk=task.pk).status == "Todo"
    if route in ("list", "search_get", "search_post"):
        assert response.status_code == 200 and body["message"] == [], route
    elif route == "value":
        assert response.status_code == 200 and body["message"] == {}, route
    elif route == "create":
        assert response.status_code == 403
        assert body["message"] == "Not permitted to create CRM Task"
        assert not CRMTask.objects.filter(title="ZZ Created").exists()
    elif route == "bulk_delete":
        assert response.status_code == 200, response.content[:300]
        assert body["message"] == {
            "deleted": [],
            "failed": [{"name": str(task.pk), "message": f"No permission to delete CRM Task {task.pk}"}],
        }
    elif route == "bulk_update":
        assert response.status_code == 200, response.content[:300]
        assert body["message"] == [task.pk]
    elif route in ("export", "list_view"):
        # The list rule: an empty export, an empty list view.
        assert response.status_code == 200, (route, response.content[:300])
        assert "ZZ Matrix task" not in response.content.decode(), route
    else:
        assert response.status_code == 403, (route, response.content[:300])
        assert body["message"] == f"No permission for CRM Task {task.pk}", route


def test_a_task_naming_a_hidden_deal_is_readable_and_writable(api_as, alice, administrator, hidden_parents):
    """Spec §4: a task never follows its parent."""
    _lead, deal = hidden_parents
    row = CRMTask(title="ZZ Deal task", reference_doctype="CRM Deal", reference_docname=deal.pk)
    row.save(user=administrator)
    client = api_as(alice)
    assert client.get(f"/api/v1/deals/{deal.pk}/").status_code == 403
    assert client.get(f"{TASKS}{row.pk}/").status_code == 200
    assert client.patch(f"{TASKS}{row.pk}/", {"title": "ZZ Deal task 2"}, format="json").status_code == 200
    assert CRMTask.objects.get(pk=row.pk).title == "ZZ Deal task 2"


def test_rename_is_not_served(api_as, administrator, task):
    """`crm_task.json` sets no `allow_rename` (PE-24): the route does not exist."""
    response = api_as(administrator).post(f"{TASKS}{task.pk}/rename/", {"new_name": "9999"}, format="json")
    assert response.status_code in (404, 405)
