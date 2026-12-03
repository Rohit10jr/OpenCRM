"""CRM Call Log's rule through every route (specs/ACTIVITIES.md §6 matrix, act-3).

PE-55: a CRM role first, then nothing more: `backend/` registers no rule for CRM Call Log,
and a call **never follows its lead or deal** (upstream's role table,
`crm_call_log.json:168-203`; spec §4). So a Sales User reads and writes a call naming a lead
or deal she may not see, and a caller with no CRM role lists nothing and is refused every
record route, create, the shared actions, the list view, the four call-log actions (with the
record route's sentence, "No permission for CRM Call Log {name}") and the two phone lookups
(403 "Not permitted"). Rename is served: `crm_call_log.json` sets `allow_rename` (PE-24).
New tests: `backend/` has no rule to test.

Each matrix test runs every route for one caller over one kind of parent (a lead the caller
owns, a hidden lead, a hidden deal, nothing), on a fresh call per route, and asserts the
status, the body and the rows after it (the shape of Codex R-55 F3).
"""

import json
from urllib.parse import quote

import pytest

from activities.models import CRMCallLog, CRMTask, FCRMNote
from contacts.models import DynamicLink
from sales.models import CRMDeal, CRMDealStatus, CRMLead

pytestmark = pytest.mark.django_db

CALLS = "/api/v1/call-logs/"
TELEPHONY = "/api/v1/telephony/"
CALLERS = ["outsider", "alice", "sales_manager", "system_manager", "administrator"]
PARENTS = ["visible_lead", "hidden_lead", "hidden_deal", "none"]
ROUTES = [
    "list", "search_get", "search_post", "value", "read", "patch", "permissions", "rename",
    "delete", "create", "bulk_delete", "export_get", "export_post", "list_view_get",
    "list_view_post", "linked_get", "unlink_post", "details", "create_lead", "add_note",
    "add_task", "contact_by_number", "record_by_number",
]
CALL_ID = "CA-matrix-1"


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
    lead = CRMLead(first_name="ZZ Hidden", lead_owner=stranger, mobile_no="+919876543210")
    lead.save(user=stranger)
    deal = CRMDeal(status=CRMDealStatus.objects.get(pk="Qualification"), deal_owner=stranger)
    deal.save(user=stranger)
    return lead, deal


@pytest.fixture
def parents(alice, hidden_parents):
    mine = CRMLead(first_name="ZZ Mine", lead_owner=alice)
    mine.save(user=alice)
    lead, deal = hidden_parents
    return {
        "visible_lead": ("CRM Lead", mine.pk),
        "hidden_lead": ("CRM Lead", lead.pk),
        "hidden_deal": ("CRM Deal", deal.pk),
        "none": ("", ""),
    }


def _make_call(administrator, parent):
    doctype, docname = parent
    row = CRMCallLog(
        id=CALL_ID, status="Completed", type="Outgoing", reference_doctype=doctype,
        reference_docname=docname, **{"from": "+1 111", "to": "+1 222"},
    )
    row.save(user=administrator)
    return row


@pytest.fixture
def call(administrator, parents):
    return _make_call(administrator, parents["hidden_lead"])


def _call(client, route, name):
    at = f"{CALLS}{quote(str(name))}/"
    if route == "list":
        return client.get(CALLS, {"fields": json.dumps(["name", "status"])})
    if route == "search_get":
        return client.get(f"{CALLS}search/", {"txt": str(name)})
    if route == "search_post":
        return client.post(f"{CALLS}search/", {"txt": str(name)}, format="json")
    if route == "value":
        return client.get(f"{CALLS}value/", {"fieldname": "status", "filters": json.dumps({"name": name})})
    if route == "read":
        return client.get(at)
    if route == "patch":
        return client.patch(at, {"status": "Failed"}, format="json")
    if route == "permissions":
        return client.get(f"{at}permissions/")
    if route == "rename":
        return client.post(f"{at}rename/", {"new_name": f"{name}-2"}, format="json")
    if route == "delete":
        return client.delete(at)
    if route == "create":
        return client.post(
            CALLS,
            {"id": "CA-created", "status": "Completed", "type": "Incoming", "from": "+1 333", "to": "+1 444"},
            format="json",
        )
    if route == "bulk_delete":
        return client.post(f"{CALLS}bulk-delete/", {"items": [name]}, format="json")
    fields = json.dumps(["name", "status"])
    view = {"filters": {}, "order_by": "modified desc", "view": {"view_type": "list"}}
    if route == "export_get":
        return client.get(f"{CALLS}export/", {"fields": fields, "file_format_type": "CSV"})
    if route == "export_post":
        return client.post(f"{CALLS}export/", {"fields": fields, "file_format_type": "CSV"}, format="json")
    if route == "list_view_get":
        return client.get(
            f"{CALLS}list-view/",
            {"filters": "{}", "order_by": "modified desc", "view": json.dumps(view["view"])},
        )
    if route == "list_view_post":
        return client.post(f"{CALLS}list-view/", view, format="json")
    if route == "linked_get":
        return client.get(f"{at}linked-documents/")
    if route == "unlink_post":
        return client.post(f"{at}linked-documents/", {"items": [], "delete": False}, format="json")
    if route == "details":
        return client.get(f"{at}details/")
    if route == "create_lead":
        return client.post(f"{at}create-lead/", {"lead_details": {"first_name": "ZZ From call"}}, format="json")
    if route == "add_note":
        return client.post(f"{at}add-note/", {"note": {"title": "ZZ Call note", "content": "<p>n</p>"}}, format="json")
    if route == "add_task":
        return client.post(f"{at}add-task/", {"task": {"title": "ZZ Call task", "status": "Todo"}}, format="json")
    if route == "contact_by_number":
        return client.get(f"{TELEPHONY}contact-by-number/", {"phone_number": "+919876543210"})
    return client.get(f"{TELEPHONY}record-by-number/", {"number": "+919876543210"})


def _linked(call_pk, doctype):
    return DynamicLink.objects.filter(parenttype="CRM Call Log", parent=call_pk, link_doctype=doctype).exists()


def _check(caller, route, response, call, lead, parent):
    """Every CRM role uses the call whatever it names; a caller with no CRM role is refused,
    and the rows are as they were after a refused write."""
    body = response.json() if not route.startswith("export") else None
    stored = CRMCallLog.objects.filter(pk=call.pk).first()

    if caller != "outsider":
        assert response.status_code == 200, (route, response.content[:300])
        if route in ("list", "search_get", "search_post") or route.startswith(("export", "list_view")):
            assert CALL_ID in response.content.decode(), route
        elif route == "value":
            assert body["message"] == {"status": "Completed"}
        elif route == "delete":
            assert stored is None
        elif route == "bulk_delete":
            assert body["message"] == {"deleted": [CALL_ID], "failed": []} and stored is None
        elif route == "rename":
            assert stored is None and CRMCallLog.objects.filter(pk=f"{CALL_ID}-2").exists()
        elif route == "patch":
            assert body["message"]["status"] == "Failed" and stored.status == "Failed"
        elif route == "create":
            assert body["message"]["name"] == "CA-created" and CRMCallLog.objects.filter(pk="CA-created").exists()
        elif route == "read":
            assert body["message"]["name"] == CALL_ID and body["message"]["reference_docname"] == parent[1]
        elif route == "permissions":
            assert all(body["message"]["permissions"].values()), body
        elif route == "linked_get":
            assert body["message"] == []
        elif route == "unlink_post":
            assert body["message"] == "success"
        elif route == "details":
            assert body["message"]["name"] == CALL_ID
            key = {"CRM Lead": "_lead", "CRM Deal": "_deal"}.get(parent[0])
            if key:
                assert body["message"][key] == parent[1], (key, body["message"].get(key))
        elif route == "create_lead":
            assert CRMLead.objects.filter(pk=body["message"], first_name="ZZ From call").exists()
            assert _linked(CALL_ID, "CRM Lead")
        elif route == "add_note":
            assert body["message"]["title"] == "ZZ Call note"
            assert FCRMNote.objects.filter(pk=body["message"]["name"]).exists()
            assert _linked(CALL_ID, "FCRM Note")
        elif route == "add_task":
            assert body["message"]["title"] == "ZZ Call task" and body["message"]["status"] == "Todo"
            assert _linked(CALL_ID, "CRM Task")
        elif route == "contact_by_number":
            # The hidden lead's number: the lookup is not narrowed by the Lead rule (backend/).
            assert body["message"]["lead"] == lead.pk
        elif route == "record_by_number":
            assert body["message"] == [lead.pk, "CRM Lead"]
        return

    assert stored is not None and stored.status == "Completed"
    assert not DynamicLink.objects.filter(parenttype="CRM Call Log", parent=CALL_ID).exists()
    assert not CRMLead.objects.filter(first_name="ZZ From call").exists()
    assert not FCRMNote.objects.filter(title="ZZ Call note").exists()
    assert not CRMTask.objects.filter(title="ZZ Call task").exists()
    if route in ("list", "search_get", "search_post"):
        assert response.status_code == 200 and body["message"] == [], route
    elif route == "value":
        assert response.status_code == 200 and body["message"] == {}, route
    elif route.startswith(("export", "list_view")):
        # The list rule: an empty export, an empty list view.
        assert response.status_code == 200, (route, response.content[:300])
        assert CALL_ID not in response.content.decode(), route
    elif route == "rename":
        assert response.status_code == 417
        assert body["message"] == f"You need write permission on CRM Call Log {CALL_ID} to rename"
    elif route == "create":
        assert response.status_code == 403
        assert body["message"] == "Not permitted to create CRM Call Log"
        assert not CRMCallLog.objects.filter(pk="CA-created").exists()
    elif route == "bulk_delete":
        assert response.status_code == 200, response.content[:300]
        assert body["message"] == {
            "deleted": [],
            "failed": [{"name": CALL_ID, "message": f"No permission to delete CRM Call Log {CALL_ID}"}],
        }
    elif route in ("contact_by_number", "record_by_number"):
        assert response.status_code == 403, (route, response.content[:300])
        assert body["message"] == "Not permitted", route
    else:
        # The record routes and the four call-log actions: the record route's sentence.
        assert response.status_code == 403, (route, response.content[:300])
        assert body["message"] == f"No permission for CRM Call Log {CALL_ID}", route


@pytest.mark.parametrize("parent", PARENTS)
@pytest.mark.parametrize("caller", CALLERS)
def test_every_call_log_route_for_each_caller(request, api_as, administrator, hidden_parents, parents, caller, parent):
    lead, _deal = hidden_parents
    client = api_as(request.getfixturevalue(caller))
    for route in ROUTES:
        DynamicLink.objects.filter(parenttype="CRM Call Log").delete()
        CRMCallLog.objects.all().delete()
        CRMLead.objects.filter(first_name="ZZ From call").delete()
        FCRMNote.objects.filter(title="ZZ Call note").delete()
        CRMTask.objects.filter(title="ZZ Call task").delete()
        call = _make_call(administrator, parents[parent])
        response = _call(client, route, call.pk)
        _check(caller, route, response, call, lead, parents[parent])


def test_a_call_naming_a_hidden_deal_is_readable_and_writable(api_as, alice, administrator, hidden_parents):
    """Spec §4: a call never follows its parent, through the record routes and the actions."""
    _lead, deal = hidden_parents
    row = CRMCallLog(
        id="CA-deal-call", status="Completed", type="Outgoing", reference_doctype="CRM Deal",
        reference_docname=deal.pk, **{"from": "+1 111", "to": "+1 222"},
    )
    row.save(user=administrator)
    client = api_as(alice)
    assert client.get(f"/api/v1/deals/{deal.pk}/").status_code == 403
    assert client.get(f"{CALLS}{row.pk}/").status_code == 200
    details = client.get(f"{CALLS}{row.pk}/details/")
    assert details.status_code == 200 and details.json()["message"]["_deal"] == deal.pk
    assert client.patch(f"{CALLS}{row.pk}/", {"status": "Failed"}, format="json").status_code == 200
    assert CRMCallLog.objects.get(pk=row.pk).status == "Failed"
    response = client.post(f"{CALLS}{row.pk}/add-note/", {"note": {"content": "<p>x</p>"}}, format="json")
    assert response.status_code == 200, response.content[:300]
    assert response.json()["message"]["title"] == "Call Note"


def test_a_missing_call_is_404_before_any_permission_question(api_as, alice, outsider):
    """The old `frappe.get_doc` first (`call_log.py:103-107`, `integrations/api.py:108-110`),
    for a CRM role and for a caller without one alike, as the record route."""
    for user in (alice, outsider):
        client = api_as(user)
        for action in ("create-lead", "add-note", "add-task"):
            response = client.post(f"{CALLS}ZZ-NO-SUCH-CALL/{action}/", {}, format="json")
            assert response.status_code == 404, (user, action, response.content[:300])
            assert response.json()["message"] == "CRM Call Log ZZ-NO-SUCH-CALL not found"
        assert client.get(f"{CALLS}ZZ-NO-SUCH-CALL/details/").status_code == 404


def test_the_call_log_writes_are_post_only(api_as, alice, call):
    """API_CONTRACT §5: a write the old path also took over GET answers 405 for GET."""
    client = api_as(alice)
    for action in ("create-lead", "add-note", "add-task"):
        response = client.get(f"{CALLS}{call.pk}/{action}/")
        assert response.status_code == 405, (action, response.content[:300])
        assert response.json()["exc_type"] == "MethodNotAllowed"


# --- Codex R-57 F2 --------------------------------------------------------------------------


@pytest.mark.parametrize("lookup, key, missing", [
    ("contact-by-number", "phone_number", {"mobile_no": None}),
    ("record-by-number", "number", [None, None]),
])
def test_a_missing_or_null_number_answers_nobody(api_as, alice, lookup, key, missing):
    """PE-56: a missing number answers as a number nobody has (the old dispatcher: 500);
    `null` keeps the old decoding (None) and so the same answer."""
    client = api_as(alice)
    for params in ({}, {key: "null"}):
        response = client.get(f"{TELEPHONY}{lookup}/", params)
        assert response.status_code == 200, (params, response.content[:300])
        assert response.json() == {"message": missing}, params


@pytest.mark.parametrize("lookup, key", [("contact-by-number", "phone_number"), ("record-by-number", "number")])
def test_an_all_digit_number_is_looked_up_as_text(api_as, alice, hidden_parents, lookup, key):
    """PE-56: `919876543210` is JSON-decodable to an int; v2 looks the digits up (old: 500)."""
    lead, _deal = hidden_parents
    response = api_as(alice).get(f"{TELEPHONY}{lookup}/", {key: "919876543210"})
    assert response.status_code == 200, response.content[:300]
    body = response.json()["message"]
    if lookup == "contact-by-number":
        assert body["lead"] == lead.pk and body["name"] == lead.pk
    else:
        assert body == [lead.pk, "CRM Lead"]


def test_a_quoted_number_keeps_the_old_decoding(api_as, alice, hidden_parents):
    """A JSON-decodable value that is not all digits is decoded as before: a quoted number is
    unquoted, so it matches."""
    lead, _deal = hidden_parents
    response = api_as(alice).get(f"{TELEPHONY}record-by-number/", {"number": '"+919876543210"'})
    assert response.status_code == 200, response.content[:300]
    assert response.json()["message"] == [lead.pk, "CRM Lead"]


def test_an_all_digit_call_id_is_refused_by_create_lead(api_as, alice, administrator):
    """The old `call_log` input is JSON-parsed (`call_log.py:93-101`); a 12-digit id reads as
    a number, so it is no name: 417, as `backend/` (kept, not a PE)."""
    row = CRMCallLog(id="123456789012", status="Completed", type="Incoming", **{"from": "+1 1", "to": "+1 2"})
    row.save(user=administrator)
    response = api_as(alice).post(f"{CALLS}123456789012/create-lead/", {}, format="json")
    assert response.status_code == 417, response.content[:300]
    assert response.json()["message"] == "A valid call log is required."
    assert not CRMLead.objects.filter(first_name__startswith="Lead from call").exists()


@pytest.mark.parametrize("action, key", [("add-note", "note"), ("add-task", "task")])
def test_a_non_object_body_still_fails_as_the_old_one(api_as, alice, call, action, key):
    """`integrations/api.py:122`, `:146`: `note.get` on a string; the old answer is a 500."""
    client = api_as(alice)
    client.raise_request_exception = False
    response = client.post(f"{CALLS}{call.pk}/{action}/", {key: "not an object"}, format="json")
    assert response.status_code == 500
    assert not DynamicLink.objects.filter(parenttype="CRM Call Log", parent=call.pk).exists()


def test_add_note_on_an_existing_note_changes_only_its_content(api_as, alice, administrator, call):
    """`api.py:129-134`: an existing note's `content` by `update()`: title and stamps kept."""
    note = FCRMNote(title="ZZ Kept title", content="<p>old</p>")
    note.save(user=administrator)
    before = FCRMNote.objects.get(pk=note.pk)
    response = api_as(alice).post(
        f"{CALLS}{call.pk}/add-note/",
        {"note": {"name": note.pk, "title": "ZZ Ignored", "content": "<p>new</p>"}},
        format="json",
    )
    assert response.status_code == 200, response.content[:300]
    assert response.json()["message"] == {"name": note.pk, "title": "ZZ Kept title", "content": "<p>new</p>"}
    after = FCRMNote.objects.get(pk=note.pk)
    assert (after.title, after.content) == ("ZZ Kept title", "<p>new</p>")
    assert (after.modified, after.modified_by_id) == (before.modified, before.modified_by_id)
    assert DynamicLink.objects.filter(parenttype="CRM Call Log", parent=call.pk, link_name=note.pk).exists()


def test_add_task_on_an_existing_task_sets_its_six_fields(api_as, alice, administrator, call):
    """`api.py:157-165`: all six fields overwritten (blank when omitted) and saved."""
    task = CRMTask(title="ZZ Old", description="d", status="Backlog", priority="High")
    task.save(user=administrator)
    response = api_as(alice).post(
        f"{CALLS}{call.pk}/add-task/", {"task": {"name": task.pk, "title": "ZZ New", "status": "Todo"}}, format="json"
    )
    assert response.status_code == 200, response.content[:300]
    assert response.json()["message"] == {
        "name": task.pk, "title": "ZZ New", "description": "", "status": "Todo", "priority": "",
    }
    after = CRMTask.objects.get(pk=task.pk)
    assert (after.title, after.description, after.status, after.priority) == ("ZZ New", "", "Todo", "")
    assert after.modified_by_id == alice.pk
    assert DynamicLink.objects.filter(parenttype="CRM Call Log", parent=call.pk, link_name=str(task.pk)).exists()


def test_each_match_class_answers_its_newest_row(api_as, alice, administrator):
    """`phone.py:131-183`: newest-modified first in each class."""
    from contacts.models import Contact, ContactPhone

    older = CRMLead(first_name="ZZ Older", lead_owner=alice, mobile_no="+919811111111")
    older.save(user=alice)
    newer = CRMLead(first_name="ZZ Newer", lead_owner=alice, mobile_no="+919811111111")
    newer.save(user=alice)
    response = api_as(alice).get(f"{TELEPHONY}record-by-number/", {"number": "+919811111111"})
    assert response.json()["message"] == [newer.pk, "CRM Lead"]

    first = Contact.objects.create_for_user(user=administrator, first_name="ZZ First")
    ContactPhone(parent_contact=first, phone="+919822222222", idx=1).save(user=administrator)
    second = Contact.objects.create_for_user(user=administrator, first_name="ZZ Second")
    ContactPhone(parent_contact=second, phone="+919822222222", idx=1).save(user=administrator)
    response = api_as(alice).get(f"{TELEPHONY}record-by-number/", {"number": "+919822222222"})
    assert response.json()["message"] == [second.pk, "Contact"]


def test_post_is_refused_on_the_reads(api_as, alice, call):
    """`details/` and the two lookups are read-only: POST 405 (API_CONTRACT §5)."""
    client = api_as(alice)
    for path in (f"{CALLS}{call.pk}/details/", f"{TELEPHONY}contact-by-number/", f"{TELEPHONY}record-by-number/"):
        response = client.post(path, {}, format="json")
        assert response.status_code == 405, (path, response.content[:300])


def test_bulk_update_is_not_served(api_as, administrator):
    """`CallLogsListView.vue:175-183` hides bulk update; the route does not exist."""
    response = api_as(administrator).post(f"{CALLS}bulk-update/", {"docnames": [], "action": "update"}, format="json")
    assert response.status_code in (404, 405), response.content[:300]
