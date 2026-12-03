"""ACTIVITIES' resources (specs/ACTIVITIES.md §5)."""

from configuration.export_fields import export_field_info_for
from configuration.mixins import ListViewMixin
from core.access import Access
from core.mixins import (
    BulkDeleteMixin,
    BulkUpdateMixin,
    LinkedDocumentsMixin,
    LinkSearchMixin,
    ListExportMixin,
    RenameMixin,
)
from core.roles import crm_role_list_rule, has_crm_role
from core.views import DocumentViewSet

from .list_views import NoteListView, TaskListView
from .models import CRMTask, FCRMNote
from .serializers import DOCUMENT_FIELDS, NOTE_FIELDS, TASK_FIELDS, CRMTaskSerializer, FCRMNoteSerializer


class CRMTaskViewSet(
    ListViewMixin, BulkDeleteMixin, BulkUpdateMixin, LinkedDocumentsMixin,
    LinkSearchMixin, ListExportMixin, DocumentViewSet,
):
    """Tasks (act-1): a CRM role (PE-55), whatever lead or deal a task names: a task never
    follows its parent (upstream's role table, `crm_task.json:99-134`; `backend/` has no rule).
    No rename: upstream's `crm_task.json` has no `allow_rename` (PE-24)."""

    export_field_info = staticmethod(export_field_info_for(CRMTask))
    list_view_class = TaskListView
    access = Access.ruled()
    serializer_class = CRMTaskSerializer
    readable_fields = (*DOCUMENT_FIELDS, *TASK_FIELDS)
    filterable_fields = readable_fields
    sortable_fields = readable_fields
    searchable_fields = ()

    @staticmethod
    def list_rule(user):
        return crm_role_list_rule(user)

    @staticmethod
    def has_object_rule(user, document, ptype):
        return has_crm_role(user)


class FCRMNoteViewSet(ListViewMixin, LinkSearchMixin, ListExportMixin, RenameMixin, DocumentViewSet):
    """Notes (act-2): a CRM role (PE-55), whatever lead or deal a note names. Link search
    matches `name` and `title` (`SEARCH_FIELD`), which stays readable and filterable (A-12).
    Rename: `fcrm_note.json` sets `allow_rename` (PE-24)."""

    export_field_info = staticmethod(export_field_info_for(FCRMNote))
    list_view_class = NoteListView
    access = Access.ruled()
    serializer_class = FCRMNoteSerializer
    readable_fields = (*DOCUMENT_FIELDS, *NOTE_FIELDS)
    filterable_fields = readable_fields
    sortable_fields = readable_fields
    searchable_fields = ()

    @staticmethod
    def list_rule(user):
        return crm_role_list_rule(user)

    @staticmethod
    def has_object_rule(user, document, ptype):
        return has_crm_role(user)
