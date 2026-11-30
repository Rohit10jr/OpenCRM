"""The linked-document scan and its unlink and delete actions take only routed doctypes
(Codex R-42 on SALES milestone 3, temp A-123).

A caller may use a record through another record's linked-document route only where the
record's own route lets them. A doctype with no route (withheld, or with rules declared for the
link scan alone, `ROW_RULES`) is left out of both. CRM Lead is such a doctype in SALES
milestone 3; from milestone 4 Lead is routed, and these routes take a lead under its own row
rule, so milestone 4 rewrites these cases on another unrouted doctype.
"""

import json

import pytest

from contacts.models import Contact, CRMIndustry
from core.mixins.linked import linked_documents
from sales.models import CRMLead

pytestmark = pytest.mark.django_db


@pytest.fixture
def lead(administrator):
    lead = CRMLead(first_name="Unrouted", industry=CRMIndustry.objects.get(pk="Software"))
    lead.save(user=administrator)
    return lead


def test_the_scan_does_not_list_an_unrouted_doctype(administrator, lead):
    found = linked_documents(CRMIndustry, ["Software"], administrator)
    assert "CRM Lead" not in {doctype for doctype, _ in found}


def test_the_unlink_and_delete_action_refuses_an_unrouted_item(api_as, administrator, lead):
    contact = Contact(first_name="Grace")
    contact.save(user=administrator)
    response = api_as(administrator).post(
        f"/api/v1/contacts/{contact.name}/linked-documents/",
        {"items": json.dumps([{"doctype": "CRM Lead", "docname": lead.name}]), "delete": True},
        format="json",
    )
    assert response.status_code == 200, response.content[:300]
    lead.refresh_from_db()
    assert lead.industry_id == "Software"
    assert CRMLead.objects.filter(pk=lead.pk).exists()
