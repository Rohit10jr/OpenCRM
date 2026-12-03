"""Rendering an Email Template for the composer, and the model (specs/ACTIVITIES.md §3.6, §3.7;
act-9).

Ported (REBUILD_PLAN S14) from `backend/tests/`, names, setups and expected answers unchanged:

- `test_email_template.py`, all nine (`:50-153`): the old
  `frappe.email.doctype.email_template.email_template.get_email_template` becomes
  `POST` and `GET /api/v1/email-templates/<template_name>/render/` (the name from the URL, `doc`
  in the body or the query). `:129`'s registry check becomes the routed resource's rule
  (`core.resources.rules_for`);
- `test_platform_models.py:268` (a client-supplied name) and `:275` (the list definition; the
  old `default_list_data()` is `EmailTemplateListView`'s columns).

The old `session_user` blocks become `save(user=...)`. The context shape is the part worth
pinning: upstream passes the document dict itself, so a template says `{{ first_name }}`.
"""

import json
from urllib.parse import quote

import pytest

from activities.list_views import EmailTemplateListView
from activities.models import EmailTemplate
from sales.models import CRMLead, CRMLeadStatus

pytestmark = pytest.mark.django_db


def path(template_name):
    return f"/api/v1/email-templates/{quote(template_name)}/render/"


def render(client, template_name, doc=None):
    return client.post(path(template_name), {"doc": doc}, format="json")


@pytest.fixture
def template(administrator):
    row = EmailTemplate(
        name="ZZ Welcome",
        subject="Welcome aboard, {{ first_name }}",
        response="<p>Hello {{ first_name }} from {{ organization }}.</p>",
        reference_doctype="CRM Lead",
    )
    row.save(user=administrator)
    return row


@pytest.fixture
def lead(alice):
    row = CRMLead(
        first_name="Ada", organization="ZZ Analytical", lead_owner=alice,
        status=CRMLeadStatus.objects.get(pk="New"),
    )
    row.save(user=alice)
    return row


def test_the_documents_fields_are_the_template_variables(auth_api, template, lead):
    """`get_formatted_email` renders `subject` and `response_` against the doc dict."""
    doc = {"first_name": lead.first_name, "organization": lead.organization}
    response = render(auth_api, template.name, doc)
    assert response.status_code == 200
    message = response.json()["message"]
    assert message["subject"] == "Welcome aboard, Ada"
    assert message["message"] == "<p>Hello Ada from ZZ Analytical.</p>"


def test_a_json_string_doc_renders_the_same_as_a_dict(auth_api, template):
    """Upstream's `get_formatted_email` json-loads a string doc (`email_template.py:41-42`)."""
    doc = {"first_name": "Grace", "organization": "ZZ Compilers"}
    as_dict = render(auth_api, template.name, doc).json()["message"]
    as_string = render(auth_api, template.name, json.dumps(doc)).json()["message"]
    assert as_dict == as_string
    assert as_string["subject"] == "Welcome aboard, Grace"


def test_use_html_switches_the_body_to_response_html(auth_api, administrator):
    """`response_` is `response_html` when `use_html` is set, `response` otherwise
    (`email_template.py:28-30`)."""
    EmailTemplate(
        name="ZZ Raw",
        subject="Raw {{ first_name }}",
        response="<p>the rich-text body</p>",
        response_html="<h1>{{ first_name }}</h1>",
        use_html=True,
    ).save(user=administrator)
    message = render(auth_api, "ZZ Raw", {"first_name": "Ada"}).json()["message"]
    assert message["message"] == "<h1>Ada</h1>"
    assert message["subject"] == "Raw Ada"


def test_an_unknown_variable_renders_as_its_own_placeholder(auth_api, template):
    """`undefined=DebugUndefined` (`frappe/utils/jinja.py:35`): a name the document does not
    carry comes back as `{{ name }}`."""
    message = render(auth_api, template.name, {"first_name": "Ada"}).json()["message"]
    assert message["subject"] == "Welcome aboard, Ada"
    assert message["message"] == "<p>Hello Ada from {{ organization }}.</p>"


def test_a_doc_that_is_neither_dict_nor_json_renders_placeholders(auth_api, template):
    """Nothing legitimate sends this; the point is that it is not a 500."""
    message = render(auth_api, template.name, "not json at all").json()["message"]
    assert message["subject"] == "Welcome aboard, {{ first_name }}"


def test_the_template_is_sandboxed(auth_api, administrator):
    """`render_template` rejects dunder access before compiling, with upstream's sentence
    (`frappe/utils/jinja.py:111-112`); the sandbox is the second wall behind it."""
    EmailTemplate(name="ZZ Escape", subject="x", response="{{ ''.__class__.__mro__ }}").save(user=administrator)
    response = render(auth_api, "ZZ Escape", {})
    assert response.status_code == 417
    body = response.json()
    assert body["exc_type"] == "ValidationError"
    assert body["message"] == "Illegal template"


def test_a_missing_template_is_a_404(auth_api):
    response = render(auth_api, "ZZ Nope", {})
    assert response.status_code == 404
    body = response.json()
    assert body["exc_type"] == "DoesNotExistError"
    assert body["message"] == "Email Template ZZ Nope not found"


def test_any_authenticated_user_may_render_a_template(auth_api, template, lead):
    """Every CRM user may render a template (upstream: Desk User reads; v2: a CRM role first,
    PE-55; alice is a Sales User). The resource still asks its rule, so this is the rule
    answering, not its absence."""
    from activities.views import EmailTemplateViewSet
    from core.resources import rules_for

    assert rules_for(EmailTemplate) is EmailTemplateViewSet, "the Email Template rule is gone - FINDINGS.md 87"
    response = render(auth_api, template.name, {"first_name": "Ada"})
    assert response.status_code == 200


def test_get_is_accepted_as_well_as_post(auth_api, template):
    """Upstream's bare `@frappe.whitelist()` allows GET, and this only reads."""
    doc = json.dumps({"first_name": "Ada"})
    response = auth_api.get(path(template.name), {"doc": doc})
    assert response.status_code == 200
    assert response.json()["message"]["subject"] == "Welcome aboard, Ada"


# --- test_platform_models.py:268, :275 ------------------------------------------------------


def test_email_template_takes_a_client_supplied_name(alice):
    template = EmailTemplate(name="Welcome", subject="Hi")
    template.save(user=alice)
    assert template.name == "Welcome"


def test_email_template_default_list_data_matches_the_override():
    assert [c["key"] for c in EmailTemplateListView.default_columns()] == [
        "name",
        "subject",
        "enabled",
        "reference_doctype",
        "modified",
    ]
