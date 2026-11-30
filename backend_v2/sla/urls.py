from core.routers import DocumentRouter
from sla.views import (
    CRMCommunicationStatusViewSet,
    CRMHolidayListViewSet,
    CRMServiceLevelAgreementViewSet,
)

router = DocumentRouter()
router.register(
    "communication-statuses", CRMCommunicationStatusViewSet, basename="communication-status"
)
router.register("holiday-lists", CRMHolidayListViewSet, basename="holiday-list")
router.register(
    "service-level-agreements", CRMServiceLevelAgreementViewSet, basename="service-level-agreement"
)
urlpatterns = router.urls
