"""A document's tags (specs/ACTIVITIES.md §3.1, §3.6; act-11): the old helpers of
`backend/frappe_core/doc_caches.py:94-145`, from upstream `frappe/desk/doctype/tag/tag.py:73-145`
(version-15 `DocTags`).

**`_user_tags` is the storage, not a cache.** Frappe has no per-document tag table: a
document's tags are its own `_user_tags` column, and the `Tag` table holds only the names they
draw from (`activities.models.Tag`). So nothing is rebuilt from rows, as `_comments` is.

The column holds the tags with a **leading comma** when there are any (`,urgent,vip`), as
upstream's `"," + ",".join(...)` (`tag.py:108-112`), kept exactly because a search on the
column matches `%,tag%`; de-duplicated, blanks dropped, and written with a plain `update()`: tagging is
not an edit, so `modified` and `modified_by` stay (`tag.py:114`, `update_modified=False`).

No route calls these, as `backend/` (spec §8 row 7: Tag is the resource only); the client
reads `_user_tags` on every record and may not write it (`core.serializers.READ_ONLY_FIELDS`).
`add_tag` takes the user who saves a missing `Tag` row (S16).
`add_tag` validates a new tag's name on save, as upstream's insert (`version-15:frappe/model/naming.py:136-181`; `temp` A-178).
"""

from core.query import by_name

from .models import Tag


def get_tags(document) -> list[str]:
    """The document's tags, as a list (old `doc_caches.py:97-100`; upstream `tag.py:83-85`)."""
    raw = (getattr(document, "_user_tags", "") or "").strip()
    return [tag for tag in raw.split(",") if tag]


def _write_tags(document, tags) -> str:
    """Store `tags` on the document by `update()` and answer the stored text (old
    `doc_caches.py:103-123`; upstream `tag.py:105-114`)."""
    unique_tags: list[str] = []
    for tag in tags:
        tag = (tag or "").strip()
        if tag and tag not in unique_tags:
            unique_tags.append(tag)

    value = ("," + ",".join(unique_tags)) if unique_tags else ""
    type(document)._default_manager.filter(pk=document.pk).update(_user_tags=value)
    document._user_tags = value
    return value


def add_tag(document, tag: str, *, user) -> str:
    """Add `tag` (case-sensitive) and save the `Tag` row when there is none, as `user` (old
    `doc_caches.py:126-134`; upstream `tag.py:87-94`, which asks `frappe.db.exists` first)."""
    tags = get_tags(document)
    if tag not in tags:
        tags.append(tag)
        if not by_name(Tag, tag).exists():
            Tag(name=tag).save(user=user)
    return _write_tags(document, tags)


def remove_tag(document, tag: str) -> str:
    """Remove `tag`, case-insensitively (old `doc_caches.py:137-140`; upstream `tag.py:96-99`).
    The `Tag` row stays: it is shared by every document that uses the name."""
    lowered = (tag or "").lower()
    return _write_tags(document, [t for t in get_tags(document) if t.lower() != lowered])


def remove_all_tags(document) -> str:
    """Clear the column (old `doc_caches.py:143-145`; upstream `tag.py:101-103`, called before a
    delete there; `backend/` wires it to nothing, nor does v2)."""
    return _write_tags(document, [])
