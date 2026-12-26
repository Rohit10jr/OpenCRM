"""Serializers for ACTIVITIES' resources (specs/ACTIVITIES.md §3)."""

from core.serializers import DocumentSerializer

from .models import AssignmentRule, Comment, Communication, CRMCallLog, CRMTask, EmailTemplate, FCRMNote, File, Tag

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


CALL_LOG_FIELDS = (
    "id", "from", "to", "status", "type", "medium", "telephony_medium", "start_time",
    "end_time", "duration", "recording_url", "note", "receiver", "caller",
    "reference_doctype", "reference_docname",
)


class CRMCallLogSerializer(DocumentSerializer):
    """The call and its Dynamic Link rows (`links`, the model's polymorphic table)."""

    class Meta:
        model = CRMCallLog
        fields = (*DOCUMENT_FIELDS, *CALL_LOG_FIELDS, "links")


COMMENT_FIELDS = (
    "comment_type", "comment_email", "comment_by", "subject", "content",
    "reference_doctype", "reference_name", "published",
)


class CommentSerializer(DocumentSerializer):
    """Every concrete field, as the old generated serializer exposed them."""

    class Meta:
        model = Comment
        fields = (*DOCUMENT_FIELDS, *COMMENT_FIELDS)


COMMUNICATION_FIELDS = (
    "subject", "content", "communication_type", "communication_medium", "sent_or_received",
    "sender", "sender_full_name", "recipients", "cc", "bcc", "reference_doctype",
    "reference_name", "status", "read_by_recipient", "seen", "has_attachment",
    "communication_date", "message_id", "in_reply_to", "email_account",
)


class CommunicationSerializer(DocumentSerializer):
    """Every concrete field, as the old generated serializer exposed them."""

    class Meta:
        model = Communication
        fields = (*DOCUMENT_FIELDS, *COMMUNICATION_FIELDS)


FILE_FIELDS = (
    "file_name", "file_url", "is_private", "attached_to_doctype", "attached_to_name",
    "attached_to_field", "folder", "file_size", "content_hash",
)


class FileSerializer(DocumentSerializer):
    """Every concrete field, as the old generated serializer exposed them (the upload
    answers this)."""

    class Meta:
        model = File
        fields = (*DOCUMENT_FIELDS, *FILE_FIELDS)


EMAIL_TEMPLATE_FIELDS = ("enabled", "use_html", "subject", "response", "response_html", "reference_doctype")


class EmailTemplateSerializer(DocumentSerializer):
    """Every concrete field, as the old generated serializer exposed them (act-9)."""

    class Meta:
        model = EmailTemplate
        fields = (*DOCUMENT_FIELDS, *EMAIL_TEMPLATE_FIELDS)


class TagSerializer(DocumentSerializer):
    """A tag is its name alone (act-11); the old generated serializer had the standard columns
    and no other."""

    class Meta:
        model = Tag
        fields = DOCUMENT_FIELDS


ASSIGNMENT_RULE_FIELDS = (
    "document_type", "due_date_based_on", "priority", "disabled", "description", "assign_condition",
    "assign_condition_json", "unassign_condition", "unassign_condition_json", "close_condition", "rule",
    "field", "last_user", "current_index",
)


class AssignmentRuleSerializer(DocumentSerializer):
    """Every concrete field and the three tables, as the old generated serializer (act-10).
    `last_user` and `current_index` are read-only (the model's `READONLY_FIELDS`); `users` and
    `weighted_users` share a child model, told apart by `parentfield`."""

    class Meta:
        model = AssignmentRule
        fields = (*DOCUMENT_FIELDS, *ASSIGNMENT_RULE_FIELDS, "assignment_days", "users", "weighted_users")
