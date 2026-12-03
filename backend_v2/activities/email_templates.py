"""An Email Template rendered for the mail composer (specs/ACTIVITIES.md §3.7; act-9): the old
`frappe.email.doctype.email_template.email_template.get_email_template`
(`backend/crm_app/api/email_template.py:73-103`; upstream `email_template.py:52-58`).
`EmailTemplateViewSet.render` (`GET` and `POST email-templates/<name>/render/`) finds the template
and asks its rule for read first, with the old sentences (404 "Email Template {name} not found",
403 "No permission for Email Template {name}"; PE-55 puts a CRM role in front).

`subject` and `response_` render through `core.templates.render_template` (the Jinja2 sandbox,
`DebugUndefined`, "Illegal template" for `.__`, 417 `<pre>{template}</pre>` on a template error)
with the document **dict itself** as the context, so a template says `{{ first_name }}`, not
`{{ doc.first_name }}`. `response_` is `response_html` when `use_html` is set, else `response`
(`email_template.py:28-30`). `doc` arrives as an object or as a JSON string; anything that is
neither renders against an empty context, which gives the placeholders back.
"""

from core.query import parse_json_param
from core.templates import render_template


def render_email_template(template, doc) -> dict:
    """`{"subject", "message"}`, as the old `get_email_template` answers."""
    context = parse_json_param(doc, {}) or {}
    if not isinstance(context, dict):
        context = {}
    body = template.response_html if template.use_html else template.response
    return {
        "subject": render_template(template.subject, context),
        "message": render_template(body, context),
    }
