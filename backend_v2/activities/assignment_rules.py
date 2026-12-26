"""Assignment Rule's two actions (specs/ACTIVITIES.md §3.7; act-10), ported from
`backend/crm_app/api/assignment_rule.py`: the rules summary the settings screen lists, and the
duplicate. `AssignmentRuleViewSet` serves them as `GET assignment-rules/summary/` and
`POST assignment-rules/<docname>/duplicate/`.
"""

from django.db import transaction
from django.db.models import Exists, OuterRef

from core.exceptions import DoesNotExistError, PermissionError
from core.query import by_name
from core.translate import _

#: The doctypes whose rules the summary lists (old `assignment_rule.py:26`).
SUMMARY_DOCTYPES = ("CRM Lead", "CRM Deal")


def rules_summary() -> list[dict]:
    """The old `get_assignment_rules_list` (`assignment_rule.py:16-29`): every rule on CRM Lead
    or CRM Deal as `{name, description, disabled, priority, users_exists}`, in the model's
    order. `users_exists` is true when the rule has any user row, in `users` or in
    `weighted_users` (the old subquery matches the parent alone).

    The route asks a CRM role first (PE-55); behind it, every rule is listed whatever
    Assignment Rule's own rule says, as `backend/` (UPSTREAM_BUGS 55): the screen lists the
    rules to every CRM user."""
    from activities.models import AssignmentRule, AssignmentRuleUser

    users = AssignmentRuleUser._default_manager.filter(parent=OuterRef("pk"))
    return list(
        AssignmentRule._default_manager.filter(document_type__in=SUMMARY_DOCTYPES)
        .annotate(users_exists=Exists(users))
        .values("name", "description", "disabled", "priority", "users_exists")
    )


def duplicate_rule(viewset_class, docname: str, new_name, *, user) -> dict:
    """The old `duplicate_assignment_rule` (`assignment_rule.py:32-66`), in the old order:

    1. the source by name, else 404 "Assignment Rule {docname} not found" (`:41-43`);
    2. its data, every field and the three tables, as the resource's serializer reads it, named
       `new_name` (`:45-47`);
    3. create, asked of the resource's own rule about the source, else 403 "Not permitted to
       create Assignment Rule" (`:52-55`);
    4. one transaction: the copy created through the resource's serializer, as the resource's
       create (the same validation and messages; a taken name the create route's 409), then
       `last_user` and `current_index` copied by `update()`: read-only to callers, but upstream
       copies them with the rest of the loaded document (`:57-64`).

    Answers the copy's data. `new_name` absent: the create route's refusal of a missing name
    (PE-64: the old call failed on the missing argument)."""
    from activities.models import AssignmentRule

    source = by_name(AssignmentRule, docname).first()
    if source is None:
        raise DoesNotExistError(_("Assignment Rule {0} not found").format(docname))
    serializer_class = viewset_class.serializer_class
    payload = dict(serializer_class(source, context={"user": user}).data)
    if new_name is None:
        # Absent, as a create without a name: the create route's own refusal (Codex R-65).
        payload.pop("name", None)
    else:
        payload["name"] = new_name
    if viewset_class.has_object_rule(user, source, "create") is False:
        raise PermissionError(_("Not permitted to create Assignment Rule"), title=_("Not Permitted"))

    serializer = serializer_class(data=payload, context={"user": user})
    serializer.is_valid(raise_exception=True)
    with transaction.atomic():
        copied = serializer.save(user=user)
        AssignmentRule._default_manager.filter(pk=copied.pk).update(
            last_user_id=source.last_user_id, current_index=source.current_index
        )
        copied = AssignmentRule._default_manager.get(pk=copied.pk)
    return serializer_class(copied, context={"user": user}).data
