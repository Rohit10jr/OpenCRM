"""ToDo: an assignment is a ToDo row (specs/ASSIGNMENTS.md sections 3-4).

Ported from `backend/frappe_platform/models.py:818-879`. ToDo is internal and has no
resource route: assignments are created only by the document assignment services and the
model and rule hooks, with their documented authorization (`core/withheld.py`).
"""

import secrets

from django.db import models

from accounts.models import User
from core.exceptions import MandatoryError, ValidationError
from core.models import AutoIncrementDocument, BaseDocument
from core.naming import FieldValue, Hash, Prompt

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


# -- CRM Task (ACTIVITIES act-1) -----------------------------------------------------------

TASK_PRIORITY_CHOICES = [("Low", "Low"), ("Medium", "Medium"), ("High", "High")]
TASK_STATUS_CHOICES = [
    ("Backlog", "Backlog"),
    ("Todo", "Todo"),
    ("In Progress", "In Progress"),
    ("Done", "Done"),
    ("Canceled", "Canceled"),
]


class CRMTask(AutoIncrementDocument):
    """A task (old `backend/crm_app/models/core_sales.py:1135-1242`; specs/ACTIVITIES.md §3.2).

    Never follows its lead or deal: `reference_doctype` / `reference_docname` are a plain
    reference, and who may use a task is the resource's rule alone (PE-55). **`assigned_to` is
    an assignment** (FINDINGS 15): a create with it assigns, a change re-assigns, a clear cancels
    the previous user's ToDo (`:1218-1229`; UPSTREAM_BUGS 58)."""

    DOCTYPE = "CRM Task"
    DYNAMIC_LINK_FIELDS = (("reference_doctype", "reference_docname"),)

    title = models.CharField(max_length=280)
    description = models.TextField(blank=True, default="")
    priority = models.CharField(max_length=20, choices=TASK_PRIORITY_CHOICES, blank=True, default="")
    status = models.CharField(max_length=20, choices=TASK_STATUS_CHOICES, blank=True, default="")
    start_date = models.DateField(null=True, blank=True)
    due_date = models.DateTimeField(null=True, blank=True)
    assigned_to = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name="crm_tasks"
    )
    reference_doctype = models.CharField(max_length=140, blank=True, default="", db_index=True)
    reference_docname = models.CharField(max_length=140, blank=True, default="", db_index=True)

    class Meta(BaseDocument.Meta):
        ordering = ["-modified"]
        indexes = [
            models.Index(fields=["reference_doctype", "reference_docname"], name="crm_task_reference_idx"),
        ]

    @classmethod
    def from_db(cls, db, field_names, values):
        instance = super().from_db(db, field_names, values)
        instance._loaded_assigned_to = instance.assigned_to_id
        return instance

    def save(self, *args, user, **kwargs):
        from activities.assignment import assign_to_user, cancel_assignment

        creating = self._state.adding
        previous = getattr(self, "_loaded_assigned_to", None)
        super().save(*args, user=user, **kwargs)
        by = user.pk if isinstance(user, models.Model) else str(user)
        if creating or (self.assigned_to_id and previous != self.assigned_to_id):
            if not creating and previous:
                cancel_assignment(self.DOCTYPE, self.pk, [previous], by=by)
            if self.assigned_to_id:
                assign_to_user(
                    self.DOCTYPE, self.pk, self.assigned_to_id, by=by,
                    description=self.title or self.description,
                )
        elif not self.assigned_to_id and previous:
            cancel_assignment(self.DOCTYPE, self.pk, [previous], by=by)
        self._loaded_assigned_to = self.assigned_to_id


# -- FCRM Note (ACTIVITIES act-2) --------------------------------------------------------

class FCRMNote(BaseDocument):
    """A note (old `backend/crm_app/models/core_sales.py:1245-1283`; specs/ACTIVITIES.md §3.3).

    Never follows its lead or deal (PE-55, spec §4). No version history: no `TRACKED_FIELDS`,
    as `backend/`. Deleting a note sets a call log's `note` to null (Call Log, act-3)."""

    DOCTYPE = "FCRM Note"
    NAME_STRATEGY = Hash()
    SEARCH_FIELD = "title"
    DYNAMIC_LINK_FIELDS = (("reference_doctype", "reference_docname"),)

    title = models.CharField(max_length=280)
    content = models.TextField(blank=True, default="")
    reference_doctype = models.CharField(max_length=140, blank=True, default="CRM Lead", db_index=True)
    reference_docname = models.CharField(max_length=140, blank=True, default="", db_index=True)

    class Meta(BaseDocument.Meta):
        ordering = ["-modified"]
        indexes = [
            models.Index(fields=["reference_doctype", "reference_docname"], name="fcrm_note_reference_idx"),
        ]


# -- CRM Call Log (ACTIVITIES act-3) -------------------------------------------------------

CALL_STATUS_CHOICES = [
    (status, status)
    for status in (
        "Initiated", "Ringing", "In Progress", "Completed", "Failed", "Busy", "No Answer",
        "Queued", "Canceled",
    )
]
CALL_TYPE_CHOICES = [("Incoming", "Incoming"), ("Outgoing", "Outgoing")]
TELEPHONY_MEDIUM_CHOICES = [("", ""), ("Manual", "Manual"), ("Twilio", "Twilio"), ("Exotel", "Exotel")]


class CRMCallLog(BaseDocument):
    """A call (old `backend/crm_app/models/telephony.py:84-198`; specs/ACTIVITIES.md §3.4).

    Named by `id` (`autoname=field:id`): a provider's call id is kept, and a blank one gets
    12 hex characters on create, as does a blank `telephony_medium` "Manual"
    (`crm_call_log.py:50-54`), so a call logged by hand names itself. Never follows its lead
    or deal (PE-55, spec §4). `links` is the Dynamic Link table: the lead, deal, note and
    task rows `activities/call_logs.py` appends. `from` and `to` are Python keywords,
    installed below with `add_to_class`."""

    DOCTYPE = "CRM Call Log"
    NAME_STRATEGY = FieldValue("id", label="ID")
    DYNAMIC_LINK_FIELDS = (("reference_doctype", "reference_docname"),)
    POLYMORPHIC_CHILD_TABLES = {"links": "contacts.DynamicLink"}

    @staticmethod
    def linked_document_title(instance) -> str:
        """A call in another document's linked list (old `api/doc.py:461-464`; upstream
        `crm/api/doc.py:700-708`)."""
        return f"Call from {getattr(instance, 'from')} to {getattr(instance, 'to')}"

    id = models.CharField(max_length=140, blank=True, default="")
    status = models.CharField(max_length=20, choices=CALL_STATUS_CHOICES)
    type = models.CharField(max_length=20, choices=CALL_TYPE_CHOICES)
    medium = models.CharField(max_length=140, blank=True, default="")
    telephony_medium = models.CharField(
        max_length=20, choices=TELEPHONY_MEDIUM_CHOICES, blank=True, default=""
    )
    start_time = models.DateTimeField(null=True, blank=True)
    end_time = models.DateTimeField(null=True, blank=True)
    #: Duration, in seconds.
    duration = models.IntegerField(null=True, blank=True)
    recording_url = models.TextField(blank=True, default="")
    note = models.ForeignKey(FCRMNote, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    receiver = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name="received_calls"
    )
    caller = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name="placed_calls"
    )
    reference_doctype = models.CharField(max_length=140, blank=True, default="CRM Lead", db_index=True)
    reference_docname = models.CharField(max_length=140, blank=True, default="", db_index=True)

    class Meta(BaseDocument.Meta):
        ordering = ["-creation"]
        indexes = [
            models.Index(fields=["reference_doctype", "reference_docname"], name="call_log_reference_idx"),
        ]

    def save(self, *args, user, **kwargs):
        if self._state.adding:
            if not self.id:
                self.id = secrets.token_hex(6)  # upstream's generate_hash(length=12)
            if not self.telephony_medium:
                self.telephony_medium = "Manual"
        return super().save(*args, user=user, **kwargs)


CRMCallLog.add_to_class("from", models.CharField(max_length=140))
CRMCallLog.add_to_class("to", models.CharField(max_length=140))


# -- Comment (ACTIVITIES act-4) ------------------------------------------------------------


class Comment(BaseDocument):
    """A comment, like, assignment or attachment note on another document (old
    `backend/frappe_platform/models.py:941-966`; specs/ACTIVITIES.md §3.5).

    Follows the document it hangs off (`activities.permissions.CommentRules`, through
    `CommentViewSet`). `comment_type` defaults to `Comment`, the type the timeline counts
    (`crm/api/doc.py:664-667`). A save rebuilds the parent's `_comments`, raises a lead or
    deal to the top of its list and tells the parent's subscribers (`activities/signals.py`).
    Deleting a parent deletes its comments (`core/children.py`); deleting a comment cleans
    nothing of its own."""

    DOCTYPE = "Comment"
    NAME_STRATEGY = Hash()
    DYNAMIC_LINK_FIELDS = (("reference_doctype", "reference_name"),)

    comment_type = models.CharField(max_length=50, default="Comment", db_index=True)
    comment_email = models.CharField(max_length=140, blank=True, default="")
    comment_by = models.CharField(max_length=280, blank=True, default="")
    subject = models.TextField(blank=True, default="")
    content = models.TextField(blank=True, default="")
    reference_doctype = models.CharField(max_length=140, blank=True, default="", db_index=True)
    reference_name = models.CharField(max_length=140, blank=True, default="", db_index=True)
    published = models.BooleanField(default=False)

    class Meta(BaseDocument.Meta):
        ordering = ["-creation"]
        indexes = [
            models.Index(fields=["reference_doctype", "reference_name"], name="comment_reference_idx"),
        ]


# -- Communication (ACTIVITIES act-5) ------------------------------------------------------


class Communication(BaseDocument):
    """An email on another document's timeline (old `backend/frappe_platform/models.py:881-938`;
    specs/ACTIVITIES.md §3.5).

    Follows the document it hangs off (`activities.permissions.CommunicationRules`, through
    `CommunicationViewSet`). `communication_type` defaults to `Communication`, which the kanban
    badge counts with `Automated Message` (`crm/api/doc.py:645-663`). A save on a lead or deal
    bumps the parent's `modified`, may move its `communication_status`, and tells the parent's
    subscribers (`activities/signals.py`). Deleting a parent clears the reference and keeps the
    email (`core/children.py`); deleting a communication cleans nothing of its own."""

    DOCTYPE = "Communication"
    NAME_STRATEGY = Hash()
    DYNAMIC_LINK_FIELDS = (("reference_doctype", "reference_name"),)

    subject = models.TextField(blank=True, default="")
    content = models.TextField(blank=True, default="")
    communication_type = models.CharField(max_length=50, default="Communication", db_index=True)
    communication_medium = models.CharField(max_length=50, blank=True, default="")
    sent_or_received = models.CharField(max_length=50, blank=True, default="")
    sender = models.CharField(max_length=140, blank=True, default="")
    sender_full_name = models.CharField(max_length=280, blank=True, default="")
    recipients = models.TextField(blank=True, default="")
    cc = models.TextField(blank=True, default="")
    bcc = models.TextField(blank=True, default="")
    reference_doctype = models.CharField(max_length=140, blank=True, default="", db_index=True)
    reference_name = models.CharField(max_length=140, blank=True, default="", db_index=True)
    status = models.CharField(max_length=50, blank=True, default="Linked")
    read_by_recipient = models.BooleanField(default=False)
    seen = models.BooleanField(default=False)
    has_attachment = models.BooleanField(default=False)
    #: **Also the "sent" stamp** (old `models.py:911-919`): upstream defaults it to Now and
    #: tracks delivery in `delivery_status` and Email Queue, which `backend/` lacks, so the send
    #: (act-9) stamps it and a redelivered task skips a row that carries one.
    communication_date = models.DateTimeField(null=True, blank=True)
    #: RFC 5322 `Message-ID`, stored **without** the angle brackets, as upstream
    #: (`email.py:_make`).
    message_id = models.CharField(max_length=280, blank=True, default="", db_index=True)
    #: The name of the Communication this one answers; its `message_id` becomes the outgoing
    #: `In-Reply-To` header.
    in_reply_to = models.CharField(max_length=140, blank=True, default="", db_index=True)
    #: The Email Account that sent it (`mixins.py:181-193`, `db_set("email_account", ...)`).
    email_account = models.CharField(max_length=140, blank=True, default="")

    class Meta(BaseDocument.Meta):
        ordering = ["-creation"]
        indexes = [
            models.Index(fields=["reference_doctype", "reference_name"], name="communication_reference_idx"),
        ]
