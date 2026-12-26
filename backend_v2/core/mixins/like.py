"""The like action a resource opts in to (specs/ACTIVITIES.md §3.7, §5; act-8).

The old `frappe.desk.like.toggle_like` (`backend/crm_app/api/client.py:626-649`) took the
doctype and the name as data. Here both come from the URL (S24):
`POST <resource>/<name>/toggle-like/`, `add` in the body ("yes", "1" or "true" in any case
likes; anything else, or nothing, unlikes). The checks are the record route's, which are the
old sentences (`_get_checked(..., "read")`, `client.py:97-104`): no such record, 404
"{doctype} {name} not found"; the resource's own rule refuses **read**, 403 "No permission for
{doctype} {name}". POST only, as the old path.

The work is `activities.likes.toggle_like`, imported when the action runs.
"""

from rest_framework.decorators import action
from rest_framework.response import Response

from core.inputs import build_payload
from core.renderers import Envelope


class ToggleLikeMixin:
    """Add `POST <resource>/<name>/toggle-like/` to a resource whose list has a like."""

    @action(detail=True, methods=("post",), url_path="toggle-like")
    def toggle_like(self, request, *args, **kwargs):
        from activities.likes import toggle_like

        document = self._object_by_name("read")
        add = build_payload(request).get("add", "No")
        return Response(Envelope(toggle_like(document, add, user=request.user), "message"))
