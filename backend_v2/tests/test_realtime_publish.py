"""The publish seam, `core/realtime.py` (specs/NOTIFICATIONS.md section 5).

Ported from `backend/tests/test_phase6_realtime.py:244-266` and `:531-595`, and
`backend/tests/test_phase5_async.py:758-772` (REBUILD_PLAN S14); expected answers
unchanged. `crm_app.realtime` becomes `core.realtime`. The consumer's cases, the
notification's publish and the ASGI switch come with the briefs that build them.
"""

import inspect
import re

from core import realtime


def test_publish_takes_the_message_second_like_frappe():
    """`frappe.publish_realtime(event, message, user=...)`: under an `(event, user,
    message)` order, a payload passed second would be hashed into a group nobody is in,
    and the call would still answer True."""
    for func in (realtime.publish, realtime.apublish):
        names = list(inspect.signature(func).parameters)
        assert names[:3] == ["event", "message", "user"], func.__name__


def test_a_missing_message_is_an_empty_dict_not_null():
    assert realtime._frame("crm_notification", None)["message"] == {}
    assert realtime._frame("docinfo_update", {"key": "comments"})["message"] == {"key": "comments"}


def test_group_names_are_legal_for_channels():
    """Channels refuses a group name beyond ASCII letters, digits, `-`, `_` and `.`, or
    over 100 characters; a real user name and a real doctype break both rules."""
    for name in (
        realtime.user_group("o'brien+crm@example.co.uk"),
        realtime.doc_group("CRM Lead", "CRM-LEAD-2024-00001"),
        realtime.doc_group("CRM Call Log", "a name with spaces/and/slashes"),
    ):
        assert re.fullmatch(r"[-\w.]+", name), name
        assert len(name) < 100


def test_group_names_are_stable_and_distinct():
    assert realtime.user_group("a@example.com") == realtime.user_group("a@example.com")
    assert realtime.user_group("a@example.com") != realtime.user_group("b@example.com")
    assert realtime.doc_group("CRM Lead", "x") != realtime.doc_group("CRM Deal", "x")
    # The separator matters: without it ("CRM Lead", "x") and ("CRM", "Leadx") collide.
    assert realtime.doc_group("CRM Lead", "x") != realtime.doc_group("CRM", "Leadx")


def test_publish_returns_false_and_does_not_raise_without_a_layer(monkeypatch):
    monkeypatch.setattr(realtime, "get_channel_layer", lambda: None)
    assert realtime.publish("crm_notification", user="a@example.com") is False
    assert realtime.publish_to_doc("CRM Lead", "x", "docinfo_update") is False


def test_publishing_is_never_load_bearing(monkeypatch):
    """`test_phase5_async.py:758-772`: with no channel layer, publishing answers False and
    never raises."""
    monkeypatch.setattr(realtime, "get_channel_layer", lambda: None)
    assert realtime.publish("anything", user="nobody@example.com") is False
    assert realtime.publish_to_doc("CRM Lead", "x", "anything") is False


def test_the_flag_stops_publishers_reaching_the_transport(settings):
    """Dropping the route alone would leave every publisher waiting on Redis: the switch
    is checked where the transport is reached."""
    settings.ENABLE_REALTIME = False
    assert realtime.get_channel_layer() is None
    assert realtime.publish("crm_notification", user="a@example.com") is False

    settings.ENABLE_REALTIME = True
    assert realtime.get_channel_layer() is not None


def test_publish_swallows_a_broken_layer(monkeypatch):
    """Redis down must not turn into a 500 on a write."""

    class Broken:
        async def group_send(self, *a, **kw):
            raise RuntimeError("redis is down")

    monkeypatch.setattr(realtime, "get_channel_layer", lambda: Broken())
    assert realtime.publish("crm_notification", user="a@example.com") is False
    assert realtime.publish_to_doc("CRM Lead", "x", "docinfo_update") is False


def test_a_published_event_reaches_the_users_group():
    """New: the frame on the wire, through the in-memory layer of the test settings."""
    from asgiref.sync import async_to_sync
    from channels.layers import get_channel_layer

    layer = get_channel_layer()
    channel = async_to_sync(layer.new_channel)()
    async_to_sync(layer.group_add)(realtime.user_group("a@example.com"), channel)

    assert realtime.publish("crm_notification", user="a@example.com") is True
    frame = async_to_sync(layer.receive)(channel)
    assert frame == {"type": "realtime.event", "event": "crm_notification", "message": {}}
