"""The realtime publish seam, `frappe.publish_realtime`'s counterpart.

Ported whole from `backend/crm_app/realtime.py` (specs/NOTIFICATIONS.md section 5). Every
app publishes through it, hence `core`.

**Publishing is never load-bearing.** No channel layer, `ENABLE_REALTIME` off, Redis
down, a broken layer: the event is dropped and logged, and the call answers False. None
of it raises. A caller that branched on the answer to decide whether a write happened
would make realtime a correctness dependency.

Group names come only from `user_group` / `doc_group`: the publisher and the consumer must
agree, and a mismatch is silence, not an error.
"""

from __future__ import annotations

import hashlib
import logging

logger = logging.getLogger(__name__)

#: The message type the consumer handles: Channels turns `{"type": "realtime.event"}` into
#: a call to `RealtimeConsumer.realtime_event`.
MESSAGE_TYPE = "realtime.event"

#: Everyone connected.
BROADCAST_GROUP = "crm_broadcast"


def user_group(user: str) -> str:
    """`user_<email hash>`. Hashed because Channels group names allow only ASCII
    letters, digits, hyphens, underscores and periods, up to 100 characters, and a user's
    name may hold anything an email address does."""
    return "user_" + hashlib.sha256(user.encode("utf-8")).hexdigest()[:32]


def doc_group(doctype: str, name: str) -> str:
    """`doc_<doctype>_<name>`, hashed for the same reason: every doctype name holds a
    space, and document names hold spaces and slashes."""
    digest = hashlib.sha256(f"{doctype}\x00{name}".encode("utf-8")).hexdigest()[:32]
    return "doc_" + digest


def get_channel_layer():
    """The configured layer, or None when realtime is off or the layer is misconfigured.

    `ENABLE_REALTIME` is checked here, where the transport is reached, not only in
    `config/asgi.py`: dropping the route alone would leave every publisher opening a Redis
    connection and timing out on it."""
    from django.conf import settings

    if not getattr(settings, "ENABLE_REALTIME", True):
        return None
    try:
        from channels.layers import get_channel_layer as _get
    except ImportError:  # pragma: no cover - channels is in requirements.txt
        return None
    try:
        return _get()
    except Exception:  # pragma: no cover - malformed CHANNEL_LAYERS
        logger.warning("realtime: channel layer misconfigured", exc_info=True)
        return None


def publish(event: str, message=None, user: str | None = None) -> bool:
    """Publish `event` to `user`'s open tabs if given, otherwise to everyone.

    The order is `frappe.publish_realtime(event, message, user=...)`'s, so a payload
    passed second never lands in `user`. True means the event was handed to the channel
    layer, not that a client received it; nobody may depend on either. Safe from a Celery
    worker, a model save or a request: it uses the synchronous entry point."""
    layer = get_channel_layer()
    if layer is None:
        logger.debug("realtime: %s dropped, no channel layer", event)
        return False

    group = user_group(user) if user else BROADCAST_GROUP
    try:
        from asgiref.sync import async_to_sync

        async_to_sync(layer.group_send)(group, _frame(event, message))
    except Exception:
        # Redis down, an event loop already running, a misbehaving layer: all the same to
        # a caller who only wants a list to refresh sooner.
        logger.warning("realtime: %s could not be published", event, exc_info=True)
        return False
    return True


def publish_to_doc(doctype: str, name: str, event: str, message=None) -> bool:
    """Publish to everyone with that document open and subscribed: upstream's
    `frappe.publish_realtime(..., doctype=..., docname=...)`, the shape `docinfo_update`
    uses. `whatsapp_message` is broadcast with its reference in the body instead."""
    layer = get_channel_layer()
    if layer is None:
        return False
    try:
        from asgiref.sync import async_to_sync

        async_to_sync(layer.group_send)(doc_group(doctype, name), _frame(event, message))
    except Exception:
        logger.warning("realtime: %s could not be published", event, exc_info=True)
        return False
    return True


def _frame(event: str, message) -> dict:
    """The channel-layer message. A missing payload is `{}`, never None: that is what
    `frappe.publish_realtime` sends, and frontend handlers destructure it."""
    return {"type": MESSAGE_TYPE, "event": event, "message": {} if message is None else message}


async def _asend(group: str, event: str, message) -> bool:
    layer = get_channel_layer()
    if layer is None:
        return False
    try:
        await layer.group_send(group, _frame(event, message))
    except Exception:
        logger.warning("realtime: %s could not be published", event, exc_info=True)
        return False
    return True


async def apublish(event: str, message=None, user: str | None = None) -> bool:
    """`publish` from inside a coroutine: `async_to_sync` raises in a running loop."""
    return await _asend(user_group(user) if user else BROADCAST_GROUP, event, message)


async def apublish_to_doc(doctype: str, name: str, event: str, message=None) -> bool:
    """`publish_to_doc` from inside a coroutine."""
    return await _asend(doc_group(doctype, name), event, message)
