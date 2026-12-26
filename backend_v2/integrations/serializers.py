"""Serializers for the integrations resources."""

from django.conf import settings
from django.db import transaction

from core.serializers import DocumentSerializer, WriteOnlySecretsMixin, duplicate_name_error

from . import facebook, twilio_account
from .models import (
    CRMExotelSettings,
    CRMTelephonyAgent,
    CRMTwilioSettings,
    FacebookLeadForm,
    FacebookPage,
    FailedLeadSyncLog,
    LeadSyncSource,
    WhatsAppMessage,
)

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

    def update(self, instance, validated_data):
        """With Twilio on and an account named, the account is checked before anything is
        stored and set up after it (PE-78); else the values are only stored."""
        validated_data = self._secrets_checked(validated_data, instance.pk)
        previous = instance.account_sid
        account_sid = validated_data.get("account_sid", previous)
        if not settings.ENABLE_TWILIO or not account_sid:
            return super().update(instance, validated_data)

        token = validated_data.get("auth_token") or instance.get_password("auth_token")
        twilio_account.check_account(CRMTwilioSettings(account_sid=account_sid, auth_token=token))
        with transaction.atomic():
            row = super().update(instance, validated_data)
            twilio_account.set_up_account(row, new_account=account_sid != previous, user=self.user)
        return row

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


class FacebookPageSerializer(DocumentSerializer):
    class Meta:
        model = FacebookPage
        fields = (*DOCUMENT_FIELDS, "id", "page_name", "category", "account_id")


FACEBOOK_LEAD_FORM_FIELDS = (*DOCUMENT_FIELDS, "id", "form_name", "page")


class FacebookLeadFormSerializer(DocumentSerializer):
    CHILD_TABLES = {"questions": ("integrations.FacebookLeadFormQuestion", "parent_form")}

    class Meta:
        model = FacebookLeadForm
        fields = (*FACEBOOK_LEAD_FORM_FIELDS, "questions")


class LeadSyncSourceSerializer(WriteOnlySecretsMixin, DocumentSerializer):
    """PE-69: `access_token` is stored when sent, however long, and never answered."""

    WRITE_ONLY_SECRETS = {"access_token": "Access Token"}

    def get_fields(self):
        fields = super().get_fields()
        # The model's own check answers, with upstream's sentences (PE-72).
        fields["facebook_lead_form"].validators = []
        return fields

    def create(self, validated_data):
        """A new source with a token stores the pages and forms the token can see first
        (PE-77). What would refuse the source is asked before Facebook is."""
        validated_data = self._secrets_checked(validated_data, validated_data.get("name"))
        token = validated_data.get("access_token")
        row = LeadSyncSource(**validated_data)
        if not token or row.type != "Facebook" or not facebook.sync_enabled():
            return super().create(validated_data)

        taken = duplicate_name_error(LeadSyncSource, validated_data)
        if taken is not None:
            raise taken
        row.check_form()
        pages = facebook.find_pages(token)
        with transaction.atomic():
            facebook.store_pages(pages, user=self.user)
            return super().create(validated_data)

    class Meta:
        model = LeadSyncSource
        fields = (
            *DOCUMENT_FIELDS,
            "type",
            "enabled",
            "last_synced_at",
            "background_sync_frequency",
            "facebook_page",
            "facebook_lead_form",
        )


class FailedLeadSyncLogSerializer(DocumentSerializer):
    class Meta:
        model = FailedLeadSyncLog
        fields = (*DOCUMENT_FIELDS, "type", "lead_data", "traceback", "source")


class WhatsAppMessageSerializer(DocumentSerializer):
    class Meta:
        model = WhatsAppMessage
        fields = (
            *DOCUMENT_FIELDS,
            "type",
            "from",
            "to",
            "message",
            "content_type",
            "message_type",
            "attach",
            "status",
            "message_id",
            "is_reply",
            "reply_to_message_id",
            "template",
            "use_template",
            "template_parameters",
            "template_header_parameters",
            "reference_doctype",
            "reference_name",
        )
