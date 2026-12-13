"""Serializers for the configuration resources."""

import json

from core.exceptions import ValidationError
from core.serializers import DocumentSerializer, WriteOnlySecretsMixin, check_secret_length

from .layouts import validated_layout_text
from .models import (
    SYSDEFAULT_FIELDS,
    VIEW_JSON_FIELDS,
    Country,
    CRMFieldsLayout,
    CRMFormScript,
    CRMGlobalSettings,
    CRMViewSettings,
    Currency,
    EmailAccount,
    FCRMSettings,
    Language,
    SystemSettings,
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


class SystemSettingsSerializer(DocumentSerializer):
    class Meta:
        model = SystemSettings
        fields = (*DOCUMENT_FIELDS, *SYSDEFAULT_FIELDS)


class CountrySerializer(DocumentSerializer):
    class Meta:
        model = Country
        fields = (
            *DOCUMENT_FIELDS,
            "country_name",
            "date_format",
            "time_format",
            "time_zones",
            "code",
        )


class LanguageSerializer(DocumentSerializer):
    class Meta:
        model = Language
        fields = (
            *DOCUMENT_FIELDS,
            "language_code",
            "language_name",
            "flag",
            "based_on",
            "enabled",
        )


class CurrencySerializer(DocumentSerializer):
    class Meta:
        model = Currency
        fields = (
            *DOCUMENT_FIELDS,
            "currency_name",
            "enabled",
            "fraction",
            "fraction_units",
            "smallest_currency_fraction_value",
            "symbol",
            "number_format",
            "symbol_on_right",
        )


FCRM_SETTINGS_FIELDS = (
    "brand_name",
    "brand_logo",
    "favicon",
    "enable_forecasting",
    "enable_sales_hierarchy",
    "currency",
    "service_provider",
    "access_key",
    "auto_update_expected_deal_value",
    "update_timestamp_on_new_communication",
    "auto_mark_replied_on_response",
    "auto_reopen_on_new_communication",
    "crm_timeline_timestamp_format",
    "crm_timeline_sort_order",
    "persona_captured",
)


class FCRMSettingsSerializer(DocumentSerializer):
    CHILD_TABLES = {"dropdown_items": ("configuration.CRMDropdownItem", "parent_settings")}

    class Meta:
        model = FCRMSettings
        fields = (*DOCUMENT_FIELDS, *FCRM_SETTINGS_FIELDS, "dropdown_items")


class EmailAccountSerializer(WriteOnlySecretsMixin, DocumentSerializer):
    """PE-30: a non-empty `password` or `api_secret` sent on create or PATCH is stored."""

    #: The credentials the resource takes in but never shows, with upstream's labels.
    WRITE_ONLY_SECRETS = {"password": "Password", "api_secret": "API Secret"}
    #: Upstream's Password fieldtype is varchar 140.
    SECRET_MAX_LENGTH = 140

    def secrets_owner_name(self, validated_data):
        return validated_data.get("email_account_name") or ""

    class Meta:
        model = EmailAccount
        fields = (
            *DOCUMENT_FIELDS,
            "email_account_name",
            "email_id",
            "service",
            "enable_incoming",
            "enable_outgoing",
            "default_incoming",
            "default_outgoing",
            "email_sync_option",
            "initial_sync_count",
            "create_contact",
            "track_email_status",
            "use_tls",
            "use_imap",
            "smtp_server",
            "smtp_port",
            "email_server",
            "password",
            "no_smtp_authentication",
            "add_signature",
            "signature",
            "api_key",
            "api_secret",
            "frappe_mail_site",
            "append_to",
            "domain",
            "login_id",
            "login_id_is_different",
            "awaiting_password",
            "ascii_encode_password",
            "use_ssl",
            "use_ssl_for_outgoing",
            "use_starttls",
            "validate_ssl_certificate",
            "incoming_port",
            "always_use_account_email_id_as_sender",
        )


def check_account_secret_length(account_name, fieldname, value) -> None:
    """The resource's check, for `email-accounts/setup/` (A-90 item 13, Codex R-12)."""
    check_secret_length(
        f"Email Account {account_name}",
        EmailAccountSerializer.WRITE_ONLY_SECRETS[fieldname],
        value,
        EmailAccountSerializer.SECRET_MAX_LENGTH,
    )


class CRMFieldsLayoutSerializer(DocumentSerializer):
    class Meta:
        model = CRMFieldsLayout
        fields = (*DOCUMENT_FIELDS, "dt", "type", "layout")

    def validate(self, attrs):
        """Valid JSON whose field lists sit in columns and hold the doctype's fieldnames
        only (PE-12c, PE-18; A-90 item 1)."""
        attrs = super().validate(attrs)
        if "layout" in attrs:
            from configuration.fields_layout import doctype_fieldnames

            dt = attrs.get("dt", getattr(self.instance, "dt", None))
            attrs["layout"] = validated_layout_text(attrs["layout"], doctype_fieldnames(dt) if dt else None)
        return attrs

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if "layout" in data:
            data["layout"] = present_layout(data.get("dt"), data["layout"], self.user)
        return data


class CRMFormScriptSerializer(DocumentSerializer):
    class Meta:
        model = CRMFormScript
        fields = (*DOCUMENT_FIELDS, "dt", "view", "script", "enabled", "is_standard")


class CRMGlobalSettingsSerializer(DocumentSerializer):
    class Meta:
        model = CRMGlobalSettings
        fields = (*DOCUMENT_FIELDS, "dt", "type", "json")

    def to_representation(self, instance):
        from configuration.quick_filters import readable_json

        data = super().to_representation(instance)
        if "json" in data:
            data["json"] = readable_json(data.get("dt"), data.get("type"), data["json"], self.user)
        return data


def present_layout(dt, text, user):
    """A stored layout filtered to what the caller may read (A-90 item 1)."""
    from configuration.fields_layout import readable_fieldnames
    from configuration.layouts import readable_layout_text

    names = readable_fieldnames(dt, user) if dt else None
    return readable_layout_text(text, names or set())


VIEW_SETTINGS_FIELDS = (
    "dt",
    "user",
    "label",
    "type",
    "columns",
    "rows",
    "filters",
    "order_by",
    "group_by_field",
    "column_field",
    "kanban_columns",
    "kanban_fields",
    "title_field",
    "route_name",
    "icon",
    "pinned",
    "public",
    "load_default_columns",
    "is_standard",
    "is_default",
)


def json_text(value, label: str) -> str:
    """A JSON column's text as written; 417 "<Label> must be valid JSON" when it does
    not parse (PE-12d). Blank stays blank."""
    if value in (None, ""):
        return ""
    try:
        json.loads(value)
    except (TypeError, ValueError, RecursionError):
        raise ValidationError(f"{label} must be valid JSON") from None
    return value


class CRMViewSettingsSerializer(DocumentSerializer):
    class Meta:
        model = CRMViewSettings
        fields = (*DOCUMENT_FIELDS, *VIEW_SETTINGS_FIELDS)

    def validate(self, attrs):
        for fieldname, label in VIEW_JSON_FIELDS.items():
            if fieldname in attrs:
                attrs[fieldname] = json_text(attrs[fieldname], label)
        return super().validate(attrs)

    def create(self, validated_data):
        """A view created on the resource belongs to the caller (PE-19); `user` is
        read-only, and `save(user=...)` names the actor, not this field."""
        validated_data["user"] = self.user
        return super().create(validated_data)
