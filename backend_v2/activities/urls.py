"""ACTIVITIES' routes (specs/ACTIVITIES.md §5)."""

from core.routers import DocumentRouter

from .views import CRMTaskViewSet

router = DocumentRouter()
router.register("tasks", CRMTaskViewSet, basename="task")
urlpatterns = [*router.urls]
