"""INTEGRATIONS' documents (specs/INTEGRATIONS.md §3): the phone providers' settings and the
telephony agents (old `backend/crm_app/models/telephony.py:261-380`)."""

from django.db import models, transaction

from core.exceptions import throw
from core.fields import EncryptedCharField
from core.models import BaseDocument, SingletonDocument
from core.naming import FieldValue, Hash
from core.translate import _

CALLING_MEDIUMS = ("Twilio", "Exotel")
RECEIVING_DEVICES = ("Computer", "Phone")

#: Fernet's ciphertext, with its prefix, of 140 four-byte characters (PE-30, PE-69).
SECRET_COLUMN_LENGTH = 851


def _choices(values):
    return [(value, value) for value in values]


class CRMTwilioSettings(SingletonDocument):
    """The Twilio account. Managers only, reads included. `api_secret` and `auth_token` are
    encrypted and never served; `api_key` and `twiml_sid` are restricted to the managers."""

    DOCTYPE = "CRM Twilio Settings"
    #: Which manager changed the account, and when; never the two secrets.
    TRACKED_FIELDS = ("enabled", "account_sid", "api_key", "twiml_sid", "app_name")
    SENSITIVE_FIELDS = ("api_secret", "auth_token")
    RESTRICTED_FIELDS = ("api_key", "twiml_sid")

    enabled = models.BooleanField(default=False)
    account_sid = models.CharField(max_length=280, blank=True, default="")
    api_key = models.CharField(max_length=280, blank=True, default="")
    api_secret = EncryptedCharField(max_length=SECRET_COLUMN_LENGTH, blank=True, default="")
    auth_token = EncryptedCharField(max_length=SECRET_COLUMN_LENGTH, blank=True, default="")
    twiml_sid = models.CharField(max_length=280, blank=True, default="")
    app_name = models.CharField(max_length=140, blank=True, default="")
    #: Every application's name, comma-separated: text, since an account may hold a thousand.
    twilio_apps = models.TextField(blank=True, default="")
    record_calls = models.BooleanField(default=False)

    class Meta(SingletonDocument.Meta):
        verbose_name = "CRM Twilio Settings"


class CRMExotelSettings(SingletonDocument):
    """The Exotel account. Managers only, reads included. `api_token` is encrypted and never
    served; the other credentials are restricted to the managers, who read them back on the
    settings screen."""

    DOCTYPE = "CRM Exotel Settings"
    SENSITIVE_FIELDS = ("api_token",)
    RESTRICTED_FIELDS = ("webhook_verify_token", "api_key", "account_sid")

    enabled = models.BooleanField(default=False)
    account_sid = models.CharField(max_length=280, blank=True, default="")
    api_key = models.CharField(max_length=280, blank=True, default="")
    api_token = EncryptedCharField(max_length=SECRET_COLUMN_LENGTH, blank=True, default="")
    subdomain = models.CharField(max_length=140, blank=True, default="")
    webhook_verify_token = models.CharField(max_length=280, blank=True, default="")
    record_call = models.BooleanField(default=False)

    class Meta(SingletonDocument.Meta):
        verbose_name = "CRM Exotel Settings"


class CRMTelephonyAgent(BaseDocument):
    """One user's numbers, default provider and receiving device, named by the user. Its
    `mobile_no`, the number calls ring, is its phone table's primary row (PE-92)."""

    DOCTYPE = "CRM Telephony Agent"
    NAME_STRATEGY = FieldValue("user", label="User")
    FETCH_FROM = {"user_name": ("user", "full_name")}

    user = models.OneToOneField(
        "accounts.User", on_delete=models.CASCADE, related_name="telephony_agent"
    )
    user_name = models.CharField(max_length=280, blank=True, default="")
    mobile_no = models.CharField(max_length=140, blank=True, default="")
    exotel_number = models.CharField(max_length=140, blank=True, default="")
    twilio_number = models.CharField(max_length=140, blank=True, default="")
    default_medium = models.CharField(
        max_length=20, choices=_choices(CALLING_MEDIUMS), blank=True, default=""
    )
    call_receiving_device = models.CharField(
        max_length=20, choices=_choices(RECEIVING_DEVICES), default="Computer"
    )

    class Meta(BaseDocument.Meta):
        ordering = ["name"]

    def save(self, *args, user, **kwargs):
        with transaction.atomic():
            if self._state.adding:
                result = super().save(*args, user=user, **kwargs)
                if self.mobile_no:
                    self._add_primary_number(user=user)
                return result
            self._keep_numbers_in_step(user=user)
            return super().save(*args, user=user, **kwargs)

    def _add_primary_number(self, *, user):
        last = self.phone_nos.order_by("-idx").values_list("idx", flat=True).first() or 0
        CRMTelephonyPhone(
            parent_agent=self, number=self.mobile_no, is_primary=True, idx=last + 1
        ).save(user=user)

    def _keep_numbers_in_step(self, *, user):
        """Upstream's `validate` (`crm_telephony_agent.py:33-80`): a changed `mobile_no` joins
        the table as its primary row and the old number leaves it; then `mobile_no` is the
        primary row's number, and only one row may be primary."""
        old_number = type(self).objects.filter(pk=self.pk).values_list("mobile_no", flat=True).first()
        if self.mobile_no != old_number:
            if self.mobile_no and not self.phone_nos.filter(number=self.mobile_no).exists():
                self._add_primary_number(user=user)
            replaced = self.phone_nos.filter(number=old_number).order_by("idx").first()
            if replaced is not None:
                replaced.delete()
                for idx, row in enumerate(self.phone_nos.order_by("idx"), start=1):
                    if row.idx != idx:
                        self.phone_nos.filter(pk=row.pk).update(idx=idx)

        if not self.phone_nos.exists():
            if self.mobile_no:
                self._add_primary_number(user=user)
            return
        primary = list(
            self.phone_nos.filter(is_primary=True).order_by("idx").values_list("number", flat=True)
        )
        if len(primary) > 1:
            throw(
                _("Only one {0} can be set as primary.").format("<strong>Mobile No</strong>")
            )
        self.mobile_no = primary[0] if primary else ""


class CRMTelephonyPhone(BaseDocument):
    """A row of CRM Telephony Agent's `phone_nos`; read and written inline only."""

    DOCTYPE = "CRM Telephony Phone"
    NAME_STRATEGY = Hash(10)
    IS_CHILD_TABLE = True
    CHILD_FIELDS = (
        "name", "owner", "modified_by", "creation", "modified", "idx", "docstatus",
        "_assign", "_liked_by", "_comments", "_user_tags",
        "parent_agent", "parenttype", "parentfield", "number", "is_primary",
    )

    parent_agent = models.ForeignKey(
        CRMTelephonyAgent, on_delete=models.CASCADE, related_name="phone_nos"
    )
    parenttype = models.CharField(max_length=140, default="CRM Telephony Agent")
    parentfield = models.CharField(max_length=140, default="phone_nos")
    number = models.CharField("Number", max_length=140)
    is_primary = models.BooleanField("Is Primary", default=False)

    class Meta(BaseDocument.Meta):
        ordering = ["idx", "name"]
