"""A ToDo notifies its assignee (specs/ASSIGNMENTS.md section 4, "The notification contract").

Ported from `backend/crm_app/async_signals.py:229-405` (upstream `crm/api/todo.py`). Only a
ToDo on a CRM Lead, CRM Deal or CRM Task notifies: assigning on insert, unless the ToDo is
already Cancelled, and removing on a change to Cancelled; closing and reopening notify
nothing. The referenced model is found through `core.doctypes.model_for_doctype`, so this
works for Lead, Deal and Task once SALES and ACTIVITIES build them, without importing them.

Not here: the Lead/Deal owner sync on the same writes (SALES connects its own handler).
`get_notification_text` is HTML the frontend renders, so it is kept byte for byte.
"""

from __future__ import annotations

from django.db.models.signals import post_save

from core.doctypes import model_for_doctype

ASSIGNABLE = ("CRM Lead", "CRM Deal", "CRM Task")


def _full_name(user: str | None) -> str:
    from accounts.models import User

    if not user:
        return ""
    return User._default_manager.filter(pk=user).values_list("full_name", flat=True).first() or user


def get_notification_text(owner: str, todo, reference_doc, is_cancelled: bool = False) -> str:
    """`crm/api/todo.py:get_notification_text`, verbatim."""
    name = todo.reference_name
    doctype = todo.reference_type
    if doctype.startswith("CRM "):
        doctype = doctype[4:].lower()
    if doctype in ("lead", "deal"):
        name = (
            getattr(reference_doc, "lead_name", None) or name
            if doctype == "lead"
            else getattr(reference_doc, "organization_id", None)
            or getattr(reference_doc, "lead_name", None)
            or name
        )
        bold_name = f'<span class="font-medium text-ink-gray-9">{name}</span>'
        bold_owner = f'<span class="font-medium text-ink-gray-9">{owner}</span>'
        if is_cancelled:
            return f"""
                <div class="mb-2 leading-5 text-ink-gray-5">
                    <span>Your assignment on {doctype} {bold_name} has been removed by {bold_owner}</span>
                </div>
            """
        return f"""
            <div class="mb-2 leading-5 text-ink-gray-5">
                <span class="font-medium text-ink-gray-9">{owner}</span>
                <span>assigned a {doctype} {bold_name} to you</span>
            </div>
        """
    if doctype == "task":
        bold_title = f'<span class="font-medium text-ink-gray-9">{reference_doc.title}</span>'
        bold_owner = f'<span class="font-medium text-ink-gray-9">{owner}</span>'
        if is_cancelled:
            return f"""
                <div class="mb-2 leading-5 text-ink-gray-5">
                    <span>Your assignment on task {bold_title} has been removed by {bold_owner}</span>
                </div>
            """
        return f"""
            <div class="mb-2 leading-5 text-ink-gray-5">
                <span class="font-medium text-ink-gray-9">{owner}</span>
                <span>assigned a new task {bold_title} to you</span>
            </div>
        """
    return ""


def get_redirect_to_doc(todo, reference_doc) -> tuple[str, str]:
    """A task's notification lands on the task's own lead or deal."""
    if todo.reference_type == "CRM Task":
        return reference_doc.reference_doctype, reference_doc.reference_docname
    return todo.reference_type, todo.reference_name


def notify_assigned_user(todo, *, acting_user: str | None, is_cancelled: bool = False) -> None:
    """`crm/api/todo.py:notify_assigned_user`, its two sentences verbatim. `acting_user` is
    the one who wrote the ToDo; the ToDo's `assigned_by` stands in when there is none."""
    from accounts.roles import ADMINISTRATOR
    from notifications.services import notify_user

    model = model_for_doctype(todo.reference_type)
    if model is None:
        return
    reference = model._default_manager.filter(pk=todo.reference_name).first()
    if reference is None:
        return
    actor = acting_user or todo.assigned_by_id
    owner = _full_name(actor)
    if is_cancelled:
        message = (
            f"Your assignment on {todo.reference_type} {todo.reference_name} "
            f"has been removed by {owner}"
        )
    else:
        message = f"{owner} assigned a {todo.reference_type} {todo.reference_name} to you"
    redirect_to_doctype, redirect_to_docname = get_redirect_to_doc(todo, reference)
    notify_user(
        {
            "owner": actor,
            "assigned_to": todo.allocated_to_id,
            "notification_type": "Assignment",
            "message": message,
            "notification_text": get_notification_text(owner, todo, reference, is_cancelled),
            "reference_doctype": todo.reference_type,
            "reference_docname": todo.reference_name,
            "redirect_to_doctype": redirect_to_doctype,
            "redirect_to_docname": redirect_to_docname,
        },
        # The notification row's writer; a ToDo with no actor at all is saved by the server.
        user=actor or ADMINISTRATOR,
    )


def on_todo_write(sender, instance, created, **kwargs):
    """`crm/api/todo.py:after_insert` and `on_update`, the notification half. A raw save is
    not skipped, as the old receiver skips none (Codex R-33)."""
    if not (instance.reference_name and instance.allocated_to_id):
        return
    if instance.reference_type not in ASSIGNABLE:
        return
    # The writer of this ToDo is the acting user (S16: its save's `user`).
    acting_user = instance.modified_by_id
    if created:
        # Upstream's after_insert ignores status, as nothing there inserts a Cancelled
        # ToDo; an assignment that never was notifies nobody.
        if instance.status != "Cancelled":
            notify_assigned_user(instance, acting_user=acting_user)
        return
    previous = getattr(instance, "_previous_status", None)
    if previous != instance.status and instance.status == "Cancelled":
        notify_assigned_user(instance, acting_user=acting_user, is_cancelled=True)


def connect_signals() -> None:
    from activities.models import ToDo

    post_save.connect(on_todo_write, sender=ToDo, dispatch_uid="activities.todo.notify")
