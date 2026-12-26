"""The integrations' resources and actions (specs/INTEGRATIONS.md §5)."""

import json

from django.conf import settings
from django.db import transaction
from django.http import HttpResponse, HttpResponseForbidden
from rest_framework.decorators import action
from rest_framework.exceptions import ParseError
from rest_framework.parsers import BaseParser, FormParser, MultiPartParser
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from accounts.models import User
from activities.file_views import FORBIDDEN, authenticated_user
from activities.models import CRMCallLog
from activities.permissions import CommunicationRules
from activities.views import CRMCallLogViewSet
from core.access import Access
from core.exceptions import (
    DoesNotExistError,
    LinkValidationError,
    PermissionError,
    ValidationError,
    throw,
)
from core.inputs import build_payload
from core.mixins import (
    AssignedUsersMixin,
    DeleteAttachmentMixin,
    LinkSearchMixin,
    RenameMixin,
    UploadMixin,
)
from core.query import by_name
from core.renderers import Envelope
from core.roles import crm_role_list_rule, has_crm_role, is_manager, manager_list_rule
from core.translate import _
from core.views import BaseAPIView, DocumentViewSet, SingletonViewSet
from sales.serializers import CRMLeadSerializer

from . import exotel, facebook, recordings, tasks, telephony, twilio, twilio_account, whatsapp
from .serializers import (
    FACEBOOK_LEAD_FORM_FIELDS,
    TELEPHONY_AGENT_FIELDS,
    CRMExotelSettingsSerializer,
    CRMTelephonyAgentSerializer,
    CRMTwilioSettingsSerializer,
    FacebookLeadFormSerializer,
    FacebookPageSerializer,
    FailedLeadSyncLogSerializer,
    LeadSyncSourceSerializer,
    WhatsAppMessageSerializer,
)


def required_input(inputs: dict, name: str):
    """An input the old call could not run without (PE-86, PE-93): refused when its key is
    absent, taken as it is otherwise."""
    if name not in inputs:
        raise ValidationError(_("{0} is required").format(name))
    return inputs[name]


class CRMTwilioSettingsViewSet(SingletonViewSet):
    """Managers only, reads included (old `platform_docs.py:239-257`)."""

    access = Access.ruled()
    serializer_class = CRMTwilioSettingsSerializer
    #: POST for `fetch-applications/` alone; the record itself is still read and changed only.
    http_method_names = (*SingletonViewSet.http_method_names, "post")
    readable_fields = CRMTwilioSettingsSerializer.Meta.fields
    filterable_fields = sortable_fields = readable_fields
    searchable_fields = ()

    @staticmethod
    def list_rule(user):
        return manager_list_rule(user)

    @staticmethod
    def has_object_rule(user, document, ptype):
        return is_manager(user)

    @action(detail=False, methods=("post",), url_path="fetch-applications")
    def fetch_applications(self, request):
        """Upstream's document method `fetch_applications`, "Refresh Apps" (PE-78)."""
        row = self._singleton("write")
        if not settings.ENABLE_TWILIO:
            throw(_("Twilio configuration is missing"))
        with transaction.atomic():
            twilio_account.fetch_applications(row, user=request.user)
        return Response(Envelope(None, "message"))


class CRMExotelSettingsViewSet(SingletonViewSet):
    """Managers only, reads included (old `platform_docs.py:239-257`)."""

    access = Access.ruled()
    serializer_class = CRMExotelSettingsSerializer
    readable_fields = CRMExotelSettingsSerializer.Meta.fields
    filterable_fields = sortable_fields = readable_fields
    searchable_fields = ()

    @staticmethod
    def list_rule(user):
        return manager_list_rule(user)

    @staticmethod
    def has_object_rule(user, document, ptype):
        return is_manager(user)


class CRMTelephonyAgentViewSet(
    UploadMixin, DeleteAttachmentMixin, AssignedUsersMixin, RenameMixin, LinkSearchMixin, DocumentViewSet
):
    """Every CRM role reads, writes, creates and deletes, as upstream's role table (S21,
    PE-91). A rename sets `user` too (PE-31)."""

    access = Access.ruled()
    serializer_class = CRMTelephonyAgentSerializer
    readable_fields = filterable_fields = sortable_fields = TELEPHONY_AGENT_FIELDS
    searchable_fields = ()

    @staticmethod
    def list_rule(user):
        return crm_role_list_rule(user)

    @staticmethod
    def has_object_rule(user, document, ptype):
        return has_crm_role(user)

    def check_new_name(self, new_name):
        new_name = super().check_new_name(new_name)
        if not by_name(User, new_name).exists():
            raise LinkValidationError(_("Could not find {0}").format(f"User: {new_name}"))
        return new_name


class CallIntegrationsView(BaseAPIView):
    """`crm.integrations.api.is_call_integration_enabled`, for any signed-in account."""

    def get(self, request):
        return self.envelope(telephony.integrations_enabled(request.user))


class DefaultMediumView(BaseAPIView):
    """`crm.integrations.api.set_default_calling_medium`: any signed-in account, its own agent
    row only."""

    def post(self, request):
        medium = required_input(self.get_inputs(request), "medium")
        return self.envelope(telephony.set_default_calling_medium(medium, user=request.user))


class TwilioEnabledView(BaseAPIView):
    """`crm.integrations.twilio.api.is_enabled`, for any signed-in account."""

    def get(self, request):
        return self.envelope(telephony.twilio_enabled())


class ExotelEnabledView(BaseAPIView):
    """`crm.integrations.exotel.handler.is_integration_enabled`, for any signed-in account."""

    def get(self, request):
        return self.envelope(telephony.exotel_enabled())


class TwilioAccessTokenView(BaseAPIView):
    """`crm.integrations.twilio.api.generate_access_token`, for any signed-in account: its own
    identity only."""

    def post(self, request):
        return self.envelope(twilio.access_token(request.user))


class _TwilioWebhookView(BaseAPIView):
    """A request Twilio signs: guest, a form POST. Only the form's fields are the event, and
    the address is signed with its query string, so nothing is read from there."""

    authentication_classes = ()
    permission_classes = (AllowAny,)
    parser_classes = (FormParser,)
    needs_application = False

    def post(self, request):
        fields = request.data
        params = fields.dict() if hasattr(fields, "dict") else dict(fields)
        row = twilio.check_request(
            params,
            url=request.build_absolute_uri(),
            signature=request.headers.get("X-Twilio-Signature"),
            application=self.needs_application,
        )
        return self.answer(params, row)


class _TwilioCallView(_TwilioWebhookView):
    """Twilio asks what to do with a call: TwiML, as XML (PE-67)."""

    handle = None

    def answer(self, params, row):
        return HttpResponse(type(self).handle(params, row), content_type="text/xml")


class TwilioVoiceView(_TwilioCallView):
    """`crm.integrations.twilio.api.voice`: a call placed from the browser."""

    needs_application = True
    handle = staticmethod(twilio.voice)


class TwilioIncomingCallView(_TwilioCallView):
    """`crm.integrations.twilio.api.twilio_incoming_call_handler`."""

    handle = staticmethod(twilio.incoming_call)


class TwilioRecordingView(_TwilioWebhookView):
    """`crm.integrations.twilio.api.update_recording_info`."""

    def answer(self, params, row):
        return self.envelope(twilio.recording_ready(params, row))


class TwilioCallStatusView(_TwilioWebhookView):
    """`crm.integrations.twilio.api.update_call_status_info`."""

    def answer(self, params, row):
        return self.envelope(twilio.call_status_changed(params, row))


class ExotelCallsView(BaseAPIView):
    """`crm.integrations.exotel.handler.make_a_call`, for any signed-in account."""

    def post(self, request):
        inputs = self.get_inputs(request)
        return self.envelope(
            exotel.make_a_call(
                required_input(inputs, "to_number"),
                inputs.get("from_number"),
                inputs.get("caller_id"),
                user=request.user,
            )
        )


def _as_text(value):
    """A JSON value as a form would carry it: numbers came as text, `true` and `false` are those
    words, null is empty."""
    if isinstance(value, dict):
        return {name: _as_text(item) for name, item in value.items()}
    if isinstance(value, list):
        return [_as_text(item) for item in value]
    if value is None:
        return ""
    if isinstance(value, bool):
        return "true" if value else "false"
    return value


class TextJSONParser(BaseParser):
    """JSON with every value as text, a number as it was written (PE-98)."""

    media_type = "application/json"

    def parse(self, stream, media_type=None, parser_context=None):
        try:
            text = stream.read().decode("utf-8")
            return _as_text(json.loads(text, parse_int=str, parse_float=str, parse_constant=str))
        except ValueError as error:
            raise ParseError(f"JSON parse error - {error}") from None


class ExotelWebhookView(BaseAPIView):
    """`crm.integrations.exotel.handler.handle_request`, guest. Exotel reports an incoming call
    by GET, the event in the query string (its Passthru applet and its popup), and a placed
    call's progress by POST, in the body: multipart, or JSON. The key is read from the query
    string only, and checked before anything else is read. Every value stays text, as it was
    sent (PE-98)."""

    authentication_classes = ()
    permission_classes = (AllowAny,)
    parser_classes = (TextJSONParser, FormParser, MultiPartParser)

    def get(self, request):
        exotel.check_key(request.query_params.get("key"))
        return self.envelope(exotel.handle_event(request.query_params.dict()))

    def post(self, request):
        exotel.check_key(request.query_params.get("key"))
        event, body = request.query_params.dict(), request.data
        # A JSON body that is no object adds nothing, as the old dispatcher.
        if hasattr(body, "dict"):
            event.update(body.dict())
        elif isinstance(body, dict):
            event.update(body)
        return self.envelope(exotel.handle_event(event))


class FacebookPageViewSet(
    UploadMixin, DeleteAttachmentMixin, AssignedUsersMixin, LinkSearchMixin, DocumentViewSet
):
    """Managers only, as every Facebook resource (old `permissions/__init__.py:129-142`). No
    rename, as upstream (PE-24). Its token is the fetch's to write (PE-77)."""

    access = Access.ruled()
    serializer_class = FacebookPageSerializer
    readable_fields = filterable_fields = sortable_fields = FacebookPageSerializer.Meta.fields
    searchable_fields = ()

    @staticmethod
    def list_rule(user):
        return manager_list_rule(user)

    @staticmethod
    def has_object_rule(user, document, ptype):
        return is_manager(user)


class FacebookLeadFormViewSet(
    UploadMixin, DeleteAttachmentMixin, AssignedUsersMixin, RenameMixin, LinkSearchMixin, DocumentViewSet
):
    """Managers only. `questions` says which lead field each answer fills."""

    access = Access.ruled()
    serializer_class = FacebookLeadFormSerializer
    readable_fields = filterable_fields = sortable_fields = FACEBOOK_LEAD_FORM_FIELDS
    searchable_fields = ()

    @staticmethod
    def list_rule(user):
        return manager_list_rule(user)

    @staticmethod
    def has_object_rule(user, document, ptype):
        return is_manager(user)


class LeadSyncSourceViewSet(
    UploadMixin, DeleteAttachmentMixin, AssignedUsersMixin, RenameMixin, LinkSearchMixin, DocumentViewSet
):
    """Managers only. One source per form (PE-72); a new one fetches its pages (PE-77)."""

    access = Access.ruled()
    serializer_class = LeadSyncSourceSerializer
    readable_fields = filterable_fields = sortable_fields = LeadSyncSourceSerializer.Meta.fields
    searchable_fields = ()

    @staticmethod
    def list_rule(user):
        return manager_list_rule(user)

    @staticmethod
    def has_object_rule(user, document, ptype):
        return is_manager(user)

    @action(detail=True, methods=("post",), url_path="sync")
    def sync(self, request, *args, **kwargs):
        """Upstream's document method `sync_leads`, "Sync Now" (PE-76): always queued, and not
        asked whether the source is enabled."""
        source = self._object_by_name("write")
        facebook.check_switch()
        facebook.require_form(source)
        tasks.sync_lead_source.delay(source.pk, request.user.name)
        return Response(Envelope(None, "message"))


class FailedLeadSyncLogViewSet(
    UploadMixin, DeleteAttachmentMixin, AssignedUsersMixin, RenameMixin, LinkSearchMixin, DocumentViewSet
):
    """Managers only: `lead_data` holds a person's details."""

    access = Access.ruled()
    serializer_class = FailedLeadSyncLogSerializer
    readable_fields = filterable_fields = sortable_fields = FailedLeadSyncLogSerializer.Meta.fields
    searchable_fields = ()

    @staticmethod
    def list_rule(user):
        return manager_list_rule(user)

    @staticmethod
    def has_object_rule(user, document, ptype):
        return is_manager(user)

    @action(detail=True, methods=("post",), url_path="retry")
    def retry(self, request, *args, **kwargs):
        """Upstream's document method `retry_sync`, "Retry Sync" (PE-76): answers the lead."""
        log = self._object_by_name("write")
        facebook.check_switch()
        lead = facebook.retry_lead(log, user=request.user)
        serializer = CRMLeadSerializer(lead, context={"user": request.user})
        return Response(Envelope(serializer.data, "message"))


WHATSAPP_MESSAGE_FIELDS = WhatsAppMessageSerializer.Meta.fields


class WhatsAppMessageViewSet(
    UploadMixin, DeleteAttachmentMixin, AssignedUsersMixin, LinkSearchMixin, DocumentViewSet
):
    """A message follows its record (`CommunicationRules`; old `permissions/attachments.py`):
    read with the record's read; written, created and deleted with its write. No CRM role is
    asked first, and one that names no record is open, as `backend/`. A PATCH that moves it is
    checked again at the destination. No rename, as upstream (PE-24)."""

    access = Access.ruled()
    serializer_class = WhatsAppMessageSerializer
    readable_fields = filterable_fields = sortable_fields = WHATSAPP_MESSAGE_FIELDS
    searchable_fields = ()
    reference_fields = ("reference_doctype", "reference_name")

    @staticmethod
    def list_rule(user):
        return CommunicationRules.list_rule(user)

    @staticmethod
    def has_object_rule(user, document, ptype):
        return CommunicationRules.has_object_rule(user, document, ptype)

    @action(detail=True, methods=("post",), url_path="react")
    def react(self, request, *args, **kwargs):
        """`crm.api.whatsapp.react_on_whatsapp_message`: answers the reaction's name."""
        emoji = required_input(build_payload(request), "emoji")
        name = self.kwargs[self.lookup_url_kwarg or self.lookup_field]
        return Response(Envelope(whatsapp.react(name, user=request.user, emoji=emoji), "message"))


class WhatsAppEnabledView(BaseAPIView):
    """`crm.api.whatsapp.is_whatsapp_enabled` and `is_whatsapp_installed`, for any signed-in
    account: the switch, for both."""

    def get(self, request):
        return self.envelope(settings.ENABLE_WHATSAPP)


class WhatsAppConversationView(BaseAPIView):
    """`crm.api.whatsapp.get_whatsapp_messages` and `create_whatsapp_message` on a lead or a deal
    (PE-88)."""

    doctype = None

    def get(self, request, name):
        return self.envelope(whatsapp.conversation(self.doctype, name, user=request.user))

    def post(self, request, name):
        inputs = self.get_inputs(request)
        sent = {
            field: inputs[field]
            for field in ("message", "to", "attach", "reply_to", "content_type")
            if field in inputs
        }
        return self.envelope(whatsapp.create_message(self.doctype, name, user=request.user, **sent))


class WhatsAppTemplateView(BaseAPIView):
    """`crm.api.whatsapp.send_whatsapp_template` on a lead or a deal (PE-88)."""

    doctype = None

    def post(self, request, name):
        inputs = self.get_inputs(request)
        return self.envelope(
            whatsapp.create_template_message(
                self.doctype, name, user=request.user,
                template=required_input(inputs, "template"), to=required_input(inputs, "to"),
            )
        )


class CallRecordingView(BaseAPIView):
    """Upstream's `crm.integrations.api.get_recording_url` (PE-82), outside `/api/v1/`
    (`integrations/file_urls.py`). The caller is found as a private file finds them, by header or
    by cookie, then asked the call log's own read rule."""

    authentication_classes = ()
    permission_classes = (AllowAny,)

    def perform_content_negotiation(self, request, force=False):
        """A player accepts sound, not JSON; a refusal is JSON all the same."""
        return super().perform_content_negotiation(request, force=True)

    def get(self, request, name):
        user = authenticated_user(request._request)
        if user is None:
            return HttpResponseForbidden(FORBIDDEN)
        log = by_name(CRMCallLog, name).first()
        if log is None:
            raise DoesNotExistError(_("Call log not found"))
        if CRMCallLogViewSet.has_object_rule(user, log, "read") is False:
            raise PermissionError(
                _("No permission for {0} {1}").format(log.DOCTYPE, name), title=_("Not Permitted")
            )
        return recordings.recording_response(log, range_header=request.headers.get("Range"))
