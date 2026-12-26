"""DASHBOARD's routes (specs/DASHBOARD.md §5)."""

from django.urls import re_path

from core.routers import DocumentRouter

from .views import CRMDashboardViewSet, DashboardChartView, DashboardView, ResetToDefaultView

router = DocumentRouter()
router.register("dashboards", CRMDashboardViewSet, basename="dashboard")

urlpatterns = [
    re_path(r"^dashboard/?$", DashboardView.as_view(), name="dashboard"),
    re_path(r"^dashboard/reset-to-default/?$", ResetToDefaultView.as_view(), name="dashboard-reset-to-default"),
    re_path(r"^dashboard/charts/(?P<name>[^/]+)/?$", DashboardChartView.as_view(), name="dashboard-chart"),
    *router.urls,
]
