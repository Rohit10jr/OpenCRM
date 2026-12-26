"""Bulk deletion through an opted-in resource's policy, item by item (DECISIONS 69;
PE-40).

Each existing item is authorized and deleted on its own, in its own transaction: an item
the caller may not delete, or one a link still names, is reported with its refusal and
the others still go. Upstream's `delete_bulk` does the same and shows the failures by a
realtime message (v15 `frappe/desk/reportview.py:631-661`); the answer here carries them.
"""

from django.conf import settings
from django.db import transaction
from django.db.models import ProtectedError, RestrictedError
from rest_framework.decorators import action
from rest_framework.response import Response

from core.children import (
    children_and_references_handled,
    delete_polymorphic_children_batch,
    delete_references_batch,
)
from core.delete import check_dynamic_links_batch, check_static_links_batch, may_delete
from core.doctypes import doctype_of
from core.exceptions import APIError, link_exists_error, throw
from core.inputs import build_payload
from core.mixins.bulk_update import viewset_path
from core.mixins.linked import (
    _clear_contact,
    _clear_link_fields,
    _clear_reference,
    delete_if_permitted,
    linked_documents,
)
from core.query import parse_json_param
from core.renderers import Envelope
from core.resources import rules_for
from core.translate import _

BULK_DELETE_ENQUEUE_THRESHOLD = 10


def _refusal(viewset_class, name) -> str:
    return _("No permission to delete {0} {1}").format(
        doctype_of(viewset_class.serializer_class.Meta.model), name
    )


def existing_names(viewset_class, names) -> list[str]:
    """The names that exist, in the order sent; a missing name is dropped, as before."""
    model = viewset_class.serializer_class.Meta.model
    found = {str(pk) for pk in model._default_manager.filter(pk__in=names).values_list("pk", flat=True)}
    seen = set()
    ordered = []
    for name in names:
        if name in found and name not in seen:
            seen.add(name)
            ordered.append(name)
    return ordered


def _authorized(viewset_class, user, instance, visible) -> bool:
    """One item, as the record route's delete asks (`may_delete`, A-90 item 11 with
    Codex R-8 finding 3), and only one the caller can list."""
    if user is None or not getattr(user, "is_authenticated", False):
        return False
    if str(instance.pk) not in visible:
        return False
    return may_delete(viewset_class, user, instance)


def _message(exc) -> str:
    if isinstance(exc, (ProtectedError, RestrictedError)):
        return link_exists_error(exc).message
    return getattr(exc, "message", None) or str(exc)


def _delete_one(viewset_class, instance, user, delete_linked, urlconf) -> None:
    """Clear the item's writable links, optionally delete its linked documents, then the
    item itself after the static and dynamic checks."""
    model = type(instance)
    targets = [str(instance.pk)]
    for _source_doctype, linked in linked_documents(model, targets, user, urlconf):
        rules = rules_for(type(linked), urlconf)
        if rules is None or rules.has_object_rule(user, linked, "write") is False:
            continue
        if viewset_class.bulk_delete_remove_contact:
            _clear_contact(linked, urlconf)
        else:
            _clear_reference(linked)
            _clear_link_fields(linked, model, targets[0])
        if delete_linked:
            delete_if_permitted(rules, user, linked)
    target = model._default_manager.filter(pk=instance.pk)
    check_static_links_batch(list(target))
    check_dynamic_links_batch(list(target))
    delete_polymorphic_children_batch(model, targets)
    delete_references_batch(doctype_of(model), targets)
    with children_and_references_handled():
        target.delete()


#: Upstream publishes a `progress` event per deleted item only in a pass of this many items
#: or more (v15 reportview.py:636).
PROGRESS_THRESHOLD = 5


def _publish_progress(user, doctype, position, total, name) -> None:
    """Upstream's `progress` event, to the requester only (reportview.py:636-643)."""
    if user is None or total < PROGRESS_THRESHOLD:
        return
    from core import realtime

    realtime.publish(
        "progress",
        {
            "progress": [position, total],
            "title": _("Deleting {0}").format(doctype),
            "description": name,
        },
        user=user.name,
    )


def _publish_outcome(user, undeleted) -> None:
    """Upstream's closing `msgprint`, sent once after the last pass, to the requester only
    (`frappe/realtime.py` sends a user-less `msgprint` to the session user;
    reportview.py:652-666). Its payload is exactly `{message, title}`."""
    if user is None:
        return
    from core import realtime

    if undeleted:
        message = {
            "message": _("Failed to delete {0} documents: {1}").format(
                len(undeleted), ", ".join(undeleted)
            ),
            "title": _("Bulk Operation Failed"),
        }
    else:
        message = {
            "message": _("Deleted all documents successfully"),
            "title": _("Bulk Operation Successful"),
        }
    realtime.publish("msgprint", message, user=user.name)


def perform_bulk_delete(viewset_class, names, user, delete_linked=False, urlconf=None) -> dict:
    """Delete each existing item in its own transaction; answer `{"deleted": [...],
    "failed": [{"name": ..., "message": ...}]}` in the order sent, each message the
    item's exact refusal.

    The passes run over every name sent, as upstream's `delete_bulk` does, so its realtime
    messages count as upstream's: a refused item is undeleted and named, and a missing
    name counts as deleted (`delete_doc`'s `ignore_missing`). The answer is PE-40's: a
    missing name is in neither list, and a refused one is in `failed`."""
    model = viewset_class.serializer_class.Meta.model
    doctype = doctype_of(model)
    # The passes walk the list as sent, repeats included, as upstream's does (Codex R-32);
    # the unique existing names serve the lookup and the answer.
    sent = [str(name) for name in names]
    names = existing_names(viewset_class, sent)
    instances = {str(i.pk): i for i in model._default_manager.filter(pk__in=names)}
    visible_rows = model._default_manager.filter(pk__in=names)
    list_rule = viewset_class.list_rule(user) if user is not None else None
    if list_rule is not None:
        visible_rows = visible_rows.filter(list_rule)
    visible = {str(pk) for pk in visible_rows.values_list("pk", flat=True)}

    messages = {}
    refused = set()
    for name in names:
        if not _authorized(viewset_class, user, instances[name], visible):
            messages[name] = _refusal(viewset_class, name)
            refused.add(name)

    # As upstream's delete_bulk (v15 reportview.py:631-661, A-91 F6): the items in
    # reverse order, then the undeleted ones again while a pass deletes something, so a
    # record another item of the batch names goes once that item has gone.
    pending = sorted(sent, reverse=True)
    done = set()
    undeleted = []
    while pending:
        undeleted = []
        total = len(pending)
        for position, name in enumerate(pending, start=1):
            if name in refused:
                undeleted.append(name)
                continue
            if name not in instances or name in done:
                # Missing, or a repeat of one already deleted: upstream's `delete_doc`
                # passes over it (`ignore_missing`), so it counts as deleted.
                _publish_progress(user, doctype, position, total, name)
                continue
            try:
                with transaction.atomic():
                    _delete_one(viewset_class, instances[name], user, delete_linked, urlconf)
                    # Before the item's commit, as upstream.
                    _publish_progress(user, doctype, position, total, name)
            except (APIError, ProtectedError, RestrictedError) as exc:
                messages[name] = _message(exc)
                undeleted.append(name)
                continue
            messages.pop(name, None)
            done.add(name)
        if len(undeleted) == len(pending):
            break
        pending = undeleted
    _publish_outcome(user, undeleted)

    # Both lists in the order sent, whatever order the passes deleted in.
    return {
        "deleted": [name for name in names if name in done],
        "failed": [{"name": name, "message": messages[name]} for name in names if name in messages],
    }


class BulkDeleteMixin:
    """Add the collection ``bulk-delete`` action to a document resource."""

    bulk_delete_remove_contact = False

    @action(detail=False, methods=("post",), url_path="bulk-delete")
    def bulk_delete(self, request):
        urlconf = getattr(request, "urlconf", None) or settings.ROOT_URLCONF
        inputs = build_payload(request)
        parsed = parse_json_param(inputs.get("items"), []) or []
        if not parsed:
            throw(_("Items are required"))
        if not isinstance(parsed, list):
            throw(_("Items must be a list"))

        names = [str(item) for item in parsed]
        delete_linked = bool(inputs.get("delete_linked", False))
        existing = existing_names(type(self), names)
        if len(existing) > BULK_DELETE_ENQUEUE_THRESHOLD:
            from core.tasks import delete_bulk_docs

            # Answered before any item is tried, as upstream's queued delete_items
            # (v15 reportview.py:624-626). The worker gets every name sent, as upstream's
            # does, and reports to the requester by the realtime `progress` and
            # `msgprint` events; its `{deleted, failed}` result reaches no one (PE-40).
            delete_bulk_docs.delay(viewset_path(type(self)), names, delete_linked, request.user.name, urlconf)
            return Response(Envelope("success", "message"))
        result = perform_bulk_delete(type(self), names, request.user, delete_linked, urlconf)
        return Response(Envelope(result, "message"))
