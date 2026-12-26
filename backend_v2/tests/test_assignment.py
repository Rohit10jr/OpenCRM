"""`_assign` is a cache of ToDo (specs/ASSIGNMENTS.md sections 3-4).

Ported from `backend/tests/test_assignment.py` (REBUILD_PLAN S14); expected answers
unchanged. `frappe_core.assignment` is `activities.assignment`, `frappe_platform.ToDo` is
`activities.ToDo`, and a ToDo is saved with `save(user=...)` where the old test used
`objects.create` under a session user. The doctype is the support Widget's.

New, no old test: `assign_to_user` and `cancel_assignment`, a user's delete (their ToDos
gone, `assigned_by` cleared, `_assign` rebuilt, refused while a rule names them comes in
milestone 2), a document's delete taking its ToDos.
"""

import pytest

from activities.assignment import (
    INACTIVE_FOR_DISPLAY,
    INACTIVE_FOR_PERMISSION,
    assign_to_user,
    cancel_assignment,
    get_assigned_users,
    parse_assign,
    rebuild_assign_cache,
)
from activities.models import ToDo
from tests_support.models import Widget

pytestmark = pytest.mark.django_db

DOCTYPE = Widget.DOCTYPE


def make_widget(user, name):
    widget = Widget(widget_name=name)
    widget.save(user=user)
    return widget


@pytest.fixture
def widget(alice):
    return make_widget(alice, "Target")


def assign(widget, user, status="Open", by=None):
    todo = ToDo(
        reference_type=DOCTYPE, reference_name=widget.name, allocated_to=user, status=status
    )
    todo.save(user=by or user)
    return todo


# --- the cache tracks ToDo ----------------------------------------------------------------


def test_assign_starts_empty(widget):
    assert widget._assign == []


def test_creating_a_todo_populates_assign(widget, alice):
    assign(widget, alice)
    widget.refresh_from_db()
    assert widget._assign == [alice.name]


def test_a_second_todo_appends(widget, alice, bob):
    assign(widget, alice)
    assign(widget, bob)
    widget.refresh_from_db()
    assert sorted(widget._assign) == sorted([alice.name, bob.name])


def test_deleting_a_todo_removes_the_user(widget, alice, bob):
    todo = assign(widget, alice)
    assign(widget, bob)
    todo.delete()
    widget.refresh_from_db()
    assert widget._assign == [bob.name]


def test_cancelling_a_todo_removes_the_user(widget, alice):
    todo = assign(widget, alice)
    todo.status = "Cancelled"
    todo.save(user=alice)
    widget.refresh_from_db()
    assert widget._assign == []


def test_closing_a_todo_removes_it_from_the_display_cache(widget, alice):
    """`crm/api/doc.py:615` leaves out Closed as well as Cancelled."""
    todo = assign(widget, alice)
    todo.status = "Closed"
    todo.save(user=alice)
    widget.refresh_from_db()
    assert widget._assign == []


def test_duplicate_assignments_are_collapsed(widget, alice):
    assign(widget, alice)
    assign(widget, alice)
    widget.refresh_from_db()
    assert widget._assign == [alice.name]


def test_cache_refresh_does_not_bump_modified(widget, alice):
    """A cache refresh, not a document edit: the list sorts on `modified`."""
    before = Widget.objects.get(pk=widget.pk).modified
    assign(widget, alice)
    assert Widget.objects.get(pk=widget.pk).modified == before


def test_todos_for_other_documents_do_not_leak(widget, alice, bob):
    other = make_widget(alice, "Other")
    assign(other, bob)
    widget.refresh_from_db()
    assert widget._assign == []


def test_repointing_a_todo_clears_the_old_documents_cache(widget, alice):
    """Rebuilding only the new target would leave the old one naming an assignee it no
    longer has."""
    other = make_widget(alice, "Other")

    todo = assign(widget, alice)
    widget.refresh_from_db()
    assert widget._assign == [alice.name]

    todo.reference_name = other.name
    todo.save(user=alice)

    widget.refresh_from_db()
    other.refresh_from_db()
    assert widget._assign == [], "old document must be cleared"
    assert other._assign == [alice.name], "new document must be populated"


def test_repointing_a_todo_across_doctypes_clears_the_old_document(widget, alice):
    todo = assign(widget, alice)
    todo.reference_type = "Foundation Hash"
    todo.reference_name = "somewhere-else"
    todo.save(user=alice)
    widget.refresh_from_db()
    assert widget._assign == []


def test_rebuild_is_idempotent(widget, alice):
    assign(widget, alice)
    rebuild_assign_cache(DOCTYPE, widget.name)
    rebuild_assign_cache(DOCTYPE, widget.name)
    widget.refresh_from_db()
    assert widget._assign == [alice.name]


def test_rebuild_on_an_unregistered_doctype_is_a_no_op():
    assert rebuild_assign_cache("Not A DocType", "x") is None


# --- the two "active" definitions differ, deliberately --------------------------------------


def test_display_and_permission_status_filters_differ():
    assert INACTIVE_FOR_DISPLAY == ("Closed", "Cancelled")
    assert INACTIVE_FOR_PERMISSION == ("Cancelled",)


def test_a_closed_todo_still_grants_access_but_is_not_displayed(widget, alice):
    """The hierarchy rule (SALES) revokes access only on Cancelled, while the screen hides
    Closed too: reading `_assign` for access would deny a user who should still see the row."""
    todo = assign(widget, alice)
    todo.status = "Closed"
    todo.save(user=alice)

    assert get_assigned_users(DOCTYPE, widget.name) == []
    assert get_assigned_users(DOCTYPE, widget.name, for_permission=True) == [alice.name]

    widget.refresh_from_db()
    assert widget._assign == [], "the cache follows the display definition"


def test_a_cancelled_todo_grants_no_access(widget, alice):
    todo = assign(widget, alice)
    todo.status = "Cancelled"
    todo.save(user=alice)
    assert get_assigned_users(DOCTYPE, widget.name, for_permission=True) == []


# --- assign is a cache, not a source of truth ---------------------------------------------


def test_assign_can_be_stale_and_todo_still_wins(widget, alice):
    """Someone writing `_assign` directly must not change who is assigned."""
    Widget.objects.filter(pk=widget.pk).update(_assign=["attacker@example.com"])
    assert get_assigned_users(DOCTYPE, widget.name, for_permission=True) == []
    rebuild_assign_cache(DOCTYPE, widget.name)
    widget.refresh_from_db()
    assert widget._assign == []


# --- parse_assign tolerates both representations ------------------------------------------


@pytest.mark.parametrize(
    "value,expected",
    [
        (None, []),
        ("", []),
        ([], []),
        (["a@b.com"], ["a@b.com"]),
        ('["a@b.com"]', ["a@b.com"]),  # Frappe stores a JSON string
        ("not json", []),
        ('{"a": 1}', []),
    ],
)
def test_parse_assign(value, expected):
    assert parse_assign(value) == expected


# --- new: the two helpers -------------------------------------------------------------------


def test_assign_to_user_creates_one_open_todo_and_skips_a_second(widget, alice, bob):
    assert assign_to_user(DOCTYPE, widget.name, alice.name, by=bob.name) is True
    assert assign_to_user(DOCTYPE, widget.name, alice.name, by=bob.name) is False
    todo = ToDo.objects.get()
    assert (todo.status, todo.priority, todo.assigned_by_id, todo.owner_id) == (
        "Open", "Medium", bob.name, bob.name,
    )
    assert todo.description == f"Assignment for {DOCTYPE} {widget.name}"
    widget.refresh_from_db()
    assert widget._assign == [alice.name]


def test_assign_to_user_without_an_actor_leaves_assigned_by_empty(widget, alice):
    """PE-46's case: no actor, so no assigner, and the row's stamps are Administrator's
    where the old backend stamps the saver."""
    assert assign_to_user(DOCTYPE, widget.name, alice.name, by=None, description="d") is True
    todo = ToDo.objects.get()
    assert todo.assigned_by_id is None and todo.description == "d"
    assert (todo.owner_id, todo.modified_by_id) == ("Administrator", "Administrator")


def test_a_raw_repoint_rebuilds_both_references(widget, alice):
    """Codex R-33: a raw save (fixtures, loaddata) is not skipped, as the old receivers
    skip none."""
    other = make_widget(alice, "Other")
    todo = assign(widget, alice)
    todo.reference_name = other.name
    todo.save_base(raw=True)
    widget.refresh_from_db()
    other.refresh_from_db()
    assert (widget._assign, other._assign) == ([], [alice.name])


def test_cancel_assignment_cancels_every_non_cancelled_todo_of_those_users(widget, alice, bob):
    assign(widget, alice)
    assign(widget, alice, status="Closed")
    assign(widget, bob)
    assert cancel_assignment(DOCTYPE, widget.name, [alice.name], by=bob.name) == 2
    assert sorted(ToDo.objects.filter(allocated_to=alice).values_list("status", flat=True)) == [
        "Cancelled", "Cancelled",
    ]
    widget.refresh_from_db()
    assert widget._assign == [bob.name]
    assert cancel_assignment(DOCTYPE, widget.name, [], by=bob.name) == 0


# --- new: deletes ---------------------------------------------------------------------------


def test_a_users_delete_takes_their_todos_and_clears_assigned_by(api_as, administrator, alice, bob, make_user):
    """As upstream's `User.on_trash` (`user.py:484-501`) and the old CASCADE / SET_NULL;
    `_assign` is rebuilt, as the old backend's cascade fires ToDo's post-delete."""
    leaving = make_user("leaving@example.com", roles=["Sales User"])
    widget = make_widget(alice, "Kept")
    theirs = assign(widget, leaving, by=alice)
    # Saved by Alice: a user who stamps a record stays undeletable (PE-41).
    given = ToDo(reference_type=DOCTYPE, reference_name=widget.name, allocated_to=bob, assigned_by=leaving)
    given.save(user=alice)
    widget.refresh_from_db()
    assert sorted(widget._assign) == sorted([leaving.name, bob.name])

    response = api_as(administrator).delete(f"/api/v1/users/{leaving.name}/")
    assert response.status_code == 200, response.content[:300]
    assert not ToDo.objects.filter(pk=theirs.pk).exists()
    given.refresh_from_db()
    assert given.assigned_by_id is None
    widget.refresh_from_db()
    assert widget._assign == [bob.name]


def test_a_documents_delete_takes_its_todos(alice, bob):
    widget = make_widget(alice, "Doomed")
    other = make_widget(alice, "Stays")
    assign(widget, bob)
    kept = assign(other, bob)
    widget.delete()
    assert list(ToDo.objects.values_list("pk", flat=True)) == [kept.pk]

