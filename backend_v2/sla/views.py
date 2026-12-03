"""SLA's resources (specs/SLA.md §5, the route matrix).

Each serves list, create, read, PATCH, delete, `value/`, `permissions/`, `search/` and
rename. The shared bulk actions, export, linked documents and the list view are not served
for these doctypes, and the child tables have no route.
"""

from core.access import Access
from core.mixins import AssignedUsersMixin, DeleteAttachmentMixin, LinkSearchMixin, RenameMixin, UploadMixin
from core.roles import crm_role_list_rule, has_crm_role, is_manager, manager_list_rule
from core.views import DocumentViewSet

from .serializers import (
    AGREEMENT_FIELDS,
    DOCUMENT_FIELDS,
    HOLIDAY_LIST_FIELDS,
    CRMCommunicationStatusSerializer,
    CRMHolidayListSerializer,
    CRMServiceLevelAgreementSerializer,
)


class CRMCommunicationStatusViewSet(UploadMixin, DeleteAttachmentMixin, AssignedUsersMixin, RenameMixin, LinkSearchMixin, DocumentViewSet):
    """A CRM role for every action (PE-49). Every column readable, filterable, sortable."""

    access = Access.ruled()
    serializer_class = CRMCommunicationStatusSerializer
    readable_fields = CRMCommunicationStatusSerializer.Meta.fields
    filterable_fields = CRMCommunicationStatusSerializer.Meta.fields
    sortable_fields = CRMCommunicationStatusSerializer.Meta.fields
    searchable_fields = ()

    @staticmethod
    def list_rule(user):
        return crm_role_list_rule(user)

    @staticmethod
    def has_object_rule(user, document, ptype):
        return has_crm_role(user)


class CRMHolidayListViewSet(UploadMixin, DeleteAttachmentMixin, AssignedUsersMixin, RenameMixin, LinkSearchMixin, DocumentViewSet):
    """A CRM role for every action (PE-49); upstream's validation on save (PE-48). The
    `holidays` rows are read and written inline, never filtered or sorted on."""

    access = Access.ruled()
    serializer_class = CRMHolidayListSerializer
    readable_fields = (*DOCUMENT_FIELDS, *HOLIDAY_LIST_FIELDS)
    filterable_fields = readable_fields
    sortable_fields = readable_fields
    searchable_fields = ()

    @staticmethod
    def list_rule(user):
        return crm_role_list_rule(user)

    @staticmethod
    def has_object_rule(user, document, ptype):
        return has_crm_role(user)


class CRMServiceLevelAgreementViewSet(UploadMixin, DeleteAttachmentMixin, AssignedUsersMixin, RenameMixin, LinkSearchMixin, DocumentViewSet):
    """Administrator, System Manager and Sales Manager only, reads included (old
    `metadata_docs.py:135-158`). The rows `working_hours` and `priorities` are inline."""

    access = Access.ruled()
    serializer_class = CRMServiceLevelAgreementSerializer
    readable_fields = (*DOCUMENT_FIELDS, *AGREEMENT_FIELDS)
    filterable_fields = readable_fields
    sortable_fields = readable_fields
    searchable_fields = ()

    @staticmethod
    def list_rule(user):
        return manager_list_rule(user)

    @staticmethod
    def has_object_rule(user, document, ptype):
        return is_manager(user)
