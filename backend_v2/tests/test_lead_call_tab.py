"""A call log pointed at a lead shows on that lead's Calls tab: docs/FINDINGS.md 69.

Ported (REBUILD_PLAN S14) from ``backend/tests/test_lead_call_tab.py`` (both); expected answers
unchanged. ``crm/api/activities.py:376-467`` ends with ``parse_call_log`` over every call it
found, and ``CallArea.vue`` reads ``_caller`` and ``_receiver`` straight off each row.

`get_activities` is `GET /api/v1/leads/<name>/activities/`, which ACTIVITIES act-8 builds (spec
§5, §7): until then both cases are skipped, and act-8 lifts the mark.
`frappe.client.set_value` on the call is its record's PATCH. Documents are saved through the
model as their user; the lead status is `sales/0002`'s.
"""

import pytest

from activities.models import CRMCallLog
from sales.models import CRMLead, CRMLeadStatus

pytestmark = [
    pytest.mark.django_db,
    pytest.mark.skip(reason="the timeline route `leads/<name>/activities/` is ACTIVITIES act-8's"),
]


@pytest.fixture
def lead(alice):
    row = CRMLead(first_name="Ada", lead_owner=alice, status=CRMLeadStatus.objects.get(pk="New"))
    row.save(user=alice)
    return row


def calls_tab(client, name):
    """The second of the five buckets ``get_activities`` answers with."""
    response = client.get(f"/api/v1/leads/{name}/activities/")
    assert response.status_code == 200, response.content[:300]
    return response.json()["message"][1]


def test_a_call_pointed_at_a_lead_arrives_parsed(auth_api, alice, lead):
    call = CRMCallLog(
        status="Completed",
        type="Incoming",
        duration=600,
        receiver=alice,
        reference_doctype="CRM Lead",
        reference_docname=lead.name,
        **{"from": "234567765", "to": "123456789"},
    )
    call.save(user=alice)

    rows = calls_tab(auth_api, lead.name)

    assert [row["name"] for row in rows] == [call.name]
    row = rows[0]
    assert row["activity_type"] == "incoming_call"
    assert row["_caller"] == {"label": "Unknown", "image": None}
    assert row["_receiver"]["label"] == alice.full_name
    assert row["_duration"] == "10m"
    assert row["show_recording"] is False


def test_repointing_a_call_in_the_dialog_puts_it_on_the_lead(auth_api, alice, lead):
    """What the call log dialog does on Update: the two reference fields, nothing else."""
    call = CRMCallLog(status="Completed", type="Outgoing", caller=alice, **{"from": "1", "to": "2"})
    call.save(user=alice)
    assert calls_tab(auth_api, lead.name) == []

    response = auth_api.patch(
        f"/api/v1/call-logs/{call.name}/",
        {"reference_doctype": "CRM Lead", "reference_docname": lead.name},
        format="json",
    )
    assert response.status_code == 200, response.content[:300]

    rows = calls_tab(auth_api, lead.name)
    assert [row["name"] for row in rows] == [call.name]
    assert rows[0]["activity_type"] == "outgoing_call"
    assert rows[0]["_caller"]["label"] == alice.full_name
    assert rows[0]["_receiver"] == {"label": "Unknown", "image": None}
