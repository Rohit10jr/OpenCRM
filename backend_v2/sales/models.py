"""SALES' documents (specs/SALES.md).

Milestone 1: the vocabularies, ported from `backend/crm_app/models/taxonomy.py:18-101`,
`:162-200`. Each is named by its one field; CRM Product by `product_code`.
"""

from django.db import models

from core.models import BaseDocument
from core.naming import FieldValue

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
