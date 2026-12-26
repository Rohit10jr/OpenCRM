"""The assignment and Assignment Rule routes for every caller (specs/ACTIVITIES.md §6 matrix, the
act-10 row; act-10).

On leads and deals, `assigned-users/` asks the Lead and Deal rules for read; `assign/`,
`remove-assignments/`, `bulk-assign/` and `bulk-unassign/` for write; `apply-assignment-rules/`
for read, per name, when it runs (a CRM role first, PE-50, then the hierarchy rule). The callers
are the SALES matrix's, over the rep's lead and deal with the hierarchy on (`world`, `_caller` and
`CALLERS` from `test_file_protection.py`, as `test_upload_resources.py` takes them): (a) no CRM
role, (e) a Cancelled assignment, (g) a sibling peer and the outside peer may not read the
parent; the others may read and write it (the Lead and Deal rules do not split read from write).
Asserted: the status, the body, and the ToDo rows after it (created, cancelled, or untouched).

`assigned-users/` is on every resource that takes an upload: a floor over each of them (a reader
gets the assignees, a refused caller 403, signed out 401), as `test_delete_attachment.py` has it
for `delete-attachment/`.

Assignment Rule (`assignment-rules/`): Administrator and System Manager for every route, reads
included; a Sales User and a Sales Manager are refused everything but `summary/`, which asks a
CRM role (PE-55), so the caller with none is refused that too.

New tests: the old suite tests these paths with one caller each (`test_document_assignments.py`,
`test_assignment_rule_routes.py`).
"""

import json
from urllib.parse import quote

import pytest
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile

from activities import tasks
from activities.assignment import assign_to_user, get_assigned_users
from activities.models import AssignmentRule, File, ToDo
from notifications.models import CRMNotification
from sales.models import CRMDeal, CRMLead
from tests.test_assignment_rule_routes import _payload, _rule
from tests.test_bulk_apply import _rule as _every_day_rule
from tests.test_delete_attachment import REFUSED as ATTACHMENT_REFUSED
from tests.test_delete_attachment import URL as ATTACHMENT_URL
from tests.test_delete_attachment import _attach, _record
# The File matrix's `world` fixture (the hierarchy, the rep's lead and deal).
from tests.test_file_protection import CALLERS, _caller, world  # noqa: F401
from tests.test_upload_resources import EXPECTED as UPLOAD_RESOURCES

pytestmark = pytest.mark.django_db

RESOURCE = {"lead": ("leads", "CRM Lead"), "deal": ("deals", "CRM Deal")}
RULES = "/api/v1/assignment-rules/"


def at(prefix, name, action):
    return f"/api/v1/{prefix}/{quote(str(name))}/{action}/"


def _statuses(doctype, name, user):
    return sorted(
        ToDo.objects.filter(reference_type=doctype, reference_name=name, allocated_to=user).values_list(
            "status", flat=True
        )
    )


def _todo_rows(doctype, name):
    return sorted(
        ToDo.objects.filter(reference_type=doctype, reference_name=name).values_list(
            "name", "allocated_to", "status"
        )
    )


def _keep_owner(world):  # noqa: F811
    """An assignment moves the lead's or deal's owner (sales/signals.py); put the rep back, as
    `_caller` does, so the rep's write is what it was."""
    rep = world["users"]["rep"]
    CRMLead.objects.filter(pk=world["lead"].pk).update(lead_owner=rep)
    CRMDeal.objects.filter(pk=world["deal"].pk).update(deal_owner=rep)


def _refused(response, message, label):
    assert response.status_code == 403, (label, response.content[:300])
    body = response.json()
    assert body["exc_type"] == "PermissionError", label
    assert body["message"] == message, label


# --- leads and deals: the eleven callers -------------------------------------------------------------


@pytest.mark.parametrize("kind", ["lead", "deal"])
@pytest.mark.parametrize("caller", list(CALLERS))
def test_every_assignment_route_for_each_caller(world, administrator, make_user, api_as, caller, kind):  # noqa: F811
    """The six routes in turn on one record. `bulk-unassign/` comes last: it cancels every
    displayed assignee, the caller's own assignment included."""
    user = _caller(caller, world, administrator, make_user)
    client = api_as(user)
    allowed = CALLERS[caller]
    prefix, doctype = RESOURCE[kind]
    name = world[kind].name
    refusal = f"No permission for {doctype} {name}"
    first = make_user("zz-first@example.com", roles=["Sales User"])
    second = make_user("zz-second@example.com", roles=["Sales User"])

    # assigned-users/ (read)
    response = client.get(at(prefix, name, "assigned-users"))
    if allowed:
        assert response.status_code == 200, response.content[:300]
        assert response.json()["message"] == get_assigned_users(doctype, name)
    else:
        _refused(response, refusal, "assigned-users")

    # assign/ (write)
    response = client.post(at(prefix, name, "assign"), {"assign_to": [first.name]}, format="json")
    if allowed:
        assert response.status_code == 200, response.content[:300]
        assert response.json()["message"] == get_assigned_users(doctype, name)
        assert first.name in response.json()["message"]
        todo = ToDo.objects.get(reference_type=doctype, reference_name=name, allocated_to=first)
        assert (todo.status, todo.assigned_by_id) == ("Open", user.name)
    else:
        _refused(response, refusal, "assign")
        assert _statuses(doctype, name, first) == []
        # Something for the refused caller's remove-assignments/ to leave alone.
        assign_to_user(doctype, name, first.name, by=administrator.name)

    # remove-assignments/ (write)
    response = client.post(at(prefix, name, "remove-assignments"), {"assignees": [first.name]}, format="json")
    if allowed:
        assert response.status_code == 200, response.content[:300]
        assert response.json() == {"message": None}
        assert _statuses(doctype, name, first) == ["Cancelled"]
    else:
        _refused(response, refusal, "remove-assignments")
        assert _statuses(doctype, name, first) == ["Open"]

    # bulk-assign/ (write, per name)
    response = client.post(
        f"/api/v1/{prefix}/bulk-assign/", {"name": json.dumps([name]), "assign_to": [second.name]}, format="json"
    )
    if allowed:
        assert response.status_code == 200, response.content[:300]
        assert response.json() == {"message": None}
        assert _statuses(doctype, name, second) == ["Open"]
    else:
        _refused(response, refusal, "bulk-assign")
        assert _statuses(doctype, name, second) == []

    # apply-assignment-rules/ (read, per name; no rule, so no row moves either way)
    before = _todo_rows(doctype, name)
    response = client.post(f"/api/v1/{prefix}/apply-assignment-rules/", {"docnames": [name]}, format="json")
    if allowed:
        assert response.status_code == 200, response.content[:300]
        assert response.json() == {"message": None}
    else:
        _refused(response, refusal, "apply-assignment-rules")
    assert _todo_rows(doctype, name) == before

    # bulk-unassign/ (write, per name)
    shown = get_assigned_users(doctype, name)
    assert shown
    response = client.post(f"/api/v1/{prefix}/bulk-unassign/", {"names": json.dumps([name])}, format="json")
    if allowed:
        assert response.status_code == 200, response.content[:300]
        assert response.json() == {"message": None}
        assert get_assigned_users(doctype, name) == []
        for assignee in shown:
            assert "Open" not in _statuses(doctype, name, assignee), assignee
    else:
        _refused(response, refusal, "bulk-unassign")
        assert get_assigned_users(doctype, name) == shown


@pytest.mark.parametrize("kind", ["lead", "deal"])
def test_a_missing_record_on_each_route(world, api_as, make_user, kind):  # noqa: F811
    """The record route's 404 "{doctype} {name} not found" everywhere but `remove-assignments/`,
    whose old missing record is a `throw`, 417 (`doc.py:297-298`)."""
    prefix, doctype = RESOURCE[kind]
    client = api_as(world["users"]["rep"])
    first = make_user("zz-first@example.com", roles=["Sales User"])
    missing = f"ZZ-{kind.upper()}-MISSING"
    message = f"{doctype} {missing} not found"
    calls = {
        "assigned-users": lambda: client.get(at(prefix, missing, "assigned-users")),
        "assign": lambda: client.post(at(prefix, missing, "assign"), {"assign_to": [first.name]}, format="json"),
        "bulk-assign": lambda: client.post(
            f"/api/v1/{prefix}/bulk-assign/", {"name": [missing], "assign_to": [first.name]}, format="json"
        ),
        "bulk-unassign": lambda: client.post(f"/api/v1/{prefix}/bulk-unassign/", {"names": [missing]}, format="json"),
        "apply-assignment-rules": lambda: client.post(
            f"/api/v1/{prefix}/apply-assignment-rules/", {"docnames": [missing]}, format="json"
        ),
    }
    for route, call in calls.items():
        response = call()
        assert response.status_code == 404, (route, response.content[:300])
        assert response.json()["message"] == message, route
    response = client.post(at(prefix, missing, "remove-assignments"), {"assignees": [first.name]}, format="json")
    assert response.status_code == 417, response.content[:300]
    assert response.json()["message"] == message
    assert not ToDo.objects.filter(reference_name=missing).exists()


@pytest.mark.parametrize("kind", ["lead", "deal"])
def test_remove_assignments_without_assignees_answers_before_any_check(world, api_as, kind):  # noqa: F811
    """`doc.py:281-286`: an empty `assignees` is null before the record is looked up; absent, the
    same (PE-64: the old call failed on the missing argument)."""
    prefix, _doctype = RESOURCE[kind]
    for caller in ("norole", "rep"):
        client = api_as(world["users"][caller])
        for body in ({"assignees": []}, {"assignees": "[]"}, {}):
            for name in (world[kind].name, "ZZ-MISSING"):
                response = client.post(at(prefix, name, "remove-assignments"), body, format="json")
                assert response.status_code == 200, (caller, body, name, response.content[:300])
                assert response.json() == {"message": None}


@pytest.mark.parametrize("kind", ["lead", "deal"])
def test_more_than_five_names_are_queued_unchecked(world, api_as, monkeypatch, kind):  # noqa: F811
    """`assignment_rules.py:475-482`: past five names nothing is asked at request time; each name
    is a job taking the caller's name, which asks read as that caller when it runs
    (`test_bulk_apply.py`)."""
    prefix, doctype = RESOURCE[kind]
    queued = []
    monkeypatch.setattr(tasks.apply_assignment_rules, "delay", lambda *args: queued.append(args))
    rep = world["users"]["rep"]
    names = [world[kind].name, *(f"ZZ-MISSING-{i}" for i in range(5))]
    response = api_as(rep).post(f"/api/v1/{prefix}/apply-assignment-rules/", {"docnames": names}, format="json")
    assert response.status_code == 200, response.content[:300]
    assert response.json() == {"message": None}
    assert queued == [(doctype, name, rep.name) for name in names]


@pytest.mark.parametrize("kind", ["lead", "deal"])
def test_assign_to_an_inactive_user_creates_the_todo_and_notifies(world, api_as, make_user, kind):  # noqa: F811
    """The old `assign_to_add` (`backend/crm_app/api/client.py:520-540`) and `assign_to_user`
    (`backend/frappe_core/assignment.py:155-214`) never ask whether the assignee is enabled: the
    ToDo is created, the answer lists the assignee, and the ToDo's insert notifies them
    (`backend/crm_app/async_signals.py:229-405`, no enabled check either)."""
    prefix, doctype = RESOURCE[kind]
    name = world[kind].name
    rep = world["users"]["rep"]
    inactive = make_user("zz-inactive@example.com", roles=["Sales User"], enabled=False)

    response = api_as(rep).post(at(prefix, name, "assign"), {"assign_to": [inactive.name]}, format="json")
    assert response.status_code == 200, response.content[:300]
    assert inactive.name in response.json()["message"]
    assert response.json()["message"] == get_assigned_users(doctype, name)
    todo = ToDo.objects.get(reference_type=doctype, reference_name=name, allocated_to=inactive)
    assert (todo.status, todo.assigned_by_id) == ("Open", rep.name)
    notification = CRMNotification.objects.get(to_user=inactive, type="Assignment")
    assert notification.from_user_id == rep.name
    assert (notification.notification_type_doctype, notification.notification_type_doc) == (doctype, name)


@pytest.mark.parametrize("kind", ["lead", "deal"])
def test_remove_assignments_cancels_a_closed_todo(world, administrator, make_user, api_as, kind):  # noqa: F811
    """`remove_assignments` (`backend/crm_app/api/doc.py:271-302`) calls `cancel_assignment`,
    which moves every ToDo of the named users not already Cancelled, a Closed one too
    (`backend/frappe_core/assignment.py:217-249`, `exclude(status=status)`). Answers null."""
    prefix, doctype = RESOURCE[kind]
    name = world[kind].name
    first = make_user("zz-first@example.com", roles=["Sales User"])
    assign_to_user(doctype, name, first.name, by=administrator.name)
    todo = ToDo.objects.get(reference_type=doctype, reference_name=name, allocated_to=first)
    todo.status = "Closed"
    todo.save(user=administrator)
    _keep_owner(world)
    assert first.name not in get_assigned_users(doctype, name)

    response = api_as(world["users"]["rep"]).post(
        at(prefix, name, "remove-assignments"), {"assignees": [first.name]}, format="json"
    )
    assert response.status_code == 200, response.content[:300]
    assert response.json() == {"message": None}
    assert _statuses(doctype, name, first) == ["Cancelled"]


@pytest.mark.parametrize("kind", ["lead", "deal"])
def test_bulk_unassign_with_a_missing_name_changes_nothing(world, administrator, make_user, api_as, kind):  # noqa: F811
    """`assign_to_remove_multiple` (`backend/crm_app/api/client.py:586-623`) runs the whole list
    in one `transaction.atomic()`: the first record's assignments are cancelled, the second name
    is 404 "{doctype} {name} not found" (`_get_checked`, `client.py:97-104`), and the first
    record's cancellations are undone with it."""
    prefix, doctype = RESOURCE[kind]
    name = world[kind].name
    first = make_user("zz-first@example.com", roles=["Sales User"])
    assign_to_user(doctype, name, first.name, by=administrator.name)
    _keep_owner(world)
    before = _todo_rows(doctype, name)
    shown = get_assigned_users(doctype, name)
    missing = f"ZZ-{kind.upper()}-MISSING"

    response = api_as(world["users"]["rep"]).post(
        f"/api/v1/{prefix}/bulk-unassign/", {"names": [name, missing]}, format="json"
    )
    assert response.status_code == 404, response.content[:300]
    assert response.json()["message"] == f"{doctype} {missing} not found"
    assert _todo_rows(doctype, name) == before
    assert _statuses(doctype, name, first) == ["Open"]
    assert get_assigned_users(doctype, name) == shown


@pytest.fixture
def cold_rule_cache():
    cache.clear()
    yield
    cache.clear()


def test_inline_apply_keeps_the_names_before_a_failure(world, administrator, make_user, api_as, cold_rule_cache):  # noqa: F811
    """The old `bulk_apply` (`backend/crm_app/assignment_rules.py:472-483`) calls `apply` name by
    name with no transaction around the loop (nor around the request): the lead before the
    missing name is assigned by the rule and stays assigned, and the missing name is the old 404
    "{doctype} {name} not found" (`assignment_rules.py:320-324`)."""
    lead = world["lead"]
    # `apply` assigns only a document with no live assignment (`activities/engine.py:303-330`,
    # v15's order); the world's lead carries the matrix callers' ToDos, so they are cancelled first.
    ToDo.objects.filter(reference_type="CRM Lead", reference_name=lead.name).update(status="Cancelled")
    assignee = make_user("zz-rule-assignee@example.com", roles=["Sales User"])
    _every_day_rule("ZZ Inline Rule", [assignee], administrator)
    missing = "ZZ-LEAD-MISSING"

    response = api_as(world["users"]["rep"]).post(
        "/api/v1/leads/apply-assignment-rules/", {"docnames": [lead.name, missing]}, format="json"
    )
    assert response.status_code == 404, response.content[:300]
    assert response.json()["message"] == f"CRM Lead {missing} not found"
    todo = ToDo.objects.get(reference_type="CRM Lead", reference_name=lead.name, allocated_to=assignee)
    assert (todo.status, todo.assignment_rule) == ("Open", "ZZ Inline Rule")


@pytest.mark.parametrize("kind", ["lead", "deal"])
def test_apply_assignment_rules_without_docnames_answers_null(world, api_as, monkeypatch, kind):  # noqa: F811
    """PE-64 (approved): `docnames` absent answers null and does nothing. The old `bulk_apply`
    (`backend/crm_app/assignment_rules.py:472-483`) took `docnames` as a required argument and
    failed without it."""
    prefix, doctype = RESOURCE[kind]
    name = world[kind].name
    queued = []
    monkeypatch.setattr(tasks.apply_assignment_rules, "delay", lambda *args: queued.append(args))
    before = _todo_rows(doctype, name)
    response = api_as(world["users"]["rep"]).post(f"/api/v1/{prefix}/apply-assignment-rules/", {}, format="json")
    assert response.status_code == 200, response.content[:300]
    assert response.json() == {"message": None}
    assert queued == []
    assert _todo_rows(doctype, name) == before


@pytest.mark.parametrize("kind", ["lead", "deal"])
def test_each_route_serves_its_one_method(world, api_as, kind):  # noqa: F811
    """`assigned-users/` is a read, GET only (the old path also took POST); the five writes are
    POST only (the old `remove_assignments` and `bulk_apply` also took GET)."""
    prefix, doctype = RESOURCE[kind]
    name = world[kind].name
    client = api_as(world["users"]["rep"])
    before = _todo_rows(doctype, name)
    assert client.post(at(prefix, name, "assigned-users"), {}, format="json").status_code == 405
    for action in ("assign", "remove-assignments"):
        assert client.get(at(prefix, name, action)).status_code == 405, action
    for action in ("bulk-assign", "bulk-unassign", "apply-assignment-rules"):
        assert client.get(f"/api/v1/{prefix}/{action}/").status_code == 405, action
    assert _todo_rows(doctype, name) == before


@pytest.mark.parametrize("kind", ["lead", "deal"])
def test_signed_out_is_401_on_each_route(world, api, make_user, kind):  # noqa: F811
    prefix, doctype = RESOURCE[kind]
    name = world[kind].name
    first = make_user("zz-first@example.com", roles=["Sales User"])
    before = _todo_rows(doctype, name)
    responses = {
        "assigned-users": api.get(at(prefix, name, "assigned-users")),
        "assign": api.post(at(prefix, name, "assign"), {"assign_to": [first.name]}, format="json"),
        "remove-assignments": api.post(
            at(prefix, name, "remove-assignments"), {"assignees": [world["users"]["rep"].name]}, format="json"
        ),
        "bulk-assign": api.post(
            f"/api/v1/{prefix}/bulk-assign/", {"name": [name], "assign_to": [first.name]}, format="json"
        ),
        "bulk-unassign": api.post(f"/api/v1/{prefix}/bulk-unassign/", {"names": [name]}, format="json"),
        "apply-assignment-rules": api.post(
            f"/api/v1/{prefix}/apply-assignment-rules/", {"docnames": [name]}, format="json"
        ),
    }
    for route, response in responses.items():
        assert response.status_code == 401, (route, response.content[:300])
    assert _todo_rows(doctype, name) == before


# --- assigned-users/ on every resource (the floor) -------------------------------------------------


def _assigned_users_routes():
    """Each production `assigned-users/` route, by doctype: `api/v1/` + the router's
    `^<prefix>/(?P<pk>[^/.]+)/assigned-users/?$`, with `{name}` for the record."""
    import re

    from django.urls import URLResolver, get_resolver

    from core.doctypes import doctype_of

    found = {}

    def walk(patterns, prefix=""):
        for pattern in patterns:
            if isinstance(pattern, URLResolver):
                walk(pattern.url_patterns, prefix + str(pattern.pattern))
                continue
            viewset = getattr(pattern.callback, "cls", None)
            actions = getattr(pattern.callback, "actions", {}) or {}
            if viewset is None or actions.get("get") != "assigned_users":
                continue
            route = (prefix + str(pattern.pattern)).replace("^", "")
            if "format" in route:
                continue
            route = re.sub(r"\(\?P<[^>]+>[^)]+\)", "{name}", route)
            route = route.replace("/?$", "/").replace("$", "")
            found[doctype_of(viewset.serializer_class.Meta.model)] = (viewset, "/" + route)

    walk(get_resolver("config.urls").url_patterns)
    return found


def test_exactly_the_resources_that_upload_serve_assigned_users():
    """Spec §5: every resource with `upload/` (those that attach, Assignment Rule among them
    since act-10, and `files/`)."""
    assert set(_assigned_users_routes()) == UPLOAD_RESOURCES | {"File"}
    assert "Assignment Rule" in UPLOAD_RESOURCES


def test_every_resource_refuses_one_caller_and_lets_another_read_its_assignees(world, administrator, make_user, api, api_as):  # noqa: F811
    """For each resource, over one of its rows with one Open assignment: the callers its own rule
    lets read get `[assignee]`; the others 403 "No permission for {doctype} {name}"; signed out,
    401. The ToDo is written without its save (no notification, no owner move), as `_record`
    writes the row: the route only reads ToDo."""
    world = {**world, "administrator": administrator, "make_user": make_user}
    users = {name: _caller(name, world, administrator, make_user) for name in ("norole", "owner", "sysmgr", "administrator")}
    assignee = world["users"]["outsider"]
    refused = set()
    for index, (doctype, (viewset, route)) in enumerate(sorted(_assigned_users_routes().items())):
        record = _record(viewset.serializer_class.Meta.model, world)
        url = route.format(name=record.pk)
        ToDo.objects.bulk_create([
            ToDo(
                name=f"zz-todo-{index}", owner=administrator, modified_by=administrator, status="Open",
                allocated_to=assignee, reference_type=doctype, reference_name=str(record.pk),
            )
        ])
        verdicts = {name: viewset.has_object_rule(user, record, "read") is not False for name, user in users.items()}
        assert any(verdicts.values()), (doctype, verdicts)
        signed_out = api.get(url)
        assert signed_out.status_code == 401, (doctype, signed_out.content[:200])
        for name, allowed in verdicts.items():
            response = api_as(users[name]).get(url)
            if allowed:
                assert response.status_code == 200, (doctype, name, response.content[:300])
                assert response.json() == {"message": [assignee.name]}, (doctype, name)
            else:
                _refused(response, f"No permission for {doctype} {record.pk}", (doctype, name))
                refused.add(doctype)
    # The refusal is reached: at least the resources with a CRM role first refuse `norole`.
    assert {"CRM Lead", "CRM Deal", "Assignment Rule"} <= refused


# --- Assignment Rule: a CRM role, a manager, no CRM role, and the two who may ----------------------

#: Who may use an Assignment Rule (old `permissions/assignment_rule.py:15-23`): Administrator and
#: System Manager, reads included. `summary/` asks only a CRM role (PE-55).
RULE_CALLERS = {
    "norole": False, "owner": False, "sales_manager_outside_tree": False, "sysmgr": True, "administrator": True,
}


@pytest.mark.parametrize("caller", list(RULE_CALLERS))
def test_the_assignment_rule_routes_for_each_caller(world, administrator, make_user, api_as, settings, tmp_path, caller):  # noqa: F811
    """`value/` and `search/` go by the list rule, as the old `client_get_value`
    (`backend/crm_app/api/client.py:213-247`, `fetch_rows`, `{}` when no row) and `search_link`
    (`client.py:652`): a refused caller sees nothing rather than a 403. `upload/` asks write
    (`backend/crm_app/api/upload.py:59-77`, 403 "Not permitted to write {doctype}"),
    `delete-attachment/` write (`backend/crm_app/api/misc.py:126-146`, 403 "You don't have
    permission to delete this attachment"), rename write (417 "You need write permission on
    {doctype} {name} to rename", `core/mixins/rename.py`)."""
    settings.MEDIA_ROOT = tmp_path
    user = _caller(caller, world, administrator, make_user)
    client = api_as(user)
    allowed = RULE_CALLERS[caller]
    rule = _rule("ZZ Matrix Rule", "CRM Lead", saver=administrator, users=[administrator])
    url = f"{RULES}{quote(rule.name)}/"
    refusal = f"No permission for Assignment Rule {rule.name}"

    response = client.get(RULES)
    assert response.status_code == 200, response.content[:300]
    assert ([row["name"] for row in response.json()["message"]] == [rule.name]) is allowed

    for path in ("", "permissions/", "assigned-users/"):
        response = client.get(f"{url}{path}")
        if allowed:
            assert response.status_code == 200, (path, response.content[:300])
        else:
            _refused(response, refusal, path)

    response = client.get(f"{RULES}summary/")
    if caller == "norole":
        _refused(response, "Not permitted", "summary")
    else:
        assert response.status_code == 200, response.content[:300]
        assert [row["name"] for row in response.json()["message"]] == [rule.name]

    response = client.get(f"{RULES}value/", {"fieldname": "name", "filters": json.dumps({"name": rule.name})})
    assert response.status_code == 200, response.content[:300]
    assert response.json() == {"message": {"name": rule.name} if allowed else {}}

    searches = {
        "get": lambda: client.get(f"{RULES}search/", {"txt": "ZZ Matrix"}),
        "post": lambda: client.post(f"{RULES}search/", {"txt": "ZZ Matrix"}, format="json"),
    }
    for method, search in searches.items():
        response = search()
        assert response.status_code == 200, (method, response.content[:300])
        assert [row["value"] for row in response.json()["message"]] == ([rule.name] if allowed else []), method

    response = client.post(
        f"{RULES}upload/",
        {"file": SimpleUploadedFile("zz-rule.txt", b"ZZ rule", content_type="text/plain"), "docname": rule.name},
        format="multipart",
    )
    if allowed:
        assert response.status_code == 200, response.content[:300]
        row = File.objects.get(file_name="zz-rule.txt")
        assert (row.attached_to_doctype, row.attached_to_name) == ("Assignment Rule", rule.name)
    else:
        _refused(response, "Not permitted to write Assignment Rule", "upload")
        assert not File.objects.filter(file_name="zz-rule.txt").exists()

    attached = _attach("Assignment Rule", rule.name, url=ATTACHMENT_URL, user=administrator)
    response = client.post(f"{url}delete-attachment/", {"file_url": ATTACHMENT_URL}, format="json")
    if allowed:
        assert response.status_code == 200, response.content[:300]
        assert response.json() == {"message": None}
    else:
        _refused(response, ATTACHMENT_REFUSED, "delete-attachment")
    assert File.objects.filter(pk=attached.pk).exists() is not allowed

    response = client.post(f"{url}duplicate/", {"new_name": "ZZ Matrix Copy"}, format="json")
    if allowed:
        assert response.status_code == 200, response.content[:300]
        assert response.json()["message"]["name"] == "ZZ Matrix Copy"
    else:
        _refused(response, "Not permitted to create Assignment Rule", "duplicate")
    assert AssignmentRule.objects.filter(pk="ZZ Matrix Copy").exists() is allowed

    response = client.post(RULES, _payload("ZZ Matrix New"), format="json")
    if allowed:
        assert response.status_code == 200, response.content[:300]
    else:
        _refused(response, "Not permitted to create Assignment Rule", "create")
    assert AssignmentRule.objects.filter(pk="ZZ Matrix New").exists() is allowed

    response = client.patch(url, {"priority": 9}, format="json")
    if allowed:
        assert response.status_code == 200, response.content[:300]
    else:
        _refused(response, refusal, "patch")
    assert (AssignmentRule.objects.get(pk=rule.pk).priority == 9) is allowed

    response = client.delete(url)
    if allowed:
        assert response.status_code == 200, response.content[:300]
    else:
        _refused(response, refusal, "delete")
    assert AssignmentRule.objects.filter(pk=rule.pk).exists() is not allowed

    renamed = _rule("ZZ Matrix Rename", "CRM Lead", saver=administrator, users=[administrator])
    response = client.post(f"{RULES}{quote(renamed.name)}/rename/", {"new_name": "ZZ Matrix Renamed"}, format="json")
    if allowed:
        assert response.status_code == 200, response.content[:300]
        assert response.json() == {"message": "ZZ Matrix Renamed"}
    else:
        assert response.status_code == 417, response.content[:300]
        assert response.json()["message"] == "You need write permission on Assignment Rule ZZ Matrix Rename to rename"
    assert AssignmentRule.objects.filter(pk="ZZ Matrix Renamed").exists() is allowed
    assert AssignmentRule.objects.filter(pk="ZZ Matrix Rename").exists() is not allowed
