"""The timeline, comments and likes (specs/ACTIVITIES.md §3.7, §4, §6 act-8 rows; act-8).

Ported (REBUILD_PLAN S14) from `backend/tests/`, expected answers unchanged:

- `test_phase3_endpoints.py:556`, `:569`, `:576` (`get_activities`), `:582`, `:601`
  (`add_comment`), `:905` (`get_linked_calls`), `:1334`, `:1348` (`toggle_like`). The rest of
  `:556-783` is act-7's (`:701`, in `test_delete_attachment.py`) and act-10's (assignments);
- `test_versions.py:188`, and `:203` (the `added` variant: it calls the same
  `_field_change_activities`, and nothing ported it; spec §6 named only `:188`);
- `test_version_retention.py:79` (`:65` is ported with FOUNDATION,
  `core/tests/test_version_retention.py`);
- `test_unrouted_doctypes.py:61`; `test_contact_rules.py:183`; `test_attachment_access.py:245`;
- `test_phase6_realtime.py:452` (a `Like` comment's own docinfo key).

The old method paths become routes: `get_activities` is `GET leads/<name>/activities/` or
`GET deals/<name>/activities/`; `add_comment` is `POST <resource>/<name>/comments/`, the
reference doctype and name in the URL; `toggle_like` is `POST <resource>/<name>/toggle-like/`.
The old `session_user` blocks are `save(user=...)`; the lead and deal statuses are
`sales/0002`'s ("New", "Qualification"), where the old tests created their own.

The cases with no old test are in `test_timeline_cases.py`; the protection matrix is
`test_timeline_routes.py`.
"""

import datetime
import json
from urllib.parse import quote

import pytest
from django.utils import timezone

from activities.models import Comment, CRMCallLog, FCRMNote
from activities.timeline import (
    _field_change_activities,
    get_linked_calls,
)
from contacts.models import DynamicLink
from core.models import Version
from core.tasks import clear_old_versions
from core.versions import versions_for
from sales.models import CRMDeal, CRMDealStatus, CRMLead, CRMLeadStatus

pytestmark = pytest.mark.django_db

LEADS = "/api/v1/leads/"
DEALS = "/api/v1/deals/"
CHANGE_TYPES = ("changed", "added", "removed")


def at(base, name, action):
    return f"{base}{quote(str(name))}/{action}/"


def _lead(owner, saver=None, **fields):
    lead = CRMLead(status=CRMLeadStatus.objects.get(pk="New"), lead_owner=owner, **{"first_name": "Ada", **fields})
    lead.save(user=saver or owner)
    return lead


def _deal(owner, saver=None, **fields):
    deal = CRMDeal(status=CRMDealStatus.objects.get(pk="Qualification"), deal_owner=owner, **fields)
    deal.save(user=saver or owner)
    return deal


@pytest.fixture
def lead_fixture(alice):
    """`test_phase3_endpoints.py:426-433`: alice's own lead."""
    return _lead(alice)


@pytest.fixture
def deal(alice):
    """`test_versions.py:33-37`."""
    return _deal(alice, deal_value=50000)


@pytest.fixture
def media(settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path
    return tmp_path


def _activities(client, base, name):
    response = client.get(at(base, name, "activities"))
    assert response.status_code == 200, response.content[:300]
    return response.json()["message"]


def _comment(client, base, name, content, **extra):
    return client.post(at(base, name, "comments"), {"content": content, **extra}, format="json")


def _like(client, base, name, add):
    return client.post(at(base, name, "toggle-like"), {"add": add}, format="json")


# --- ported: get_activities ----------------------------------------------------------------


def test_get_activities_denies_an_invisible_lead(auth_api, bob, administrator):
    """alice must not read bob's lead's timeline."""
    lead = _lead(bob, saver=administrator, first_name="Bobs")

    response = auth_api.get(at(LEADS, lead.name, "activities"))
    assert response.status_code == 403
    assert response.json()["exc_type"] == "PermissionError"


def test_get_activities_allows_your_own_lead(auth_api, lead_fixture):
    response = auth_api.get(at(LEADS, lead_fixture.name, "activities"))
    assert response.status_code == 200
    activities, calls, notes, tasks, attachments = response.json()["message"]
    assert any(a["activity_type"] == "creation" for a in activities)


def test_get_activities_404s_for_an_unknown_name(auth_api):
    response = auth_api.get(at(LEADS, "nope", "activities"))
    assert response.status_code == 404
    assert response.json()["messages"] == ["Document not found"]


def test_linked_calls_resolve_notes_and_tasks_through_dynamic_link(lead_fixture, alice):
    """`activities.py:373-459` - a Dynamic Link row may point at a note or a task."""
    note = FCRMNote(title="Call note")
    note.save(user=alice)
    call_log = CRMCallLog(status="Completed", type="Outgoing", **{"from": "1", "to": "2"})
    call_log.save(user=alice)
    DynamicLink(
        parenttype="CRM Call Log", parent=call_log.name, parentfield="links",
        link_doctype="FCRM Note", link_name=note.name, idx=1,
    ).save(user=alice)
    DynamicLink(
        parenttype="CRM Call Log", parent=call_log.name, parentfield="links",
        link_doctype="CRM Lead", link_name=lead_fixture.name, idx=2,
    ).save(user=alice)
    result = get_linked_calls(lead_fixture.name, user=alice)

    assert [n["name"] for n in result["notes"]] == [note.name]
    assert call_log.name in [c["name"] for c in result["calls"]]


def test_the_change_reaches_the_activity_timeline(alice, deal):
    """`test_versions.py:188`."""
    reloaded = CRMDeal.objects.get(pk=deal.pk)
    reloaded.deal_value = 80000
    reloaded.save(user=alice)

    entries = _field_change_activities("CRM Deal", deal.pk)
    assert len(entries) == 1
    assert entries[0]["activity_type"] == "changed"
    assert entries[0]["data"]["field"] == "deal_value"
    assert entries[0]["owner"] == alice.name


def test_empty_to_set_is_reported_as_added(alice):
    """`test_versions.py:203`: upstream's `added` variant (`crm/api/activities.py:92-95`) - the
    UI words it differently from a change. The old test made its own status with no
    probability (`:28`); `sales/0002`'s Qualification has 10, which a new deal inherits, so it
    is set to 0 first."""
    CRMDealStatus.objects.filter(pk="Qualification").update(probability=0)
    deal = _deal(alice, deal_value=50000)
    reloaded = CRMDeal.objects.get(pk=deal.pk)
    reloaded.probability = 60
    reloaded.save(user=alice)

    entry = next(e for e in _field_change_activities("CRM Deal", deal.pk) if e["data"]["field"] == "probability")
    assert entry["activity_type"] == "added"
    assert "old_value" not in entry["data"]


def test_the_timeline_survives_a_prune(administrator, bob):
    """`test_version_retention.py:79`: edit a deal, age everything past the window, run the job,
    and the field-change history is still there to render."""
    deal = _deal(bob, saver=administrator, deal_value=100)
    deal.deal_value = 250000
    deal.save(user=administrator)

    Version.objects.all().update(creation=timezone.now() - datetime.timedelta(days=365))
    clear_old_versions()

    changes = [tuple(c) for version in versions_for("CRM Deal", deal.name) for c in version.changes()]
    assert ("deal_value", 100, 250000) in changes


def test_the_timeline_still_gets_field_changes(bob, administrator, api_as):
    """`test_unrouted_doctypes.py:61`: `Version` has no route; the timeline checks read on the
    record and then reads `versions_for` over the ORM, so withholding costs the feature
    nothing."""
    deal = _deal(bob, saver=administrator, deal_value=100)
    deal.deal_value = 8888888
    deal.save(user=administrator)

    assert versions_for("CRM Deal", deal.name), "the audit trail must still be recorded"


def test_the_timeline_still_works(alice, bob, administrator, api_as):
    """`test_attachment_access.py:245`: the one legitimate consumer of comments,
    communications and files reads them over the ORM after checking read on the parent, so
    their rule leaves it untouched."""
    deal = _deal(alice, saver=administrator, deal_value=1)
    Comment(
        comment_type="Comment", content="timeline entry", reference_doctype="CRM Deal", reference_name=deal.name
    ).save(user=administrator)

    response = api_as(alice).get(at(DEALS, deal.name, "activities"))
    assert response.status_code == 200


# --- ported: add_comment -------------------------------------------------------------------


def test_add_comment_requires_write_on_the_referenced_document(auth_api, bob, administrator):
    lead = _lead(bob, saver=administrator, first_name="Bobs")

    response = _comment(auth_api, LEADS, lead.name, "<p>hi</p>")
    assert response.status_code == 403


def test_add_comment_on_your_own_lead_works(auth_api, lead_fixture):
    response = _comment(auth_api, LEADS, lead_fixture.name, "<p>hello</p>")
    assert response.status_code == 200
    assert Comment.objects.filter(reference_doctype="CRM Lead", reference_name=lead_fixture.name).count() == 1


def test_a_comment_on_a_missing_document_is_not_found(auth_api):
    """`test_contact_rules.py:183`: upstream reaches `frappe.get_doc`, DoesNotExistError."""
    response = _comment(auth_api, LEADS, "CRM-LEAD-2099-00001", "hi")
    assert response.status_code == 404
    assert response.json()["exc_type"] == "DoesNotExistError"


# --- ported: toggle_like -------------------------------------------------------------------


def test_toggle_like_does_not_bump_modified(auth_api, lead_fixture, alice):
    before = CRMLead.objects.get(pk=lead_fixture.pk).modified
    response = _like(auth_api, LEADS, lead_fixture.name, "Yes")
    assert response.status_code == 200
    assert response.json()["message"] == [alice.name]
    assert CRMLead.objects.get(pk=lead_fixture.pk).modified == before


def test_toggle_like_is_reversible(auth_api, lead_fixture, alice):
    _like(auth_api, LEADS, lead_fixture.name, "Yes")
    response = _like(auth_api, LEADS, lead_fixture.name, "No")
    assert response.json()["message"] == []


@pytest.mark.django_db(transaction=True)
@pytest.mark.asyncio
async def test_a_like_uses_its_own_docinfo_key(alice, administrator):
    """`test_phase6_realtime.py:452`: `comment.py`'s key map - a like is not a comment, and the
    handler filters on exactly that. (The old `toggle_like` writes no `Like` comment, so this
    is the receiver's case; the helpers are `test_comment_realtime.py`'s.)"""
    from tests.test_comment_realtime import RECEIVE_TIMEOUT
    from tests.test_comment_realtime import _comment as _saved_comment
    from tests.test_comment_realtime import _make_lead, _subscribed

    lead = await _make_lead(alice, administrator)
    communicator = await _subscribed(alice, lead)

    await _saved_comment(alice, lead, comment_type="Like", content="liked")

    frame = json.loads(await communicator.receive_from(timeout=RECEIVE_TIMEOUT))
    assert frame["message"]["key"] == "like_logs"
    await communicator.disconnect()
