"""A deal's rows through its route: Links by name, the row checks, and the parent seeing its rows
in the same request (specs/SALES.md §3-§4, milestone 6; moved here from milestone 5 by Codex
R-44, as they need the route).

Ported (REBUILD_PLAN S14) from `backend/tests/test_child_rows.py:57-172`; expected answers
unchanged. The old `PUT /api/resource/CRM Deal/<name>` becomes `PATCH /api/v1/deals/<name>/`,
the body's `data` the envelope's `message`, and a create answers 200 (API_CONTRACT §4). Fixture
changes only: `sales/0002`'s Qualification status; `save(user=...)`; the contact is named by
its own `name` (the old fixture's "Ada Lovelace").
"""

import pytest

from contacts.models import Contact, ContactEmail, ContactPhone
from sales.models import CRMContacts, CRMDeal, CRMDealStatus, CRMProduct, CRMProducts

pytestmark = pytest.mark.django_db

DEALS = "/api/v1/deals/"


@pytest.fixture
def deal(alice):
    deal = CRMDeal(deal_owner=alice, status=CRMDealStatus.objects.get(pk="Qualification"))
    deal.save(user=alice)
    return deal


@pytest.fixture
def product(administrator):
    row = CRMProduct(product_code="ZZ-P1", product_name="ZZ P1")
    row.save(user=administrator)
    return row


@pytest.fixture
def contact(administrator):
    """The mirror columns follow the rows, so the rows are created."""
    contact = Contact(first_name="Ada", last_name="Lovelace")
    contact.save(user=administrator)
    ContactEmail(parent_contact=contact, email_id="ada@test.example", is_primary=True).save(user=administrator)
    ContactPhone(parent_contact=contact, phone="+1 111", is_primary_mobile_no=True).save(user=administrator)
    contact.refresh_from_db()
    contact.save(user=administrator)
    return contact


def _put(client, deal, body):
    return client.patch(f"{DEALS}{deal.name}/", body, format="json")


# --- 9: a Link in a row is given by name ----------------------------------------------------


def test_a_product_line_may_name_its_product_code(auth_api, deal, product):
    response = _put(auth_api, deal, {"products": [{"product_code": "ZZ-P1", "product_name": "ZZ P1", "qty": 1, "rate": 75}]})
    assert response.status_code == 200, response.content[:300]
    row = CRMProducts.objects.get(parenttype="CRM Deal", parent=deal.name)
    assert row.product_code_id == "ZZ-P1"
    assert response.json()["message"]["products"][0]["product_code"] == "ZZ-P1"


def test_a_contact_row_may_name_its_contact(auth_api, deal, contact):
    response = _put(auth_api, deal, {"contacts": [{"contact": contact.name}]})
    assert response.status_code == 200, response.content[:300]
    assert CRMContacts.objects.get(parent_deal=deal).contact_id == contact.name


def test_a_link_to_a_missing_document_is_a_link_validation_error(auth_api, deal, contact):
    """`document.py:_validate_links`, a 417; the rows that were there stay."""
    assert _put(auth_api, deal, {"contacts": [{"contact": contact.name}]}).status_code == 200

    response = _put(auth_api, deal, {"contacts": [{"contact": "ZZ Nobody"}]})

    assert response.status_code == 417
    body = response.json()
    assert body["exc_type"] == "LinkValidationError"
    assert body["message"] == "Could not find Row #1: Contact: ZZ Nobody"
    assert CRMContacts.objects.filter(parent_deal=deal).count() == 1


# --- 7: a mandatory column with no value ----------------------------------------------------


def test_a_row_missing_a_mandatory_value_is_a_mandatory_error(auth_api, deal):
    """base_document.py:747-756, the child-row wording, which the frontend splits on ': '."""
    response = _put(auth_api, deal, {"products": [{"product_name": "ZZ No Rate", "qty": 1}]})

    assert response.status_code == 417
    body = response.json()
    assert body["exc_type"] == "MandatoryError"
    assert body["messages"] == ["Error: <strong>CRM Products</strong> Row #1: Value missing for: Rate"]


def test_every_missing_value_is_reported(auth_api, deal):
    response = _put(auth_api, deal, {"products": [{"qty": 1}, {"product_name": "ZZ", "rate": 1}, {"rate": 2}]})

    assert response.status_code == 417
    assert response.json()["messages"] == [
        "Error: <strong>CRM Products</strong> Row #1: Value missing for: Product Name",
        "Error: <strong>CRM Products</strong> Row #1: Value missing for: Rate",
        "Error: <strong>CRM Products</strong> Row #3: Value missing for: Product Name",
    ]


# --- 8: the parent's validate() sees the rows in the same request ---------------------------


def test_a_lone_contact_row_is_primary_in_the_same_response(auth_api, deal, contact):
    """crm_deal.py:120-149 on the same save: the only contact becomes primary and its email and
    mobile are copied onto the deal."""
    data = _put(auth_api, deal, {"contacts": [{"contact": contact.name}]}).json()["message"]
    assert data["contacts"][0]["is_primary"] is True
    assert data["email"] == "ada@test.example"
    assert data["mobile_no"] == "+1 111"


def test_rows_sent_on_create_are_seen_by_the_first_save(auth_api, alice, contact):
    response = auth_api.post(DEALS, {"deal_owner": alice.name, "contacts": [{"contact": contact.name}]}, format="json")
    assert response.status_code == 200, response.content[:300]
    data = response.json()["message"]
    assert data["contacts"][0]["is_primary"] is True
    assert data["email"] == "ada@test.example"


def test_totals_kept_by_the_rows_survive_the_parents_save(auth_api, deal):
    """A product row's own save keeps the parent's totals with a bare `update()`; the parent is
    re-read before its own save, or the stale values are written back over them."""
    data = _put(auth_api, deal, {"products": [{"product_name": "ZZ Thing", "qty": 2, "rate": 100}]}).json()["message"]
    assert data["total"] is not None and float(data["total"]) == 200
    assert float(data["net_total"]) == 200
    deal.refresh_from_db()
    assert float(deal.total) == 200


def test_a_refused_parent_takes_its_new_rows_back(auth_api, deal, contact):
    """The rows are written before the parent's save; a refusal there must not leave them."""
    assert _put(auth_api, deal, {"contacts": [{"contact": contact.name}]}).status_code == 200

    response = _put(auth_api, deal, {"contacts": [], "status": "No Such Status"})

    assert response.status_code == 417
    assert CRMContacts.objects.filter(parent_deal=deal).count() == 1
