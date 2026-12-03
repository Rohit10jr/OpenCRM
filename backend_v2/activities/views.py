"""ACTIVITIES' resources (specs/ACTIVITIES.md §5)."""

from django.db import transaction
from rest_framework.decorators import action
from rest_framework.response import Response

from configuration.export_fields import export_field_info_for
from configuration.mixins import ListViewMixin
from core.access import Access
from core.delete import check_dynamic_links, check_static_links
from core.exceptions import DoesNotExistError, PermissionError as APIPermissionError
from core.inputs import build_payload
from core.mixins import (
    AssignedUsersMixin,
    BulkDeleteMixin,
    BulkUpdateMixin,
    DeleteAttachmentMixin,
    LinkedDocumentsMixin,
    LinkSearchMixin,
    ListExportMixin,
    RenameMixin,
    ToggleLikeMixin,
    UploadMixin,
)
from core.query import by_name
from core.renderers import Envelope
from core.roles import crm_role_list_rule, has_crm_role
from core.translate import _
from core.views import BaseAPIView, DocumentViewSet

from . import call_logs, files, mail, phone
from .email_templates import render_email_template
from .list_views import CallLogListView, EmailTemplateListView, NoteListView, TaskListView
from .assignment_rules import duplicate_rule, rules_summary
from .models import CRMCallLog, CRMTask, FCRMNote
from .permissions import AssignmentRuleRules,CommentRules, CommunicationRules, EmailTemplateRules, FileRules, TagRules
from .serializers import (
    ASSIGNMENT_RULE_FIELDS,
    AssignmentRuleSerializer,
    CALL_LOG_FIELDS,
    COMMENT_FIELDS,
    COMMUNICATION_FIELDS,
    DOCUMENT_FIELDS,
    EMAIL_TEMPLATE_FIELDS,
    FILE_FIELDS,
    NOTE_FIELDS,
    TASK_FIELDS,
    CRMCallLogSerializer,
    CRMTaskSerializer,
    CommentSerializer,
    CommunicationSerializer,
    EmailTemplateSerializer,
    FCRMNoteSerializer,
    FileSerializer,
    TagSerializer,
)


class CRMTaskViewSet(
    UploadMixin,
    DeleteAttachmentMixin,
    AssignedUsersMixin,
    ToggleLikeMixin,
    ListViewMixin, BulkDeleteMixin, BulkUpdateMixin, LinkedDocumentsMixin,
    LinkSearchMixin, ListExportMixin, DocumentViewSet,
):
    """Tasks (act-1): a CRM role (PE-55), whatever lead or deal a task names: a task never
    follows its parent (upstream's role table, `crm_task.json:99-134`; `backend/` has no rule).
    No rename: upstream's `crm_task.json` has no `allow_rename` (PE-24)."""

    export_field_info = staticmethod(export_field_info_for(CRMTask))
    list_view_class = TaskListView
    access = Access.ruled()
    serializer_class = CRMTaskSerializer
    readable_fields = (*DOCUMENT_FIELDS, *TASK_FIELDS)
    filterable_fields = readable_fields
    sortable_fields = readable_fields
    searchable_fields = ()

    @staticmethod
    def list_rule(user):
        return crm_role_list_rule(user)

    @staticmethod
    def has_object_rule(user, document, ptype):
        return has_crm_role(user)


class FCRMNoteViewSet(UploadMixin, DeleteAttachmentMixin, AssignedUsersMixin, ListViewMixin, LinkSearchMixin, ListExportMixin, RenameMixin, DocumentViewSet):
    """Notes (act-2): a CRM role (PE-55), whatever lead or deal a note names. Link search
    matches `name` and `title` (`SEARCH_FIELD`), which stays readable and filterable (A-12).
    Rename: `fcrm_note.json` sets `allow_rename` (PE-24)."""

    export_field_info = staticmethod(export_field_info_for(FCRMNote))
    list_view_class = NoteListView
    access = Access.ruled()
    serializer_class = FCRMNoteSerializer
    readable_fields = (*DOCUMENT_FIELDS, *NOTE_FIELDS)
    filterable_fields = readable_fields
    sortable_fields = readable_fields
    searchable_fields = ()

    @staticmethod
    def list_rule(user):
        return crm_role_list_rule(user)

    @staticmethod
    def has_object_rule(user, document, ptype):
        return has_crm_role(user)


class CRMCallLogViewSet(
    UploadMixin,
    DeleteAttachmentMixin,
    AssignedUsersMixin,
    ToggleLikeMixin,
    ListViewMixin, BulkDeleteMixin, LinkedDocumentsMixin, LinkSearchMixin, ListExportMixin,
    RenameMixin, DocumentViewSet,
):
    """Call logs (act-3): a CRM role (PE-55), whatever lead or deal a call names: a call never
    follows its parent (upstream's role table, `crm_call_log.json:168-203`; `backend/` has no
    rule). Bulk delete and linked documents, not bulk update (`CallLogsListView.vue:175-183`);
    rename, as `crm_call_log.json` sets `allow_rename` (PE-24). The four call-log actions are
    the old method paths `get_call_log`, `create_lead_from_call_log`, `add_note_to_call_log`
    and `add_task_to_call_log` (spec §3.7; their work is `activities/call_logs.py`)."""

    export_field_info = staticmethod(export_field_info_for(CRMCallLog))
    list_view_class = CallLogListView
    access = Access.ruled()
    serializer_class = CRMCallLogSerializer
    readable_fields = CRMCallLogSerializer.Meta.fields
    filterable_fields = (*DOCUMENT_FIELDS, *CALL_LOG_FIELDS)
    sortable_fields = (*DOCUMENT_FIELDS, *CALL_LOG_FIELDS)
    searchable_fields = ()

    @staticmethod
    def list_rule(user):
        return crm_role_list_rule(user)

    @staticmethod
    def has_object_rule(user, document, ptype):
        return has_crm_role(user)

    def _call_for_action(self, name, write_refusal):
        """The call an action works on, checked in the old order with PE-55 in front of the
        old write check: a missing call is 404 "CRM Call Log {name} not found" (before any
        permission question, as the old `frappe.get_doc` first, `call_log.py:103-109`,
        `integrations/api.py:108-112`); then a caller with no CRM role gets **the record
        route's refusal**, 403 "No permission for CRM Call Log {name}", not the action's own
        old sentence. Chosen because PE-55 is one gate on the whole resource: every door of
        `call-logs/` (and of `tasks/` and `notes/`) refuses a caller without a CRM role with
        that sentence, so the actions answer as the record route does and `details/` (which
        is the record route's read) agrees with them. The old write check stays behind it,
        with the old sentence; under PE-55 alone it no longer refuses anyone."""
        call = by_name(CRMCallLog, name).first()
        if call is None:
            raise DoesNotExistError(_("{0} {1} not found").format(self.document_type, name))
        if not has_crm_role(self.request.user):
            raise APIPermissionError(
                _("No permission for {0} {1}").format(self.document_type, name),
                title=_("Not Permitted"),
            )
        if self.has_object_rule(self.request.user, call, "write") is False:
            raise APIPermissionError(write_refusal, title=_("Not Permitted"))
        return call

    @action(detail=True, methods=("get",), url_path="details")
    def details(self, request, pk=None):
        """The old `get_call_log` (`api/call_log.py:28-79`): read on the call, as the record
        route (404, then 403 "No permission for CRM Call Log {name}", PE-55)."""
        call = self._object_by_name("read")
        return Response(Envelope(call_logs.get_call_log(call, user=request.user), "message"))

    @action(detail=True, methods=("post",), url_path="create-lead")
    def create_lead(self, request, pk=None):
        """The old `create_lead_from_call_log` (`call_log.py:82-141`): an unusable name is 417
        "A valid call log is required."; a missing call 404 before any permission question;
        then PE-55 and the old write check ("You are not permitted to update this call
        log."); `lead_details` in the body. Answers the new lead's name."""
        inputs = build_payload(request)
        call = self._call_for_action(
            call_logs.call_log_name(pk), _("You are not permitted to update this call log.")
        )
        name = call_logs.create_lead_from_call_log(call, inputs.get("lead_details"), user=request.user)
        return Response(Envelope(name, "message"))

    @action(detail=True, methods=("post",), url_path="add-note")
    def add_note(self, request, pk=None):
        """The old `add_note_to_call_log` (`integrations/api.py:116-137`): a missing call
        404, PE-55, then write on the call, else 403 "Not permitted"; `note` in the body."""
        inputs = build_payload(request)
        call = self._call_for_action(str(pk), _("Not permitted"))
        return Response(
            Envelope(call_logs.add_note_to_call_log(call, inputs.get("note"), user=request.user), "message")
        )

    @action(detail=True, methods=("post",), url_path="add-task")
    def add_task(self, request, pk=None):
        """The old `add_task_to_call_log` (`integrations/api.py:140-174`): as `add-note/`;
        `task` in the body."""
        inputs = build_payload(request)
        call = self._call_for_action(str(pk), _("Not permitted"))
        return Response(
            Envelope(call_logs.add_task_to_call_log(call, inputs.get("task"), user=request.user), "message")
        )


class CommentViewSet(UploadMixin, DeleteAttachmentMixin, AssignedUsersMixin, LinkSearchMixin, DocumentViewSet):
    """Comments (act-4), the old generic `/api/resource/Comment`: the record routes and
    `search/`. A comment follows the document it hangs off (`CommentRules`; old
    `crm_app/permissions/attachments.py`): read with the parent's read, write, create and delete
    with its write; no CRM role asked first (PE-55 leaves Comment on the old rule). A PATCH
    that moves it is checked again at the destination (`reference_fields`; 403 "Not permitted
    to move Comment there"). No rename: upstream's `comment.json` sets no `allow_rename`
    (PE-24)."""

    access = Access.ruled()
    serializer_class = CommentSerializer
    readable_fields = (*DOCUMENT_FIELDS, *COMMENT_FIELDS)
    filterable_fields = readable_fields
    sortable_fields = readable_fields
    searchable_fields = ()
    reference_fields = ("reference_doctype", "reference_name")

    @staticmethod
    def list_rule(user):
        return CommentRules.list_rule(user)

    @staticmethod
    def has_object_rule(user, document, ptype):
        return CommentRules.has_object_rule(user, document, ptype)


class CommunicationViewSet(UploadMixin, DeleteAttachmentMixin, AssignedUsersMixin, LinkSearchMixin, DocumentViewSet):
    """Communications (act-5), the old generic `/api/resource/Communication`: the record routes
    and `search/`. A communication follows the document it hangs off (`CommunicationRules`; old
    `crm_app/permissions/attachments.py`): read with the parent's read, write, create and
    delete with its write; no CRM role asked first (PE-55 leaves Communication on the old rule).
    A PATCH that moves it is checked again at the destination (`reference_fields`; 403 "Not
    permitted to move Communication there"). No rename: version-15 `communication.json` sets no
    `allow_rename` (PE-24). `send-email/` is the old `email.make` naming no record (act-9): a
    CRM role first (PE-63)."""

    access = Access.ruled()
    serializer_class = CommunicationSerializer
    readable_fields = (*DOCUMENT_FIELDS, *COMMUNICATION_FIELDS)
    filterable_fields = readable_fields
    sortable_fields = readable_fields
    searchable_fields = ()
    reference_fields = ("reference_doctype", "reference_name")

    @staticmethod
    def list_rule(user):
        return CommunicationRules.list_rule(user)

    @staticmethod
    def has_object_rule(user, document, ptype):
        return CommunicationRules.has_object_rule(user, document, ptype)

    @action(detail=False, methods=("post",), url_path="send-email")
    def send_email(self, request):
        """The old `email.make` naming no record (spec §8 row 4; `test_email_make.py:567-579`):
        a CRM role first (PE-63), then nothing else is asked, as the old `if doctype and name`
        (`api/communication.py:121-123`); a `doctype` or `name` in the body is ignored (a send on
        a lead or deal is that record's `send-email/`). The work is `activities.mail.make`."""
        _require_crm_role(request.user)
        return Response(Envelope(mail.make(build_payload(request), user=request.user), "message"))


class FileViewSet(UploadMixin, DeleteAttachmentMixin, AssignedUsersMixin, LinkSearchMixin, DocumentViewSet):
    """Files (act-6), the old generic `/api/resource/File`: the record routes, `search/`,
    `upload/` (the old `upload_file` with no doctype: a file attached to nothing, no record
    checked) and `uploader-defaults/` (the old `get_file_uploader_defaults`). A file follows
    the document it is attached to, with the File short-circuits (`FileRules`; old
    `crm_app/permissions/attachments.py`); no CRM role asked first (PE-55 leaves File on the
    old rule). A PATCH that moves it is checked again at the destination (403 "Not permitted
    to move File there"). No rename: version-15 `file.json` sets no `allow_rename` (PE-24).
    The bytes are `activities/files.py`'s; the URLs that serve them `activities/file_views.py`."""

    upload_attaches = False
    access = Access.ruled()
    serializer_class = FileSerializer
    readable_fields = (*DOCUMENT_FIELDS, *FILE_FIELDS)
    filterable_fields = readable_fields
    sortable_fields = readable_fields
    searchable_fields = ()
    reference_fields = ("attached_to_doctype", "attached_to_name")

    @staticmethod
    def list_rule(user):
        return FileRules.list_rule(user)

    @staticmethod
    def has_object_rule(user, document, ptype):
        return FileRules.has_object_rule(user, document, ptype)

    def destroy(self, request, *args, **kwargs):
        """The base delete, with the user handed to `File.delete`, which notes "Attachment
        Removed" on the parent (old `frappe_platform/models.py:1091-1098`)."""
        document = self._object_by_name("delete")
        with transaction.atomic():
            check_static_links(document)
            check_dynamic_links(document)
            document.delete(user=request.user)
        return Response(Envelope(None, "message"))

    @action(detail=False, methods=("get",), url_path="uploader-defaults")
    def uploader_defaults(self, request):
        """The old `crm.api.get_file_uploader_defaults` (`misc.py:152-172`): a constant.
        `doctype` is accepted and unused; a missing one answers the same (PE-57: the old call
        raised on the missing argument, a 500)."""
        return Response(Envelope(files.uploader_defaults(), "message"))


class EmailTemplateViewSet(UploadMixin, DeleteAttachmentMixin, AssignedUsersMixin, ListViewMixin, LinkSearchMixin, RenameMixin, DocumentViewSet):
    """Email templates (act-9), the old generic `/api/resource/Email Template`: the record routes,
    `search/`, rename (PE-24), the list view, and `render/`, the old `get_email_template`. A CRM
    role first (PE-55), then the old rule: every caller reads, Administrator and System Manager
    create, write and delete (`EmailTemplateRules`)."""

    list_view_class = EmailTemplateListView
    access = Access.ruled()
    serializer_class = EmailTemplateSerializer
    readable_fields = (*DOCUMENT_FIELDS, *EMAIL_TEMPLATE_FIELDS)
    filterable_fields = readable_fields
    sortable_fields = readable_fields
    searchable_fields = ()

    @staticmethod
    def list_rule(user):
        return EmailTemplateRules.list_rule(user)

    @staticmethod
    def has_object_rule(user, document, ptype):
        return EmailTemplateRules.has_object_rule(user, document, ptype)

    @action(detail=True, methods=("get", "post"), url_path="render")
    def render(self, request, *args, **kwargs):
        """The old `get_email_template` (`api/email_template.py:73-103`), GET and POST as the old
        bare whitelist: read on the template, as the record route (404 "Email Template {name} not
        found", 403 "No permission for Email Template {name}"); `doc` in the body or the query.
        Answers `{"subject", "message"}` (`activities/email_templates.py`)."""
        template = self._object_by_name("read")
        return Response(Envelope(render_email_template(template, build_payload(request).get("doc")), "message"))


class AssignmentRuleViewSet(
    UploadMixin, DeleteAttachmentMixin, AssignedUsersMixin, LinkSearchMixin, RenameMixin, DocumentViewSet,
):
    """Assignment rules (act-10), the old generic `/api/resource/Assignment Rule`: the record
    routes, `search/`, rename (SHARED_ACTIONS §10), `summary/` (the old
    `get_assignment_rules_list`) and `duplicate/` (the old `duplicate_assignment_rule`).
    Administrator or System Manager for every operation, reads included (`AssignmentRuleRules`;
    old `permissions/assignment_rule.py:15-23`; UPSTREAM_BUGS 53: a Sales Manager is refused).
    `summary/` is read by every caller with a CRM role (PE-55): the settings screen lists the
    rules to them, as `backend/` does."""

    access = Access.ruled()
    serializer_class = AssignmentRuleSerializer
    readable_fields = (*DOCUMENT_FIELDS, *ASSIGNMENT_RULE_FIELDS)
    filterable_fields = readable_fields
    sortable_fields = readable_fields
    searchable_fields = ()

    @staticmethod
    def list_rule(user):
        return AssignmentRuleRules.list_rule(user)

    @staticmethod
    def has_object_rule(user, document, ptype):
        return AssignmentRuleRules.has_object_rule(user, document, ptype)

    @action(detail=False, methods=("get",), url_path="summary")
    def summary(self, request):
        """The old `get_assignment_rules_list` (`api/assignment_rule.py:16-29`): a CRM role
        first (PE-55; 403 "Not permitted", as the phone lookups), then every rule on a lead or
        deal, `{name, description, disabled, priority, users_exists}`
        (`activities/assignment_rules.py`). GET only."""
        _require_crm_role(request.user)
        return Response(Envelope(rules_summary(), "message"))

    @action(detail=True, methods=("post",), url_path="duplicate")
    def duplicate(self, request, *args, **kwargs):
        """The old `duplicate_assignment_rule` (`api/assignment_rule.py:32-66`): 404 "Assignment
        Rule {name} not found", then create (403 "Not permitted to create Assignment Rule"),
        then the copy through this resource's serializer, `last_user` and `current_index`
        copied; `new_name` in the body. Answers the copy's data. POST only."""
        docname = str(self.kwargs[self.lookup_url_kwarg or self.lookup_field])
        data = duplicate_rule(type(self), docname, build_payload(request).get("new_name"), user=request.user)
        return Response(Envelope(data, "message"))


class TagViewSet(
    UploadMixin, DeleteAttachmentMixin, AssignedUsersMixin, LinkSearchMixin, RenameMixin, DocumentViewSet,
):
    """Tags (act-11), the old generic `/api/resource/Tag`: the record routes, `search/` and rename
    (version-15 `tag.json` sets `allow_rename`, PE-24). A tag is its name alone, the tag text. A
    CRM role first (PE-55), then the old rule: every caller reads, writes and creates a tag,
    Administrator and System Manager delete one (`TagRules`). A document's tags are its own
    `_user_tags`, read-only on every resource; no route writes them, as `backend/`
    (`activities/tags.py`)."""

    access = Access.ruled()
    serializer_class = TagSerializer
    readable_fields = TagSerializer.Meta.fields
    filterable_fields = readable_fields
    sortable_fields = readable_fields
    searchable_fields = ()

    @staticmethod
    def list_rule(user):
        return TagRules.list_rule(user)

    @staticmethod
    def has_object_rule(user, document, ptype):
        return TagRules.has_object_rule(user, document, ptype)


def _require_crm_role(user) -> None:
    """PE-55 on the two phone lookups (the old ones checked nothing,
    `integrations/api.py:177-187`): a caller with no CRM role is 403 "Not permitted", the
    sentence v2's non-resource CRM calls use (`contacts/actions.py`, `sales/services.py`)."""
    if not has_crm_role(user):
        raise APIPermissionError(_("Not permitted"), title=_("Not Permitted"))


def _number_input(request, inputs, key):
    """The number as the old dispatcher decoded it, with one change (PE-56): a query value
    of digits only (`9876543210`) is JSON-decoded to an int, which `phonenumbers` cannot
    parse (the old answer was a 500), so that value alone is passed as the text the client
    sent. Any other value keeps the old decoding (`null` is None, a quoted number unquoted)."""
    raw = request.query_params.get(key)
    if raw is not None and raw.isascii() and raw.isdigit():
        return raw
    return inputs.get(key)


class ContactByNumberView(BaseAPIView):
    """`GET /api/v1/telephony/contact-by-number/`, the old
    `crm.integrations.api.get_contact_by_phone_number` (`phone_number`): the contact, lead or
    deal's primary contact behind the number, or `{"mobile_no": ...}` (`activities/phone.py`)."""

    def get(self, request):
        _require_crm_role(request.user)
        inputs = self.get_inputs(request)
        return self.envelope(phone.get_contact_by_phone_number(_number_input(request, inputs, "phone_number")))


class RecordByNumberView(BaseAPIView):
    """`GET /api/v1/telephony/record-by-number/`, the old
    `crm.integrations.api.get_contact_lead_or_deal_from_number` (`number`): `[docname,
    doctype]`, or `[null, null]`."""

    def get(self, request):
        _require_crm_role(request.user)
        inputs = self.get_inputs(request)
        docname, doctype = phone.get_contact_lead_or_deal_from_number(_number_input(request, inputs, "number"))
        return self.envelope([docname, doctype])
