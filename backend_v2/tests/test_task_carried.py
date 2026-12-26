"""CRM Task's carried cases (specs/ACTIVITIES.md §6, §9-§13, act-1).

Ported (REBUILD_PLAN S14) from ``backend/tests/``: `test_crm_models.py:260` (the CRM Task
part), `test_bulk_edit_fields.py:26`, `:33`, `:40`, `:51`, `test_export_query.py:55`,
`:68`, `:84`, `:91`, `:100`, `:122`, `test_kanban_defaults.py:23-33` (the CRM Task part),
`:36`, `test_name_lookup.py:35`, `:43`, `test_list_definitions.py:26`,
`test_crm_behaviour.py:493`, `test_delete_dialog_links.py:55`, `:65`, `:82` (their CRM Task
parts), `test_unlink_linked_docs.py:19`, `test_delete_link_check.py:74`, `:82` (the CRM Task
parameter), `:172`, `:190`, `:202`, `:212`, `test_phase4_metadata.py:362`, `:716`, `:744`
(the CRM Task parameter); expected answers unchanged.

The old method paths become the resources' routes: `get_fields` is `meta/fields/`,
`export_query` `tasks/export/` (`doctype` leaves the input), `get_data` `tasks/list-view/`,
`frappe.client.get` and `GET /api/resource/...` the record's GET, `PUT /api/resource/...` its
PATCH, `frappe.client.delete` and `DELETE /api/resource/...` its DELETE,
`get_linked_docs_of_document` `<resource>/<name>/linked-documents/` (GET) and
`remove_linked_doc_reference` the same route (POST), whose source record, the document being
deleted, is the one in the URL (PE-26), `delete_bulk_docs` `<resource>/bulk-delete/`, answered
per item under PE-40, and `fetch_rows` the task list. `test_export_query.py:135` (the two
formatting helpers) is already ported by `core/tests/test_export.py`. Documents are saved
through the model as their user; the lead and deal statuses are `sales/0002`'s.
"""

import csv
import io
import json
import zipfile
from urllib.parse import quote

import pytest

from activities.list_views import TaskListView
from activities.models import CRMTask
from contacts.models import Contact
from notifications.models import CRMNotification
from sales.models import CRMContacts, CRMDeal, CRMDealStatus, CRMLead, CRMLeadStatus

pytestmark = pytest.mark.django_db

TASKS = "/api/v1/tasks/"
DEALS = "/api/v1/deals/"
LEADS = "/api/v1/leads/"


def at(base, name, action=""):
    return f"{base}{quote(str(name))}/{action}"


def make_task(user, **fields):
    task = CRMTask(**fields)
    task.save(user=user)
    return task


def make_deal(user, **fields):
    fields.setdefault("status", CRMDealStatus.objects.get(pk="Qualification"))
    deal = CRMDeal(**fields)
    deal.save(user=user)
    return deal


def list_view(client, **inputs):
    inputs.setdefault("filters", {})
    inputs.setdefault("order_by", "modified desc")
    response = client.post(f"{TASKS}list-view/", inputs, format="json")
    assert response.status_code == 200, response.content[:300]
    return response.json()["message"]


def linked(client, base, name):
    response = client.get(at(base, name, "linked-documents/"))
    assert response.status_code == 200, response.content[:300]
    return [(row["reference_doctype"], row["reference_docname"]) for row in response.json()["message"]]


def unlink(client, base, name, items, **extra):
    return client.post(at(base, name, "linked-documents/"), {"items": items, **extra}, format="json")


# --- test_crm_models.py:260 ------------------------------------------------------------------


def test_the_three_autoincrement_doctypes_have_integer_pks():
    """PHASE_0_FOUNDATION.md section 2 - "genuinely integer PKs". The CRM Task part; CRM
    View Settings is CONFIGURATION's."""
    assert CRMTask._meta.pk.get_internal_type() == "BigAutoField", "CRM Task"


# --- test_bulk_edit_fields.py:26, :33, :40, :51 ----------------------------------------------


def get_fields(client, **params):
    response = client.get("/api/v1/meta/fields/", {"doctype": "CRM Task", **params})
    assert response.status_code == 200, response.content[:300]
    return response.json()["message"]


def dialog_options(fields):
    """``EditValueModal.vue:76-82``: what survives the dialog's own filter."""
    return [f["fieldname"] for f in fields if f["hidden"] == 0 and f["read_only"] == 0]


def test_the_bulk_edit_dropdown_has_the_tasks_fields(auth_api):
    fields = get_fields(auth_api)
    offered = dialog_options(fields)
    for fieldname in ("title", "status", "priority", "due_date", "assigned_to"):
        assert fieldname in offered, fieldname


def test_every_row_carries_the_flags_the_dialog_reads(auth_api):
    for field in get_fields(auth_api):
        assert field["hidden"] in (0, 1) and field["read_only"] in (0, 1), field
        for key in ("reqd", "options", "description", "default", "label", "fieldtype"):
            assert key in field, (key, field)


def test_labels_order_and_options_are_the_doctypes_not_the_models(auth_api):
    fields = {f["fieldname"]: f for f in get_fields(auth_api)}
    assert fields["title"]["label"] == "Title" and fields["title"]["reqd"] == 1
    assert fields["priority"]["fieldtype"] == "Select"
    assert fields["priority"]["options"] == "Low\nMedium\nHigh"
    assert fields["assigned_to"]["fieldtype"] == "Link"
    assert fields["assigned_to"]["options"] == "User"
    names = [f["fieldname"] for f in get_fields(auth_api)]
    assert names.index("title") < names.index("priority") < names.index("due_date")


def test_layout_breaks_are_left_out_unless_every_type_is_asked_for(auth_api):
    """``no_value_fields``: a Column Break has no value to edit. The settings page asks
    for all of them, because it lays its form out from the breaks."""
    default = {f["fieldtype"] for f in get_fields(auth_api)}
    assert not default & {"Section Break", "Column Break", "Tab Break"}

    everything = {f["fieldtype"] for f in get_fields(auth_api, allow_all_fieldtypes=True)}
    assert "Column Break" in everything


# --- test_export_query.py:55, :68, :84, :91, :100, :122 --------------------------------------

COLUMNS = ["title", "status", "priority", "due_date", "assigned_to", "modified"]


@pytest.fixture
def tasks(administrator):
    return [
        make_task(administrator, title="ZZ Call the client", status="Todo", priority="High"),
        make_task(administrator, title="ZZ Send the quote", status="Backlog", priority="Low"),
    ]


def export(client, **params):
    """The dialog's request: the list's columns, filters and order, plus the format."""
    query = {
        "file_format_type": "CSV",
        "title": "CRM Task",
        "fields": json.dumps(COLUMNS),
        "filters": json.dumps({}),
        "order_by": "modified desc",
        "page_length": 20,
        "start": 0,
        "view": "Report",
        "with_comment_count": 1,
    }
    query.update(params)
    return client.get(f"{TASKS}export/", query)


def rows_of(response) -> list[list[str]]:
    return list(csv.reader(io.StringIO(response.content.decode("utf-8"))))


def test_csv_export_of_the_task_list(api_as, administrator, tasks):
    response = export(api_as(administrator))
    assert response.status_code == 200, response.content[:300]
    assert response["Content-Type"].startswith("text/csv")
    assert response["Content-Disposition"] == 'attachment; filename="CRM Task.csv"'

    rows = rows_of(response)
    assert rows[0] == ["Sr", "Title", "Status", "Priority", "Due Date", "Assigned To", "Last Updated On"]
    titles = [row[1] for row in rows[1:]]
    assert "ZZ Call the client" in titles and "ZZ Send the quote" in titles
    assert [row[0] for row in rows[1:]][:2] == ["1", "2"]


def test_excel_export_is_a_workbook(api_as, administrator, tasks):
    pytest.importorskip("xlsxwriter")
    response = export(api_as(administrator), file_format_type="Excel")
    assert response.status_code == 200, response.content[:300]
    assert response["Content-Type"] == (
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    )
    assert response["Content-Disposition"] == 'attachment; filename="CRM Task.xlsx"'

    with zipfile.ZipFile(io.BytesIO(response.content)) as book:
        names = book.namelist()
        assert "xl/worksheets/sheet1.xml" in names
        strings = book.read("xl/sharedStrings.xml").decode("utf-8")
    assert "Title" in strings and "ZZ Call the client" in strings


def test_ticked_rows_export_only_those(api_as, administrator, tasks):
    """``selected_items`` replaces the filters with ``name in`` (reportview.py:488-489)."""
    response = export(api_as(administrator), selected_items=json.dumps([tasks[1].pk]))
    rows = rows_of(response)
    assert [row[1] for row in rows[1:]] == ["ZZ Send the quote"]


def test_the_views_filters_and_order_apply(api_as, administrator, tasks):
    response = export(api_as(administrator), filters=json.dumps({"status": "Todo"}))
    assert [row[1] for row in rows_of(response)[1:]] == ["ZZ Call the client"]

    ordered = export(api_as(administrator), order_by="title asc")
    titles = [row[1] for row in rows_of(ordered)[1:] if row[1].startswith("ZZ")]
    assert titles == sorted(titles)


def test_page_length_does_not_cut_the_export(api_as, administrator, tasks):
    """Upstream drops ``limit_page_length`` for an export: every matching row."""
    response = export(api_as(administrator), page_length=1)
    assert len([row for row in rows_of(response)[1:] if row[1].startswith("ZZ")]) == 2


def test_an_unknown_column_is_refused_not_dropped(api_as, administrator, tasks):
    response = export(api_as(administrator), fields=json.dumps(["title", "nonsense"]))
    assert response.status_code == 417


# --- test_kanban_defaults.py:23-33 (the CRM Task part), :36 ----------------------------------


def test_the_three_doctypes_declare_upstreams_kanban_defaults():
    """The CRM Task part; CRM Lead's is `test_lead_shared_actions.py`'s, CRM Deal's
    `test_deal_shared_actions.py`'s."""
    expected = {
        "CRM Task": ("status", "title", ["description", "priority", "creation"]),
    }
    for doctype, (column_field, title_field, fields) in expected.items():
        settings = TaskListView.default_kanban_settings()
        assert settings["column_field"] == column_field, doctype
        assert settings["title_field"] == title_field, doctype
        assert json.loads(settings["kanban_fields"]) == fields, doctype


def test_a_task_card_carries_its_description_priority_and_age(api_as, administrator):
    """``Tasks.vue`` renders each name in ``kanban_fields`` off the card's row, so the
    row must carry them; the title is the task's title, not its number."""
    make_task(administrator, title="ZZ Kanban", description="<p>call back</p>", priority="High", status="Todo")
    result = list_view(api_as(administrator), column_field="status", view={"view_type": "kanban"})

    assert result["title_field"] == "title"
    assert result["kanban_fields"] == ["description", "priority", "creation"]
    todo = next(entry for entry in result["data"] if entry["column"]["name"] == "Todo")
    card = next(row for row in todo["data"] if row["title"] == "ZZ Kanban")
    assert card["description"] == "<p>call back</p>" and card["priority"] == "High"
    assert card["creation"] and card["reference_docname"] == ""


# --- test_name_lookup.py:35, :43 -------------------------------------------------------------

PLACEHOLDER = "{{old_tasks.response.body.$.data[0].name}}"  # what REST Client sent


@pytest.mark.parametrize("method", ["get", "patch", "delete"])
def test_the_resource_route_answers_404(auth_api, method):
    response = getattr(auth_api, method)(at(TASKS, PLACEHOLDER), {}, format="json")
    assert response.status_code == 404, response.content[:300]
    assert response.json()["exc_type"] == "DoesNotExistError"


def test_the_method_endpoints_answer_404_too(auth_api):
    response = auth_api.get(at(TASKS, PLACEHOLDER))
    assert response.status_code == 404, response.content[:300]
    assert response.json()["exc_type"] == "DoesNotExistError"

    response = auth_api.get(at(TASKS, PLACEHOLDER, "linked-documents/"))
    assert response.status_code == 404, response.content[:300]


# --- test_list_definitions.py:26 -------------------------------------------------------------


def test_task_columns_and_rows(alice, auth_api):
    make_task(alice, title="ZZ Call back", status="Todo", priority="Medium")
    result = list_view(auth_api)
    assert [c["key"] for c in result["columns"]] == [
        "title", "status", "priority", "due_date", "assigned_to", "modified"
    ]
    for key in ("description", "assigned_to", "reference_doctype", "reference_docname"):
        assert key in result["rows"]
    assert result["data"][0]["title"] == "ZZ Call back"


# --- test_crm_behaviour.py:493 ---------------------------------------------------------------


def test_task_gets_an_integer_pk(alice):
    task = make_task(alice, title="Call back")
    assert isinstance(task.pk, int)


# --- test_delete_dialog_links.py:55, :65, :82 (the CRM Task parts) ---------------------------


@pytest.fixture
def dialog_deal(administrator, alice):
    """A deal as the dialog makes it: one contact row and one task. The old fixture also
    added a comment, whose cases are Comment's (ACTIVITIES, not act-1)."""
    contact = Contact.objects.create_for_user(user=administrator, first_name="ZZ Dialog")
    deal = make_deal(administrator, deal_owner=alice)
    CRMContacts(parent_deal=deal, contact=contact, is_primary=True).save(user=administrator)
    make_task(administrator, title="ZZ follow up", reference_doctype="CRM Deal", reference_docname=deal.pk)
    return deal


def test_a_deals_own_contact_row_and_its_comments_are_not_linked_documents(api_as, administrator, dialog_deal):
    deal = dialog_deal
    task = CRMTask.objects.get(reference_docname=deal.pk)
    rows = linked(api_as(administrator), DEALS, deal.pk)
    assert ("CRM Task", str(task.pk)) in rows
    # The task's creation may notify the deal's owner; a CRM Notification is a linked
    # document upstream lists too. What must be absent is the deal's own row.
    assert {doctype for doctype, _ in rows} <= {"CRM Task", "CRM Notification"}


def test_unlink_all_then_delete_works_and_the_comment_goes_with_the_deal(api_as, administrator, dialog_deal):
    """The page dialog's Unlink path: before the fix the contact row stayed listed, so
    the Delete button never showed. The comment assertions are Comment's."""
    deal = dialog_deal
    client = api_as(administrator)
    items = [{"doctype": d, "docname": n} for d, n in linked(client, DEALS, deal.pk)]
    response = unlink(client, DEALS, deal.pk, items, remove_contact=False, delete=False)
    assert response.status_code == 200 and response.json()["message"] == "success"
    assert linked(client, DEALS, deal.pk) == []

    response = client.delete(at(DEALS, deal.pk))
    assert response.status_code == 200, response.content[:300]
    assert not CRMDeal.objects.filter(pk=deal.pk).exists()
    assert CRMTask.objects.get(title="ZZ follow up").reference_docname == ""


def test_bulk_delete_deletes_the_comments_instead_of_orphaning_them(api_as, administrator, dialog_deal):
    """The comment assertion is Comment's; the answer is PE-40's per-item report."""
    deal = dialog_deal
    client = api_as(administrator)
    response = client.post(f"{DEALS}bulk-delete/", {"items": [deal.pk], "delete_linked": False}, format="json")
    assert response.status_code == 200, response.content[:300]
    assert not CRMDeal.objects.filter(pk=deal.pk).exists()
    assert CRMTask.objects.get(title="ZZ follow up").reference_docname == ""


# --- test_unlink_linked_docs.py:19 -----------------------------------------------------------


def test_unlink_clears_the_reference_pair_of_a_task(api_as, administrator, alice):
    """What it was written for: a lead's tasks, notes and calls."""
    lead = CRMLead(first_name="ZZ Unlink", lead_owner=alice, status=CRMLeadStatus.objects.get(pk="New"))
    lead.save(user=administrator)
    task = make_task(
        administrator, title="ZZ follow up", reference_doctype="CRM Lead", reference_docname=lead.name
    )
    client = api_as(administrator)
    response = unlink(client, LEADS, lead.pk, [{"doctype": "CRM Task", "docname": task.pk}])
    assert response.status_code == 200 and response.json()["message"] == "success"
    task.refresh_from_db()
    assert (task.reference_doctype, task.reference_docname) == ("", "")


# --- test_delete_link_check.py:74, :82 (the CRM Task parameter), :172, :190, :202, :212 ------


@pytest.fixture
def deal(alice):
    """A deal alice owns and made herself, so no assignment notification points at it."""
    return make_deal(alice, deal_owner=alice)


def _refusal(response, message):
    assert response.status_code == 417, response.content[:300]
    body = response.json()
    assert body["exc_type"] == "LinkExistsError"
    assert body["message"] == message


def _make_referrer(kind, deal, alice):
    """The CRM Task kind; FCRM Note and CRM Call Log are act-2's and act-3's."""
    assert kind == "CRM Task"
    return make_task(alice, title="ZZ follow up", reference_doctype="CRM Deal", reference_docname=deal.pk)


@pytest.mark.parametrize("kind", ["CRM Task"])
def test_client_delete_is_refused_while_a_reference_remains(api_as, administrator, alice, deal, kind):
    referrer = _make_referrer(kind, deal, alice)
    response = api_as(administrator).delete(at(DEALS, deal.pk))
    _refusal(response, f"Cannot delete or cancel because CRM Deal {deal.pk} is linked with {kind} {referrer.pk}")
    assert CRMDeal.objects.filter(pk=deal.pk).exists()


@pytest.mark.parametrize("kind", ["CRM Task"])
def test_resource_delete_is_refused_while_a_reference_remains(api_as, administrator, alice, deal, kind):
    referrer = _make_referrer(kind, deal, alice)
    response = api_as(administrator).delete(at(DEALS, deal.pk))
    _refusal(response, f"Cannot delete or cancel because CRM Deal {deal.pk} is linked with {kind} {referrer.pk}")
    assert CRMDeal.objects.filter(pk=deal.pk).exists()


def test_the_dialogs_unlink_then_delete_still_works(api_as, alice, deal):
    task = _make_referrer("CRM Task", deal, alice)
    client = api_as(alice)
    response = client.get(at(DEALS, deal.pk, "linked-documents/"))
    items = [
        {"doctype": row["reference_doctype"], "docname": row["reference_docname"]}
        for row in response.json()["message"]
    ]
    assert items == [{"doctype": "CRM Task", "docname": str(task.pk)}]
    response = unlink(client, DEALS, deal.pk, items, remove_contact=False, delete=False)
    assert response.status_code == 200

    response = client.delete(at(DEALS, deal.pk))
    assert response.status_code == 200, response.content[:300]
    assert not CRMDeal.objects.filter(pk=deal.pk).exists()
    assert CRMTask.objects.get(pk=task.pk).reference_docname == ""


def test_the_dialogs_delete_all_then_delete_still_works(api_as, alice, deal):
    task = _make_referrer("CRM Task", deal, alice)
    items = [{"doctype": "CRM Task", "docname": str(task.pk)}]
    client = api_as(alice)
    response = unlink(client, DEALS, deal.pk, items, remove_contact=False, delete=True)
    assert response.status_code == 200
    assert not CRMTask.objects.filter(pk=task.pk).exists()

    response = client.delete(at(DEALS, deal.pk))
    assert response.status_code == 200, response.content[:300]


def test_bulk_delete_clears_the_references_it_can_see_and_deletes(api_as, alice, deal):
    task = _make_referrer("CRM Task", deal, alice)
    response = api_as(alice).post(f"{DEALS}bulk-delete/", {"items": [deal.pk], "delete_linked": True}, format="json")
    assert response.status_code == 200, response.content[:300]
    assert not CRMDeal.objects.filter(pk=deal.pk).exists()
    assert not CRMTask.objects.filter(pk=task.pk).exists()


def test_deleting_a_linked_document_that_is_itself_referenced_is_skipped(api_as, alice, bob, deal):
    """``remove_linked_doc_reference`` deletes each item with ``frappe.delete_doc`` and
    skips the one that raises (``crm/api/doc.py:780-790``): a task a notification points
    at stays, unlinked."""
    task = _make_referrer("CRM Task", deal, alice)
    CRMNotification(
        type="Assignment", from_user=bob, to_user=alice, message="assigned",
        notification_type_doctype="CRM Task", notification_type_doc=task.pk,
    ).save(user=bob)
    items = [{"doctype": "CRM Task", "docname": str(task.pk)}]
    response = unlink(api_as(alice), DEALS, deal.pk, items, remove_contact=False, delete=True)
    assert response.status_code == 200 and response.json()["message"] == "success"
    assert CRMTask.objects.get(pk=task.pk).reference_docname == ""


# --- test_phase4_metadata.py:362, :716, :744 (the CRM Task parameter) ------------------------


def test_kanban_columns_from_select_options(auth_api):
    """``CRM Task.status`` is a Select, so its options are the columns."""
    result = list_view(auth_api, view={"view_type": "kanban"}, column_field="status")
    assert [c["name"] for c in result["kanban_columns"]] == [
        "Backlog", "Todo", "In Progress", "Done", "Canceled",
    ]


def meta_names(client, route, doctype):
    response = client.get(f"/api/v1/meta/{route}/", {"doctype": doctype})
    assert response.status_code == 200, response.content[:300]
    return [f["fieldname"] for f in response.json()["message"]]


@pytest.mark.parametrize("doctype", ["CRM Task"])
def test_every_filterable_field_is_actually_filterable(doctype, auth_api):
    """C7 moved the allowlists off the Django model and onto the DocType JSON.

    That is right, but it introduces a way to be wrong that did not exist before: a
    field present in the JSON but never materialised as a column would now be offered
    in the filter dropdown and then 417 when used. Every advertised field is exercised
    against the real query layer. (The CRM Task parameter; the list route answers
    anything but 200 where the old query raised.)
    """
    failures = []
    for fieldname in meta_names(auth_api, "filterable-fields", doctype):
        response = auth_api.get(
            TASKS,
            {"fields": json.dumps(["name"]), "filters": json.dumps({fieldname: ["is", "set"]}), "limit_page_length": 1},
        )
        if response.status_code != 200:
            failures.append(f"{fieldname}: {response.json().get('message')}")
    assert not failures, f"{doctype} advertises unfilterable fields: {failures}"


@pytest.mark.parametrize("doctype", ["CRM Task"])
def test_every_group_by_field_is_actually_orderable(doctype, auth_api):
    """Same risk on the group-by list, which the UI turns into an ``order_by``."""
    failures = []
    for fieldname in meta_names(auth_api, "group-by-fields", doctype):
        response = auth_api.get(
            TASKS, {"fields": json.dumps(["name"]), "order_by": f"{fieldname} asc", "limit_page_length": 1}
        )
        if response.status_code != 200:
            failures.append(f"{fieldname}: {response.json().get('message')}")
    assert not failures, f"{doctype} advertises ungroupable fields: {failures}"
