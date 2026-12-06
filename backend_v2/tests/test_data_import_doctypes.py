"""Data Import and Data Import Log's model, routes and metadata (specs/DATA_IMPORT.md §3.1, §5;
di-2).

Ported from ``backend/tests/test_data_import_doctypes.py`` (S14): the 9 old tests with their
expected answers. ``/api/resource/Data Import`` and ``frappe.client.insert`` / ``set_value`` /
``get_list`` / ``delete`` on it are one resource in v2, ``/api/v1/data-imports/``: create and
PATCH answer ``{"message": <document>}`` with 200, as ``frappe.client.insert`` and
``set_value`` did, and the list answers ``{"message": [...]}``. The old tests that drove the
same refusals through both old doors (``:129`` and ``:146``) run once each on the resource.
Data Import Log has no route (``core.withheld``). ``getdoctype`` is ``GET /api/v1/meta/doctype/``.

Then the new cases: every route for every caller (no CRM role, Sales User, Sales Manager,
System Manager with no sales role, and Administrator by name with no role group, R-69); the
read-only fields ignored on create and PATCH; ``job_claimed_at`` in no answer and refused in
every field-naming input.
"""

from __future__ import annotations

import json
import re
from urllib.parse import quote

import pytest
from django.utils import timezone

from core.models import DataImport, DataImportLog

pytestmark = pytest.mark.django_db

IMPORTS = "/api/v1/data-imports/"
GETDOCTYPE = "/api/v1/meta/doctype/"


@pytest.fixture
def system_manager(make_user):
    return make_user("sysmgr-import@example.com", roles=["System Manager"])


@pytest.fixture
def sales_manager(make_user):
    return make_user(
        "sales-manager-import@example.com", roles=["Sales Manager", "Sales User"]
    )


def _payload(**changes):
    payload = {
        "reference_doctype": "Contact",
        "import_type": "Insert New Records",
        "mute_emails": True,
        "google_sheets_url": "",
    }
    payload.update(changes)
    return payload


def _insert(client, **changes):
    return client.post(IMPORTS, _payload(**changes), format="json")


def _detail(name):
    return f"{IMPORTS}{quote(name, safe='')}/"


def _saved(user, **changes):
    document = DataImport(**_payload(**changes))
    document.save(user=user)
    return document


def test_names_use_the_reference_doctype_and_generation_time(administrator):
    first = _saved(administrator)
    second = _saved(administrator)

    pattern = r"^Contact Import on \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{6}$"
    assert re.fullmatch(pattern, first.name)
    assert re.fullmatch(pattern, second.name)
    assert first.name != second.name


def test_system_manager_can_create_list_and_set_value(api_as, system_manager):
    client = api_as(system_manager)
    response = client.post(IMPORTS, _payload(), format="json")
    assert response.status_code == 200, response.content[:500]
    document = response.json()["message"]

    response = client.get(IMPORTS)
    assert response.status_code == 200, response.content[:500]
    assert [row["name"] for row in response.json()["message"]] == [document["name"]]

    response = client.patch(
        _detail(document["name"]),
        {"template_options": '{"column_to_field_map": {}}'},
        format="json",
    )
    assert response.status_code == 200, response.content[:500]
    assert response.json()["message"]["template_options"] == ""


def test_status_posted_on_insert_is_ignored(api_as, system_manager):
    response = _insert(api_as(system_manager), status="Success")
    assert response.status_code == 200, response.content[:500]
    assert response.json()["message"]["status"] == "Pending"


def test_set_value_ignores_whole_document_junk_and_returns_the_full_doc(
    api_as, system_manager
):
    client = api_as(system_manager)
    inserted = _insert(client).json()["message"]
    response = client.patch(
        _detail(inserted["name"]),
        {
            **inserted,
            "template_options": '{"column_to_field_map": {"0": "first_name"}}',
            "creation": "1900-01-01T00:00:00Z",
            "owner": "Guest",
            "doctype": "Data Import",
            "_previousData": {"status": "Pending"},
        },
        format="json",
    )

    assert response.status_code == 200, response.content[:500]
    document = response.json()["message"]
    assert document["name"] == inserted["name"]
    assert document["doctype"] == "Data Import"
    assert document["owner"] == system_manager.name
    assert document["creation"] == inserted["creation"]
    assert document["template_options"] == ""


@pytest.mark.parametrize("actor", ["sales_manager", "alice"])
def test_sales_roles_cannot_use_resource_routes(api_as, request, actor, system_manager):
    """The old ``:129`` (resource) and ``:146`` (``frappe.client.*``) in one: v2 has one door."""
    admin = api_as(system_manager)
    document = _insert(admin).json()["message"]
    client = api_as(request.getfixturevalue(actor))

    response = client.get(IMPORTS)
    assert response.status_code == 200, response.content[:500]
    assert response.json()["message"] == []
    assert client.get(_detail(document["name"])).status_code == 403
    assert client.post(IMPORTS, _payload(), format="json").status_code == 403
    assert client.patch(_detail(document["name"]), {"mute_emails": False}, format="json").status_code == 403
    assert client.delete(_detail(document["name"])).status_code == 403
    assert DataImport.objects.filter(pk=document["name"], mute_emails=True).exists()


@pytest.mark.parametrize("actor", ["sales_manager", "alice", "system_manager"])
def test_data_import_log_has_no_route(api_as, request, actor, system_manager, administrator):
    """The old ``:174``: no caller reaches a log through any generic door; v2 serves none."""
    parent = _saved(administrator)
    log = DataImportLog(data_import=parent.name, log_index=1)
    log.save(user=administrator)
    client = api_as(request.getfixturevalue(actor))

    for path in ("data-import-logs/", "data-import-log/", "data_import_log/"):
        assert client.get(f"/api/v1/{path}").status_code == 404
        assert client.get(f"/api/v1/{path}{log.name}/").status_code == 404
        assert client.post(f"/api/v1/{path}", {"data_import": parent.name}, format="json").status_code == 404
    assert DataImportLog.objects.filter(pk=log.name, success=False).exists()


def test_deleting_a_data_import_deletes_its_logs(api_as, system_manager, administrator):
    parent = _saved(administrator)
    log = DataImportLog(data_import=parent.name, log_index=1)
    log.save(user=administrator)

    response = api_as(system_manager).delete(_detail(parent.name))
    assert response.status_code == 200, response.content[:500]
    assert not DataImportLog.objects.filter(pk=log.name).exists()
    assert not DataImport.objects.filter(pk=parent.name).exists()


def test_contact_getdoctype_includes_both_tables_and_child_metas(auth_api):
    response = auth_api.get(GETDOCTYPE, {"doctype": "Contact"})
    assert response.status_code == 200, response.content[:500]
    docs = response.json()["docs"]
    assert [doc["name"] for doc in docs] == [
        "Contact",
        "Contact Email",
        "Contact Phone",
    ]

    fields = {field["fieldname"]: field for field in docs[0]["fields"]}
    assert fields["email_ids"] == {
        "fieldname": "email_ids",
        "fieldtype": "Table",
        "label": "Email IDs",
        "options": "Contact Email",
        "idx": fields["email_ids"]["idx"],
    }
    assert fields["phone_nos"] == {
        "fieldname": "phone_nos",
        "fieldtype": "Table",
        "label": "Contact Numbers",
        "options": "Contact Phone",
        "idx": fields["phone_nos"]["idx"],
    }
    assert "links" not in fields


# --- New: every route for every caller -------------------------------------------------------

#: caller -> its role groups; `administrator` is the built-in account with its groups cleared.
CALLERS = {
    "norole": (),
    "sales_user": ("Sales User",),
    "sales_manager": ("Sales Manager", "Sales User"),
    "sysmgr": ("System Manager",),
    "administrator": None,
}
IMPORTERS = {"sysmgr", "administrator"}
ROUTES = (
    "list", "search", "value", "read", "permissions", "assigned_users",
    "create", "patch", "preview", "delete",
)


@pytest.fixture
def callers(make_user, administrator):
    made = {
        key: make_user(f"di-{key}@example.com", roles=roles)
        for key, roles in CALLERS.items()
        if roles is not None
    }
    administrator.groups.clear()
    administrator.clear_roles_cache()
    assert not administrator.get_roles() & {"Sales User", "Sales Manager", "System Manager"}
    made["administrator"] = administrator
    return made


def _call(client, route, name):
    record = _detail(name)
    if route == "list":
        return client.get(IMPORTS)
    if route == "search":
        return client.get(f"{IMPORTS}search/", {"txt": "Contact"})
    if route == "value":
        return client.get(f"{IMPORTS}value/", {"fieldname": "status", "filters": json.dumps({"name": name})})
    if route == "read":
        return client.get(record)
    if route == "permissions":
        return client.get(f"{record}permissions/")
    if route == "assigned_users":
        return client.get(f"{record}assigned-users/")
    if route == "create":
        return client.post(IMPORTS, _payload(reference_doctype="CRM Lead"), format="json")
    if route == "patch":
        return client.patch(record, {"mute_emails": False}, format="json")
    if route == "preview":
        return client.get(f"{record}preview/")
    return client.delete(record)


@pytest.mark.parametrize("route", ROUTES)
@pytest.mark.parametrize("caller", list(CALLERS))
def test_every_route_for_every_caller(api_as, callers, caller, route):
    document = _saved(callers["sysmgr"])
    before = DataImport.objects.count()
    response = _call(api_as(callers[caller]), route, document.name)
    body = response.json()

    if caller in IMPORTERS:
        assert response.status_code == 200, (route, response.content[:300])
        if route == "list":
            assert [row["name"] for row in body["message"]] == [document.name]
        elif route == "read":
            assert body["message"]["name"] == document.name
            assert "job_claimed_at" not in body["message"]
        elif route == "create":
            assert body["message"]["reference_doctype"] == "CRM Lead"
            assert DataImport.objects.count() == before + 1
        elif route == "patch":
            assert body["message"]["mute_emails"] is False
        elif route == "preview":
            assert body["message"] is None
        elif route == "delete":
            assert not DataImport.objects.filter(pk=document.name).exists()
        return

    # Refused: lists empty, every record route and write refused, nothing changed.
    if route in ("list", "search"):
        assert response.status_code == 200 and body["message"] == [], (route, body)
    elif route == "value":
        assert response.status_code == 200 and body["message"] == {}, (route, body)
    elif route == "create":
        assert response.status_code == 403, (route, body)
        assert body["message"] == "Not permitted to create Data Import"
    elif route == "preview":
        assert response.status_code == 403, (route, body)
        assert body["message"] == f"Not permitted to read Data Import {document.name}"
    else:
        assert response.status_code == 403, (route, body)
    assert DataImport.objects.count() == before
    document.refresh_from_db()
    assert document.mute_emails is True


@pytest.mark.parametrize("caller", list(CALLERS))
def test_preview_of_a_missing_import_is_404_for_every_caller(api_as, callers, caller):
    response = api_as(callers[caller]).get(f"{_detail('Contact Import on nothing')}preview/")
    assert response.status_code == 404
    assert response.json()["message"] == "Data Import Contact Import on nothing not found"


def test_preview_answers_get_only(api_as, callers):
    document = _saved(callers["sysmgr"])
    response = api_as(callers["sysmgr"]).post(f"{_detail(document.name)}preview/", {}, format="json")
    assert response.status_code == 405


# --- New: the read-only and sensitive fields --------------------------------------------------


def test_read_only_fields_are_ignored_on_create_and_patch(api_as, system_manager):
    client = api_as(system_manager)
    created = _insert(
        client, status="Success", template_warnings="[1]", payload_count=99,
    ).json()["message"]
    assert (created["status"], created["template_warnings"], created["payload_count"]) == ("Pending", "", 0)

    patched = client.patch(
        _detail(created["name"]),
        {"status": "Error", "template_warnings": "[2]", "payload_count": 7, "mute_emails": False},
        format="json",
    )
    assert patched.status_code == 200, patched.content[:500]
    body = patched.json()["message"]
    assert (body["status"], body["template_warnings"], body["payload_count"], body["mute_emails"]) == (
        "Pending", "", 0, False,
    )


def test_job_claimed_at_is_in_no_answer_and_no_field_naming_input(api_as, system_manager):
    client = api_as(system_manager)
    document = _saved(system_manager)
    DataImport.objects.filter(pk=document.name).update(job_claimed_at=timezone.now())

    assert "job_claimed_at" not in client.get(_detail(document.name)).json()["message"]
    assert all("job_claimed_at" not in row for row in client.get(IMPORTS).json()["message"])
    # The answers the shared field security gives a sensitive field (`tests/test_field_security.py`).
    refused = {
        "fields": ({"fields": json.dumps(["name", "job_claimed_at"])}, 417, "Field 'job_claimed_at' is not readable"),
        "filters": ({"filters": json.dumps([["job_claimed_at", "is", "set"]])}, 400, "Cannot filter on 'job_claimed_at'"),
        "or_filters": ({"or_filters": json.dumps([["job_claimed_at", "is", "set"]])}, 400, "Cannot filter on 'job_claimed_at'"),
        "order_by": ({"order_by": "job_claimed_at desc"}, 417, "Cannot order by 'job_claimed_at'"),
        "group_by": ({"group_by": "job_claimed_at"}, 417, "Cannot group by 'job_claimed_at'"),
    }
    for label, (params, status, sentence) in refused.items():
        response = client.get(IMPORTS, params)
        assert (response.status_code, response.json()["message"]) == (status, sentence), label
    value = client.get(f"{IMPORTS}value/", {"fieldname": "job_claimed_at", "filters": json.dumps({"name": document.name})})
    assert (value.status_code, value.json()["message"]) == (417, "Field 'job_claimed_at' is not readable")
    # A client's value for it is not written.
    client.patch(_detail(document.name), {"job_claimed_at": None}, format="json")
    assert DataImport.objects.get(pk=document.name).job_claimed_at is not None
