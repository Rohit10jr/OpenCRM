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
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone
from rest_framework.fields import DateTimeField

from activities.models import File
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
    "list", "search_get", "search_post", "value", "read", "permissions", "assigned_users",
    "create", "patch", "upload", "delete_attachment", "preview", "delete",
)
READ_ROUTES = {
    "list", "search_get", "search_post", "value", "read", "permissions", "assigned_users", "preview",
}
PTYPES = ("read", "write", "delete", "create", "share", "print", "email")
URL = "/private/files/zz-import-attached.csv"
REFUSED_ATTACHMENT = "You don't have permission to delete this attachment"
DATETIME = DateTimeField()


@pytest.fixture(autouse=True)
def media(settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path
    return tmp_path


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


def _import_body(row, *, owner, modified_by):
    return _record(
        row, "Data Import", owner=owner, modified_by=modified_by,
        reference_doctype=row.reference_doctype, import_type=row.import_type,
        import_file=row.import_file, template_options=row.template_options, status=row.status,
        template_warnings=row.template_warnings, mute_emails=row.mute_emails,
        google_sheets_url=row.google_sheets_url, payload_count=row.payload_count,
        submit_after_import=row.submit_after_import, show_failed_logs=row.show_failed_logs,
    )


def _call(client, route, name, administrator):
    record = _detail(name)
    if route == "list":
        return client.get(IMPORTS)
    if route == "search_get":
        return client.get(f"{IMPORTS}search/", {"txt": "Contact"})
    if route == "search_post":
        return client.post(f"{IMPORTS}search/", {"txt": "Contact"}, format="json")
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
    if route == "upload":
        upload = SimpleUploadedFile("zz-import.txt", b"ZZ import", content_type="text/plain")
        return client.post(f"{IMPORTS}upload/", {"file": upload, "docname": name}, format="multipart")
    if route == "delete_attachment":
        File(file_url=URL, is_private=True, attached_to_doctype="Data Import", attached_to_name=name).save(
            user=administrator
        )
        return client.post(f"{record}delete-attachment/", {"file_url": URL}, format="json")
    if route == "preview":
        return client.get(f"{record}preview/")
    return client.delete(record)


def _state(name):
    row = DataImport.objects.filter(pk=name).values().first()
    logs = list(DataImportLog.objects.filter(data_import=name).values())
    return row, logs


@pytest.mark.parametrize("route", ROUTES)
@pytest.mark.parametrize("caller", list(CALLERS))
def test_every_route_for_every_caller(api_as, callers, administrator, caller, route):
    saved_by = callers["sysmgr"]
    document = _saved(saved_by)
    DataImportLog(data_import=document.name, log_index=0, row_indexes="[2]").save(user=saved_by)
    before = _state(document.name)
    count = DataImport.objects.count()
    user = callers[caller]
    response = _call(api_as(user), route, document.name, administrator)
    text = response.content.decode()
    body = response.json()

    if caller in IMPORTERS:
        assert response.status_code == 200, (route, text[:300])
        if route == "list":
            assert [row["name"] for row in body["message"]] == [document.name]
        elif route.startswith("search"):
            assert body == {"message": [{"value": document.name, "description": ""}]}, route
        elif route == "value":
            assert body == {"message": {"status": "Pending"}}
        elif route == "read":
            row = DataImport.objects.get(pk=document.name)
            assert body == {"message": _import_body(row, owner=saved_by, modified_by=saved_by)}
        elif route == "permissions":
            assert body["message"]["permissions"] == {ptype: True for ptype in PTYPES}
        elif route == "assigned_users":
            assert body == {"message": []}
        elif route == "create":
            row = DataImport.objects.exclude(pk=document.name).get()
            assert body == {"message": _import_body(row, owner=user, modified_by=user)}
            assert (row.reference_doctype, row.status, row.template_warnings, row.payload_count) == (
                "CRM Lead", "Pending", "", 0,
            )
            assert DataImport.objects.count() == count + 1
        elif route == "patch":
            row = DataImport.objects.get(pk=document.name)
            assert row.mute_emails is False
            assert body == {"message": _import_body(row, owner=saved_by, modified_by=user)}
        elif route == "upload":
            row = File.objects.get(file_name="zz-import.txt")
            assert body == {
                "message": _record(
                    row, "File", owner=user, modified_by=user,
                    file_name="zz-import.txt", file_url=row.file_url, is_private=True,
                    attached_to_doctype="Data Import", attached_to_name=document.name,
                    attached_to_field="", folder="Home", file_size=len(b"ZZ import"),
                    content_hash=row.content_hash,
                )
            }
        elif route == "delete_attachment":
            assert body == {"message": None}
            assert not File.objects.filter(file_url=URL).exists()
        elif route == "preview":
            assert body == {"message": None}
        elif route == "delete":
            assert body == {"message": None}
            assert _state(document.name) == (None, [])
        if route in READ_ROUTES:
            assert _state(document.name) == before, route
        return

    # Refused: lists empty, every record route and write refused with its sentence, nothing
    # changed: the import, its log, and no File.
    if route in ("list", "search_get", "search_post"):
        assert response.status_code == 200 and body == {"message": []}, (route, text[:300])
    elif route == "value":
        assert response.status_code == 200 and body == {"message": {}}, (route, text[:300])
    elif route == "create":
        assert response.status_code == 403, text[:300]
        assert body["message"] == "Not permitted to create Data Import"
    elif route == "upload":
        assert response.status_code == 403, text[:300]
        assert body["message"] == "Not permitted to write Data Import"
        assert not File.objects.filter(file_name="zz-import.txt").exists()
    elif route == "delete_attachment":
        assert response.status_code == 403, text[:300]
        assert body["message"] == REFUSED_ATTACHMENT
        assert File.objects.filter(file_url=URL, attached_to_name=document.name).exists()
    elif route == "preview":
        assert response.status_code == 403, text[:300]
        assert body["exc_type"] == "PermissionError"
        assert body["message"] == f"Not permitted to read Data Import {document.name}"
    else:
        assert response.status_code == 403, (route, text[:300])
        assert body["exc_type"] == "PermissionError", route
        assert body["message"] == f"No permission for Data Import {document.name}", route
    assert DataImport.objects.count() == count
    assert _state(document.name) == before, route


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
    # Stored as well as answered (no file was sent, so payload_count stays 0).
    stored = DataImport.objects.get(pk=created["name"])
    assert (stored.status, stored.template_warnings, stored.payload_count) == ("Pending", "", 0)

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
    stored = DataImport.objects.get(pk=created["name"])
    assert (stored.status, stored.template_warnings, stored.payload_count, stored.mute_emails) == (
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
    # And through `search/`, GET and POST: `filters` naming it is refused; `or_filters` is not a
    # search input (the old `search_link` takes none, `backend/crm_app/api/client.py:653-661`; v2
    # builds its own from `txt`, `core/mixins/search.py:63-69`), so it is ignored and the answer is
    # the plain search's.
    condition = json.dumps([["job_claimed_at", "is", "set"]])
    plain = [{"value": document.name, "description": ""}]
    for send in (
        lambda params: client.get(f"{IMPORTS}search/", params),
        lambda params: client.post(f"{IMPORTS}search/", params, format="json"),
    ):
        refused_search = send({"txt": "Contact", "filters": condition})
        assert (refused_search.status_code, refused_search.json()["message"]) == (
            400, "Cannot filter on 'job_claimed_at'",
        )
        ignored = send({"txt": "Contact", "or_filters": condition})
        assert (ignored.status_code, ignored.json()) == (200, {"message": plain})
    value = client.get(f"{IMPORTS}value/", {"fieldname": "job_claimed_at", "filters": json.dumps({"name": document.name})})
    assert (value.status_code, value.json()["message"]) == (417, "Field 'job_claimed_at' is not readable")
    # A client's value for it is not written.
    client.patch(_detail(document.name), {"job_claimed_at": None}, format="json")
    assert DataImport.objects.get(pk=document.name).job_claimed_at is not None
