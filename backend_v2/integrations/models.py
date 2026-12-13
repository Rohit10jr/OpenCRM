"""INTEGRATIONS' documents (specs/INTEGRATIONS.md §3): the phone providers' settings, the
telephony agents (old `backend/crm_app/models/telephony.py:261-380`), the Facebook lead sync
and WhatsApp messages."""

from django.db import models, transaction

from core.exceptions import UniqueValidationError, throw
from core.fields import EncryptedCharField, EncryptedTextField
from core.models import BaseDocument, SingletonDocument
from core.naming import FieldValue, Hash, Prompt
from core.translate import _

CALLING_MEDIUMS = ("Twilio", "Exotel")
RECEIVING_DEVICES = ("Computer", "Phone")
#: Each has its own scheduled job (`integrations/tasks.py`).
SYNC_FREQUENCIES = (
    "Every 5 Minutes", "Every 10 Minutes", "Every 15 Minutes", "Hourly", "Daily", "Monthly",
)
SYNC_LOG_TYPES = ("Duplicate", "Failure", "Synced")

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


# -- Facebook lead sync (int-5; old `backend/crm_app/models/lead_syncing.py`) -----------------


class FacebookPage(BaseDocument):
    """A page a source's token can see, named by Facebook's id. Managers only. Its own token is
    written by the fetch alone (PE-77), encrypted (UPSTREAM_BUGS #28) and never served."""

    DOCTYPE = "Facebook Page"
    NAME_STRATEGY = FieldValue("id", label="ID")
    SENSITIVE_FIELDS = ("access_token",)

    id = models.CharField("ID", max_length=140, blank=True, default="")
    page_name = models.CharField(max_length=280, blank=True, default="")
    category = models.CharField(max_length=140, blank=True, default="")
    account_id = models.CharField(max_length=140, blank=True, default="")
    access_token = EncryptedTextField(blank=True, default="")

    class Meta(BaseDocument.Meta):
        ordering = ["name"]


class FacebookLeadForm(BaseDocument):
    """A page's lead form, named by Facebook's id, and which lead field each of its questions
    fills. Managers only."""

    DOCTYPE = "Facebook Lead Form"
    NAME_STRATEGY = FieldValue("id", label="ID")

    id = models.CharField("ID", max_length=140, blank=True, default="")
    form_name = models.CharField(max_length=280, blank=True, default="")
    page = models.ForeignKey(
        FacebookPage, on_delete=models.CASCADE, null=True, blank=True, related_name="forms"
    )

    class Meta(BaseDocument.Meta):
        ordering = ["name"]


class FacebookLeadFormQuestion(BaseDocument):
    """A row of Facebook Lead Form's `questions`; read and written inline only. `label` and
    `key` are text: Facebook makes both from the question as it was asked, however long."""

    DOCTYPE = "Facebook Lead Form Question"
    NAME_STRATEGY = Hash(10)
    IS_CHILD_TABLE = True
    CHILD_FIELDS = (
        "name", "owner", "modified_by", "creation", "modified", "idx", "docstatus",
        "_assign", "_liked_by", "_comments", "_user_tags",
        "parent_form", "parenttype", "parentfield",
        "label", "key", "type", "id", "mapped_to_crm_field",
    )

    parent_form = models.ForeignKey(
        FacebookLeadForm, on_delete=models.CASCADE, related_name="questions"
    )
    parenttype = models.CharField(max_length=140, default="Facebook Lead Form")
    parentfield = models.CharField(max_length=140, default="questions")
    label = models.TextField(blank=True, default="")
    key = models.TextField(blank=True, default="")
    type = models.CharField(max_length=140, blank=True, default="")
    id = models.CharField("ID", max_length=140, blank=True, default="")
    mapped_to_crm_field = models.CharField(max_length=140, blank=True, default="")

    class Meta(BaseDocument.Meta):
        ordering = ["idx", "name"]


class LeadSyncSource(BaseDocument):
    """Where leads come from and how often, named by the manager. Managers only; `access_token`
    is stored encrypted when sent and never served (PE-69). `last_synced_at` is where the next
    sync starts from."""

    DOCTYPE = "Lead Sync Source"
    NAME_STRATEGY = Prompt()
    SENSITIVE_FIELDS = ("access_token",)

    type = models.CharField(max_length=20, choices=_choices(("Facebook",)), default="Facebook")
    enabled = models.BooleanField(default=False)
    access_token = EncryptedTextField(blank=True, default="")
    last_synced_at = models.DateTimeField(null=True, blank=True)
    background_sync_frequency = models.CharField(
        max_length=20, choices=_choices(SYNC_FREQUENCIES), blank=True, default="Hourly"
    )
    facebook_page = models.ForeignKey(
        FacebookPage, on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )
    #: One source per form, enabled or not (PE-72).
    facebook_lead_form = models.OneToOneField(
        FacebookLeadForm, on_delete=models.SET_NULL, null=True, blank=True,
        related_name="sync_source",
    )

    class Meta(BaseDocument.Meta):
        ordering = ["name"]

    def check_form(self):
        """PE-72: upstream's check between two enabled sources first
        (`lead_sync_source.py:33-49`), then the field's own uniqueness."""
        if not self.facebook_lead_form_id:
            return
        others = LeadSyncSource.objects.filter(
            facebook_lead_form_id=self.facebook_lead_form_id
        ).exclude(pk=self.pk)
        if self.enabled and others.filter(enabled=True).exists():
            throw(_("A lead sync source is already enabled for this Facebook Lead Form!"))
        if others.exists():
            raise UniqueValidationError(_("{0} must be unique").format("Facebook Lead Form"))

    def save(self, *args, user, **kwargs):
        self.check_form()
        return super().save(*args, user=user, **kwargs)


class FailedLeadSyncLog(BaseDocument):
    """A lead that was not created, with what Facebook sent: a person's details, so managers
    only."""

    DOCTYPE = "Failed Lead Sync Log"
    NAME_STRATEGY = Hash(10)

    type = models.CharField(
        max_length=20, choices=_choices(SYNC_LOG_TYPES), blank=True, default="Failure"
    )
    lead_data = models.TextField(blank=True, default="")
    traceback = models.TextField(blank=True, default="")
    source = models.ForeignKey(
        LeadSyncSource, on_delete=models.CASCADE, null=True, blank=True, related_name="failures"
    )

    class Meta(BaseDocument.Meta):
        ordering = ["-creation"]


# -- WhatsApp (int-7; old `backend/crm_app/models/whatsapp.py`) --------------------------------


class WhatsAppMessage(BaseDocument):
    """One message of a conversation, on the lead or deal it belongs to. It follows that record:
    its readers read it, its writers write it (`activities.permissions`, the deferring rule).
    Nothing sends one: there is no provider, so a message written here is stored and shown, and
    `message_id` and `status`, which a provider fills, stay empty. `from` and `to` are Python
    keywords, installed below."""

    DOCTYPE = "WhatsApp Message"
    NAME_STRATEGY = Hash(10)
    DYNAMIC_LINK_FIELDS = (("reference_doctype", "reference_name"),)

    type = models.CharField(
        max_length=20, choices=_choices(("Outgoing", "Incoming")), default="Outgoing"
    )
    message = models.TextField(blank=True, default="")
    #: `text`, `image`, `document`, `reaction`, ...; a reaction shows on the message it is to.
    content_type = models.CharField(max_length=40, blank=True, default="text")
    message_type = models.CharField(
        max_length=20, choices=_choices(("Manual", "Template", "Automated")), blank=True,
        default="Manual",
    )
    attach = models.TextField(blank=True, default="")
    status = models.CharField(
        max_length=20, choices=_choices(("Queued", "Sent", "Delivered", "Read", "Failed")),
        blank=True, default="",
    )
    message_id = models.CharField(max_length=140, blank=True, default="", db_index=True)
    is_reply = models.BooleanField(default=False)
    #: The original's `message_id`, or its name when it has none (PE-85).
    reply_to_message_id = models.CharField(max_length=140, blank=True, default="")
    template = models.CharField(max_length=140, blank=True, default="")
    use_template = models.BooleanField(default=False)
    template_parameters = models.TextField(blank=True, default="")
    template_header_parameters = models.TextField(blank=True, default="")
    reference_doctype = models.CharField(max_length=140, blank=True, default="", db_index=True)
    reference_name = models.CharField(max_length=140, blank=True, default="", db_index=True)

    class Meta(BaseDocument.Meta):
        ordering = ["creation"]
        indexes = [
            models.Index(fields=["reference_doctype", "reference_name"], name="whatsapp_reference_idx"),
        ]

    def save(self, *args, user, **kwargs):
        """A new message finds its record, then tells the open screens and, when somebody wrote
        in, the record's assignees; a change to one does neither."""
        from .whatsapp import announce, notify_assignees, resolve_reference

        if not self._state.adding:
            return super().save(*args, user=user, **kwargs)
        resolve_reference(self)
        with transaction.atomic():
            result = super().save(*args, user=user, **kwargs)
            notify_assignees(self, user=user)
            transaction.on_commit(lambda: announce(self))
        return result


WhatsAppMessage.add_to_class("from", models.CharField("From", max_length=140, blank=True, default=""))
WhatsAppMessage.add_to_class("to", models.CharField("To", max_length=140, blank=True, default=""))
