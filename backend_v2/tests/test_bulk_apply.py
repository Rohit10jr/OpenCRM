"""`bulk_apply`, the rules applied to records on request (specs/ACTIVITIES.md §3.7, §11; act-10).

Ported (REBUILD_PLAN S14) from `backend/tests/test_assignment_engine.py:244`, `:267`, expected
answers unchanged. The old `assignment_rules.bulk_apply(doctype, docnames)` under
`session_user(...)` is `engine.bulk_apply(doctype, docnames, user=...)` (S16); the old queued
`apply_task` is `activities.tasks.apply_assignment_rules`, taking the same three arguments. On CRM
Lead, as the old cases; the lead status is `sales/0002`'s "New", where the old fixture created
it, and the leads are saved through the model as their user.

New: the queued job runs as the user it names, and asks read again then; a user who no longer
exists fails the job; a missing name inline is the old 404. The route (`<resource>/apply-assignment-rules/`) is in `test_assignment_routes.py`.
"""

import json

import pytest
from django.core.cache import cache

from accounts.models import User
from activities import engine, tasks
from activities.models import ASSIGNMENT_DAYS, AssignmentRule, AssignmentRuleDay, AssignmentRuleUser, ToDo
from core.exceptions import DoesNotExistError
from core.exceptions import PermissionError as APIPermissionError
from sales.models import CRMLead, CRMLeadStatus

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def _cold_rule_cache():
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def status():
    return CRMLeadStatus.objects.get(pk="New")


def _rule(name, users, administrator, *, condition=None):
    """`test_assignment_engine.py:24-61`, Round Robin on CRM Lead, every day."""
    condition = condition or [["status", "equals", "New"]]
    item = AssignmentRule(
        name=name,
        document_type="CRM Lead",
        rule="Round Robin",
        priority=0,
        assign_condition="editor condition",
        assign_condition_json=json.dumps(condition),
    )
    item.save(user=administrator)
    for idx, day in enumerate(ASSIGNMENT_DAYS, 1):
        AssignmentRuleDay(
            parent=item.pk, parenttype="Assignment Rule", parentfield="assignment_days", idx=idx, day=day
        ).save(user=administrator)
    for idx, user in enumerate(users, 1):
        AssignmentRuleUser(
            parent=item.pk, parenttype="Assignment Rule", parentfield="users", idx=idx, user=user, weight=1
        ).save(user=administrator)
    return item


def _lead(status, number=1, *, saver, **values):
    values.setdefault("first_name", f"Lead {number}")
    lead = CRMLead(status=status, **values)
    lead.save(user=saver)
    return lead


def _open(lead):
    return ToDo.objects.filter(reference_type="CRM Lead", reference_name=str(lead.pk), status="Open").get()


# --- ported: test_assignment_engine.py:244, :267 ---------------------------------------------------


def test_bulk_apply_runs_inline_and_queues_batches(status, make_user, administrator, monkeypatch):
    user = make_user("bulk-rule@example.com", first_name="Bulk")
    leads = [_lead(status, i, saver=administrator) for i in range(6)]
    _rule("Bulk", [user], administrator)

    engine.bulk_apply("CRM Lead", json.dumps([leads[0].pk]), user=administrator)
    assert _open(leads[0]).allocated_to_id == user.pk

    queued = []
    monkeypatch.setattr(tasks.apply_assignment_rules, "delay", lambda *args: queued.append(args))
    engine.bulk_apply("CRM Lead", [lead.pk for lead in leads], user=administrator)
    assert [args[1] for args in queued] == [lead.pk for lead in leads]
    assert all(args[2] == administrator.pk for args in queued)


def test_bulk_apply_refuses_a_document_the_caller_cannot_read(status, alice, bob, administrator):
    lead = _lead(status, saver=bob, lead_owner=bob)
    _rule("Protected bulk", [administrator], administrator)

    with pytest.raises(APIPermissionError):
        engine.bulk_apply("CRM Lead", [lead.pk], user=alice)


# --- new ------------------------------------------------------------------------------------------


def test_the_queued_job_runs_as_the_user_it_names(status, alice, bob, administrator, make_user):
    """The old `apply_task` runs `apply` under the caller (`assignment_rules.py:466-469`): read is
    asked again when the job runs, of the Lead resource's rule, as that user."""
    assignee = make_user("queued-rule@example.com", first_name="Queued")
    lead = _lead(status, saver=administrator)
    _rule("Queued", [assignee], administrator)

    with pytest.raises(APIPermissionError) as refused:
        tasks.apply_assignment_rules("CRM Lead", lead.pk, alice.pk)
    assert refused.value.message == f"No permission for CRM Lead {lead.pk}"
    assert not ToDo.objects.filter(reference_type="CRM Lead", reference_name=lead.pk).exists()

    tasks.apply_assignment_rules("CRM Lead", lead.pk, administrator.pk)
    todo = _open(lead)
    assert (todo.allocated_to_id, todo.assigned_by_id, todo.assignment_rule) == (
        assignee.pk, administrator.pk, "Queued",
    )


def test_the_queued_job_fails_when_its_user_no_longer_exists(status, administrator, make_user, caplog):
    """The job names a user who is gone when it runs: it fails, logged at warning, and nothing is
    applied (supervisor A-173). The old job ran as the bare name (`session_user` looks nobody up,
    `frappe_core/session.py:60-72`), which has no roles (`permissions/org_hierarchy.py:60-65`), so
    its read check refused it (`assignment_rules.py:326-330`): nothing applied there either."""
    assignee = make_user("gone-rule@example.com", first_name="Gone")
    lead = _lead(status, saver=administrator)
    _rule("Gone", [assignee], administrator)

    with caplog.at_level("WARNING", logger="activities.engine"):
        with pytest.raises(User.DoesNotExist):
            tasks.apply_assignment_rules("CRM Lead", lead.pk, "nobody@example.com")
    assert "user nobody@example.com no longer exists" in caplog.text
    assert not ToDo.objects.filter(reference_type="CRM Lead", reference_name=lead.pk).exists()


def test_a_missing_name_inline_is_not_found(administrator):
    """The old `apply` with no document (`assignment_rules.py:320-324`): "{doctype} {name} not
    found", asked before any rule is looked up."""
    with pytest.raises(DoesNotExistError) as missing:
        engine.bulk_apply("CRM Lead", ["CRM-LEAD-MISSING"], user=administrator)
    assert missing.value.message == "CRM Lead CRM-LEAD-MISSING not found"


def test_no_names_does_nothing(administrator, monkeypatch):
    """PE-64: `docnames` absent (the old call failed on the missing argument) or empty
    applies nothing and queues nothing."""
    queued = []
    monkeypatch.setattr(tasks.apply_assignment_rules, "delay", lambda *args: queued.append(args))
    assert engine.bulk_apply("CRM Lead", None, user=administrator) is None
    assert engine.bulk_apply("CRM Lead", "[]", user=administrator) is None
    assert queued == []
