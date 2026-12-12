"""INTEGRATIONS' routes (specs/INTEGRATIONS.md §5)."""

from django.urls import re_path

from core.routers import DocumentRouter, SingletonRouter

from .views import (
    CallIntegrationsView,
    CRMExotelSettingsViewSet,
    CRMTelephonyAgentViewSet,
    CRMTwilioSettingsViewSet,
    DefaultMediumView,
    ExotelEnabledView,
    TwilioEnabledView,
)

urlpatterns = [
    re_path(r"^telephony/integrations/?$", CallIntegrationsView.as_view(), name="telephony-integrations"),
    re_path(r"^telephony/default-medium/?$", DefaultMediumView.as_view(), name="telephony-default-medium"),
    re_path(r"^telephony/twilio/enabled/?$", TwilioEnabledView.as_view(), name="telephony-twilio-enabled"),
    re_path(r"^telephony/exotel/enabled/?$", ExotelEnabledView.as_view(), name="telephony-exotel-enabled"),
]

singleton_router = SingletonRouter()
singleton_router.register("twilio-settings", CRMTwilioSettingsViewSet, basename="twilio-settings")
singleton_router.register("exotel-settings", CRMExotelSettingsViewSet, basename="exotel-settings")
urlpatterns += singleton_router.urls

router = DocumentRouter()
router.register("telephony-agents", CRMTelephonyAgentViewSet, basename="telephony-agent")
urlpatterns += router.urls
