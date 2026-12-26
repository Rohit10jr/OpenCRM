"""The Assignment Rule engine (specs/ASSIGNMENTS.md sections 3-5).

Ported from `backend/crm_app/assignment_rules.py`, with `bulk_apply` and its queued job
(`activities.tasks.apply_assignment_rules`, ACTIVITIES act-10). The order and the status transitions follow v15
`frappe/automation/doctype/assignment_rule/assignment_rule.py:69-420`. Conditions are the
JSON the CRM's editor saves, evaluated as data by `core.conditions`; saved Python is never
run (FINDINGS 80). A `ConditionError` logs "Auto assignment failed: ..." at warning and
counts as false; nothing else is swallowed, so a template error in a rule's description
fails the save of the document being assigned, as upstream.

The acting user is an argument (S16): the save hook passes the saved row's writer stamp,
which a User save does not have (PE-46).
"""

from __future__ import annotations

import hashlib
import logging
from collections.abc import Iterable

from django.apps import apps
from django.core.cache import cache
from django.db import connection, transaction
from django.db.models import Count
from django.db.models.signals import post_delete, post_save, pre_save
from django.utils import timezone

from core.conditions import ConditionError, document_values, evaluate
from core.doctypes import doctype_of, is_child_table
from core.templates import render_template

logger = logging.getLogger(__name__)

_RULES_CACHE_PREFIX = "assignment-rules:enabled:"
_DUE_RULES_CACHE_PREFIX = "assignment-rules:due:"
#: Never assigned: ToDo and Assignment Rule themselves, and Version (upstream's
#: `log_types` the port has).
SKIP_DOCTYPES = frozenset({"ToDo", "Assignment Rule", "Version"})

#: The test seam for `frappe.flags.assignment_day`: a weekday name here wins over today's.
assignment_day: str | None = None
_rules_table_ready = False


def _models():
    from activities.models import AssignmentRule, AssignmentRuleUser, ToDo

    return AssignmentRule, AssignmentRuleUser, ToDo


def _rules_table_exists() -> bool:
    """Inert while a first `migrate` has not created the table yet."""
    global _rules_table_ready
    if not _rules_table_ready:
        AssignmentRule = _models()[0]
        _rules_table_ready = AssignmentRule._meta.db_table in connection.introspection.table_names()
    return _rules_table_ready


def _cache_key(prefix: str, doctype: str) -> str:
    # Memcached refuses spaces in keys; a digest also keeps odd spellings apart.
    return f"{prefix}{hashlib.sha256(doctype.encode()).hexdigest()}"


def _rule_names(doctype: str) -> list[str]:
    if not _rules_table_exists():
        return []
    key = _cache_key(_RULES_CACHE_PREFIX, doctype)
    names = cache.get(key)
    if names is None:
        AssignmentRule = _models()[0]
        names = list(
            AssignmentRule._default_manager.filter(document_type=doctype, disabled=False)
            .order_by("-priority")
            .values_list("pk", flat=True)
        )
        cache.set(key, names, None)
    return names


def _due_rule_names(doctype: str) -> list[str]:
    if not _rules_table_exists():
        return []
    key = _cache_key(_DUE_RULES_CACHE_PREFIX, doctype)
    names = cache.get(key)
    if names is None:
        AssignmentRule = _models()[0]
        names = list(
            AssignmentRule._default_manager.filter(document_type=doctype, disabled=False)
            .exclude(due_date_based_on="")
            .values_list("pk", flat=True)
        )
        cache.set(key, names, None)
    return names


def _invalidate_for(doctype: str | None) -> None:
    if doctype:
        cache.delete_many(
            [_cache_key(_RULES_CACHE_PREFIX, doctype), _cache_key(_DUE_RULES_CACHE_PREFIX, doctype)]
        )


def _remember_rule_doctype(sender, instance, raw=False, **kwargs) -> None:
    instance._previous_assignment_rule_doctype = None
    if raw or instance._state.adding or not instance.pk:
        return
    instance._previous_assignment_rule_doctype = (
        sender._default_manager.filter(pk=instance.pk).values_list("document_type", flat=True).first()
    )


def _invalidate_rule_cache(sender, instance, **kwargs) -> None:
    """Both the rule's current and its previous `document_type` (spec section 4)."""
    _invalidate_for(getattr(instance, "document_type", None))
    _invalidate_for(getattr(instance, "_previous_assignment_rule_doctype", None))


def _is_not_applicable_today(rule) -> bool:
    days = [row.day for row in rule.child_rows("assignment_days")]
    today = assignment_day or timezone.localdate().strftime("%A")
    return bool(days and today not in days)


def _safe_eval(rule, fieldname: str, values: dict) -> bool:
    json_field = {
        "assign_condition": "assign_condition_json",
        "unassign_condition": "unassign_condition_json",
        # The model refuses a close condition; the branch keeps `apply` statement for
        # statement with the old engine if imported data reaches it.
        "close_condition": "close_condition",
    }[fieldname]
    condition = getattr(rule, json_field, "")
    if not condition:
        return False
    try:
        return evaluate(condition, values)
    except ConditionError as exc:
        logger.warning("Auto assignment failed: %s", exc)
        return False


def get_assignments(doctype: str, name) -> list:
    ToDo = _models()[2]
    return list(
        ToDo._default_manager.filter(reference_type=doctype, reference_name=str(name))
        .exclude(status="Cancelled")
        .order_by("pk")[:5]
    )


def _set_status(todos: Iterable, status: str, *, by) -> bool:
    from accounts.roles import ADMINISTRATOR

    found = False
    for todo in list(todos):
        found = True
        if todo.status == status:
            continue
        todo.status = status
        # save(), not update(): `_assign` and the notification run once each.
        todo.save(user=by or ADMINISTRATOR)
    return found


def _todos(doctype: str, name):
    return _models()[2]._default_manager.filter(reference_type=doctype, reference_name=str(name))


def clear_assignment(doctype: str, name, *, by) -> bool:
    return _set_status(_todos(doctype, name), "Cancelled", by=by)


def close_assignments(doctype: str, name, *, by) -> bool:
    return _set_status(
        _todos(doctype, name).exclude(status__in=("Cancelled", "Closed")), "Closed", by=by
    )


def reopen_closed_assignment(doctype: str, name, *, by) -> bool:
    return _set_status(_todos(doctype, name).filter(status="Closed"), "Open", by=by)


def _round_robin_user(rule) -> str | None:
    users = [row.user_id for row in rule.child_rows("users") if row.user_id]
    if not users:
        return None
    if not rule.last_user_id or rule.last_user_id == users[-1]:
        return users[0]
    try:
        return users[users.index(rule.last_user_id) + 1]
    except (ValueError, IndexError):
        return users[0]


def _load_balancing_user(rule) -> str | None:
    ToDo = _models()[2]
    users = [row.user_id for row in rule.child_rows("users") if row.user_id]
    if not users:
        return None
    counts = dict(
        ToDo._default_manager.filter(
            reference_type=rule.document_type, status="Open", allocated_to_id__in=users
        )
        .values("allocated_to_id")
        .annotate(total=Count("pk"))
        .values_list("allocated_to_id", "total")
    )
    # min is stable: equal counts keep the table's idx order.
    return min(users, key=lambda user: counts.get(user, 0))


def _user_exists(user) -> bool:
    from accounts.models import User

    return bool(user) and User._default_manager.filter(pk=user).exists()


def _based_on_field_user(rule, values: dict) -> str | None:
    user = values.get(rule.field)
    return str(user) if _user_exists(user) else None


def _weighted_user(rule) -> str | None:
    AssignmentRule, AssignmentRuleUser, _ = _models()
    with transaction.atomic():
        locked = AssignmentRule._default_manager.select_for_update().get(pk=rule.pk)
        rows = list(
            AssignmentRuleUser._default_manager.filter(
                parenttype="Assignment Rule", parent=str(rule.pk), parentfield="weighted_users"
            ).order_by("idx")
        )
        users = [(row.user_id, row.weight or 1) for row in rows if row.user_id]
        total_weight = sum(weight for _, weight in users)
        if not users or total_weight <= 0:
            return None
        slot = (locked.current_index or 0) % total_weight
        cumulative = 0
        for user, weight in users:
            cumulative += weight
            if slot < cumulative:
                AssignmentRule._default_manager.filter(pk=locked.pk).update(
                    current_index=(locked.current_index or 0) + 1
                )
                return user
    return None


def get_user(rule, values: dict) -> str | None:
    if rule.rule == "Round Robin":
        return _round_robin_user(rule)
    if rule.rule == "Load Balancing":
        return _load_balancing_user(rule)
    if rule.rule == "Based on Field":
        return _based_on_field_user(rule, values)
    if rule.rule == "Weighted Distribution":
        return _weighted_user(rule)
    return None


def do_assignment(rule, doc, values: dict, *, by) -> bool:
    from activities.assignment import assign_to_user

    AssignmentRule = _models()[0]
    doctype, name = doctype_of(type(doc)), doc.pk
    clear_assignment(doctype, name, by=by)
    user = get_user(rule, values)
    if not _user_exists(user):
        return False
    due_date = values.get(rule.due_date_based_on) if rule.due_date_based_on else None
    created = assign_to_user(
        doctype,
        name,
        user,
        by=by,
        description=render_template(rule.description, values),
        assignment_rule=str(rule.pk),
        date=due_date,
    )
    if not created:
        return False
    # Frappe's db_set: no validation, no `modified` bump.
    AssignmentRule._default_manager.filter(pk=rule.pk).update(last_user_id=user)
    rule.last_user_id = user
    return True


def apply(doc, *, by) -> bool | None:
    """Apply the doctype's enabled rules in v15's exact unassign / assign / close order."""
    AssignmentRule, _, ToDo = _models()
    doctype = doctype_of(type(doc))
    if doctype in SKIP_DOCTYPES:
        return None
    names = _rule_names(doctype)
    if not names:
        return None
    rules_by_name = AssignmentRule._default_manager.in_bulk(names)
    rules = [rules_by_name[rule_name] for rule_name in names if rule_name in rules_by_name]
    if not rules:
        return None

    values = document_values(doc)
    assignments = get_assignments(doctype, doc.pk)
    clear = True
    new_apply = False

    if assignments:
        clear = False
        for rule in rules:
            if _is_not_applicable_today(rule):
                continue
            if (
                rule.unassign_condition
                and rule.pk in [todo.assignment_rule for todo in assignments]
                and _safe_eval(rule, "unassign_condition", values)
            ):
                clear = clear_assignment(doctype, doc.pk, by=by)
            else:
                clear = False
            if clear:
                break

    if clear:
        for rule in rules:
            if _is_not_applicable_today(rule):
                continue
            if _safe_eval(rule, "assign_condition", values):
                new_apply = do_assignment(rule, doc, values, by=by)
            if new_apply:
                break

    assignments = get_assignments(doctype, doc.pk)
    if assignments:
        for rule in rules:
            if _is_not_applicable_today(rule):
                continue
            if not new_apply:
                if _safe_eval(rule, "close_condition", values):
                    _set_status(_todos(doctype, doc.pk), "Closed", by=by)
                    break
                if reopen_closed_assignment(doctype, doc.pk, by=by):
                    break
            if _safe_eval(rule, "close_condition", values):
                close_assignments(doctype, doc.pk, by=by)
    return new_apply


#: `bulk_apply` runs this many names inline and queues more, one job per name (old
#: `assignment_rules.py:477`).
BULK_APPLY_INLINE_LIMIT = 5


def apply_by_name(doctype: str, name, *, user):
    """The old `apply(doctype=..., name=..., user=...)` with no document
    (`assignment_rules.py:315-329`): the document found by name, read on it asked of its
    resource's own rule as `user`, then `apply` with `user` as the actor. A missing document is
    404 "{doctype} {name} not found"; a refused read 403 "No permission for {doctype} {name}".
    Both are asked before the rules are looked up, so a doctype with no rule answers them too."""
    from core.doctypes import model_for_doctype
    from core.exceptions import DoesNotExistError, PermissionError
    from core.query import by_name
    from core.resources import rules_for
    from core.translate import _

    if not doctype or doctype in SKIP_DOCTYPES:
        return None
    model = model_for_doctype(doctype)
    if model is None:
        raise DoesNotExistError(_("DocType {0} not found").format(doctype))
    doc = by_name(model, name).first()
    if doc is None:
        raise DoesNotExistError(_("{0} {1} not found").format(doctype, name))
    rules = rules_for(model)
    if rules is not None and rules.has_object_rule(user, doc, "read") is False:
        raise PermissionError(
            _("No permission for {0} {1}").format(doctype, name), title=_("Not Permitted")
        )
    return apply(doc, by=user.pk)


def apply_queued(doctype: str, name, user_name: str | None):
    """The queued job's work (old `apply_task`, `assignment_rules.py:466-469`, which ran `apply`
    under `session_user(user)`): `apply_by_name` as the user named, found in the worker. A user
    who no longer exists fails the job, logged at warning, with nothing applied."""
    from accounts.models import User
    from core.query import by_name

    user = by_name(User, user_name or "").first()
    if user is None:
        logger.warning(
            "Assignment rules not applied to %s %s: user %s no longer exists", doctype, name, user_name
        )
        raise User.DoesNotExist(f"User {user_name} not found")
    return apply_by_name(doctype, name, user=user)


def bulk_apply(doctype: str, docnames, *, user) -> None:
    """The old `bulk_apply` (`assignment_rules.py:472-483`): `docnames` a list or its JSON text.
    More than five names: one queued job per name, taking the caller's name (S16), and nothing
    asked now; the job asks it. Five or fewer: `apply_by_name` per name, in order, with no
    transaction around them, so a refusal leaves the names before it applied. Absent, nothing
    (PE-64: the old call failed on the missing argument)."""
    from activities.tasks import apply_assignment_rules
    from core.query import parse_json_param

    names = [str(name) for name in parse_json_param(docnames, [])]
    background = len(names) > BULK_APPLY_INLINE_LIMIT
    for name in names:
        if background:
            apply_assignment_rules.delay(doctype, name, user.pk)
        else:
            apply_by_name(doctype, name, user=user)
    return None


def _remember_due_values(sender, instance, raw=False, **kwargs) -> None:
    """The fields enabled due-date rules name, as stored before this write."""
    AssignmentRule = _models()[0]
    instance._assignment_rule_due_values = {}
    if raw:
        return
    names = _due_rule_names(doctype_of(sender))
    if not names or instance._state.adding or not instance.pk:
        return
    fields = list(
        AssignmentRule._default_manager.filter(pk__in=names)
        .exclude(due_date_based_on="")
        .values_list("due_date_based_on", flat=True)
    )
    concrete = {field.name for field in sender._meta.concrete_fields}
    fields = [field for field in dict.fromkeys(fields) if field in concrete]
    if fields:
        instance._assignment_rule_due_values = (
            sender._default_manager.filter(pk=instance.pk).values(*fields).first() or {}
        )


def update_due_date(doc, *, by) -> None:
    """A changed due-date field moves the rule's Open ToDos (old `:413-436`)."""
    from accounts.roles import ADMINISTRATOR

    AssignmentRule, _, ToDo = _models()
    doctype = doctype_of(type(doc))
    names = _due_rule_names(doctype)
    if not names:
        return
    previous = getattr(doc, "_assignment_rule_due_values", {})
    for rule in AssignmentRule._default_manager.filter(pk__in=names):
        field = rule.due_date_based_on
        if not field or field not in previous or not hasattr(doc, field):
            continue
        field_object = doc._meta.get_field(field)
        value = getattr(doc, field_object.attname if field_object.is_relation else field)
        if previous[field] == value:
            continue
        for todo in ToDo._default_manager.filter(
            assignment_rule=rule.pk, reference_type=doctype, reference_name=str(doc.pk), status="Open"
        ):
            todo.date = value
            todo.save(user=by or ADMINISTRATOR)


def run_after_save(instance, *, by) -> None:
    """`on_update`: `apply`, then `update_due_date` (v15 `hooks.py:172-173`). The cached
    rule lookup comes first, so a warm doctype with no rules costs no query."""
    if _rule_names(doctype_of(type(instance))):
        apply(instance, by=by)
    update_due_date(instance, by=by)


def _on_document_save(sender, instance, raw=False, update_fields=None, **kwargs) -> None:
    # A partial save is upstream's `db_set` / `set_value`, which runs no hook.
    if raw or update_fields:
        return
    # Lead and Deal assign their owner first, then call `run_after_save` themselves, so a
    # rule sees the owner's assignment as upstream's does (SALES).
    if getattr(sender, "RUNS_ASSIGNMENT_RULES_AFTER_OWNER_SYNC", False):
        return
    # The saved row's writer is the actor; a User save has none (PE-46).
    run_after_save(instance, by=getattr(instance, "modified_by_id", None))


def eligible_models():
    """Every non-child document model, User included, except the skipped doctypes, as the
    old connector (`assignment_rules.py:503-516`) and `core.children.connect_cascades`."""
    from core.models import BaseDocument

    for model in apps.get_models():
        if (
            isinstance(model, type)
            and (issubclass(model, BaseDocument) or getattr(model, "DOCTYPE", None))
            and not model._meta.abstract
            and not is_child_table(model)
            and doctype_of(model) not in SKIP_DOCTYPES
        ):
            yield model


def connect_signals() -> None:
    AssignmentRule = _models()[0]
    pre_save.connect(_remember_rule_doctype, sender=AssignmentRule, dispatch_uid="activities.engine.rule.pre")
    post_save.connect(_invalidate_rule_cache, sender=AssignmentRule, dispatch_uid="activities.engine.rule.save")
    post_delete.connect(_invalidate_rule_cache, sender=AssignmentRule, dispatch_uid="activities.engine.rule.delete")
    for model in eligible_models():
        label = model._meta.label
        pre_save.connect(_remember_due_values, sender=model, dispatch_uid=f"activities.engine.due.{label}")
        post_save.connect(_on_document_save, sender=model, dispatch_uid=f"activities.engine.apply.{label}")
