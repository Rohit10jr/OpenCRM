"""The add-comment action a resource opts in to (specs/ACTIVITIES.md §3.7, §5; act-8).

The old `crm.api.comment.add_comment` (`backend/crm_app/api/comment.py:117-170`) took the
doctype and the name as data. Here both come from the URL (S24): `POST <resource>/<name>/comments/`,
`content` and `attachments` in the body. The checks are the record route's, which are the old
sentences (`comment.py:135-146`): no such record, 404 "{doctype} {name} not found"; the
resource's own rule refuses **write**, 403 "No permission for {doctype} {name}". The old 404
"DocType {dt} not found" cannot happen, the resource being the URL's.

`content` absent: the old call raised on the missing argument, a 500 (the dispatcher passes
only the keys sent); here the comment is saved empty (proposed PE-59). The write is one
transaction, as the resource's create.

The work is `activities.comments.add_comment`, imported when the action runs.
"""

from django.db import transaction
from rest_framework.decorators import action
from rest_framework.response import Response

from core.inputs import build_payload
from core.renderers import Envelope


class AddCommentMixin:
    """Add `POST <resource>/<name>/comments/` to the Lead and Deal resources."""

    @action(detail=True, methods=("post",), url_path="comments")
    def add_comment(self, request, *args, **kwargs):
        from activities.comments import add_comment

        document = self._object_by_name("write")
        name = str(self.kwargs[self.lookup_url_kwarg or self.lookup_field])
        inputs = build_payload(request)
        content = inputs.get("content")
        with transaction.atomic():
            data = add_comment(
                self.document_type,
                name,
                document,
                content="" if content is None else content,
                attachments=inputs.get("attachments"),
                user=request.user,
            )
        return Response(Envelope(data, "message"))
