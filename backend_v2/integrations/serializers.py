"""Serializers for the integrations resources."""

from core.serializers import DocumentSerializer, WriteOnlySecretsMixin

from .models import CRMExotelSettings, CRMTelephonyAgent, CRMTwilioSettings

DOCUMENT_FIELDS = (
    "name",
    "owner",
    "modified_by",
    "creation",
    "modified",
    "idx",
    "docstatus",
    "_assign",
    "_liked_by",
    "_comments",
    "_user_tags",
)


class CRMTwilioSettingsSerializer(WriteOnlySecretsMixin, DocumentSerializer):
    """PE-69: `auth_token` and `api_secret` are stored when sent and never answered."""

    WRITE_ONLY_SECRETS = {"auth_token": "Auth Token", "api_secret": "API Secret"}
    SECRET_MAX_LENGTH = 140

    class Meta:
        model = CRMTwilioSettings
        fields = (
            *DOCUMENT_FIELDS,
            "enabled",
            "account_sid",
            "api_key",
            "twiml_sid",
            "app_name",
            "twilio_apps",
            "record_calls",
        )


class CRMExotelSettingsSerializer(WriteOnlySecretsMixin, DocumentSerializer):
    """PE-69: `api_token` is stored when sent and never answered."""

    WRITE_ONLY_SECRETS = {"api_token": "API Token"}
    SECRET_MAX_LENGTH = 140

    class Meta:
        model = CRMExotelSettings
        fields = (
            *DOCUMENT_FIELDS,
            "enabled",
            "account_sid",
            "api_key",
            "subdomain",
            "webhook_verify_token",
            "record_call",
        )


TELEPHONY_AGENT_FIELDS = (
    *DOCUMENT_FIELDS,
    "user",
    "user_name",
    "mobile_no",
    "exotel_number",
    "twilio_number",
    "default_medium",
    "call_receiving_device",
)


class CRMTelephonyAgentSerializer(DocumentSerializer):
    CHILD_TABLES = {"phone_nos": ("integrations.CRMTelephonyPhone", "parent_agent")}

    class Meta:
        model = CRMTelephonyAgent
        fields = (*TELEPHONY_AGENT_FIELDS, "phone_nos")
