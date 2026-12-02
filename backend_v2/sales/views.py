"""SALES' resources (specs/SALES.md §4-§5).

Milestone 1: the five vocabularies. Each serves list, create, read, PATCH, delete, `value/`,
`permissions/`, `search/` and rename, to a caller with a CRM role (PE-49); every column is
readable, filterable and sortable. Each class declares its access decision itself.
"""

from core.access import Access
from core.mixins import LinkSearchMixin, RenameMixin
from core.views import DocumentViewSet
from sla.permissions import crm_role_list_rule, has_crm_role

from .serializers import (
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
