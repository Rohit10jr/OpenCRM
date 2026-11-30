"""A ToDo notifies its assignee (specs/ASSIGNMENTS.md section 4, "The notification contract").

The old notification tests (`backend/tests/test_assignment_notifications.py`, six) need
CRM Lead and CRM Task, so they come with SALES (tests 1, 2, 3, 5) and ACTIVITIES (4, 6).
Until then: the text and the redirect, which are pure functions copied from the old
`async_signals.py:266-316`, against the old output byte for byte; and that a ToDo outside
Lead, Deal and Task, or on a missing document, notifies nobody.
"""

from types import SimpleNamespace

import pytest

from activities.models import ToDo
from activities.todo_notifications import (
    get_notification_text,
    get_redirect_to_doc,
    notify_assigned_user,
)
from notifications.models import CRMNotification
from tests_support.models import Widget

OWNER = "Ada Lovelace"
BOLD_OWNER = f'<span class="font-medium text-ink-gray-9">{OWNER}</span>'


def todo(reference_type, reference_name="REF-1"):
    return SimpleNamespace(reference_type=reference_type, reference_name=reference_name)


def test_a_lead_assignment_text_is_the_old_html():
    lead = SimpleNamespace(lead_name="Grace Hopper")
    assert get_notification_text(OWNER, todo("CRM Lead"), lead) == f"""
            <div class="mb-2 leading-5 text-ink-gray-5">
                <span class="font-medium text-ink-gray-9">{OWNER}</span>
                <span>assigned a lead <span class="font-medium text-ink-gray-9">Grace Hopper</span> to you</span>
            </div>
        """


def test_a_deal_removal_text_names_the_organization_first():
    deal = SimpleNamespace(organization_id="Acme", lead_name="Grace Hopper")
    assert get_notification_text(OWNER, todo("CRM Deal"), deal, is_cancelled=True) == f"""
                <div class="mb-2 leading-5 text-ink-gray-5">
                    <span>Your assignment on deal <span class="font-medium text-ink-gray-9">Acme</span> has been removed by {BOLD_OWNER}</span>
                </div>
            """


def test_a_deal_without_an_organization_or_lead_name_uses_its_name():
    deal = SimpleNamespace(organization_id=None, lead_name=None)
    assert '<span class="font-medium text-ink-gray-9">D-9</span>' in get_notification_text(
        OWNER, todo("CRM Deal", "D-9"), deal
    )


def test_a_task_text_names_its_title():
    task = SimpleNamespace(title="Call back")
    text = get_notification_text(OWNER, todo("CRM Task"), task)
    assert text == f"""
            <div class="mb-2 leading-5 text-ink-gray-5">
                <span class="font-medium text-ink-gray-9">{OWNER}</span>
                <span>assigned a new task <span class="font-medium text-ink-gray-9">Call back</span> to you</span>
            </div>
        """


def test_any_other_doctype_has_no_text():
    assert get_notification_text(OWNER, todo("Contact"), SimpleNamespace()) == ""


def test_a_tasks_notification_lands_on_its_lead_or_deal():
    task = SimpleNamespace(reference_doctype="CRM Deal", reference_docname="D-1")
    assert get_redirect_to_doc(todo("CRM Task", "T-1"), task) == ("CRM Deal", "D-1")
    assert get_redirect_to_doc(todo("CRM Lead", "L-1"), SimpleNamespace()) == ("CRM Lead", "L-1")


@pytest.mark.django_db
def test_a_todo_outside_lead_deal_and_task_notifies_nobody(alice, bob):
    widget = Widget(widget_name="Target")
    widget.save(user=alice)
    row = ToDo(reference_type=Widget.DOCTYPE, reference_name=widget.name, allocated_to=alice)
    row.save(user=bob)
    row.status = "Cancelled"
    row.save(user=bob)
    assert not CRMNotification.objects.exists()


@pytest.mark.django_db
def test_a_raw_insert_and_a_raw_cancellation_notify_too(monkeypatch, alice, bob):
    """Codex R-33: raw saves are not skipped, as the old receiver skips none. Lead, Deal
    and Task don't exist yet, so the support Widget stands in for an assignable doctype
    here only to reach the receiver."""
    from activities import todo_notifications

    monkeypatch.setattr(todo_notifications, "ASSIGNABLE", (Widget.DOCTYPE,))
    widget = Widget(widget_name="Target")
    widget.save(user=alice)
    row = ToDo(
        name="raw-todo", reference_type=Widget.DOCTYPE, reference_name=widget.name,
        allocated_to=alice, owner_id=bob.name, modified_by_id=bob.name,
    )
    row.save_base(raw=True)
    assert CRMNotification.objects.count() == 1

    row.status = "Cancelled"
    row.save_base(raw=True)
    messages = list(CRMNotification.objects.order_by("creation").values_list("message", flat=True))
    assert len(messages) == 2 and "has been removed by" in messages[1]


@pytest.mark.django_db
def test_a_missing_or_unknown_reference_notifies_nobody(alice, bob):
    for reference_type in ("CRM Lead", "No Such DocType"):
        row = SimpleNamespace(
            reference_type=reference_type, reference_name="gone",
            allocated_to_id=alice.name, assigned_by_id=None,
        )
        notify_assigned_user(row, acting_user=bob.name)
    assert not CRMNotification.objects.exists()
