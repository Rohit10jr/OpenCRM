"""The send-email action a resource opts in to (specs/ACTIVITIES.md §3.7, §5; act-9).

The old `frappe.core.doctype.communication.email.make` (`backend/crm_app/api/communication.py:76-193`)
took the doctype and the name as data. Here both come from the URL (S24):
`POST <resource>/<name>/send-email/` on leads and deals; every other input is the old one, and a
`doctype` or `name` in the body is ignored. The check is the old one, **read** on the record
(`_require_reference`, `communication.py:121-123`, `:167-172`, through `_get_checked`), which is
the record route's: no such record, 404 "{doctype} {name} not found"; the resource's own rule
refuses read, 403 "No permission for {doctype} {name}". Upstream asks `email`, which
`crm_lead.json` and `crm_deal.json` grant with read in every row. POST only (GET 405, PE-1).

The send naming no record is `POST communications/send-email/` (`CommunicationViewSet`). The work
is `activities.mail.make`, imported when the action runs. No transaction is opened here: the row
is committed before the account check, so a refused send keeps what the user typed.
"""

from rest_framework.decorators import action
from rest_framework.response import Response

from core.inputs import build_payload
from core.renderers import Envelope


class SendEmailMixin:
    """Add `POST <resource>/<name>/send-email/` to the Lead and Deal resources."""

    @action(detail=True, methods=("post",), url_path="send-email")
    def send_email(self, request, *args, **kwargs):
        from activities.mail import make

        document = self._object_by_name("read")
        data = make(build_payload(request), doctype=self.document_type, name=str(document.pk), user=request.user)
        return Response(Envelope(data, "message"))
