"""Who may convert a lead (specs/SALES.md §4, milestone 7; the protection matrix's
`convert-to-deal/` row).

New (the ported route cases are `test_convert_to_deal_route.py`): `POST
/api/v1/leads/<name>/convert-to-deal/` for each kind of caller, with the sales hierarchy on, as
`test_lead_protection.CALLERS`: a caller who may write the lead converts it (the deal is made,
the lead is marked converted); any other gets the old 403 "Not allowed to convert Lead to Deal"
and nothing changes. A missing lead is the old 404 for everyone.
"""

import pytest

from accounts.models import CRMSalesHierarchy
from activities.models import ToDo
from configuration.models import FCRMSettings
from contacts.models import Contact, CRMOrganization
from sales.models import CRMDeal, CRMLead, CRMLeadStatus

pytestmark = pytest.mark.django_db

CALLERS = {
    "owner": True, "manager_above": True, "assigned_open": True, "assigned_closed": True,
    "sales_manager_outside_tree": True, "sysmgr": True, "administrator": True,
    "sibling_peer": False, "outside_peer": False, "assigned_cancelled": False, "norole": False,
}


@pytest.fixture
def users(make_user, administrator):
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
    settings = FCRMSettings.load_or_create(user=administrator)
    settings.enable_sales_hierarchy = True
    settings.save(user=administrator)
    boss = CRMSalesHierarchy(user=users["boss"], full_name="Boss")
    boss.save(user=administrator)
    manager = CRMSalesHierarchy(user=users["manager"], full_name="Manager", reports_to=boss)
    manager.save(user=administrator)
    for key in ("rep", "sibling"):
        CRMSalesHierarchy(user=users[key], full_name=key.title(), reports_to=manager).save(user=administrator)
    return users


@pytest.fixture
def lead(users):
    # Contact and organization data, so an allowed conversion creates both (Codex R-47).
    lead = CRMLead(
        status=CRMLeadStatus.objects.get(pk="New"), first_name="Convert", lead_owner=users["rep"],
        email="convert@zz.test", mobile_no="555-0199", organization="ZZ Convert Org",
    )
    lead.save(user=users["rep"])
    return lead


def _caller(name, users, administrator, lead, make_user):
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
    todo = ToDo(reference_type="CRM Lead", reference_name=lead.name, allocated_to=assignee,
                status="Cancelled" if status == "Cancelled" else "Open")
    todo.save(user=assignee)
    if status == "Closed":
        todo.status = "Closed"
        todo.save(user=assignee)
    CRMLead.objects.filter(pk=lead.pk).update(lead_owner=users["rep"])
    return assignee


@pytest.mark.parametrize("caller", list(CALLERS))
def test_conversion_for_each_caller(users, administrator, lead, make_user, api_as, caller):
    user = _caller(caller, users, administrator, lead, make_user)
    before = _counts()
    response = api_as(user).post(f"/api/v1/leads/{lead.name}/convert-to-deal/", {}, format="json")
    stored = CRMLead.objects.get(pk=lead.pk)
    if CALLERS[caller]:
        assert response.status_code == 200, (caller, response.content[:300])
        deal = CRMDeal.objects.get(pk=response.json()["message"])
        assert deal.lead_id == lead.pk and deal.organization_id == "ZZ Convert Org"
        assert stored.converted is True
        assert Contact.objects.filter(email_id="convert@zz.test").exists()
        return
    assert response.status_code == 403, (caller, response.content[:300])
    assert response.json()["message"] == "Not allowed to convert Lead to Deal"
    assert stored.converted is False
    assert _counts() == before, "a refused conversion creates no contact, organization, deal or assignment"


@pytest.mark.parametrize("caller", ["rep", "norole"])
def test_a_missing_lead_is_not_found_for_everyone(users, api_as, caller):
    response = api_as(users[caller]).post("/api/v1/leads/CRM-LEAD-NONE/convert-to-deal/", {}, format="json")
    assert response.status_code == 404
    assert response.json()["message"] == "CRM Lead CRM-LEAD-NONE not found"


def _counts():
    return (
        Contact.objects.count(), CRMOrganization.objects.count(), CRMDeal.objects.count(), ToDo.objects.count(),
    )


def test_a_lead_name_with_a_slash_reaches_the_action(users, api_as):
    """The route is an `@action` on the lead resource (as the rebuild's other actions);
    a name with a slash is addressable through it, as through the record route (A-135)."""
    lead = CRMLead(name="ZZ/Slashed", status=CRMLeadStatus.objects.get(pk="New"), first_name="Slash",
                   lead_owner=users["rep"])
    lead.save(user=users["rep"])
    response = api_as(users["rep"]).post("/api/v1/leads/ZZ/Slashed/convert-to-deal/", {}, format="json")
    assert response.status_code == 200, response.content[:300]
    assert CRMDeal.objects.get(pk=response.json()["message"]).lead_id == "ZZ/Slashed"
