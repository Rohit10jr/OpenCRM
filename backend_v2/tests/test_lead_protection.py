"""Who may see and change a lead, through every route it has (specs/SALES.md §4, milestone 4).

Ported (REBUILD_PLAN S14) from `backend/tests/test_permissions.py:115-328` (the Lead cases;
the Deal ones come with milestone 6), `:887-918` (the owner column), with expected answers
unchanged. The old `fetch_rows` under `session_user` becomes the REST list as that user, and
`check_object_permission` the record route or the rule itself; the statuses are `sales/0002`'s;
the hierarchy rows are saved through the model, whose tree save sets `lft`/`rgt`.

New (the SALES protection matrix): PE-50 (a caller with no CRM role sees and does nothing) and
each route for each kind of caller, with the destination owner on PATCH left free, as
`backend/` (temp A-115).
"""

import json

import pytest

from accounts.models import CRMSalesHierarchy
from activities.models import ToDo
from configuration.models import FCRMSettings
from sales.models import CRMLead, CRMLeadStatus
from sales.permissions import LeadRules

pytestmark = pytest.mark.django_db

LEADS = "/api/v1/leads/"
ALL = {"Boss", "Manager", "Rep", "Outsider"}


@pytest.fixture
def users(make_user):
    """boss -> manager -> rep, plus an unrelated outsider."""
    return {
        "boss": make_user("boss@example.com", roles=["Sales Manager"]),
        "manager": make_user("manager@example.com", roles=["Sales Manager"]),
        "rep": make_user("rep@example.com", roles=["Sales User"]),
        "outsider": make_user("outsider@example.com", roles=["Sales User"]),
        "sysmgr": make_user("sysmgr@example.com", roles=["System Manager"]),
        "norole": make_user("norole@example.com"),
    }


@pytest.fixture
def hierarchy(users, administrator):
    boss = CRMSalesHierarchy(user=users["boss"], full_name="Boss")
    boss.save(user=administrator)
    manager = CRMSalesHierarchy(user=users["manager"], full_name="Manager", reports_to=boss)
    manager.save(user=administrator)
    CRMSalesHierarchy(user=users["rep"], full_name="Rep", reports_to=manager).save(user=administrator)
    return CRMSalesHierarchy.objects.all()


@pytest.fixture
def enable_hierarchy(administrator):
    def _set(enabled: bool):
        settings = FCRMSettings.load_or_create(user=administrator)
        settings.enable_sales_hierarchy = enabled
        settings.save(user=administrator)

    return _set


@pytest.fixture
def records(users, administrator):
    """One lead owned by each of boss / manager / rep / outsider."""
    status = CRMLeadStatus.objects.get(pk="New")
    out = {"leads": {}}
    for key in ("boss", "manager", "rep", "outsider"):
        lead = CRMLead(status=status, first_name=key.title(), lead_owner=users[key])
        lead.save(user=administrator)
        out["leads"][key] = lead
    return out


def _todo(administrator, **values):
    todo = ToDo(**values)
    todo.save(user=administrator)
    return todo


@pytest.fixture
def visible_leads(api_as):
    def _visible(user) -> set[str]:
        response = api_as(user).get(
            LEADS, {"fields": json.dumps(["first_name"]), "limit_page_length": 0}
        )
        assert response.status_code == 200, response.content[:300]
        return {row["first_name"] for row in response.json()["message"]}

    return _visible


# --- the matrix (`test_permissions.py:115-191`) ----------------------------------------------


def test_administrator_sees_everything(records, administrator, enable_hierarchy, visible_leads):
    enable_hierarchy(True)
    assert visible_leads(administrator) == ALL


def test_administrator_is_unrestricted_by_role_too(records, administrator):
    """Frappe treats the literal `Administrator` *user* as privileged."""
    assert LeadRules.list_rule(administrator) is None


def test_system_manager_sees_everything(records, users, enable_hierarchy, visible_leads):
    enable_hierarchy(True)
    assert visible_leads(users["sysmgr"]) == ALL


def test_sales_manager_hierarchy_off_sees_everything(records, users, enable_hierarchy, visible_leads):
    enable_hierarchy(False)
    assert visible_leads(users["manager"]) == ALL


def test_sales_manager_hierarchy_on_but_not_in_tree_sees_everything(
    records, users, enable_hierarchy, visible_leads
):
    """**Deliberate upstream** (`org_hierarchy.py:30`): a Sales Manager never placed in the
    tree keeps the legacy see-everything behaviour."""
    enable_hierarchy(True)
    assert visible_leads(users["manager"]) == ALL


def test_sales_manager_in_tree_sees_own_and_subtree(records, users, hierarchy, enable_hierarchy, visible_leads):
    enable_hierarchy(True)
    assert visible_leads(users["manager"]) == {"Manager", "Rep"}


def test_boss_in_tree_sees_the_whole_subtree(records, users, hierarchy, enable_hierarchy, visible_leads):
    enable_hierarchy(True)
    assert visible_leads(users["boss"]) == {"Boss", "Manager", "Rep"}


def test_sales_user_hierarchy_off_sees_only_own(records, users, enable_hierarchy, visible_leads):
    enable_hierarchy(False)
    assert visible_leads(users["rep"]) == {"Rep"}


def test_sales_user_in_tree_sees_own_and_subtree(records, users, hierarchy, enable_hierarchy, visible_leads):
    """A leaf's subtree is just itself."""
    enable_hierarchy(True)
    assert visible_leads(users["rep"]) == {"Rep"}


def test_outsider_sees_only_own(records, users, hierarchy, enable_hierarchy, visible_leads):
    enable_hierarchy(True)
    assert visible_leads(users["outsider"]) == {"Outsider"}


def test_hierarchy_disabled_ignores_the_tree(records, users, hierarchy, enable_hierarchy, visible_leads):
    enable_hierarchy(False)
    assert visible_leads(users["manager"]) == ALL


# --- assignment via ToDo (`:203-281`) --------------------------------------------------------


def test_direct_assignment_grants_access(records, users, administrator, enable_hierarchy, visible_leads):
    enable_hierarchy(False)
    _todo(administrator, reference_type="CRM Lead", reference_name=records["leads"]["boss"].name,
          allocated_to=users["rep"], status="Open")
    assert visible_leads(users["rep"]) == {"Rep", "Boss"}


def test_cancelled_assignment_grants_nothing(records, users, administrator, enable_hierarchy, visible_leads):
    enable_hierarchy(False)
    _todo(administrator, reference_type="CRM Lead", reference_name=records["leads"]["boss"].name,
          allocated_to=users["rep"], status="Cancelled")
    assert visible_leads(users["rep"]) == {"Rep"}


def test_closed_assignment_still_grants_access(records, users, administrator, enable_hierarchy, visible_leads):
    """Closed is excluded from the *display* list but not from access."""
    enable_hierarchy(False)
    _todo(administrator, reference_type="CRM Lead", reference_name=records["leads"]["boss"].name,
          allocated_to=users["rep"], status="Closed")
    assert visible_leads(users["rep"]) == {"Rep", "Boss"}


def test_assignment_to_a_subtree_member_grants_the_manager_access(
    records, users, administrator, hierarchy, enable_hierarchy, visible_leads
):
    enable_hierarchy(True)
    _todo(administrator, reference_type="CRM Lead", reference_name=records["leads"]["outsider"].name,
          allocated_to=users["rep"], status="Open")
    assert "Outsider" in visible_leads(users["manager"])


def test_assignment_for_another_doctype_does_not_leak(records, users, administrator, enable_hierarchy, visible_leads):
    """A ToDo pointing at a Deal must not unlock a Lead of the same name."""
    enable_hierarchy(False)
    _todo(administrator, reference_type="CRM Deal", reference_name=records["leads"]["boss"].name,
          allocated_to=users["rep"], status="Open")
    assert visible_leads(users["rep"]) == {"Rep"}


def test_a_forged_assign_cache_grants_nothing(records, users, enable_hierarchy, visible_leads):
    """`_assign` is a cache; the rule must ignore it."""
    enable_hierarchy(False)
    CRMLead.objects.filter(pk=records["leads"]["boss"].name).update(_assign=[users["rep"].name])
    assert visible_leads(users["rep"]) == {"Rep"}


# --- the object rule agrees with the list (`:281-328`) ---------------------------------------


@pytest.mark.parametrize("actor", ["boss", "manager", "rep", "outsider"])
def test_list_filtering_and_has_permission_agree(records, users, hierarchy, enable_hierarchy, api_as, actor):
    """No row visible in a list but 403 on read, and no row hidden from the list but
    readable directly."""
    enable_hierarchy(True)
    client = api_as(users[actor])
    listed = {r["name"] for r in client.get(LEADS, {"limit_page_length": 0}).json()["message"]}
    for key, lead in records["leads"].items():
        allowed = client.get(f"{LEADS}{lead.name}/").status_code == 200
        assert allowed == (lead.name in listed), f"{actor}: {key}"


@pytest.mark.parametrize("actor", ["manager", "rep"])
def test_list_and_object_agree_with_hierarchy_off(records, users, enable_hierarchy, actor):
    enable_hierarchy(False)
    user = users[actor]
    rule = LeadRules.list_rule(user)
    rows = CRMLead.objects.all() if rule is None else CRMLead.objects.filter(rule)
    listed = set(rows.values_list("pk", flat=True))
    for lead in records["leads"].values():
        assert LeadRules.has_object_rule(user, lead, "read") == (lead.name in listed)


def test_create_is_permitted_for_unsaved_documents(users, enable_hierarchy):
    """`org_hierarchy.py:84-85` - skip it and every create fails."""
    enable_hierarchy(True)
    assert LeadRules.has_object_rule(users["rep"], CRMLead(first_name="New"), "create") is True


def test_create_ptype_passes_even_for_a_saved_document(records, users, enable_hierarchy):
    enable_hierarchy(True)
    assert LeadRules.has_object_rule(users["rep"], records["leads"]["boss"], "create") is True


def test_detail_route_denies_a_hidden_row(records, users, enable_hierarchy, api_as):
    enable_hierarchy(False)
    hidden = records["leads"]["boss"].name
    assert api_as(users["rep"]).get(f"{LEADS}{hidden}/").status_code == 403


# --- the owner column (`:892-918`) -----------------------------------------------------------


def test_a_lead_without_a_lead_owner_is_hidden_from_its_creator(users, enable_hierarchy, visible_leads):
    """`lead_owner`, not the document's `owner`, is the access column: a Sales User who
    leaves it blank cannot see their own lead afterwards."""
    enable_hierarchy(False)
    lead = CRMLead(status=CRMLeadStatus.objects.get(pk="New"), first_name="Ownerless")
    lead.save(user=users["rep"])
    assert "Ownerless" not in visible_leads(users["rep"])


def test_document_owner_alone_does_not_grant_access(users, enable_hierarchy):
    enable_hierarchy(False)
    lead = CRMLead(status=CRMLeadStatus.objects.get(pk="New"), first_name="ByRep")
    lead.save(user=users["rep"])
    assert lead.owner_id == users["rep"].name
    assert LeadRules.has_object_rule(users["rep"], lead, "read") is False


# --- query protection (`test_permissions.py:538-576`) -----------------------------------------


def _rows(client, **params):
    params = {key: json.dumps(value) if not isinstance(value, str) else value for key, value in params.items()}
    response = client.get(LEADS, {**params, "limit_page_length": 0})
    assert response.status_code == 200, response.content[:300]
    return response.json()["message"]


def test_fields_cannot_expose_a_hidden_row(records, users, enable_hierarchy, api_as):
    enable_hierarchy(False)
    assert {r["first_name"] for r in _rows(api_as(users["rep"]), fields=["*"])} == {"Rep"}


def test_order_by_cannot_expose_a_hidden_row(records, users, enable_hierarchy, api_as):
    enable_hierarchy(False)
    rows = _rows(api_as(users["rep"]), fields=["first_name"], order_by="lead_owner desc")
    assert {r["first_name"] for r in rows} == {"Rep"}


def test_filters_cannot_expose_a_hidden_row(records, users, enable_hierarchy, api_as):
    """Asking for someone else's record by name must return nothing, not 403 vs 200."""
    enable_hierarchy(False)
    rows = _rows(api_as(users["rep"]), fields=["first_name"], filters={"name": records["leads"]["boss"].name})
    assert rows == []


def test_or_filters_cannot_widen_the_permission_filter(records, users, enable_hierarchy, api_as):
    enable_hierarchy(False)
    rows = _rows(
        api_as(users["rep"]), fields=["first_name"],
        or_filters={"first_name": "Boss", "lead_owner": users["outsider"].name},
    )
    assert rows == []


# --- new: PE-50 and every route for each kind of caller (hierarchy on) -----------------------

#: Who may use a saved lead owned by `rep`, with the sales hierarchy on (boss -> manager ->
#: rep, and `sibling` beside rep under manager): its owner, the manager above it, an Open or
#: Closed assignee, a Sales Manager outside the tree, a System Manager, Administrator. Not: a
#: sibling peer in the tree, a Sales User outside it, a Cancelled assignee, no CRM role.
CALLERS = {
    "owner": True, "manager_above": True, "assigned_open": True, "assigned_closed": True,
    "sales_manager_outside_tree": True, "sysmgr": True, "administrator": True,
    "sibling_peer": False, "outside_peer": False, "assigned_cancelled": False, "norole": False,
}
ROUTES = ["list", "search_get", "search_post", "value", "read", "patch", "permissions", "rename", "delete"]
PTYPES = ("read", "write", "delete", "create", "share", "print", "email")


@pytest.fixture
def subject(users, administrator, hierarchy, enable_hierarchy, make_user):
    enable_hierarchy(True)
    sibling = make_user("sibling@example.com", roles=["Sales User"])
    manager_node = CRMSalesHierarchy.objects.get(user=users["manager"])
    CRMSalesHierarchy(user=sibling, full_name="Sibling", reports_to=manager_node).save(user=administrator)
    users["sibling"] = sibling
    users["outside_manager"] = make_user("outsidemgr@example.com", roles=["Sales Manager"])
    # Saved by its owner, and each assignment below by its assignee: assigning yourself
    # raises no notification, and a notification would refuse the delete (as `backend/`).
    lead = CRMLead(status=CRMLeadStatus.objects.get(pk="New"), first_name="Subject", lead_owner=users["rep"])
    lead.save(user=users["rep"])
    return lead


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
    todo = ToDo(reference_type="CRM Lead", reference_name=subject.name, allocated_to=assignee,
                status="Cancelled" if status == "Cancelled" else "Open")
    todo.save(user=assignee)
    if status == "Closed":
        todo.status = "Closed"
        todo.save(user=assignee)
    # The ToDo moved the owner (sales/signals.py); put it back, so the assignment alone is
    # what grants access.
    CRMLead.objects.filter(pk=subject.pk).update(lead_owner=users["rep"])
    return assignee


def _call(client, route, name):
    if route == "list":
        return client.get(LEADS, {"filters": json.dumps({"name": name})})
    if route == "search_get":
        return client.get(f"{LEADS}search/", {"txt": "Subject"})
    if route == "search_post":
        return client.post(f"{LEADS}search/", {"txt": "Subject"}, format="json")
    if route == "value":
        return client.get(f"{LEADS}value/", {"fieldname": "first_name", "filters": json.dumps({"name": name})})
    if route == "read":
        return client.get(f"{LEADS}{name}/")
    if route == "patch":
        return client.patch(f"{LEADS}{name}/", {"job_title": "CTO"}, format="json")
    if route == "permissions":
        return client.get(f"{LEADS}{name}/permissions/")
    if route == "rename":
        return client.post(f"{LEADS}{name}/rename/", {"new_name": f"{name}-2"}, format="json")
    return client.delete(f"{LEADS}{name}/")


@pytest.mark.parametrize("route", ROUTES)
@pytest.mark.parametrize("caller", list(CALLERS))
def test_every_lead_route_for_each_caller(users, administrator, subject, make_user, api_as, caller, route):
    user = _caller(caller, users, administrator, subject, make_user)
    response = _call(api_as(user), route, subject.name)
    body = response.json()
    stored = CRMLead.objects.filter(pk=subject.pk).first()
    if CALLERS[caller]:
        assert response.status_code == 200, (caller, route, response.content[:300])
        if route in ("list", "search_get", "search_post"):
            assert any(subject.name in json.dumps(row) for row in body["message"]), (caller, route)
        elif route == "value":
            assert body["message"] == {"first_name": "Subject"}
        elif route == "read":
            assert (body["message"]["name"], body["message"]["first_name"]) == (subject.name, "Subject")
        elif route == "patch":
            assert body["message"]["job_title"] == "CTO" and stored.job_title == "CTO"
        elif route == "permissions":
            assert body["message"] == {"permissions": dict.fromkeys(PTYPES, True)}
        elif route == "rename":
            assert stored is None and CRMLead.objects.filter(pk=f"{subject.name}-2").exists()
        elif route == "delete":
            assert stored is None
        return
    if route in ("list", "search_get", "search_post"):
        assert response.status_code == 200 and body["message"] == [], (caller, route)
    elif route == "value":
        assert response.status_code == 200 and body["message"] == {}, (caller, route)
    elif route == "rename":
        assert response.status_code == 417
        assert body["message"] == f"You need write permission on CRM Lead {subject.name} to rename"
    else:
        assert response.status_code == 403, (caller, route)
        assert body["message"] == f"No permission for CRM Lead {subject.name}"
    assert stored is not None and stored.job_title == ""


@pytest.mark.parametrize("caller", ["rep", "sysmgr", "norole"])
def test_create_needs_a_crm_role(users, api_as, caller):
    """`status` may be left out: the lead defaults it (`AUTO_DEFAULTED_FIELDS`)."""
    response = api_as(users[caller]).post(LEADS, {"first_name": "Fresh", "lead_owner": users["rep"].name}, format="json")
    if caller == "norole":
        assert response.status_code == 403
        assert response.json()["message"] == "Not permitted to create CRM Lead"
        assert not CRMLead.objects.filter(first_name="Fresh").exists()
    else:
        assert response.status_code == 200, response.content[:300]
        assert response.json()["message"]["status"] == "New"
        assert CRMLead.objects.get(first_name="Fresh").owner_id == users[caller].name


def test_a_writer_may_hand_the_lead_to_anyone(users, subject, api_as):
    """`backend/` has no destination check on `lead_owner` (temp A-115): the owner gives the
    lead to a peer they cannot see. The giver keeps it through their own assignment (the owner
    sync only adds ToDos), and the new owner can now read it."""
    client = api_as(users["rep"])
    response = client.patch(f"{LEADS}{subject.name}/", {"lead_owner": users["outsider"].name}, format="json")
    assert response.status_code == 200, response.content[:300]
    assert CRMLead.objects.get(pk=subject.pk).lead_owner_id == users["outsider"].name
    assert api_as(users["outsider"]).get(f"{LEADS}{subject.name}/").status_code == 200
    assert client.get(f"{LEADS}{subject.name}/").status_code == 200


# --- the record route's writes -----------------------------------------------------------------


def test_the_audit_and_cache_fields_are_read_only(users, subject, api_as):
    response = api_as(users["rep"]).patch(
        f"{LEADS}{subject.name}/",
        {"owner": users["outsider"].name, "_assign": [users["outsider"].name], "job_title": "CTO"},
        format="json",
    )
    assert response.status_code == 200, response.content[:300]
    stored = CRMLead.objects.get(pk=subject.pk)
    assert (stored.owner_id, stored.job_title) == (users["rep"].name, "CTO")
    assert users["outsider"].name not in stored._assign


def test_create_writes_the_rows_and_saves_the_lead_again(users, api_as):
    """FINDINGS 8: the lead is saved again once its rows are written, so its totals see them."""
    response = api_as(users["rep"]).post(
        LEADS,
        {"first_name": "Rows", "lead_owner": users["rep"].name,
         "products": [{"product_name": "Widget", "qty": 2, "rate": 50}]},
        format="json",
    )
    assert response.status_code == 200, response.content[:300]
    body = response.json()["message"]
    assert [row["product_name"] for row in body["products"]] == ["Widget"]
    assert float(body["total"]) == 100
    assert float(CRMLead.objects.get(pk=body["name"]).net_total) == 100


def test_patching_the_rows_replaces_them(users, subject, api_as):
    client = api_as(users["rep"])
    client.patch(f"{LEADS}{subject.name}/", {"products": [{"product_name": "A", "qty": 1, "rate": 10}]}, format="json")
    response = client.patch(
        f"{LEADS}{subject.name}/", {"products": [{"product_name": "B", "qty": 1, "rate": 20}]}, format="json"
    )
    assert [row["product_name"] for row in response.json()["message"]["products"]] == ["B"]
    assert float(CRMLead.objects.get(pk=subject.pk).total) == 20


def test_an_assignment_notification_refuses_the_delete(users, administrator, subject, api_as):
    """A notification names the lead, so its delete is refused, as `backend/`'s link check."""
    from activities.assignment import assign_to_user

    assign_to_user("CRM Lead", subject.name, users["outsider"].name, by=administrator.name)
    response = api_as(administrator).delete(f"{LEADS}{subject.name}/")
    assert response.status_code == 417, response.content[:300]
    assert response.json()["message"].startswith(f"Cannot delete or cancel because CRM Lead {subject.name} is linked with CRM Notification")
    assert CRMLead.objects.filter(pk=subject.pk).exists()


def test_a_delete_removes_the_rows_todos_and_versions(users, subject, api_as):
    from core.models import Version
    from sales.models import CRMProducts, CRMStatusChangeLog

    client = api_as(users["rep"])
    client.patch(f"{LEADS}{subject.name}/", {"organization": "Acme", "products": [{"product_name": "A", "qty": 1, "rate": 10}]}, format="json")
    assert Version.objects.filter(ref_doctype="CRM Lead", docname=subject.name).exists()
    assert ToDo.objects.filter(reference_type="CRM Lead", reference_name=subject.name).exists()

    assert client.delete(f"{LEADS}{subject.name}/").status_code == 200
    assert not CRMProducts.objects.filter(parent=subject.name).exists()
    assert not CRMStatusChangeLog.objects.filter(parent=subject.name).exists()
    assert not ToDo.objects.filter(reference_type="CRM Lead", reference_name=subject.name).exists()
    assert not Version.objects.filter(ref_doctype="CRM Lead", docname=subject.name).exists()


# --- the shared actions and the list view (milestone 10), for each kind of caller -------------

SHARED = ["export", "linked_get", "unlink", "unlink_delete", "bulk_update", "bulk_delete"]
#: Who may write (and delete) the deal `rep` owns and the lead links: the lead's callers less
#: its assignees, whose assignment is on the lead only (Codex R-50).
DEAL_WRITERS = {"owner", "manager_above", "sales_manager_outside_tree", "sysmgr", "administrator"}


@pytest.fixture
def linked_deal(users, subject):
    from sales.models import CRMDeal, CRMDealStatus

    deal = CRMDeal(status=CRMDealStatus.objects.get(pk="Qualification"), deal_owner=users["rep"], lead=subject)
    deal.save(user=users["rep"])
    return deal


def _shared(client, action, name, deal):
    if action == "export":
        return client.get(f"{LEADS}export/", {"file_format_type": "CSV", "fields": json.dumps(["name"])})
    if action == "linked_get":
        return client.get(f"{LEADS}{name}/linked-documents/")
    if action in ("unlink", "unlink_delete"):
        return client.post(
            f"{LEADS}{name}/linked-documents/",
            {"items": [{"doctype": "CRM Deal", "docname": deal.name}], "delete": action == "unlink_delete"},
            format="json",
        )
    if action == "bulk_update":
        return client.post(
            f"{LEADS}bulk-update/",
            {"docnames": json.dumps([name]), "action": "update", "data": json.dumps({"job_title": "CTO"})},
            format="json",
        )
    return client.post(f"{LEADS}bulk-delete/", {"items": json.dumps([name])}, format="json")


@pytest.mark.parametrize("action", SHARED)
@pytest.mark.parametrize("caller", list(CALLERS))
def test_every_shared_action_for_each_caller(
    users, administrator, subject, linked_deal, make_user, api_as, caller, action
):
    """The same rules as the record routes: the list rule for export, the lead's read (GET)
    or write (POST) rule for its linked documents, then the linked deal's own write rule for
    the unlink and its delete rule for the delete, and each item's write or delete rule in a
    bulk action, which fails that item and answers 200."""
    from sales.models import CRMDeal

    user = _caller(caller, users, administrator, subject, make_user)
    if action == "bulk_delete":
        CRMDeal.objects.filter(pk=linked_deal.pk).delete()
    response = _shared(api_as(user), action, subject.name, linked_deal)
    stored = CRMLead.objects.filter(pk=subject.pk).first()
    deal = CRMDeal.objects.filter(pk=linked_deal.pk).first()
    allowed = CALLERS[caller]
    if action in ("linked_get", "unlink", "unlink_delete") and not allowed:
        assert response.status_code == 403, (caller, action)
        assert response.json()["message"] == f"No permission for CRM Lead {subject.name}"
        if action != "linked_get":
            assert deal is not None and deal.lead_id == subject.name, "a refused source changes nothing"
        return
    assert response.status_code == 200, (caller, action, response.content[:300])
    if action == "export":
        assert (subject.name in response.content.decode()) is allowed, (caller, action)
    elif action == "linked_get":
        # The deal is listed only to a caller who may read it (the same callers as write it).
        expected = [
            {"doc": "CRM Deal", "title": linked_deal.name, "reference_docname": linked_deal.name,
             "reference_doctype": "CRM Deal"}
        ]
        assert response.json()["message"] == (expected if caller in DEAL_WRITERS else []), caller
    elif action in ("unlink", "unlink_delete"):
        assert response.json()["message"] == "success"
        writes = caller in DEAL_WRITERS
        if action == "unlink":
            assert deal.lead_id == (None if writes else subject.name), (caller, action)
        else:
            # A deal the caller may not write is skipped whole: neither unlinked nor deleted.
            assert (deal is None) is writes, (caller, action)
            if not writes:
                assert deal.lead_id == subject.name
    elif action == "bulk_update":
        assert response.json()["message"] == ([] if allowed else [subject.name]), (caller, action)
        assert stored.job_title == ("CTO" if allowed else "")
    else:
        message = response.json()["message"]
        if allowed:
            assert message == {"deleted": [subject.name], "failed": []} and stored is None, (caller, message)
        else:
            assert message == {
                "deleted": [],
                "failed": [{"name": subject.name, "message": f"No permission to delete CRM Lead {subject.name}"}],
            }, (caller, message)
            assert stored is not None


LIST_MODES = ["report", "group_by", "kanban"]


def _list_view(client, mode):
    view = {"report": {"view_type": "list"}, "group_by": {"view_type": "group_by", "group_by_field": "status"},
            "kanban": {"view_type": "kanban"}}[mode]
    inputs = {"filters": {}, "order_by": "modified desc", "view": view}
    if mode == "kanban":
        inputs["column_field"] = "status"
    response = client.post(f"{LEADS}list-view/", inputs, format="json")
    assert response.status_code == 200, (mode, response.content[:300])
    return response.json()["message"]


#: Which of the two leads each caller lists (Codex R-51): `subject`, rep's, in the tree; and
#: `hidden`, the outside Sales User's, in another status. The unscoped see both, the outside
#: peer only its own, the scoped ones only the subject, the refused neither.
VISIBLE = {
    "owner": {"subject"}, "manager_above": {"subject"}, "assigned_open": {"subject"},
    "assigned_closed": {"subject"}, "sales_manager_outside_tree": {"subject", "hidden"},
    "sysmgr": {"subject", "hidden"}, "administrator": {"subject", "hidden"},
    "sibling_peer": set(), "outside_peer": {"hidden"}, "assigned_cancelled": set(), "norole": set(),
}


@pytest.mark.parametrize("mode", LIST_MODES)
@pytest.mark.parametrize("caller", list(CALLERS))
def test_the_list_view_for_each_caller(users, administrator, subject, make_user, api_as, caller, mode):
    """The list rule under the list engine, in each of its answers, with a visible and a
    hidden lead (Codex R-50, R-51): the rows and `total_count`; the group-by options, read off
    the rows; each kanban column's cards, `count` and `all_count`. A caller with no CRM role
    gets the none-rule's answer: no rows, no options, no columns (DECISIONS 74)."""
    other = CRMLeadStatus.objects.exclude(pk="New").order_by("position", "name").first()
    hidden = CRMLead(status=other, first_name="Hidden", lead_owner=users["outsider"])
    hidden.save(user=users["outsider"])
    user = _caller(caller, users, administrator, subject, make_user)
    docs = {"subject": (subject.name, "New"), "hidden": (hidden.name, other.pk)}
    seen = {docs[key] for key in VISIBLE[caller]}
    body = _list_view(api_as(user), mode)
    if mode == "report":
        assert {row["name"] for row in body["data"]} == {name for name, _ in seen}, caller
        assert body["total_count"] == len(seen), caller
    elif mode == "group_by":
        assert body["group_by_field"]["fieldname"] == "status"
        assert body["group_by_field"]["options"] == sorted(status for _, status in seen), caller
    elif caller == "norole":
        assert (body["data"], body["kanban_columns"]) == ([], []), "no columns for the none-rule"
    else:
        columns = {entry["column"]["name"]: entry for entry in body["data"]}
        assert set(columns) == set(CRMLeadStatus.objects.values_list("name", flat=True)), caller
        for name, entry in columns.items():
            expected = [doc for doc, status in seen if status == name]
            assert [card["name"] for card in entry["data"]] == expected, (caller, name)
            assert (entry["column"]["count"], entry["column"]["all_count"]) == (len(expected),) * 2, (caller, name)


@pytest.mark.parametrize("caller", list(CALLERS))
def test_create_for_each_caller(users, administrator, subject, make_user, api_as, caller):
    """Create, for the matrix's callers (Codex R-46): any CRM role may create (a candidate
    payload passes the object rule); a caller with none is refused and no row is written."""
    simple = {
        "owner": "rep", "manager_above": "manager", "sibling_peer": "sibling", "outside_peer": "outsider",
        "sales_manager_outside_tree": "outside_manager", "sysmgr": "sysmgr", "norole": "norole",
    }
    user = (
        administrator if caller == "administrator"
        else users[simple[caller]] if caller in simple
        else make_user(f"{caller}@example.com", roles=["Sales User"])
    )
    response = api_as(user).post(LEADS, {"first_name": "Created", "lead_owner": user.name}, format="json")
    if caller == "norole":
        assert response.status_code == 403
        assert response.json()["message"] == "Not permitted to create CRM Lead"
        assert not CRMLead.objects.filter(first_name="Created").exists()
        return
    assert response.status_code == 200, (caller, response.content[:300])
    body = response.json()["message"]
    assert (body["first_name"], body["status"], body["lead_owner"]) == ("Created", "New", user.name)
    assert CRMLead.objects.get(pk=body["name"]).owner_id == user.name
