"""A notification's `crm_notification` event (specs/NOTIFICATIONS.md section 5).

Ported from `backend/tests/test_phase6_realtime.py:178-218,598-608` (REBUILD_PLAN S14);
expected answers unchanged. The Celery case (`:221`) is INTEGRATIONS' (the ERPNext task).

New, no old test: the event is published before the transaction commits (parity; on-commit
is parked for the owner, temp DECISIONS 77), and mark-as-read publishes once per row.
"""

from __future__ import annotations

import json

import pytest
from channels.db import database_sync_to_async
from channels.testing import WebsocketCommunicator

from core import realtime
from notifications.models import CRMNotification

RECEIVE_TIMEOUT = 15


def _application():
    from channels.routing import URLRouter

    from config.routing import websocket_urlpatterns

    return URLRouter(websocket_urlpatterns)


async def _connect_as(user):
    from accounts.services import issue_tokens

    token = (await database_sync_to_async(issue_tokens)(user))["access"]
    communicator = WebsocketCommunicator(_application(), f"/ws/realtime?token={token}")
    connected, _ = await communicator.connect()
    assert connected
    return communicator


@database_sync_to_async
def _make_notification(to_user, administrator):
    notification = CRMNotification(type="Mention", to_user=to_user, notification_text="You were mentioned")
    notification.save(user=administrator)
    return notification


@pytest.mark.django_db(transaction=True)
@pytest.mark.asyncio
async def test_a_notification_reaches_its_recipient(alice, administrator):
    communicator = await _connect_as(alice)
    await _make_notification(alice, administrator)
    frame = json.loads(await communicator.receive_from(timeout=RECEIVE_TIMEOUT))
    assert frame["event"] == "crm_notification"
    await communicator.disconnect()


@pytest.mark.django_db(transaction=True)
@pytest.mark.asyncio
async def test_a_notification_does_not_reach_anybody_else(alice, bob, administrator):
    """Only the recipient: a per-user group that is not per-user fails silently."""
    communicator = await _connect_as(bob)
    await _make_notification(alice, administrator)
    assert await communicator.receive_nothing(timeout=1)
    await communicator.disconnect()


@pytest.mark.django_db(transaction=True)
@pytest.mark.asyncio
async def test_the_event_name_and_payload_match_upstream(alice, administrator):
    """`crm_notification.py:32` publishes with no body; the bell's handler takes no
    argument and refetches (`Notifications.vue:132`). `{}`, never `null`."""
    communicator = await _connect_as(alice)
    await _make_notification(alice, administrator)
    frame = json.loads(await communicator.receive_from(timeout=RECEIVE_TIMEOUT))
    assert frame == {"event": "crm_notification", "message": {}}
    await communicator.disconnect()


@pytest.mark.django_db
def test_creating_a_notification_still_works_with_realtime_off(alice, administrator, monkeypatch):
    """The write is what matters; the event is a courtesy."""
    monkeypatch.setattr(realtime, "get_channel_layer", lambda: None)
    notification = CRMNotification(type="Mention", to_user=alice, notification_text="Still saved")
    notification.save(user=administrator)
    assert CRMNotification.objects.filter(pk=notification.pk).exists()


@pytest.fixture
def published(monkeypatch):
    calls = []
    monkeypatch.setattr(
        realtime, "publish", lambda event, message=None, user=None: calls.append((event, user)) or True
    )
    return calls


@pytest.mark.django_db
def test_the_event_is_published_before_the_transaction_commits(alice, administrator, published):
    """Parity with the old backend and upstream (`after_commit=False`): a save that is
    rolled back has still published. Parked for the owner: on commit (DECISIONS 77)."""
    from django.db import transaction

    with pytest.raises(RuntimeError):
        with transaction.atomic():
            CRMNotification(type="Mention", to_user=alice).save(user=administrator)
            assert published == [("crm_notification", alice.name)]
            raise RuntimeError("rolled back")
    assert not CRMNotification.objects.exists()
    assert published == [("crm_notification", alice.name)]


@pytest.mark.django_db
def test_mark_as_read_publishes_once_for_each_row(api_as, alice, administrator, published):
    """Saved row by row, as the old `mark_as_read`, so each row publishes."""
    for _ in range(2):
        CRMNotification(type="Mention", to_user=alice).save(user=administrator)
    published.clear()
    response = api_as(alice).post("/api/v1/notifications/mark-as-read/", {}, format="json")
    assert response.status_code == 200
    assert published == [("crm_notification", alice.name)] * 2
