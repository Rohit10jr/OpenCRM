"""The Assignment Rule engine through real document saves (specs/ASSIGNMENTS.md sections 3-5).

Ported from `backend/tests/test_assignment_engine.py` (REBUILD_PLAN S14), the eight
generic cases, on the support Widget instead of CRM Lead and CRM Deal (A-101): `status`
for the lead's status, `notes` for its `organization`, `widget_name` for `first_name`,
`due_date` for the deal's `expected_closure_date`. Expected answers unchanged. The
Lead-owner ordering case (`:81`) is SALES'; the two `bulk_apply` cases (`:244`, `:267`)
are in `test_bulk_apply.py` (ACTIVITIES act-10).

New: a User save meets the hook with no actor (PE-46); a model's own
`RUNS_ASSIGNMENT_RULES_AFTER_OWNER_SYNC` keeps the generic call away; a template error in a
rule's description fails the write and rolls it back.
"""

import json
from datetime import date

import pytest
from django.core.cache import cache
from django.db import connection
from django.test.utils import CaptureQueriesContext

from activities import engine
from activities.models import ASSIGNMENT_DAYS, AssignmentRule, AssignmentRuleDay, AssignmentRuleUser, ToDo
from tests_support.models import Widget

pytestmark = pytest.mark.django_db
DOCTYPE = Widget.DOCTYPE


@pytest.fixture(autouse=True)
def _cold_rule_cache():
    cache.clear()
    yield
    cache.clear()


def _rule(name, users, administrator, *, rule="Round Robin", priority=0, condition=None, document_type=DOCTYPE, **fields):
    condition = condition or [["status", "equals", "New"]]
    item = AssignmentRule(
        name=name,
        document_type=document_type,
        rule=rule,
        priority=priority,
        assign_condition="editor condition",
        assign_condition_json=json.dumps(condition),
        **fields,
    )
    item.save(user=administrator)
    for idx, day in enumerate(ASSIGNMENT_DAYS, 1):
        AssignmentRuleDay(
            parent=item.pk, parenttype="Assignment Rule", parentfield="assignment_days", idx=idx, day=day
        ).save(user=administrator)
    for idx, value in enumerate(users, 1):
        user, weight = value if isinstance(value, tuple) else (value, 1)
        AssignmentRuleUser(
            parent=item.pk,
            parenttype="Assignment Rule",
            parentfield="weighted_users" if rule == "Weighted Distribution" else "users",
            idx=idx,
            user=user,
            weight=weight,
        ).save(user=administrator)
    return item


def _widget(saver, number=1, **values):
    values.setdefault("widget_name", f"Widget {number}")
    values.setdefault("status", "New")
    widget = Widget(**values)
    widget.save(user=saver)
    return widget


def _open(widget):
    return ToDo.objects.filter(reference_type=DOCTYPE, reference_name=str(widget.pk), status="Open").get()


def test_round_robin_wraps_and_records_last_user(administrator, make_user):
    users = [make_user(f"rr{i}@example.com", first_name=f"R{i}") for i in range(3)]
    rule = _rule("Round robin", users, administrator)

    allocated = [_open(_widget(administrator, i)).allocated_to_id for i in range(4)]

    assert allocated == [users[0].pk, users[1].pk, users[2].pk, users[0].pk]
    rule.refresh_from_db()
    assert rule.last_user_id == users[0].pk


def test_load_balancing_uses_open_todos_and_keeps_user_order_for_ties(administrator, make_user):
    users = [make_user(f"lb{i}@example.com", first_name=f"L{i}") for i in range(2)]
    _rule("Load balance", users, administrator, rule="Load Balancing")
    first, second, third = (_widget(administrator, n) for n in (1, 2, 3))
    assert [_open(doc).allocated_to_id for doc in (first, second, third)] == [
        users[0].pk, users[1].pk, users[0].pk,
    ]


def test_based_on_field_and_weighted_distribution(administrator, make_user):
    a = make_user("weight-a@example.com", first_name="A")
    b = make_user("weight-b@example.com", first_name="B")
    based = _rule("Based on field", [], administrator, rule="Based on Field", field="owner", priority=10)
    widget = _widget(a)
    assert _open(widget).allocated_to_id == a.pk

    based.disabled = True
    based.save(user=administrator)
    _rule("Weighted", [(a, 2), (b, 1)], administrator, rule="Weighted Distribution")
    assert [_open(_widget(administrator, i + 10)).allocated_to_id for i in range(6)] == [
        a.pk, a.pk, b.pk, a.pk, a.pk, b.pk,
    ]


def test_priority_condition_unassign_and_reopen(administrator, make_user):
    a = make_user("level-a@example.com", first_name="A")
    b = make_user("level-b@example.com", first_name="B")
    first = _rule(
        "L1", [a], administrator, priority=10,
        condition=[["notes", "equals", "L1"]],
        unassign_condition="editor condition",
        unassign_condition_json=json.dumps([["notes", "equals", "L2"]]),
    )
    _rule("L2", [b], administrator, condition=[["notes", "equals", "L2"]])
    widget = _widget(administrator, notes="L1")
    assert _open(widget).assignment_rule == first.pk

    widget.notes = "L2"
    widget.save(user=administrator)
    assert _open(widget).allocated_to_id == b.pk
    assert ToDo.objects.filter(assignment_rule=first.pk, status="Cancelled").exists()

    todo = _open(widget)
    todo.status = "Closed"
    todo.save(user=administrator)
    widget.widget_name = "Save again"
    widget.save(user=administrator)
    todo.refresh_from_db()
    assert todo.status == "Open"


def test_days_description_due_date_and_due_date_update(administrator, make_user):
    user = make_user("dated@example.com", first_name="Dated")
    rule = _rule(
        "Dated", [user], administrator,
        description="Call {{ widget_name }}",
        due_date_based_on="due_date",
        condition=[["status", "equals", "Qualification"]],
    )
    widget = _widget(administrator, widget_name="Ada", status="Qualification", due_date=date(2026, 10, 20))
    todo = ToDo.objects.get(reference_type=DOCTYPE, reference_name=str(widget.pk))
    assert todo.assignment_rule == rule.pk
    assert todo.description == "Call Ada"
    assert todo.date == date(2026, 10, 20)

    widget.due_date = date(2026, 10, 24)
    widget.save(user=administrator)
    todo.refresh_from_db()
    assert todo.date == date(2026, 10, 24)


def test_outside_assignment_day_and_bad_condition_do_not_break_save(administrator, make_user, caplog, monkeypatch):
    user = make_user("day@example.com", first_name="Day")
    rule = _rule("Wrong day", [user], administrator)
    AssignmentRuleDay.objects.filter(parent=rule.pk).exclude(day="Monday").delete()
    monkeypatch.setattr(engine, "assignment_day", "Tuesday")
    widget = _widget(administrator)
    assert not ToDo.objects.filter(reference_name=str(widget.pk)).exists()

    rule.delete()
    malformed = _rule("Malformed", [user], administrator)
    AssignmentRule.objects.filter(pk=malformed.pk).update(assign_condition_json="not json")
    widget = _widget(administrator, 2)
    assert not ToDo.objects.filter(reference_name=str(widget.pk)).exists()
    assert "Auto assignment failed:" in caplog.text


def test_no_rule_doctype_is_query_free_after_cache_warm(administrator):
    """The warm, empty rule lookup adds no query to a save."""
    widget = _widget(administrator)
    widget.widget_name = "warm"
    widget.save(user=administrator)
    with CaptureQueriesContext(connection) as queries:
        widget.widget_name = "still warm"
        widget.save(user=administrator)
    assert not [q for q in queries.captured_queries if "assignmentrule" in q["sql"].lower()]
    assert not [q for q in queries.captured_queries if "activities_todo" in q["sql"].lower()]


def test_deleted_rule_leaves_a_usable_todo(administrator, make_user):
    user = make_user("dangling@example.com", first_name="Dangling")
    rule = _rule("Disposable", [user], administrator)
    todo = _open(_widget(administrator))
    rule.delete()
    todo.status = "Cancelled"
    todo.save(user=administrator)
    assert ToDo.objects.get(pk=todo.pk).assignment_rule == "Disposable"


# --- new -------------------------------------------------------------------------------------


def test_a_user_save_meets_the_hook_with_no_actor(administrator, make_user):
    """PE-46: User keeps no writer stamp, so the ToDo has no assigner and Administrator's
    stamps."""
    assignee = make_user("assignee@example.com", first_name="Assignee")
    _rule("On users", [assignee], administrator, document_type="User",
          condition=[["first_name", "equals", "Grace"]])
    grace = make_user("grace@example.com", first_name="Grace")
    grace.save()
    todo = ToDo.objects.get(reference_type="User", reference_name=grace.pk)
    assert todo.allocated_to_id == assignee.pk
    assert todo.assigned_by_id is None
    assert (todo.owner_id, todo.modified_by_id) == ("Administrator", "Administrator")


def test_a_model_that_runs_the_rules_itself_gets_no_generic_call(administrator, make_user, monkeypatch):
    """Lead and Deal (SALES) set the flag and call `run_after_save` after their owner sync."""
    user = make_user("flag@example.com", first_name="Flag")
    _rule("Flagged", [user], administrator)
    monkeypatch.setattr(Widget, "RUNS_ASSIGNMENT_RULES_AFTER_OWNER_SYNC", True, raising=False)
    widget = _widget(administrator)
    assert not ToDo.objects.filter(reference_name=str(widget.pk)).exists()
    engine.run_after_save(widget, by=administrator.name)
    assert _open(widget).allocated_to_id == user.pk


def test_a_template_error_in_the_description_fails_and_rolls_back_the_write(auth_api, alice, administrator):
    """Only `ConditionError` is swallowed: `render_template`'s refusal reaches the request,
    and the serializer's atomic write rolls back (spec section 5, timing)."""
    _rule("Broken description", [alice], administrator, description="{% if %}")
    response = auth_api.post(
        "/api/v1/test-widgets/", {"widget_name": "ZZ Rolled", "status": "New"}, format="json"
    )
    assert response.status_code == 417, response.content[:300]
    assert response.json()["message"] == "<pre>{% if %}</pre>"
    assert not Widget.objects.filter(widget_name="ZZ Rolled").exists()
