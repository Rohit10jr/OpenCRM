"""A comment tells the parent's subscribers (specs/ACTIVITIES.md §3.5; old
`backend/crm_app/async_signals.py:57-120`).


Ported (REBUILD_PLAN S14) from `backend/tests/test_phase6_realtime.py:411` (the comment
payload), expected answer unchanged; the like case `:452` is in `test_timeline.py` (act-8). Conventions as
`tests/test_realtime_socket.py`: a coroutine with `@pytest.mark.asyncio`,
`django_db(transaction=True)` because the consumer's ORM work runs on another connection, the
ORM through `database_sync_to_async`; a transactional test flushes `sales/0002`'s rows, so the
default lead status is written here. The old `session_user(alice)` block is
`save(user=alice)`.

New, no old test: the key of each other type, an edit's `update` action, and that a type
with no key publishes nothing.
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


def _token_for(user) -> str:
    from accounts.services import issue_tokens

    return issue_tokens(user)["access"]


async def _connect(token: str):
    communicator = WebsocketCommunicator(_application(), f"/ws/realtime?token={token}")
    connected, _ = await communicator.connect()
    assert connected
    return communicator, connected


@database_sync_to_async
def _make_lead(alice, administrator):
    from sales.models import CRMLead, CRMLeadStatus

    if not CRMLeadStatus.objects.filter(pk="New").exists():
        CRMLeadStatus(lead_status="New", type="Open").save(user=administrator)
    lead = CRMLead(first_name="Ada", lead_owner=alice)
    lead.save(user=alice)
    return lead


async def _subscribed(alice, lead):
    token = await database_sync_to_async(_token_for)(alice)
    communicator, _ = await _connect(token)
    await communicator.send_to(
        text_data=json.dumps({"event": "doc_subscribe", "args": ["CRM Lead", lead.name]})
    )
    await communicator.receive_from(timeout=RECEIVE_TIMEOUT)  # doc_subscribed
    return communicator


@database_sync_to_async
def _comment(alice, lead, comment_type="Comment", content="Called them"):
    from activities.models import Comment

    comment = Comment(
        comment_type=comment_type, reference_doctype="CRM Lead", reference_name=lead.name, content=content
    )
    comment.save(user=alice)
    return comment


@pytest.mark.asyncio
async def test_a_comment_sends_the_payload_the_frontend_destructures(alice, administrator):
    """The shape `Activities.vue:590` reads: `{doc, key}`, `key == "comments"`."""
    lead = await _make_lead(alice, administrator)
    communicator = await _subscribed(alice, lead)

    comment = await _comment(alice, lead)

    frame = json.loads(await communicator.receive_from(timeout=RECEIVE_TIMEOUT))
    assert frame["event"] == "docinfo_update"
    assert frame["message"]["key"] == "comments"
    assert frame["message"]["action"] == "add"
    assert frame["message"]["doc"]["reference_doctype"] == "CRM Lead"
    assert frame["message"]["doc"]["reference_name"] == lead.name
    assert frame["message"]["doc"]["name"] == str(comment.pk)
    await communicator.disconnect()


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("comment_type", "key"),
    [("Like", "like_logs"), ("Assignment", "assignments"), ("Attachment", "attachments")],
)
async def test_each_activity_type_uses_its_own_docinfo_key(alice, administrator, comment_type, key):
    """New: the old key map (`async_signals.py:60-65`), from `comment.py`."""
    lead = await _make_lead(alice, administrator)
    communicator = await _subscribed(alice, lead)

    await _comment(alice, lead, comment_type=comment_type)

    frame = json.loads(await communicator.receive_from(timeout=RECEIVE_TIMEOUT))
    assert (frame["event"], frame["message"]["key"], frame["message"]["action"]) == ("docinfo_update", key, "add")
    await communicator.disconnect()


@pytest.mark.asyncio
async def test_an_edited_comment_is_an_update(alice, administrator):
    """New: every save publishes, `update` after the insert (`async_signals.py:116-120`)."""
    lead = await _make_lead(alice, administrator)
    comment = await _comment(alice, lead)
    communicator = await _subscribed(alice, lead)

    @database_sync_to_async
    def _edit():
        comment.content = "Called them twice"
        comment.save(user=alice)

    await _edit()
    frame = json.loads(await communicator.receive_from(timeout=RECEIVE_TIMEOUT))
    assert (frame["message"]["key"], frame["message"]["action"]) == ("comments", "update")
    assert frame["message"]["doc"]["name"] == str(comment.pk)
    await communicator.disconnect()


@pytest.mark.asyncio
async def test_a_type_with_no_docinfo_key_publishes_nothing(alice, administrator):
    """New: an `Info` row (or any type outside the map) changes no feed the frontend reads."""
    lead = await _make_lead(alice, administrator)
    communicator = await _subscribed(alice, lead)

    await _comment(alice, lead, comment_type="Info")

    assert await communicator.receive_nothing(timeout=1)
    await communicator.disconnect()


def test_each_event_carries_the_parent_of_its_own_save(alice, administrator, monkeypatch):
    """Codex R-58 F1: the events go out on commit; two saves in one transaction that move the
    comment announce each move as it was, not the row's last state."""
    from django.db import transaction

    from activities.models import Comment
    from core import realtime
    from sales.models import CRMLead, CRMLeadStatus

    if not CRMLeadStatus.objects.filter(pk="New").exists():
        CRMLeadStatus(lead_status="New", type="Open").save(user=administrator)
    first = CRMLead(first_name="First", lead_owner=alice)
    first.save(user=alice)
    second = CRMLead(first_name="Second", lead_owner=alice)
    second.save(user=alice)
    sent = []
    monkeypatch.setattr(realtime, "publish_to_doc", lambda doctype, name, event, **kw: sent.append((doctype, name, kw["message"])))
    with transaction.atomic():
        comment = Comment(content="hi", reference_doctype="CRM Lead", reference_name=first.name)
        comment.save(user=alice)
        comment.reference_name = second.name
        comment.save(user=alice)
        assert sent == [], "nothing before the commit"
    assert [(name, message["doc"]["reference_name"], message["action"]) for _dt, name, message in sent] == [
        (first.name, first.name, "add"),
        (second.name, second.name, "update"),
    ]

