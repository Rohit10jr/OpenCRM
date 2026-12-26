"""Serializers for SLA's resources (specs/SLA.md §5, the field tables)."""

from core.serializers import DocumentSerializer

from .models import CRMCommunicationStatus, CRMHolidayList, CRMServiceLevelAgreement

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

HOLIDAY_LIST_FIELDS = ("holiday_list_name", "from_date", "to_date", "total_holidays", "weekly_off")
AGREEMENT_FIELDS = (
    "sla_name",
    "enabled",
    "default",
    "condition",
    "condition_json",
    "apply_on",
    "start_date",
    "end_date",
    "holiday_list",
    "rolling_responses",
)


class CRMCommunicationStatusSerializer(DocumentSerializer):
    class Meta:
        model = CRMCommunicationStatus
        fields = (*DOCUMENT_FIELDS, "status")


class CRMHolidayListSerializer(DocumentSerializer):
    """The list and its `holidays` rows; the route saves the list again once the rows are
    written, so PE-48's checks and count see them (FINDINGS 8)."""

    CHILD_TABLES = {"holidays": ("sla.CRMHoliday", "parent_holiday_list")}

    class Meta:
        model = CRMHolidayList
        fields = (*DOCUMENT_FIELDS, *HOLIDAY_LIST_FIELDS, "holidays")


class CRMServiceLevelAgreementSerializer(DocumentSerializer):
    CHILD_TABLES = {
        "working_hours": ("sla.CRMServiceDay", "parent_sla"),
        "priorities": ("sla.CRMServiceLevelPriority", "parent_sla"),
    }

    class Meta:
        model = CRMServiceLevelAgreement
        fields = (*DOCUMENT_FIELDS, *AGREEMENT_FIELDS, "working_hours", "priorities")
