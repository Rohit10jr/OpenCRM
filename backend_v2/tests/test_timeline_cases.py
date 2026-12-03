"""The timeline, comments and likes: the cases with no old test (specs/ACTIVITIES.md §3.7,
§4; act-8). The ported cases and the helpers are in `test_timeline.py`.

New (the old suite reads only a few entries): the five lists' columns, the grouping by owner, a
deal inheriting its lead's lists or, for a lead the caller may not read, nothing; a name of the
other kind; a comment's and an email's entry, and their files read in one query (Codex R-63);
the field label (PE-62); a comment's data, its copied attachments, the mention notifications
(the text, never the author, no unknown user, no de-duplication, a deal's organization);
`content` absent (PE-59); the `_comments` cache; the `add` spellings. The protection matrix is
`test_timeline_routes.py`.
"""

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext

from activities.models import Comment, Communication, CRMCallLog, CRMTask, FCRMNote, File
from activities.timeline import (
    ATTACHMENT_FIELDS,
    CALL_FIELDS,
    NOTE_FIELDS,
    TASK_FIELDS,
    _comment_activities,
    _communication_activities,
    _field_change_activities,
)
from contacts.models import CRMOrganization
from notifications.models import CRMNotification
from sales.models import CRMDeal, CRMLead
from tests.test_timeline import (
    CHANGE_TYPES,
    DEALS,
    LEADS,
    _activities,
    _comment,
    _deal,
    _lead,
    _like,
    at,
)

pytestmark = pytest.mark.django_db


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


# --- new: the five lists -------------------------------------------------------------------


def test_the_five_lists_carry_the_old_columns(auth_api, alice, lead_fixture, media):
    """`activities.py:38-50`, and each call parsed (`parse_call_log`)."""
    name = lead_fixture.name
    FCRMNote(title="ZZ note", reference_doctype="CRM Lead", reference_docname=name).save(user=alice)
    CRMTask(title="ZZ task", reference_doctype="CRM Lead", reference_docname=name).save(user=alice)
    CRMCallLog(
        status="Completed", type="Outgoing", caller=alice, reference_doctype="CRM Lead",
        reference_docname=name, **{"from": "1", "to": "2"},
    ).save(user=alice)
    File(file_name="zz.txt", file_url="/files/zz.txt", attached_to_doctype="CRM Lead", attached_to_name=name).save(
        user=alice
    )

    activities, calls, notes, tasks, attachments = _activities(auth_api, LEADS, name)

    assert set(calls[0]) == {*CALL_FIELDS, "show_recording", "_duration", "activity_type", "_caller", "_receiver"}
    assert calls[0]["activity_type"] == "outgoing_call"
    assert [set(row) for row in notes] == [set(NOTE_FIELDS)]
    assert [set(row) for row in tasks] == [set(TASK_FIELDS)]
    assert [set(row) for row in attachments] == [set(ATTACHMENT_FIELDS)]
    assert attachments[0]["file_url"] == "/files/zz.txt"
    creation = next(a for a in activities if a["activity_type"] == "creation")
    assert (creation["data"], creation["owner"], creation["is_lead"]) == ("created this lead", alice.name, True)


def _top_level_changes(activities):
    return [a for a in activities if a["activity_type"] in CHANGE_TYPES and a["data"]["field"] != "status"]


def test_consecutive_changes_by_one_owner_are_folded(auth_api, alice, lead_fixture):
    """`handle_multiple_versions` (`:326-358`): one save changing two tracked fields is two
    entries by one owner, shown as one with the other under `other_versions`."""
    lead = CRMLead.objects.get(pk=lead_fixture.pk)
    lead.organization = "Acme"
    lead.annual_revenue = 10
    lead.save(user=alice)

    activities = _activities(auth_api, LEADS, lead.name)[0]
    changes = _top_level_changes(activities)
    assert len(changes) == 1
    folded = [changes[0]["data"]["field"]] + [v["data"]["field"] for v in changes[0]["other_versions"]]
    assert {"organization", "annual_revenue"} <= set(folded)


def test_changes_by_different_owners_stay_apart(auth_api, alice, bob, lead_fixture):
    lead = CRMLead.objects.get(pk=lead_fixture.pk)
    lead.organization = "Acme"
    lead.save(user=alice)
    lead = CRMLead.objects.get(pk=lead_fixture.pk)
    lead.annual_revenue = 10
    lead.save(user=bob)

    activities = _activities(auth_api, LEADS, lead.name)[0]
    assert {a["owner"] for a in _top_level_changes(activities)} == {alice.name, bob.name}


def test_a_field_label_is_the_doctypes_label(alice, deal, lead_fixture):
    """PE-62, as upstream (`crm/api/activities.py:79`, `:220`): the DocField's label, the
    values in upstream's `crm_deal.json:397` and `crm_lead.json:163`."""
    reloaded = CRMDeal.objects.get(pk=deal.pk)
    reloaded.deal_value = 80000
    reloaded.save(user=alice)
    lead = CRMLead.objects.get(pk=lead_fixture.pk)
    lead.annual_revenue = 10
    lead.save(user=alice)

    assert _field_change_activities("CRM Deal", deal.pk)[0]["data"]["field_label"] == "Deal Value"
    assert _field_change_activities("CRM Lead", lead.pk)[0]["data"]["field_label"] == "Annual Revenue"


def test_a_deal_inherits_its_leads_lists_first(auth_api, alice, lead_fixture):
    """`:425-433`: the lead's five lists, then the deal's; "converted the lead to this deal"."""
    FCRMNote(title="ZZ lead note", reference_doctype="CRM Lead", reference_docname=lead_fixture.name).save(user=alice)
    deal = _deal(alice, lead=lead_fixture)
    FCRMNote(title="ZZ deal note", reference_doctype="CRM Deal", reference_docname=deal.name).save(user=alice)

    activities, calls, notes, tasks, attachments = _activities(auth_api, DEALS, deal.name)

    texts = [a["data"] for a in activities if a["activity_type"] == "creation"]
    assert set(texts) == {"created this lead", "converted the lead to this deal"}
    assert [n["title"] for n in notes] == ["ZZ lead note", "ZZ deal note"]


def test_a_deal_whose_lead_the_caller_may_not_read_inherits_nothing(auth_api, alice, bob, administrator):
    """`:428-431`: silently none, and the deal reads "created this deal"."""
    hidden = _lead(bob, saver=administrator, first_name="Bobs")
    FCRMNote(title="ZZ hidden note", reference_doctype="CRM Lead", reference_docname=hidden.name).save(user=bob)
    deal = _deal(alice, lead=hidden)

    activities, calls, notes, tasks, attachments = _activities(auth_api, DEALS, deal.name)

    assert [a["data"] for a in activities if a["activity_type"] == "creation"] == ["created this deal"]
    assert notes == []


def test_a_name_of_the_other_kind_is_not_found(auth_api, alice, lead_fixture):
    """The resource is the URL's (S7): the old path looked for a deal, then a lead; here a
    lead's name on the deal route is a missing deal, and the reverse."""
    deal = _deal(alice)
    for base, name in ((DEALS, lead_fixture.name), (LEADS, deal.name)):
        response = auth_api.get(at(base, name, "activities"))
        assert response.status_code == 404
        assert response.json()["message"] == "Document not found"


def test_a_comment_entry_and_an_email_entry(auth_api, alice, lead_fixture):
    """`:266-323`: a `Comment`-type row, with its attachments; an email with its data, and no
    `delivery_status` column (null)."""
    _comment(auth_api, LEADS, lead_fixture.name, "<p>ZZ remark</p>")
    Comment(
        comment_type="Info", content="not shown", reference_doctype="CRM Lead", reference_name=lead_fixture.name
    ).save(user=alice)
    Communication(
        subject="ZZ subject", content="ZZ body", sender="alice@example.com", recipients="client@zz.test",
        reference_doctype="CRM Lead", reference_name=lead_fixture.name,
    ).save(user=alice)

    activities = _activities(auth_api, LEADS, lead_fixture.name)[0]

    comments = [a for a in activities if a["activity_type"] == "comment"]
    assert [(c["content"], c["owner"], c["attachments"], c["is_lead"]) for c in comments] == [
        ("<p>ZZ remark</p>", alice.name, [], True)
    ]
    email = next(a for a in activities if a["activity_type"] == "communication")
    assert email["communication_type"] == "Communication"
    assert email["data"]["subject"] == "ZZ subject"
    assert email["data"]["delivery_status"] is None
    assert email["data"]["attachments"] == []


def _attached_entries(lead, user, count):
    """`count` comments and `count` emails on `lead`, each with one file of its own."""
    for i in range(count):
        comment = Comment(comment_type="Comment", content=f"zz {i}", reference_doctype="CRM Lead", reference_name=lead.name)
        comment.save(user=user)
        email = Communication(
            subject=f"zz {i}", content="zz", sender="alice@example.com", recipients="client@zz.test",
            reference_doctype="CRM Lead", reference_name=lead.name,
        )
        email.save(user=user)
        for doctype, row in (("Comment", comment), ("Communication", email)):
            File(
                file_name=f"{doctype}-{i}.txt", file_url=f"https://zz.test/{doctype}-{i}.txt",
                attached_to_doctype=doctype, attached_to_name=row.name,
            ).save(user=user)


def _entry_queries(lead):
    with CaptureQueriesContext(connection) as queries:
        comments = _comment_activities("CRM Lead", lead.name, True)
        emails = _communication_activities("CRM Lead", lead.name, True)
    return len(queries.captured_queries), comments, emails


def test_the_entries_attachments_are_read_in_one_query_each(alice):
    """Codex R-63: the comments' and the emails' files are read once per list, not once per
    entry, so 2 entries and 20 take the same number of queries; each entry keeps its own files,
    in the old columns."""
    few, many = _lead(alice), _lead(alice)
    _attached_entries(few, alice, 2)
    _attached_entries(many, alice, 20)

    few_count, _, _ = _entry_queries(few)
    many_count, comments, emails = _entry_queries(many)

    assert many_count == few_count
    assert [[a["file_name"] for a in c["attachments"]] for c in comments] == [[f"Comment-{i}.txt"] for i in range(20)]
    assert [[a["file_name"] for a in e["data"]["attachments"]] for e in emails] == [
        [f"Communication-{i}.txt"] for i in range(20)
    ]
    assert set(comments[0]["attachments"][0]) == set(ATTACHMENT_FIELDS)


# --- new: add_comment ----------------------------------------------------------------------


def test_the_answer_is_the_comments_data(auth_api, alice, lead_fixture):
    """`comment.py:148-170`: written as the caller, `comment_email` their name and `comment_by`
    their full name."""
    response = _comment(auth_api, LEADS, lead_fixture.name, "<p>hello</p>")

    data = response.json()["message"]
    comment = Comment.objects.get(pk=data["name"])
    assert (data["comment_type"], data["reference_doctype"], data["reference_name"]) == (
        "Comment", "CRM Lead", lead_fixture.name,
    )
    assert (comment.owner_id, comment.comment_email, comment.comment_by) == (alice.name, alice.name, alice.full_name)
    assert data["content"] == "<p>hello</p>"


def test_the_named_files_are_copied_onto_the_comment(auth_api, alice, lead_fixture, media):
    """`comment.py:173-197`: each File name becomes a new row on the Comment, same URL, name and
    privacy; a name that is not a string or names no File is skipped; the source stays."""
    source = File(name="zz-comment-src", file_name="zz.txt", is_private=True)
    source._content = b"ZZ bytes"
    source.save(user=alice)

    response = _comment(
        auth_api, LEADS, lead_fixture.name, "<p>see file</p>", attachments=["zz-comment-src", "zz-missing", 7]
    )

    comment_name = response.json()["message"]["name"]
    copies = File.objects.filter(attached_to_doctype="Comment", attached_to_name=comment_name)
    assert [(c.file_url, c.file_name, c.is_private) for c in copies] == [(source.file_url, source.file_name, True)]
    source.refresh_from_db()
    assert (source.attached_to_doctype, source.attached_to_name) == ("", "")
    entry = next(a for a in _activities(auth_api, LEADS, lead_fixture.name)[0] if a["activity_type"] == "comment")
    assert [a["file_url"] for a in entry["attachments"]] == [source.file_url]


def _mention(user):
    return f'<span class="mention" data-type="mention" data-id="{user}" data-label="{user}">@{user}</span>'


def test_a_mention_notifies_each_mentioned_user_but_the_author(auth_api, alice, bob, lead_fixture):
    """`comment.py:47-114`: one Mention per user named, not the author, not an unknown user."""
    content = f"<p>{_mention(bob.name)} {_mention(alice.name)} {_mention('ghost@zz.test')}</p>"

    response = _comment(auth_api, LEADS, lead_fixture.name, content)

    comment_name = response.json()["message"]["name"]
    rows = list(CRMNotification.objects.all())
    assert [(n.to_user_id, n.from_user_id, n.type) for n in rows] == [(bob.name, alice.name, "Mention")]
    notification = rows[0]
    assert (notification.notification_type_doctype, notification.notification_type_doc) == ("Comment", comment_name)
    assert (notification.reference_doctype, notification.reference_name) == ("CRM Lead", lead_fixture.name)
    assert notification.message == content
    # As `backend/` (`comment.py:104-114` sets no `comment`).
    assert notification.comment_id is None
    assert notification.notification_text == (
        '\n            <div class="mb-2 leading-5 text-ink-gray-5">\n'
        f'                <span class="font-medium text-ink-gray-9">{alice.full_name}</span>\n'
        "                <span>mentioned you in lead</span>\n"
        f'                <span class="font-medium text-ink-gray-9">{lead_fixture.lead_name}</span>\n'
        "            </div>\n        "
    )


def test_mentions_are_not_deduplicated(auth_api, bob, lead_fixture):
    """The old port creates each row directly; upstream's `notify_user` would skip the second."""
    for _ in range(2):
        _comment(auth_api, LEADS, lead_fixture.name, f"<p>{_mention(bob.name)}</p>")
    assert CRMNotification.objects.filter(to_user=bob, type="Mention").count() == 2


def test_a_deal_mention_names_its_organization(auth_api, alice, bob, administrator):
    org = CRMOrganization(organization_name="ZZ Acme")
    org.save(user=administrator)
    deal = _deal(alice, organization=org)

    _comment(auth_api, DEALS, deal.name, f"<p>{_mention(bob.name)}</p>")

    text = CRMNotification.objects.get(to_user=bob).notification_text
    assert "<span>mentioned you in deal</span>" in text
    assert f'<span class="font-medium text-ink-gray-9">{org.pk}</span>' in text


def test_without_content_the_comment_is_saved_empty(auth_api, lead_fixture):
    """PE-59: the old call raised on the missing argument, a 500."""
    response = auth_api.post(at(LEADS, lead_fixture.name, "comments"), {}, format="json")
    assert response.status_code == 200, response.content[:300]
    assert Comment.objects.get(pk=response.json()["message"]["name"]).content == ""


def test_the_comments_cache_follows(auth_api, lead_fixture):
    """Act-4's receiver rebuilds the parent's `_comments` on the comment's save."""
    response = _comment(auth_api, LEADS, lead_fixture.name, "<p>cached</p>")
    cached = CRMLead.objects.get(pk=lead_fixture.pk)._comments
    assert [entry["name"] for entry in cached] == [response.json()["message"]["name"]]


# --- new: toggle_like ----------------------------------------------------------------------


@pytest.mark.parametrize("add", ["Yes", "yes", "1", "true", "TRUE", 1, True])
def test_each_spelling_of_yes_likes(auth_api, alice, lead_fixture, add):
    assert _like(auth_api, LEADS, lead_fixture.name, add).json()["message"] == [alice.name]


@pytest.mark.parametrize("add", ["No", "0", "false", "", "y"])
def test_anything_else_unlikes(auth_api, alice, lead_fixture, add):
    _like(auth_api, LEADS, lead_fixture.name, "Yes")
    assert _like(auth_api, LEADS, lead_fixture.name, add).json()["message"] == []


def test_without_add_the_caller_is_removed(auth_api, lead_fixture):
    """`add` defaults to "No" (`client.py:627`)."""
    _like(auth_api, LEADS, lead_fixture.name, "Yes")
    response = auth_api.post(at(LEADS, lead_fixture.name, "toggle-like"), {}, format="json")
    assert response.json()["message"] == []


def test_liking_twice_keeps_one_entry_and_others_stay(auth_api, api_as, alice, bob, administrator, lead_fixture):
    CRMLead.objects.filter(pk=lead_fixture.pk).update(_liked_by=[bob.name])
    _like(auth_api, LEADS, lead_fixture.name, "Yes")
    response = _like(auth_api, LEADS, lead_fixture.name, "Yes")
    assert response.json()["message"] == [bob.name, alice.name]
    assert CRMLead.objects.get(pk=lead_fixture.pk)._liked_by == [bob.name, alice.name]
