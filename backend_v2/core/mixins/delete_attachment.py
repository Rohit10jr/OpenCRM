"""The delete-attachment action a document resource opts in to (specs/ACTIVITIES.md §3.7, §5;
act-7).

The old `crm.api.delete_attachment` (`backend/crm_app/api/misc.py:126-146`) took the doctype
and the document name as data. Here both come from the URL (S24):
`POST <resource>/<name>/delete-attachment/`, `file_url` in the body. The checks keep the old
order and message: the record must exist and the resource's own object rule must allow
**write** on it, else 403 "You don't have permission to delete this attachment" for both. The
old 417 "DocType {dt} not found" cannot happen, the resource being the URL's.

Only POST is served. The old path was registered for DELETE too, but the old dispatcher has
no delete handler, so a DELETE never reached the function (spec §3.7); here it is 405.

The work is `activities.attachments.delete_attachment`, imported when the action runs, as
`UploadMixin` imports `activities.files`: `core` is imported by every app.
"""

from rest_framework.decorators import action
from rest_framework.response import Response

from core.exceptions import PermissionError
from core.inputs import build_payload
from core.query import by_name
from core.renderers import Envelope
from core.translate import _


class DeleteAttachmentMixin:
    """Add `POST <resource>/<name>/delete-attachment/` to a document resource."""

    @action(detail=True, methods=("post",), url_path="delete-attachment")
    def delete_attachment(self, request, *args, **kwargs):
        from activities.attachments import delete_attachment

        name = str(self.kwargs[self.lookup_url_kwarg or self.lookup_field])
        document = by_name(self.document_model, name).first()
        if document is None or self.has_object_rule(request.user, document, "write") is False:
            raise PermissionError(_("You don't have permission to delete this attachment"))
        file_url = build_payload(request).get("file_url")
        # Absent (or null), nothing is deleted: the old call raised on the missing argument,
        # a 500 (`backend/crm_app/api/misc.py:126`, `frappe_core/method_views.py:63`;
        # proposed PE-58). An explicit "" is the old filter, as sent.
        if file_url is not None:
            delete_attachment(self.document_type, name, str(file_url))
        return Response(Envelope(None, "message"))
