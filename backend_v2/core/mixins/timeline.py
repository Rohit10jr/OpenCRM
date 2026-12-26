"""The timeline action a resource opts in to (specs/ACTIVITIES.md §3.7, §5, §8 row 5; act-8).

The old `crm.api.activities.get_activities` (`backend/crm_app/api/activities.py:370-469`) took
a name, looked for it as a Deal, then as a Lead. Here the resource is the URL's (S7, S24):
`GET leads/<name>/activities/` and `GET deals/<name>/activities/`, so a deal's name on the lead
route is a missing lead. The checks keep the old order and sentences (`_require_readable`,
`:370-377`): no such record, 404 "Document not found"; the resource's own rule refuses read,
403 "Not permitted". Only GET is served (the old path also took POST; a read is GET,
API_CONTRACT §5).

The work is `activities.timeline.get_activities`, imported when the action runs, as
`UploadMixin` imports `activities.files`.
"""

from rest_framework.decorators import action
from rest_framework.response import Response

from core.exceptions import DoesNotExistError, PermissionError
from core.query import by_name
from core.renderers import Envelope
from core.translate import _


class TimelineMixin:
    """Add `GET <resource>/<name>/activities/` to the Lead and Deal resources."""

    @action(detail=True, methods=("get",), url_path="activities")
    def timeline(self, request, *args, **kwargs):
        from activities.timeline import get_activities

        name = str(self.kwargs[self.lookup_url_kwarg or self.lookup_field])
        document = by_name(self.document_model, name).first()
        if document is None:
            raise DoesNotExistError(_("Document not found"))
        if self.has_object_rule(request.user, document, "read") is False:
            raise PermissionError(_("Not permitted"))
        return Response(Envelope(get_activities(self.document_type, document, user=request.user), "message"))
