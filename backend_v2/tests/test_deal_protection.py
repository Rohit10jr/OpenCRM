"""Who may see and change a deal, through every route it has (specs/SALES.md §4, milestone 6).

Ported (REBUILD_PLAN S14) from `backend/tests/test_permissions.py:181-190` (the matrix for CRM
Deal, whose owner column is `deal_owner`) and the Deal side of `:281-328`, with expected answers
unchanged: the old `fetch_rows` under `session_user` becomes the REST list as that user.

New (the SALES protection matrix, as Lead's, Codex R-43): every served route for each kind of
caller with the sales hierarchy on, bodies and database asserted; create by role (`status` may
be left out); the owner handed to anyone (temp A-115); read-only fields; the `contacts` rows and
the double save on create; a PATCH replacing rows; an assignment notification refusing the
delete; a delete's cleanup; the shared actions with their real verbs.
"""

import json

import pytest

from accounts.models import CRMSalesHierarchy
from activities.models import ToDo
from configuration.models import FCRMSettings
from contacts.models import Contact, ContactEmail
from sales.models import CRMContacts, CRMDeal, CRMDealStatus
from sales.permissions import DealRules

pytestmark = pytest.mark.django_db

DEALS = "/api/v1/deals/"


@pytest.fixture
def users(make_user):
    """boss -> manager -> rep (+ sibling under manager), and the others outside the tree."""
    return {
        "boss": make_user("boss@example.com", roles=["Sales Manager"]),
        "manager": make_user("manager@example.com", roles=["Sales Manager"]),
        "rep": make_user("rep@example.com", roles=["Sales User"]),
        "sibling": make_user("sibling@example.com", roles=["Sales User"]),
        "outsider": make_user("outsider@example.com", roles=["Sales User"]),
        "outside_manager": make_user("outsidemgr@example.com", roles=["Sales Manager"]),
        "sysmgr": make_user("sysmgr@example.com", roles=["System Manager"]),
        "norole": make_user("norole@example.com"),
    }


@pytest.fixture
def enable_hierarchy(administrator):
    def _set(enabled: bool):
        settings = FCRMSettings.load_or_create(user=administrator)
        settings.enable_sales_hierarchy = enabled
        settings.save(user=administrator)

    return _set


@pytest.fixture
def hierarchy(users, administrator):
    boss = CRMSalesHierarchy(user=users["boss"], full_name="Boss")
    boss.save(user=administrator)
    manager = CRMSalesHierarchy(user=users["manager"], full_name="Manager", reports_to=boss)
    manager.save(user=administrator)
    for key in ("rep", "sibling"):
        CRMSalesHierarchy(user=users[key], full_name=key.title(), reports_to=manager).save(user=administrator)


def _status():
    return CRMDealStatus.objects.get(pk="Qualification")


@pytest.fixture
def records(users, administrator):
    """One deal owned by each of boss / manager / rep / outsider."""
    out = {}
    for key in ("boss", "manager", "rep", "outsider"):
        deal = CRMDeal(status=_status(), deal_owner=users[key])
        deal.save(user=users[key])
        out[key] = deal
    return out


def _visible(client):
    response = client.get(DEALS, {"fields": json.dumps(["deal_owner"]), "limit_page_length": 0})
    assert response.status_code == 200, response.content[:300]
    return {row["deal_owner"] for row in response.json()["message"]}


# --- the matrix for deals (`test_permissions.py:181-190`) ------------------------------------


def test_the_matrix_holds_for_deals_too(records, users, administrator, hierarchy, enable_hierarchy, api_as):
    enable_hierarchy(True)
    assert _visible(api_as(users["manager"])) == {users["manager"].name, users["rep"].name}
    assert _visible(api_as(users["rep"])) == {users["rep"].name}
    assert _visible(api_as(administrator)) == {users[k].name for k in ("boss", "manager", "rep", "outsider")}


@pytest.mark.parametrize("actor", ["boss", "manager", "rep", "outsider"])
def test_list_filtering_and_has_permission_agree(records, users, hierarchy, enable_hierarchy, api_as, actor):
    enable_hierarchy(True)
    client = api_as(users[actor])
    listed = {r["name"] for r in client.get(DEALS, {"limit_page_length": 0}).json()["message"]}
    for key, deal in records.items():
        allowed = client.get(f"{DEALS}{deal.name}/").status_code == 200
        assert allowed == (deal.name in listed), f"{actor}: {key}"


def test_create_is_permitted_for_unsaved_documents(users, enable_hierarchy):
    enable_hierarchy(True)
    assert DealRules.has_object_rule(users["rep"], CRMDeal(), "create") is True


def test_a_deal_without_a_deal_owner_is_hidden_from_its_creator(users, enable_hierarchy, api_as):
    """`deal_owner`, not the document's `owner`, is the access column."""
    enable_hierarchy(False)
    deal = CRMDeal(status=_status())
    deal.save(user=users["rep"])
    assert deal.owner_id == users["rep"].name
    assert api_as(users["rep"]).get(f"{DEALS}{deal.name}/").status_code == 403


# --- every route for each kind of caller (hierarchy on) --------------------------------------

#: As `test_lead_protection.CALLERS`.
CALLERS = {
    "owner": True, "manager_above": True, "assigned_open": True, "assigned_closed": True,
    "sales_manager_outside_tree": True, "sysmgr": True, "administrator": True,
    "sibling_peer": False, "outside_peer": False, "assigned_cancelled": False, "norole": False,
}
ROUTES = ["list", "search_get", "search_post", "value", "read", "patch", "permissions", "rename", "delete"]
PTYPES = ("read", "write", "delete", "create", "share", "print", "email")


@pytest.fixture
def subject(users, administrator, hierarchy, enable_hierarchy):
    enable_hierarchy(True)
    # Saved by its owner, and each assignment by its assignee: self-assignment raises no
    # notification, and a notification would refuse the delete (as `backend/`).
    deal = CRMDeal(status=_status(), deal_owner=users["rep"], organization_name="Subject")
    deal.save(user=users["rep"])
    return deal


def _caller(name, users, administrator, subject, make_user):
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
    todo = ToDo(reference_type="CRM Deal", reference_name=subject.name, allocated_to=assignee,
                status="Cancelled" if status == "Cancelled" else "Open")
    todo.save(user=assignee)
    if status == "Closed":
        todo.status = "Closed"
        todo.save(user=assignee)
    # The ToDo moved the owner (sales/signals.py); put it back.
    CRMDeal.objects.filter(pk=subject.pk).update(deal_owner=users["rep"])
    return assignee


def _call(client, route, name):
    if route == "list":
        return client.get(DEALS, {"filters": json.dumps({"name": name})})
    if route == "search_get":
        return client.get(f"{DEALS}search/", {"txt": name[:9]})
    if route == "search_post":
        return client.post(f"{DEALS}search/", {"txt": name[:9]}, format="json")
    if route == "value":
        return client.get(f"{DEALS}value/", {"fieldname": "organization_name", "filters": json.dumps({"name": name})})
    if route == "read":
        return client.get(f"{DEALS}{name}/")
    if route == "patch":
        return client.patch(f"{DEALS}{name}/", {"next_step": "Call back"}, format="json")
    if route == "permissions":
        return client.get(f"{DEALS}{name}/permissions/")
    if route == "rename":
        return client.post(f"{DEALS}{name}/rename/", {"new_name": f"{name}-2"}, format="json")
    return client.delete(f"{DEALS}{name}/")


@pytest.mark.parametrize("route", ROUTES)
@pytest.mark.parametrize("caller", list(CALLERS))
def test_every_deal_route_for_each_caller(users, administrator, subject, make_user, api_as, caller, route):
    user = _caller(caller, users, administrator, subject, make_user)
    response = _call(api_as(user), route, subject.name)
    body = response.json()
    stored = CRMDeal.objects.filter(pk=subject.pk).first()
    if CALLERS[caller]:
        assert response.status_code == 200, (caller, route, response.content[:300])
        if route in ("list", "search_get", "search_post"):
            assert any(subject.name in json.dumps(row) for row in body["message"]), (caller, route)
        elif route == "value":
            assert body["message"] == {"organization_name": "Subject"}
        elif route == "read":
            assert (body["message"]["name"], body["message"]["organization_name"]) == (subject.name, "Subject")
        elif route == "patch":
            assert body["message"]["next_step"] == "Call back" and stored.next_step == "Call back"
        elif route == "permissions":
            assert body["message"] == {"permissions": dict.fromkeys(PTYPES, True)}
        elif route == "rename":
            assert stored is None and CRMDeal.objects.filter(pk=f"{subject.name}-2").exists()
        elif route == "delete":
            assert stored is None
        return
    if route in ("list", "search_get", "search_post"):
        assert response.status_code == 200 and body["message"] == [], (caller, route)
    elif route == "value":
        assert response.status_code == 200 and body["message"] == {}, (caller, route)
    elif route == "rename":
        assert response.status_code == 417
        assert body["message"] == f"You need write permission on CRM Deal {subject.name} to rename"
    else:
        assert response.status_code == 403, (caller, route)
        assert body["message"] == f"No permission for CRM Deal {subject.name}"
    assert stored is not None and stored.next_step == ""


@pytest.mark.parametrize("caller", ["rep", "sysmgr", "norole"])
def test_create_needs_a_crm_role(users, api_as, caller):
    """`status` may be left out: the deal defaults it (`AUTO_DEFAULTED_FIELDS`)."""
    response = api_as(users[caller]).post(DEALS, {"organization_name": "Fresh", "deal_owner": users["rep"].name}, format="json")
    if caller == "norole":
        assert response.status_code == 403
        assert response.json()["message"] == "Not permitted to create CRM Deal"
        assert not CRMDeal.objects.filter(organization_name="Fresh").exists()
    else:
        assert response.status_code == 200, response.content[:300]
        assert response.json()["message"]["status"] == "Qualification"
        assert CRMDeal.objects.get(organization_name="Fresh").owner_id == users[caller].name


def test_a_writer_may_hand_the_deal_to_anyone(users, subject, api_as):
    """No destination check on `deal_owner`, as `backend/` (temp A-115); the giver keeps it
    through their own assignment, the new owner can read it."""
    client = api_as(users["rep"])
    response = client.patch(f"{DEALS}{subject.name}/", {"deal_owner": users["outsider"].name}, format="json")
    assert response.status_code == 200, response.content[:300]
    assert CRMDeal.objects.get(pk=subject.pk).deal_owner_id == users["outsider"].name
    assert api_as(users["outsider"]).get(f"{DEALS}{subject.name}/").status_code == 200


# --- the record route's writes -----------------------------------------------------------------


def test_the_audit_and_cache_fields_are_read_only(users, subject, api_as):
    response = api_as(users["rep"]).patch(
        f"{DEALS}{subject.name}/",
        {"owner": users["outsider"].name, "_assign": [users["outsider"].name], "next_step": "Call"},
        format="json",
    )
    assert response.status_code == 200, response.content[:300]
    stored = CRMDeal.objects.get(pk=subject.pk)
    assert (stored.owner_id, stored.next_step) == (users["rep"].name, "Call")
    assert users["outsider"].name not in stored._assign


def _contact(user, email):
    contact = Contact(first_name="Jane", last_name="Doe")
    contact.save(user=user)
    ContactEmail(parent_contact=contact, email_id=email, is_primary=True).save(user=user)
    contact.refresh_from_db()
    contact.save(user=user)
    return contact


def test_create_writes_the_contact_rows_and_saves_the_deal_again(users, api_as):
    """FINDINGS 8: the deal is saved again once its rows are written, so a lone contact
    becomes primary and its details reach the deal in the same response; the Link is given
    by name (FINDINGS 9)."""
    contact = _contact(users["rep"], "jane@acme.com")
    response = api_as(users["rep"]).post(
        DEALS,
        {"organization_name": "Rows", "deal_owner": users["rep"].name, "contacts": [{"contact": contact.name}],
         "products": [{"product_name": "Widget", "qty": 2, "rate": 50}]},
        format="json",
    )
    assert response.status_code == 200, response.content[:300]
    body = response.json()["message"]
    assert [(row["contact"], row["is_primary"], row["email"]) for row in body["contacts"]] == [
        (contact.name, 1, "jane@acme.com")
    ]
    assert body["email"] == "jane@acme.com"
    assert float(body["total"]) == 100


def test_patching_the_rows_replaces_them(users, subject, api_as):
    client = api_as(users["rep"])
    first, second = _contact(users["rep"], "a@acme.com"), _contact(users["rep"], "b@acme.com")
    client.patch(f"{DEALS}{subject.name}/", {"contacts": [{"contact": first.name}]}, format="json")
    response = client.patch(f"{DEALS}{subject.name}/", {"contacts": [{"contact": second.name}]}, format="json")
    assert [row["contact"] for row in response.json()["message"]["contacts"]] == [second.name]
    assert list(CRMContacts.objects.filter(parent_deal=subject).values_list("contact_id", flat=True)) == [second.name]


def test_an_assignment_notification_refuses_the_delete(users, administrator, subject, api_as):
    from activities.assignment import assign_to_user

    assign_to_user("CRM Deal", subject.name, users["outsider"].name, by=administrator.name)
    response = api_as(administrator).delete(f"{DEALS}{subject.name}/")
    assert response.status_code == 417, response.content[:300]
    assert response.json()["message"].startswith(
        f"Cannot delete or cancel because CRM Deal {subject.name} is linked with CRM Notification"
    )
    assert CRMDeal.objects.filter(pk=subject.pk).exists()


def test_a_delete_removes_the_rows_todos_and_versions(users, subject, api_as):
    from core.models import Version
    from sales.models import CRMProducts, CRMStatusChangeLog

    client = api_as(users["rep"])
    contact = _contact(users["rep"], "a@acme.com")
    client.patch(
        f"{DEALS}{subject.name}/",
        {"next_step": "x", "probability": 55, "contacts": [{"contact": contact.name}],
         "products": [{"product_name": "A", "qty": 1, "rate": 10}]},
        format="json",
    )
    assert Version.objects.filter(ref_doctype="CRM Deal", docname=subject.name).exists()
    assert client.delete(f"{DEALS}{subject.name}/").status_code == 200
    assert not CRMContacts.objects.filter(parent_deal_id=subject.name).exists()
    assert not CRMProducts.objects.filter(parent=subject.name).exists()
    assert not CRMStatusChangeLog.objects.filter(parent=subject.name).exists()
    assert not ToDo.objects.filter(reference_type="CRM Deal", reference_name=subject.name).exists()
    assert not Version.objects.filter(ref_doctype="CRM Deal", docname=subject.name).exists()


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("post", "bulk-delete/"), ("post", "bulk-update/"), ("post", "{name}/linked-documents/"),
        ("get", "export/"), ("post", "export/"), ("get", "list-view/"), ("post", "list-view/"),
        ("get", "{name}/linked-documents/"),
    ],
)
def test_the_shared_actions_wait_for_milestone_11(api_as, administrator, subject, method, path):
    """A GET is a 404; a POST falls to the record route, which takes no POST: 405 (A-126)."""
    response = getattr(api_as(administrator), method)(f"{DEALS}{path.format(name=subject.name)}", {}, format="json")
    assert response.status_code == (405 if method == "post" else 404), response.content[:300]


def test_like_on_a_link_matches_the_linked_name(users, administrator, api_as):
    """`like` on a Link column compares the stored name (core/filters.py): it used to build
    `<fk>_id__icontains`, which Django refuses, so the Deal link search (`organization`, its
    `SEARCH_FIELD`) and any `like` list filter on a Link answered 500."""
    from contacts.models import CRMOrganization

    org = CRMOrganization(organization_name="Acme Widgets")
    org.save(user=administrator)
    deal = CRMDeal(status=_status(), deal_owner=users["rep"], organization=org)
    deal.save(user=users["rep"])
    client = api_as(users["rep"])
    rows = client.get(DEALS, {"filters": json.dumps({"organization": ["like", "%Widg%"]})}).json()["message"]
    assert [row["name"] for row in rows] == [deal.name]
    found = client.get(f"{DEALS}search/", {"txt": "Widg"}).json()["message"]
    assert any(deal.name in json.dumps(row) for row in found)


@pytest.mark.parametrize(("pattern", "empty_kept"), [("%", False), ("%Widg%", True)])
def test_not_like_on_an_empty_link_treats_it_as_empty_text(users, administrator, api_as, pattern, empty_kept):
    """PE-53: upstream's `ifnull(column, '') not like pattern`: an empty Link is '', so `%`
    leaves it out and `%Widg%` keeps it."""
    from contacts.models import CRMOrganization

    org = CRMOrganization(organization_name="Acme Widgets")
    org.save(user=administrator)
    linked = CRMDeal(status=_status(), deal_owner=users["rep"], organization=org)
    linked.save(user=users["rep"])
    empty = CRMDeal(status=_status(), deal_owner=users["rep"])
    empty.save(user=users["rep"])
    rows = api_as(users["rep"]).get(
        DEALS, {"filters": json.dumps({"organization": ["not like", pattern]}), "limit_page_length": 0}
    ).json()["message"]
    names = {row["name"] for row in rows}
    assert linked.name not in names
    assert (empty.name in names) is empty_kept


@pytest.mark.parametrize("caller", list(CALLERS))
def test_create_for_each_caller(users, administrator, hierarchy, enable_hierarchy, make_user, api_as, caller):
    """Create, for the matrix's callers: any CRM role may create (a candidate payload passes the
    object rule); a caller with none is refused and no row is written."""
    enable_hierarchy(True)
    simple = {
        "owner": "rep", "manager_above": "manager", "sibling_peer": "sibling", "outside_peer": "outsider",
        "sales_manager_outside_tree": "outside_manager", "sysmgr": "sysmgr", "norole": "norole",
    }
    user = (
        administrator if caller == "administrator"
        else users[simple[caller]] if caller in simple
        else make_user(f"{caller}@example.com", roles=["Sales User"])
    )
    response = api_as(user).post(DEALS, {"organization_name": "Created", "deal_owner": user.name}, format="json")
    if caller == "norole":
        assert response.status_code == 403
        assert response.json()["message"] == "Not permitted to create CRM Deal"
        assert not CRMDeal.objects.filter(organization_name="Created").exists()
        return
    assert response.status_code == 200, (caller, response.content[:300])
    body = response.json()["message"]
    assert (body["organization_name"], body["status"], body["deal_owner"]) == ("Created", "Qualification", user.name)
    assert CRMDeal.objects.get(pk=body["name"]).owner_id == user.name


def test_a_deals_rolling_responses_go_with_it(users, subject, api_as):
    from sla.models import CRMRollingResponseTime

    CRMRollingResponseTime(parenttype="CRM Deal", parentfield="rolling_responses", parent=subject.name,
                           status="Fulfilled").save(user=users["rep"])
    assert api_as(users["rep"]).delete(f"{DEALS}{subject.name}/").status_code == 200
    assert not CRMRollingResponseTime.objects.filter(parent=subject.name).exists()


def test_deleting_a_contact_removes_its_rows_and_clears_the_deals_link(users, administrator, subject, api_as):
    """`CRMContacts.contact` CASCADE and `CRMDeal.contact` SET_NULL, as `backend/` (SALES §10)."""
    contact = _contact(users["rep"], "gone@acme.com")
    CRMContacts(parent_deal=subject, contact=contact).save(user=users["rep"])
    CRMDeal.objects.filter(pk=subject.pk).update(contact=contact)
    assert api_as(administrator).delete(f"/api/v1/contacts/{contact.name}/").status_code == 200
    assert not CRMContacts.objects.filter(parent_deal=subject).exists()
    assert CRMDeal.objects.get(pk=subject.pk).contact_id is None
