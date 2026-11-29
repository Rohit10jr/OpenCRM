"""The realtime WebSocket (`notifications/consumers.py`, `config/routing.py`, `config/asgi.py`).

Ported from `backend/tests/test_phase6_realtime.py:105-171,275-406,611-621` and
`backend/tests/test_token_version.py:252-270` (REBUILD_PLAN S14); expected answers
unchanged. The in-memory channel layer and `WebsocketCommunicator` put publisher and
consumer in one process.

One fixture is changed, not an expectation: the subscribe cases made a CRM Lead (SALES).
They subscribe to a CRM Notification instead, the routed record this unit has whose
reader is one user. A Sales User reads every Contact (PE-29), so a CONTACTS record
cannot be "readable by Alice, not by Bob". SALES adds the lead cases back.

Conventions: a socket test is a coroutine with `@pytest.mark.asyncio` (`asyncio_mode =
strict` makes a missing marker an error), uses `django_db(transaction=True)` because the
consumer's ORM work runs on another connection, and reaches the ORM through
`database_sync_to_async`.
"""

from __future__ import annotations

import json

import pytest
from channels.db import database_sync_to_async
from channels.testing import WebsocketCommunicator

from core import realtime

pytestmark = pytest.mark.django_db(transaction=True)

#: The old suite's wait for a frame (KNOWN_ISSUES §1: a bare 5 timed out under full-suite
#: load on this machine).
RECEIVE_TIMEOUT = 15


def _application():
    """The WebSocket half of the ASGI app, as `config/asgi.py` builds it."""
    from channels.routing import URLRouter

    from config.routing import websocket_urlpatterns

    return URLRouter(websocket_urlpatterns)


def _token_for(user) -> str:
    from accounts.services import issue_tokens

    return issue_tokens(user)["access"]


async def _connect(token: str | None):
    path = "/ws/realtime" + (f"?token={token}" if token else "")
    communicator = WebsocketCommunicator(_application(), path)
    connected, _ = await communicator.connect()
    return communicator, connected


async def _send(communicator, event, *args):
    await communicator.send_to(text_data=json.dumps({"event": event, "args": list(args)}))
    return json.loads(await communicator.receive_from(timeout=RECEIVE_TIMEOUT))


@database_sync_to_async
def _make_notification(to_user, administrator):
    from notifications.models import CRMNotification

    notification = CRMNotification(type="Mention", to_user=to_user, notification_text="You were mentioned")
    notification.save(user=administrator)
    return notification


# --- authentication: refuse, never fall back to anonymous ---------------------------------


@pytest.mark.asyncio
async def test_a_connect_without_a_token_is_rejected():
    communicator, connected = await _connect(None)
    assert connected is False
    await communicator.disconnect()


@pytest.mark.asyncio
async def test_a_connect_with_a_garbage_token_is_rejected():
    communicator, connected = await _connect("not-a-jwt")
    assert connected is False
    await communicator.disconnect()


@pytest.mark.asyncio
async def test_a_connect_with_a_refresh_token_is_rejected(alice):
    """A refresh token is not an access token; accepting one would make the short access
    lifetime meaningless for the socket."""
    from accounts.services import issue_tokens

    refresh = (await database_sync_to_async(issue_tokens)(alice))["refresh"]
    communicator, connected = await _connect(refresh)
    assert connected is False
    await communicator.disconnect()


@pytest.mark.asyncio
async def test_a_blacklisted_token_is_rejected(alice):
    """The old name is kept; what it asserts is the window. SimpleJWT blacklists refresh
    tokens only, so an access token already issued still connects until it expires."""
    from rest_framework_simplejwt.tokens import RefreshToken

    from accounts.services import issue_tokens

    tokens = await database_sync_to_async(issue_tokens)(alice)
    await database_sync_to_async(lambda: RefreshToken(tokens["refresh"]).blacklist())()

    communicator, connected = await _connect(tokens["access"])
    assert connected is True
    await communicator.disconnect()


@pytest.mark.asyncio
async def test_a_valid_token_connects(alice):
    token = await database_sync_to_async(_token_for)(alice)
    communicator, connected = await _connect(token)
    assert connected is True
    await communicator.disconnect()


@pytest.mark.asyncio
async def test_a_disabled_users_token_is_rejected(alice):
    """Deactivating an account must not leave a live socket usable."""
    from accounts.models import User

    token = await database_sync_to_async(_token_for)(alice)
    await database_sync_to_async(lambda: User.objects.filter(pk=alice.pk).update(enabled=False))()

    communicator, connected = await _connect(token)
    assert connected is False
    await communicator.disconnect()


@pytest.mark.asyncio
async def test_a_websocket_connect_with_a_stale_token_is_refused(alice):
    """`test_token_version.py:252-270`: a token-version bump closes the socket as it
    closes HTTP."""
    from accounts.authentication import bump_token_version

    token = await database_sync_to_async(_token_for)(alice)
    await database_sync_to_async(bump_token_version)(alice)

    communicator, connected = await _connect(token)
    assert connected is False
    await communicator.disconnect()


# --- subscribe: joining a document's group runs its resource's rules ----------------------


@pytest.mark.asyncio
async def test_subscribing_to_a_readable_document_succeeds(alice, administrator):
    notification = await _make_notification(alice, administrator)
    communicator, _ = await _connect(await database_sync_to_async(_token_for)(alice))

    frame = await _send(communicator, "doc_subscribe", "CRM Notification", notification.name)
    assert frame == {
        "event": "doc_subscribed",
        "message": {"doctype": "CRM Notification", "name": notification.name},
    }
    await communicator.disconnect()


@pytest.mark.asyncio
async def test_subscribing_to_someone_elses_document_is_refused(alice, bob, administrator):
    """Without this check realtime is a way round a refused read."""
    notification = await _make_notification(bob, administrator)
    communicator, _ = await _connect(await database_sync_to_async(_token_for)(alice))

    frame = await _send(communicator, "doc_subscribe", "CRM Notification", notification.name)
    assert frame == {"event": "error", "message": "No permission to subscribe to CRM Notification"}
    await communicator.disconnect()


@pytest.mark.asyncio
async def test_a_refused_subscribe_really_does_not_join_the_group(alice, bob, administrator):
    """Not being in the group is the guarantee, not the error message."""
    notification = await _make_notification(bob, administrator)
    communicator, _ = await _connect(await database_sync_to_async(_token_for)(alice))

    await _send(communicator, "doc_subscribe", "CRM Notification", notification.name)
    await realtime.apublish_to_doc("CRM Notification", notification.name, "docinfo_update")
    assert await communicator.receive_nothing(timeout=1)
    await communicator.disconnect()


@pytest.mark.asyncio
async def test_a_permitted_subscriber_does_receive_document_events(alice, administrator):
    notification = await _make_notification(alice, administrator)
    communicator, _ = await _connect(await database_sync_to_async(_token_for)(alice))

    await _send(communicator, "doc_subscribe", "CRM Notification", notification.name)
    await realtime.apublish_to_doc("CRM Notification", notification.name, "docinfo_update")
    frame = json.loads(await communicator.receive_from(timeout=RECEIVE_TIMEOUT))
    assert frame == {"event": "docinfo_update", "message": {}}
    await communicator.disconnect()


@pytest.mark.asyncio
async def test_subscribing_to_a_missing_document_is_refused_the_same_way(alice):
    """"No permission" and "does not exist" must look alike, or the socket is an
    existence oracle; an unknown doctype and a child table answer the same."""
    communicator, _ = await _connect(await database_sync_to_async(_token_for)(alice))

    for args in (
        ("CRM Notification", "no-such-notification"),
        ("No Such DocType", "x"),
        ("Contact Email", "x"),
    ):
        frame = await _send(communicator, "doc_subscribe", *args)
        assert frame == {"event": "error", "message": f"No permission to subscribe to {args[0]}"}
    await communicator.disconnect()


@pytest.mark.asyncio
async def test_unsubscribing_stops_delivery(alice, administrator):
    notification = await _make_notification(alice, administrator)
    communicator, _ = await _connect(await database_sync_to_async(_token_for)(alice))

    await _send(communicator, "doc_subscribe", "CRM Notification", notification.name)
    # Wait for the acknowledgement: `send_to` does not, and the publish would race it.
    frame = await _send(communicator, "doc_unsubscribe", "CRM Notification", notification.name)
    assert frame["event"] == "doc_unsubscribed"

    await realtime.apublish_to_doc("CRM Notification", notification.name, "docinfo_update")
    assert await communicator.receive_nothing(timeout=1)
    await communicator.disconnect()


# --- the protocol forgives a newer frontend ---------------------------------------------


@pytest.mark.asyncio
async def test_a_malformed_message_does_not_drop_the_socket(alice):
    communicator, _ = await _connect(await database_sync_to_async(_token_for)(alice))

    await communicator.send_to(text_data="}{ not json")
    frame = json.loads(await communicator.receive_from(timeout=RECEIVE_TIMEOUT))
    assert frame == {"event": "error", "message": "Malformed message"}

    frame = await _send(communicator, "ping")
    assert frame == {"event": "pong"}
    await communicator.disconnect()


@pytest.mark.asyncio
async def test_an_unknown_client_event_is_ignored_not_fatal(alice):
    communicator, _ = await _connect(await database_sync_to_async(_token_for)(alice))

    await communicator.send_to(text_data=json.dumps({"event": "invented_in_2027"}))
    assert await communicator.receive_nothing(timeout=1)

    frame = await _send(communicator, "ping")
    assert frame["event"] == "pong"
    await communicator.disconnect()


@pytest.mark.asyncio
async def test_a_broadcast_reaches_every_connected_user(alice, bob):
    """New: the broadcast group every socket joins."""
    first, _ = await _connect(await database_sync_to_async(_token_for)(alice))
    second, _ = await _connect(await database_sync_to_async(_token_for)(bob))

    await realtime.apublish("crm_customer_created")
    for communicator in (first, second):
        frame = json.loads(await communicator.receive_from(timeout=RECEIVE_TIMEOUT))
        assert frame == {"event": "crm_customer_created", "message": {}}
        await communicator.disconnect()


# --- the switch -----------------------------------------------------------------------------


def test_the_asgi_application_drops_the_websocket_route_when_realtime_is_off(settings):
    """`config/asgi.py`: with the flag off there is no WebSocket route to reach."""
    from channels.routing import ProtocolTypeRouter

    import config.asgi as asgi

    settings.ENABLE_REALTIME = False
    assert not isinstance(asgi._build_application(), ProtocolTypeRouter)

    settings.ENABLE_REALTIME = True
    assert isinstance(asgi._build_application(), ProtocolTypeRouter)
