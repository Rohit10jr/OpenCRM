"""The "Create Deal" modal: create_deal makes the deal and, as the modal asks, its contact and
organization (specs/SALES.md).

Ported (REBUILD_PLAN S14) from `backend/tests/test_deal_endpoints.py:17-44` (helper and
fixtures) and `:155-260` (the eight create_deal tests); expected answers unchanged. The old
`POST /api/method/crm.fcrm.doctype.crm_deal.crm_deal.create_deal` becomes
`POST /api/v1/deals/create-with-contact/` with the same body `{"doc": {...}}` (or the doc as a
JSON string), answering `{"message": "<deal name>"}`; `call()` maps the old path so each test
keeps its old call. The route comes with SALES milestone 9, so the whole file is skipped
until then.

Fixture changes only: the old autouse `statuses` fixture is dropped, as `sales/0002` already
holds the Qualification status; `objects.create` inside `session_user` becomes
`save(user=...)`; the contacts' `email_id` and `mobile_no` are filled from their rows by a
second save after the rows are added. The old `deal` fixture is not used by these tests and is
not carried over.
"""

import pytest

from contacts.models import Contact, ContactEmail, ContactPhone, CRMOrganization
from sales.models import CRMContacts, CRMDeal

pytestmark = [
    pytest.mark.django_db,
    pytest.mark.skip(reason="the create-with-contact route comes with SALES milestone 9"),
]

ROUTES = {"crm_deal.create_deal": "/api/v1/deals/create-with-contact/"}


def call(client, path, payload):
    """The old `call()` posted to `/api/method/crm.fcrm.doctype.crm_deal.<path>`; this maps the
    same path and payload to the new route."""
    return client.post(ROUTES[path], payload, format="json")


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


# --- create_deal: the "Create Deal" modal -------------------------------------------------


def test_create_deal_makes_the_contact_and_organization_it_was_given(auth_api, alice):
    response = call(
        auth_api,
        "crm_deal.create_deal",
        {
            "doc": {
                "first_name": "ZZ Ada", "last_name": "Byron", "email": "ada@zz.test",
                "mobile_no": "+1 555", "organization_name": "ZZ Analytical", "website": "zz.test",
                "deal_owner": alice.name, "status": "Qualification", "next_step": "ZZ call",
            }
        },
    )
    assert response.status_code == 200, response.content[:300]
    deal = CRMDeal.objects.get(pk=response.json()["message"])
    assert deal.organization_id == "ZZ Analytical"
    assert CRMOrganization.objects.get(pk="ZZ Analytical").website == "zz.test"
    contact = Contact.objects.get(pk="ZZ Ada Byron")
    assert contact.company_name == "ZZ Analytical"
    assert contact.email_id == "ada@zz.test" and contact.mobile_no == "+1 555"
    row = CRMContacts.objects.get(parent_deal=deal)
    assert row.contact_id == contact.pk and row.is_primary is True
    assert deal.email == "ada@zz.test"
    assert deal.next_step == "ZZ call"


def test_create_deal_reuses_a_contact_holding_the_email(auth_api, alice, contacts):
    jane, _ = contacts
    response = call(
        auth_api,
        "crm_deal.create_deal",
        {"doc": {"first_name": "Someone", "email": "jane@zz.test", "deal_owner": alice.name}},
    )
    deal = CRMDeal.objects.get(pk=response.json()["message"])
    assert CRMContacts.objects.get(parent_deal=deal).contact_id == jane.name
    assert Contact.objects.filter(first_name="Someone").count() == 0


def test_create_deal_reuses_an_organization_by_name(auth_api, alice, administrator):
    CRMOrganization(organization_name="ZZ Existing", website="old.test").save(user=administrator)
    response = call(
        auth_api,
        "crm_deal.create_deal",
        {"doc": {"organization_name": "ZZ Existing", "website": "new.test", "deal_owner": alice.name}},
    )
    deal = CRMDeal.objects.get(pk=response.json()["message"])
    assert deal.organization_id == "ZZ Existing"
    assert CRMOrganization.objects.get(pk="ZZ Existing").website == "old.test"


def test_create_deal_with_an_existing_contact_and_organization(auth_api, alice, contacts, administrator):
    CRMOrganization(organization_name="ZZ Org").save(user=administrator)
    response = call(
        auth_api,
        "crm_deal.create_deal",
        {"doc": {"contact": contacts[1].name, "organization": "ZZ Org", "deal_owner": alice.name}},
    )
    deal = CRMDeal.objects.get(pk=response.json()["message"])
    assert deal.organization_id == "ZZ Org"
    assert CRMContacts.objects.get(parent_deal=deal).contact_id == contacts[1].name
    assert deal.contact_id == contacts[1].name, (
        "upstream's deal.update(doc) keeps the modal's contact on the deal's own Link"
    )


def test_create_deal_reuses_a_contact_holding_the_mobile(auth_api, alice, contacts):
    jane, _ = contacts
    response = call(
        auth_api,
        "crm_deal.create_deal",
        {"doc": {"first_name": "Someone", "mobile_no": "+1 111", "deal_owner": alice.name}},
    )
    deal = CRMDeal.objects.get(pk=response.json()["message"])
    assert CRMContacts.objects.get(parent_deal=deal).contact_id == jane.name
    assert Contact.objects.filter(first_name="Someone").count() == 0


def test_create_deal_copies_the_organization_fields_the_modal_sends(auth_api, alice):
    response = call(
        auth_api,
        "crm_deal.create_deal",
        {"doc": {"organization_name": "ZZ Revenue", "website": "rev.test", "annual_revenue": 1200000, "deal_owner": alice.name}},
    )
    assert response.status_code == 200, response.content[:300]
    organization = CRMOrganization.objects.get(pk="ZZ Revenue")
    assert organization.website == "rev.test"
    assert organization.annual_revenue == 1200000


def test_create_deal_without_a_person_makes_no_contact(auth_api, alice):
    response = call(auth_api, "crm_deal.create_deal", {"doc": {"deal_owner": alice.name}})
    deal = CRMDeal.objects.get(pk=response.json()["message"])
    assert not CRMContacts.objects.filter(parent_deal=deal).exists()
    assert deal.organization_id is None


def test_create_deal_accepts_the_doc_as_a_json_string(auth_api, alice):
    response = call(
        auth_api, "crm_deal.create_deal", {"doc": '{"deal_owner": "%s", "next_step": "ZZ str"}' % alice.name}
    )
    assert response.status_code == 200, response.content[:300]
    assert CRMDeal.objects.get(pk=response.json()["message"]).next_step == "ZZ str"
