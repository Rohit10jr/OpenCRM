"""The apply-assignment-rules action leads and deals opt in to (specs/ACTIVITIES.md §3.7, §5, §11;
act-10).

The old `frappe.automation.doctype.assignment_rule.assignment_rule.bulk_apply`
(`backend/crm_app/assignment_rules.py:472-483`) took the doctype as data; here it is the URL's
(S24): `POST <resource>/apply-assignment-rules/`, `docnames` in the body (a list or its JSON
text; absent, nothing is done, PE-64). The work is `activities.engine.bulk_apply`, as the caller
(S16): five names or fewer, each record found (404 "{doctype} {name} not found"), read asked of
the resource's own rule (403 "No permission for {doctype} {name}") and the enabled rules applied,
one name after the other with no transaction around them, as the old loop; more than five, one
queued job per name (`activities.apply_assignment_rules`), which asks the same, as the caller,
when it runs. Answers null. POST only: the old path also took GET, and a write is POST
(API_CONTRACT §5, spec §5).
"""

from rest_framework.decorators import action
from rest_framework.response import Response

from core.inputs import build_payload
from core.renderers import Envelope


class ApplyAssignmentRulesMixin:
    """Add `POST <resource>/apply-assignment-rules/` to a resource."""

    @action(detail=False, methods=("post",), url_path="apply-assignment-rules")
    def apply_assignment_rules(self, request):
        from activities.engine import bulk_apply

        bulk_apply(self.document_type, build_payload(request).get("docnames"), user=request.user)
        return Response(Envelope(None, "message"))
