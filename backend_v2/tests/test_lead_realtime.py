"""Subscribing to a lead's realtime events runs the lead's rules (specs/NOTIFICATIONS.md §7,
"what waits for SALES"; specs/SALES.md §4, milestone 4).

Ported from `backend/tests/test_phase6_realtime.py`'s subscribe cases, which made a CRM Lead
(NOTIFICATIONS ported them on a CRM Notification until SALES): a lead the caller may read is
subscribed, someone else's is refused with the same answer as a missing one. Conventions as
`tests/test_realtime_socket.py`.
"""

from __future__ import annotations

import json

import pytest
from channels.db import database_sync_to_async
from channels.routing import URLRouter
from channels.testing import WebsocketCommunicator

pytestmark = pytest.mark.django_db(transaction=True)

RECEIVE_TIMEOUT = 15


def _application():
    from config.routing import websocket_urlpatterns

    return URLRouter(websocket_urlpatterns)


async def _connect(user):
    from accounts.services import issue_tokens

    token = (await database_sync_to_async(issue_tokens)(user))["access"]
    communicator = WebsocketCommunicator(_application(), f"/ws/realtime?token={token}")
    await communicator.connect()
    return communicator


async def _subscribe(communicator, name):
    await communicator.send_to(text_data=json.dumps({"event": "doc_subscribe", "args": ["CRM Lead", name]}))
    return json.loads(await communicator.receive_from(timeout=RECEIVE_TIMEOUT))


@database_sync_to_async
def _lead(owner, administrator):
    from sales.models import CRMLead, CRMLeadStatus

    # A transactional test flushes the rows `sales/0002` wrote; the default status is needed.
    if not CRMLeadStatus.objects.filter(pk="New").exists():
        CRMLeadStatus(lead_status="New", type="Open").save(user=administrator)
    lead = CRMLead(first_name="Realtime", lead_owner=owner)
    lead.save(user=administrator)
    return lead.name


@pytest.mark.asyncio
async def test_subscribing_to_a_readable_lead_succeeds(alice, administrator):
    name = await _lead(alice, administrator)
    communicator = await _connect(alice)
    frame = await _subscribe(communicator, name)
    assert frame == {"event": "doc_subscribed", "message": {"doctype": "CRM Lead", "name": name}}
    await communicator.disconnect()


@pytest.mark.asyncio
async def test_subscribing_to_someone_elses_lead_is_refused(alice, bob, administrator):
    name = await _lead(bob, administrator)
    communicator = await _connect(alice)
    frame = await _subscribe(communicator, name)
    assert frame == {"event": "error", "message": "No permission to subscribe to CRM Lead"}
    missing = await _subscribe(communicator, "CRM-LEAD-NONE")
    assert missing == frame
    await communicator.disconnect()
