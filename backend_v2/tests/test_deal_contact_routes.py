"""Who may use a deal's contacts panel, and a contact's save reaching its deals (specs/SALES.md
§4, milestone 8).

New (the ported cases are `test_deal_contact_endpoints.py`): the four routes for each of the
protection matrix's callers, with the sales hierarchy on (as `test_deal_protection.CALLERS`):
the three changes need write on the deal (else 403 with upstream's sentence, nothing changed);
`contacts/` needs read (else 403 "No permission for CRM Deal {name}"). And PE-51: a contact's
save copies its email and mobile onto the deals where it is the primary contact.
"""

import pytest

from accounts.models import CRMSalesHierarchy
from activities.models import ToDo
from configuration.models import FCRMSettings
from contacts.models import Contact, ContactEmail, ContactPhone
from sales.models import CRMContacts, CRMDeal, CRMDealStatus

pytestmark = pytest.mark.django_db

DEALS = "/api/v1/deals/"
CALLERS = {
    "owner": True, "manager_above": True, "assigned_open": True, "assigned_closed": True,
    "sales_manager_outside_tree": True, "sysmgr": True, "administrator": True,
    "sibling_peer": False, "outside_peer": False, "assigned_cancelled": False, "norole": False,
}
ACTIONS = {
    "add-contact": "Not allowed to add contact to Deal",
    "remove-contact": "Not allowed to remove contact from Deal",
    "set-primary-contact": "Not allowed to set primary contact for Deal",
}


def _contact(user, email, mobile=""):
    contact = Contact(first_name="Jane", last_name=email.split("@")[0])
    contact.save(user=user)
    ContactEmail(parent_contact=contact, email_id=email, is_primary=True).save(user=user)
    if mobile:
        ContactPhone(parent_contact=contact, phone=mobile, is_primary_mobile_no=True).save(user=user)
    contact.refresh_from_db()
    contact.save(user=user)
    return contact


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
def deal(users):
    deal = CRMDeal(status=CRMDealStatus.objects.get(pk="Qualification"), deal_owner=users["rep"])
    deal.save(user=users["rep"])
    return deal


def _caller(name, users, administrator, deal, make_user):
    simple = {
        "owner": "rep", "manager_above": "manager", "sibling_peer": "sibling", "outside_peer": "outsider",
        "sales_manager_outside_tree": "outside_manager", "sysmgr": "sysmgr", "norole": "norole",
    }
    if name in simple:
        return users[simple[name]]
    if name == "administrator":
        return administrator
    status = name.split("_", 1)[1].title()
    assignee = make_user(f"{name}@example.com", roles=["Sales User"])
    todo = ToDo(reference_type="CRM Deal", reference_name=deal.name, allocated_to=assignee,
                status="Cancelled" if status == "Cancelled" else "Open")
    todo.save(user=assignee)
    if status == "Closed":
        todo.status = "Closed"
        todo.save(user=assignee)
    CRMDeal.objects.filter(pk=deal.pk).update(deal_owner=users["rep"])
    return assignee


@pytest.mark.parametrize("action", list(ACTIONS))
@pytest.mark.parametrize("caller", list(CALLERS))
def test_each_contact_change_for_each_caller(users, administrator, deal, make_user, api_as, caller, action):
    present = _contact(users["rep"], "present@acme.com")
    CRMContacts(parent_deal=deal, contact=present, is_primary=True).save(user=users["rep"])
    other = _contact(users["rep"], "other@acme.com")
    target = present.name if action == "remove-contact" else other.name
    user = _caller(caller, users, administrator, deal, make_user)
    before = list(CRMContacts.objects.filter(parent_deal=deal).values_list("contact_id", "is_primary"))

    response = api_as(user).post(f"{DEALS}{deal.name}/{action}/", {"contact": target}, format="json")

    after = list(CRMContacts.objects.filter(parent_deal=deal).order_by("idx").values_list("contact_id", "is_primary"))
    if not CALLERS[caller]:
        assert response.status_code == 403, (caller, response.content[:300])
        assert response.json()["message"] == ACTIONS[action]
        assert after == before
        return
    assert response.status_code == 200, (caller, response.content[:300])
    assert response.json()["message"] is True
    if action == "add-contact":
        assert [c for c, _ in after] == [present.name, other.name]
    elif action == "remove-contact":
        assert after == []
    else:
        # A contact not on the deal demotes every row, then the deal's save makes a lone row
        # primary again (old `crm_deal.py:120-125` then `:114-119`; A-114). With two rows the
        # demotion stands: `test_deal_contact_endpoints.py` pins that case.
        assert after == [(present.name, True)]
        assert CRMDeal.objects.get(pk=deal.pk).email == "present@acme.com"


@pytest.mark.parametrize("action", list(ACTIONS))
def test_a_missing_deal_answers_the_same_refusal(users, api_as, action):
    response = api_as(users["rep"]).post(f"{DEALS}CRM-DEAL-NONE/{action}/", {"contact": "x"}, format="json")
    assert response.status_code == 403
    assert response.json()["message"] == ACTIONS[action]


@pytest.mark.parametrize("caller", list(CALLERS))
def test_listing_the_contacts_for_each_caller(users, administrator, deal, make_user, api_as, caller):
    present = _contact(users["rep"], "present@acme.com", "555")
    CRMContacts(parent_deal=deal, contact=present, is_primary=True).save(user=users["rep"])
    user = _caller(caller, users, administrator, deal, make_user)
    response = api_as(user).get(f"{DEALS}{deal.name}/contacts/")
    if not CALLERS[caller]:
        assert response.status_code == 403, (caller, response.content[:300])
        assert response.json()["message"] == f"No permission for CRM Deal {deal.name}"
        return
    assert response.status_code == 200, (caller, response.content[:300])
    assert response.json()["message"] == [{
        "name": present.name, "image": "", "full_name": present.full_name,
        "email": "present@acme.com", "mobile_no": "555", "is_primary": True,
    }]


def test_listing_a_missing_deal_is_not_found(users, api_as):
    response = api_as(users["rep"]).get(f"{DEALS}CRM-DEAL-NONE/contacts/")
    assert response.status_code == 404
    assert response.json()["message"] == "CRM Deal CRM-DEAL-NONE not found"


# --- PE-51: a contact's save reaches its deals -------------------------------------------------


def test_a_contacts_save_updates_the_deals_where_it_is_primary(users, deal, api_as):
    contact = _contact(users["rep"], "old@acme.com", "111")
    CRMContacts(parent_deal=deal, contact=contact, is_primary=True).save(user=users["rep"])
    deal.save(user=users["rep"])
    assert CRMDeal.objects.get(pk=deal.pk).email == "old@acme.com"
    before = CRMDeal.objects.get(pk=deal.pk).modified

    ContactEmail.objects.filter(parent_contact=contact).update(email_id="new@acme.com")
    contact.refresh_from_db()
    contact.save(user=users["rep"])

    stored = CRMDeal.objects.get(pk=deal.pk)
    assert (stored.email, stored.mobile_no) == ("new@acme.com", "111")
    # A `set_value`, not a deal save: the deal's stamps move to the contact's writer
    # (Codex R-48), and no save hook runs (no status log row, no new version).
    assert stored.modified > before and stored.modified_by_id == users["rep"].name


def test_a_writer_who_cannot_read_the_deal_still_updates_it(users, deal, api_as):
    """As upstream: the sync is the server's, whoever saves the contact."""
    contact = _contact(users["rep"], "old@acme.com")
    CRMContacts(parent_deal=deal, contact=contact, is_primary=True).save(user=users["rep"])
    deal.save(user=users["rep"])
    assert api_as(users["outsider"]).get(f"{DEALS}{deal.name}/").status_code == 403

    response = api_as(users["outsider"]).patch(
        f"/api/v1/contacts/{contact.name}/", {"email_ids": [{"email_id": "outsider@acme.com", "is_primary": 1}]},
        format="json",
    )
    assert response.status_code == 200, response.content[:300]
    stored = CRMDeal.objects.get(pk=deal.pk)
    assert (stored.email, stored.modified_by_id) == ("outsider@acme.com", users["outsider"].name)


def test_a_new_contact_reaches_no_deal(users, deal, api_as):
    """A contact's create runs the sync too (upstream's `validate` runs on insert); a contact
    that is nobody's primary row changes no deal."""
    before = CRMDeal.objects.get(pk=deal.pk)
    response = api_as(users["rep"]).post(
        "/api/v1/contacts/", {"first_name": "Fresh", "email_ids": [{"email_id": "fresh@acme.com", "is_primary": 1}]},
        format="json",
    )
    assert response.status_code == 200, response.content[:300]
    after = CRMDeal.objects.get(pk=deal.pk)
    assert (after.email, after.modified, after.modified_by_id) == (before.email, before.modified, before.modified_by_id)


def test_a_contact_that_is_not_primary_leaves_the_deal_alone(users, deal):
    primary = _contact(users["rep"], "primary@acme.com")
    other = _contact(users["rep"], "other@acme.com")
    CRMContacts(parent_deal=deal, contact=primary, is_primary=True).save(user=users["rep"])
    CRMContacts(parent_deal=deal, contact=other, is_primary=False).save(user=users["rep"])
    deal.save(user=users["rep"])
    ContactEmail.objects.filter(parent_contact=other).update(email_id="changed@acme.com")
    other.refresh_from_db()
    other.save(user=users["rep"])
    assert CRMDeal.objects.get(pk=deal.pk).email == "primary@acme.com"
