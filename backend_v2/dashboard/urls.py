"""DASHBOARD's routes (specs/DASHBOARD.md §5)."""

from core.routers import DocumentRouter

from .views import CRMDashboardViewSet

router = DocumentRouter()
router.register("dashboards", CRMDashboardViewSet, basename="dashboard")

urlpatterns = [*router.urls]
