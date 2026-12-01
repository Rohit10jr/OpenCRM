"""Serializers for SALES' resources (specs/SALES.md §4, the field tables)."""

from core.serializers import DocumentSerializer

from .models import CRMDeal, CRMDealStatus, CRMLead, CRMLeadSource, CRMLeadStatus, CRMLostReason, CRMProduct

DOCUMENT_FIELDS = (
    "name",
    "owner",
    "modified_by",
    "creation",
    "modified",
    "idx",
    "docstatus",
    "_assign",
    "_liked_by",
    "_comments",
    "_user_tags",
)


class CRMLeadStatusSerializer(DocumentSerializer):
    class Meta:
        model = CRMLeadStatus
        fields = (*DOCUMENT_FIELDS, "lead_status", "color", "position", "type")


class CRMDealStatusSerializer(DocumentSerializer):
    class Meta:
        model = CRMDealStatus
        fields = (*DOCUMENT_FIELDS, "deal_status", "color", "position", "probability", "type")


class CRMLeadSourceSerializer(DocumentSerializer):
    class Meta:
        model = CRMLeadSource
        fields = (*DOCUMENT_FIELDS, "source_name", "details")


class CRMLostReasonSerializer(DocumentSerializer):
    class Meta:
        model = CRMLostReason
        fields = (*DOCUMENT_FIELDS, "lost_reason", "description")


class CRMProductSerializer(DocumentSerializer):
    class Meta:
        model = CRMProduct
        fields = (
            *DOCUMENT_FIELDS, "naming_series", "product_code", "product_name", "disabled",
            "erpnext_item_code", "image", "description", "standard_rate",
        )


#: The nine SLA columns Lead and Deal carry (sla.models.SLAFieldsMixin).
SLA_FIELDS = (
    "sla",
    "sla_creation",
    "sla_status",
    "response_by",
    "first_response_time",
    "first_responded_on",
    "last_response_time",
    "last_responded_on",
    "communication_status",
)

#: The old Lead's columns, in its order (`crm_app/models/core_sales.py:518-568`).
LEAD_FIELDS = (
    "naming_series",
    "salutation",
    "first_name",
    "middle_name",
    "last_name",
    "gender",
    "lead_name",
    "job_title",
    "organization",
    "status",
    "email",
    "website",
    "mobile_no",
    "phone",
    "no_of_employees",
    "annual_revenue",
    "lead_owner",
    "source",
    "industry",
    "territory",
    "image",
    "converted",
    "total",
    "net_total",
    "facebook_lead_id",
    "facebook_form_id",
    "lost_reason",
    "lost_notes",
    *SLA_FIELDS,
)


class CRMLeadSerializer(DocumentSerializer):
    """The lead and its inline `products`, `status_change_log` and `rolling_responses`. The
    route saves the lead again once the rows are written (FINDINGS 8), so the totals and
    the SLA see them; a child row's Link may be given by name (FINDINGS 9)."""

    class Meta:
        model = CRMLead
        fields = (*DOCUMENT_FIELDS, *LEAD_FIELDS, "products", "status_change_log", "rolling_responses")


#: The old Deal's columns, in its order (`crm_app/models/core_sales.py:783-855`).
DEAL_FIELDS = (
    "naming_series",
    "organization",
    "organization_name",
    "probability",
    "annual_revenue",
    "website",
    "next_step",
    "lead",
    "erpnext_customer",
    "deal_owner",
    "email",
    "mobile_no",
    "phone",
    "status",
    "territory",
    "source",
    "industry",
    "no_of_employees",
    "job_title",
    "lead_name",
    "salutation",
    "first_name",
    "last_name",
    "gender",
    "contact",
    "currency",
    "total",
    "net_total",
    "deal_value",
    "lost_reason",
    "lost_notes",
    "exchange_rate",
    "expected_deal_value",
    "expected_closure_date",
    "closed_date",
    *SLA_FIELDS,
)


class CRMDealSerializer(DocumentSerializer):
    """The deal and its inline `contacts`, `products`, `status_change_log` and
    `rolling_responses`. The route saves the deal again once the rows are written (FINDINGS 8),
    so its primary contact, totals and SLA see them; a row's Link may be given by name."""

    CHILD_TABLES = {"contacts": ("sales.CRMContacts", "parent_deal")}

    class Meta:
        model = CRMDeal
        fields = (
            *DOCUMENT_FIELDS, *DEAL_FIELDS, "contacts", "products", "status_change_log", "rolling_responses",
        )
