"""The "Create Deal" modal, onboarding's first records and a contact's deals (specs/SALES.md
§3-§5, milestone 9).

Ported (REBUILD_PLAN S14) from `backend/tests/test_phase3_endpoints.py:436-440` (the message
envelope), `:458-462` (surplus parameters) and `:464-466` (unauthenticated), on the onboarding
route; expected answers unchanged. The create_deal cases are `test_create_deal_endpoint.py`.

New (the protection matrix's rows for these routes): each kind of caller, with the sales
hierarchy on: create-with-contact needs a CRM role (PE-50) and creates nothing otherwise;
onboarding answers the oldest record the caller may read; a contact's deals are only the ones
the caller may read, after the contact check ("Not permitted").
"""

from datetime import timedelta

import pytest
from django.utils import timezone

from accounts.models import CRMSalesHierarchy
from activities.models import ToDo
from configuration.models import FCRMSettings
from contacts.models import Contact, ContactEmail, CRMOrganization
from sales.models import CRMContacts, CRMDeal, CRMDealStatus, CRMLead, CRMLeadStatus

pytestmark = pytest.mark.django_db

CALLERS = {
    "owner": True, "manager_above": True, "assigned_open": True, "assigned_closed": True,
    "sales_manager_outside_tree": True, "sysmgr": True, "administrator": True,
    "sibling_peer": False, "outside_peer": False, "assigned_cancelled": False, "norole": False,
}


# --- ported: `test_phase3_endpoints.py` ------------------------------------------------------


def test_method_response_is_message_enveloped(auth_api):
    response = auth_api.get("/api/v1/onboarding/first-lead/")
    assert response.status_code == 200
    assert set(response.json()) == {"message"}


def test_surplus_parameters_do_not_500(auth_api):
    response = auth_api.get("/api/v1/onboarding/first-deal/", {"cmd": "legacy", "_": "1730000000"})
    assert response.status_code == 200


def test_unauthenticated_method_is_rejected(api):
    assert api.get("/api/v1/onboarding/first-lead/").status_code == 401


# --- the callers -------------------------------------------------------------------------------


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


def _caller(name, users, administrator, make_user, *, reference=None):
    simple = {
        "owner": "rep", "manager_above": "manager", "sibling_peer": "sibling", "outside_peer": "outsider",
        "sales_manager_outside_tree": "outside_manager", "sysmgr": "sysmgr", "norole": "norole",
    }
    if name in simple:
        return users[simple[name]]
    if name == "administrator":
        return administrator
    assignee = make_user(f"{name}@example.com", roles=["Sales User"])
    if reference is not None:
        doctype, record, owner_field = reference
        status = name.split("_", 1)[1].title()
        todo = ToDo(reference_type=doctype, reference_name=record.name, allocated_to=assignee,
                    status="Cancelled" if status == "Cancelled" else "Open")
        todo.save(user=assignee)
        if status == "Closed":
            todo.status = "Closed"
            todo.save(user=assignee)
        type(record).objects.filter(pk=record.pk).update(**{owner_field: users["rep"]})
    return assignee


# --- create-with-contact -----------------------------------------------------------------------


@pytest.mark.parametrize("caller", list(CALLERS))
def test_create_with_contact_for_each_caller(users, administrator, make_user, api_as, caller):
    """Any CRM role may create (a candidate payload passes the object rule) and so may create
    the contact and the organization; a caller with none is refused before anything is made."""
    user = _caller(caller, users, administrator, make_user)
    counts = (Contact.objects.count(), CRMOrganization.objects.count(), CRMDeal.objects.count())
    response = api_as(user).post(
        "/api/v1/deals/create-with-contact/",
        {"doc": {"first_name": "Mo", "email": f"mo-{caller}@zz.test", "organization_name": f"ZZ {caller}",
                 "deal_owner": user.name}},
        format="json",
    )
    if caller == "norole":
        assert response.status_code == 403
        assert response.json()["message"] == "Not permitted to create CRM Deal"
        assert (Contact.objects.count(), CRMOrganization.objects.count(), CRMDeal.objects.count()) == counts
        return
    assert response.status_code == 200, (caller, response.content[:300])
    deal = CRMDeal.objects.get(pk=response.json()["message"])
    assert deal.organization_id == f"ZZ {caller}"
    assert deal.contacts.get().contact.email_id == f"mo-{caller}@zz.test"


# --- onboarding ------------------------------------------------------------------------------


@pytest.mark.parametrize("caller", list(CALLERS))
def test_onboarding_answers_only_what_the_caller_may_read(users, administrator, make_user, api_as, caller):
    """Oldest first by `creation` (Codex R-49): the later lead and deal are inserted first and
    given a later `creation`, so neither insertion order nor the name decides."""
    later_lead = CRMLead(status=CRMLeadStatus.objects.get(pk="New"), first_name="Later", lead_owner=users["rep"])
    later_lead.save(user=users["rep"])
    later_deal = CRMDeal(status=CRMDealStatus.objects.get(pk="Qualification"), deal_owner=users["rep"])
    later_deal.save(user=users["rep"])
    lead = CRMLead(status=CRMLeadStatus.objects.get(pk="New"), first_name="First", lead_owner=users["rep"])
    lead.save(user=users["rep"])
    deal = CRMDeal(status=CRMDealStatus.objects.get(pk="Qualification"), deal_owner=users["rep"])
    deal.save(user=users["rep"])
    future = timezone.now() + timedelta(days=1)
    CRMLead.objects.filter(pk=later_lead.pk).update(creation=future)
    CRMDeal.objects.filter(pk=later_deal.pk).update(creation=future)
    user = _caller(caller, users, administrator, make_user, reference=("CRM Lead", lead, "lead_owner"))
    if caller.startswith("assigned_"):
        status = caller.split("_", 1)[1].title()
        todo = ToDo(reference_type="CRM Deal", reference_name=deal.name, allocated_to=user,
                    status="Cancelled" if status == "Cancelled" else "Open")
        todo.save(user=user)
        if status == "Closed":
            todo.status = "Closed"
            todo.save(user=user)
        CRMDeal.objects.filter(pk=deal.pk).update(deal_owner=users["rep"])
    client = api_as(user)
    first_lead = client.get("/api/v1/onboarding/first-lead/").json()["message"]
    first_deal = client.get("/api/v1/onboarding/first-deal/").json()["message"]
    if CALLERS[caller]:
        assert (first_lead, first_deal) == (lead.name, deal.name)
    else:
        assert (first_lead, first_deal) == (None, None)


def test_a_converted_lead_is_not_the_first(users, api_as):
    converted = CRMLead(status=CRMLeadStatus.objects.get(pk="New"), first_name="Old", lead_owner=users["rep"])
    converted.save(user=users["rep"])
    CRMLead.objects.filter(pk=converted.pk).update(converted=True)
    later = CRMLead(status=CRMLeadStatus.objects.get(pk="New"), first_name="New", lead_owner=users["rep"])
    later.save(user=users["rep"])
    assert api_as(users["rep"]).get("/api/v1/onboarding/first-lead/").json()["message"] == later.name


# --- a contact's deals -----------------------------------------------------------------------


@pytest.mark.parametrize("caller", list(CALLERS))
def test_linked_deals_for_each_caller(users, administrator, make_user, api_as, caller):
    contact = Contact(first_name="Linked", last_name="Person")
    contact.save(user=administrator)
    ContactEmail(parent_contact=contact, email_id="linked@zz.test", is_primary=True).save(user=administrator)
    deal = CRMDeal(status=CRMDealStatus.objects.get(pk="Qualification"), deal_owner=users["rep"])
    deal.save(user=users["rep"])
    CRMContacts(parent_deal=deal, contact=contact, is_primary=True).save(user=users["rep"])
    user = _caller(caller, users, administrator, make_user, reference=("CRM Deal", deal, "deal_owner"))

    response = api_as(user).get(f"/api/v1/contacts/{contact.name}/linked-deals/")
    if caller == "norole":
        # The contact check comes first: no CRM role, no contact (PE-29), "Not permitted".
        assert response.status_code == 403
        assert response.json()["message"] == "Not permitted"
        return
    assert response.status_code == 200, (caller, response.content[:300])
    rows = response.json()["message"]
    if CALLERS[caller]:
        assert [row["name"] for row in rows] == [deal.name]
        assert set(rows[0]) == {
            "name", "organization", "currency", "deal_value", "status", "email", "mobile_no", "deal_owner", "modified",
        }
    else:
        assert rows == []


def test_a_missing_contact_is_not_permitted(users, api_as):
    response = api_as(users["rep"]).get("/api/v1/contacts/ZZ Nobody/linked-deals/")
    assert response.status_code == 403
    assert response.json()["message"] == "Not permitted"


def test_a_row_of_another_parent_type_is_not_a_linked_deal(users, administrator, api_as):
    """`parenttype="CRM Deal"`, as the old query (`api/contact.py:48-53`; Codex R-49)."""
    contact = Contact(first_name="Typed")
    contact.save(user=administrator)
    deal = CRMDeal(status=CRMDealStatus.objects.get(pk="Qualification"), deal_owner=users["rep"])
    deal.save(user=users["rep"])
    CRMContacts(parent_deal=deal, contact=contact, is_primary=True).save(user=users["rep"])
    CRMContacts.objects.filter(parent_deal=deal).update(parenttype="CRM Lead")
    response = api_as(users["rep"]).get(f"/api/v1/contacts/{contact.name}/linked-deals/")
    assert response.status_code == 200 and response.json()["message"] == []


# --- the explicit paths' known limit (S25 (8); AS_BUILT "Carrying a document name with slashes") --


def test_a_deal_named_create_with_contact_is_shadowed(users, api_as):
    deal = CRMDeal(status=CRMDealStatus.objects.get(pk="Qualification"), deal_owner=users["rep"])
    deal.save(user=users["rep"])
    CRMDeal.objects.filter(pk=deal.pk).update(name="create-with-contact")
    client = api_as(users["rep"])
    assert client.get("/api/v1/deals/create-with-contact/").status_code == 405
    assert client.patch("/api/v1/deals/create-with-contact/", {"next_step": "x"}, format="json").status_code == 405
    assert client.delete("/api/v1/deals/create-with-contact/").status_code == 405
    assert CRMDeal.objects.get(pk="create-with-contact").next_step == ""


def test_a_contact_named_with_linked_deals_is_shadowed(users, administrator, api_as):
    """The record GET of `Alice/linked-deals` reaches the linked-deals view for `Alice`."""
    contact = Contact(first_name="Shadowed")
    contact.save(user=administrator)
    Contact.objects.filter(pk=contact.pk).update(name="Alice/linked-deals")
    response = api_as(users["rep"]).get("/api/v1/contacts/Alice/linked-deals/")
    assert response.status_code == 403
    assert response.json()["message"] == "Not permitted"
