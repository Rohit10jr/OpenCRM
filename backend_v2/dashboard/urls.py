"""DASHBOARD's routes (specs/DASHBOARD.md §5)."""

from django.urls import re_path

from core.routers import DocumentRouter

from .views import CRMDashboardViewSet, DashboardChartView

router = DocumentRouter()
router.register("dashboards", CRMDashboardViewSet, basename="dashboard")

urlpatterns = [
    re_path(r"^dashboard/charts/(?P<name>[^/]+)/?$", DashboardChartView.as_view(), name="dashboard-chart"),
    *router.urls,
]
