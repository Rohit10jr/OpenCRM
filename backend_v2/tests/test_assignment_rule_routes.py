"""Assignment Rule's resource and its two actions (specs/ACTIVITIES.md §3.6, §3.7, §6 act-10 rows,
§11; act-10).

Ported (REBUILD_PLAN S14) from `backend/tests/`, expected answers unchanged:

- `test_assignment_rule_doctype.py:73`, `:123`, `:175`, `:184`, `:200`, the route halves (`:60`
  has none: it is ported whole in `test_assignment_rule_model.py`, as are the model halves of
  `:123`-`:180`);
- `test_assignment_rule_endpoints.py:62`, `:91`, `:148` (`get_assignment_rules_list`,
  `duplicate_assignment_rule`);
- `test_route_surface.py:139` (Assignment Rule is a ruled route).

The old generic paths become the resource's routes: `frappe.client.insert` (`{"doc": ...}`) is
`POST assignment-rules/` with the document as the body, `get` is `GET assignment-rules/<name>/`,
`set_value` (`fieldname` a dict) is the record's PATCH, `rename_doc` `POST
assignment-rules/<name>/rename/` (`new_name`), `delete` the record's DELETE;
`get_assignment_rules_list` is `GET assignment-rules/summary/`, `duplicate_assignment_rule` `POST
assignment-rules/<docname>/duplicate/` (`new_name` in the body). The old `session_user` blocks are
`save(user=...)`. The callers' matrix is `test_assignment_routes.py`.
"""

import json
from urllib.parse import quote

import pytest

from activities.models import AssignmentRule, AssignmentRuleDay, AssignmentRuleUser

pytestmark = pytest.mark.django_db

RULES = "/api/v1/assignment-rules/"
CODE_ONLY = (
    "This condition was written as code. Build it with the condition editor in "
    "Settings → Assignment Rules; conditions written as code are not evaluated here."
)


def at(name, action=None):
    return f"{RULES}{quote(name)}/" + (f"{action}/" if action else "")


@pytest.fixture
def manager(make_user):
    return make_user("manager@example.com", first_name="Manager", roles=["Sales Manager", "Sales User"])


def _payload(name="ZZ Assignment Rule", **changes):
    """`test_assignment_rule_doctype.py:27-49`: the exact shape `AssignmentRuleView.vue` sends.
    `assignment_rule_name` is a UI-only key and must remain harmless to the serializer."""
    assign_json = [["status", "equals", "New"]]
    unassign_json = [["status", "equals", "Closed"]]
    payload = {
        "doctype": "Assignment Rule",
        "document_type": "CRM Lead",
        "rule": "Round Robin",
        "priority": 2,
        "users": [{"user": "Administrator"}],
        "disabled": False,
        "description": "Automatic Assignment",
        "assignment_days": [{"day": "Monday"}, {"day": "Tuesday"}],
        "name": name,
        "assignment_rule_name": name,
        "assign_condition": 'status == "New"',
        "unassign_condition": 'status == "Closed"',
        "assign_condition_json": json.dumps(assign_json),
        "unassign_condition_json": json.dumps(unassign_json),
    }
    payload.update(changes)
    return payload


def _insert(client, payload):
    return client.post(RULES, payload, format="json")


def _rule(name, document_type, *, saver, users=(), weighted_users=(), **values):
    """`test_assignment_rule_endpoints.py:23-55`: a rule with Monday and Tuesday and its users,
    saved through the model as `saver`."""
    defaults = {
        "description": "Automatic Assignment",
        "priority": 0,
        "disabled": False,
        "rule": "Round Robin",
        "assign_condition": 'status == "New"',
        "assign_condition_json": json.dumps([["status", "equals", "New"]]),
    }
    defaults.update(values)
    rule = AssignmentRule(name=name, document_type=document_type, **defaults)
    rule.save(user=saver)
    for idx, day in enumerate(("Monday", "Tuesday"), 1):
        AssignmentRuleDay(
            parent=rule.pk, parenttype="Assignment Rule", parentfield="assignment_days", idx=idx, day=day
        ).save(user=saver)
    for parentfield, rows in (("users", users), ("weighted_users", weighted_users)):
        for idx, value in enumerate(rows, 1):
            user, weight = value if isinstance(value, tuple) else (value, 1)
            AssignmentRuleUser(
                parent=rule.pk, parenttype="Assignment Rule", parentfield=parentfield, idx=idx, user=user,
                weight=weight,
            ).save(user=saver)
    return rule


# --- ported: test_assignment_rule_doctype.py -------------------------------------------------------


def test_the_screen_can_create_get_update_rename_and_delete(api_as, administrator):
    client = api_as(administrator)
    response = _insert(client, _payload())
    assert response.status_code == 200, response.content[:500]
    assert response.json()["message"]["name"] == "ZZ Assignment Rule"

    response = client.get(at("ZZ Assignment Rule"))
    assert response.status_code == 200, response.content[:500]
    document = response.json()["message"]
    assert document["doctype"] == "Assignment Rule"
    assert [row["user"] for row in document["users"]] == ["Administrator"]
    assert [row["day"] for row in document["assignment_days"]] == ["Monday", "Tuesday"]
    assert json.loads(document["assign_condition_json"]) == [["status", "equals", "New"]]
    assert json.loads(document["unassign_condition_json"]) == [["status", "equals", "Closed"]]

    response = client.patch(at("ZZ Assignment Rule"), {"disabled": True}, format="json")
    assert response.status_code == 200, response.content[:500]
    assert response.json()["message"]["disabled"] is True

    response = client.post(at("ZZ Assignment Rule", "rename"), {"new_name": "ZZ Renamed Rule"}, format="json")
    assert response.status_code == 200, response.content[:500]
    assert AssignmentRule.objects.filter(pk="ZZ Renamed Rule").exists()

    response = client.delete(at("ZZ Renamed Rule"))
    assert response.status_code == 200, response.content[:500]
    assert not AssignmentRule.objects.filter(pk="ZZ Renamed Rule").exists()


@pytest.mark.parametrize(
    ("changes", "message"),
    [
        (
            {"document_type": "ToDo"},
            "Assignment Rule is not allowed on document type <strong>ToDo</strong>",
        ),
        (
            {"assignment_days": [{"day": "Monday"}, {"day": "Tuesday"}, {"day": "Monday"}, {"day": "Tuesday"}]},
            "The following Assignment Days have been repeated: Monday and Tuesday",
        ),
        (
            {
                "assignment_days": [
                    {"day": "Monday"}, {"day": "Tuesday"}, {"day": "Wednesday"},
                    {"day": "Monday"}, {"day": "Tuesday"}, {"day": "Wednesday"},
                ]
            },
            "The following Assignment Days have been repeated: Monday, Tuesday and Wednesday",
        ),
        ({"assign_condition_json": ""}, CODE_ONLY),
        ({"unassign_condition_json": ""}, CODE_ONLY),
        ({"close_condition": "status == 'Closed'"}, CODE_ONLY),
        ({"assign_condition_json": "not json"}, "Condition is not valid JSON: Expecting value"),
        (
            {"assign_condition_json": '[["status", "approximately", "New"]]'},
            "Unknown condition operator: 'approximately'",
        ),
    ],
)
def test_save_validations_return_the_required_message(api_as, administrator, changes, message):
    response = _insert(api_as(administrator), _payload(**changes))
    assert response.status_code == 417, response.content[:500]
    assert response.json()["message"] == message


def test_a_rule_needs_at_least_one_assignment_day(api_as, administrator):
    """`assignment_days` is `reqd` (version-15 `assignment_rule.json`): `base_document.py:742-745`'s
    table message."""
    response = _insert(api_as(administrator), _payload(assignment_days=[]))
    assert response.status_code == 417, response.content[:500]
    assert response.json()["message"] == "Error: Data missing in table: Assignment Days"
    assert not AssignmentRule.objects.exists()


@pytest.mark.parametrize("who", ["alice", "manager"])
def test_sales_user_and_sales_manager_cannot_insert_or_get(api_as, administrator, request, who):
    admin = api_as(administrator)
    assert _insert(admin, _payload()).status_code == 200

    client = api_as(request.getfixturevalue(who))
    response = _insert(client, _payload(name=f"ZZ {who}"))
    assert response.status_code == 403, response.content[:500]
    response = client.get(at("ZZ Assignment Rule"))
    assert response.status_code == 403, response.content[:500]


def test_users_and_weighted_users_are_kept_apart(api_as, administrator, make_user):
    weighted = make_user("weighted@example.com", first_name="Weighted")
    client = api_as(administrator)
    response = _insert(
        client,
        _payload(
            rule="Weighted Distribution",
            users=[{"user": administrator.name}],
            weighted_users=[{"user": weighted.name, "weight": 3}],
        ),
    )
    assert response.status_code == 200, response.content[:500]
    document = response.json()["message"]
    assert [(row["user"], row["weight"]) for row in document["users"]] == [(administrator.name, 1)]
    assert [(row["user"], row["weight"]) for row in document["weighted_users"]] == [(weighted.name, 3)]

    response = client.patch(at("ZZ Assignment Rule"), {"users": [{"user": weighted.name}]}, format="json")
    assert response.status_code == 200, response.content[:500]
    document = response.json()["message"]
    assert [row["user"] for row in document["users"]] == [weighted.name]
    assert [row["user"] for row in document["weighted_users"]] == [weighted.name]
    assert document["weighted_users"][0]["weight"] == 3


# --- ported: test_assignment_rule_endpoints.py -----------------------------------------------------


def test_list_returns_lead_and_deal_rules_with_users_for_a_sales_user(api_as, alice, administrator):
    _rule("Lead rule", "CRM Lead", saver=administrator, users=[administrator])
    _rule("Deal rule", "CRM Deal", saver=administrator, priority=4, disabled=True)
    _rule("Contact rule", "Contact", saver=administrator, users=[administrator])

    response = api_as(alice).get(f"{RULES}summary/")
    assert response.status_code == 200, response.content[:500]
    rows = {row["name"]: row for row in response.json()["message"]}
    assert rows == {
        "Lead rule": {
            "name": "Lead rule",
            "description": "Automatic Assignment",
            "disabled": False,
            "priority": 0,
            "users_exists": True,
        },
        "Deal rule": {
            "name": "Deal rule",
            "description": "Automatic Assignment",
            "disabled": True,
            "priority": 4,
            "users_exists": False,
        },
    }


def test_administrator_can_duplicate_every_field_and_both_child_doctypes(api_as, administrator, make_user):
    weighted = make_user("weighted@example.com", first_name="Weighted")
    _rule(
        "Original",
        "CRM Deal",
        saver=administrator,
        users=[administrator],
        weighted_users=[(weighted, 3)],
        rule="Weighted Distribution",
        description="Qualify {{ first_name }}",
        priority=3,
        disabled=True,
        due_date_based_on="expected_closure_date",
        unassign_condition='status == "Lost"',
        unassign_condition_json=json.dumps([["status", "equals", "Lost"]]),
    )
    AssignmentRule.objects.filter(pk="Original").update(last_user=administrator, current_index=7)

    response = api_as(administrator).post(at("Original", "duplicate"), {"new_name": "Original (Copy)"}, format="json")
    assert response.status_code == 200, response.content[:500]
    copied = response.json()["message"]
    assert copied["name"] == "Original (Copy)"
    assert copied["document_type"] == "CRM Deal"
    assert copied["rule"] == "Weighted Distribution"
    assert copied["description"] == "Qualify {{ first_name }}"
    assert copied["priority"] == 3
    assert copied["disabled"] is True
    assert copied["due_date_based_on"] == "expected_closure_date"
    assert copied["assign_condition_json"] == json.dumps([["status", "equals", "New"]])
    assert copied["unassign_condition_json"] == json.dumps([["status", "equals", "Lost"]])
    assert copied["last_user"] == administrator.name
    assert copied["current_index"] == 7
    assert [row["day"] for row in copied["assignment_days"]] == ["Monday", "Tuesday"]
    assert [(row["user"], row["weight"]) for row in copied["users"]] == [(administrator.name, 1)]
    assert [(row["user"], row["weight"]) for row in copied["weighted_users"]] == [(weighted.name, 3)]


def test_sales_manager_is_refused_by_the_create_permission(api_as, administrator, manager):
    _rule("Original", "CRM Lead", saver=administrator, users=[administrator])

    response = api_as(manager).post(at("Original", "duplicate"), {"new_name": "Manager copy"}, format="json")
    assert response.status_code == 403, response.content[:500]
    assert response.json()["exc_type"] == "PermissionError"
    assert response.json()["message"] == "Not permitted to create Assignment Rule"
    assert not AssignmentRule.objects.filter(pk="Manager copy").exists()


# --- ported: test_route_surface.py:139 --------------------------------------------------------------


def test_assignment_rule_is_a_ruled_route():
    """Its version-15 role table is System Manager-only, including reads."""
    from activities.views import AssignmentRuleViewSet
    from core.resources import routed_rule_map

    assert routed_rule_map()[AssignmentRule] is AssignmentRuleViewSet
    assert AssignmentRuleViewSet.access.kind == "ruled"
    assert {"list_rule", "has_object_rule"} <= set(AssignmentRuleViewSet.__dict__)


# --- new: the two actions' other answers -----------------------------------------------------------


def test_duplicating_a_missing_rule_is_not_found(api_as, manager):
    """`assignment_rule.py:41-43`: the source is looked up before create is asked."""
    response = api_as(manager).post(at("ZZ Missing", "duplicate"), {"new_name": "ZZ Copy"}, format="json")
    assert response.status_code == 404, response.content[:300]
    assert response.json()["message"] == "Assignment Rule ZZ Missing not found"


def test_a_duplicate_under_a_taken_name_is_the_create_routes_refusal(api_as, administrator):
    _rule("Original", "CRM Lead", saver=administrator, users=[administrator])
    _rule("Taken", "CRM Lead", saver=administrator)
    response = api_as(administrator).post(at("Original", "duplicate"), {"new_name": "Taken"}, format="json")
    assert response.status_code == 409, response.content[:300]
    assert response.json()["exc_type"] == "DuplicateEntryError"
    assert AssignmentRuleUser.objects.filter(parent="Taken").count() == 0


def test_a_duplicate_without_a_new_name_is_refused_as_a_create_without_one(api_as, administrator):
    """PE-64: the old call failed on the missing argument (a 500). v2 refuses it as the
    create route refuses a rule with no name (417), and writes nothing. The whole body is the
    create route's for the same rule sent without a name (Codex R-65)."""
    _rule("Original", "CRM Lead", saver=administrator, users=[administrator])
    client = api_as(administrator)
    response = client.post(at("Original", "duplicate"), {}, format="json")
    assert response.status_code == 417, response.content[:300]
    assert "name: This field is required." in response.json()["message"]
    assert list(AssignmentRule.objects.values_list("pk", flat=True)) == ["Original"]

    source = client.get("/api/v1/assignment-rules/Original/").json()["message"]
    source.pop("name")
    create = client.post("/api/v1/assignment-rules/", source, format="json")
    assert (create.status_code, create.json()) == (response.status_code, response.json())
    assert list(AssignmentRule.objects.values_list("pk", flat=True)) == ["Original"]


def test_the_two_actions_serve_their_one_method(api_as, administrator):
    """`summary/` is a read, GET only; `duplicate/` a write, POST only (spec §5: the old paths
    took both)."""
    _rule("Original", "CRM Lead", saver=administrator)
    client = api_as(administrator)
    assert client.post(f"{RULES}summary/", {}, format="json").status_code == 405
    assert client.get(at("Original", "duplicate"), {"new_name": "ZZ Copy"}).status_code == 405
    assert not AssignmentRule.objects.filter(pk="ZZ Copy").exists()
