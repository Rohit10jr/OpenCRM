"""SALES' documents (specs/SALES.md).

Milestone 1: the vocabularies, ported from `backend/crm_app/models/taxonomy.py:18-101`,
`:162-200`. Each is named by its one field; CRM Product by `product_code`.
"""

from decimal import Decimal

from django.db import models

from accounts.models import User

from contacts.models import CRMIndustry, CRMTerritory
from core.exceptions import ValidationError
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
    """Where a lead came from (a CRM role, PE-49; upstream's Sales User read-only split is
    not built)."""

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

    On a full save: the `Open` communication status default and the SLA selection; then,
    inside a transaction for a full update, the status default, the record's validation, the
    SLA engine and the write; then the status change log, the owner sync and the Assignment
    Rules. A partial save (`update_fields`, Frappe's hook-free `db_set`) runs none of it.
    """

    class Meta(BaseDocument.Meta):
        abstract = True

    def validate_communication_status(self) -> None:
        """The JSON's `Open` default, when that row exists (FINDINGS 92)."""
        if not self._state.adding or self.communication_status_id:
            return
        if CRMCommunicationStatus._default_manager.filter(pk="Open").exists():
            self.communication_status_id = "Open"

    def run_validate(self, *, ignore_mandatory: bool = False) -> None:
        """The record's own `validate`; `ignore_mandatory` is Frappe's flag (data import)."""

    def save(self, *args, user, **kwargs):
        if kwargs.get("update_fields"):
            return super().save(*args, user=user, **kwargs)
        ignore_mandatory = kwargs.pop("ignore_mandatory", False)
        self.validate_communication_status()
        base_save = super().save
        user_name = getattr(user, "pk", user)

        def write(*args, user, **kwargs):
            creating = self._state.adding
            status_moved = creating or self.status_id != getattr(self, "_loaded_status", None)
            result = base_save(*args, user=user, **kwargs)
            if status_moved:
                self.add_status_change_log(created=creating, user=user)
            self._loaded_status = self.status_id
            self.sync_owner_assignment(created=creating, by=user_name)
            self._loaded_owner = self._owner_value()
            self.run_assignment_rules(by=user_name)
            return result

        def validate():
            self.validate_status()
            self.run_validate(ignore_mandatory=ignore_mandatory)

        return self.save_with_sla(write, validate, *args, user=user, **kwargs)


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

    def run_validate(self, *, ignore_mandatory: bool = False) -> None:
        """Upstream's `validate()` order: the full name first, so it short-circuits the
        fallbacks."""
        self.set_full_name()
        self.set_lead_name(ignore_mandatory)
        self.validate_email()
        self.validate_lost_reason()
