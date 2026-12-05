"""DASHBOARD's routes (specs/DASHBOARD.md §5)."""

from core.access import Access
from core.mixins import AssignedUsersMixin, DeleteAttachmentMixin, LinkSearchMixin, RenameMixin, UploadMixin
from core.views import DocumentViewSet

from .permissions import DashboardRules
from .serializers import CRMDashboardSerializer


class CRMDashboardViewSet(
    UploadMixin, DeleteAttachmentMixin, AssignedUsersMixin, LinkSearchMixin, RenameMixin, DocumentViewSet,
):
    """Dashboards (dash-1), the old generic `/api/resource/CRM Dashboard` and the screen's
    `frappe.client.set_value` on the layout (now PATCH): the record routes, `search/` (on
    `name`; the doctype has no search field) and rename. Upstream's role table (PE-60,
    `DashboardRules`): a Sales User reads; Sales Manager, System Manager and Administrator
    also create, change, delete and rename; a caller with no CRM role, nothing. `upload/`,
    `delete-attachment/` and `assigned-users/` as on every document resource (the old paths
    took any doctype)."""

    access = Access.ruled()
    serializer_class = CRMDashboardSerializer
    readable_fields = filterable_fields = sortable_fields = CRMDashboardSerializer.Meta.fields
    searchable_fields = ()

    @staticmethod
    def list_rule(user):
        return DashboardRules.list_rule(user)

    @staticmethod
    def has_object_rule(user, document, ptype):
        return DashboardRules.has_object_rule(user, document, ptype)
