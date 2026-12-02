"""Comment's, Communication's and File's receivers, and attach-on-save (ACTIVITIES act-4 to act-7).

What a Comment's save and delete do besides the row itself (specs/ACTIVITIES.md §3.1, §3.5):

- **`_comments`** (old `frappe_core/doc_caches.py:28-91`, connected `:148-154`): the parent's
  cache, rebuilt from its Comment rows on every Comment save and delete, with a plain
  `update()` that never bumps `modified`. Only rows of type `Comment` with content, oldest
  first, the last 100, each `{comment, by, name}`; the comment cut at 97 characters plus
  "..." when over 100 (upstream `comment.py:127-146`, `:195`).
- **The parent rises** (old `crm_app/async_signals.py:21-54`, `:110-120`): inserting a
  `Comment`-type row on a CRM Lead or CRM Deal queues `update_modified_background`, when FCRM
  Settings' `update_timestamp_on_new_communication` is on (no settings row means on).
- **`docinfo_update`** (old `:57-107`): every save of type Comment, Like, Assignment or
  Attachment tells whoever has the parent open, `{doc: {name, reference_doctype,
  reference_name}, key, action}`, `action` "add" on insert and "update" after; not on
  delete, as `backend/` connects post_save only (`:414`).

What a Communication's save does (old `async_signals.py:123-205`; upstream
`crm/utils/__init__.py:261-290`, `on_communication_update`, wired `crm/hooks.py:168-171`):

- **One column write on its CRM Lead or CRM Deal**, on every save, the first included, by
  `update()`: no save, so no validation, no SLA engine and no `modified_by` (SLA's seam,
  `specs/SLA.md:235-236`). `modified` is set to now when `update_timestamp_on_new_communication`
  is on; `communication_status` is set to Open (a Received one, `auto_reopen_on_new_communication`)
  or Replied (a Sent one, `auto_mark_replied_on_response`), only when this communication is the
  parent's latest by `creation`, and only when that status row exists.
- **`docinfo_update`** with key `communications` to the parent's subscribers, on every save,
  whatever the parent's doctype, as the old receiver.

The events, and a comment's queued bump, go out **when the transaction commits** (PE-47,
extended by the supervisor on the owner's behalf, `temp` A-162, and to a communication's event
in act-5): `backend/` sends them inside the save, so a listener could read before the row is
there, and a rolled-back save still announced itself. A communication's column write is not
an event but part of the write, so it stays in the save, as `backend/`, and rolls back with it.
"""

import logging

from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models.signals import post_delete, post_save, pre_delete
from django.utils import timezone

from core import realtime
from core.doctypes import declared_doctypes, doctype_of, is_child_table, model_for_doctype

logger = logging.getLogger(__name__)

#: `comment.py:130-131`: the preview is truncated, not the stored comment.
COMMENT_PREVIEW_LIMIT = 100
COMMENT_PREVIEW_KEEP = 97
#: `comment.py:195`: only the last 100 entries are cached.
COMMENT_CACHE_LIMIT = 100

#: `crm/utils/__init__.py:165`: only these two ever bump.
TIMESTAMP_DOCTYPES = ("CRM Lead", "CRM Deal")

#: `comment.py`'s `comment_type` -> docinfo key (old `async_signals.py:60-65`).
DOCINFO_KEYS = {
    "Comment": "comments",
    "Like": "like_logs",
    "Assignment": "assignments",
    "Attachment": "attachments",
}
#: A communication's docinfo key (old `async_signals.py:205`).
COMMUNICATIONS_KEY = "communications"


def _truncate(content: str) -> str:
    content = content or ""
    if len(content) > COMMENT_PREVIEW_LIMIT:
        return content[:COMMENT_PREVIEW_KEEP] + "..."
    return content


def rebuild_comment_cache(doctype: str, name) -> list | None:
    """Recompute one document's `_comments` from its Comment rows (old
    `doc_caches.py:48-91`), with a plain update: a cache refresh must not bump `modified` or
    re-stamp `modified_by`. None when the doctype has no model or no cache column."""
    from activities.models import Comment

    model = model_for_doctype(doctype) if doctype else None
    if model is None or not hasattr(model, "_comments"):
        return None
    rows = (
        Comment._default_manager.filter(
            reference_doctype=doctype, reference_name=str(name), comment_type="Comment"
        )
        .exclude(content="")
        .order_by("creation")
    )
    cached = [
        {
            "comment": _truncate(row.content),
            # `comment_email`, else the owner (`comment.py:146`).
            "by": row.comment_email or row.owner_id or "",
            "name": row.pk,
        }
        for row in rows
    ][-COMMENT_CACHE_LIMIT:]
    model._default_manager.filter(pk=name).update(_comments=cached)
    return cached


def timestamp_updates_enabled() -> bool:
    """FCRM Settings' `update_timestamp_on_new_communication` (old `async_signals.py:25-38`;
    `crm/utils/__init__.py:158-160`). No settings row yet means nobody has opted out."""
    from configuration.models import FCRMSettings

    value = FCRMSettings._default_manager.values_list(
        "update_timestamp_on_new_communication", flat=True
    ).first()
    return True if value is None else bool(value)


def should_update_modified(reference_doctype: str, reference_name: str) -> bool:
    """`crm/utils/__init__.py:158-171`, in order (old `async_signals.py:41-47`)."""
    if not (reference_doctype and reference_name):
        return False
    if reference_doctype not in TIMESTAMP_DOCTYPES:
        return False
    return timestamp_updates_enabled()


def _docinfo_snapshot(row, key: str, created: bool) -> tuple:
    """What `docinfo_update` announces, taken at the save: the event is sent on commit, and a
    later save in the same transaction must not change what an earlier one announces (Codex
    R-58)."""
    return (str(row.pk), row.reference_doctype, str(row.reference_name), key, "add" if created else "update")


def _publish_docinfo(name: str, reference_doctype: str, reference_name: str, key: str, action: str) -> None:
    """`docinfo_update` to the parent's subscribers (old `async_signals.py:68-107`). The
    payload is the three fields `Activities.vue:590-596` reads, not the serialised row."""
    if not (reference_doctype and reference_name and key):
        return
    realtime.publish_to_doc(
        reference_doctype,
        reference_name,
        "docinfo_update",
        message={
            "doc": {"name": name, "reference_doctype": reference_doctype, "reference_name": reference_name},
            "key": key,
            "action": action,
        },
    )


def on_comment_save(sender, instance, created, **kwargs):
    """The old `doc_caches._on_comment_write` (save half) and
    `async_signals.on_comment_insert` (`:110-120`)."""
    if instance.reference_doctype and instance.reference_name:
        rebuild_comment_cache(instance.reference_doctype, instance.reference_name)
    if created and instance.comment_type == "Comment":
        if should_update_modified(instance.reference_doctype, instance.reference_name):
            from activities.tasks import update_modified_background

            doctype, name = instance.reference_doctype, str(instance.reference_name)
            transaction.on_commit(lambda: update_modified_background.delay(doctype, name))
    key = DOCINFO_KEYS.get(instance.comment_type)
    if key:
        snapshot = _docinfo_snapshot(instance, key, created)
        transaction.on_commit(lambda: _publish_docinfo(*snapshot))


def on_comment_delete(sender, instance, **kwargs):
    """The old `doc_caches._on_comment_write` (delete half): queryset deletes included, as
    Django sends post_delete per row once a receiver is connected."""
    if instance.reference_doctype and instance.reference_name:
        rebuild_comment_cache(instance.reference_doctype, instance.reference_name)


# -- Communication (act-5) --------------------------------------------------------------------


def communication_status_for(instance) -> str | None:
    """`_get_communication_status` (`crm/utils/__init__.py:174-193`; old
    `async_signals.py:123-147`): Open for a Received communication when
    `auto_reopen_on_new_communication` is on, Replied for a Sent one when
    `auto_mark_replied_on_response` is on (FINDINGS 60). Both are off by default, and no
    settings row means both off."""
    if not (instance.reference_doctype and instance.reference_name):
        return None
    if instance.sent_or_received not in ("Sent", "Received"):
        return None
    from configuration.models import FCRMSettings

    auto_reopen, auto_replied = FCRMSettings._default_manager.values_list(
        "auto_reopen_on_new_communication", "auto_mark_replied_on_response"
    ).first() or (False, False)
    if instance.sent_or_received == "Received" and auto_reopen:
        return "Open"
    if instance.sent_or_received == "Sent" and auto_replied:
        return "Replied"
    return None


def apply_communication_update(instance) -> None:
    """`on_communication_update` (old `async_signals.py:150-199`): one column write on the
    lead or deal (`frappe.db.set_value(..., update_modified=False)` upstream), in this save.

    The status moves only when this communication is the parent's latest (`frappe.get_last_doc`,
    `creation desc`), so an older thread edited later does not undo what a newer one set. A
    status the `CRM Communication Status` table lacks is skipped and logged: the column is a
    foreign key, where upstream's `set_value` would store the dangling name (`sla/0002` writes
    both rows)."""
    doctype, name = instance.reference_doctype, instance.reference_name
    if not (doctype and name) or doctype not in TIMESTAMP_DOCTYPES:
        return
    from activities.models import Communication
    from sla.models import CRMCommunicationStatus

    values: dict = {}
    if timestamp_updates_enabled():
        values["modified"] = timezone.now()
    status = communication_status_for(instance)
    if status:
        latest = (
            Communication._default_manager.filter(reference_doctype=doctype, reference_name=name)
            .order_by("-creation")
            .values_list("pk", flat=True)
            .first()
        )
        if latest == instance.pk:
            if CRMCommunicationStatus._default_manager.filter(pk=status).exists():
                values["communication_status_id"] = status
            else:
                logger.warning("communication status %r is not a CRM Communication Status", status)
    model = model_for_doctype(doctype)
    if values and model is not None:
        model._default_manager.filter(pk=name).update(**values)


def on_communication_save(sender, instance, created, **kwargs):
    """The old `async_signals.on_communication_write` (`:202-205`): the column write in the
    save, the event on commit (PE-47)."""
    apply_communication_update(instance)
    snapshot = _docinfo_snapshot(instance, COMMUNICATIONS_KEY, created)
    transaction.on_commit(lambda: _publish_docinfo(*snapshot))


def on_file_delete(sender, instance, **kwargs):
    """The old `_file_deleting` (`frappe_platform/models.py:1371-1378`): a File row on its way
    out takes its bytes, unless another row still names them. A receiver, not `File.delete`
    alone, so the cleanup table's queryset delete of a parent's files is covered."""
    instance._delete_file_on_disk()


# -- Attach-on-save (act-7) --------------------------------------------------------------------


def _saved_by(instance):
    """The user a document's save ran as: the `modified_by` that save just stamped. `User`
    keeps no stamps; its save keeps the `user` it was handed (`accounts/models.py`), and with
    none the user's own row stands in."""
    if isinstance(instance, get_user_model()):
        return getattr(instance, "_saved_by", None) or instance.pk
    return getattr(instance, "modified_by_id", None)


def on_attach_field_save(sender, instance, raw=False, **kwargs):
    """The old receiver (`files.py:269-272`): the files the Attach fields name become this
    document's attachments."""
    if raw:
        return
    from activities.attachments import attach_files_to_document

    attach_files_to_document(instance, doctype_of(sender), sender.ATTACH_FIELDS, user=_saved_by(instance))


def connect_signals() -> None:
    from activities.models import Comment, Communication, File

    post_save.connect(on_comment_save, sender=Comment, dispatch_uid="activities.comment.save")
    post_delete.connect(on_comment_delete, sender=Comment, dispatch_uid="activities.comment.delete")
    post_save.connect(
        on_communication_save, sender=Communication, dispatch_uid="activities.communication.save"
    )
    pre_delete.connect(on_file_delete, sender=File, dispatch_uid="activities.file.delete")
    # Only a model that declares an Attach field gets the receiver (old `files.py:259-267`);
    # `tests/test_attach_on_save.py` holds `ATTACH_FIELDS` equal to the field metadata.
    for model in declared_doctypes().values():
        if getattr(model, "ATTACH_FIELDS", ()) and not is_child_table(model):
            post_save.connect(
                on_attach_field_save, sender=model, dispatch_uid=f"activities.attach.{model._meta.label}"
            )
