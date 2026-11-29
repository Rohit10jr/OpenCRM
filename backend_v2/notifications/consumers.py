"""The realtime WebSocket, `ws/realtime?token=<access token>` (specs/NOTIFICATIONS.md
sections 4-5; API_CONTRACT.md section 10).

Ported from `backend/crm_app/consumers.py`. Frappe pushes over socket.io and Channels
speaks raw WebSocket, so the transport differs; above it, the event names, the payloads
and the `on`/`off`/`emit` surface the frontend calls are kept:

    client -> {"event": "doc_subscribe",   "args": ["Contact", "<name>"]}
    client -> {"event": "doc_unsubscribe", "args": ["Contact", "<name>"]}
    client -> {"event": "ping"}
    server -> {"event": "crm_notification", "message": {}}

Two rules are security rules:

- **An unauthenticated connect is closed, never accepted** (code 4001, before accept): an
  accepted anonymous socket could ask to join groups.
- **Joining a document's group runs that doctype resource's list rule and object rule**,
  so realtime is not a way round a refused read. A missing document and an unreadable one
  are refused with the same text.
"""

from __future__ import annotations

import json
import logging
from urllib.parse import parse_qs

from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncWebsocketConsumer

from core import realtime

logger = logging.getLogger(__name__)

#: Private-range close code: "the token is bad, stop retrying", told apart from a network
#: blink by the client (`frontend/src/socket.js`).
CLOSE_UNAUTHENTICATED = 4001


@database_sync_to_async
def _resolve_token(raw_token: str):
    """The access token's active user, or None.

    The class HTTP authenticates with (`REST_FRAMEWORK`), so a token refused there is
    refused here: a refresh token, an expired one, one from before a token-version bump.
    A blacklisted *refresh* token leaves its access tokens working until they expire, as
    on HTTP (`backend/tests/test_phase6_realtime.py:131-144`)."""
    from rest_framework_simplejwt.exceptions import InvalidToken, TokenError

    from accounts.authentication import VersionedJWTAuthentication

    if not raw_token:
        return None
    try:
        auth = VersionedJWTAuthentication()
        validated = auth.get_validated_token(raw_token)
        user = auth.get_user(validated)
    except (InvalidToken, TokenError, KeyError):
        return None
    except Exception:
        # An unexpected failure must still close the socket, never open it.
        logger.warning("realtime: token validation failed", exc_info=True)
        return None
    if user is None or not user.is_active:
        return None
    return user


@database_sync_to_async
def _may_read(doctype: str, name: str, user) -> bool:
    """Whether `user` may read that document now, by its routed resource's list rule and
    object rule. An unknown, unrouted or child-table doctype is refused: a child row has
    no identity of its own on the wire."""
    from core.doctypes import is_child_table, model_for_doctype
    from core.resources import routed_rule_map

    model = model_for_doctype(doctype)
    if model is None or is_child_table(model):
        return False
    viewset = routed_rule_map().get(model)
    if viewset is None:
        return False
    rows = model._default_manager.filter(pk=name)
    rule = viewset.list_rule(user)
    if rule is not None:
        rows = rows.filter(rule)
    document = rows.first()
    if document is None:
        return False
    return viewset.has_object_rule(user, document, "read") is not False


class RealtimeConsumer(AsyncWebsocketConsumer):
    """One connection per browser tab."""

    async def connect(self):
        self.user = await self._authenticate()
        if self.user is None:
            # Closing before accepting refuses the handshake itself: no socket at all.
            await self.close(code=CLOSE_UNAUTHENTICATED)
            return
        self.user_name = self.user.name
        #: The document groups this connection joined, so `disconnect` leaves them and a
        #: repeated `doc_subscribe` joins once.
        self.doc_groups: set[str] = set()
        await self.channel_layer.group_add(realtime.user_group(self.user_name), self.channel_name)
        await self.channel_layer.group_add(realtime.BROADCAST_GROUP, self.channel_name)
        await self.accept()

    async def _authenticate(self):
        """The token rides in the query string: a browser cannot set headers on a
        WebSocket handshake. It therefore reaches access logs, which is why access
        tokens are short-lived and the client reconnects with a fresh one."""
        query = parse_qs(self.scope.get("query_string", b"").decode())
        token = (query.get("token") or [""])[0]
        return await _resolve_token(token)

    async def disconnect(self, code):
        user_name = getattr(self, "user_name", None)
        if not user_name:
            return
        await self.channel_layer.group_discard(realtime.user_group(user_name), self.channel_name)
        await self.channel_layer.group_discard(realtime.BROADCAST_GROUP, self.channel_name)
        for group in list(getattr(self, "doc_groups", ())):
            await self.channel_layer.group_discard(group, self.channel_name)

    # -- client -> server ---------------------------------------------------------------

    async def receive(self, text_data=None, bytes_data=None):
        try:
            payload = json.loads(text_data or "")
        except (TypeError, ValueError):
            return await self._error("Malformed message")
        if not isinstance(payload, dict):
            return await self._error("Malformed message")

        event = payload.get("event")
        args = payload.get("args") or []
        if not isinstance(args, list):
            return await self._error("Malformed message")

        if event == "doc_subscribe":
            return await self._doc_subscribe(args)
        if event == "doc_unsubscribe":
            return await self._doc_unsubscribe(args)
        if event == "ping":
            return await self.send(json.dumps({"event": "pong"}))
        # Ignored, not fatal: the frontend may be newer than the backend.
        logger.debug("realtime: ignoring client event %r", event)

    async def _doc_subscribe(self, args):
        if len(args) < 2:
            return await self._error("doc_subscribe needs a doctype and a name")
        doctype, name = str(args[0]), str(args[1])

        if not await _may_read(doctype, name, self.user):
            # The same text for "no permission" and "does not exist": not an existence
            # oracle for records the user cannot see.
            return await self._error(f"No permission to subscribe to {doctype}")

        group = realtime.doc_group(doctype, name)
        if group not in self.doc_groups:
            await self.channel_layer.group_add(group, self.channel_name)
            self.doc_groups.add(group)
        await self.send(
            json.dumps({"event": "doc_subscribed", "message": {"doctype": doctype, "name": name}})
        )

    async def _doc_unsubscribe(self, args):
        if len(args) < 2:
            return await self._error("doc_unsubscribe needs a doctype and a name")
        doctype, name = str(args[0]), str(args[1])
        group = realtime.doc_group(doctype, name)
        if group in self.doc_groups:
            await self.channel_layer.group_discard(group, self.channel_name)
            self.doc_groups.discard(group)
        # Acknowledged whether or not the client was subscribed, with no permission
        # check: leaving a group you are not in changes nothing and tells nothing.
        await self.send(
            json.dumps({"event": "doc_unsubscribed", "message": {"doctype": doctype, "name": name}})
        )

    async def _error(self, text: str):
        await self.send(json.dumps({"event": "error", "message": text}))

    # -- server -> client ---------------------------------------------------------------

    async def realtime_event(self, message):
        """The fan-out handler: `core.realtime` sends `{"type": "realtime.event"}`."""
        await self.send(json.dumps({"event": message["event"], "message": message.get("message")}))
