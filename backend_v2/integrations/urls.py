"""INTEGRATIONS' routes (specs/INTEGRATIONS.md §5)."""

from django.urls import re_path

from core.routers import DocumentRouter, SingletonRouter

from .views import (
    CallIntegrationsView,
    CRMExotelSettingsViewSet,
    CRMTelephonyAgentViewSet,
    CRMTwilioSettingsViewSet,
    DefaultMediumView,
    ExotelCallsView,
    ExotelEnabledView,
    ExotelWebhookView,
    FacebookLeadFormViewSet,
    FacebookPageViewSet,
    FailedLeadSyncLogViewSet,
    LeadSyncSourceViewSet,
    TwilioAccessTokenView,
    TwilioCallStatusView,
    TwilioEnabledView,
    TwilioIncomingCallView,
    TwilioRecordingView,
    TwilioVoiceView,
    WhatsAppConversationView,
    WhatsAppEnabledView,
    WhatsAppMessageViewSet,
    WhatsAppTemplateView,
)

urlpatterns = [
    re_path(r"^telephony/integrations/?$", CallIntegrationsView.as_view(), name="telephony-integrations"),
    re_path(r"^telephony/default-medium/?$", DefaultMediumView.as_view(), name="telephony-default-medium"),
    re_path(r"^telephony/twilio/enabled/?$", TwilioEnabledView.as_view(), name="telephony-twilio-enabled"),
    re_path(r"^telephony/exotel/enabled/?$", ExotelEnabledView.as_view(), name="telephony-exotel-enabled"),
    re_path(r"^telephony/twilio/access-token/?$", TwilioAccessTokenView.as_view(), name="telephony-twilio-access-token"),
    re_path(r"^telephony/exotel/calls/?$", ExotelCallsView.as_view(), name="telephony-exotel-calls"),
    # Called by the provider, not by the frontend (REBUILD_PLAN S25 (6)).
    re_path(r"^webhooks/exotel/?$", ExotelWebhookView.as_view(), name="webhook-exotel"),
    re_path(r"^webhooks/twilio/voice/?$", TwilioVoiceView.as_view(), name="webhook-twilio-voice"),
    re_path(r"^webhooks/twilio/incoming-call/?$", TwilioIncomingCallView.as_view(), name="webhook-twilio-incoming-call"),
    re_path(r"^webhooks/twilio/recording/?$", TwilioRecordingView.as_view(), name="webhook-twilio-recording"),
    re_path(r"^webhooks/twilio/call-status/?$", TwilioCallStatusView.as_view(), name="webhook-twilio-call-status"),
    re_path(r"^whatsapp/enabled/?$", WhatsAppEnabledView.as_view(), name="whatsapp-enabled"),
    re_path(r"^whatsapp/installed/?$", WhatsAppEnabledView.as_view(), name="whatsapp-installed"),
]

# Under a lead or a deal, whose names may hold slashes: `config/urls.py` includes this module
# before `sales.urls`.
for base, doctype in (("leads", "CRM Lead"), ("deals", "CRM Deal")):
    urlpatterns += [
        re_path(
            rf"^{base}/(?P<name>.+)/whatsapp-messages/?$",
            WhatsAppConversationView.as_view(doctype=doctype),
            name=f"{base}-whatsapp-messages",
        ),
        re_path(
            rf"^{base}/(?P<name>.+)/whatsapp-template/?$",
            WhatsAppTemplateView.as_view(doctype=doctype),
            name=f"{base}-whatsapp-template",
        ),
    ]

singleton_router = SingletonRouter()
singleton_router.register("twilio-settings", CRMTwilioSettingsViewSet, basename="twilio-settings")
singleton_router.register("exotel-settings", CRMExotelSettingsViewSet, basename="exotel-settings")
urlpatterns += singleton_router.urls

router = DocumentRouter()
router.register("telephony-agents", CRMTelephonyAgentViewSet, basename="telephony-agent")
router.register("facebook-pages", FacebookPageViewSet, basename="facebook-page")
router.register("facebook-lead-forms", FacebookLeadFormViewSet, basename="facebook-lead-form")
router.register("lead-sync-sources", LeadSyncSourceViewSet, basename="lead-sync-source")
router.register("failed-lead-sync-logs", FailedLeadSyncLogViewSet, basename="failed-lead-sync-log")
router.register("whatsapp-messages", WhatsAppMessageViewSet, basename="whatsapp-message")
urlpatterns += router.urls
