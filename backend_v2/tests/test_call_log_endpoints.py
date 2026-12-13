"""The call-log actions `details/` and `create-lead/` (specs/ACTIVITIES.md §3.7, act-3).

Ported (REBUILD_PLAN S14) from ``backend/tests/test_call_log_endpoints.py`` (all ten,
`:42-173`); expected answers unchanged. The old method paths become the call's actions:
`get_call_log` is `GET call-logs/<name>/details/`, `create_lead_from_call_log` is
`POST call-logs/<name>/create-lead/` with `lead_details` in the body (`call_log` moves into the
URL). Documents are saved through the model as their user; the old autouse lead-status
fixture is gone because `sales/0002` writes the statuses.
"""

from urllib.parse import quote

import pytest

from activities.call_logs import link_with_reference_doc
from activities.models import CRMCallLog, CRMTask, FCRMNote
from contacts.models import DynamicLink
from sales.models import CRMLead

pytestmark = pytest.mark.django_db

CALLS = "/api/v1/call-logs/"


def details(client, name):
    return client.get(f"{CALLS}{quote(str(name))}/details/")


def create_lead(client, name, payload=None):
    return client.post(f"{CALLS}{quote(str(name))}/create-lead/", payload or {}, format="json")


def make(model, user, **fields):
    row = model(**fields)
    row.save(user=user)
    return row


@pytest.fixture
def log(alice):
    # A fixed, provider-like id. Left blank, the save draws 12 random hex characters, and
    # about one run in a hundred they read as a JSON number ("123456789012",
    # "12e456789012"): create-lead then parses the name into a number and refuses it, as
    # upstream's frappe.parse_json does.
    return make(
        CRMCallLog, alice,
        id="CA-test-call-1",
        status="Completed", type="Outgoing", caller=alice, duration=65,
        recording_url="https://rec.test/1.mp3", **{"from": "+1 111", "to": "+1 222"},
    )


def test_get_call_log_parses_the_call_and_collects_its_notes_tasks_and_record(auth_api, alice, log):
    lead = make(CRMLead, alice, first_name="ZZ Caller", lead_owner=alice)
    own_note = make(FCRMNote, alice, title="ZZ Own", content="<p>own</p>")
    linked_note = make(FCRMNote, alice, title="ZZ Linked", content="<p>linked</p>")
    task = make(CRMTask, alice, title="ZZ Follow up", status="Todo", priority="Medium")
    CRMCallLog.objects.filter(pk=log.pk).update(
        note=own_note, reference_doctype="CRM Lead", reference_docname=lead.name
    )
    log.refresh_from_db()
    link_with_reference_doc(log, "FCRM Note", linked_note.pk, user=alice)
    link_with_reference_doc(log, "CRM Task", task.pk, user=alice)

    response = details(auth_api, log.pk)

    assert response.status_code == 200, response.content[:300]
    data = response.json()["message"]
    assert data["name"] == log.pk
    assert data["_duration"] == "1m 5s"
    assert data["activity_type"] == "outgoing_call"
    assert data["_caller"]["label"] == alice.full_name
    assert data["_lead"] == lead.name and "_deal" not in data
    assert [n["title"] for n in data["_notes"]] == ["ZZ Own", "ZZ Linked"]
    assert [t["title"] for t in data["_tasks"]] == ["ZZ Follow up"]
    # PE-82: the old path, which nothing served, is now the recording route's.
    assert data["recording_url_path"] == f"/private/files/call-recordings/{log.pk}/"


def test_get_call_log_takes_the_deal_from_a_link(auth_api, alice, log):
    link_with_reference_doc(log, "CRM Deal", "CRM-DEAL-2026-00001", user=alice)
    data = details(auth_api, log.pk).json()["message"]
    assert data["_deal"] == "CRM-DEAL-2026-00001"
    assert data["_notes"] == [] and data["_tasks"] == []


def test_a_linked_lead_wins_over_the_reference(auth_api, alice, log):
    """crm_call_log.py:219-241: the reference sets _lead first, the links loop after it,
    so a lead linked later overwrites the one referenced."""
    referenced = make(CRMLead, alice, first_name="ZZ Referenced", lead_owner=alice)
    linked = make(CRMLead, alice, first_name="ZZ Linked", lead_owner=alice)
    CRMCallLog.objects.filter(pk=log.pk).update(reference_doctype="CRM Lead", reference_docname=referenced.name)
    log.refresh_from_db()
    link_with_reference_doc(log, "CRM Lead", linked.name, user=alice)
    data = details(auth_api, log.pk).json()["message"]
    assert data["_lead"] == linked.name


def test_an_incoming_call_is_parsed_from_the_receivers_side(auth_api, alice):
    incoming = make(
        CRMCallLog, alice,
        status="Completed", type="Incoming", receiver=alice, duration=5, **{"from": "+1 333", "to": "+1 222"}
    )
    data = details(auth_api, incoming.pk).json()["message"]
    assert data["activity_type"] == "incoming_call"
    assert data["_receiver"]["label"] == alice.full_name
    assert data["_duration"] == "5s"
    assert data["show_recording"] is False and "recording_url_path" not in data


def test_any_sales_user_may_open_a_call(api_as, bob, log):
    """CRM Call Log carries no row rule, here or upstream: every Sales User reads and
    writes every call, so the read check on ``details/`` is a formality (PE-55 asks only
    for the CRM role, which bob has)."""
    assert details(api_as(bob), log.pk).status_code == 200


# --- create-lead ---------------------------------------------------------------------------


def test_a_lead_is_created_from_the_call_and_linked_to_it(auth_api, alice, log):
    response = create_lead(auth_api, log.pk, {"lead_details": {"last_name": "Unknown", "not_a_field": "x"}})
    assert response.status_code == 200, response.content[:300]
    lead = CRMLead.objects.get(pk=response.json()["message"])
    assert lead.lead_owner_id == alice.name
    assert lead.mobile_no == "+1 111"
    assert lead.first_name == "Lead from call +1 111"
    assert lead.last_name == "Unknown"
    assert DynamicLink.objects.filter(
        parenttype="CRM Call Log", parent=str(log.pk), link_doctype="CRM Lead", link_name=lead.pk
    ).exists()


def test_the_call_may_arrive_as_its_own_record(auth_api, alice, log):
    """CallLogDetailModal.vue sent the call it holds, not its name. The name is now the
    URL's; the record the modal still sends in the body is a surplus input, ignored."""
    response = create_lead(auth_api, log.pk, {"call_log": {"name": log.pk, "type": "Outgoing"}})
    assert response.status_code == 200, response.content[:300]
    assert CRMLead.objects.filter(pk=response.json()["message"]).exists()


def test_the_given_details_win_over_the_defaults(auth_api, alice, bob, log):
    response = create_lead(
        auth_api, log.pk,
        {"lead_details": {"first_name": "ZZ Named", "mobile_no": "+1 999", "lead_owner": bob.name}},
    )
    lead = CRMLead.objects.get(pk=response.json()["message"])
    assert (lead.first_name, lead.mobile_no, lead.lead_owner_id) == ("ZZ Named", "+1 999", bob.name)


def test_refusals_use_upstreams_words(auth_api, api_as, bob, log):
    # An empty `call_log` cannot be put in a URL; `null` is the name the old parse read as
    # none, the same branch.
    response = create_lead(auth_api, "null")
    assert response.status_code == 417
    assert response.json()["message"] == "A valid call log is required."

    response = create_lead(auth_api, log.pk, {"lead_details": ["x"]})
    assert response.status_code == 417
    assert response.json()["message"] == "Invalid lead details supplied."

    response = create_lead(auth_api, "ZZ-NO-SUCH-CALL")
    assert response.status_code == 404, "frappe.get_doc runs before the permission check"
    assert response.json()["exc_type"] == "DoesNotExistError"


def test_only_the_leads_own_fields_are_taken_from_the_details(auth_api, alice, log):
    """``meta.fields`` upstream: name, owner and the other standard fields are not among
    them, so a caller cannot pick the lead's name or hand it to someone else."""
    response = create_lead(
        auth_api, log.pk,
        {"lead_details": {"name": "ZZ-PICKED", "owner": "bob@example.com", "creation": "2001-01-01", "idx": 9}},
    )
    assert response.status_code == 200, response.content[:300]
    lead = CRMLead.objects.get(pk=response.json()["message"])
    assert lead.name != "ZZ-PICKED" and lead.name.startswith("CRM-LEAD-")
    assert lead.owner_id == alice.name
    assert lead.idx == 0
