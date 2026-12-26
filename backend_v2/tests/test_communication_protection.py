"""Communication's rule through every route (specs/ACTIVITIES.md §3.5, §6 matrix, act-5).


A communication follows the document it hangs off (old
`backend/crm_app/permissions/attachments.py`, registered for Communication at
`permissions/__init__.py:254-279`): read it if you may read the parent, write, create or delete
it if you may write the parent. A communication with no parent, or on another Communication
(one hop, `:34-38`), passes for everyone; one on a parent that does not exist passes for nobody
but Administrator, in the list as on the record (`:66-117`, `:143-148`). No CRM role is asked
first: PE-55 leaves Communication on the old rule. New tests: `backend/` tests the rule against
one deal (`test_attachment_access.py`, ported in `test_communication_carried.py`); this is the
SALES matrix of callers over every kind of parent, the shape of `test_comment_protection.py`.

The callers are `test_lead_protection.py`'s, with the sales hierarchy on (boss -> manager ->
rep, and `sibling` beside rep under manager), over a lead and a deal owned by `rep`; an
assignee holds one ToDo on each. The Lead and Deal rules do not split read from write, so a
caller who may read the parent may also write it. Each test runs every route for one caller
over every kind of parent, on fresh communications per route, and asserts the status, the body
and the rows after it. A communication on a task follows the task's PE-55 rule, in the list as
on the record (`temp` A-162).
"""

import json

import pytest

from accounts.models import CRMSalesHierarchy
from activities.models import Communication, ToDo
from configuration.models import FCRMSettings
from sales.models import CRMDeal, CRMDealStatus, CRMLead, CRMLeadStatus

pytestmark = pytest.mark.django_db

COMMUNICATIONS = "/api/v1/communications/"
CONTENT = "ZZ Matrix email"
ORPHAN = "ZZ Orphan email"
PTYPES = ("read", "write", "delete", "create", "share", "print", "email")
MISSING = "CRM-LEAD-MISSING"

#: Who may use the rep's lead and deal (`test_lead_protection.CALLERS`).
CALLERS = {
    "owner": True, "manager_above": True, "assigned_open": True, "assigned_closed": True,
    "sales_manager_outside_tree": True, "sysmgr": True, "administrator": True,
    "sibling_peer": False, "outside_peer": False, "assigned_cancelled": False, "norole": False,
}
PARENTS = ["lead", "deal", "none", "communication", "missing"]
ROUTES = ["list", "search_get", "search_post", "value", "read", "patch", "permissions", "delete", "create"]


@pytest.fixture
def world(make_user, administrator):
    """The tree, the hierarchy on, and a lead and a deal owned by `rep`, each saved by its
    owner (self-assignment raises no notification)."""
    settings = FCRMSettings.load_or_create(user=administrator)
    settings.enable_sales_hierarchy = True
    settings.save(user=administrator)
    users = {
        "boss": make_user("boss@example.com", roles=["Sales Manager"]),
        "manager": make_user("manager@example.com", roles=["Sales Manager"]),
        "rep": make_user("rep@example.com", roles=["Sales User"]),
        "sibling": make_user("sibling@example.com", roles=["Sales User"]),
        "outsider": make_user("outsider@example.com", roles=["Sales User"]),
        "outside_manager": make_user("outsidemgr@example.com", roles=["Sales Manager"]),
        "sysmgr": make_user("sysmgr@example.com", roles=["System Manager"]),
        "norole": make_user("norole@example.com"),
    }
    boss = CRMSalesHierarchy(user=users["boss"], full_name="Boss")
    boss.save(user=administrator)
    manager = CRMSalesHierarchy(user=users["manager"], full_name="Manager", reports_to=boss)
    manager.save(user=administrator)
    for key in ("rep", "sibling"):
        CRMSalesHierarchy(user=users[key], full_name=key.title(), reports_to=manager).save(user=administrator)
    lead = CRMLead(status=CRMLeadStatus.objects.get(pk="New"), first_name="Subject", lead_owner=users["rep"])
    lead.save(user=users["rep"])
    deal = CRMDeal(
        status=CRMDealStatus.objects.get(pk="Qualification"), deal_owner=users["rep"], organization_name="Subject"
    )
    deal.save(user=users["rep"])
    return {"users": users, "lead": lead, "deal": deal}


def _caller(name, world, administrator, make_user):
    users = world["users"]
    simple = {
        "owner": "rep", "manager_above": "manager", "sibling_peer": "sibling",
        "outside_peer": "outsider", "sales_manager_outside_tree": "outside_manager",
        "sysmgr": "sysmgr", "norole": "norole",
    }
    if name in simple:
        return users[simple[name]]
    if name == "administrator":
        return administrator
    status = name.split("_", 1)[1].title()
    assignee = make_user(f"{name}@example.com", roles=["Sales User"])
    for doctype, record in (("CRM Lead", world["lead"]), ("CRM Deal", world["deal"])):
        todo = ToDo(reference_type=doctype, reference_name=record.name, allocated_to=assignee,
                    status="Cancelled" if status == "Cancelled" else "Open")
        todo.save(user=assignee)
        if status == "Closed":
            todo.status = "Closed"
            todo.save(user=assignee)
    # The ToDo moved the owner (sales/signals.py); put it back, so the assignment alone is
    # what grants access.
    CRMLead.objects.filter(pk=world["lead"].pk).update(lead_owner=users["rep"])
    CRMDeal.objects.filter(pk=world["deal"].pk).update(deal_owner=users["rep"])
    return assignee


def _communication(administrator, parent, content=CONTENT, name=None):
    """`name` fixes a hash name: the merged inputs JSON-decode a query value, so a random hex
    name such as `123e456789` would reach `search/` as a number."""
    doctype, docname = parent
    row = Communication(
        communication_type="Communication", content=content, reference_doctype=doctype, reference_name=docname
    )
    if name:
        row.name = name
    row.save(user=administrator)
    return row


def _parent(kind, world, administrator):
    if kind == "lead":
        return ("CRM Lead", world["lead"].name)
    if kind == "deal":
        return ("CRM Deal", world["deal"].name)
    if kind == "none":
        return ("", "")
    if kind == "missing":
        return ("CRM Lead", MISSING)
    # A communication on another Communication, which itself hangs off the lead: one hop only.
    host = _communication(administrator, ("CRM Lead", world["lead"].name), content="ZZ Host email")
    return ("Communication", host.name)


def _allowed(caller, kind) -> bool:
    if kind in ("lead", "deal"):
        return CALLERS[caller]
    if kind == "missing":
        return caller == "administrator"
    return True


def _call(client, route, name, parent):
    if route == "list":
        return client.get(COMMUNICATIONS, {"fields": json.dumps(["name", "content"]), "limit_page_length": 0})
    if route == "search_get":
        return client.get(f"{COMMUNICATIONS}search/", {"txt": name})
    if route == "search_post":
        return client.post(f"{COMMUNICATIONS}search/", {"txt": name}, format="json")
    if route == "value":
        return client.get(f"{COMMUNICATIONS}value/", {"fieldname": "content", "filters": json.dumps({"name": name})})
    if route == "read":
        return client.get(f"{COMMUNICATIONS}{name}/")
    if route == "patch":
        return client.patch(f"{COMMUNICATIONS}{name}/", {"content": "ZZ Edited"}, format="json")
    if route == "permissions":
        return client.get(f"{COMMUNICATIONS}{name}/permissions/")
    if route == "delete":
        return client.delete(f"{COMMUNICATIONS}{name}/")
    doctype, docname = parent
    return client.post(
        COMMUNICATIONS,
        {
            "communication_type": "Communication", "content": "ZZ Created",
            "reference_doctype": doctype, "reference_name": docname,
        },
        format="json",
    )


def _check_allowed(route, response, row, parent):
    assert response.status_code == 200, (route, response.content[:300])
    body = response.json()
    stored = Communication.objects.filter(pk=row.pk).first()
    if route == "list":
        rows = body["message"]
        assert {"name": row.pk, "content": CONTENT} in rows, route
        assert ORPHAN in [entry["content"] for entry in rows]
    elif route.startswith("search"):
        assert any(str(entry.get("value", entry.get("name"))) == row.pk for entry in body["message"]), (route, body)
    elif route == "value":
        assert body["message"] == {"content": CONTENT}
    elif route == "read":
        assert (body["message"]["name"], body["message"]["content"]) == (row.pk, CONTENT)
    elif route == "patch":
        assert body["message"]["content"] == "ZZ Edited" and stored.content == "ZZ Edited"
    elif route == "permissions":
        assert body["message"] == {"permissions": dict.fromkeys(PTYPES, True)}
    elif route == "delete":
        assert body["message"] is None and stored is None
    elif route == "create":
        created = Communication.objects.get(content="ZZ Created")
        assert body["message"]["name"] == created.pk
        assert (created.reference_doctype, created.reference_name) == parent
    if route not in ("patch", "delete"):
        assert stored is not None and stored.content == CONTENT, route


def _check_refused(route, response, row):
    body = response.json()
    stored = Communication.objects.get(pk=row.pk)
    assert stored.content == CONTENT, route
    assert not Communication.objects.filter(content="ZZ Created").exists()
    if route == "list":
        assert response.status_code == 200, response.content[:300]
        contents = [entry["content"] for entry in body["message"]]
        assert CONTENT not in contents and ORPHAN in contents
    elif route.startswith("search"):
        assert response.status_code == 200 and body["message"] == [], (route, body)
    elif route == "value":
        assert response.status_code == 200 and body["message"] == {}, route
    elif route == "create":
        assert response.status_code == 403, response.content[:300]
        assert body["message"] == "Not permitted to create Communication"
    else:
        assert response.status_code == 403, (route, response.content[:300])
        assert body["message"] == f"No permission for Communication {row.pk}", route


@pytest.mark.parametrize("caller", list(CALLERS))
def test_every_communication_route_for_each_caller(world, administrator, make_user, api_as, caller):
    client = api_as(_caller(caller, world, administrator, make_user))
    for parent_kind in PARENTS:
        allowed = _allowed(caller, parent_kind)
        for route in ROUTES:
            Communication.objects.all().delete()
            parent = _parent(parent_kind, world, administrator)
            row = _communication(administrator, parent, name="zz-matrix-communication")
            if route == "list":
                _communication(administrator, ("", ""), content=ORPHAN)
            response = _call(client, route, row.pk, parent)
            if allowed:
                _check_allowed(route, response, row, parent)
            else:
                _check_refused(route, response, row)


@pytest.mark.parametrize("caller", ["norole", "owner", "outside_manager", "sysmgr", "administrator"])
def test_a_communication_on_a_task_follows_the_tasks_rule(world, administrator, make_user, api_as, caller):
    """PE-55 (`temp` A-162): a task is a CRM role's; a communication on one follows it, and the
    list agrees with the record route (the task's integer key compared as text)."""
    from activities.models import CRMTask

    users = world["users"]
    user = administrator if caller == "administrator" else users.get(caller) or users["rep"]
    task = CRMTask(title="ZZ Communication host")
    task.save(user=administrator)
    row = _communication(administrator, ("CRM Task", str(task.pk)), name="zz-task-communication")
    client = api_as(user)
    listed = CONTENT in [
        entry["content"]
        for entry in client.get(COMMUNICATIONS, {"fields": json.dumps(["name", "content"])}).json()["message"]
    ]
    read = client.get(f"{COMMUNICATIONS}{row.pk}/")
    if caller == "norole":
        assert not listed and read.status_code == 403
        assert read.json()["message"] == f"No permission for Communication {row.pk}"
    else:
        assert listed and read.status_code == 200, (caller, read.content[:300])


# --- the destination re-check (`frappe_core/views.py:110-147`; spec §3.5) --------------------


@pytest.fixture
def hidden(world, administrator):
    """A lead and a deal owned by the outside peer: `rep` may neither read nor write them."""
    outsider = world["users"]["outsider"]
    lead = CRMLead(status=CRMLeadStatus.objects.get(pk="New"), first_name="Hidden", lead_owner=outsider)
    lead.save(user=outsider)
    deal = CRMDeal(status=CRMDealStatus.objects.get(pk="Qualification"), deal_owner=outsider)
    deal.save(user=outsider)
    return {"lead": lead, "deal": deal}


@pytest.mark.parametrize(
    "target",
    [
        lambda w, h: {"reference_name": h["lead"].name},
        lambda w, h: {"reference_doctype": "CRM Deal", "reference_name": h["deal"].name},
        lambda w, h: {"reference_name": MISSING},
    ],
    ids=["hidden_lead", "hidden_deal", "missing_lead"],
)
def test_moving_a_communication_where_the_caller_may_not_write_is_refused(world, hidden, api_as, target):
    rep = world["users"]["rep"]
    mine = _communication(rep, ("CRM Lead", world["lead"].name), content="mine")
    response = api_as(rep).patch(f"{COMMUNICATIONS}{mine.pk}/", target(world, hidden), format="json")
    assert response.status_code == 403, response.content[:300]
    assert response.json()["message"] == "Not permitted to move Communication there"
    stored = Communication.objects.get(pk=mine.pk)
    assert (stored.reference_doctype, stored.reference_name) == ("CRM Lead", world["lead"].name)


def test_moving_a_communication_onto_a_record_the_caller_may_write_is_allowed(world, api_as):
    rep = world["users"]["rep"]
    mine = _communication(rep, ("CRM Lead", world["lead"].name), content="mine")
    response = api_as(rep).patch(
        f"{COMMUNICATIONS}{mine.pk}/", {"reference_doctype": "CRM Deal", "reference_name": world["deal"].name},
        format="json",
    )
    assert response.status_code == 200, response.content[:300]
    stored = Communication.objects.get(pk=mine.pk)
    assert (stored.reference_doctype, stored.reference_name) == ("CRM Deal", world["deal"].name)


def test_moving_a_communication_off_every_record_is_allowed(world, api_as):
    """A row with no parent hides nothing (`attachments.py:135-138`), so the re-check passes."""
    rep = world["users"]["rep"]
    mine = _communication(rep, ("CRM Lead", world["lead"].name), content="mine")
    response = api_as(rep).patch(
        f"{COMMUNICATIONS}{mine.pk}/", {"reference_doctype": "", "reference_name": ""}, format="json"
    )
    assert response.status_code == 200, response.content[:300]
    stored = Communication.objects.get(pk=mine.pk)
    assert (stored.reference_doctype, stored.reference_name) == ("", "")


def test_rename_is_not_served(world, administrator, api_as):
    """Upstream's `communication.json` (version-15) sets no `allow_rename` (PE-24): the route
    does not exist."""
    row = _communication(administrator, ("", ""))
    response = api_as(administrator).post(
        f"{COMMUNICATIONS}{row.pk}/rename/", {"new_name": "zz-renamed"}, format="json"
    )
    assert response.status_code in (404, 405)
