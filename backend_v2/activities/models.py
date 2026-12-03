"""ToDo: an assignment is a ToDo row (specs/ASSIGNMENTS.md sections 3-4).

Ported from `backend/frappe_platform/models.py:818-879`. ToDo is internal and has no
resource route: assignments are created only by the document assignment services and the
model and rule hooks, with their documented authorization (`core/withheld.py`).
"""

import re
import secrets
import shutil
from html import escape
from urllib.parse import quote, unquote

from django.conf import settings
from django.db import models

from accounts.models import User
from activities import files as file_store
from core.doctypes import model_for_doctype
from core.exceptions import MandatoryError, ValidationError, throw
from core.models import AutoIncrementDocument, BaseDocument
from core.naming import FieldValue, Hash, Prompt
from core.query import by_name
from core.translate import _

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
    until ACTIVITIES milestone 10, which serves it at `assignment-rules/`
    (`activities.views.AssignmentRuleViewSet`)."""

    DOCTYPE = "Assignment Rule"
    NAME_STRATEGY = Prompt()
    # System Manager and Administrator only. The routed ViewSet calls the same two rules;
    # kept here as Lead and Deal keep theirs (`core.resources.rules_for` answers the route).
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


# -- Email Template (ACTIVITIES act-9) -----------------------------------------------------


class EmailTemplate(BaseDocument):
    """A mail template the composer renders against a lead or deal (old
    `backend/frappe_platform/models.py:969-1012`, upstream overridden by
    `crm/overrides/email_template.py`; specs/ACTIVITIES.md §3.6). Named by the user (`Prompt`),
    shown as its title. No validation, as `backend/` (upstream's `validate_template` and required
    `subject` are not ported). A CRM role reads it; Administrator and System Manager write it
    (`activities.permissions.EmailTemplateRules`, PE-55). `response_` is `response_html` when
    `use_html` is set, else `response` (`activities/email_templates.py`)."""

    DOCTYPE = "Email Template"
    NAME_STRATEGY = Prompt()

    enabled = models.BooleanField(default=True)
    use_html = models.BooleanField(default=False)
    subject = models.TextField(blank=True, default="")
    response = models.TextField(blank=True, default="")
    response_html = models.TextField(blank=True, default="")
    reference_doctype = models.CharField(max_length=140, blank=True, default="")

    class Meta(BaseDocument.Meta):
        ordering = ["-modified"]


# -- Tag (ACTIVITIES act-11) ---------------------------------------------------------------


class Tag(BaseDocument):
    """A tag name (old `backend/frappe_platform/models.py:1381-1387`; specs/ACTIVITIES.md §3.6).
    Named by the tag text (`Prompt`), no other field, as `backend/` (version-15's `description` is
    not ported). A document's tags are not rows here: they are its own `_user_tags` column, and
    this table holds the names they draw from (`activities/tags.py`). A CRM role reads, writes,
    creates and renames a tag; Administrator and System Manager delete one
    (`activities.permissions.TagRules`, PE-55). Deleting or renaming one leaves every document's
    `_user_tags` as it was, as `backend/`."""

    DOCTYPE = "Tag"
    NAME_STRATEGY = Prompt()

    class Meta(BaseDocument.Meta):
        ordering = ["name"]


# -- File (ACTIVITIES act-6) ---------------------------------------------------------------


#: `file.py:189`: what may not appear in `attached_to_field`.
_SPECIAL_CHAR_PATTERN = re.compile(r"[\W]", flags=re.UNICODE)


class File(BaseDocument):
    """An attachment, and the bytes behind it (old `backend/frappe_platform/models.py:1015-1378`;
    specs/ACTIVITIES.md §3.5).

    `file_url` is a URL string, not a `FileField`: `/files/<name>` or `/private/files/<name>`
    under `MEDIA_ROOT` (`activities/files.py`), or a remote `http(s)://` link stored as is. It
    follows the document it is attached to (`activities.permissions.FileRules`, through
    `FileViewSet`), with the File short-circuits: public is readable by anyone, the owner may
    do anything, a private file attached to nothing is its owner's alone.

    The insert pipeline is upstream's `file.py:103-138` and `858-940`: the content is hashed,
    deduplicated against a row with the same hash and privacy, named without collisions and
    written; then an `Attachment` Comment on the parent, when the parent exists. A privacy flip
    on an existing row moves the bytes and repoints the parent's Attach field (`313-394`).
    Deleting the last row that names a file deletes the bytes (`activities/signals.py`,
    pre_delete, so a parent's cascade, which deletes by queryset, is covered); a direct delete
    with a user also writes "Attachment Removed" on the parent.

    **Not ported, deliberately, as `backend/`:** upstream refuses a row whose local `file_url`
    names nothing on disk (`validate_file_on_disk`, `file.py:462-470`). A row with a URL and no
    content is how a comment or an email copies an attachment; it is metadata, and when its
    file is on disk the hash and size are filled from it.
    """

    DOCTYPE = "File"
    NAME_STRATEGY = Hash()
    DYNAMIC_LINK_FIELDS = (("attached_to_doctype", "attached_to_name"),)

    file_name = models.CharField(max_length=280, blank=True, default="")
    file_url = models.CharField(max_length=500, blank=True, default="")
    is_private = models.BooleanField(default=False)
    attached_to_doctype = models.CharField(max_length=140, blank=True, default="", db_index=True)
    attached_to_name = models.CharField(max_length=140, blank=True, default="", db_index=True)
    attached_to_field = models.CharField(max_length=140, blank=True, default="")
    folder = models.CharField(max_length=280, blank=True, default="")
    file_size = models.BigIntegerField(default=0)
    content_hash = models.CharField(max_length=140, blank=True, default="")

    #: The bytes to store, set by the uploader before `save()`. Never a column: upstream's
    #: `content` is the same transient attribute (`file.py:78-84`).
    _content: bytes | None = None

    class Meta(BaseDocument.Meta):
        ordering = ["-creation"]
        indexes = [
            models.Index(fields=["attached_to_doctype", "attached_to_name"], name="file_attached_to_idx"),
        ]

    # ------------------------------------------------------------------ lifecycle

    @property
    def is_remote_file(self) -> bool:
        """`file.py:87-90`."""
        if self.file_url:
            return self.file_url.startswith(file_store.URL_PREFIXES)
        return not self._content

    def save(self, *args, user, **kwargs):
        creating = self._state.adding
        if creating:
            self._before_insert()
        else:
            self._handle_is_private_changed(user)
        self._validate()
        result = super().save(*args, user=user, **kwargs)
        if creating:
            self._create_attachment_record(user)
        return result

    def delete(self, *args, user=None, **kwargs):
        """`file.py:240-248` (`on_trash`). The bytes go in the pre_delete receiver, so a
        cascade from the parent's deletion clears them too. "Attachment Removed" is written
        only on a direct delete by a user (the record route passes it): in the cascade the
        document that would carry it is itself going, and the old queryset deletes
        (`delete_attachment`) write none either."""
        if user is not None:
            self._add_comment_in_reference_doc("Attachment Removed", self.file_name, user)
        return super().delete(*args, **kwargs)

    def _before_insert(self) -> None:
        """`file.py:103-138`, minus the folder tree, the extension whitelist and the
        attachment limit, as `backend/`."""
        if self.attached_to_doctype and not self.attached_to_name:
            self.attached_to_doctype = ""
            self.attached_to_field = ""
        self.file_url = unquote(self.file_url) if self.file_url else ""
        if not self.folder:
            self.folder = "Home/Attachments" if self.attached_to_doctype else "Home"
        if not self.is_private and self.file_url:
            self.is_private = self.file_url.startswith("/private")
        self._set_file_name()
        if self.is_remote_file:
            self._validate_remote_file()
        else:
            self._save_file(self._get_content())
        self._validate_duplicate_entry()

    def _validate(self) -> None:
        """`file.py:167-182`: the reference and URL checks (not `validate_file_on_disk`)."""
        if self.attached_to_doctype and self.attached_to_field:
            if _SPECIAL_CHAR_PATTERN.search(self.attached_to_field):
                throw(_("The fieldname you've specified in Attached To Field is invalid"))
        self._validate_file_path()
        self._validate_file_url()

    # ------------------------------------------------------------------ naming and URL

    def _set_file_name(self) -> None:
        """`file.py:524-533`."""
        if not self.file_name and not self.file_url:
            throw(_("Fields `file_name` or `file_url` must be set for File"), exc=MandatoryError)
        elif not self.file_name and self.file_url:
            self.file_name = self.file_url.split("/")[-1].split("?")[0]
        else:
            self.file_name = re.sub(r"/", "", self.file_name)

    def _validate_remote_file(self) -> None:
        """`file.py:434-438`: a URL on this very site is a local file after all."""
        site_url = settings.SITE_URL
        if self.file_url and "/files/" in self.file_url and self.file_url.startswith(site_url):
            self.file_url = self.file_url.split(site_url, 1)[1]

    def _validate_file_path(self) -> None:
        """`file.py:291-299`: a local URL must stay inside its folder."""
        if self.is_remote_file or not file_store.is_local_url(self.file_url):
            return
        if file_store.path_for_url(self.file_url) is None:
            throw(_("The File URL you've entered is incorrect"), title=_("Invalid File URL"))

    def _validate_file_url(self) -> None:
        """`file.py:302-311`."""
        if self.is_remote_file or not self.file_url:
            return
        if not self.file_url.startswith((file_store.PUBLIC_URL, file_store.PRIVATE_URL)):
            throw(_("URL must start with http:// or https://"), title=_("Invalid URL"))

    # ------------------------------------------------------------------ the bytes

    def _disk_path(self):
        return file_store.path_for_url(self.file_url)

    def _exists_on_disk(self) -> bool:
        """`file.py:764-765`."""
        path = self._disk_path()
        return bool(path is not None and path.exists())

    def _get_content(self) -> bytes | None:
        """`file.py:767-804`, for bytes: the content handed in, else the file the URL names,
        else nothing (the class docstring says why not an error)."""
        if self._content:
            return self._content
        path = self._disk_path()
        if path is not None and path.is_file():
            self._content = path.read_bytes()
        return self._content

    def _check_max_file_size(self, content: bytes) -> int:
        """`file.py:942-954`."""
        limit = file_store.max_file_size()
        size = len(content)
        if size > limit:
            throw(_("File size exceeded the maximum allowed size of {0} MB").format(limit / 1048576))
        return size

    def _save_file(self, content: bytes | None) -> None:
        """`file.py:858-940`: hash, deduplicate, name and write. A row with the same bytes
        and privacy whose file is on disk lends its URL; else a collision-free name."""
        if self.is_remote_file or not content:
            return
        self.is_private = bool(self.is_private)
        self.file_size = self._check_max_file_size(content)
        self.content_hash = file_store.get_content_hash(content)

        duplicates = File._default_manager.filter(content_hash=self.content_hash, is_private=self.is_private)
        if self.pk:
            duplicates = duplicates.exclude(pk=self.pk)
        duplicate = next((row for row in duplicates if row._exists_on_disk()), None)
        if duplicate is not None:
            if not self._exists_on_disk() or not self.file_url:
                self.file_url = duplicate.file_url
            return

        self.file_name = file_store.generate_file_name(
            name=self.file_name,
            suffix=self.content_hash[-6:],
            is_private=self.is_private,
            content_hash=self.content_hash,
        )
        safe_name = file_store.get_safe_file_name(self.file_name)
        self.file_url = file_store.file_url(safe_name, self.is_private)
        self._write_file(content)

    def _write_file(self, content: bytes) -> None:
        """`file.py:840-856`."""
        path = self._disk_path()
        if path is None:
            throw(_("There is some problem with the file url: {0}").format(self.file_url))
        file_store.write_file(path, content)

    def _generate_content_hash(self) -> None:
        """`file.py:535-544`, without the "File does not exist" error (class docstring)."""
        if self.content_hash or not self.file_url or self.is_remote_file:
            return
        path = self._disk_path()
        if path is not None and path.is_file():
            self.content_hash = file_store.get_content_hash(path.read_bytes())

    def _validate_duplicate_entry(self) -> None:
        """`file.py:494-522`: the same bytes already attached to the same document keep
        their URL."""
        if not self.content_hash:
            self._generate_content_hash()
        if not self.content_hash:
            return
        rows = File._default_manager.filter(content_hash=self.content_hash, is_private=self.is_private)
        if self.pk:
            rows = rows.exclude(pk=self.pk)
        if self.attached_to_doctype and self.attached_to_name:
            rows = rows.filter(attached_to_doctype=self.attached_to_doctype, attached_to_name=self.attached_to_name)
        duplicate = rows.first()
        if duplicate is not None and duplicate._exists_on_disk():
            self.file_url = duplicate.file_url

    def _handle_is_private_changed(self, user) -> None:
        """`file.py:313-394`: a flipped `is_private` moves the bytes between the folders and
        rewrites the URL, then repoints the parent's Attach field. A file other rows still
        name is copied, not moved. "Cannot find file" is a 417 here (upstream raises a bare
        FileNotFoundError), as `backend/`."""
        stored = File._default_manager.filter(pk=self.pk).values_list("is_private", "file_url").first()
        if stored is None:
            return
        was_private, old_url = stored
        if bool(was_private) == bool(self.is_private) or self.is_remote_file:
            return
        file_name = self.file_url.split("/")[-1]
        source = file_store.get_files_path(file_name, is_private=not self.is_private)
        target = file_store.get_files_path(file_name, is_private=bool(self.is_private))
        updated_url = file_store.file_url(file_name, bool(self.is_private))
        if updated_url == old_url:
            return
        if not source.exists():
            throw(_("Cannot find file {0} on disk").format(source))
        if target.exists():
            target_name = file_store.generate_file_name(name=file_name, is_private=bool(self.is_private))
            target = file_store.get_files_path(target_name, is_private=bool(self.is_private))
            updated_url = file_store.file_url(target_name, bool(self.is_private))
        other_refs_exist = bool(self.content_hash) and (
            File._default_manager.filter(content_hash=self.content_hash, file_url=self.file_url)
            .exclude(pk=self.pk)
            .exists()
        )
        target.parent.mkdir(parents=True, exist_ok=True)
        if other_refs_exist:
            shutil.copy2(source, target)
        else:
            shutil.move(source, target)
        self.file_url = updated_url
        self._repoint_attach_field(old_url, user)

    def _repoint_attach_field(self, old_url: str, user) -> None:
        """`file.py:378-405`: the Attach field that held the old URL gets the new one, saved
        as `user`. `User` is not a BaseDocument (no `modified_by`; its save ignores `user`),
        so the update names only the stamp columns the parent has."""
        if not (self.attached_to_doctype and self.attached_to_name):
            return
        model = model_for_doctype(self.attached_to_doctype)
        if model is None:
            return
        reference = by_name(model, self.attached_to_name).first()
        if reference is None:
            return
        concrete = {f.name for f in reference._meta.concrete_fields}
        field = self.attached_to_field
        if not field:
            for candidate in reference._meta.concrete_fields:
                if not candidate.is_relation and getattr(reference, candidate.attname, None) == old_url:
                    field = candidate.name
                    break
            if not field:
                return
            self.attached_to_field = field
        if field not in concrete:
            return
        setattr(reference, field, self.file_url)
        update_fields = [field, *(name for name in ("modified", "modified_by") if name in concrete)]
        reference.save(user=user, update_fields=update_fields)

    def _delete_file_on_disk(self) -> None:
        """`file.py:680-694`: the bytes go only when no other row names them."""
        if not self.content_hash:
            return
        shared = (
            File._default_manager.filter(content_hash=self.content_hash, file_url=self.file_url)
            .exclude(pk=self.pk)
            .exists()
        )
        if not shared:
            file_store.delete_file(self.file_url)

    # ------------------------------------------------------------------ the timeline

    def _create_attachment_record(self, user) -> None:
        """`file.py:978-986`."""
        icon = ' <i class="fa fa-lock text-warning"></i>' if self.is_private else ""
        url = quote(self.file_url, safe="/:") if self.file_url else self.file_name
        name = escape(self.file_name or self.file_url)
        self._add_comment_in_reference_doc("Attachment", f"<a href='{url}' target='_blank'>{name}</a>{icon}", user)

    def _add_comment_in_reference_doc(self, comment_type: str, text: str, user) -> None:
        """`file.py:988-994`: a timeline entry on the document the file hangs off, only if it
        exists (upstream swallows the DoesNotExistError the same way). `comment_email` is
        the user's name, `comment_by` their full name, else their name (old `:1357-1368`)."""
        if not (self.attached_to_doctype and self.attached_to_name):
            return
        model = model_for_doctype(self.attached_to_doctype)
        if model is None or not by_name(model, self.attached_to_name).exists():
            return
        if isinstance(user, models.Model):
            user_name, full_name = str(user.pk), getattr(user, "full_name", "")
        else:
            user_name = str(user)
            full_name = User._default_manager.filter(pk=user_name).values_list("full_name", flat=True).first()
        Comment(
            comment_type=comment_type,
            reference_doctype=self.attached_to_doctype,
            reference_name=str(self.attached_to_name),
            content=text,
            comment_email=user_name,
            comment_by=full_name or user_name,
        ).save(user=user)
