"""CRM Task's rule through every route (specs/ACTIVITIES.md §6 matrix, act-1; Codex R-55 F3).

PE-55: a CRM role first, then nothing more: `backend/` registers no rule for CRM Task, and a
task **never follows its lead or deal** (upstream's role table, `crm_task.json:99-134`; spec
§4). So every CRM role reads and writes a task whatever it names: a lead the caller owns, a
lead or a deal the caller may not see, or nothing; a caller with no CRM role lists nothing and
is refused every record route, create, the shared actions and the list view. No rename:
`crm_task.json` sets no `allow_rename` (PE-24). New tests: `backend/` has no rule to test.

Each test runs every route for one caller over one kind of parent, on a fresh task per route,
and asserts the status, the body and the rows after it.
"""

import json

import pytest

from activities.models import CRMTask
from sales.models import CRMDeal, CRMDealStatus, CRMLead

pytestmark = pytest.mark.django_db

TASKS = "/api/v1/tasks/"
CALLERS = ["outsider", "alice", "sales_manager", "system_manager", "administrator"]
PARENTS = ["visible_lead", "hidden_lead", "hidden_deal", "none"]
ROUTES = [
    "list", "search_get", "search_post", "value", "read", "patch", "permissions", "delete",
    "create", "bulk_delete", "bulk_update", "export_get", "export_post", "list_view_get",
    "list_view_post", "linked_get", "unlink_post",
]
TITLE = "ZZ Matrix task"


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
def parents(alice, make_user):
    """A lead alice owns, and a lead and a deal owned by someone she may not see."""
    stranger = make_user("stranger@example.com", roles=["Sales User"])
    mine = CRMLead(first_name="ZZ Mine", lead_owner=alice)
    mine.save(user=alice)
    hidden_lead = CRMLead(first_name="ZZ Hidden", lead_owner=stranger)
    hidden_lead.save(user=stranger)
    hidden_deal = CRMDeal(status=CRMDealStatus.objects.get(pk="Qualification"), deal_owner=stranger)
    hidden_deal.save(user=stranger)
    return {
        "visible_lead": ("CRM Lead", mine.pk),
        "hidden_lead": ("CRM Lead", hidden_lead.pk),
        "hidden_deal": ("CRM Deal", hidden_deal.pk),
        "none": ("", ""),
    }


def _task(administrator, parent):
    doctype, docname = parent
    row = CRMTask(title=TITLE, status="Todo", reference_doctype=doctype, reference_docname=docname)
    row.save(user=administrator)
    return row


def _call(client, route, name):
    fields = json.dumps(["name", "title"])
    view = {"filters": {}, "order_by": "modified desc", "view": {"view_type": "list"}}
    if route == "list":
        return client.get(TASKS, {"fields": fields})
    # Link search matches the name only: CRM Task declares no `SEARCH_FIELD`, as `backend/`.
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
    if route == "export_get":
        return client.get(f"{TASKS}export/", {"fields": fields, "file_format_type": "CSV"})
    if route == "export_post":
        return client.post(f"{TASKS}export/", {"fields": fields, "file_format_type": "CSV"}, format="json")
    if route == "list_view_get":
        return client.get(
            f"{TASKS}list-view/",
            {"filters": "{}", "order_by": "modified desc", "view": json.dumps(view["view"])},
        )
    if route == "list_view_post":
        return client.post(f"{TASKS}list-view/", view, format="json")
    if route == "linked_get":
        return client.get(f"{TASKS}{name}/linked-documents/")
    return client.post(f"{TASKS}{name}/linked-documents/", {"items": [], "delete": False}, format="json")


def _check_allowed(route, response, task):
    """A CRM role: 200, the answer, and the rows after it."""
    text = response.content.decode()
    assert response.status_code == 200, (route, text[:300])
    body = response.json() if not route.startswith("export") else None
    stored = CRMTask.objects.filter(pk=task.pk).first()
    if route == "list":
        assert {"name": task.pk, "title": TITLE} in body["message"], route
    elif route.startswith("search"):
        assert any(str(task.pk) == str(row.get("value", row.get("name"))) for row in body["message"]), route
    elif route == "value":
        assert body["message"] == {"title": TITLE}
    elif route == "read":
        assert body["message"]["name"] == task.pk and body["message"]["title"] == TITLE
    elif route == "patch":
        assert body["message"]["status"] == "Done" and stored.status == "Done"
    elif route == "permissions":
        assert all(body["message"]["permissions"].values()), body
    elif route == "delete":
        assert stored is None
    elif route == "create":
        created = CRMTask.objects.get(title="ZZ Created")
        assert body["message"]["name"] == created.pk
    elif route == "bulk_delete":
        assert body["message"] == {"deleted": [str(task.pk)], "failed": []} and stored is None
    elif route == "bulk_update":
        assert body["message"] == [] and stored.status == "Done"
    elif route.startswith("export") or route.startswith("list_view"):
        assert TITLE in text, route
    elif route == "linked_get":
        assert body["message"] == []
    else:
        assert body["message"] == "success"
    if route not in ("patch", "bulk_update", "delete", "bulk_delete"):
        assert stored is not None and stored.status == "Todo", route


def _check_refused(route, response, task):
    """No CRM role: nothing listed, every action refused, the rows as they were."""
    text = response.content.decode()
    body = response.json() if not route.startswith("export") else None
    stored = CRMTask.objects.get(pk=task.pk)
    assert stored.status == "Todo" and stored.title == TITLE, route
    assert not CRMTask.objects.filter(title="ZZ Created").exists()
    if route in ("list", "search_get", "search_post"):
        assert response.status_code == 200 and body["message"] == [], route
    elif route == "value":
        assert response.status_code == 200 and body["message"] == {}, route
    elif route == "create":
        assert response.status_code == 403 and body["message"] == "Not permitted to create CRM Task"
    elif route == "bulk_delete":
        assert response.status_code == 200, text[:300]
        assert body["message"] == {
            "deleted": [],
            "failed": [{"name": str(task.pk), "message": f"No permission to delete CRM Task {task.pk}"}],
        }
    elif route == "bulk_update":
        assert response.status_code == 200 and body["message"] == [str(task.pk)], text[:300]
    elif route.startswith("export") or route.startswith("list_view"):
        # The list rule: an empty export, an empty list view.
        assert response.status_code == 200, (route, text[:300])
        assert TITLE not in text, route
    else:
        assert response.status_code == 403, (route, text[:300])
        assert body["message"] == f"No permission for CRM Task {task.pk}", route


@pytest.mark.parametrize("parent", PARENTS)
@pytest.mark.parametrize("caller", CALLERS)
def test_every_task_route_for_each_caller(request, api_as, administrator, parents, caller, parent):
    client = api_as(request.getfixturevalue(caller))
    for route in ROUTES:
        CRMTask.objects.all().delete()
        task = _task(administrator, parents[parent])
        response = _call(client, route, task.pk)
        if caller == "outsider":
            _check_refused(route, response, task)
        else:
            _check_allowed(route, response, task)


def test_rename_is_not_served(api_as, administrator, parents):
    """`crm_task.json` sets no `allow_rename` (PE-24): the route does not exist."""
    task = _task(administrator, parents["none"])
    response = api_as(administrator).post(f"{TASKS}{task.pk}/rename/", {"new_name": "9999"}, format="json")
    assert response.status_code in (404, 405)
