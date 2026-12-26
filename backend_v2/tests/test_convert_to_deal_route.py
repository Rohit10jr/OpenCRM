"""Converting a lead into a deal: the route (specs/SALES.md §3, milestone 7).

Ported (REBUILD_PLAN S14) from `backend/tests/test_lead_endpoints.py:18-142` (all 8 tests);
expected answers unchanged. Fixture changes only:

- the old `POST /api/method/crm.fcrm.doctype.crm_lead.crm_lead.convert_to_deal` with `lead`
  in the body becomes `POST /api/v1/leads/<lead>/convert-to-deal/`; `deal`,
  `existing_contact` and `existing_organization` stay in the JSON body;
- the statuses New, Qualified and Qualification are the rows the migrations write, so the
  old autouse `statuses` fixture is gone;
- `objects.create` inside `session_user(x)` becomes `Model(...).save(user=x)`, child rows
  included; the contact is reloaded and saved again once its email row exists.
"""

import pytest

from contacts.models import Contact, ContactEmail, CRMOrganization
from sales.models import CRMContacts, CRMDeal, CRMLead

pytestmark = pytest.mark.django_db


def _path(lead_name):
    return f"/api/v1/leads/{lead_name}/convert-to-deal/"


@pytest.fixture
def lead(alice):
    lead = CRMLead(
        first_name="ZZ Ada", last_name="Byron", email="ada@zz.test", mobile_no="+1 555",
        organization="ZZ Analytical", lead_owner=alice,
    )
    lead.save(user=alice)
    return lead


def test_convert_to_deal_creates_the_deal_and_reports_its_name(auth_api, lead):
    response = auth_api.post(_path(lead.name), {"deal": {"next_step": "ZZ demo"}}, format="json")
    assert response.status_code == 200, response.content[:300]
    deal = CRMDeal.objects.get(pk=response.json()["message"])
    assert deal.lead_id == lead.name
    assert deal.next_step == "ZZ demo"
    assert deal.organization_id == "ZZ Analytical"
    assert CRMContacts.objects.get(parent_deal=deal).contact.email_id == "ada@zz.test"
    lead.refresh_from_db()
    assert lead.converted is True
    assert lead.status_id == "Qualified"


def test_an_existing_contact_and_organization_are_used_instead(auth_api, lead, administrator):
    org = CRMOrganization(organization_name="ZZ Other Org")
    org.save(user=administrator)
    contact = Contact(first_name="ZZ Known", last_name="Person")
    contact.save(user=administrator)
    ContactEmail(parent_contact=contact, email_id="known@zz.test", is_primary=True).save(user=administrator)
    contact.refresh_from_db()
    contact.save(user=administrator)
    response = auth_api.post(
        _path(lead.name),
        {"existing_contact": contact.pk, "existing_organization": org.pk},
        format="json",
    )
    deal = CRMDeal.objects.get(pk=response.json()["message"])
    assert deal.organization_id == org.pk
    assert CRMContacts.objects.get(parent_deal=deal).contact_id == contact.pk


def test_the_deal_form_may_arrive_as_json_or_empty(auth_api, lead, alice):
    """A JSON string is decoded like every other ``call()`` argument; an empty string
    means no overrides, which is what the modal sends when nothing was filled in."""
    response = auth_api.post(_path(lead.name), {"deal": '{"next_step": "ZZ str"}'}, format="json")
    assert response.status_code == 200, response.content[:300]
    assert CRMDeal.objects.get(pk=response.json()["message"]).next_step == "ZZ str"

    second = CRMLead(first_name="ZZ Second", lead_owner=alice)
    second.save(user=alice)
    response = auth_api.post(_path(second.name), {"deal": ""}, format="json")
    assert response.status_code == 200, response.content[:300]
    assert CRMDeal.objects.get(pk=response.json()["message"]).next_step == ""


def test_converting_needs_write_on_the_lead(api_as, bob, lead):
    response = api_as(bob).post(_path(lead.name), {}, format="json")
    assert response.status_code == 403
    assert response.json()["message"] == "Not allowed to convert Lead to Deal"


def test_a_missing_lead_is_not_found(auth_api):
    response = auth_api.post(_path("CRM-LEAD-2099-00001"), {}, format="json")
    assert response.status_code == 404
    assert response.json()["exc_type"] == "DoesNotExistError"


# --- what the modal really sends (docs/FINDINGS.md 73) ------------------------------------


def test_the_modals_untouched_deal_form_converts(auth_api, lead):
    """``data/document.js``: a new document is ``{__newDocument: true, doctype}``, and
    ``ConvertToDealModal.vue`` sends ``deal.doc`` whole. Neither key is a deal field;
    handed to the model they answered 500 on every conversion from a lead's page."""
    response = auth_api.post(
        _path(lead.name),
        {
            "deal": {"__newDocument": True, "doctype": "CRM Deal"},
            "existing_contact": "",
            "existing_organization": "",
        },
        format="json",
    )
    assert response.status_code == 200, response.content[:300]
    deal = CRMDeal.objects.get(pk=response.json()["message"])
    assert deal.lead_id == lead.name
    assert deal.organization_id == "ZZ Analytical"


def test_the_modals_filled_deal_form_keeps_its_fields_and_takes_a_link_by_name(auth_api, lead):
    response = auth_api.post(
        _path(lead.name),
        {
            "deal": {
                "__newDocument": True,
                "doctype": "CRM Deal",
                "next_step": "ZZ call",
                "status": "Qualification",
                "not_a_deal_field": "dropped",
            },
        },
        format="json",
    )
    assert response.status_code == 200, response.content[:300]
    deal = CRMDeal.objects.get(pk=response.json()["message"])
    assert deal.next_step == "ZZ call"
    assert deal.status_id == "Qualification"


def test_a_field_the_client_may_not_write_is_not_taken_from_the_modal(auth_api, lead, bob):
    """The serializer's read-only rules apply here as on ``frappe.client.insert``:
    ``owner`` is stamped by the server, whatever the form says."""
    response = auth_api.post(
        _path(lead.name),
        {"deal": {"doctype": "CRM Deal", "owner": bob.name}},
        format="json",
    )
    assert response.status_code == 200, response.content[:300]
    assert CRMDeal.objects.get(pk=response.json()["message"]).owner_id != bob.name
