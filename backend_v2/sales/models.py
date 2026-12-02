"""SALES' documents (specs/SALES.md).

Milestone 1: the vocabularies, ported from `backend/crm_app/models/taxonomy.py:18-101`,
`:162-200`. Each is named by its one field; CRM Product by `product_code`.
"""

from decimal import Decimal

from django.db import models, transaction
from django.utils import timezone

from accounts.models import User

from configuration.exchange_rate import ExchangeRateMixin
from contacts.models import Contact, CRMIndustry, CRMOrganization, CRMTerritory
from core.exceptions import MandatoryError, ValidationError
from core.models import BaseDocument
from core.naming import FieldValue, Hash, NamingSeries
from core.translate import _
from sla.models import CRMCommunicationStatus, SLAFieldsMixin

#: All 13 of the JSON's `options` (old `taxonomy.py:18-36`).
COLOR_CHOICES = [
    (c, c)
    for c in (
        "black", "gray", "blue", "green", "red", "pink", "orange",
        "amber", "yellow", "cyan", "teal", "violet", "purple",
    )
]
STATUS_TYPE_CHOICES = [(t, t) for t in ("Open", "Ongoing", "On Hold", "Won", "Lost")]


class CRMLeadStatus(BaseDocument):
    """A lead status (a CRM role, PE-49)."""

    DOCTYPE = "CRM Lead Status"
    NAME_STRATEGY = FieldValue("lead_status", label="Status")

    lead_status = models.CharField("Status", max_length=140)
    color = models.CharField("Color", max_length=20, choices=COLOR_CHOICES, default="gray", blank=True)
    position = models.IntegerField("Position", default=1)
    type = models.CharField(
        "Type", max_length=20, choices=STATUS_TYPE_CHOICES, default="Open", blank=True
    )

    class Meta(BaseDocument.Meta):
        ordering = ["position"]


class CRMDealStatus(BaseDocument):
    """A deal status (a CRM role, PE-49)."""

    DOCTYPE = "CRM Deal Status"
    NAME_STRATEGY = FieldValue("deal_status", label="Status")

    deal_status = models.CharField("Status", max_length=140)
    color = models.CharField("Color", max_length=20, choices=COLOR_CHOICES, default="gray", blank=True)
    position = models.IntegerField("Position", null=True, blank=True)
    probability = models.FloatField("Probability", null=True, blank=True)
    type = models.CharField(
        "Type", max_length=20, choices=STATUS_TYPE_CHOICES, default="Open", blank=True
    )

    class Meta(BaseDocument.Meta):
        ordering = ["position"]


class CRMLeadSource(BaseDocument):
    """Where a lead came from (PE-49 option B: a CRM role reads, a manager
    writes, as upstream's role table)."""

    DOCTYPE = "CRM Lead Source"
    NAME_STRATEGY = FieldValue("source_name", label="Source Name")

    source_name = models.CharField("Source Name", max_length=140)
    details = models.TextField("Details", blank=True, default="")

    class Meta(BaseDocument.Meta):
        ordering = ["name"]


class CRMLostReason(BaseDocument):
    """A reason offered when a lead or deal is lost (a CRM role, PE-49)."""

    DOCTYPE = "CRM Lost Reason"
    NAME_STRATEGY = FieldValue("lost_reason", label="Lost Reason")

    lost_reason = models.CharField("Lost Reason", max_length=140)
    description = models.TextField("Description", blank=True, default="")

    class Meta(BaseDocument.Meta):
        ordering = ["name"]


class CRMProduct(BaseDocument):
    """The product catalogue (a CRM role, PE-49). `autoname=field:product_code`; the
    JSON's `naming_series` is vestigial, kept as a plain column (old `taxonomy.py:162-200`)."""

    DOCTYPE = "CRM Product"
    NAME_STRATEGY = FieldValue("product_code", label="Product Code")
    ATTACH_FIELDS = ("image",)

    naming_series = models.CharField("Naming Series", max_length=140, blank=True, default="")
    product_code = models.CharField("Product Code", max_length=140)
    product_name = models.CharField("Product Name", max_length=140, blank=True, default="")
    disabled = models.BooleanField("Disabled", default=False)
    # Upstream adds it as a Custom Field when ERPNext is enabled; an ordinary column here.
    erpnext_item_code = models.CharField(
        "ERPNext Item Code", max_length=140, blank=True, default="", db_index=True
    )
    image = models.CharField("Image", max_length=500, blank=True, default="")
    description = models.TextField("Description", blank=True, default="")
    standard_rate = models.DecimalField(
        "Standard Rate", max_digits=18, decimal_places=6, null=True, blank=True
    )

    class Meta(BaseDocument.Meta):
        ordering = ["name"]

    def set_product_name(self) -> None:
        """Upstream `crm_product.py:51-52`: a blank name takes the product code."""
        self.product_name = (self.product_name or self.product_code or "").strip()

    def save(self, *args, user, **kwargs):
        self.set_product_name()
        return super().save(*args, user=user, **kwargs)


CHILD_STANDARD = (
    "name", "owner", "modified_by", "creation", "modified", "idx", "docstatus",
    "_assign", "_liked_by", "_comments", "_user_tags",
)


class CRMProducts(BaseDocument):
    """A product row on a Lead or a Deal (`products`). Two parents, so the parent pointers
    are strings; each parent declares it in `POLYMORPHIC_CHILD_TABLES` (old
    `taxonomy.py:203-322`).

    The money columns are computed here, on the server: upstream computes them in a
    client-side form script (`crm_products.py:112-195`), and the old backend computes them on
    save so a hand-made request cannot post its own totals. For an honest client the numbers
    are the same.
    """

    DOCTYPE = "CRM Products"
    NAME_STRATEGY = Hash()
    IS_CHILD_TABLE = True
    CHILD_FIELDS = (
        *CHILD_STANDARD, "parent", "parenttype", "parentfield",
        "product_code", "product_name", "qty", "rate", "amount",
        "discount_percentage", "discount_amount", "net_amount",
    )

    parenttype = models.CharField(max_length=140, blank=True, default="", db_index=True)
    parentfield = models.CharField(max_length=140, blank=True, default="")
    parent = models.CharField(max_length=140, blank=True, default="", db_index=True)
    product_code = models.ForeignKey(
        CRMProduct, on_delete=models.PROTECT, null=True, blank=True, related_name="+",
        verbose_name="Product",
    )
    product_name = models.CharField("Product Name", max_length=140)
    qty = models.FloatField("Quantity", default=1)
    rate = models.DecimalField("Rate", max_digits=18, decimal_places=6)
    amount = models.DecimalField("Amount", max_digits=18, decimal_places=6, null=True, blank=True)
    discount_percentage = models.FloatField("Discount %", null=True, blank=True)
    discount_amount = models.DecimalField(
        "Discount Amount", max_digits=18, decimal_places=6, null=True, blank=True
    )
    net_amount = models.DecimalField("Net Amount", max_digits=18, decimal_places=6, null=True, blank=True)

    class Meta(BaseDocument.Meta):
        ordering = ["idx"]
        indexes = [models.Index(fields=["parenttype", "parent"], name="crm_products_parent_idx")]

    def compute_amounts(self) -> None:
        """The row's arithmetic, from the `qty` / `rate` / `discount_percentage` handlers
        (`crm_products.py:168-190`)."""
        qty = Decimal(str(self.qty or 0))
        rate = Decimal(str(self.rate or 0))
        self.amount = qty * rate
        discount = Decimal(str(self.discount_percentage or 0))
        if discount and self.amount:
            self.discount_amount = (discount / Decimal("100")) * self.amount
            self.net_amount = self.amount - self.discount_amount
        else:
            self.discount_amount = Decimal("0")
            self.net_amount = self.amount

    def save(self, *args, user, **kwargs):
        self.compute_amounts()
        result = super().save(*args, user=user, **kwargs)
        recalculate_parent_totals(self.parenttype, self.parent)
        return result

    def delete(self, *args, **kwargs):
        parenttype, parent = self.parenttype, self.parent
        result = super().delete(*args, **kwargs)
        recalculate_parent_totals(parenttype, parent)
        return result


def recalculate_parent_totals(parenttype: str, parent: str) -> None:
    """`update_total()` from the form script (`crm_products.py:118-141`): `total` is the sum
    of the rows' amounts; `net_total` the sum of their net amounts, falling back to `total`
    when that is zero, unless a discount was applied (a 100% discount reports zero).

    An `update()`, not a save: a totals refresh does not bump `modified` (old
    `taxonomy.py:285-322`).
    """
    from core.doctypes import model_for_doctype

    model = model_for_doctype(parenttype) if parenttype and parent else None
    if model is None:
        return
    names = {f.name for f in model._meta.get_fields() if getattr(f, "concrete", False)}
    if "total" not in names or "net_total" not in names:
        return

    total = Decimal("0")
    net_total = Decimal("0")
    discount_applied = False
    for row in CRMProducts._default_manager.filter(parenttype=parenttype, parent=str(parent)):
        total += Decimal(str(row.amount or 0))
        net_total += Decimal(str(row.net_amount or 0))
        if (row.discount_percentage or 0) > 0:
            discount_applied = True

    resolved_net = net_total or total
    if not net_total and discount_applied:
        resolved_net = net_total
    model._default_manager.filter(pk=parent).update(total=total, net_total=resolved_net)


class CRMStatusChangeLog(BaseDocument):
    """A period a Lead or a Deal spent in a status (`status_change_log`). Two parents, so
    string parent pointers. `from` and `to` are Python keywords, installed below with
    `add_to_class` under their real names (old `models/sla.py:201-247`); the rows are
    written by the parent's save (SALES milestones 3 and 5)."""

    DOCTYPE = "CRM Status Change Log"
    NAME_STRATEGY = Hash()
    IS_CHILD_TABLE = True
    CHILD_FIELDS = (
        *CHILD_STANDARD, "parent", "parenttype", "parentfield",
        "from", "to", "from_date", "to_date", "duration", "from_type", "to_type",
        "last_status_change_log", "log_owner",
    )

    parenttype = models.CharField(max_length=140, blank=True, default="", db_index=True)
    parentfield = models.CharField(max_length=140, blank=True, default="")
    parent = models.CharField(max_length=140, blank=True, default="", db_index=True)
    from_date = models.DateTimeField("From Date", null=True, blank=True)
    to_date = models.DateTimeField("To Date", null=True, blank=True)
    duration = models.IntegerField("Duration", null=True, blank=True)
    from_type = models.CharField("From Type", max_length=140, blank=True, default="")
    to_type = models.CharField("To Type", max_length=140, blank=True, default="")
    last_status_change_log = models.ForeignKey(
        "self", on_delete=models.SET_NULL, null=True, blank=True, related_name="+",
        verbose_name="Last Status Change Log",
    )
    log_owner = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+",
        verbose_name="Owner",
    )

    class Meta(BaseDocument.Meta):
        ordering = ["idx"]
        indexes = [models.Index(fields=["parenttype", "parent"], name="status_log_parent_idx")]


CRMStatusChangeLog.add_to_class("from", models.CharField("From", max_length=140, blank=True, default=""))
CRMStatusChangeLog.add_to_class("to", models.CharField("To", max_length=140, blank=True, default=""))


# -- Lead and Deal: the shared behaviour (old `core_sales.py:245-486`) -----------------------

EMPLOYEE_COUNT_CHOICES = [(c, c) for c in ("1-10", "11-50", "51-200", "201-500", "501-1000", "1000+")]


class StatusLifecycleMixin(models.Model):
    """Default the status on create and log every status change (old `core_sales.py:245-373`;
    upstream `crm_lead.py:103-108`, `crm_status_change_log.py:45-83`).

    The status type is resolved against the record's own status table, where upstream reads
    CRM Deal Status for leads too (the old port's choice: nothing reads these fields)."""

    DEFAULT_STATUS = ""

    class Meta:
        abstract = True

    @classmethod
    def from_db(cls, db, field_names, values):
        instance = super().from_db(db, field_names, values)
        instance._loaded_status = getattr(instance, "status_id", None)
        return instance

    @classmethod
    def status_model(cls):
        return cls._meta.get_field("status").related_model

    def validate_status(self) -> None:
        """Only on create, and only when the caller gave none."""
        if not self._state.adding or self.status_id:
            return
        statuses = self.status_model()._default_manager
        if statuses.filter(pk=self.DEFAULT_STATUS).exists():
            self.status_id = self.DEFAULT_STATUS
            return
        first_open = statuses.filter(type="Open").order_by("name").values_list("pk", flat=True).first()
        if first_open:
            self.status_id = first_open

    def _status_type(self, status) -> str:
        if not status:
            return ""
        return (
            self.status_model()._default_manager.filter(pk=status).values_list("type", flat=True).first()
            or ""
        )

    def add_status_change_log(self, *, created: bool, user) -> None:
        """A row is a period spent in a status: a change closes the open row (`to`,
        `to_date`, `duration` in seconds) and opens a new one; a record already in a status
        when logging began gets an opening row dated a minute earlier."""
        from datetime import timedelta

        from django.utils import timezone

        user_name = getattr(user, "pk", user)
        rows = list(
            CRMStatusChangeLog._default_manager.filter(
                parenttype=self.DOCTYPE, parent=str(self.pk), parentfield="status_change_log"
            ).order_by("idx")
        )
        now = timezone.now()
        to_type = self._status_type(self.status_id)
        if not created:
            previous = getattr(self, "_loaded_status", None)
            if not rows and previous:
                opening = CRMStatusChangeLog(
                    parenttype=self.DOCTYPE, parent=str(self.pk), parentfield="status_change_log",
                    idx=1, from_type=self._status_type(previous), from_date=now - timedelta(minutes=1),
                    log_owner_id=user_name, **{"from": previous, "to": ""},
                )
                opening.save(user=user)
                rows.append(opening)
            if rows:
                last = rows[-1]
                setattr(last, "to", self.status_id or "")
                last.to_type = to_type
                last.to_date = now
                last.log_owner_id = user_name
                if last.from_date:
                    last.duration = int((now - last.from_date).total_seconds())
                last.save(user=user)
        CRMStatusChangeLog(
            parenttype=self.DOCTYPE, parent=str(self.pk), parentfield="status_change_log",
            idx=len(rows) + 1, from_type=to_type, from_date=now, log_owner_id=user_name,
            **{"from": self.status_id or "", "to": ""},
        ).save(user=user)


class OwnerAssignmentMixin(models.Model):
    """Assign the record to its owner on create and when the owner changes (old
    `core_sales.py:382-486`; upstream `crm_lead.py:86-98`). Sharing (`share_with_agent`) is
    a no-op, as in the old backend: DocShare is not ported. The Assignment Rules then run
    once, after the owner sync (`RUNS_ASSIGNMENT_RULES_AFTER_OWNER_SYNC`)."""

    OWNER_FIELD = ""
    RUNS_ASSIGNMENT_RULES_AFTER_OWNER_SYNC = True

    class Meta:
        abstract = True

    @classmethod
    def from_db(cls, db, field_names, values):
        instance = super().from_db(db, field_names, values)
        instance._loaded_owner = getattr(instance, f"{cls.OWNER_FIELD}_id", None)
        return instance

    def _owner_value(self):
        return getattr(self, f"{self.OWNER_FIELD}_id", None)

    def assign_agent(self, agent, *, by) -> None:
        """Upstream `crm_lead.py:158-169`: skipped when the agent is already assigned."""
        from activities.assignment import assign_to_user, get_assigned_users

        if not agent or agent in get_assigned_users(self.DOCTYPE, self.pk):
            return
        assign_to_user(self.DOCTYPE, self.pk, agent, by=by)

    def share_with_agent(self, agent) -> None:
        """Upstream `crm_lead.py:171-201` writes DocShare rows; a deliberate no-op here, as
        in the old backend (`core_sales.py:433-451`): no DocShare, and nothing would read it."""
        return None

    def sync_owner_assignment(self, *, created: bool, by) -> None:
        owner = self._owner_value()
        if not owner:
            return
        if created or owner != getattr(self, "_loaded_owner", None):
            if not created or owner != by:
                self.share_with_agent(owner)
            self.assign_agent(owner, by=by)

    def run_assignment_rules(self, *, by) -> None:
        from activities.engine import run_after_save

        run_after_save(self, by=by)


class SalesDocument(StatusLifecycleMixin, OwnerAssignmentMixin, SLAFieldsMixin, BaseDocument):
    """What Lead and Deal share: the save order of the old `core_sales.py:684-705` and
    `:1008-1043`.

    Every save: the status default (create only), the record's validation, the write, the
    status change log (when the status moved), the owner sync. A partial save
    (`update_fields`) skips exactly what the old helpers that read the save's kwargs skip
    (Codex R-44): the `Open` default and the SLA selection (`set_sla_before_validation`), the
    transaction (`_sla_save_needs_transaction`), the SLA engine (`apply_sla`), the exchange
    rate (`update_exchange_rate`, Deal) and the Assignment Rules (`run_assignment_rules`). A full
    update of an existing record runs inside `transaction.atomic`.
    """

    class Meta(BaseDocument.Meta):
        abstract = True

    def validate_communication_status(self) -> None:
        """The JSON's `Open` default, when that row exists (FINDINGS 92)."""
        if not self._state.adding or self.communication_status_id:
            return
        if CRMCommunicationStatus._default_manager.filter(pk="Open").exists():
            self.communication_status_id = "Open"

    def run_validate(self, *, ignore_mandatory: bool = False, partial: bool = False) -> None:
        """The record's own `validate`; `ignore_mandatory` is Frappe's flag (data import);
        `partial` is a save with `update_fields`."""

    def before_write(self, *, status_moved: bool) -> None:
        """After the SLA engine, just before the row is written (Deal's Won date)."""

    def save(self, *args, user, **kwargs):
        partial = bool(kwargs.get("update_fields"))
        ignore_mandatory = kwargs.pop("ignore_mandatory", False)
        user_name = getattr(user, "pk", user)
        if not partial:
            self.validate_communication_status()
            self.set_sla()

        def body():
            self.validate_status()
            self.run_validate(ignore_mandatory=ignore_mandatory, partial=partial)
            if not partial:
                self.apply_sla(user=user)
            creating = self._state.adding
            status_moved = creating or self.status_id != getattr(self, "_loaded_status", None)
            self.before_write(status_moved=status_moved)
            result = super(SalesDocument, self).save(*args, user=user, **kwargs)
            if status_moved:
                self.add_status_change_log(created=creating, user=user)
            self._loaded_status = self.status_id
            self.sync_owner_assignment(created=creating, by=user_name)
            self._loaded_owner = self._owner_value()
            if not partial:
                self.run_assignment_rules(by=user_name)
            return result

        if partial or self._state.adding:
            return body()
        with transaction.atomic():
            return body()


class CRMLead(SalesDocument):
    """A lead (old `core_sales.py:489-758`; upstream `crm_lead.py`). Who may see it: a CRM
    role, then the hierarchy rule (`sales/permissions.py`, PE-50)."""

    DOCTYPE = "CRM Lead"
    NAME_STRATEGY = NamingSeries("CRM-LEAD-.YYYY.-")
    ROW_RULES = "sales.permissions.LeadRules"
    #: Filled by `validate_status` on create, so a client may leave it out (old `:599-601`).
    AUTO_DEFAULTED_FIELDS = ("status",)
    DEFAULT_STATUS = "New"
    OWNER_FIELD = "lead_owner"
    SEARCH_FIELD = "lead_name"
    EMAIL_FIELDS = ("email",)
    #: Text columns checked as links, as the old metadata held them (`crm_lead.json`;
    #: `backend/tests/test_salutation_gender.py:128`).
    TEXT_LINK_FIELDS = {
        "salutation": ("contacts.Salutation", "Salutation"),
        "gender": ("contacts.Gender", "Gender"),
    }

    @staticmethod
    def get_non_filterable_fields():
        """Old `core_sales.py:713-716` (upstream `crm_lead.py:409-410`): left out of the
        filter and group-by field lists."""
        return ["converted"]
    ATTACH_FIELDS = ("image",)
    POLYMORPHIC_CHILD_TABLES = {
        "products": "sales.CRMProducts",
        "status_change_log": "sales.CRMStatusChangeLog",
        "rolling_responses": "sla.CRMRollingResponseTime",
    }
    #: The timeline's fields: a product decision of the old port (upstream tracks all);
    #: `status` reaches it through the status change log.
    TRACKED_FIELDS = (
        "lead_owner", "organization", "annual_revenue", "territory", "no_of_employees",
        "industry", "source",
    )

    naming_series = models.CharField(
        "Naming Series", max_length=140, blank=True, default="CRM-LEAD-.YYYY.-"
    )
    salutation = models.CharField("Salutation", max_length=140, blank=True, default="")
    first_name = models.CharField("First Name", max_length=140, blank=True, default="")
    middle_name = models.CharField("Middle Name", max_length=140, blank=True, default="")
    last_name = models.CharField("Last Name", max_length=140, blank=True, default="")
    gender = models.CharField("Gender", max_length=140, blank=True, default="")
    lead_name = models.CharField("Full Name", max_length=280, blank=True, default="")
    job_title = models.CharField("Job Title", max_length=140, blank=True, default="")
    # Free text on a lead: it becomes a CRM Organization only on conversion.
    organization = models.CharField("Organization", max_length=140, blank=True, default="")
    status = models.ForeignKey(
        CRMLeadStatus, on_delete=models.PROTECT, related_name="leads", verbose_name="Status"
    )
    email = models.CharField("Email", max_length=140, blank=True, default="")
    website = models.CharField("Website", max_length=280, blank=True, default="")
    mobile_no = models.CharField("Mobile No", max_length=140, blank=True, default="")
    phone = models.CharField("Phone", max_length=140, blank=True, default="")
    no_of_employees = models.CharField(
        "No. of Employees", max_length=20, choices=EMPLOYEE_COUNT_CHOICES, blank=True, default=""
    )
    annual_revenue = models.DecimalField(
        "Annual Revenue", max_digits=18, decimal_places=6, null=True, blank=True
    )
    lead_owner = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name="owned_leads",
        db_index=True, verbose_name="Lead Owner",
    )
    source = models.ForeignKey(
        CRMLeadSource, on_delete=models.PROTECT, null=True, blank=True, related_name="+",
        verbose_name="Source",
    )
    industry = models.ForeignKey(
        CRMIndustry, on_delete=models.PROTECT, null=True, blank=True, related_name="+",
        verbose_name="Industry",
    )
    territory = models.ForeignKey(
        CRMTerritory, on_delete=models.PROTECT, null=True, blank=True, related_name="+",
        verbose_name="Territory",
    )
    image = models.CharField("Image", max_length=500, blank=True, default="")
    converted = models.BooleanField("Converted", default=False)
    total = models.DecimalField("Total", max_digits=18, decimal_places=6, null=True, blank=True)
    net_total = models.DecimalField("Net Total", max_digits=18, decimal_places=6, null=True, blank=True)
    facebook_lead_id = models.CharField("Facebook Lead ID", max_length=140, blank=True, default="")
    facebook_form_id = models.CharField("Facebook Form ID", max_length=140, blank=True, default="")
    lost_reason = models.ForeignKey(
        CRMLostReason, on_delete=models.PROTECT, null=True, blank=True, related_name="+",
        verbose_name="Lost Reason",
    )
    lost_notes = models.TextField("Lost Notes", blank=True, default="")

    class Meta(BaseDocument.Meta):
        ordering = ["-modified"]
        constraints = [
            # The Facebook sync's duplicate check runs before the insert; on non-empty pairs
            # only, or one manual lead would be the most there could be (old `:583-588`).
            models.UniqueConstraint(
                fields=["facebook_form_id", "facebook_lead_id"],
                condition=models.Q(facebook_lead_id__gt="") & models.Q(facebook_form_id__gt=""),
                name="unique_facebook_lead_per_form",
            )
        ]

    def set_full_name(self) -> None:
        """Upstream `crm_lead.py:113-122`: only with a first name, salutation included."""
        if self.first_name:
            self.lead_name = " ".join(
                part for part in (self.salutation, self.first_name, self.middle_name, self.last_name)
                if part
            )

    def set_lead_name(self, ignore_mandatory: bool = False) -> None:
        """Upstream `crm_lead.py:123-135`; "Unnamed Lead" only past the mandatory check."""
        if self.lead_name:
            return
        if not self.organization and not self.email and not ignore_mandatory:
            raise ValidationError(_("A Lead requires either a person's name or an organization's name"))
        if self.organization:
            self.lead_name = self.organization
        elif self.email:
            self.lead_name = self.email.split("@")[0]
        else:
            self.lead_name = "Unnamed Lead"

    def validate_email(self) -> None:
        """Upstream `crm_lead.py:140-144`."""
        if self.email and self.lead_owner_id and self.email == self.lead_owner_id:
            raise ValidationError(_("Lead Owner cannot be same as the Lead Email Address"))

    def validate_lost_reason(self) -> None:
        """Upstream `crm_lead.py:147-154`: the two messages differ by one word."""
        if not self.status_id or getattr(self.status, "type", None) != "Lost":
            return
        if not self.lost_reason_id:
            raise ValidationError(_("Please specify a reason for losing the lead."))
        if self.lost_reason_id == "Other" and not self.lost_notes:
            raise ValidationError(_("Please specify the reason for losing the lead."))

    def run_validate(self, *, ignore_mandatory: bool = False, partial: bool = False) -> None:
        """Upstream's `validate()` order: the full name first, so it short-circuits the
        fallbacks."""
        self.set_full_name()
        self.set_lead_name(ignore_mandatory)
        self.validate_email()
        self.validate_lost_reason()


class CRMDeal(ExchangeRateMixin, SalesDocument):
    """A deal (old `core_sales.py:761-1094`; upstream `crm_deal.py`). Who may see it: a CRM
    role, then the hierarchy rule (`sales/permissions.py`, PE-50). Withheld until milestone 6
    routes it."""

    DOCTYPE = "CRM Deal"

    @staticmethod
    def linked_document_title(instance) -> str:
        """A deal in another document's linked list is titled by its organization, else its
        name (old `api/doc.py:465-466`; upstream `crm/api/doc.py:700-708`)."""
        return instance.organization_id or str(instance.pk)
    NAME_STRATEGY = NamingSeries("CRM-DEAL-.YYYY.-")
    ROW_RULES = "sales.permissions.DealRules"
    #: Filled by `validate_status` on create, so a client may leave it out.
    AUTO_DEFAULTED_FIELDS = ("status",)
    DEFAULT_STATUS = "Qualification"
    OWNER_FIELD = "deal_owner"
    #: `title_field` in crm_deal.json: the organization's name it stores.
    SEARCH_FIELD = "organization"
    EMAIL_FIELDS = ("email",)
    POLYMORPHIC_CHILD_TABLES = {
        "products": "sales.CRMProducts",
        "status_change_log": "sales.CRMStatusChangeLog",
        "rolling_responses": "sla.CRMRollingResponseTime",
    }
    #: The old port's timeline fields (upstream tracks all): the money matters most here.
    TRACKED_FIELDS = (
        "deal_owner", "organization", "deal_value", "expected_deal_value",
        "expected_closure_date", "closed_date", "probability", "annual_revenue", "territory",
    )
    TEXT_LINK_FIELDS = {
        "currency": ("configuration.Currency", "Currency"),
        "salutation": ("contacts.Salutation", "Salutation"),
        "gender": ("contacts.Gender", "Gender"),
    }

    naming_series = models.CharField("Naming Series", max_length=140, blank=True, default="CRM-DEAL-.YYYY.-")
    organization = models.ForeignKey(
        CRMOrganization, on_delete=models.PROTECT, null=True, blank=True, related_name="deals",
        verbose_name="Organization",
    )
    organization_name = models.CharField("Organization Name", max_length=140, blank=True, default="")
    probability = models.FloatField("Probability", null=True, blank=True)
    annual_revenue = models.DecimalField("Annual Revenue", max_digits=18, decimal_places=6, null=True, blank=True)
    website = models.CharField("Website", max_length=280, blank=True, default="")
    next_step = models.CharField("Next Step", max_length=280, blank=True, default="")
    lead = models.ForeignKey(
        CRMLead, on_delete=models.SET_NULL, null=True, blank=True, related_name="deals", verbose_name="Lead"
    )
    # A runtime Custom Field upstream when ERPNext is enabled; an ordinary column here.
    erpnext_customer = models.CharField("ERPNext Customer", max_length=140, blank=True, default="", db_index=True)
    deal_owner = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name="owned_deals",
        db_index=True, verbose_name="Deal Owner",
    )
    email = models.CharField("Email", max_length=140, blank=True, default="")
    mobile_no = models.CharField("Mobile No", max_length=140, blank=True, default="")
    phone = models.CharField("Phone", max_length=140, blank=True, default="")
    status = models.ForeignKey(CRMDealStatus, on_delete=models.PROTECT, related_name="deals", verbose_name="Status")
    territory = models.ForeignKey(
        CRMTerritory, on_delete=models.PROTECT, null=True, blank=True, related_name="+", verbose_name="Territory"
    )
    source = models.ForeignKey(
        CRMLeadSource, on_delete=models.PROTECT, null=True, blank=True, related_name="+", verbose_name="Source"
    )
    industry = models.ForeignKey(
        CRMIndustry, on_delete=models.PROTECT, null=True, blank=True, related_name="+", verbose_name="Industry"
    )
    no_of_employees = models.CharField(
        "No. of Employees", max_length=20, choices=EMPLOYEE_COUNT_CHOICES, blank=True, default=""
    )
    job_title = models.CharField("Job Title", max_length=140, blank=True, default="")
    lead_name = models.CharField("Lead Name", max_length=280, blank=True, default="")
    salutation = models.CharField("Salutation", max_length=140, blank=True, default="")
    first_name = models.CharField("First Name", max_length=140, blank=True, default="")
    last_name = models.CharField("Last Name", max_length=140, blank=True, default="")
    gender = models.CharField("Gender", max_length=140, blank=True, default="")
    contact = models.ForeignKey(
        Contact, on_delete=models.SET_NULL, null=True, blank=True, related_name="primary_for_deals",
        verbose_name="Contact",
    )
    currency = models.CharField("Currency", max_length=140, blank=True, default="")
    total = models.DecimalField("Total", max_digits=18, decimal_places=6, null=True, blank=True)
    net_total = models.DecimalField("Net Total", max_digits=18, decimal_places=6, null=True, blank=True)
    deal_value = models.DecimalField("Deal Value", max_digits=18, decimal_places=6, null=True, blank=True)
    lost_reason = models.ForeignKey(
        CRMLostReason, on_delete=models.PROTECT, null=True, blank=True, related_name="+", verbose_name="Lost Reason"
    )
    lost_notes = models.TextField("Lost Notes", blank=True, default="")
    exchange_rate = models.FloatField("Exchange Rate", default=1)
    expected_deal_value = models.DecimalField(
        "Expected Deal Value", max_digits=18, decimal_places=6, null=True, blank=True
    )
    expected_closure_date = models.DateField("Expected Closure Date", null=True, blank=True)
    closed_date = models.DateField("Closed Date", null=True, blank=True)

    class Meta(BaseDocument.Meta):
        ordering = ["-modified"]

    # -- the save's validation (upstream `crm_deal.py`, old `core_sales.py:876-1006`) ---------

    def validate_lost_reason(self) -> None:
        """Upstream `crm_deal.py:256-263`: "deal", not "lead"."""
        if not self.status_id or getattr(self.status, "type", None) != "Lost":
            return
        if not self.lost_reason_id:
            raise ValidationError(_("Please specify a reason for losing the deal."))
        if self.lost_reason_id == "Other" and not self.lost_notes:
            raise ValidationError(_("Please specify the reason for losing the deal."))

    def _settings_flag(self, name: str) -> bool:
        """The FCRM Settings flag, the row loaded or created as the old `FCRMSettings.load()`
        does (Codex R-44), by the user saving the deal (Administrator outside a save)."""
        from accounts.roles import ADMINISTRATOR
        from configuration.models import FCRMSettings

        settings = FCRMSettings.load_or_create(user=self._writer() or ADMINISTRATOR)
        return bool(getattr(settings, name, False))

    def validate_forecasting(self, forecasting_enabled: bool | None = None) -> None:
        """Upstream `crm_deal.py:249-253`: `MandatoryError`, which the frontend branches on."""
        if forecasting_enabled is None:
            forecasting_enabled = self._settings_flag("enable_forecasting")
        if not forecasting_enabled:
            return
        if not self.expected_deal_value:
            raise MandatoryError(_("Expected deal value is required."))
        if not self.expected_closure_date:
            raise MandatoryError(_("Expected closure date is required."))

    def update_closed_date(self) -> None:
        """Upstream `crm_deal.py:220-225`: compares the status *name* to "Won"; the save also
        sets it by the status *type* (`before_write`). Both upstream, ported as they are."""
        if self.status_id == "Won" and not self.closed_date:
            self.closed_date = timezone.localdate()

    def update_default_probability(self) -> None:
        """Upstream `crm_deal.py:227-232`: the status's probability when none is set."""
        if self.probability:
            return
        self.probability = (
            CRMDealStatus._default_manager.filter(pk=self.status_id).values_list("probability", flat=True).first()
            or 0
        )

    def update_expected_deal_value(self) -> None:
        """Upstream `crm_deal.py:234-243`: keeps an already set value in step with the product
        total; it never fills an empty one (faithful, user-visible either way)."""
        if not self._settings_flag("auto_update_expected_deal_value"):
            return
        total = self.net_total or self.total
        if total and self.expected_deal_value:
            self.expected_deal_value = total

    def _writer(self, user=None):
        """The user stamping the contact rows this deal rewrites (S16): the caller's, else
        the one saving the deal, else the deal's last writer."""
        return user or getattr(self, "_row_writer", None) or self.modified_by_id

    def set_primary_contact(self, contact=None, *, user=None) -> None:
        """Upstream `crm_deal.py:114-125`: one contact and no choice makes it primary; a named
        contact is made primary and the rest demoted (a contact not on the deal demotes all)."""
        rows = list(self.contacts.all())
        if not rows:
            return
        if not contact and len(rows) == 1:
            rows[0].is_primary = True
            rows[0].save(user=self._writer(user), update_fields=["is_primary", "modified", "modified_by"])
            return
        if contact:
            for row in rows:
                row.is_primary = row.contact_id == contact
                row.save(user=self._writer(user), update_fields=["is_primary", "modified", "modified_by"])

    def set_primary_email_mobile_no(self) -> None:
        """Upstream `crm_deal.py:127-149`: the primary contact's details, cleared when there is
        none."""
        rows = list(self.contacts.all())
        if not rows:
            self.email = self.mobile_no = self.phone = ""
            return
        primaries = [row for row in rows if row.is_primary]
        if len(primaries) > 1:
            raise ValidationError(_("Only one Contact can be set as primary."))
        if not primaries:
            self.email = self.mobile_no = self.phone = ""
            return
        primary = primaries[0]
        self.email = (primary.email or "").strip()
        self.mobile_no = (primary.mobile_no or "").strip()
        self.phone = (primary.phone or "").strip()

    def save(self, *args, user, **kwargs):
        self._row_writer = user
        return super().save(*args, user=user, **kwargs)

    def run_validate(self, *, ignore_mandatory: bool = False, partial: bool = False) -> None:
        """Old `core_sales.py:1013-1027`: on update, the primary contact and its details (the
        rows exist only once the deal does); the forecasting chain; the lost reason; the
        exchange rate on a full save only (the old helper reads the save's kwargs)."""
        if not self._state.adding:
            self.set_primary_contact()
            self.set_primary_email_mobile_no()
        self.update_closed_date()
        self.update_default_probability()
        self.update_expected_deal_value()
        self.validate_forecasting()
        self.validate_lost_reason()
        self._validate_text_links()
        if not partial:
            self.update_exchange_rate(self._row_writer)

    def before_write(self, *, status_moved: bool) -> None:
        """Upstream `crm_deal.py:91-93`: a status whose *type* is Won sets today's date,
        overwriting."""
        if status_moved and getattr(self.status, "type", None) == "Won":
            self.closed_date = timezone.localdate()

    def sync_contact_fields(self, *, user) -> None:
        """For callers that change the contact rows outside a save (conversion, the contact
        actions): the primary contact and its details, written by `update()`."""
        self.set_primary_contact(user=user)
        self.set_primary_email_mobile_no()
        type(self)._default_manager.filter(pk=self.pk).update(
            email=self.email, mobile_no=self.mobile_no, phone=self.phone
        )


class CRMContacts(BaseDocument):
    """A contact on a deal (`contacts`). One parent, so a real FK (old `core_sales.py:1097-1132`).
    Five fields are fetched from the Contact on every save (`crm_contacts.json` fetch_from).
    Deleting the Contact removes the row (CASCADE), as `backend/`."""

    DOCTYPE = "CRM Contacts"
    NAME_STRATEGY = Hash()
    IS_CHILD_TABLE = True
    FETCH_FROM = {
        "full_name": ("contact", "full_name"),
        "email": ("contact", "email_id"),
        "mobile_no": ("contact", "mobile_no"),
        "phone": ("contact", "phone"),
        "gender": ("contact", "gender"),
    }
    CHILD_FIELDS = (
        *CHILD_STANDARD, "parent_deal", "parenttype", "parentfield",
        "contact", "full_name", "email", "mobile_no", "phone", "gender", "is_primary",
    )

    parent_deal = models.ForeignKey(CRMDeal, on_delete=models.CASCADE, related_name="contacts", null=True, blank=True)
    parenttype = models.CharField(max_length=140, default="CRM Deal")
    parentfield = models.CharField(max_length=140, default="contacts")
    contact = models.ForeignKey(
        Contact, on_delete=models.CASCADE, null=True, blank=True, related_name="+", verbose_name="Contact"
    )
    full_name = models.CharField("Full Name", max_length=280, blank=True, default="")
    email = models.CharField("Email", max_length=140, blank=True, default="")
    mobile_no = models.CharField("Mobile No", max_length=140, blank=True, default="")
    phone = models.CharField("Phone", max_length=140, blank=True, default="")
    gender = models.CharField("Gender", max_length=140, blank=True, default="")
    is_primary = models.BooleanField("Is Primary", default=False)

    class Meta(BaseDocument.Meta):
        ordering = ["idx"]
