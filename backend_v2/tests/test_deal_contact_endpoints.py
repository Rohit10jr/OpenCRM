"""A deal's contacts panel and its three buttons: add_contact, remove_contact,
set_primary_contact, and get_deal_contacts (specs/SALES.md).

Ported (REBUILD_PLAN S14) from `backend/tests/test_deal_endpoints.py:17-152` (the helper, the
fixtures and the first eight tests); expected answers unchanged. The old dotted RPC paths
become REST routes, mapped by `call()` so each test keeps its old call:
`crm_deal.add_contact` -> `POST /api/v1/deals/<deal>/add-contact/`, `crm_deal.remove_contact`
-> `POST .../remove-contact/`, `crm_deal.set_primary_contact` -> `POST .../set-primary-contact/`
(body `{"contact": ...}`), and `api.get_deal_contacts` -> `GET /api/v1/deals/<name>/contacts/`.

Fixture changes only: the old autouse `statuses` fixture is dropped, as `sales/0002` already
holds the Qualification status; `objects.create` inside `session_user` becomes
`save(user=...)`; the contacts' `email_id` and `mobile_no` are filled from their rows by a
second save after the rows are added.
"""

import pytest

from contacts.models import Contact, ContactEmail, ContactPhone
from sales.models import CRMContacts, CRMDeal, CRMDealStatus

pytestmark = pytest.mark.django_db

DEALS = "/api/v1/deals/"

ACTIONS = {
    "crm_deal.add_contact": "add-contact",
    "crm_deal.remove_contact": "remove-contact",
    "crm_deal.set_primary_contact": "set-primary-contact",
}


def call(client, path, payload):
    """The old `call()` posted to `/api/method/crm.fcrm.doctype.crm_deal.<path>`; this maps the
    same path and payload to the new route."""
    if path == "api.get_deal_contacts":
        return client.get(f"{DEALS}{payload['name']}/contacts/")
    body = {key: value for key, value in payload.items() if key != "deal"}
    return client.post(f"{DEALS}{payload['deal']}/{ACTIONS[path]}/", body, format="json")


@pytest.fixture
def deal(alice):
    deal = CRMDeal(deal_owner=alice, status=CRMDealStatus.objects.get(pk="Qualification"))
    deal.save(user=alice)
    return deal


@pytest.fixture
def contacts(administrator):
    jane = Contact(first_name="ZZ Jane", last_name="Roe", image="/files/j.png")
    jane.save(user=administrator)
    ContactEmail(parent_contact=jane, email_id="jane@zz.test", is_primary=True).save(user=administrator)
    ContactPhone(parent_contact=jane, phone="+1 111", is_primary_mobile_no=True).save(user=administrator)
    jane.refresh_from_db()
    jane.save(user=administrator)
    john = Contact(first_name="ZZ John", last_name="Doe")
    john.save(user=administrator)
    ContactEmail(parent_contact=john, email_id="john@zz.test", is_primary=True).save(user=administrator)
    john.refresh_from_db()
    john.save(user=administrator)
    return jane, john


# --- the contacts panel and its three buttons -------------------------------------------


def test_add_contact_appends_a_row_and_the_deal_derives_from_it(auth_api, deal, contacts):
    jane, _ = contacts
    response = call(auth_api, "crm_deal.add_contact", {"deal": deal.name, "contact": jane.name})
    assert response.status_code == 200, response.content[:300]
    assert response.json()["message"] is True
    row = CRMContacts.objects.get(parent_deal=deal)
    assert row.contact_id == jane.name
    assert row.is_primary is True, "a lone contact is the primary (crm_deal.py:120-125)"
    deal.refresh_from_db()
    assert deal.email == "jane@zz.test"
    assert deal.mobile_no == "+1 111"


def test_get_deal_contacts_flattens_each_contact(auth_api, deal, contacts):
    jane, john = contacts
    call(auth_api, "crm_deal.add_contact", {"deal": deal.name, "contact": jane.name})
    call(auth_api, "crm_deal.add_contact", {"deal": deal.name, "contact": john.name})

    response = call(auth_api, "api.get_deal_contacts", {"name": deal.name})

    assert response.status_code == 200, response.content[:300]
    rows = response.json()["message"]
    assert rows[0] == {
        "name": jane.name, "image": "/files/j.png", "full_name": "ZZ Jane Roe",
        "email": "jane@zz.test", "mobile_no": "+1 111", "is_primary": True,
    }
    assert rows[1]["name"] == john.name and rows[1]["is_primary"] is False


def test_set_primary_contact_promotes_one_and_demotes_the_rest(auth_api, deal, contacts):
    jane, john = contacts
    call(auth_api, "crm_deal.add_contact", {"deal": deal.name, "contact": jane.name})
    call(auth_api, "crm_deal.add_contact", {"deal": deal.name, "contact": john.name})

    response = call(auth_api, "crm_deal.set_primary_contact", {"deal": deal.name, "contact": john.name})

    assert response.json()["message"] is True
    flags = dict(CRMContacts.objects.filter(parent_deal=deal).values_list("contact_id", "is_primary"))
    assert flags == {jane.name: False, john.name: True}
    deal.refresh_from_db()
    assert deal.email == "john@zz.test"


def test_remove_contact_drops_the_row(auth_api, deal, contacts):
    jane, john = contacts
    call(auth_api, "crm_deal.add_contact", {"deal": deal.name, "contact": jane.name})
    call(auth_api, "crm_deal.add_contact", {"deal": deal.name, "contact": john.name})

    response = call(auth_api, "crm_deal.remove_contact", {"deal": deal.name, "contact": jane.name})

    assert response.json()["message"] is True
    assert list(CRMContacts.objects.filter(parent_deal=deal).values_list("contact_id", flat=True)) == [john.name]


def test_removing_the_primary_leaves_the_lone_survivor_primary(auth_api, deal, contacts):
    jane, john = contacts
    call(auth_api, "crm_deal.add_contact", {"deal": deal.name, "contact": jane.name})
    call(auth_api, "crm_deal.add_contact", {"deal": deal.name, "contact": john.name})
    deal.refresh_from_db()
    assert deal.email == "jane@zz.test", "jane was primary"

    call(auth_api, "crm_deal.remove_contact", {"deal": deal.name, "contact": jane.name})

    row = CRMContacts.objects.get(parent_deal=deal)
    assert row.contact_id == john.name and row.is_primary is True, "crm_deal.py:114-118"
    deal.refresh_from_db()
    assert deal.email == "john@zz.test" and deal.mobile_no == ""


def test_set_primary_contact_to_a_stranger_demotes_every_row(auth_api, deal, contacts, administrator):
    jane, john = contacts
    stranger = Contact(first_name="ZZ Stranger")
    stranger.save(user=administrator)
    call(auth_api, "crm_deal.add_contact", {"deal": deal.name, "contact": jane.name})
    call(auth_api, "crm_deal.add_contact", {"deal": deal.name, "contact": john.name})

    response = call(auth_api, "crm_deal.set_primary_contact", {"deal": deal.name, "contact": stranger.name})

    assert response.json()["message"] is True, "upstream compares, it does not validate"
    flags = set(CRMContacts.objects.filter(parent_deal=deal).values_list("is_primary", flat=True))
    assert flags == {False}, "crm_deal.py:120-125: every row that is not the named one is demoted"
    deal.refresh_from_db()
    assert deal.email == "" and deal.mobile_no == "", "crm_deal.py:127-149: no primary, cleared"


def test_a_contact_that_does_not_exist_is_a_link_error(auth_api, deal):
    response = call(auth_api, "crm_deal.add_contact", {"deal": deal.name, "contact": "ZZ Nobody"})
    assert response.status_code == 417
    assert response.json()["exc_type"] == "LinkValidationError"


@pytest.mark.parametrize(
    "path,sentence",
    [
        ("crm_deal.add_contact", "Not allowed to add contact to Deal"),
        ("crm_deal.remove_contact", "Not allowed to remove contact from Deal"),
        ("crm_deal.set_primary_contact", "Not allowed to set primary contact for Deal"),
    ],
)
def test_the_buttons_need_write_on_the_deal(api_as, bob, deal, contacts, path, sentence):
    response = call(api_as(bob), path, {"deal": deal.name, "contact": contacts[0].name})
    assert response.status_code == 403
    assert response.json()["message"] == sentence
