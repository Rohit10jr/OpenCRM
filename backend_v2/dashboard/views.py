"""DASHBOARD's routes (specs/DASHBOARD.md §5)."""

from core.access import Access
from core.mixins import AssignedUsersMixin, DeleteAttachmentMixin, LinkSearchMixin, RenameMixin, UploadMixin
from core.views import BaseAPIView, DocumentViewSet

from . import charts, services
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


class DashboardChartView(BaseAPIView):
    """`GET /api/v1/dashboard/charts/<name>/`, the old `crm.api.dashboard.get_chart` (dash-2):
    `name` in the URL; `from_date`, `to_date`, `user` and the unused `type` (PE-61) as query
    inputs. A CRM role or Administrator by name (PE-60); then `charts.get_chart`. GET only."""

    def get(self, request, name):
        inputs = self.get_inputs(request)
        return self.envelope(
            charts.get_chart(
                name,
                from_date=inputs.get("from_date"),
                to_date=inputs.get("to_date"),
                requested_user=inputs.get("user"),
                user=request.user,
            )
        )


class DashboardView(BaseAPIView):
    """`GET /api/v1/dashboard/`, the old `crm.api.dashboard.get_dashboard` (dash-6):
    `from_date`, `to_date` and `user` as query inputs; `charts.get_dashboard`. GET only."""

    def get(self, request):
        inputs = self.get_inputs(request)
        return self.envelope(
            charts.get_dashboard(
                from_date=inputs.get("from_date"),
                to_date=inputs.get("to_date"),
                requested_user=inputs.get("user"),
                user=request.user,
            )
        )


class ResetToDefaultView(BaseAPIView):
    """`POST /api/v1/dashboard/reset-to-default/`, the old `crm.api.dashboard.reset_to_default`
    (dash-6): no input; `services.reset_to_default`. POST only."""

    def post(self, request):
        return self.envelope(services.reset_to_default(request.user))
