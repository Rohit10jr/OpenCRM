"""Data Import's routes (specs/DATA_IMPORT.md §5)."""

from rest_framework.decorators import action
from rest_framework.response import Response

from core.access import Access
from core.inputs import build_payload
from core.renderers import Envelope
from core.mixins import AssignedUsersMixin, DeleteAttachmentMixin, LinkSearchMixin, UploadMixin
from core.views import DocumentViewSet

from . import services
from .permissions import DataImportRules
from .serializers import DATA_IMPORT_FIELDS, DOCUMENT_FIELDS, DataImportSerializer


class DataImportViewSet(
    UploadMixin, DeleteAttachmentMixin, AssignedUsersMixin, LinkSearchMixin, DocumentViewSet,
):
    """Data imports (di-2): the old generic `/api/resource/Data Import` and the screen's
    `frappe.client.insert` / `set_value` (now POST and PATCH), `search/` (on `name`), and
    `preview/`. System Manager or Administrator by name only (`DataImportRules`). No
    `rename/`: version-15's doctype has no `allow_rename`. `upload/`, `delete-attachment/`
    and `assigned-users/` as on every document resource."""

    access = Access.ruled()
    serializer_class = DataImportSerializer
    readable_fields = filterable_fields = sortable_fields = (*DOCUMENT_FIELDS, *DATA_IMPORT_FIELDS)
    searchable_fields = ()

    @staticmethod
    def list_rule(user):
        return DataImportRules.list_rule(user)

    @staticmethod
    def has_object_rule(user, document, ptype):
        return DataImportRules.has_object_rule(user, document, ptype)

    @action(detail=False, methods=("get",), url_path="template")
    def template(self, request, *args, **kwargs):
        """`GET data-imports/template/`, the old `download_template` (di-4): `doctype`,
        `export_fields`, `export_records`, `export_filters`, `file_type` as query inputs, JSON
        decoded (`build_payload`, the old dispatcher's); any other input ignored. Answers the
        CSV or Excel file itself. GET only."""
        return services.download_template(request.user, **build_payload(request))

    @action(detail=True, methods=("get",), url_path="preview")
    def preview(self, request, *args, **kwargs):
        """`GET data-imports/<name>/preview/`, the old `get_preview_from_template`:
        `import_file` and `google_sheets_url` are accepted and ignored (UPSTREAM_BUGS.md 77).
        GET only."""
        document = services.get_data_import(
            self.kwargs[self.lookup_url_kwarg or self.lookup_field],
            user=request.user,
            ptype=services.READ,
        )
        return Response(Envelope(services.preview(document, user=request.user), "message"))

    @action(detail=True, methods=("get",), url_path="logs")
    def logs(self, request, *args, **kwargs):
        """`GET data-imports/<name>/logs/`, the old `get_import_logs` (di-3). GET only."""
        document = services.get_data_import(
            self.kwargs[self.lookup_url_kwarg or self.lookup_field],
            user=request.user,
            ptype=services.READ,
        )
        return Response(Envelope(services.get_logs(document), "message"))

    @action(detail=True, methods=("post",), url_path="start")
    def start(self, request, *args, **kwargs):
        """`POST data-imports/<name>/start/`, the old `form_start_import` (di-3): write on the
        import, then the claim; `false` when already claimed, else the job queued and `true`.
        POST only."""
        document = services.get_data_import(
            self.kwargs[self.lookup_url_kwarg or self.lookup_field],
            user=request.user,
            ptype=services.WRITE,
        )
        return Response(Envelope(services.start(document, user=request.user), "message"))
