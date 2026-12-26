from django.urls import re_path

from core.routers import DocumentRouter
from sales.views import (
    CRMDealStatusViewSet,
    CRMDealViewSet,
    CRMLeadViewSet,
    CRMLeadSourceViewSet,
    CRMLeadStatusViewSet,
    CRMLostReasonViewSet,
    CRMProductViewSet,
    CreateDealView,
    FirstDealView,
    FirstLeadView,
    LinkedDealsView,
)

router = DocumentRouter()
router.register("lead-statuses", CRMLeadStatusViewSet, basename="lead-status")
router.register("deal-statuses", CRMDealStatusViewSet, basename="deal-status")
router.register("lead-sources", CRMLeadSourceViewSet, basename="lead-source")
router.register("lost-reasons", CRMLostReasonViewSet, basename="lost-reason")
router.register("products", CRMProductViewSet, basename="product")
router.register("leads", CRMLeadViewSet, basename="lead")
router.register("deals", CRMDealViewSet, basename="deal")
urlpatterns = [
    # Before the router: `create-with-contact` must not be read as a deal's name.
    re_path(r"^deals/create-with-contact/?$", CreateDealView.as_view(), name="deal-create-with-contact"),
    re_path(r"^onboarding/first-lead/?$", FirstLeadView.as_view(), name="onboarding-first-lead"),
    re_path(r"^onboarding/first-deal/?$", FirstDealView.as_view(), name="onboarding-first-deal"),
    re_path(r"^contacts/(?P<name>.+)/linked-deals/?$", LinkedDealsView.as_view(), name="contact-linked-deals"),
    *router.urls,
]
