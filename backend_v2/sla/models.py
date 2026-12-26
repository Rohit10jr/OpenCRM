"""SLA's documents (specs/SLA.md sections 3-5).

Ported from `backend/crm_app/models/sla.py:18-198` and `models/taxonomy.py:104-110` (CRM
Communication Status, moved here from SALES, DECISIONS 81). `Duration` fields are seconds.
"""

from datetime import date

from django.db import models, transaction

from core.exceptions import DoesNotExistError, ValidationError
from core.models import BaseDocument
from core.naming import FieldValue, Hash
from core.translate import _

WEEKDAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
WEEKDAY_CHOICES = [(day, day) for day in WEEKDAYS]
ROLLING_STATUS_CHOICES = [("Fulfilled", "Fulfilled"), ("Failed", "Failed")]

CHILD_STANDARD = (
    "name", "owner", "modified_by", "creation", "modified", "idx", "docstatus",
    "_assign", "_liked_by", "_comments", "_user_tags",
)

#: Upstream-facing copy (old `models/sla.py:70-73`).
CODE_ONLY_MESSAGE = (
    "This condition was written as code. Build it with the condition editor in "
    "Settings → SLA Policies; conditions written as code are not evaluated here."
)


class CRMCommunicationStatus(BaseDocument):
    """The communication status vocabulary an SLA priority names (a CRM role, PE-49)."""

    DOCTYPE = "CRM Communication Status"
    NAME_STRATEGY = FieldValue("status", label="Status")

    status = models.CharField("Status", max_length=140)

    class Meta(BaseDocument.Meta):
        ordering = ["name"]


def _formatdate(value: date) -> str:
    """Upstream's `formatdate`: the System Settings date format, `dd-mm-yyyy` when unset."""
    from configuration.models import SystemSettings

    pattern = SystemSettings.load_or_create().date_format or "dd-mm-yyyy"
    for token, directive in (("yyyy", "%Y"), ("mm", "%m"), ("dd", "%d")):
        pattern = pattern.replace(token, directive)
    return value.strftime(pattern)


class CRMHolidayList(BaseDocument):
    """A business calendar the engine skips. Its `validate` is upstream's (PE-48)."""

    DOCTYPE = "CRM Holiday List"
    NAME_STRATEGY = FieldValue("holiday_list_name", label="Holiday List Name")

    holiday_list_name = models.CharField("Holiday List Name", max_length=140)
    from_date = models.DateField("From Date")
    to_date = models.DateField("To Date")
    total_holidays = models.IntegerField("Total Holidays", null=True, blank=True)
    weekly_off = models.CharField(
        "Weekly Off", max_length=20, choices=WEEKDAY_CHOICES, blank=True, default=""
    )

    class Meta(BaseDocument.Meta):
        ordering = ["name"]

    def _holidays(self):
        return list(self.holidays.all()) if self.pk and not self._state.adding else []

    def validate(self) -> None:
        """Upstream `crm_holiday_list.py:33-35`, `:58-65`."""
        holidays = self._holidays()
        if self.from_date > self.to_date:
            raise ValidationError(_("To Date cannot be before From Date"))
        for day in holidays:
            if not (self.from_date <= day.date <= self.to_date):
                raise ValidationError(
                    _("The holiday on {0} is not between From Date and To Date").format(
                        _formatdate(day.date)
                    )
                )
        self.total_holidays = len(holidays)

    def save(self, *args, user, **kwargs):
        if not kwargs.get("update_fields"):
            self.validate()
        return super().save(*args, user=user, **kwargs)


class CRMHoliday(BaseDocument):
    """A row of a holiday list's `holidays`."""

    DOCTYPE = "CRM Holiday"
    NAME_STRATEGY = Hash()
    IS_CHILD_TABLE = True
    CHILD_FIELDS = (
        *CHILD_STANDARD, "parent_holiday_list", "parenttype", "parentfield",
        "date", "weekly_off", "description",
    )

    parent_holiday_list = models.ForeignKey(
        CRMHolidayList, on_delete=models.CASCADE, related_name="holidays"
    )
    parenttype = models.CharField(max_length=140, default="CRM Holiday List")
    parentfield = models.CharField(max_length=140, default="holidays")
    date = models.DateField("Date")
    weekly_off = models.BooleanField("Weekly Off", default=False)
    description = models.TextField("Description")

    class Meta(BaseDocument.Meta):
        ordering = ["idx"]


class CRMServiceLevelAgreement(BaseDocument):
    """An SLA policy (Administrator, System Manager and Sales Manager only; reads included).

    `condition` is code: stored, never run. Only `condition_json` is evaluated, as data.
    """

    DOCTYPE = "CRM Service Level Agreement"
    NAME_STRATEGY = FieldValue("sla_name", label="SLA Name")
    # Metadata only: a Link to DocType, as Assignment Rule's `document_type` (A-104).
    DOCTYPE_LINK_FIELDS = ("apply_on",)

    sla_name = models.CharField("SLA Name", max_length=140)
    enabled = models.BooleanField("Enabled", default=False)
    default = models.BooleanField("Default", default=False)
    condition = models.TextField("Condition", blank=True, default="")
    condition_json = models.TextField("Condition JSON", blank=True, default="")
    apply_on = models.CharField("Apply On", max_length=140)
    start_date = models.DateField("Start Date", null=True, blank=True)
    end_date = models.DateField("End Date", null=True, blank=True)
    holiday_list = models.ForeignKey(
        CRMHolidayList, on_delete=models.PROTECT, null=True, blank=True,
        related_name="+", verbose_name="Holiday List",
    )
    rolling_responses = models.BooleanField("Rolling Responses", default=False)

    class Meta(BaseDocument.Meta):
        ordering = ["-modified"]

    def validate_default(self) -> None:
        """Old `models/sla.py:95-104`; upstream `crm_service_level_agreement.py:53-63`."""
        if not self.default:
            return
        others = type(self)._default_manager.filter(apply_on=self.apply_on, default=True)
        if self.pk:
            others = others.exclude(pk=self.pk)
        if others.exists():
            raise ValidationError(
                _("Default Service Level Agreement already exists for {0}").format(self.apply_on)
            )

    def validate_condition(self) -> None:
        """Old `models/sla.py:106-127`. An `apply_on` with no model here answers as the old
        registry did (404, `registry.py:32-49`), outside the condition message."""
        from core.conditions import ConditionError, document_values, evaluate, is_empty
        from core.doctypes import model_for_doctype

        try:
            empty = is_empty(self.condition_json)
        except ConditionError as exc:
            raise ValidationError(
                _("The Condition '{0}' is invalid: {1}").format(self.condition, exc)
            ) from exc
        if (self.condition or "").strip() and empty:
            raise ValidationError(CODE_ONLY_MESSAGE)
        if empty:
            return
        model = model_for_doctype(self.apply_on)
        if model is None:
            raise DoesNotExistError(_("DocType {0} not found").format(self.apply_on))
        try:
            evaluate(self.condition_json, document_values(model()))
        except ConditionError as exc:
            raise ValidationError(
                _("The Condition '{0}' is invalid: {1}").format(self.condition, exc)
            ) from exc

    def save(self, *args, user, **kwargs):
        if not kwargs.get("update_fields"):
            self.validate_default()
            self.validate_condition()
        return super().save(*args, user=user, **kwargs)


class CRMServiceDay(BaseDocument):
    """Working hours: a row of an agreement's `working_hours`."""

    DOCTYPE = "CRM Service Day"
    NAME_STRATEGY = Hash()
    IS_CHILD_TABLE = True
    CHILD_FIELDS = (
        *CHILD_STANDARD, "parent_sla", "parenttype", "parentfield",
        "workday", "start_time", "end_time",
    )

    parent_sla = models.ForeignKey(
        CRMServiceLevelAgreement, on_delete=models.CASCADE, related_name="working_hours"
    )
    parenttype = models.CharField(max_length=140, default="CRM Service Level Agreement")
    parentfield = models.CharField(max_length=140, default="working_hours")
    workday = models.CharField("Workday", max_length=20, choices=WEEKDAY_CHOICES)
    start_time = models.TimeField("Start Time")
    end_time = models.TimeField("End Time")

    class Meta(BaseDocument.Meta):
        ordering = ["idx"]


class CRMServiceLevelPriority(BaseDocument):
    """A row of an agreement's `priorities`: a communication status and its response time."""

    DOCTYPE = "CRM Service Level Priority"
    NAME_STRATEGY = Hash()
    IS_CHILD_TABLE = True
    CHILD_FIELDS = (
        *CHILD_STANDARD, "parent_sla", "parenttype", "parentfield",
        "default_priority", "priority", "first_response_time",
    )

    parent_sla = models.ForeignKey(
        CRMServiceLevelAgreement, on_delete=models.CASCADE, related_name="priorities"
    )
    parenttype = models.CharField(max_length=140, default="CRM Service Level Agreement")
    parentfield = models.CharField(max_length=140, default="priorities")
    default_priority = models.BooleanField("Default Priority", default=False)
    priority = models.ForeignKey(
        CRMCommunicationStatus, on_delete=models.PROTECT, related_name="+",
        verbose_name="Priority",
    )
    first_response_time = models.IntegerField("First Response Time")

    class Meta(BaseDocument.Meta):
        ordering = ["idx"]


class CRMRollingResponseTime(BaseDocument):
    """A rolling response on a Lead or a Deal: its parents declare it in their
    `POLYMORPHIC_CHILD_TABLES` (SALES; the `tests_support` stand-in until then)."""

    DOCTYPE = "CRM Rolling Response Time"
    NAME_STRATEGY = Hash()
    IS_CHILD_TABLE = True
    CHILD_FIELDS = (
        *CHILD_STANDARD, "parent", "parenttype", "parentfield",
        "response_time", "responded_on", "status",
    )

    parenttype = models.CharField(max_length=140, blank=True, default="", db_index=True)
    parentfield = models.CharField(max_length=140, blank=True, default="")
    parent = models.CharField(max_length=140, blank=True, default="", db_index=True)
    response_time = models.IntegerField("Response Time", null=True, blank=True)
    responded_on = models.DateTimeField("Responded On", null=True, blank=True)
    status = models.CharField(
        "Status", max_length=20, choices=ROLLING_STATUS_CHOICES, blank=True, default=""
    )

    class Meta(BaseDocument.Meta):
        ordering = ["idx"]
        indexes = [
            models.Index(fields=["parenttype", "parent"], name="rolling_resp_parent_idx"),
        ]


SLA_STATUS_CHOICES = [
    (c, c) for c in ("", "First Response Due", "Rolling Response Due", "Failed", "Fulfilled")
]


class SLAFieldsMixin(models.Model):
    """The nine SLA columns Lead and Deal share, and their save seams (specs/SLA.md §5;
    old `crm_app/models/core_sales.py:163-242`).

    A model calls `save_with_sla` from its `save`, giving its own validation:

    1. On a full save, select the agreement (`set_sla`) before the record's validation.
    2. The record's validation.
    3. `apply_sla` immediately before `BaseDocument.save`.
    4. A truthy `update_fields` (the hook-free `db_set` path) skips 1-3.
    5. Only a full update of an existing record runs inside `transaction.atomic`, so a
       rolling-response row rolls back with a parent write that fails.

    The communication status `Open` default (FINDINGS 92) is SALES' seam, not this one.
    """

    sla = models.ForeignKey(
        CRMServiceLevelAgreement, on_delete=models.SET_NULL, null=True, blank=True,
        related_name="+", verbose_name="SLA",
    )
    sla_creation = models.DateTimeField("SLA Creation", null=True, blank=True)
    sla_status = models.CharField(
        "SLA Status", max_length=40, choices=SLA_STATUS_CHOICES, blank=True, default=""
    )
    response_by = models.DateTimeField("Response By", null=True, blank=True)
    first_response_time = models.IntegerField("First Response Time", null=True, blank=True)
    first_responded_on = models.DateTimeField("First Responded On", null=True, blank=True)
    last_response_time = models.IntegerField("Last Response Time", null=True, blank=True)
    last_responded_on = models.DateTimeField("Last Responded On", null=True, blank=True)
    communication_status = models.ForeignKey(
        CRMCommunicationStatus, on_delete=models.SET_NULL, null=True, blank=True,
        related_name="+", verbose_name="Communication Status",
    )

    class Meta:
        abstract = True

    def set_sla(self) -> None:
        """Keep an explicit agreement, else pick the first that applies; none clears the
        first-response fields (old `core_sales.py:203-215`)."""
        if self.sla_id:
            return
        from sla.engine import get_sla

        sla = get_sla(self)
        if sla is None:
            self.first_responded_on = None
            self.first_response_time = None
            return
        self.sla = sla

    def apply_sla(self, *, user) -> None:
        from sla.engine import apply_sla

        apply_sla(self, user=user)

    def save_with_sla(self, base_save, validate, *args, user, **kwargs):
        if kwargs.get("update_fields"):
            return base_save(*args, user=user, **kwargs)
        self.set_sla()

        def write():
            validate()
            self.apply_sla(user=user)
            return base_save(*args, user=user, **kwargs)

        if self._state.adding:
            return write()
        with transaction.atomic():
            return write()
