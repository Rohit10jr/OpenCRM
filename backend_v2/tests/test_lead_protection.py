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


# --- new: PE-50 and every route for each kind of caller --------------------------------------

#: Who may use a saved lead owned by `rep` (hierarchy off): its owner, an Open or Closed
#: assignee, an unplaced Sales Manager, a System Manager, Administrator. Not: a peer, a
#: Cancelled assignee, a caller with no CRM role.
CALLERS = {
    "owner": True, "assigned_open": True, "assigned_closed": True, "sales_manager": True,
    "sysmgr": True, "administrator": True, "peer": False, "assigned_cancelled": False,
    "norole": False,
}
ROUTES = ["list", "search_get", "search_post", "value", "read", "patch", "permissions", "rename", "delete"]


@pytest.fixture
def subject(users, administrator, enable_hierarchy):
    enable_hierarchy(False)
    # Saved by its owner, and each assignment below by its assignee: assigning yourself
    # raises no notification, and a notification would refuse the delete (as `backend/`).
    lead = CRMLead(status=CRMLeadStatus.objects.get(pk="New"), first_name="Subject", lead_owner=users["rep"])
    lead.save(user=users["rep"])
    return lead


def _caller(name, users, administrator, subject, make_user):
    if name == "owner":
        return users["rep"]
    if name == "sales_manager":
        return users["manager"]
    if name == "administrator":
        return administrator
    if name == "peer":
        return users["outsider"]
    if name.startswith("assigned_"):
        status = name.split("_", 1)[1].title()
        assignee = make_user(f"{name}@example.com", roles=["Sales User"])
        todo = ToDo(reference_type="CRM Lead", reference_name=subject.name, allocated_to=assignee,
                    status="Open" if status != "Cancelled" else "Cancelled")
        todo.save(user=assignee)
        if status == "Closed":
            todo.status = "Closed"
            todo.save(user=assignee)
        # The ToDo moved the owner (sales/signals.py); put it back, so the assignment alone
        # is what grants access.
        CRMLead.objects.filter(pk=subject.pk).update(lead_owner=users["rep"])
        return assignee
    return users[name]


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
def test_every_lead_route_for_each_caller(request, users, administrator, subject, make_user, api_as, caller, route):
    user = _caller(caller, users, administrator, subject, make_user)
    response = _call(api_as(user), route, subject.name)
    body = response.json()
    if CALLERS[caller]:
        assert response.status_code == 200, (caller, route, response.content[:300])
        if route in ("list", "search_get", "search_post"):
            assert any(subject.name in json.dumps(row) for row in body["message"]), (caller, route)
        elif route == "value":
            assert body["message"] == {"first_name": "Subject"}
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


@pytest.mark.parametrize("caller", ["rep", "sysmgr", "norole"])
def test_create_needs_a_crm_role(users, api_as, caller):
    response = api_as(users[caller]).post(LEADS, {"first_name": "Fresh", "lead_owner": users["rep"].name}, format="json")
    if caller == "norole":
        assert response.status_code == 403
        assert response.json()["message"] == "Not permitted to create CRM Lead"
        assert not CRMLead.objects.filter(first_name="Fresh").exists()
    else:
        assert response.status_code == 200, response.content[:300]
        assert response.json()["message"]["status"] == "New"


def test_a_writer_may_hand_the_lead_to_anyone(users, subject, api_as):
    """`backend/` has no destination check on `lead_owner` (temp A-115): the owner gives
    the lead to a peer they cannot see, and then loses it."""
    client = api_as(users["rep"])
    response = client.patch(f"{LEADS}{subject.name}/", {"lead_owner": users["outsider"].name}, format="json")
    assert response.status_code == 200, response.content[:300]
    assert CRMLead.objects.get(pk=subject.pk).lead_owner_id == users["outsider"].name
    assert client.get(f"{LEADS}{subject.name}/").status_code == 403


@pytest.mark.parametrize(
    "path", ["bulk-delete/", "bulk-update/", "export/", "list-view/", "{name}/linked-documents/"]
)
def test_the_shared_actions_wait_for_milestone_10(api_as, administrator, subject, path):
    """GET: a served bulk action would answer 405, a served export, list view or linked
    documents 200; until milestone 10 each is a 404."""
    assert api_as(administrator).get(f"{LEADS}{path.format(name=subject.name)}").status_code == 404
