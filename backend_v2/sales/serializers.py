"""Serializers for SALES' resources (specs/SALES.md §4, the field tables)."""

from core.serializers import DocumentSerializer

from .models import CRMDealStatus, CRMLeadSource, CRMLeadStatus, CRMLostReason, CRMProduct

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
