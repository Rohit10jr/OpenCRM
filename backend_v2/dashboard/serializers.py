"""The CRM Dashboard serializer (specs/DASHBOARD.md §5): every concrete column, as the old
generated serializer exposed them (`backend/frappe_core/serializers.py:244-271`)."""

from core.serializers import DocumentSerializer

from .models import CRMDashboard

DOCUMENT_FIELDS = (
    "name", "owner", "modified_by", "creation", "modified", "idx", "docstatus",
    "_assign", "_liked_by", "_comments", "_user_tags",
)
DASHBOARD_FIELDS = ("title", "layout", "user", "private")


class CRMDashboardSerializer(DocumentSerializer):
    class Meta:
        model = CRMDashboard
        fields = (*DOCUMENT_FIELDS, *DASHBOARD_FIELDS)
