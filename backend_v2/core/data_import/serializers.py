"""The Data Import serializer (specs/DATA_IMPORT.md §5): every concrete column but the
sensitive `job_claimed_at`, as the old generated serializer exposed them
(`backend/frappe_core/serializers.py:244-271`). `status`, `template_warnings` and
`payload_count` are read-only, so a client's values for them are ignored."""

from core.serializers import DocumentSerializer

from core.models import DataImport

DOCUMENT_FIELDS = (
    "name", "owner", "modified_by", "creation", "modified", "idx", "docstatus",
    "_assign", "_liked_by", "_comments", "_user_tags",
)
DATA_IMPORT_FIELDS = (
    "reference_doctype",
    "import_type",
    "import_file",
    "template_options",
    "status",
    "template_warnings",
    "mute_emails",
    "google_sheets_url",
    "payload_count",
    "submit_after_import",
    "show_failed_logs",
)


class DataImportSerializer(DocumentSerializer):
    class Meta:
        model = DataImport
        fields = (*DOCUMENT_FIELDS, *DATA_IMPORT_FIELDS)
