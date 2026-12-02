"""Comment's receivers (ACTIVITIES act-4; act-5 adds Communication's).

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

The event and the queued bump go out **when the transaction commits** (PE-47, extended by the
supervisor on the owner's behalf, `temp` A-162): `backend/` sends them inside the save, so a
listener could read before the row is there, and a rolled-back save still announced itself.
"""

from django.db import transaction
from django.db.models.signals import post_delete, post_save

from core import realtime
from core.doctypes import model_for_doctype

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


def _publish_docinfo(name: str, reference_doctype: str, reference_name: str, key: str, action: str) -> None:
    """`docinfo_update` to the parent's subscribers (old `async_signals.py:68-107`). The
    payload is the three fields `Activities.vue:590-596` reads, not the serialised row. It
    takes the values as they were at the save, not the row: the event is sent on commit, and
    a later save in the same transaction must not change what an earlier one announces
    (Codex R-58)."""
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
        snapshot = (
            str(instance.pk),
            instance.reference_doctype,
            str(instance.reference_name),
            key,
            "add" if created else "update",
        )
        transaction.on_commit(lambda: _publish_docinfo(*snapshot))


def on_comment_delete(sender, instance, **kwargs):
    """The old `doc_caches._on_comment_write` (delete half): queryset deletes included, as
    Django sends post_delete per row once a receiver is connected."""
    if instance.reference_doctype and instance.reference_name:
        rebuild_comment_cache(instance.reference_doctype, instance.reference_name)


def connect_signals() -> None:
    from activities.models import Comment

    post_save.connect(on_comment_save, sender=Comment, dispatch_uid="activities.comment.save")
    post_delete.connect(on_comment_delete, sender=Comment, dispatch_uid="activities.comment.delete")
