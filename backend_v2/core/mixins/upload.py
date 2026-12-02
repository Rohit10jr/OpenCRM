"""The upload action a document resource opts in to (specs/ACTIVITIES.md §5, §8 row 3; A-155).

The old `upload_file` (`backend/crm_app/api/upload.py:59-189`) took the doctype as a form
field. Here the resource comes from the URL (S24): `POST <resource>/upload/` attaches the file
to that resource's record named by `docname` (a saved name, a name not saved yet such as
`new-crm-lead-1`, or absent); `files/upload/` (`FileViewSet`, `upload_attaches = False`)
attaches it to nothing and checks no record. Every other multipart input is unchanged; a
`doctype` form field is ignored, the URL having replaced it.

The work is `activities.files.upload_file`, imported when the action runs: `core` is
imported by every app, and `activities` is installed wherever a resource is.
"""

from rest_framework.decorators import action
from rest_framework.response import Response

from core.exceptions import PermissionError
from core.inputs import build_payload
from core.query import by_name
from core.renderers import Envelope
from core.translate import _


class UploadMixin:
    """Add `POST <resource>/upload/` to a document resource."""

    #: False on `files/upload/`: a file attached to nothing, no record check.
    upload_attaches = True

    def check_upload_write(self, user, docname) -> None:
        """`handler.py:247-261` (old `upload.py:59-77`): write on the record `docname`
        names when it is saved, else write on a candidate instance of the resource (an
        empty one, as the old `_candidate_instance(entry, {})`), through this resource's own
        object rule; refused, 403 "Not permitted to write {doctype}"."""
        document = by_name(self.document_model, docname).first() if docname else None
        if document is None:
            document = self._candidate_instance({})
        if self.has_object_rule(user, document, "write") is False:
            raise PermissionError(
                _("Not permitted to write {0}").format(self.document_type),
                title=_("Not Permitted"),
            )

    @action(detail=False, methods=("post",), url_path="upload")
    def upload(self, request):
        from activities.files import upload_file

        attaches = self.upload_attaches
        result = upload_file(
            user=request.user,
            inputs=build_payload(request),
            upload=request.FILES.get("file"),
            doctype=self.document_type if attaches else "",
            check_write=(lambda docname: self.check_upload_write(request.user, docname)) if attaches else None,
        )
        return Response(Envelope(result, "message"))
