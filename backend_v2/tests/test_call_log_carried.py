"""CRM Call Log's carried cases (specs/ACTIVITIES.md §6, §9-§13, act-3).

Ported (REBUILD_PLAN S14) from ``backend/tests/``: `test_crm_behaviour.py:212`, `:225`, `:233`;
`test_list_definitions.py:47`, `:67`, `:85`, `:89` (the Call Log cases); `test_form_load.py:224`;
`test_integration_isolation.py:106`; `test_delete_dialog_links.py:143-226` (the seven Call Log
cases); `test_delete_link_check.py:74`, `:82` (the CRM Call Log parameter), `:121`;
`test_phase4_metadata.py:716`, `:744` (the CRM Call Log parameter). Expected answers unchanged.

The old method paths become the resources' routes: `get_data` is `call-logs/list-view/`,
`GET /api/resource/...` the record's GET, `getdoctype` `meta/doctype/`,
`get_linked_docs_of_document` `<resource>/<name>/linked-documents/` (GET) and
`remove_linked_doc_reference` the same route (POST), whose source record is the one in the
URL (PE-26), `frappe.client.delete` and `DELETE /api/resource/...` the record's DELETE,
`delete_bulk_docs` `<resource>/bulk-delete/` (answered per item, PE-40), `get_filterable_fields`
and `get_group_by_fields` `meta/filterable-fields/` and `meta/group-by-fields/`, and `fetch_rows`
the call-log list. `test_integration_isolation.py:106` called `record_call` (INTEGRATIONS');
here the manual call is saved through the model as `record_call` saved it.
`test_phase3_endpoints.py:905` tests the timeline's `get_linked_calls` and is ported with the
timeline (act-8); `:556-783` hold no Call Log case. Documents are saved through the model as
their user; the lead and deal statuses are `sales/0002`'s.
"""

import json
from urllib.parse import quote

import pytest

from activities.call_logs import link_with_reference_doc
from activities.models import CRMCallLog
from activities.phone import seconds_to_duration
from configuration import field_meta
from contacts.models import DynamicLink
from sales.models import CRMDeal, CRMDealStatus, CRMLead, CRMLeadStatus

pytestmark = pytest.mark.django_db

CALLS = "/api/v1/call-logs/"
DEALS = "/api/v1/deals/"
LEADS = "/api/v1/leads/"


def at(base, name, action=""):
    return f"{base}{quote(str(name))}/{action}"


def make_call(user, **fields):
    call = CRMCallLog(**fields)
    call.save(user=user)
    return call


def make_deal(user, **fields):
    fields.setdefault("status", CRMDealStatus.objects.get(pk="Qualification"))
    deal = CRMDeal(**fields)
    deal.save(user=user)
    return deal


def list_view(client, **inputs):
    inputs.setdefault("filters", {})
    inputs.setdefault("order_by", "modified desc")
    response = client.post(f"{CALLS}list-view/", inputs, format="json")
    assert response.status_code == 200, response.content[:300]
    return response.json()["message"]


def linked(client, base, name):
    response = client.get(at(base, name, "linked-documents/"))
    assert response.status_code == 200, response.content[:300]
    return [(row["reference_doctype"], row["reference_docname"]) for row in response.json()["message"]]


def unlink(client, base, name, items, **extra):
    return client.post(at(base, name, "linked-documents/"), {"items": items, **extra}, format="json")


# --- test_crm_behaviour.py:212, :225, :233 ---------------------------------------------------


def test_call_log_generates_an_id_when_blank(alice):
    """Codex phase-1 finding. ``crm_call_log.py:50-54``.

    ``field:id`` naming would otherwise fail outright for a manually logged call.
    """
    log = make_call(alice, status="Completed", type="Outgoing", **{"from": "1", "to": "2"})
    assert len(log.id) == 12
    assert log.name == log.id


def test_call_log_defaults_to_the_manual_medium(alice):
    log = make_call(alice, status="Completed", type="Incoming", **{"from": "1", "to": "2"})
    assert log.telephony_medium == "Manual"


def test_call_log_keeps_a_supplied_id(alice):
    log = make_call(alice, id="CA123", status="Completed", type="Incoming", **{"from": "1", "to": "2"})
    assert log.name == "CA123"


# --- test_list_definitions.py:47, :67, :85, :89 ----------------------------------------------


def test_call_log_columns_and_parsed_rows(alice, auth_api):
    """``parse_call_log``: ``_duration`` in crm.utils' words, ``activity_type`` by
    direction, and ``_caller`` / ``_receiver`` as label-plus-image pairs the timeline
    reads directly. An unknown number is "Unknown"."""
    make_call(
        alice, status="Completed", type="Outgoing", caller=alice, duration=65,
        **{"from": "+1 111", "to": "+1 222"},
    )
    result = list_view(auth_api)
    assert result["columns"][0]["key"] == "caller"
    assert [c["key"] for c in result["columns"]][-1] == "creation"
    row = result["data"][0]
    assert row["_duration"] == "1m 5s"
    assert row["activity_type"] == "outgoing_call"
    assert row["show_recording"] is False
    assert row["_caller"] == {"label": alice.full_name, "image": alice.user_image}
    assert row["_receiver"] == {"label": "Unknown", "image": None}


def test_an_incoming_call_swaps_the_sides(alice, auth_api):
    make_call(
        alice, status="Completed", type="Incoming", receiver=alice, duration=3600,
        **{"from": "+1 111", "to": "+1 222"},
    )
    row = list_view(auth_api)["data"][0]
    assert row["_duration"] == "1h"
    assert row["activity_type"] == "incoming_call"
    assert row["_caller"]["label"] == "Unknown"
    assert row["_receiver"]["label"] == alice.full_name


@pytest.mark.parametrize(
    "seconds,expected",
    [(0, "0s"), (None, "0s"), (1, "1s"), (60, "1m"), (61, "1m 1s"), (3600, "1h"),
     (3601, "1h 1s"), (3660, "1h 1m"), (3661, "1h 1m 1s")],
)
def test_seconds_to_duration_matches_crm_utils(seconds, expected):
    assert seconds_to_duration(seconds) == expected


def test_the_call_log_document_carries_its_links(auth_api, alice):
    log = make_call(alice, status="Completed", type="Outgoing", **{"from": "1", "to": "2"})
    DynamicLink(
        parenttype="CRM Call Log", parentfield="links", parent=str(log.pk),
        link_doctype="CRM Lead", link_name="CRM-LEAD-2026-00001", idx=1,
    ).save(user=alice)
    response = auth_api.get(at(CALLS, log.pk))
    assert response.status_code == 200
    links = response.json()["message"]["links"]
    assert len(links) == 1
    assert links[0]["link_doctype"] == "CRM Lead"
    assert links[0]["link_name"] == "CRM-LEAD-2026-00001"


# --- test_form_load.py:224 --------------------------------------------------------------------


def _generated() -> dict:
    """The committed file read from disk, not through field_meta, as the old tests do."""
    return json.loads(field_meta._DATA_FILE.read_text(encoding="utf-8"))


def _load(client, doctype):
    return client.get("/api/v1/meta/doctype/", {"doctype": doctype})


def _field_of(doc: dict, fieldname: str) -> dict:
    return next(f for f in doc["fields"] if f["fieldname"] == fieldname)


def test_depends_on_and_the_other_new_field_keys_survive_generation(auth_api):
    """The generator's FIELD_KEYS keep what ``Field.vue`` reads.

    ``crm_call_log.json`` gives ``receiver`` a ``depends_on``; before this it was dropped
    on the floor and the field rendered unconditionally.
    """
    meta = _generated()
    assert meta["CRM Call Log"]["fields"], "CRM Call Log must be in the generated file"

    call_log = _load(auth_api, "CRM Call Log").json()["docs"][0]
    receiver = _field_of(call_log, "receiver")

    assert receiver["depends_on"] == "eval:doc.type == 'Incoming'"
    # and a fetch_from, the other key the side panel acts on
    assert _field_of(_load(auth_api, "CRM Deal").json()["docs"][0], "website")["fetch_from"]


# --- test_integration_isolation.py:106 --------------------------------------------------------


def test_the_shared_telephony_path_works_with_every_flag_off(administrator):
    """The other half of the criterion: "off" must not mean "broken".

    `CRM Call Log` is written by the manual flow regardless of any provider.
    """
    created = not CRMCallLog.objects.filter(pk="CA-isolation").exists()
    log = make_call(
        administrator, id="CA-isolation", telephony_medium="Manual", type="Outgoing", status="Completed"
    )
    assert created is True
    assert log.telephony_medium == "Manual"


# --- test_delete_dialog_links.py:143-226 ------------------------------------------------------
# docs/FINDINGS.md 93: a call log tied to the record only through its ``links`` rows
# (Create Lead from a call log, the telephony handlers) is listed as the call log, as
# ``get_dynamic_linked_docs`` reports a child row as its parent (delete_doc.py:394-420).
# Unlink All does nothing for it: upstream bug 63, reproduced.


@pytest.fixture
def lead(alice):
    """A lead alice owns and made herself, so no assignment notification points at it."""
    row = CRMLead(first_name="ZZ Caller", lead_owner=alice, status=CRMLeadStatus.objects.get(pk="New"))
    row.save(user=alice)
    return row


def _call_log(alice, log_id, **reference):
    return make_call(
        alice, id=log_id, status="Completed", type="Incoming", caller=alice,
        **{"from": "4543234232", "to": "654323456"}, **reference,
    )


def _linked_through_links_row(alice, doctype, name, log_id="CA-f93-links"):
    """What ``CRM Call Log.link_with_reference_doc`` leaves: a ``links`` row and no
    ``reference_docname``."""
    log = _call_log(alice, log_id)
    link_with_reference_doc(log, doctype, name, user=alice)
    return log


def _items(client, base, name):
    return [{"doctype": d, "docname": n} for d, n in linked(client, base, name)]


def test_a_call_log_linked_through_its_links_rows_is_listed_as_the_call_log(api_as, administrator, alice, lead):
    log = _linked_through_links_row(alice, "CRM Lead", lead.pk)
    response = api_as(administrator).get(at(LEADS, lead.pk, "linked-documents/"))
    assert response.status_code == 200, response.content[:300]
    assert response.json()["message"] == [
        {
            "doc": "CRM Call Log",
            "title": "Call from 4543234232 to 654323456",
            "reference_docname": log.pk,
            "reference_doctype": "CRM Call Log",
        }
    ]


def test_a_deals_dialog_lists_a_call_log_linked_through_its_links_rows(api_as, administrator, alice):
    deal = make_deal(alice, deal_owner=alice)
    log = _linked_through_links_row(alice, "CRM Deal", deal.pk)
    assert linked(api_as(administrator), DEALS, deal.pk) == [("CRM Call Log", log.pk)]


def test_a_call_log_with_both_kinds_of_link_is_listed_once(api_as, administrator, alice, lead):
    """``crm/api/doc.py:688`` deduplicates by ``reference_docname``."""
    log = _call_log(alice, "CA-f93-both", reference_doctype="CRM Lead", reference_docname=lead.pk)
    link_with_reference_doc(log, "CRM Lead", lead.pk, user=alice)
    assert linked(api_as(administrator), LEADS, lead.pk) == [("CRM Call Log", log.pk)]


def test_unlink_all_leaves_a_links_row_call_log_listed_and_the_delete_refused(api_as, administrator, alice, lead):
    """Upstream bug 63, reproduced: ``remove_doc_link`` blanks only the reference pair,
    which was already empty, and says nothing."""
    log = _linked_through_links_row(alice, "CRM Lead", lead.pk)
    client = api_as(administrator)
    response = unlink(client, LEADS, lead.pk, _items(client, LEADS, lead.pk), remove_contact=False, delete=False)
    assert response.status_code == 200 and response.json()["message"] == "success"
    assert linked(client, LEADS, lead.pk) == [("CRM Call Log", log.pk)]
    assert DynamicLink.objects.filter(parenttype="CRM Call Log", parent=log.pk, link_name=lead.pk).exists()

    response = client.delete(at(LEADS, lead.pk))
    assert response.status_code == 417, response.content[:300]
    assert response.json()["exc_type"] == "LinkExistsError"
    assert response.json()["message"] == (
        f"Cannot delete or cancel because CRM Lead {lead.pk} is linked with CRM Call Log {log.pk} at Row: 1"
    )
    assert CRMLead.objects.filter(pk=lead.pk).exists()


def test_delete_all_deletes_a_links_row_call_log_and_the_lead_then_deletes(api_as, administrator, alice, lead):
    log = _linked_through_links_row(alice, "CRM Lead", lead.pk)
    client = api_as(administrator)
    response = unlink(client, LEADS, lead.pk, _items(client, LEADS, lead.pk), remove_contact=False, delete=True)
    assert response.status_code == 200
    assert not CRMCallLog.objects.filter(pk=log.pk).exists()
    assert not DynamicLink.objects.filter(parenttype="CRM Call Log", parent=log.pk).exists()
    assert linked(client, LEADS, lead.pk) == []

    response = client.delete(at(LEADS, lead.pk))
    assert response.status_code == 200, response.content[:300]
    assert not CRMLead.objects.filter(pk=lead.pk).exists()


def test_a_logged_call_unlinks_cleanly_and_the_lead_deletes(api_as, administrator, alice, lead):
    """Log a Call fills ``reference_docname`` (``AllModals.vue:98-106``): Unlink All works."""
    log = _call_log(alice, "CA-f93-logged", reference_doctype="CRM Lead", reference_docname=lead.pk)
    client = api_as(administrator)
    assert linked(client, LEADS, lead.pk) == [("CRM Call Log", log.pk)]
    response = unlink(client, LEADS, lead.pk, _items(client, LEADS, lead.pk), remove_contact=False, delete=False)
    assert response.status_code == 200
    assert linked(client, LEADS, lead.pk) == []

    response = client.delete(at(LEADS, lead.pk))
    assert response.status_code == 200, response.content[:300]
    assert CRMCallLog.objects.get(pk=log.pk).reference_docname == ""


def test_bulk_delete_with_linked_docs_deletes_a_links_row_call_log(api_as, administrator, alice, lead):
    """Upstream's ``delete_bulk_docs`` clears each document's dialog list
    (``crm/api/doc.py:815-829``), so the call log goes with ``delete_linked``."""
    log = _linked_through_links_row(alice, "CRM Lead", lead.pk)
    response = api_as(administrator).post(
        f"{LEADS}bulk-delete/", {"items": [lead.pk], "delete_linked": True}, format="json"
    )
    assert response.status_code == 200, response.content[:300]
    assert not CRMLead.objects.filter(pk=lead.pk).exists()
    assert not CRMCallLog.objects.filter(pk=log.pk).exists()


# --- test_delete_link_check.py:74, :82 (the CRM Call Log parameter), :121 ---------------------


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
    """The CRM Call Log kind; CRM Task is act-1's (`test_task_carried.py`), FCRM Note act-2's."""
    assert kind == "CRM Call Log"
    return make_call(
        alice, id="CA-link-check-1", status="Completed", type="Outgoing", caller=alice,
        reference_doctype="CRM Deal", reference_docname=deal.pk,
        **{"from": "+1 111", "to": "+1 222"},
    )


@pytest.mark.parametrize("kind", ["CRM Call Log"])
def test_client_delete_is_refused_while_a_reference_remains(api_as, administrator, alice, deal, kind):
    referrer = _make_referrer(kind, deal, alice)
    response = api_as(administrator).delete(at(DEALS, deal.pk))
    _refusal(response, f"Cannot delete or cancel because CRM Deal {deal.pk} is linked with {kind} {referrer.pk}")
    assert CRMDeal.objects.filter(pk=deal.pk).exists()


@pytest.mark.parametrize("kind", ["CRM Call Log"])
def test_resource_delete_is_refused_while_a_reference_remains(api_as, administrator, alice, deal, kind):
    referrer = _make_referrer(kind, deal, alice)
    response = api_as(administrator).delete(at(DEALS, deal.pk))
    _refusal(response, f"Cannot delete or cancel because CRM Deal {deal.pk} is linked with {kind} {referrer.pk}")
    assert CRMDeal.objects.filter(pk=deal.pk).exists()


def test_a_reference_in_a_child_table_names_the_parent_and_the_row(api_as, administrator, alice, deal):
    """``delete_doc.py:410-419``: a Dynamic Link in a child table is reported as its parent
    document, ``at Row: <idx>``. A call log's ``links`` rows are such a table."""
    log = make_call(
        alice, id="CA-link-check-2", status="Completed", type="Outgoing", caller=alice,
        **{"from": "+1 111", "to": "+1 222"},
    )
    link_with_reference_doc(log, "CRM Deal", deal.pk, user=alice)
    response = api_as(administrator).delete(at(DEALS, deal.pk))
    _refusal(
        response,
        f"Cannot delete or cancel because CRM Deal {deal.pk} is linked with CRM Call Log {log.pk} at Row: 1",
    )


# --- test_phase4_metadata.py:716, :744 (the CRM Call Log parameter) --------------------------


def meta_names(client, route, doctype):
    response = client.get(f"/api/v1/meta/{route}/", {"doctype": doctype})
    assert response.status_code == 200, response.content[:300]
    return [f["fieldname"] for f in response.json()["message"]]


@pytest.mark.parametrize("doctype", ["CRM Call Log"])
def test_every_filterable_field_is_actually_filterable(doctype, auth_api):
    """C7 moved the allowlists off the Django model and onto the DocType JSON: a field in
    the JSON but never a column would be offered in the filter dropdown and then fail when
    used. Every advertised field is exercised against the real query layer (the CRM Call
    Log parameter; the list route answers anything but 200 where the old query raised)."""
    failures = []
    for fieldname in meta_names(auth_api, "filterable-fields", doctype):
        response = auth_api.get(
            CALLS,
            {"fields": json.dumps(["name"]), "filters": json.dumps({fieldname: ["is", "set"]}), "limit_page_length": 1},
        )
        if response.status_code != 200:
            failures.append(f"{fieldname}: {response.json().get('message')}")
    assert not failures, f"{doctype} advertises unfilterable fields: {failures}"


@pytest.mark.parametrize("doctype", ["CRM Call Log"])
def test_every_group_by_field_is_actually_orderable(doctype, auth_api):
    """Same risk on the group-by list, which the UI turns into an ``order_by``."""
    failures = []
    for fieldname in meta_names(auth_api, "group-by-fields", doctype):
        response = auth_api.get(
            CALLS, {"fields": json.dumps(["name"]), "order_by": f"{fieldname} asc", "limit_page_length": 1}
        )
        if response.status_code != 200:
            failures.append(f"{fieldname}: {response.json().get('message')}")
    assert not failures, f"{doctype} advertises ungroupable fields: {failures}"
