"""`GET /api/v1/dashboard/charts/<name>/`: who may call it and whose figures they get
(specs/DASHBOARD.md §3.2, §6 "Figures by caller"; PE-60, PE-61; dash-2).

The data is built once for the module (A-187): the hierarchy on, with a Sales Manager `mgr`
at the top, a parent `lead_su` holding only Sales User under it, and two Sales Users `rep`
and `sibling` under that; outside it a Sales User `plain`, a Sales Manager `outside_mgr`, a
System Manager `sysmgr`, a user with no CRM role, and Administrator with no group. Each of
the six sales users owns one lead and one open deal created on 15 Nov 2026; `outside_mgr`
also owns a lead and a deal assigned to `rep` by an Open ToDo, one by a Closed ToDo and one
by a Cancelled ToDo (the row rule counts the first two, `activities/assignment.py`). `rep`
owns a won deal closed on 20 Nov 2026 and a lead created on 20 Oct 2026 (the window before).

Expected, as `backend/` (`crm_app/api/dashboard.py`: `sales_user_only`, `resolve_scope`,
`base_queryset`): a caller with no CRM role is refused; a caller holding Sales User and no
manager role gets their own figures whatever `user` says; a Sales Manager in the tree gets
its subtree's (owned or assigned), and `user=` names one owner inside it; a Sales Manager
outside the tree, a System Manager and Administrator get everyone's. Administrator with no
group is let in by name (PE-60), where `backend/` refused it.

Ported: `test_phase3_endpoints.py:1152` and `:1166` (below the matrix). New: the matrix, the
417 body, a missing `type` (PE-61), the verbs.
"""

import datetime

import pytest
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.db import transaction

from accounts.models import CRMSalesHierarchy
from activities.models import ToDo
from configuration.models import FCRMSettings
from sales.models import CRMDeal, CRMDealStatus, CRMLead, CRMLeadStatus

CHARTS = "/api/v1/dashboard/charts/"
NOVEMBER = {"from_date": "2026-11-01", "to_date": "2026-11-30", "type": "number_chart"}
IN_WINDOW = datetime.datetime(2026, 11, 15, 12, tzinfo=datetime.UTC)
BEFORE_WINDOW = datetime.datetime(2026, 10, 20, 12, tzinfo=datetime.UTC)
ROLES = {
    "mgr": ("Sales Manager",),
    "lead_su": ("Sales User",),
    "rep": ("Sales User",),
    "sibling": ("Sales User",),
    "plain": ("Sales User",),
    "outside_mgr": ("Sales Manager",),
    "sysmgr": ("System Manager",),
    "norole": (),
}
OWNERS = ("mgr", "lead_su", "rep", "sibling", "plain", "outside_mgr")
ASSIGNED = ("Open", "Closed", "Cancelled")

#: caller -> (leads in November, leads in the window before) with no `user` input.
LEADS = {
    "plain": (1, 0), "rep": (1, 1), "sibling": (1, 0), "lead_su": (1, 0),
    "mgr": (6, 1), "outside_mgr": (9, 1), "sysmgr": (9, 1), "administrator": (9, 1),
}
#: caller -> open deals in November (as the leads: the won deal is not open).
ONGOING = {caller: current for caller, (current, _previous) in LEADS.items()}
#: caller -> won deals closed in November.
WON = {
    "plain": 0, "rep": 1, "sibling": 0, "lead_su": 0,
    "mgr": 1, "outside_mgr": 1, "sysmgr": 1, "administrator": 1,
}
#: (caller, the `user` asked for, the leads counted).
REQUESTED = [
    # A Sales User with no manager role gets their own, whoever they name.
    ("plain", "outside_mgr@example.com", 1),
    ("rep", "outside_mgr@example.com", 1),
    ("lead_su", "outside_mgr@example.com", 1),
    # A manager in the tree: one owner inside it, or nothing outside it.
    ("mgr", "rep@example.com", 1),
    ("mgr", "plain@example.com", 0),
    # Everyone's managers: the owner named (`outside_mgr` owns four).
    ("outside_mgr", "outside_mgr@example.com", 4),
    ("sysmgr", "rep@example.com", 1),
    # Administrator with no group gets the scope it asks for (A-189).
    ("administrator", "outside_mgr@example.com", 4),
    ("administrator", "rep@example.com", 1),
]


def _user(name, roles):
    user = get_user_model().objects.create_user(name=name, password="secret123")
    for role in roles:
        group, _ = Group.objects.get_or_create(name=role)
        user.groups.add(group)
    return user


def _assign(record, doctype, assignee, status):
    todo = ToDo(reference_type=doctype, reference_name=record.name, allocated_to=assignee,
                status="Cancelled" if status == "Cancelled" else "Open")
    todo.save(user=assignee)
    if status == "Closed":
        todo.status = "Closed"
        todo.save(user=assignee)


def _build():
    administrator, _ = get_user_model().objects.get_or_create(
        name="Administrator",
        defaults={"email": "administrator@example.com", "first_name": "Administrator",
                  "full_name": "Administrator", "enabled": True, "user_type": "System User"},
    )
    # `accounts/0002` gives the account the System Manager group; without it, only the name
    # lets it in (PE-60; Codex R-69 F1).
    administrator.groups.clear()
    administrator.clear_roles_cache()
    users = {key: _user(f"{key}@example.com", roles) for key, roles in ROLES.items()}
    users["administrator"] = administrator
    settings = FCRMSettings.load_or_create(user=administrator)
    settings.enable_sales_hierarchy = True
    settings.save(user=administrator)
    top = CRMSalesHierarchy(user=users["mgr"], full_name="Mgr")
    top.save(user=administrator)
    middle = CRMSalesHierarchy(user=users["lead_su"], full_name="Lead", reports_to=top)
    middle.save(user=administrator)
    for key in ("rep", "sibling"):
        CRMSalesHierarchy(user=users[key], full_name=key.title(), reports_to=middle).save(user=administrator)

    new = CRMLeadStatus.objects.get(pk="New")
    qualification = CRMDealStatus.objects.get(pk="Qualification")

    def lead(owner, label):
        row = CRMLead(status=new, first_name=label, lead_owner=owner)
        row.save(user=owner)
        return row

    def deal(owner, label):
        row = CRMDeal(status=qualification, deal_owner=owner, organization_name=label)
        row.save(user=owner)
        return row

    for key in OWNERS:
        lead(users[key], key)
        deal(users[key], key)
    for status in ASSIGNED:
        _assign(lead(users["outside_mgr"], f"assigned {status}"), "CRM Lead", users["rep"], status)
        _assign(deal(users["outside_mgr"], f"assigned {status}"), "CRM Deal", users["rep"], status)
    # The Open ToDo moved the owner (sales/signals.py); put it back, so the assignment alone
    # is what reaches `rep`.
    CRMLead.objects.filter(first_name__startswith="assigned").update(lead_owner=users["outside_mgr"])
    CRMDeal.objects.filter(organization_name__startswith="assigned").update(deal_owner=users["outside_mgr"])
    won = deal(users["rep"], "won")
    CRMLead.objects.update(creation=IN_WINDOW)
    CRMDeal.objects.update(creation=IN_WINDOW)
    CRMDeal.objects.filter(pk=won.pk).update(status="Won", closed_date=datetime.date(2026, 11, 20))
    earlier = lead(users["rep"], "earlier")
    CRMLead.objects.filter(pk=earlier.pk).update(creation=BEFORE_WINDOW)
    return users


@pytest.fixture(scope="module")
def world(django_db_setup, django_db_blocker):
    """Built once, inside a transaction rolled back after the module; each test runs in its
    own savepoint within it."""
    with django_db_blocker.unblock():
        with transaction.atomic():
            yield _build()
            transaction.set_rollback(True)


pytestmark = pytest.mark.django_db


def _chart(api_as, caller, name, **params):
    return api_as(caller).get(f"{CHARTS}{name}/", {**NOVEMBER, **params})


def _count_card(response, title, tooltip, value, delta):
    assert response.status_code == 200, response.content[:300]
    assert response.json() == {
        "message": {"title": title, "tooltip": tooltip, "value": value, "delta": delta, "deltaSuffix": "%"}
    }


def test_administrator_holds_no_group(world):
    assert not world["administrator"].groups.exists()


@pytest.mark.parametrize("caller", list(LEADS))
def test_total_leads_for_each_caller(world, api_as, caller):
    current, previous = LEADS[caller]
    delta = (current - previous) / previous * 100 if previous else 0
    _count_card(
        _chart(api_as, world[caller], "total_leads"), "Total leads", "Total number of leads", current, delta
    )


@pytest.mark.parametrize("caller", list(ONGOING))
def test_ongoing_deals_for_each_caller(world, api_as, caller):
    _count_card(
        _chart(api_as, world[caller], "ongoing_deals"),
        "Ongoing deals", "Total number of ongoing deals", ONGOING[caller], 0,
    )


@pytest.mark.parametrize("caller", list(WON))
def test_won_deals_for_each_caller(world, api_as, caller):
    _count_card(
        _chart(api_as, world[caller], "won_deals"),
        "Won deals", "Total number of won deals based on its closure date", WON[caller], 0,
    )


@pytest.mark.parametrize("caller,requested,expected", REQUESTED)
def test_the_user_input_for_each_caller(world, api_as, caller, requested, expected):
    response = _chart(api_as, world[caller], "total_leads", user=requested)
    assert response.status_code == 200, response.content[:300]
    assert response.json()["message"]["value"] == expected


@pytest.mark.parametrize("name", ["total_leads", "ongoing_deals", "won_deals", "no_such_chart"])
def test_a_caller_with_no_crm_role_is_refused(world, api_as, name):
    response = _chart(api_as, world["norole"], name)
    assert response.status_code == 403, response.content[:300]
    body = response.json()
    assert body["message"] == "Not permitted"
    assert body["exc_type"] == "PermissionError"


def test_signed_out_is_401(world, api):
    assert api.get(f"{CHARTS}total_leads/", NOVEMBER).status_code == 401


def test_only_get_is_served(world, api_as):
    client = api_as(world["rep"])
    assert client.post(f"{CHARTS}total_leads/", NOVEMBER, format="json").status_code == 405
    assert CRMLead.objects.count() == 10


def test_a_missing_type_answers_as_with_one(world, api_as):
    """PE-61: the old `get_chart` failed without `type` (a required argument it never read)."""
    with_type = _chart(api_as, world["mgr"], "total_leads")
    without = api_as(world["mgr"]).get(f"{CHARTS}total_leads/", {"from_date": "2026-11-01", "to_date": "2026-11-30"})
    assert without.status_code == 200, without.content[:300]
    assert without.json() == with_type.json()


@pytest.mark.parametrize("name", ["total_leads", "no_such_chart"])
def test_an_unparseable_date_is_417(world, api_as, name):
    """FINDINGS 21: `getdate`'s sentence, before the name is looked up."""
    response = _chart(api_as, world["rep"], name, from_date="yesterday")
    assert response.status_code == 417, response.content[:300]
    body = response.json()
    assert body["message"] == "<strong>yesterday</strong> is not a valid date string."
    assert body["exc_type"] == "ValidationError"


def test_no_dates_is_the_current_month(world, api_as):
    """`:132-140`: none of the module's records is in this month."""
    response = api_as(world["sysmgr"]).get(f"{CHARTS}total_leads/")
    assert response.status_code == 200, response.content[:300]
    assert response.json()["message"]["value"] == 0


# --- ported from backend/tests/test_phase3_endpoints.py --------------------------------------


def test_dashboard_scopes_a_sales_user_to_their_own_numbers(auth_api, alice, bob, administrator):
    """`:1152`. This month's leads (the module's are in November 2026, not this month)."""
    status = CRMLeadStatus.objects.get(pk="New")
    CRMLead(first_name="Theirs", lead_owner=bob, status=status).save(user=bob)
    CRMLead(first_name="Mine", lead_owner=alice, status=status).save(user=alice)

    response = auth_api.get(f"{CHARTS}total_leads/", {"type": "number"})
    assert response.status_code == 200
    assert response.json()["message"]["value"] == 1


def test_get_chart_rejects_an_unknown_name(auth_api):
    """`:1166`."""
    response = auth_api.get(f"{CHARTS}no_such_chart/", {"type": "number"})
    assert response.json()["message"] == {"error": "Invalid chart name"}
