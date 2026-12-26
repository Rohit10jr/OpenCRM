"""Email Template: upstream's role table, reproduced (FINDINGS.md 87; specs/ACTIVITIES.md §3.6;
act-9). Every CRM user reads (upstream's Desk User; v2 a CRM role first, PE-55); System Manager
and Administrator create, write and delete.

Ported (REBUILD_PLAN S14) from `backend/tests/test_email_template_rule.py`, all three (`:35`,
`:53`, `:80`), names, setups and expected answers unchanged. The old doors become the resource's:
`/api/resource/Email Template` is `email-templates/`, its PUT is PATCH (PUT is not served),
`frappe.client.set_value` is PATCH on the record, `frappe.client.rename_doc` is
`POST <name>/rename/`, `frappe.client.delete` is DELETE on the record. A create answers 200, not
the old resource route's 201 (`API_CONTRACT.md` §4: the new routes answer as
`frappe.client.insert`). The list answers under `message`, not `data` (the same section).
"""

from urllib.parse import quote

import pytest

from activities.models import EmailTemplate

pytestmark = pytest.mark.django_db

TEMPLATES = "/api/v1/email-templates/"


def at(name, action=""):
    return f"{TEMPLATES}{quote(name)}/{action}"


@pytest.fixture
def grace(make_user):
    return make_user("grace@example.com", first_name="Grace", roles=["Sales Manager", "Sales User"])


@pytest.fixture
def template(administrator):
    row = EmailTemplate(name="ZZ Welcome", subject="Hi", response="<p>Hello</p>")
    row.save(user=administrator)
    return row


@pytest.mark.parametrize("who", ["alice", "grace"])
def test_a_rep_and_a_manager_read_but_neither_writes(api_as, request, who, template):
    client = api_as(request.getfixturevalue(who))

    assert client.get(at(template.pk)).status_code == 200
    listed = client.get(TEMPLATES).json()["message"]
    assert any(row["name"] == template.pk for row in listed), "the picker's list"

    response = client.post(TEMPLATES, {"name": "ZZ Mine", "subject": "s", "response": "r"}, format="json")
    assert response.status_code == 403, response.content[:300]
    response = client.patch(at(template.pk), {"subject": "Changed"}, format="json")
    assert response.status_code == 403, response.content[:300]
    assert client.delete(at(template.pk)).status_code == 403

    assert EmailTemplate.objects.get(pk=template.pk).subject == "Hi"
    assert not EmailTemplate.objects.filter(pk="ZZ Mine").exists()


def test_the_pages_own_doors_refuse_a_manager_too(api_as, grace, template):
    """The Templates page writes through the old `frappe.client.*` calls; the resource's own
    routes answer with the same rule."""
    client = api_as(grace)

    response = client.patch(at(template.pk), {"subject": "Changed"}, format="json")
    assert response.status_code == 403, response.content[:300]
    # Rename answers a plain throw, 417, as upstream's validate_rename does.
    response = client.post(at(template.pk, "rename/"), {"new_name": "ZZ Renamed"}, format="json")
    assert response.status_code == 417, response.content[:300]
    assert response.json()["messages"] == [f"You need write permission on Email Template {template.pk} to rename"]
    assert EmailTemplate.objects.filter(pk=template.pk).exists()
    response = client.delete(at(template.pk))
    assert response.status_code == 403, response.content[:300]
    assert response.json()["exc_type"] == "PermissionError"

    assert EmailTemplate.objects.get(pk=template.pk).subject == "Hi"


def test_a_system_manager_does_all_of_it(api_as, administrator, template):
    client = api_as(administrator)

    response = client.post(TEMPLATES, {"name": "ZZ Admin", "subject": "s", "response": "r"}, format="json")
    assert response.status_code == 200, response.content[:300]
    response = client.patch(at(template.pk), {"subject": "Changed"}, format="json")
    assert response.status_code == 200, response.content[:300]
    assert EmailTemplate.objects.get(pk=template.pk).subject == "Changed"
    assert client.delete(at(template.pk)).status_code in (200, 202, 204)
    assert not EmailTemplate.objects.filter(pk=template.pk).exists()
