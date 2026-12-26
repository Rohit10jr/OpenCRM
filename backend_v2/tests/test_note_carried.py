"""FCRM Note's carried cases (specs/ACTIVITIES.md §6, §9-§13, act-2).

Ported (REBUILD_PLAN S14) from ``backend/tests/``: `test_list_definitions.py:38`,
`test_reference_doctype_search.py:56`, `test_phase4_metadata.py:716` (the FCRM Note
parameter), `test_delete_link_check.py:74`, `:82` (the FCRM Note parameter); expected answers
unchanged.

The old method paths become the resources' routes: `get_data` is `notes/list-view/`,
`search_link` on `DocType` `doctypes/search/` and on `CRM Lead` `leads/search/`,
`frappe.client.insert` the note list's POST, `get_filterable_fields` `meta/filterable-fields/`,
`fetch_rows` the note list, and `frappe.client.delete` and `DELETE /api/resource/...` the
deal's DELETE. `test_phase4_metadata.py:744` has no FCRM Note parameter, and
`test_export_query.py` no FCRM Note case. Documents are saved through the model as their
user; the lead and deal statuses are `sales/0002`'s.
"""

import json
from urllib.parse import quote

import pytest

from activities.models import FCRMNote
from sales.models import CRMDeal, CRMDealStatus, CRMLead, CRMLeadStatus

pytestmark = pytest.mark.django_db

NOTES = "/api/v1/notes/"
DEALS = "/api/v1/deals/"
LEADS = "/api/v1/leads/"


def at(base, name, action=""):
    return f"{base}{quote(str(name))}/{action}"


def make_note(user, **fields):
    note = FCRMNote(**fields)
    note.save(user=user)
    return note


def make_deal(user, **fields):
    fields.setdefault("status", CRMDealStatus.objects.get(pk="Qualification"))
    deal = CRMDeal(**fields)
    deal.save(user=user)
    return deal


def list_view(client, **inputs):
    inputs.setdefault("filters", {})
    inputs.setdefault("order_by", "modified desc")
    response = client.post(f"{NOTES}list-view/", inputs, format="json")
    assert response.status_code == 200, response.content[:300]
    return response.json()["message"]


# --- test_list_definitions.py:38 -------------------------------------------------------------


def test_note_rows_feed_the_card_grid(alice, auth_api):
    make_note(alice, title="ZZ Meeting", content="<p>hi</p>")
    result = list_view(auth_api)
    for key in ("title", "content", "reference_doctype", "reference_docname", "owner"):
        assert key in result["rows"]
    assert result["data"][0]["content"] == "<p>hi</p>"


# --- test_reference_doctype_search.py:56 -----------------------------------------------------
# The file's other cases are ported by `core/tests/test_link_search.py`.


def search(client, url, **params):
    response = client.post(url, {"txt": "", **params}, format="json")
    assert response.status_code == 200, response.content[:300]
    return [row["value"] for row in response.json()["message"]]


def test_the_reference_pair_can_be_picked_and_saved(auth_api, api_as, alice, administrator):
    """The dialog's two steps: pick ``CRM Lead``, then a lead through the Dynamic Link,
    then create the note against it."""
    status = CRMLeadStatus.objects.get(pk="New")
    lead = CRMLead(first_name="ZZ Referenced", lead_owner=alice, status=status)
    lead.save(user=administrator)

    assert "CRM Lead" in search(auth_api, "/api/v1/doctypes/search/", txt="CRM Lead")
    assert lead.name in search(auth_api, f"{LEADS}search/", txt="ZZ Referenced")

    response = auth_api.post(
        NOTES,
        {
            "title": "ZZ About the lead",
            "reference_doctype": "CRM Lead",
            "reference_docname": lead.name,
        },
        format="json",
    )
    assert response.status_code == 200, response.content[:300]
    note = FCRMNote.objects.get(pk=response.json()["message"]["name"])
    assert (note.reference_doctype, note.reference_docname) == ("CRM Lead", lead.name)


# --- test_phase4_metadata.py:716 (the FCRM Note parameter) -----------------------------------


def meta_names(client, route, doctype):
    response = client.get(f"/api/v1/meta/{route}/", {"doctype": doctype})
    assert response.status_code == 200, response.content[:300]
    return [f["fieldname"] for f in response.json()["message"]]


@pytest.mark.parametrize("doctype", ["FCRM Note"])
def test_every_filterable_field_is_actually_filterable(doctype, auth_api):
    """C7 moved the allowlists off the Django model and onto the DocType JSON.

    That is right, but it introduces a way to be wrong that did not exist before: a
    field present in the JSON but never materialised as a column would now be offered
    in the filter dropdown and then 417 when used. Every advertised field is exercised
    against the real query layer. (The FCRM Note parameter; the list route answers
    anything but 200 where the old query raised.)
    """
    failures = []
    for fieldname in meta_names(auth_api, "filterable-fields", doctype):
        response = auth_api.get(
            NOTES,
            {"fields": json.dumps(["name"]), "filters": json.dumps({fieldname: ["is", "set"]}), "limit_page_length": 1},
        )
        if response.status_code != 200:
            failures.append(f"{fieldname}: {response.json().get('message')}")
    assert not failures, f"{doctype} advertises unfilterable fields: {failures}"


# --- test_delete_link_check.py:74, :82 (the FCRM Note parameter) -----------------------------


@pytest.fixture
def deal(alice):
    """A deal alice owns and made herself, so no assignment notification points at it."""
    return make_deal(alice, deal_owner=alice)


def _refusal(response, message):
    assert response.status_code == 417, response.content[:300]
    body = response.json()
    assert body["exc_type"] == "LinkExistsError"
    assert body["message"] == message


def _make_referrer(kind, deal, alice):
    """The FCRM Note kind; CRM Task is act-1's (`test_task_carried.py`), CRM Call Log act-3's."""
    assert kind == "FCRM Note"
    return make_note(
        alice, title="ZZ note", content="<p>n</p>", reference_doctype="CRM Deal", reference_docname=deal.pk
    )


@pytest.mark.parametrize("kind", ["FCRM Note"])
def test_client_delete_is_refused_while_a_reference_remains(api_as, administrator, alice, deal, kind):
    referrer = _make_referrer(kind, deal, alice)
    response = api_as(administrator).delete(at(DEALS, deal.pk))
    _refusal(response, f"Cannot delete or cancel because CRM Deal {deal.pk} is linked with {kind} {referrer.pk}")
    assert CRMDeal.objects.filter(pk=deal.pk).exists()


@pytest.mark.parametrize("kind", ["FCRM Note"])
def test_resource_delete_is_refused_while_a_reference_remains(api_as, administrator, alice, deal, kind):
    referrer = _make_referrer(kind, deal, alice)
    response = api_as(administrator).delete(at(DEALS, deal.pk))
    _refusal(response, f"Cannot delete or cancel because CRM Deal {deal.pk} is linked with {kind} {referrer.pk}")
    assert CRMDeal.objects.filter(pk=deal.pk).exists()
