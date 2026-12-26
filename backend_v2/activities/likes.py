"""A like on a record (specs/ACTIVITIES.md §3.1, §3.7; act-8): the old `frappe.desk.like.toggle_like`
(`backend/crm_app/api/client.py:626-649`). `core.mixins.ToggleLikeMixin` finds the record and asks
its resource's rule for read (the old `_get_checked(..., "read")`: 404 "{doctype} {name} not
found", 403 "No permission for {doctype} {name}"), then calls `toggle_like`.

`_liked_by` is a cache, written with a plain `update()`: a like never bumps `modified` (which
would reorder every list sorted by it) nor stamps `modified_by`. As `backend/`, no `Like`
comment is written, so no `docinfo_update` goes out (upstream writes one; the old port does
not).
"""

#: `client.py:639`: what `add` must say, case-insensitively, to like; anything else unlikes.
LIKE_VALUES = ("yes", "1", "true")


def toggle_like(document, add, *, user) -> list:
    """Add or remove the caller in the record's `_liked_by`; the answer is the new list. A
    request that changes nothing writes nothing."""
    liked = list(document._liked_by or [])
    wants_like = str(add).lower() in LIKE_VALUES

    if wants_like and user.name not in liked:
        liked.append(user.name)
    elif not wants_like and user.name in liked:
        liked.remove(user.name)
    else:
        return liked

    type(document)._default_manager.filter(pk=document.pk).update(_liked_by=liked)
    return liked
