"""The linked-document scan and its unlink and delete actions take a doctype only through its own
route (Codex R-42 on SALES milestone 3, temp A-123; specs/ACTIVITIES.md §11).

A caller may use a record through another record's linked-document route only where the record's
own route lets them: a doctype with no route (withheld, or with rules declared for the link scan
alone, `ROW_RULES`) is left out of both, and a routed one is taken under its resource's rule.
Written in SALES milestone 3 on CRM Lead, then on Assignment Rule while it was withheld; since
ACTIVITIES milestone 10 routes Assignment Rule (`assignment-rules/`), the cases are the routed
side (spec §11): the scan lists a rule naming the user to a caller its rule lets read, and the
unlink-and-delete action leaves a rule its rule does not let the caller write. No production
doctype is unrouted with `ROW_RULES` any more; `tests/guards/test_link_scan_rules.py` keeps the
classification. The delete refusal for a user a rule names is unchanged
(`tests/test_assignment_rule_model.py::test_a_user_named_in_a_rule_cannot_be_deleted`).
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
        name="Routed rule", document_type="Contact", rule="Round Robin",
        assign_condition="", last_user=alice,
    )
    rule.save(user=administrator)
    return rule


def test_the_scan_lists_a_rule_only_to_a_caller_its_rule_lets_read(administrator, alice, rule):
    found = linked_documents(User, [alice.name], administrator)
    assert ("Assignment Rule", rule) in [(doctype, row) for doctype, row in found]
    found = linked_documents(User, [alice.name], alice)
    assert "Assignment Rule" not in {doctype for doctype, _ in found}


def test_the_unlink_and_delete_action_takes_a_rule_under_its_own_rule(api_as, administrator, alice, rule):
    """A Sales User may write the contact but not the rule (Administrator or System Manager
    only): the item is skipped, its link and the rule left as they were."""
    contact = Contact(first_name="Grace")
    contact.save(user=administrator)
    response = api_as(alice).post(
        f"/api/v1/contacts/{contact.name}/linked-documents/",
        {"items": json.dumps([{"doctype": "Assignment Rule", "docname": rule.name}]), "delete": True},
        format="json",
    )
    assert response.status_code == 200, response.content[:300]
    rule.refresh_from_db()
    assert rule.last_user_id == alice.name
    assert AssignmentRule.objects.filter(pk=rule.pk).exists()
