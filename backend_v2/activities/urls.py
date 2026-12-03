"""ACTIVITIES' routes (specs/ACTIVITIES.md §5)."""

from core.routers import DocumentRouter

from .views import CRMTaskViewSet, FCRMNoteViewSet

router = DocumentRouter()
router.register("tasks", CRMTaskViewSet, basename="task")
router.register("notes", FCRMNoteViewSet, basename="note")
urlpatterns = [*router.urls]
