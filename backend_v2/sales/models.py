"""SALES' documents (specs/SALES.md).

Milestone 1: the vocabularies, ported from `backend/crm_app/models/taxonomy.py:18-101`,
`:162-200`. Each is named by its one field; CRM Product by `product_code`.
"""

from decimal import Decimal

from django.db import models

from accounts.models import User

from core.models import BaseDocument
from core.naming import FieldValue, Hash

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
