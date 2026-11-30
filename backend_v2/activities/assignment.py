"""`_assign` <-> ToDo, and the assignment helpers (specs/ASSIGNMENTS.md sections 3-5).

Ported from `backend/frappe_core/assignment.py`. **An assignment is a ToDo row**; a
document's `_assign` is only a display cache of it, rebuilt on every ToDo save and delete.
Permission code reads ToDo, never `_assign`.

The two definitions of "assigned" differ on purpose:

- **display** (`_assign`, `get_assigned_users`) leaves out Closed and Cancelled;
- **permission** (`for_permission=True`) leaves out only Cancelled. Its one consumer is the
  Lead/Deal hierarchy rule (SALES), so a Closed ToDo grants access there and nowhere else.

What the old helpers leave out of upstream's `assign_to.py` (the permission check, a
caller's priority, following and sharing, the duplicate messages, upstream's own
notification, the assignee-list answer) is not added here: the old backend is the
contract.
"""

from __future__ import annotations

import json

from django.db.models.signals import post_delete, post_save, pre_save
from django.utils import timezone

from core.doctypes import model_for_doctype

#: Statuses that keep a ToDo out of the `_assign` cache (`crm/api/doc.py:614`,
#: `frappe/desk/form/assign_to.py:37,163`).
INACTIVE_FOR_DISPLAY = ("Closed", "Cancelled")

#: Statuses that revoke access (`crm/permissions/org_hierarchy.py:47,58`).
INACTIVE_FOR_PERMISSION = ("Cancelled",)

_DEFAULT_DATE = object()


def _todo_model():
    from activities.models import ToDo

    return ToDo


def get_assigned_users(doctype: str, name, *, for_permission: bool = False) -> list[str]:
    """The users assigned to a document, read from ToDo, never from `_assign`, in the
    ToDo rows' order, each once."""
    excluded = INACTIVE_FOR_PERMISSION if for_permission else INACTIVE_FOR_DISPLAY
    rows = (
        _todo_model()
        ._default_manager.filter(reference_type=doctype, reference_name=str(name))
        .exclude(status__in=excluded)
        .values_list("allocated_to", flat=True)
    )
    return [user for user in dict.fromkeys(rows) if user]


def rebuild_assign_cache(doctype: str, name) -> list[str] | None:
    """Recompute one document's `_assign` from its ToDo rows, with a plain update: a cache
    refresh must not bump `modified` or re-stamp `modified_by`."""
    model = model_for_doctype(doctype) if doctype else None
    if model is None or not hasattr(model, "_assign"):
        return None
    users = get_assigned_users(doctype, name)
    model._default_manager.filter(pk=name).update(_assign=users)
    return users


def assign_to_user(
    doctype: str,
    name,
    user: str,
    *,
    by: str | None,
    description: str = "",
    assignment_rule: str | None = None,
    date=_DEFAULT_DATE,
) -> bool:
    """`frappe.desk.form.assign_to._add` as the old backend has it (`assignment.py:155-214`).

    Creates the ToDo that *is* the assignment: True if one was created, False if `user`
    already has an Open one on this document (upstream skips silently). `by` is the acting
    user, the ToDo's `assigned_by` (S16); it may be None (PE-46), and the row is then saved
    as Administrator. The `_assign` cache updates itself from the ToDo's save."""
    from accounts.roles import ADMINISTRATOR

    ToDo = _todo_model()
    if ToDo._default_manager.filter(
        reference_type=doctype, reference_name=str(name), status="Open", allocated_to=user
    ).exists():
        return False
    if date is _DEFAULT_DATE:
        date = timezone.localdate()
    ToDo(
        allocated_to_id=user,
        reference_type=doctype,
        reference_name=str(name),
        status="Open",
        description=description or f"Assignment for {doctype} {name}",
        priority="Medium",
        date=date,
        assigned_by_id=by,
        assignment_rule=assignment_rule,
    ).save(user=by or ADMINISTRATOR)
    return True


def cancel_assignment(doctype: str, name, users: list[str], *, by, status: str = "Cancelled") -> int:
    """`frappe.desk.form.assign_to.set_status` as the old backend has it
    (`assignment.py:217-249`): every ToDo of those users not already in `status`, saved
    row by row so the cache and the side effects run. Cancels rather than deletes: a
    Cancelled ToDo grants no access and keeps the record. Answers the count."""
    if not users:
        return 0
    todos = (
        _todo_model()
        ._default_manager.filter(
            reference_type=doctype, reference_name=str(name), allocated_to__in=list(users)
        )
        .exclude(status=status)
    )
    updated = 0
    for todo in list(todos):
        todo.status = status
        todo.save(user=by)
        updated += 1
    return updated


def parse_assign(value) -> list[str]:
    """An `_assign` value that may be a JSON string (Frappe) or a list (here)."""
    if value in (None, ""):
        return []
    if isinstance(value, list):
        return list(value)
    if isinstance(value, str):
        try:
            parsed = json.loads(value)
        except ValueError:
            return []
        return parsed if isinstance(parsed, list) else []
    return []


# -- the cache upkeep ------------------------------------------------------------------------


def _reference_of(instance) -> tuple:
    return (instance.reference_type, instance.reference_name)


def _remember_previous(sender, instance, **kwargs):
    """Remember the reference and status before the write: a repointed ToDo must clear the
    old document's cache too, and the side effects need the previous status. A raw save
    (fixtures, loaddata) is not skipped, as the old receiver skips none (Codex R-33)."""
    instance._previous_reference = None
    instance._previous_status = None
    if instance._state.adding or instance.pk is None:
        return
    previous = (
        sender._default_manager.filter(pk=instance.pk)
        .values_list("reference_type", "reference_name", "status")
        .first()
    )
    if previous is None:
        return
    instance._previous_status = previous[2]
    if previous[:2] != _reference_of(instance):
        instance._previous_reference = previous[:2]


def _on_todo_write(sender, instance, **kwargs):
    targets = {_reference_of(instance)}
    previous = getattr(instance, "_previous_reference", None)
    if previous:
        targets.add(previous)
    for reference_type, reference_name in targets:
        if reference_type and reference_name:
            rebuild_assign_cache(reference_type, reference_name)
    instance._previous_reference = None


def connect_signals() -> None:
    ToDo = _todo_model()
    pre_save.connect(_remember_previous, sender=ToDo, dispatch_uid="activities.assignment.pre")
    post_save.connect(_on_todo_write, sender=ToDo, dispatch_uid="activities.assignment.save")
    post_delete.connect(_on_todo_write, sender=ToDo, dispatch_uid="activities.assignment.delete")
