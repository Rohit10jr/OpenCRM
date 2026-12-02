"""SALES' resources (specs/SALES.md §4-§5).

Milestone 1: the five vocabularies. Each serves list, create, read, PATCH, delete, `value/`,
`permissions/`, `search/` and rename, to a caller with a CRM role (PE-49); every column is
readable, filterable and sortable. Each class declares its access decision itself.
"""

from core.access import Access
from core.mixins import LinkSearchMixin, RenameMixin
from core.views import DocumentViewSet
from sla.permissions import crm_role_list_rule, has_crm_role

from .permissions import DealRules, LeadRules
from .serializers import (
    DEAL_FIELDS,
    DOCUMENT_FIELDS,
    LEAD_FIELDS,
    CRMDealSerializer,
    CRMLeadSerializer,
    CRMDealStatusSerializer,
    CRMLeadSourceSerializer,
    CRMLeadStatusSerializer,
    CRMLostReasonSerializer,
    CRMProductSerializer,
)


class CRMLeadStatusViewSet(RenameMixin, LinkSearchMixin, DocumentViewSet):
    access = Access.ruled()
    serializer_class = CRMLeadStatusSerializer
    readable_fields = filterable_fields = sortable_fields = CRMLeadStatusSerializer.Meta.fields
    searchable_fields = ()

    @staticmethod
    def list_rule(user):
        return crm_role_list_rule(user)

    @staticmethod
    def has_object_rule(user, document, ptype):
        return has_crm_role(user)


class CRMDealStatusViewSet(RenameMixin, LinkSearchMixin, DocumentViewSet):
    access = Access.ruled()
    serializer_class = CRMDealStatusSerializer
    readable_fields = filterable_fields = sortable_fields = CRMDealStatusSerializer.Meta.fields
    searchable_fields = ()

    @staticmethod
    def list_rule(user):
        return crm_role_list_rule(user)

    @staticmethod
    def has_object_rule(user, document, ptype):
        return has_crm_role(user)


class CRMLeadSourceViewSet(RenameMixin, LinkSearchMixin, DocumentViewSet):
    access = Access.ruled()
    serializer_class = CRMLeadSourceSerializer
    readable_fields = filterable_fields = sortable_fields = CRMLeadSourceSerializer.Meta.fields
    searchable_fields = ()

    @staticmethod
    def list_rule(user):
        return crm_role_list_rule(user)

    @staticmethod
    def has_object_rule(user, document, ptype):
        return has_crm_role(user)


class CRMLostReasonViewSet(RenameMixin, LinkSearchMixin, DocumentViewSet):
    access = Access.ruled()
    serializer_class = CRMLostReasonSerializer
    readable_fields = filterable_fields = sortable_fields = CRMLostReasonSerializer.Meta.fields
    searchable_fields = ()

    @staticmethod
    def list_rule(user):
        return crm_role_list_rule(user)

    @staticmethod
    def has_object_rule(user, document, ptype):
        return has_crm_role(user)


class CRMProductViewSet(RenameMixin, LinkSearchMixin, DocumentViewSet):
    access = Access.ruled()
    serializer_class = CRMProductSerializer
    readable_fields = filterable_fields = sortable_fields = CRMProductSerializer.Meta.fields
    searchable_fields = ()

    @staticmethod
    def list_rule(user):
        return crm_role_list_rule(user)

    @staticmethod
    def has_object_rule(user, document, ptype):
        return has_crm_role(user)


class CRMLeadViewSet(RenameMixin, LinkSearchMixin, DocumentViewSet):
    """Leads (specs/SALES.md §4, milestone 4): a CRM role first (PE-50), then the hierarchy
    rule (`sales/permissions.py`), through every route. The inline tables are read and
    written with the lead, never filtered or sorted on; link search matches `name` and
    `lead_name`. A writer may set `lead_owner` to anyone, as `backend/` (no destination
    check, temp A-115). The shared actions and the list view come with milestone 10."""

    access = Access.ruled()
    serializer_class = CRMLeadSerializer
    readable_fields = (*DOCUMENT_FIELDS, *LEAD_FIELDS)
    filterable_fields = readable_fields
    sortable_fields = readable_fields
    searchable_fields = ()

    @staticmethod
    def list_rule(user):
        return LeadRules.list_rule(user)

    @staticmethod
    def has_object_rule(user, document, ptype):
        return LeadRules.has_object_rule(user, document, ptype)


class CRMDealViewSet(RenameMixin, LinkSearchMixin, DocumentViewSet):
    """Deals (specs/SALES.md §4, milestone 6): a CRM role first (PE-50), then the hierarchy
    rule (`sales/permissions.py`), through every route. The inline tables are read and written
    with the deal, never filtered or sorted on; link search matches `name` and `organization`. A
    writer may set `deal_owner` to anyone, as `backend/` (no destination check, temp A-115).
    The shared actions and the list view come with milestone 11."""

    access = Access.ruled()
    serializer_class = CRMDealSerializer
    readable_fields = (*DOCUMENT_FIELDS, *DEAL_FIELDS)
    filterable_fields = readable_fields
    sortable_fields = readable_fields
    searchable_fields = ()

    @staticmethod
    def list_rule(user):
        return DealRules.list_rule(user)

    @staticmethod
    def has_object_rule(user, document, ptype):
        return DealRules.has_object_rule(user, document, ptype)
