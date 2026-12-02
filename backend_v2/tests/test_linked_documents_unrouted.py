"""The linked-document scan and its unlink and delete actions take only routed doctypes
(Codex R-42 on SALES milestone 3, temp A-123).

A caller may use a record through another record's linked-document route only where the
record's own route lets them. A doctype with no route (withheld, or with rules declared for the
link scan alone, `ROW_RULES`) is left out of both. Written in milestone 3 on CRM Lead, which was
then unrouted; from milestone 4 Lead is routed and those routes take a lead under its own row
rule, so the cases use Assignment Rule, withheld with `ROW_RULES` until ACTIVITIES routes it.
"""

import json

import pytest

from accounts.models import User
from activities.models import AssignmentRule
from contacts.models import Contact
from core.mixins.linked import linked_documents

pytestmark = pytest.mark.django_db


@pytest.fixture
def rule(administrator, alice):
    rule = AssignmentRule(
        name="Unrouted rule", document_type="Contact", rule="Round Robin",
        assign_condition="", last_user=alice,
    )
    rule.save(user=administrator)
    return rule


def test_the_scan_does_not_list_an_unrouted_doctype(administrator, alice, rule):
    found = linked_documents(User, [alice.name], administrator)
    assert "Assignment Rule" not in {doctype for doctype, _ in found}


def test_the_unlink_and_delete_action_refuses_an_unrouted_item(api_as, administrator, alice, rule):
    contact = Contact(first_name="Grace")
    contact.save(user=administrator)
    response = api_as(administrator).post(
        f"/api/v1/contacts/{contact.name}/linked-documents/",
        {"items": json.dumps([{"doctype": "Assignment Rule", "docname": rule.name}]), "delete": True},
        format="json",
    )
    assert response.status_code == 200, response.content[:300]
    rule.refresh_from_db()
    assert rule.last_user_id == alice.name
    assert AssignmentRule.objects.filter(pk=rule.pk).exists()
