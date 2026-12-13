"""Data Import's routes (specs/DATA_IMPORT.md §5), included from `core/urls.py`."""

from core.routers import DocumentRouter

from .views import DataImportViewSet

router = DocumentRouter()
router.register("data-imports", DataImportViewSet, basename="data-import")

urlpatterns = [*router.urls]
