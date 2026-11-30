"""ToDo: an assignment is a ToDo row (specs/ASSIGNMENTS.md sections 3-4).

Ported from `backend/frappe_platform/models.py:818-879`. ToDo is internal and has no
resource route: assignments are created only by the document assignment services and the
model and rule hooks, with their documented authorization (`core/withheld.py`).
"""

from django.db import models

from accounts.models import User
from core.exceptions import MandatoryError, ValidationError
from core.models import BaseDocument
from core.naming import Hash, Prompt

TODO_STATUS_CHOICES = [("Open", "Open"), ("Closed", "Closed"), ("Cancelled", "Cancelled")]
TODO_PRIORITY_CHOICES = [("High", "High"), ("Medium", "Medium"), ("Low", "Low")]


class ToDo(BaseDocument):
    """**Assignment lives here**, not in `_assign`, which is only a display cache of it.

    A user's delete deletes the ToDos allocated to them (CASCADE) and clears `assigned_by`
    on the others (SET_NULL), as the old backend and upstream's `User.on_trash`.
    `assignment_rule` keeps the rule's name, even after the rule is deleted.
    """

    DOCTYPE = "ToDo"
    NAME_STRATEGY = Hash()
    DYNAMIC_LINK_FIELDS = (("reference_type", "reference_name"),)
    READONLY_FIELDS = ("assignment_rule",)
    TEXT_LINK_FIELDS = {"assignment_rule": ("activities.AssignmentRule", "Assignment Rule")}
    # Assignment Rule is in upstream's ignore_links_on_delete: its ToDos keep the rule's
    # name after the rule is gone, and stay closable and cancellable (Codex R-33).
    ALLOW_DANGLING_LINK_FIELDS = ("assignment_rule",)

    status = models.CharField(
        max_length=50, choices=TODO_STATUS_CHOICES, default="Open", db_index=True
    )
    priority = models.CharField(max_length=50, choices=TODO_PRIORITY_CHOICES, default="Medium")
    date = models.DateField(null=True, blank=True)
    allocated_to = models.ForeignKey(
        User, on_delete=models.CASCADE, null=True, blank=True, related_name="todos", db_index=True
    )
    assigned_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name="assigned_todos"
    )
    description = models.TextField(blank=True, default="")
    reference_type = models.CharField(max_length=140, blank=True, default="", db_index=True)
    reference_name = models.CharField(max_length=140, blank=True, default="", db_index=True)
    assignment_rule = models.CharField("Assignment Rule", max_length=140, null=True, blank=True)

    class Meta(BaseDocument.Meta):
        ordering = ["-modified"]
        indexes = [
            # The Lead/Deal hierarchy rule's assignment subquery (SALES) reads this.
            models.Index(
                fields=["reference_type", "reference_name", "status"],
                name="todo_reference_status_idx",
            ),
        ]


# -- Assignment Rule (old `frappe_platform/models.py:575-742`) -------------------------------

ASSIGNMENT_RULE_TYPES = ("Round Robin", "Load Balancing", "Based on Field", "Weighted Distribution")
ASSIGNMENT_DAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")

_CHILD_STANDARD_FIELDS = (
    "name", "owner", "modified_by", "creation", "modified", "idx", "docstatus",
    "_assign", "_liked_by", "_comments", "_user_tags", "parenttype", "parentfield", "parent",
)


class AssignmentRuleUser(BaseDocument):
    """A user and weight under an Assignment Rule. The rule has two tables of it, `users`
    and `weighted_users`, told apart by `parentfield`, so the parent pointers are strings."""

    DOCTYPE = "Assignment Rule User"
    NAME_STRATEGY = Hash()
    IS_CHILD_TABLE = True
    CHILD_FIELDS = (*_CHILD_STANDARD_FIELDS, "user", "weight")

    parent = models.CharField(max_length=140, blank=True, default="", db_index=True)
    parenttype = models.CharField(max_length=140, blank=True, default="", db_index=True)
    parentfield = models.CharField(max_length=140, blank=True, default="", db_index=True)
    # PROTECT: a user named in a rule can't be deleted (spec section 4; upstream ignores
    # ToDo links on delete, not these).
    user = models.ForeignKey(User, on_delete=models.PROTECT, verbose_name="User")
    weight = models.IntegerField("Weight", default=1)

    class Meta(BaseDocument.Meta):
        ordering = ["idx"]


class AssignmentRuleDay(BaseDocument):
    """One weekday on which an Assignment Rule may run."""

    DOCTYPE = "Assignment Rule Day"
    NAME_STRATEGY = Hash()
    IS_CHILD_TABLE = True
    CHILD_FIELDS = (*_CHILD_STANDARD_FIELDS, "day")

    parent = models.CharField(max_length=140, blank=True, default="", db_index=True)
    parenttype = models.CharField(max_length=140, blank=True, default="", db_index=True)
    parentfield = models.CharField(max_length=140, blank=True, default="", db_index=True)
    day = models.CharField(
        "Day", max_length=20, blank=True, default="", choices=[(day, day) for day in ASSIGNMENT_DAYS]
    )

    class Meta(BaseDocument.Meta):
        ordering = ["idx"]


#: Upstream-facing copy (`frappe_platform/models.py:676-679`).
CODE_ONLY_MESSAGE = (
    "This condition was written as code. Build it with the condition editor in "
    "Settings → Assignment Rules; conditions written as code are not evaluated here."
)


class AssignmentRule(BaseDocument):
    """Frappe's Assignment Rule, as v15 `assignment_rule.json` plus the CRM's two JSON
    conditions (`crm/install.py:600-627`); only those are evaluated, as data. Withheld
    until ACTIVITIES routes it (`core/withheld.py`)."""

    DOCTYPE = "Assignment Rule"
    NAME_STRATEGY = Prompt()
    # System Manager and Administrator only, until ACTIVITIES' ViewSet carries the rules.
    ROW_RULES = "activities.permissions.AssignmentRuleRules"
    POLYMORPHIC_CHILD_TABLES = {
        "assignment_days": "activities.AssignmentRuleDay",
        "users": "activities.AssignmentRuleUser",
        "weighted_users": "activities.AssignmentRuleUser",
    }
    READONLY_FIELDS = ("last_user", "current_index")
    # Metadata only: a Link to DocType (v15 `assignment_rule.json`; old `LINK_FIELDS`, which
    # the old link check never validated, DocType not being a registered doctype).
    DOCTYPE_LINK_FIELDS = ("document_type",)

    document_type = models.CharField("Document Type", max_length=140)
    due_date_based_on = models.CharField("Due Date Based On", max_length=140, blank=True, default="")
    priority = models.IntegerField("Priority", default=0)
    disabled = models.BooleanField("Disabled", default=False)
    description = models.TextField("Description", default="Automatic Assignment")
    assign_condition = models.TextField("Assign Condition")
    assign_condition_json = models.TextField("Assign Condition JSON", blank=True, default="")
    unassign_condition = models.TextField("Unassign Condition", blank=True, default="")
    unassign_condition_json = models.TextField("Unassign Condition JSON", blank=True, default="")
    close_condition = models.TextField("Close Condition", blank=True, default="")
    rule = models.CharField(
        "Rule", max_length=50, choices=[(rule, rule) for rule in ASSIGNMENT_RULE_TYPES]
    )
    field = models.CharField("Field", max_length=140, blank=True, default="")
    last_user = models.ForeignKey(
        User,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="last_assignment_rules",
        verbose_name="Last User",
    )
    current_index = models.IntegerField("Current Index", default=0)

    class Meta(BaseDocument.Meta):
        ordering = ["-modified"]

    def child_rows(self, fieldname: str):
        model = AssignmentRuleDay if fieldname == "assignment_days" else AssignmentRuleUser
        return model._default_manager.filter(
            parent=str(self.pk), parenttype=self.DOCTYPE, parentfield=fieldname
        ).order_by("idx")

    def _assignment_days(self) -> list[str]:
        return [row.day for row in self.child_rows("assignment_days")] if self.pk else []

    def _validate_assignment_days(self) -> None:
        seen: set[str] = set()
        repeated: list[str] = []
        for day in self._assignment_days():
            if day in seen and day not in repeated:
                repeated.append(day)
            seen.add(day)
        if repeated:
            joined = repeated[0] if len(repeated) == 1 else f"{', '.join(repeated[:-1])} and {repeated[-1]}"
            raise ValidationError(f"The following Assignment Days have been repeated: {joined}")

    def _validate_conditions(self) -> None:
        from core.conditions import ConditionError, is_empty, validate

        for code_field, json_field in (
            ("assign_condition", "assign_condition_json"),
            ("unassign_condition", "unassign_condition_json"),
        ):
            json_value = getattr(self, json_field)
            try:
                validate(json_value)
                empty = is_empty(json_value)
            except ConditionError as exc:
                raise ValidationError(str(exc)) from exc
            if getattr(self, code_field).strip() and empty:
                raise ValidationError(CODE_ONLY_MESSAGE)
        if self.close_condition.strip():
            raise ValidationError(CODE_ONLY_MESSAGE)

    def _validate_days_are_given(self) -> None:
        """`assignment_days` is `reqd` in v15's JSON: a rule with none is refused with the
        table message. Not on an insert's first save: the serializer writes the children
        after it and saves the parent again, which is when this runs (spec section 5)."""
        if self._state.adding or self._assignment_days():
            return
        raise MandatoryError(messages=["Error: Data missing in table: Assignment Days"])

    def save(self, *args, user, **kwargs):
        if self.document_type == "ToDo":
            raise ValidationError("Assignment Rule is not allowed on document type <strong>ToDo</strong>")
        self._validate_assignment_days()
        self._validate_conditions()
        self._validate_days_are_given()
        return super().save(*args, user=user, **kwargs)
