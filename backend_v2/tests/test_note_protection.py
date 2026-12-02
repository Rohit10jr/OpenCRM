"""FCRM Note's rule through every route (specs/ACTIVITIES.md §6 matrix, act-2; the shape of
Codex R-55 F3).

PE-55: a CRM role first, then nothing more: `backend/` registers no rule for FCRM Note, and a
note **never follows its lead or deal** (upstream's role table, `fcrm_note.json:58-93`; spec
§4), and may name none at all. Rename is served: `fcrm_note.json` sets `allow_rename` (PE-24).
Link search matches `name` and `title` (A-12). Notes serve no bulk action and no linked
documents (the Notes page offers neither). New tests: `backend/` has no rule to test.

Each test runs every route for one caller over one kind of parent, on a fresh note per route,
and asserts the status, the body and the rows after it.
"""

import csv
import io
import json

import pytest

from activities.models import FCRMNote
from sales.models import CRMDeal, CRMDealStatus, CRMLead

pytestmark = pytest.mark.django_db

NOTES = "/api/v1/notes/"
CALLERS = ["outsider", "alice", "sales_manager", "system_manager", "administrator"]
PARENTS = ["visible_lead", "hidden_lead", "hidden_deal", "none"]
ROUTES = [
    "list", "search_get", "search_post", "value", "read", "patch", "permissions", "rename",
    "delete", "create", "export_get", "export_post", "list_view_get", "list_view_post",
]
TITLE = "ZZ Matrix note"
#: The export's columns and their labels, as the Notes page asks for them (Codex R-56 F2).
EXPORT_FIELDS = ["title", "content", "reference_doctype", "reference_docname"]
EXPORT_HEADER = ["Sr", "Title", "Content", "Reference Document Type", "Reference Doc"]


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


def _note(administrator, parent):
    doctype, docname = parent
    row = FCRMNote(title=TITLE, content="<p>n</p>", reference_doctype=doctype, reference_docname=docname)
    row.save(user=administrator)
    return row


def _call(client, route, name):
    fields = json.dumps(["name", "title"])
    view = {"filters": {}, "order_by": "modified desc", "view": {"view_type": "list"}}
    if route == "list":
        return client.get(NOTES, {"fields": fields})
    if route == "search_get":
        return client.get(f"{NOTES}search/", {"txt": "ZZ Matrix"})
    if route == "search_post":
        return client.post(f"{NOTES}search/", {"txt": "ZZ Matrix"}, format="json")
    if route == "value":
        return client.get(f"{NOTES}value/", {"fieldname": "title", "filters": json.dumps({"name": name})})
    if route == "read":
        return client.get(f"{NOTES}{name}/")
    if route == "patch":
        return client.patch(f"{NOTES}{name}/", {"content": "<p>changed</p>"}, format="json")
    if route == "permissions":
        return client.get(f"{NOTES}{name}/permissions/")
    if route == "rename":
        return client.post(f"{NOTES}{name}/rename/", {"new_name": f"{name}-2"}, format="json")
    if route == "delete":
        return client.delete(f"{NOTES}{name}/")
    if route == "create":
        return client.post(NOTES, {"title": "ZZ Created"}, format="json")
    export = {"fields": json.dumps(EXPORT_FIELDS), "file_format_type": "CSV", "title": "FCRM Note"}
    if route == "export_get":
        return client.get(f"{NOTES}export/", export)
    if route == "export_post":
        return client.post(f"{NOTES}export/", export, format="json")
    if route == "list_view_get":
        return client.get(
            f"{NOTES}list-view/",
            {"filters": "{}", "order_by": "modified desc", "view": json.dumps(view["view"])},
        )
    return client.post(f"{NOTES}list-view/", view, format="json")


def _csv(response):
    return list(csv.reader(io.StringIO(response.content.decode("utf-8"))))


def _check_allowed(route, response, note):
    """A CRM role: 200, the answer, and the rows after it."""
    text = response.content.decode()
    assert response.status_code == 200, (route, text[:300])
    body = response.json() if not route.startswith("export") else None
    stored = FCRMNote.objects.filter(pk=note.pk).first()
    if route == "list":
        assert {"name": note.pk, "title": TITLE} in body["message"], route
    elif route.startswith("search"):
        assert any(note.pk == row.get("value", row.get("name")) for row in body["message"]), route
    elif route == "value":
        assert body["message"] == {"title": TITLE}
    elif route == "read":
        assert body["message"]["name"] == note.pk and body["message"]["title"] == TITLE
    elif route == "patch":
        assert body["message"]["content"] == "<p>changed</p>" and stored.content == "<p>changed</p>"
    elif route == "permissions":
        assert all(body["message"]["permissions"].values()), body
    elif route == "rename":
        assert body["message"] == f"{note.pk}-2"
        assert stored is None and FCRMNote.objects.filter(pk=f"{note.pk}-2").exists()
    elif route == "delete":
        assert stored is None
    elif route == "create":
        created = FCRMNote.objects.get(title="ZZ Created")
        assert body["message"]["name"] == created.pk
    elif route.startswith("export"):
        assert response["Content-Type"].startswith("text/csv"), route
        assert response["Content-Disposition"] == 'attachment; filename="FCRM Note.csv"', route
        # The content's HTML is stripped, as the old export's `handle_html` does.
        assert _csv(response) == [EXPORT_HEADER, ["1", TITLE, "n", note.reference_doctype, note.reference_docname]]
    else:
        assert TITLE in text, route
    if route not in ("patch", "rename", "delete"):
        assert stored is not None and stored.content == "<p>n</p>", route


def _check_refused(route, response, note):
    """No CRM role: nothing listed, every action refused, the rows as they were."""
    text = response.content.decode()
    body = response.json() if not route.startswith("export") else None
    stored = FCRMNote.objects.get(pk=note.pk)
    assert stored.content == "<p>n</p>" and stored.title == TITLE, route
    assert not FCRMNote.objects.filter(title="ZZ Created").exists()
    if route in ("list", "search_get", "search_post"):
        assert response.status_code == 200 and body["message"] == [], route
    elif route == "value":
        assert response.status_code == 200 and body["message"] == {}, route
    elif route == "rename":
        assert response.status_code == 417
        assert body["message"] == f"You need write permission on FCRM Note {note.pk} to rename"
    elif route == "create":
        assert response.status_code == 403 and body["message"] == "Not permitted to create FCRM Note"
    elif route.startswith("export"):
        # The list rule: an export with the header and no row.
        assert response.status_code == 200, (route, text[:300])
        assert response["Content-Disposition"] == 'attachment; filename="FCRM Note.csv"', route
        assert _csv(response) == [EXPORT_HEADER], route
    elif route.startswith("list_view"):
        # The list rule: an empty list view.
        assert response.status_code == 200, (route, text[:300])
        assert TITLE not in text, route
    else:
        assert response.status_code == 403, (route, text[:300])
        assert body["message"] == f"No permission for FCRM Note {note.pk}", route


@pytest.mark.parametrize("parent", PARENTS)
@pytest.mark.parametrize("caller", CALLERS)
def test_every_note_route_for_each_caller(request, api_as, administrator, parents, caller, parent):
    client = api_as(request.getfixturevalue(caller))
    for route in ROUTES:
        FCRMNote.objects.all().delete()
        note = _note(administrator, parents[parent])
        response = _call(client, route, note.pk)
        if caller == "outsider":
            _check_refused(route, response, note)
        else:
            _check_allowed(route, response, note)


def test_the_bulk_actions_and_linked_documents_are_not_served(api_as, administrator, parents):
    note = _note(administrator, parents["none"])
    client = api_as(administrator)
    for path in ("bulk-delete/", "bulk-update/", f"{note.pk}/linked-documents/"):
        assert client.get(f"{NOTES}{path}").status_code == 404, path


def test_a_new_note_names_a_lead_by_default(api_as, alice):
    """`reference_doctype` defaults to `CRM Lead` (`fcrm_note.json`; old `core_sales.py:1254-1256`)."""
    response = api_as(alice).post(NOTES, {"title": "ZZ Default"}, format="json")
    assert response.json()["message"]["reference_doctype"] == "CRM Lead"
