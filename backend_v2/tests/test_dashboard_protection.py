"""The `dashboards/` routes for every caller (specs/DASHBOARD.md §5, §6; PE-60; dash-1).

Upstream's role table (`crm_dashboard.json:62-95`): a Sales User lists, searches, reads and
reads the permissions and assignees of a dashboard; Sales Manager, System Manager and
Administrator also create, change (PATCH replaces the screen's `frappe.client.set_value` on
`layout`), rename, upload to, remove an attachment from and delete one; a caller with no CRM
role lists nothing and is refused every record route, create and action. Administrator is the
literal account with no role group: let in by name (PE-60), where `backend/` refused it.

Asserted: the status, the body (whole on list, search, read, create, PATCH and upload), and the
rows after it. The answer does not depend on who saved the dashboard: each route runs over one
saved by a Sales Manager and over the shipped Manager Dashboard (Administrator's).

New tests: the old suite has none for CRM Dashboard (`backend/` registered no rule; its rows in
`test_route_surface.py:121-135` and `test_crm_models.py:120-154` are the open generic route,
superseded here and by the guards).
"""

import json
from urllib.parse import quote

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework.fields import DateTimeField

from activities.models import File
from dashboard.layout import DEFAULT_DASHBOARD_LAYOUT_JSON, MANAGER_DASHBOARD
from dashboard.models import CRMDashboard

pytestmark = pytest.mark.django_db

BOARDS = "/api/v1/dashboards/"
#: caller -> its role groups. `administrator` is the built-in account, which has none.
CALLERS = {
    "norole": (),
    "sales_user": ("Sales User",),
    "sales_manager": ("Sales Manager",),
    "sysmgr": ("System Manager",),
    "administrator": None,
}
READERS = {"sales_user", "sales_manager", "sysmgr", "administrator"}
WRITERS = {"sales_manager", "sysmgr", "administrator"}
#: Every permission the `permissions/` route answers.
PTYPES = ("read", "write", "delete", "create", "share", "print", "email")
#: The Sales User row of `crm_dashboard.json:86-95`.
SALES_USER_PTYPES = {"read", "share", "print", "email"}
ROUTES = (
    "list", "search_get", "search_post", "value", "read", "permissions", "assigned_users",
    "create", "patch", "rename", "upload", "delete_attachment", "delete",
)
READ_ROUTES = {"list", "search_get", "search_post", "value", "read", "permissions", "assigned_users"}
BOARD = "zz-board"
SAVED_BY = {BOARD: "sales_manager", MANAGER_DASHBOARD: "administrator"}
URL = "/private/files/zz-board-attached.pdf"
REFUSED_ATTACHMENT = "You don't have permission to delete this attachment"
LAYOUT = '[{"name":"total_leads","type":"number_chart","layout":{"x":0,"y":0,"w":4,"h":3,"i":"total_leads"}}]'
DATETIME = DateTimeField()


@pytest.fixture(autouse=True)
def media(settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path
    return tmp_path


@pytest.fixture
def users(make_user, administrator):
    made = {
        key: make_user(f"{key}@example.com", roles=roles)
        for key, roles in CALLERS.items()
        if roles is not None
    }
    # `accounts/0002` gives the account the System Manager group; without it, only the name
    # lets it in (PE-60; Codex R-69 F1).
    administrator.groups.clear()
    administrator.clear_roles_cache()
    assert not administrator.groups.exists() and not administrator.get_roles() & {
        "Sales User", "Sales Manager", "System Manager",
    }
    made["administrator"] = administrator
    return made


def _fresh(users, name):
    """Only `name` left, as it is shipped or as the Sales Manager saved it; no File."""
    File.objects.all().delete()
    CRMDashboard.objects.exclude(pk=name).delete()
    CRMDashboard.objects.filter(pk=name).delete()
    if name == MANAGER_DASHBOARD:
        CRMDashboard(title=name, layout=DEFAULT_DASHBOARD_LAYOUT_JSON).save(user=users["administrator"])
    else:
        CRMDashboard(title=name, layout="[]").save(user=users["sales_manager"])


def _call(client, route, name, administrator):
    record = f"{BOARDS}{quote(name)}/"
    if route == "list":
        return client.get(BOARDS, {"fields": json.dumps(["name", "title"])})
    if route == "search_get":
        return client.get(f"{BOARDS}search/", {"txt": name})
    if route == "search_post":
        return client.post(f"{BOARDS}search/", {"txt": name}, format="json")
    if route == "value":
        return client.get(f"{BOARDS}value/", {"fieldname": "title", "filters": json.dumps({"name": name})})
    if route == "read":
        return client.get(record)
    if route == "permissions":
        return client.get(f"{record}permissions/")
    if route == "assigned_users":
        return client.get(f"{record}assigned-users/")
    if route == "create":
        return client.post(BOARDS, {"title": "zz-created", "layout": "[]"}, format="json")
    if route == "patch":
        return client.patch(record, {"layout": LAYOUT}, format="json")
    if route == "rename":
        return client.post(f"{record}rename/", {"new_name": f"{name}-2"}, format="json")
    if route == "upload":
        upload = SimpleUploadedFile("zz-board.txt", b"ZZ board", content_type="text/plain")
        return client.post(f"{BOARDS}upload/", {"file": upload, "docname": name}, format="multipart")
    if route == "delete_attachment":
        File(file_url=URL, is_private=True, attached_to_doctype="CRM Dashboard", attached_to_name=name).save(
            user=administrator
        )
        return client.post(f"{record}delete-attachment/", {"file_url": URL}, format="json")
    return client.delete(record)


def _record(row, doctype, *, owner, modified_by, **fields):
    return {
        "name": row.pk,
        "owner": owner.pk,
        "modified_by": modified_by.pk,
        "creation": DATETIME.to_representation(row.creation),
        "modified": DATETIME.to_representation(row.modified),
        "idx": 0,
        "docstatus": 0,
        "_assign": "[]",
        "_liked_by": "[]",
        "_comments": "[]",
        "_user_tags": "",
        "doctype": doctype,
        **fields,
    }


def _board(row, *, owner, modified_by):
    return _record(
        row, "CRM Dashboard", owner=owner, modified_by=modified_by,
        title=row.title, layout=row.layout, user=None, private=False,
    )


def _check_allowed(route, response, name, caller_key, caller, saved_by):
    text = response.content.decode()
    assert response.status_code == 200, (route, text[:300])
    body = response.json()
    stored = CRMDashboard.objects.filter(pk=name).exists()
    if route == "list":
        assert body == {"message": [{"name": name, "title": name}]}, route
    elif route.startswith("search"):
        assert body == {"message": [{"value": name, "description": ""}]}, route
    elif route == "value":
        assert body["message"] == {"title": name}
    elif route == "read":
        row = CRMDashboard.objects.get(pk=name)
        assert body == {"message": _board(row, owner=saved_by, modified_by=saved_by)}
    elif route == "permissions":
        writer = caller_key in WRITERS
        expected = {ptype: writer or ptype in SALES_USER_PTYPES for ptype in PTYPES}
        assert body["message"]["permissions"] == expected
    elif route == "assigned_users":
        assert body["message"] == []
    elif route == "create":
        row = CRMDashboard.objects.get(pk="zz-created")
        assert (row.title, row.layout) == ("zz-created", "[]")
        assert body == {"message": _board(row, owner=caller, modified_by=caller)}
    elif route == "patch":
        row = CRMDashboard.objects.get(pk=name)
        assert row.layout == LAYOUT
        assert body == {"message": _board(row, owner=saved_by, modified_by=caller)}
    elif route == "rename":
        assert body["message"] == f"{name}-2"
        assert not stored
        assert CRMDashboard.objects.get(pk=f"{name}-2").title == f"{name}-2"
    elif route == "upload":
        row = File.objects.get(file_name="zz-board.txt")
        assert body == {
            "message": _record(
                row, "File", owner=caller, modified_by=caller,
                file_name="zz-board.txt", file_url=row.file_url, is_private=True,
                attached_to_doctype="CRM Dashboard", attached_to_name=name, attached_to_field="",
                folder="Home", file_size=len(b"ZZ board"), content_hash=row.content_hash,
            )
        }
    elif route == "delete_attachment":
        assert body == {"message": None}
        assert not File.objects.filter(file_url=URL).exists()
    elif route == "delete":
        assert body == {"message": None}
        assert not stored
    if route not in ("rename", "delete"):
        assert stored, route


def _check_refused(route, response, name, before):
    text = response.content.decode()
    body = response.json()
    row = CRMDashboard.objects.get(pk=name)
    assert (row.title, row.layout, row.modified) == before, route
    assert not CRMDashboard.objects.filter(pk__in=["zz-created", f"{name}-2"]).exists(), route
    if route in ("list", "search_get", "search_post"):
        assert response.status_code == 200 and body["message"] == [], (route, text[:300])
    elif route == "value":
        assert response.status_code == 200 and body["message"] == {}, (route, text[:300])
    elif route == "create":
        assert response.status_code == 403, text[:300]
        assert body["message"] == "Not permitted to create CRM Dashboard"
    elif route == "rename":
        assert response.status_code == 417, text[:300]
        assert body["message"] == f"You need write permission on CRM Dashboard {name} to rename"
    elif route == "upload":
        assert response.status_code == 403, text[:300]
        assert body["message"] == "Not permitted to write CRM Dashboard"
        assert not File.objects.filter(file_name="zz-board.txt").exists()
    elif route == "delete_attachment":
        assert response.status_code == 403, text[:300]
        assert body["message"] == REFUSED_ATTACHMENT
        assert File.objects.filter(file_url=URL, attached_to_name=name).exists()
    else:
        assert response.status_code == 403, (route, text[:300])
        assert body["exc_type"] == "PermissionError", route
        assert body["message"] == f"No permission for CRM Dashboard {name}", route


@pytest.mark.parametrize("name", [BOARD, MANAGER_DASHBOARD])
@pytest.mark.parametrize("caller_key", list(CALLERS))
def test_every_dashboard_route_for_each_caller(users, api_as, caller_key, name):
    caller = users[caller_key]
    client = api_as(caller)
    saved_by = users[SAVED_BY[name]]
    for route in ROUTES:
        _fresh(users, name)
        row = CRMDashboard.objects.get(pk=name)
        before = (row.title, row.layout, row.modified)
        response = _call(client, route, name, users["administrator"])
        allowed = caller_key in (READERS if route in READ_ROUTES else WRITERS)
        if allowed:
            _check_allowed(route, response, name, caller_key, caller, saved_by)
        else:
            _check_refused(route, response, name, before)


def test_a_missing_dashboard_is_404_on_every_record_route(users, api_as):
    client = api_as(users["sales_manager"])
    record = f"{BOARDS}{quote('ZZ Nope')}/"
    for response in (
        client.get(record),
        client.patch(record, {"layout": "[]"}, format="json"),
        client.delete(record),
        client.get(f"{record}permissions/"),
        client.get(f"{record}assigned-users/"),
    ):
        assert response.status_code == 404, response.content[:300]
        assert response.json()["message"] == "CRM Dashboard ZZ Nope not found"


def test_a_dashboard_needs_a_title(users, api_as):
    """`FieldValue('title', label='Name')`, as the old model names it."""
    response = api_as(users["sales_manager"]).post(BOARDS, {"layout": "[]"}, format="json")
    assert response.status_code == 417, response.content[:300]
    assert response.json()["message"] == "Name is required"
    assert set(CRMDashboard.objects.values_list("pk", flat=True)) == {MANAGER_DASHBOARD}


def test_signed_out_is_401_on_the_dashboard_routes(api):
    record = f"{BOARDS}{quote(MANAGER_DASHBOARD)}/"
    assert api.get(BOARDS).status_code == 401
    assert api.post(BOARDS, {"title": "zz-created"}, format="json").status_code == 401
    assert api.get(record).status_code == 401
    assert api.patch(record, {"layout": "[]"}, format="json").status_code == 401
    assert api.delete(record).status_code == 401
    assert api.post(f"{record}rename/", {"new_name": "zz-renamed"}, format="json").status_code == 401
    row = CRMDashboard.objects.get(pk=MANAGER_DASHBOARD)
    assert row.layout == DEFAULT_DASHBOARD_LAYOUT_JSON
    assert CRMDashboard.objects.count() == 1
