from core.serializers import DocumentSerializer

from .models import CRMNotification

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


class CRMNotificationSerializer(DocumentSerializer):
    """Every field, as the old generated serializer exposed every concrete one
    (`backend/frappe_core/serializers.py:244-267`)."""

    class Meta:
        model = CRMNotification
        fields = (
            *DOCUMENT_FIELDS,
            "type",
            "from_user",
            "to_user",
            "read",
            "comment",
            "message",
            "notification_text",
            "reference_doctype",
            "reference_name",
            "notification_type_doctype",
            "notification_type_doc",
        )
