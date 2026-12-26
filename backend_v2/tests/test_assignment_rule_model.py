"""The Assignment Rule model and its two child tables (specs/ASSIGNMENTS.md sections 3-4).

Ported from `backend/tests/test_assignment_rule_doctype.py:60-70` (the defaults and select
options). The file's other five tests go through the old generic routes
(`frappe.client.insert`, `get`, `set_value`, `rename_doc`, `delete`) and are ported in
`test_assignment_rule_routes.py` (ACTIVITIES act-10, which routes Assignment Rule). The same
refusals with the same messages at the model, which is where the old ones are raised
(`frappe_platform/models.py:685-742`), are new tests here.
"""

import json

import pytest

from activities.models import (
    ASSIGNMENT_DAYS,
    ASSIGNMENT_RULE_TYPES,
    CODE_ONLY_MESSAGE,
    AssignmentRule,
    AssignmentRuleDay,
    AssignmentRuleUser,
)
from core.exceptions import MandatoryError, ValidationError

pytestmark = pytest.mark.django_db


def rule(name="ZZ Assignment Rule", **changes):
    values = {
        "document_type": "Foundation Widget",
        "rule": "Round Robin",
        "priority": 2,
        "description": "Automatic Assignment",
        "assign_condition": 'status == "New"',
        "unassign_condition": 'status == "Closed"',
        "assign_condition_json": json.dumps([["status", "equals", "New"]]),
        "unassign_condition_json": json.dumps([["status", "equals", "Closed"]]),
    }
    values.update(changes)
    return AssignmentRule(name=name, **values)


def add_days(document, days, user):
    for index, day in enumerate(days, start=1):
        row = AssignmentRuleDay(
            parent=document.name, parenttype="Assignment Rule", parentfield="assignment_days",
            day=day, idx=index,
        )
        row.save(user=user)


def add_users(document, fieldname, users, user):
    for index, (member, weight) in enumerate(users, start=1):
        row = AssignmentRuleUser(
            parent=document.name, parenttype="Assignment Rule", parentfield=fieldname,
            user=member, weight=weight, idx=index,
        )
        row.save(user=user)


def saved(administrator, days=("Monday", "Tuesday"), **changes):
    document = rule(**changes)
    document.save(user=administrator)
    add_days(document, days, administrator)
    document.save(user=administrator)
    return document


# --- test_assignment_rule_doctype.py:60 -------------------------------------------------------


def test_upstream_defaults_and_select_options_are_declared():
    assert AssignmentRule._meta.get_field("description").default == "Automatic Assignment"
    assert AssignmentRule._meta.get_field("disabled").default is False
    assert [value for value, _label in AssignmentRule._meta.get_field("rule").choices] == list(
        ASSIGNMENT_RULE_TYPES
    )
    assert [value for value, _label in AssignmentRuleDay._meta.get_field("day").choices] == list(
        ASSIGNMENT_DAYS
    )


def test_document_type_is_described_as_a_link_to_doctype():
    """Codex R-34: v15 `assignment_rule.json` makes `document_type` a Link to DocType, and
    the derived metadata says so (old `LINK_FIELDS`)."""
    from configuration import field_meta

    field_meta.clear_cache()
    entry = field_meta.get_field("Assignment Rule", "document_type")
    assert (entry["fieldtype"], entry["options"]) == ("Link", "DocType")


# --- new: the save refusals, as `test_assignment_rule_doctype.py:123-180` has them ------------


@pytest.mark.parametrize(
    ("changes", "days", "message"),
    [
        ({"document_type": "ToDo"}, ("Monday",),
         "Assignment Rule is not allowed on document type <strong>ToDo</strong>"),
        ({}, ("Monday", "Tuesday", "Monday", "Tuesday"),
         "The following Assignment Days have been repeated: Monday and Tuesday"),
        ({}, ("Monday", "Tuesday", "Wednesday", "Monday", "Tuesday", "Wednesday"),
         "The following Assignment Days have been repeated: Monday, Tuesday and Wednesday"),
        ({"assign_condition_json": ""}, ("Monday",), CODE_ONLY_MESSAGE),
        ({"unassign_condition_json": ""}, ("Monday",), CODE_ONLY_MESSAGE),
        ({"close_condition": "status == 'Closed'"}, ("Monday",), CODE_ONLY_MESSAGE),
        ({"assign_condition_json": "not json"}, ("Monday",),
         "Condition is not valid JSON: Expecting value"),
        ({"assign_condition_json": '[["status", "approximately", "New"]]'}, ("Monday",),
         "Unknown condition operator: 'approximately'"),
    ],
)
def test_save_validations_raise_the_old_message(administrator, changes, days, message):
    """Each refusal on the save after the children are written, as the old serializer's
    second save raises them."""
    document = rule()
    document.save(user=administrator)
    add_days(document, days, administrator)
    for field, value in changes.items():
        setattr(document, field, value)
    with pytest.raises(ValidationError) as refused:
        document.save(user=administrator)
    assert refused.value.message == message


def test_a_rule_needs_at_least_one_assignment_day(administrator):
    """`assignment_days` is `reqd` (v15 `assignment_rule.json`): refused on the save after
    the insert, not on the insert's first save."""
    document = rule()
    document.save(user=administrator)
    with pytest.raises(MandatoryError) as refused:
        document.save(user=administrator)
    assert refused.value.message == "Error: Data missing in table: Assignment Days"


def test_users_and_weighted_users_are_kept_apart(administrator, make_user):
    weighted = make_user("weighted@example.com", first_name="Weighted")
    document = saved(administrator, rule="Weighted Distribution")
    add_users(document, "users", [(administrator, 1)], administrator)
    add_users(document, "weighted_users", [(weighted, 3)], administrator)
    assert [(row.user_id, row.weight) for row in document.child_rows("users")] == [(administrator.name, 1)]
    assert [(row.user_id, row.weight) for row in document.child_rows("weighted_users")] == [
        (weighted.name, 3)
    ]


@pytest.mark.parametrize("link", ["users", "last_user"])
def test_a_user_named_in_a_rule_cannot_be_deleted(api_as, administrator, make_user, link):
    """PROTECT on both, as the old model; upstream ignores ToDo links on delete, not these
    (spec section 4)."""
    member = make_user("member@example.com", roles=["Sales User"])
    document = saved(administrator)
    if link == "users":
        add_users(document, "users", [(member, 1)], administrator)
    else:
        AssignmentRule.objects.filter(pk=document.pk).update(last_user=member)
    response = api_as(administrator).delete(f"/api/v1/users/{member.name}/")
    assert response.status_code == 417, response.content[:300]
    assert response.json()["message"] == "You can disable this User instead of deleting it."


def test_deleting_a_rule_deletes_its_child_rows_and_leaves_its_todos(administrator, alice):
    """The child rows go with the rule (polymorphic children); a ToDo keeps the rule's
    name and stays closable (`ALLOW_DANGLING_LINK_FIELDS`)."""
    from activities.models import ToDo

    document = saved(administrator)
    add_users(document, "users", [(alice, 1)], administrator)
    todo = ToDo(reference_type="Foundation Widget", reference_name="x", allocated_to=alice)
    todo.save(user=administrator)
    name = document.name  # Django clears the pk on delete
    ToDo.objects.filter(pk=todo.pk).update(assignment_rule=name)
    assert AssignmentRuleDay.objects.filter(parent=name).exists()

    document.delete()
    assert not AssignmentRuleDay.objects.filter(parent=name).exists()
    assert not AssignmentRuleUser.objects.filter(parent=name).exists()
    todo.refresh_from_db()
    assert todo.assignment_rule == name
    todo.status = "Closed"
    todo.save(user=administrator)
