"""The four assignment actions leads and deals opt in to (specs/ACTIVITIES.md §3.7, §5; act-10).

The old paths took the doctype, and the name, as data; here the resource is the URL's (S24):

- `POST <resource>/<name>/assign/`, the old `frappe.desk.form.assign_to.add`
  (`backend/crm_app/api/client.py:520-540`): `assign_to` (a list, its JSON text, or one name)
  and `description` in the body. Write on the record, with the record route's sentences (the
  old `_get_checked(..., "write")`, `client.py:97-104`): 404 "{doctype} {name} not found", 403
  "No permission for {doctype} {name}". A ToDo for each user who has no Open one on the record
  yet; the answer is the record's assignees afterwards (the display definition). No
  transaction around the loop, as the old one.
- `POST <resource>/bulk-assign/`, the old `assign_to.add_multiple` (`client.py:543-583`): `name`
  is the **list** of records (or its JSON text), with `assign_to` and `description`; the
  frontend's `bulk_assign` and `re_assign` are ignored, as the old `**extra`. One transaction:
  each record in turn is checked for write (the same 404 and 403) and assigned, and a missing
  or refused record undoes the whole call (`client.py:577-583`). Answers null.
- `POST <resource>/bulk-unassign/`, the old `assign_to.remove_multiple` (`client.py:586-623`):
  `names` (a list or its JSON text); `ignore_permissions` is ignored, as the old `**extra`. One
  transaction; per record, write, then the ToDo of every displayed assignee cancelled (every
  one, not upstream's first five, as `backend/`). Answers null.
- `POST <resource>/<name>/remove-assignments/`, the old `crm.api.doc.remove_assignments`
  (`backend/crm_app/api/doc.py:271-302`): `assignees` (a list, its JSON text, or one name).
  Empty, null before anything is asked (`doc.py:281-286`); absent, the same (PE-64: the old call
  failed on the missing argument). Then a missing record 417 "{doctype} {name} not found" and a
  refused write 403 "No permission for {doctype} {name}", the old order and sentences
  (`doc.py:295-300`); each named user's ToDos on the record cancelled, Closed ones too. Write on
  the record is always asked: `ignore_permissions` is accepted and ignored (spec §4). Answers
  null.

A cancelled ToDo is kept, never deleted. The acting user is the caller (S16): the ToDo's
`assigned_by` and the saves' writer. The work is `activities.assignment`'s (ASSIGNMENTS),
imported when an action runs, as the other mixins import theirs.
"""

from django.db import transaction
from rest_framework.decorators import action
from rest_framework.response import Response

from core.exceptions import DoesNotExistError, PermissionError, throw
from core.inputs import build_payload
from core.query import by_name, parse_json_param
from core.renderers import Envelope
from core.translate import _


def _users(value) -> list:
    """`assign_to` as the old calls read it (`client.py:532-534`, `:573-575`)."""
    users = parse_json_param(value, []) or []
    if isinstance(users, str):
        users = [users]
    return users


def _names(value) -> list:
    """A list of record names as the old bulk calls read it (`client.py:569-571`, `:614-616`)."""
    names = parse_json_param(value, []) or []
    if not isinstance(names, list):
        names = [names]
    return names


class AssignMixin:
    """Add `assign/`, `remove-assignments/`, `bulk-assign/` and `bulk-unassign/` to a resource."""

    def _record_for_write(self, name):
        """The old `_get_checked(doctype, name, "write")` (`client.py:97-104`) for a name from
        the body: the record route's sentences, asked of this resource's own rule."""
        document = by_name(self.document_model, name).first()
        if document is None:
            raise DoesNotExistError(_("{0} {1} not found").format(self.document_type, name))
        if self.has_object_rule(self.request.user, document, "write") is False:
            raise PermissionError(
                _("No permission for {0} {1}").format(self.document_type, name),
                title=_("Not Permitted"),
            )
        return document

    def _url_name(self) -> str:
        return str(self.kwargs[self.lookup_url_kwarg or self.lookup_field])

    @action(detail=True, methods=("post",), url_path="assign")
    def assign(self, request, *args, **kwargs):
        from activities.assignment import assign_to_user, get_assigned_users

        self._object_by_name("write")
        name = self._url_name()
        inputs = build_payload(request)
        for user in _users(inputs.get("assign_to")):
            assign_to_user(
                self.document_type, name, user, by=request.user.name, description=inputs.get("description", "")
            )
        return Response(Envelope(get_assigned_users(self.document_type, name), "message"))

    @action(detail=False, methods=("post",), url_path="bulk-assign")
    def bulk_assign(self, request):
        from activities.assignment import assign_to_user

        inputs = build_payload(request)
        names = _names(inputs.get("name"))
        users = _users(inputs.get("assign_to"))
        with transaction.atomic():
            for docname in names:
                self._record_for_write(docname)
                for user in users:
                    assign_to_user(
                        self.document_type, docname, user, by=request.user.name,
                        description=inputs.get("description", ""),
                    )
        return Response(Envelope(None, "message"))

    @action(detail=False, methods=("post",), url_path="bulk-unassign")
    def bulk_unassign(self, request):
        from activities.assignment import cancel_assignment, get_assigned_users

        names = _names(build_payload(request).get("names"))
        with transaction.atomic():
            for docname in names:
                self._record_for_write(docname)
                assigned = get_assigned_users(self.document_type, docname)
                if assigned:
                    cancel_assignment(self.document_type, docname, assigned, by=request.user.name)
        return Response(Envelope(None, "message"))

    @action(detail=True, methods=("post",), url_path="remove-assignments")
    def remove_assignments(self, request, *args, **kwargs):
        from activities.assignment import cancel_assignment

        assignees = parse_json_param(build_payload(request).get("assignees"), []) or []
        if isinstance(assignees, str):
            assignees = [assignees]
        if not assignees:
            return Response(Envelope(None, "message"))
        name = self._url_name()
        document = by_name(self.document_model, name).first()
        if document is None:
            throw(_("{0} {1} not found").format(self.document_type, name))
        if self.has_object_rule(request.user, document, "write") is False:
            raise PermissionError(_("No permission for {0} {1}").format(self.document_type, name))
        cancel_assignment(self.document_type, name, assignees, by=request.user.name)
        return Response(Envelope(None, "message"))
