"""Serializers for ACTIVITIES' resources (specs/ACTIVITIES.md §3)."""

from core.serializers import DocumentSerializer

from .models import CRMTask, FCRMNote

DOCUMENT_FIELDS = (
    "name", "owner", "modified_by", "creation", "modified", "idx", "docstatus",
    "_assign", "_liked_by", "_comments", "_user_tags",
)
TASK_FIELDS = (
    "title", "description", "priority", "status", "start_date", "due_date", "assigned_to",
    "reference_doctype", "reference_docname",
)


class CRMTaskSerializer(DocumentSerializer):
    class Meta:
        model = CRMTask
        fields = (*DOCUMENT_FIELDS, *TASK_FIELDS)


NOTE_FIELDS = ("title", "content", "reference_doctype", "reference_docname")


class FCRMNoteSerializer(DocumentSerializer):
    class Meta:
        model = FCRMNote
        fields = (*DOCUMENT_FIELDS, *NOTE_FIELDS)
