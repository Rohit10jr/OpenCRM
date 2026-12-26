"""Bulk delete, item by item (DECISIONS 69, PE-40; the Codex follow-up, A-90 item 11).

Each existing item is authorized and deleted on its own; the answer is
`{"deleted": [...], "failed": [{"name", "message"}]}`. These cases were the
all-or-nothing ones of SHARED_ACTIONS and CONTACTS 0; their expectations change with
DECISIONS 69, which overturns that batch refusal.
"""

from unittest.mock import Mock

import pytest
from django.conf import settings
from django.db import connection
from django.test.utils import CaptureQueriesContext

from core.mixins.bulk_delete import perform_bulk_delete
from core.resources import PRODUCTION_URLCONF
from core.tasks import delete_bulk_docs
from tests_support.models import (
    DynamicReference,
    PointingDocument,
    Widget,
    WidgetRow,
)
from tests_support.views import WidgetViewSet


pytestmark = pytest.mark.django_db
URL = "/api/v1/test-widgets/bulk-delete/"
PATH = "tests_support.views.WidgetViewSet"


def save(document, user):
    document.save(user=user)
    return document


def widgets(user, count, prefix="Widget"):
    return [
        save(Widget(widget_name=f"{prefix} {index}", widget_owner=user), user)
        for index in range(count)
    ]


def delete(client, items=None, **extra):
    data = extra
    if items is not None:
        data["items"] = items
    return client.post(URL, data, format="json")


def refusal(name):
    return f"No permission to delete {Widget.DOCTYPE} {name}"


@pytest.mark.parametrize(
    ("items", "message"),
    [(None, "Items are required"), ([], "Items are required"), ("one", "Items must be a list")],
)
def test_input_refusals_keep_the_old_417_messages(auth_api, items, message):
    response = delete(auth_api, items)
    assert response.status_code == 417
    assert response.json()["message"] == message


def test_inline_delete_drops_missing_names_and_lists_what_went(auth_api, alice):
    first, second = widgets(alice, 2)
    response = delete(auth_api, [first.pk, "missing", second.pk])
    assert response.status_code == 200
    assert response.json() == {"message": {"deleted": [first.pk, second.pk], "failed": []}}
    assert not Widget.objects.filter(pk__in=[first.pk, second.pk]).exists()


def test_an_invisible_name_fails_and_the_others_go(auth_api, alice, bob):
    mine = widgets(alice, 1, "Mine")[0]
    hidden = widgets(bob, 1, "Hidden")[0]
    response = delete(auth_api, [mine.pk, hidden.pk])
    assert response.status_code == 200
    assert response.json()["message"] == {
        "deleted": [mine.pk],
        "failed": [{"name": hidden.pk, "message": refusal(hidden.pk)}],
    }
    assert list(Widget.objects.filter(pk__in=[mine.pk, hidden.pk]).values_list("pk", flat=True)) == [hidden.pk]


def test_an_object_denied_name_fails_and_the_others_go(auth_api, alice, monkeypatch):
    allowed, denied = widgets(alice, 2)

    def rule(user, document, ptype):
        return False if ptype == "delete" and document.pk == denied.pk else None

    monkeypatch.setattr(WidgetViewSet, "has_object_rule", staticmethod(rule))
    response = delete(auth_api, [allowed.pk, denied.pk])
    assert response.json()["message"] == {
        "deleted": [allowed.pk],
        "failed": [{"name": denied.pk, "message": refusal(denied.pk)}],
    }
    assert Widget.objects.filter(pk=denied.pk).exists()


@pytest.mark.parametrize("count", [10, 11])
def test_threshold_counts_existing_targets(auth_api, alice, monkeypatch, count):
    """A queued batch is answered before any item is tried (PE-40)."""
    documents = widgets(alice, count)
    names = [document.pk for document in documents]
    delay = Mock()
    monkeypatch.setattr("core.tasks.delete_bulk_docs.delay", delay)
    response = delete(auth_api, ["missing", *names])
    if count == 10:
        delay.assert_not_called()
        assert response.json() == {"message": {"deleted": names, "failed": []}}
        assert not Widget.objects.filter(pk__in=names).exists()
    else:
        assert response.json() == {"message": "success"}
        # Every name sent, the missing one too, as upstream's enqueue: the worker's realtime
        # messages count a missing name as deleted (NOTIFICATIONS N2-4).
        delay.assert_called_once_with(PATH, ["missing", *names], False, alice.name, "config.test_urls")
        assert Widget.objects.filter(pk__in=names).count() == 11


def test_worker_reauthorizes_after_delete_access_is_lost(alice, monkeypatch):
    document = widgets(alice, 1)[0]
    monkeypatch.setattr(
        WidgetViewSet,
        "has_object_rule",
        staticmethod(lambda user, row, ptype: False if ptype == "delete" else None),
    )
    result = delete_bulk_docs(PATH, [document.pk], user_name=alice.name, urlconf="config.test_urls")
    assert result == {"deleted": [], "failed": [{"name": document.pk, "message": refusal(document.pk)}]}
    assert Widget.objects.filter(pk=document.pk).exists()


def test_worker_deletes_what_the_requesting_user_may_delete(alice):
    document = widgets(alice, 1)[0]
    result = delete_bulk_docs(PATH, [document.pk], user_name=alice.name, urlconf="config.test_urls")
    assert result == {"deleted": [document.pk], "failed": []}
    assert not Widget.objects.filter(pk=document.pk).exists()


def test_worker_refuses_an_unknown_urlconf_before_deleting(alice):
    document = widgets(alice, 1)[0]
    with pytest.raises(ValueError, match="unknown.config.urls"):
        delete_bulk_docs(PATH, [document.pk], user_name=alice.name, urlconf="unknown.config.urls")
    assert Widget.objects.filter(pk=document.pk).exists()


@pytest.mark.parametrize(
    ("urlconf", "expected"),
    [(None, PRODUCTION_URLCONF), (settings.ROOT_URLCONF, settings.ROOT_URLCONF)],
)
def test_worker_accepts_known_urlconfs(alice, monkeypatch, urlconf, expected):
    perform = Mock(return_value={"deleted": [], "failed": []})
    monkeypatch.setattr("core.mixins.bulk_delete.perform_bulk_delete", perform)
    assert delete_bulk_docs(PATH, [], user_name=alice.name, urlconf=urlconf) == {"deleted": [], "failed": []}
    perform.assert_called_once_with(WidgetViewSet, [], alice, False, expected)


@pytest.mark.parametrize("user_name", [None, "missing@example.com"])
def test_worker_fails_every_item_of_a_missing_requesting_user(alice, user_name):
    document = widgets(alice, 1)[0]
    result = delete_bulk_docs(PATH, [document.pk], user_name=user_name, urlconf="config.test_urls")
    assert result == {"deleted": [], "failed": [{"name": document.pk, "message": refusal(document.pk)}]}
    assert Widget.objects.filter(pk=document.pk).exists()


def test_worker_fails_every_item_of_a_requester_disabled_after_queuing(alice):
    """PE-6: the old worker (backend/crm_app/tasks.py:340-344) never checks enabled."""
    document = widgets(alice, 1)[0]
    alice.enabled = False
    alice.save(update_fields=["enabled"])
    result = delete_bulk_docs(PATH, [document.pk], user_name=alice.name, urlconf="config.test_urls")
    assert result == {"deleted": [], "failed": [{"name": document.pk, "message": refusal(document.pk)}]}
    assert Widget.objects.filter(pk=document.pk).exists()


@pytest.mark.parametrize("path", ["core.views.DocumentViewSet", "tests_support.views.FieldDocumentViewSet"])
def test_worker_refuses_a_bad_viewset_path(path):
    with pytest.raises(TypeError, match="opted-in DocumentViewSet"):
        delete_bulk_docs(path, [], user_name="missing@example.com")


def test_writable_links_are_cleared(auth_api, alice):
    target = widgets(alice, 1)[0]
    pointer = save(PointingDocument(widget=target), alice)
    assert delete(auth_api, [target.pk]).json()["message"]["deleted"] == [target.pk]
    pointer.refresh_from_db()
    assert pointer.widget_id is None


def test_an_unwritable_link_fails_its_item_and_rolls_back_its_clearing(auth_api, alice, bob):
    target, other = widgets(alice, 2)
    writable = save(PointingDocument(widget=target), alice)
    blocked = save(PointingDocument(widget=target), bob)
    result = delete(auth_api, [target.pk, other.pk]).json()["message"]
    assert result["deleted"] == [other.pk]
    assert [f["name"] for f in result["failed"]] == [target.pk]
    writable.refresh_from_db()
    blocked.refresh_from_db()
    assert (writable.widget_id, blocked.widget_id) == (target.pk, target.pk)
    assert Widget.objects.filter(pk=target.pk).exists()


def test_a_child_row_link_uses_its_actual_parents_write_rule(auth_api, alice):
    target, parent = widgets(alice, 2)
    parent.status = "Locked"
    parent.save(user=alice)
    row = save(WidgetRow(parent=parent, value="child", related_widget=target), alice)
    result = delete(auth_api, [target.pk]).json()["message"]
    assert result["deleted"] == [] and [f["name"] for f in result["failed"]] == [target.pk]
    row.refresh_from_db()
    assert row.related_widget_id == target.pk
    assert Widget.objects.filter(pk=target.pk).exists()


def test_a_parent_and_the_record_its_row_names_go_together_on_the_retry(auth_api, alice):
    """A-91 F6, as upstream's delete_bulk: reverse order, then the undeleted ones again
    while a pass deletes something. The parent sorts first, so in reverse the target is
    tried first and refused by the parent's row; the parent goes, and the retry takes the
    target."""
    parent, target = widgets(alice, 2)
    parent.status = "Locked"
    parent.save(user=alice)
    save(WidgetRow(parent=parent, value="child", related_widget=target), alice)
    assert target.pk > parent.pk, "reverse order tries the target first"
    response = delete(auth_api, [parent.pk, target.pk])
    assert response.json() == {"message": {"deleted": [parent.pk, target.pk], "failed": []}}
    assert not Widget.objects.filter(pk__in=[parent.pk, target.pk]).exists()


def test_a_pass_that_deletes_nothing_ends_the_retries(auth_api, alice, bob):
    target = widgets(alice, 1)[0]
    save(PointingDocument(widget=target), bob)
    result = delete(auth_api, [target.pk]).json()["message"]
    assert result["deleted"] == [] and [f["name"] for f in result["failed"]] == [target.pk]


def test_delete_linked_deletes_unreferenced_and_keeps_referenced_items(auth_api, alice):
    first, second = widgets(alice, 2)
    doomed = save(DynamicReference(reference_doctype=first.DOCTYPE, reference_name=first.pk), alice)
    kept = save(DynamicReference(reference_doctype=second.DOCTYPE, reference_name=second.pk), alice)
    save(DynamicReference(reference_doctype=kept.DOCTYPE, reference_name=kept.pk), alice)
    response = delete(auth_api, [first.pk, second.pk], delete_linked=True)
    assert response.json() == {"message": {"deleted": [first.pk, second.pk], "failed": []}}
    assert not DynamicReference.objects.filter(pk=doomed.pk).exists()
    kept.refresh_from_db()
    assert (kept.reference_doctype, kept.reference_name) == ("", "")


def test_worker_is_idempotent_and_slashed_names_work(auth_api, alice):
    document = save(Widget(name="R/GA", widget_name="Slash", widget_owner=alice), alice)
    assert delete(auth_api, [document.pk]).json()["message"]["deleted"] == ["R/GA"]
    result = delete_bulk_docs(PATH, [document.pk], user_name=alice.name, urlconf="config.test_urls")
    assert result == {"deleted": [], "failed": []}


def test_each_item_costs_the_same_number_of_queries(alice):
    """Item by item by design (DECISIONS 69): the cost grows by a fixed amount per item,
    never with the size of the batch."""

    def measure(count):
        names = [document.pk for document in widgets(alice, count, f"Batch {count}")]
        with CaptureQueriesContext(connection) as queries:
            perform_bulk_delete(WidgetViewSet, names, alice, urlconf="config.test_urls")
        return len(queries)

    # A first batch reads the caller's roles once for a rule that needs them (CRM
    # Notification's); `get_roles()` memoises them, so it is warm-up, not cost per item.
    measure(1)
    one, two, five = measure(1), measure(2), measure(5)
    assert five - one == 4 * (two - one)


def test_get_is_method_not_allowed_for_both_bulk_actions(auth_api):
    assert auth_api.get(URL).status_code == 405
    assert auth_api.get("/api/v1/test-widgets/bulk-update/").status_code == 405
