"""Bulk delete's realtime messages (specs/NOTIFICATIONS.md section 5; PE-40).

New: no old test, because the old backend publishes none. As upstream's `delete_bulk`
(v15 `frappe/desk/reportview.py:631-666`): a `progress` event after each deleted item in
a pass of five or more, then one `msgprint`, both to the requester only. The counts follow
upstream's list of every name sent; the HTTP answer stays as PE-40 has it.
"""

import pytest

from core import realtime
from core.mixins.bulk_delete import perform_bulk_delete
from core.tests.test_bulk_delete import delete, save, widgets
from tests_support.models import Widget, WidgetRow
from tests_support.views import WidgetViewSet

pytestmark = pytest.mark.django_db


@pytest.fixture
def published(monkeypatch):
    events = []
    monkeypatch.setattr(
        realtime,
        "publish",
        lambda event, message=None, user=None: events.append((event, message, user)) or True,
    )
    return events


def progress(events):
    return [(message["progress"], message["description"]) for event, message, _ in events if event == "progress"]


def outcome(events):
    return [message for event, message, _ in events if event == "msgprint"]


def test_five_deleted_items_send_five_progress_events_then_success(auth_api, alice, published):
    names = [document.pk for document in widgets(alice, 5)]
    response = delete(auth_api, names)
    assert response.json() == {"message": {"deleted": names, "failed": []}}

    in_order = sorted(names, reverse=True)
    assert progress(published) == [([index, 5], name) for index, name in enumerate(in_order, start=1)]
    assert {message["title"] for event, message, _ in published if event == "progress"} == {
        f"Deleting {Widget.DOCTYPE}"
    }
    assert outcome(published) == [
        {"message": "Deleted all documents successfully", "title": "Bulk Operation Successful"}
    ]
    assert {user for _, _, user in published} == {alice.name}


def test_four_items_send_no_progress_only_the_outcome(auth_api, alice, published):
    delete(auth_api, [document.pk for document in widgets(alice, 4)])
    assert progress(published) == []
    assert len(outcome(published)) == 1


def test_refused_and_missing_names_count_as_upstream_counts_them(auth_api, alice, bob, published):
    """The two counts differ. The message counts every name sent (a refused one is
    undeleted and named, a missing one counts as deleted); the answer leaves the missing
    one out and lists the refused one in `failed`."""
    mine = [document.pk for document in widgets(alice, 3)]
    theirs = widgets(bob, 1, prefix="Theirs")[0].pk
    sent = [*mine, theirs, "zz-missing"]

    response = delete(auth_api, sent)
    assert response.json() == {
        "message": {
            "deleted": mine,
            "failed": [{"name": theirs, "message": f"No permission to delete {Widget.DOCTYPE} {theirs}"}],
        }
    }
    reported = [name for _, name in progress(published)]
    assert sorted(reported) == sorted([*mine, "zz-missing"])
    assert all(position[1] == 5 for position, _ in progress(published))
    assert outcome(published) == [
        {"message": f"Failed to delete 1 documents: {theirs}", "title": "Bulk Operation Failed"}
    ]


def test_a_retry_pass_of_fewer_than_five_sends_no_progress(auth_api, alice, published):
    """The threshold is per pass: the target a parent's row names fails the first pass of
    six, and goes alone in the retry."""
    parent, target = widgets(alice, 2)
    parent.status = "Locked"
    parent.save(user=alice)
    save(WidgetRow(parent=parent, value="child", related_widget=target), alice)
    others = [document.pk for document in widgets(alice, 4, prefix="Other")]

    response = delete(auth_api, [parent.pk, target.pk, *others])
    assert sorted(response.json()["message"]["deleted"]) == sorted([parent.pk, target.pk, *others])
    reported = progress(published)
    assert len(reported) == 5 and all(position[1] == 6 for position, _ in reported)
    assert target.pk not in [name for _, name in reported]
    assert outcome(published)[0]["title"] == "Bulk Operation Successful"


def test_names_are_joined_with_a_comma_and_a_space(auth_api, alice, bob, published):
    theirs = sorted(document.pk for document in widgets(bob, 2, prefix="Theirs"))
    delete(auth_api, theirs)
    names = ", ".join(sorted(theirs, reverse=True))
    assert outcome(published) == [
        {"message": f"Failed to delete 2 documents: {names}", "title": "Bulk Operation Failed"}
    ]


def test_a_repeated_name_that_deletes_counts_each_time_it_was_sent(auth_api, alice, published):
    """Codex R-32: upstream walks the list as sent; the second occurrence finds the record
    gone and passes over it (`ignore_missing`), so it is a deleted item too. The answer
    lists the name once (PE-40)."""
    names = [document.pk for document in widgets(alice, 4)]
    sent = [names[0], *names]
    response = delete(auth_api, sent)
    assert response.json() == {"message": {"deleted": names, "failed": []}}
    reported = progress(published)
    assert [position for position, _ in reported] == [[index, 5] for index in range(1, 6)]
    assert [name for _, name in reported].count(names[0]) == 2
    assert outcome(published)[0]["title"] == "Bulk Operation Successful"


def test_a_repeated_refused_name_is_counted_and_named_each_time(auth_api, alice, bob, published):
    theirs = widgets(bob, 1, prefix="Theirs")[0].pk
    mine = widgets(alice, 1)[0].pk
    response = delete(auth_api, [theirs, mine, theirs])
    assert response.json()["message"]["failed"] == [
        {"name": theirs, "message": f"No permission to delete {Widget.DOCTYPE} {theirs}"}
    ]
    assert outcome(published) == [
        {"message": f"Failed to delete 2 documents: {theirs}, {theirs}", "title": "Bulk Operation Failed"}
    ]


def test_without_a_requester_nothing_is_published(alice, published):
    """A worker whose requester is missing or disabled fails every item (PE-6) and
    publishes nothing: a user-less publish would broadcast."""
    document = widgets(alice, 1)[0]
    result = perform_bulk_delete(WidgetViewSet, [document.pk], None, urlconf="config.test_urls")
    assert result["deleted"] == []
    assert published == []
