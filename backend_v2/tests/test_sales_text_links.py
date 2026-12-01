"""A lead's and a deal's `salutation` and `gender` are checked as links (`crm_lead.json`,
`crm_deal.json`: Link to Salutation and Gender), as the old backend's metadata held them.

Ported (REBUILD_PLAN S14) from `backend/tests/test_salutation_gender.py:128-139`, expected
answers unchanged; the model's own save in place of `objects.create` under `session_user`.
New: the same rule on a deal.
"""

import pytest

from core.exceptions import LinkValidationError
from sales.models import CRMDeal, CRMDealStatus, CRMLead, CRMLeadStatus

pytestmark = pytest.mark.django_db


def test_a_lead_is_held_to_the_same_rule(alice):
    """The lead's columns are text too; the rule comes from its metadata, not a list."""
    status = CRMLeadStatus.objects.get(pk="New")
    with pytest.raises(LinkValidationError, match="Could not find"):
        CRMLead(first_name="ZZ Lead", lead_owner=alice, salutation="Sir", status=status).save(user=alice)
    lead = CRMLead(first_name="ZZ Lead", lead_owner=alice, salutation="Dr", gender="Female", status=status)
    lead.save(user=alice)
    assert (lead.salutation, lead.gender) == ("Dr", "Female")


def test_a_deal_is_held_to_the_same_rule(alice):
    status = CRMDealStatus.objects.get(pk="Qualification")
    with pytest.raises(LinkValidationError, match="Could not find"):
        CRMDeal(deal_owner=alice, gender="Robot", status=status).save(user=alice)
    deal = CRMDeal(deal_owner=alice, salutation="Dr", gender="Female", status=status)
    deal.save(user=alice)
    assert (deal.salutation, deal.gender) == ("Dr", "Female")


# --- new: the two flows that copy them onto a contact and a deal (temp A-144) -----------------


@pytest.mark.parametrize("salutation", ["Dr", ""])
def test_conversion_carries_a_valid_or_empty_salutation(auth_api, alice, salutation):
    from contacts.models import Contact

    lead = CRMLead(status=CRMLeadStatus.objects.get(pk="New"), first_name="ZZ Conv", lead_owner=alice,
                   salutation=salutation, email=f"conv{salutation or 'none'}@zz.test")
    lead.save(user=alice)
    response = auth_api.post(f"/api/v1/leads/{lead.name}/convert-to-deal/", {}, format="json")
    assert response.status_code == 200, response.content[:300]
    contact = Contact.objects.get(email_id=f"conv{salutation or 'none'}@zz.test")
    assert contact.salutation == salutation
    assert CRMDeal.objects.get(pk=response.json()["message"]).lead_id == lead.name


@pytest.mark.parametrize("salutation", ["Dr", ""])
def test_create_with_contact_carries_a_valid_or_empty_salutation(auth_api, alice, salutation):
    from contacts.models import Contact

    email = f"cwc{salutation or 'none'}@zz.test"
    response = auth_api.post(
        "/api/v1/deals/create-with-contact/",
        {"doc": {"first_name": "ZZ New", "salutation": salutation, "gender": "Female" if salutation else "",
                 "email": email, "deal_owner": alice.name}},
        format="json",
    )
    assert response.status_code == 200, response.content[:300]
    deal = CRMDeal.objects.get(pk=response.json()["message"])
    assert deal.salutation == salutation
    assert Contact.objects.get(email_id=email).salutation == salutation


def test_create_with_contact_refuses_an_unknown_salutation(auth_api, alice):
    response = auth_api.post(
        "/api/v1/deals/create-with-contact/",
        {"doc": {"first_name": "ZZ Bad", "salutation": "Sir", "email": "bad@zz.test", "deal_owner": alice.name}},
        format="json",
    )
    assert response.status_code == 417
    assert "Could not find" in response.json()["message"]
    assert not CRMDeal.objects.filter(salutation="Sir").exists()
