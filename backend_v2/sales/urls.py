from core.routers import DocumentRouter
from sales.views import (
    CRMDealStatusViewSet,
    CRMDealViewSet,
    CRMLeadViewSet,
    CRMLeadSourceViewSet,
    CRMLeadStatusViewSet,
    CRMLostReasonViewSet,
    CRMProductViewSet,
)

router = DocumentRouter()
router.register("lead-statuses", CRMLeadStatusViewSet, basename="lead-status")
router.register("deal-statuses", CRMDealStatusViewSet, basename="deal-status")
router.register("lead-sources", CRMLeadSourceViewSet, basename="lead-source")
router.register("lost-reasons", CRMLostReasonViewSet, basename="lost-reason")
router.register("products", CRMProductViewSet, basename="product")
router.register("leads", CRMLeadViewSet, basename="lead")
router.register("deals", CRMDealViewSet, basename="deal")
urlpatterns = router.urls
