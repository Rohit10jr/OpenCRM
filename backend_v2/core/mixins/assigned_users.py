"""The assigned-users action a document resource opts in to (specs/ACTIVITIES.md §3.7, §5; act-10).

The old `crm.api.doc.get_assigned_users` (`backend/crm_app/api/doc.py:256-268`) took the doctype
and the name as data. Here both come from the URL (S24): `GET <resource>/<name>/assigned-users/`,
`default_assigned_to` in the query. The checks are the record route's, which are the old
`_require_readable` sentences (`doc.py:237-253`, called at `:264`): no such record, 404
"{doctype} {name} not found"; the resource's own rule refuses **read**, 403 "No permission for
{doctype} {name}". The old 404 "DocType {dt} not found" cannot happen, the resource being the
URL's.

The answer is the users with an assignment on the record that is neither Closed nor Cancelled,
read from ToDo in the rows' order (`activities.assignment.get_assigned_users`, the display
definition), or `[default_assigned_to]` when there is none and one was sent (`doc.py:265-267`).
GET only: a read (API_CONTRACT §5); the old path also took POST.

Every resource that takes an upload opts in (spec §5; `tests/guards/test_upload_opt_in.py`). The
work is `activities.assignment`'s, imported when the action runs, as `ToggleLikeMixin` imports
`activities.likes`: `core` is imported by every app.
"""

from rest_framework.decorators import action
from rest_framework.response import Response

from core.inputs import build_payload
from core.renderers import Envelope


class AssignedUsersMixin:
    """Add `GET <resource>/<name>/assigned-users/` to a document resource."""

    @action(detail=True, methods=("get",), url_path="assigned-users")
    def assigned_users(self, request, *args, **kwargs):
        from activities.assignment import get_assigned_users

        self._object_by_name("read")
        # The name as sent, as the old call passed it to the ToDo query (`doc.py:265`).
        name = str(self.kwargs[self.lookup_url_kwarg or self.lookup_field])
        users = get_assigned_users(self.document_type, name)
        default = build_payload(request).get("default_assigned_to")
        if not users and default:
            users = [default]
        return Response(Envelope(users, "message"))
