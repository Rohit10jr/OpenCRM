"""Desk plumbing the pages call on load (specs/CONFIGURATION.md section 4.1).

Ported from `backend/crm_app/api/desk.py`, `api/demo.py` and `api/misc.py:31-39`. None
reads a row-restricted model; what they read is the caller's roles.
"""

import json

from django.conf import settings
from django.db.models import Q
from rest_framework.decorators import action
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from accounts.roles import (
    ADMINISTRATOR,
    ROLE_SALES_MANAGER,
    ROLE_SALES_USER,
    ROLE_SYSTEM_MANAGER,
)
from configuration import (
    email_accounts,
    exchange_rate,
    field_helpers,
    fields_layout,
    metadata,
    quick_filters,
    user_settings,
    view_settings,
)
from configuration.models import SystemSettings
from configuration.serializers import (
    DOCUMENT_FIELDS,
    FCRM_SETTINGS_FIELDS,
    CountrySerializer,
    CRMFieldsLayoutSerializer,
    CRMFormScriptSerializer,
    CRMGlobalSettingsSerializer,
    CRMViewSettingsSerializer,
    CurrencySerializer,
    EmailAccountSerializer,
    FCRMSettingsSerializer,
    LanguageSerializer,
    SystemSettingsSerializer,
)
from core.access import Access
from core.exceptions import PermissionError, ValidationError
from core.inputs import build_payload
from core.mixins import AssignedUsersMixin, DeleteAttachmentMixin, LinkSearchMixin, UploadMixin
from core.mixins.rename import RenameMixin
from core.query import parse_json_param
from core.renderers import Envelope, WithResponseKeys
from core.views import BaseAPIView, DocumentViewSet, SingletonViewSet

#: The CRM's `add_to_apps_screen` entry (`crm/hooks.py:15-23`), verbatim.
CRM_APP = {
    "name": "crm",
    "logo": "/assets/crm/images/logo.svg",
    "title": "CRM",
    "route": "/crm",
}
#: Stand-ins for FCRM module access, which neither backend models.
APP_ROLES = {ROLE_SYSTEM_MANAGER, ROLE_SALES_MANAGER, ROLE_SALES_USER}
#: `frappe.only_for` roles of `clear_demo_data`, in upstream's order.
DEMO_ROLES = (ROLE_SALES_MANAGER, ROLE_SYSTEM_MANAGER)


class AppsView(BaseAPIView):
    """`frappe.apps.get_apps`: the CRM entry for a CRM role, `[]` (not 403) otherwise."""

    def get(self, request):
        user = request.user
        if user.name == ADMINISTRATOR or user.get_roles() & APP_ROLES:
            return Response([dict(CRM_APP)])
        return Response([])


class SiteInfoView(BaseAPIView):
    """`frappecloud_billing.current_site_info`: never a Frappe Cloud site, so `{}`, behind
    upstream's `only_for("System Manager")` with no sentence of its own."""

    def get(self, request):
        user = request.user
        if user.name != ADMINISTRATOR and not user.has_role(ROLE_SYSTEM_MANAGER):
            raise PermissionError("Not permitted")
        return Response({})


class TelemetryConfigView(BaseAPIView):
    """`telemetry.pulse.client.boot_config`: on only when a PostHog project and host are
    both configured; the router reads `enabled` alone."""

    def get(self, request):
        enabled = bool(settings.POSTHOG_PROJECT_ID and settings.POSTHOG_HOST)
        return Response({"enabled": enabled})


class ClearDemoDataView(BaseAPIView):
    """`crm.demo.api.clear_demo_data`: the role check, then an early return — no demo
    data is ever recorded, so there is nothing to clear. POST only."""

    def post(self, request):
        user = request.user
        if user.name != ADMINISTRATOR and user.get_roles().isdisjoint(DEMO_ROLES):
            roles = ", ".join(f"<strong>{role}</strong>" for role in DEMO_ROLES)
            raise PermissionError(
                f"This action is only allowed for {roles}", title="Not Permitted"
            )
        return Response(None)


class TranslationsView(BaseAPIView):
    """`crm.api.get_translations`: guest, `{}` — no catalogues, so the source strings."""

    permission_classes = (AllowAny,)

    def get(self, request):
        return Response({})


def _onboarding_status(user) -> dict:
    """The caller's `User.onboarding_status` as a dict; `{}` when unset or unreadable."""
    raw = user.onboarding_status
    if not raw:
        return {}
    try:
        parsed = json.loads(raw)
    except ValueError:
        return {}
    return parsed if isinstance(parsed, dict) else {}


class OnboardingStatusView(BaseAPIView):
    """`frappe.onboarding.get_onboarding_status` (GET) and
    `update_user_onboarding_status` (POST), which frappe-ui's onboarding panel calls
    (old `crm_app/api/onboarding.py:43-85`). The status is a JSON object on the caller's
    own User row keyed `<appName>_onboarding_status`."""

    def get(self, request):
        return Response(_onboarding_status(request.user))

    def post(self, request):
        inputs = self.get_inputs(request)
        app_name = inputs.get("appName") or ""
        steps = inputs.get("steps", "")
        if not app_name:
            raise ValidationError("appName is required")
        parsed = parse_json_param(steps, None) if isinstance(steps, str) else steps
        # A string that is not JSON comes back unchanged; only an array or object is.
        if not isinstance(parsed, (list, dict)):
            raise ValidationError("steps must be JSON")
        status = _onboarding_status(request.user)
        status[f"{app_name}_onboarding_status"] = parsed
        # An update, not a save: the row's timestamps stay untouched, as upstream's
        # update_modified=False. Upstream 500s on a user with no status (bug 40); here
        # an unset status is {}, as in backend/.
        type(request.user)._default_manager.filter(pk=request.user.pk).update(
            onboarding_status=json.dumps(status)
        )
        return Response(None)


class SystemSettingsViewSet(SingletonViewSet):
    """System Manager or Administrator for everything, reading included; nobody deletes
    it, and the singleton route has no delete (old `platform_docs.py:532-551`). The boot
    call reads the row server-side for every caller."""

    access = Access.ruled()
    serializer_class = SystemSettingsSerializer
    readable_fields = SystemSettingsSerializer.Meta.fields
    filterable_fields = SystemSettingsSerializer.Meta.fields
    sortable_fields = SystemSettingsSerializer.Meta.fields
    searchable_fields = ()

    @staticmethod
    def list_rule(user):
        return None if _is_system_admin(user) else Q(pk__in=[])

    @staticmethod
    def has_object_rule(user, document, ptype):
        if ptype == "delete":
            return False
        return _is_system_admin(user)


def _is_system_admin(user) -> bool:
    return user.name == ADMINISTRATOR or user.has_role(ROLE_SYSTEM_MANAGER)


class BootView(BaseAPIView):
    """`crm.www.crm.get_context_for_dev`: the values the page needs before it draws
    (old `crm_app/api/boot.py:41-73`). Guest, POST only, exactly eight keys. System
    Settings is read server-side, so no permission on it is needed; a missing row is
    written again (spec section 4.2)."""

    permission_classes = (AllowAny,)

    def post(self, request):
        system_zone = settings.TIME_ZONE
        # A guest's request.user is None here (UNAUTHENTICATED_USER).
        own_zone = getattr(request.user, "time_zone", "") or ""
        return Response(
            {
                "sysdefaults": SystemSettings.load_or_create().sysdefaults(),
                "timezone": {"system": system_zone, "user": own_zone or system_zone},
                "translated_messages": {},
                "translated_doctypes": [],
                "state_options": {},
                "is_demo_site": False,
                "demo_data_created": False,
                "is_fc_site": False,
            }
        )


#: Version-15 `currency.json`'s readers besides System Manager (old
#: `platform_docs.py:504-510`); Sales Manager is listed rather than looked up through
#: Sales User.
CURRENCY_READERS = frozenset(
    {"Sales User", "Sales Manager", "Accounts Manager", "Accounts User", "Purchase User"}
)


def _read_all_write_admin(user, ptype) -> bool:
    """Everyone reads; System Manager or Administrator writes, creates and deletes."""
    if ptype == "read":
        return True
    return _is_system_admin(user)


class CountryViewSet(UploadMixin, DeleteAttachmentMixin, AssignedUsersMixin, LinkSearchMixin, DocumentViewSet):
    """Old `platform_docs.py:458-466`. Every column readable, filterable and sortable."""

    access = Access.ruled()
    serializer_class = CountrySerializer
    readable_fields = CountrySerializer.Meta.fields
    filterable_fields = CountrySerializer.Meta.fields
    sortable_fields = CountrySerializer.Meta.fields
    searchable_fields = ()

    @staticmethod
    def list_rule(user):
        return None

    @staticmethod
    def has_object_rule(user, document, ptype):
        return _read_all_write_admin(user, ptype)


class LanguageViewSet(UploadMixin, DeleteAttachmentMixin, AssignedUsersMixin, LinkSearchMixin, DocumentViewSet):
    """Old `platform_docs.py:484-496`. Every column readable, filterable and sortable."""

    access = Access.ruled()
    serializer_class = LanguageSerializer
    readable_fields = LanguageSerializer.Meta.fields
    filterable_fields = LanguageSerializer.Meta.fields
    sortable_fields = LanguageSerializer.Meta.fields
    searchable_fields = ()

    @staticmethod
    def list_rule(user):
        return None

    @staticmethod
    def has_object_rule(user, document, ptype):
        return _read_all_write_admin(user, ptype)


def _reads_currency(user) -> bool:
    return _is_system_admin(user) or bool(user.get_roles() & CURRENCY_READERS)


class CurrencyViewSet(UploadMixin, DeleteAttachmentMixin, AssignedUsersMixin, RenameMixin, LinkSearchMixin, DocumentViewSet):
    """Read by System Manager, Administrator and the CRM and accounting roles above; a
    caller with none gets an empty list and 403 by name (old `platform_docs.py:504-529`).
    Every column readable, filterable and sortable."""

    access = Access.ruled()
    serializer_class = CurrencySerializer
    readable_fields = CurrencySerializer.Meta.fields
    filterable_fields = CurrencySerializer.Meta.fields
    sortable_fields = CurrencySerializer.Meta.fields
    searchable_fields = ()

    @staticmethod
    def list_rule(user):
        return None if _reads_currency(user) else Q(pk__in=[])

    @staticmethod
    def has_object_rule(user, document, ptype):
        if ptype == "read":
            return _reads_currency(user)
        return _is_system_admin(user)


class FCRMSettingsViewSet(SingletonViewSet):
    """Everyone reads it (the timeline reads it on every screen); the manager pair or
    Administrator writes it (old `platform_docs.py:302-315`). `access_key` is restricted
    to the same callers. Every column readable, filterable and sortable."""

    access = Access.ruled()
    serializer_class = FCRMSettingsSerializer
    readable_fields = (*DOCUMENT_FIELDS, *FCRM_SETTINGS_FIELDS)
    filterable_fields = readable_fields
    sortable_fields = readable_fields
    searchable_fields = ()

    @staticmethod
    def list_rule(user):
        return None

    @staticmethod
    def has_object_rule(user, document, ptype):
        if user.name == ADMINISTRATOR or ptype == "read":
            return True
        return user.has_role(ROLE_SYSTEM_MANAGER) or user.has_role(ROLE_SALES_MANAGER)


class ExchangeRateView(BaseAPIView):
    """`crm.api.exchange_rate.get_exchange_rate`: signed-in callers; the rate between two
    currencies (configuration/exchange_rate.py; spec section 4.3)."""

    def get(self, request):
        inputs = self.get_inputs(request)
        return Response(
            exchange_rate.get_exchange_rate(
                inputs.get("from_currency"),
                inputs.get("to_currency"),
                inputs.get("date"),
                user=request.user,
            )
        )


class EmailAccountViewSet(UploadMixin, DeleteAttachmentMixin, AssignedUsersMixin, RenameMixin, DocumentViewSet):
    """System Manager or Administrator lists, reads, creates, writes, renames and deletes
    an Email Account; anyone else gets an empty list and 403 (PE-27). Saved through the
    resource without validation, service defaults or the name check, as in `backend/`
    (decision 4); a non-empty `password` or `api_secret` is stored (PE-30). The sensitive
    and restricted fields are applied by the model's declarations on every route."""

    access = Access.ruled()
    serializer_class = EmailAccountSerializer
    readable_fields = EmailAccountSerializer.Meta.fields
    filterable_fields = EmailAccountSerializer.Meta.fields
    sortable_fields = EmailAccountSerializer.Meta.fields
    searchable_fields = ()

    @staticmethod
    def list_rule(user):
        return None if _is_system_admin(user) else Q(pk__in=[])

    @staticmethod
    def has_object_rule(user, document, ptype):
        return _is_system_admin(user)

    @action(detail=False, methods=("post",), url_path="setup")
    def setup(self, request):
        """`crm.api.settings.create_email_account`: the service's settings, the
        credentials checked before the row exists (configuration/email_accounts.py)."""
        inputs = build_payload(request)
        return Response(
            Envelope(
                email_accounts.create_email_account(inputs.get("data"), user=request.user),
                "message",
            )
        )



class UserSettingsView(BaseAPIView):
    """`frappe.model.utils.user_settings.get` (GET) and `save` (POST): the caller's own
    UI state for a doctype (configuration/user_settings.py). Any signed-in caller; the
    doctype is not validated, as `backend/`."""

    def get(self, request):
        inputs = self.get_inputs(request)
        return Response(user_settings.get(inputs.get("doctype"), user=request.user))

    def post(self, request):
        inputs = self.get_inputs(request)
        return Response(
            user_settings.save(
                inputs.get("doctype"), inputs.get("user_settings"), user=request.user
            )
        )


def _truthy(value) -> bool:
    return str(value).strip().lower() not in ("", "0", "false", "none", "null")


class DocTypeMetaView(BaseAPIView):
    """`frappe.desk.form.load.getdoctype`: `message` null with `docs` and `user_settings`
    beside it, and `parent_dt` when a parent was found (frappe-ui hands the caller the
    whole body when `docs` is present). Any signed-in caller (configuration/metadata.py)."""

    def get(self, request):
        inputs = self.get_inputs(request)
        docs, settings_json, parent_dt = metadata.getdoctype(
            inputs.get("doctype"),
            with_parent=_truthy(inputs.get("with_parent", False)),
            user=request.user,
        )
        keys = {"docs": docs, "user_settings": settings_json}
        if parent_dt:
            keys["parent_dt"] = parent_dt
        return self.envelope(WithResponseKeys(None, **keys))


class _FieldHelperView(BaseAPIView):
    """A field helper for a served, non-child doctype (PE-14, PE-15), for any signed-in
    caller (configuration/field_helpers.py)."""

    helper = None

    def get(self, request):
        inputs = self.get_inputs(request)
        doctype = inputs.get("doctype")
        model = metadata.model_or_404(doctype, child_allowed=False)
        return Response(self.answer(doctype, model, request.user, inputs))

    def answer(self, doctype, model, user, inputs):
        return type(self).helper(doctype, model, user)


class FieldsView(_FieldHelperView):
    """`crm.api.doc.get_fields`."""

    def answer(self, doctype, model, user, inputs):
        return field_helpers.get_fields(
            doctype, model, user, inputs.get("allow_all_fieldtypes", False)
        )


class SortOptionsView(_FieldHelperView):
    """`crm.api.doc.sort_options`."""

    helper = staticmethod(field_helpers.sort_options)


class FilterableFieldsView(_FieldHelperView):
    """`crm.api.doc.get_filterable_fields`."""

    helper = staticmethod(field_helpers.get_filterable_fields)


class GroupByFieldsView(_FieldHelperView):
    """`crm.api.doc.get_group_by_fields`."""

    helper = staticmethod(field_helpers.get_group_by_fields)


def _is_admin_or_manager(user) -> bool:
    return (
        user.name == ADMINISTRATOR
        or user.has_role(ROLE_SYSTEM_MANAGER)
        or user.has_role(ROLE_SALES_MANAGER)
    )


class CRMFieldsLayoutViewSet(UploadMixin, DeleteAttachmentMixin, AssignedUsersMixin, RenameMixin, DocumentViewSet):
    """Everyone reads a layout; Administrator or the manager pair creates, writes and
    deletes one (old `metadata_docs.py:126-132`). A layout's field lists hold fieldnames
    (PE-18). Every column readable, filterable and sortable."""

    access = Access.ruled()
    serializer_class = CRMFieldsLayoutSerializer
    readable_fields = CRMFieldsLayoutSerializer.Meta.fields
    # The stored layout names fields; filtering or sorting on its text would tell a
    # reader whether a field they may not read is in it (A-91 F3, PE-16).
    filterable_fields = tuple(f for f in CRMFieldsLayoutSerializer.Meta.fields if f != "layout")
    sortable_fields = filterable_fields
    searchable_fields = ()

    def present_rows(self, rows, user, filters=None):
        """A listed layout names only fields the caller may read (A-90 item 1). A row
        whose record cannot be found is answered with no fieldnames."""
        from configuration.serializers import present_layout

        for row in rows:
            if "layout" in row:
                dt = self.row_columns(row, ("dt",), user, filters).get("dt")
                row["layout"] = present_layout(dt, row["layout"], user)
        return rows

    @staticmethod
    def list_rule(user):
        return None

    @staticmethod
    def has_object_rule(user, document, ptype):
        if ptype in ("read", "select"):
            return True
        return _is_admin_or_manager(user)

    @action(detail=False, methods=("get",), url_path="layout")
    def layout(self, request):
        """`get_fields_layout`, for any signed-in caller (configuration/fields_layout.py)."""
        inputs = build_payload(request)
        tabs = fields_layout.get_fields_layout(
            inputs.get("doctype"),
            inputs.get("type"),
            user=request.user,
            parent_doctype=inputs.get("parent_doctype"),
        )
        return Response(Envelope(tabs, "message"))

    @action(detail=False, methods=("get",), url_path="sidepanel-sections")
    def sidepanel_sections(self, request):
        """`get_sidepanel_sections`, for any signed-in caller."""
        inputs = build_payload(request)
        sections = fields_layout.get_sidepanel_sections(inputs.get("doctype"), user=request.user)
        return Response(Envelope(sections, "message"))

    @action(detail=False, methods=("post",), url_path="save")
    def save_layout(self, request):
        """`save_fields_layout`: System Manager or Sales Manager."""
        inputs = build_payload(request)
        stored = fields_layout.save_fields_layout(
            inputs.get("doctype"), inputs.get("type"), inputs.get("layout"), user=request.user
        )
        return Response(Envelope(stored, "message"))


class CRMFormScriptViewSet(UploadMixin, DeleteAttachmentMixin, AssignedUsersMixin, RenameMixin, DocumentViewSet):
    """Everyone lists and reads a form script; System Manager or Administrator creates,
    changes and deletes one (PE-17). Every column readable, filterable and sortable."""

    access = Access.ruled()
    serializer_class = CRMFormScriptSerializer
    readable_fields = CRMFormScriptSerializer.Meta.fields
    filterable_fields = CRMFormScriptSerializer.Meta.fields
    sortable_fields = CRMFormScriptSerializer.Meta.fields
    searchable_fields = ()

    @staticmethod
    def list_rule(user):
        return None

    @staticmethod
    def has_object_rule(user, document, ptype):
        if ptype in ("read", "select"):
            return True
        return _is_system_admin(user)


class CRMGlobalSettingsViewSet(UploadMixin, DeleteAttachmentMixin, AssignedUsersMixin, DocumentViewSet):
    """Open to every role, as upstream's role table (`crm_global_settings.json`). Every
    column readable, filterable and sortable."""

    access = Access.open(
        reason="Holds only a doctype, a type and a JSON list of fieldnames; upstream "
        "grants all three roles full access, deliberately (test_route_surface.py:77-80)."
    )
    serializer_class = CRMGlobalSettingsSerializer
    readable_fields = CRMGlobalSettingsSerializer.Meta.fields
    # A Quick Filters row's `json` names fields; not filterable or sortable (A-91 F3).
    filterable_fields = tuple(f for f in CRMGlobalSettingsSerializer.Meta.fields if f != "json")
    sortable_fields = filterable_fields
    searchable_fields = ()

    def present_rows(self, rows, user, filters=None):
        """A Quick Filters row's `json` names only fields the caller may read (A-90 item
        2). A row whose record cannot be found is answered with no fieldnames."""
        from configuration.quick_filters import QUICK_FILTERS, readable_json

        for row in rows:
            if "json" not in row:
                continue
            meta = self.row_columns(row, ("dt", "type"), user, filters)
            if not meta:
                meta = {"dt": None, "type": QUICK_FILTERS}
            row["json"] = readable_json(meta.get("dt"), meta.get("type"), row["json"], user)
        return rows


class CRMViewSettingsViewSet(UploadMixin, DeleteAttachmentMixin, AssignedUsersMixin, DocumentViewSet):
    """Saved views (spec section 4.7). Read: own, ownerless and public views, every view
    for Administrator and System Manager; create: everyone, the view belonging to the
    caller; write and delete: the owner, Sales Manager on a public view, Administrator
    and System Manager (configuration/view_settings.py). `user`, `public`, `is_standard`
    and `is_default` are read-only here (PE-19). Every column readable, filterable and
    sortable; no bulk delete."""

    access = Access.ruled()
    serializer_class = CRMViewSettingsSerializer
    readable_fields = CRMViewSettingsSerializer.Meta.fields
    filterable_fields = CRMViewSettingsSerializer.Meta.fields
    sortable_fields = CRMViewSettingsSerializer.Meta.fields
    searchable_fields = ()

    @staticmethod
    def list_rule(user):
        return view_settings.read_rule(user)

    @staticmethod
    def has_object_rule(user, document, ptype):
        if ptype in ("read", "select"):
            return view_settings.can_read(user, document)
        if ptype == "create":
            return True
        return view_settings.can_write(user, document)

    # The calls look the view up themselves: each answers a missing view its own way.

    def _named(self):
        return self.kwargs[self.lookup_url_kwarg or self.lookup_field]

    @action(detail=False, methods=("post",), url_path="create-view")
    def create_view(self, request):
        """`crm_view_settings.create`: the new view, the caller's."""
        view = build_payload(request).get("view")
        return Response(Envelope(view_settings.create_view(view, user=request.user), "message"))

    @action(detail=False, methods=("post",), url_path="update-view")
    def update_view(self, request):
        """`crm_view_settings.update`: the view with its `name` in the body."""
        view = build_payload(request).get("view")
        return Response(Envelope(view_settings.update_view(view, user=request.user), "message"))

    @action(detail=False, methods=("post",), url_path="standard-view")
    def standard_view(self, request):
        """`crm_view_settings.create_or_update_standard_view`."""
        view = build_payload(request).get("view")
        answer = view_settings.create_or_update_standard_view(view, user=request.user)
        return Response(Envelope(answer, "message"))

    @action(detail=True, methods=("post",), url_path="delete-view")
    def delete_view(self, request, *args, **kwargs):
        """`crm_view_settings.delete`: `null`, also for a missing view."""
        view_settings.delete_view(self._named(), user=request.user)
        return Response(Envelope(None, "message"))

    @action(detail=True, methods=("post",), url_path="pin")
    def pin(self, request, *args, **kwargs):
        """`crm_view_settings.pin`: `value` read as `bool(value)`, as `backend/`."""
        value = build_payload(request).get("value")
        view_settings.pin(self._named(), value, user=request.user)
        return Response(Envelope(None, "message"))

    @action(detail=True, methods=("post",), url_path="public")
    def public(self, request, *args, **kwargs):
        """`crm_view_settings.public`: Administrator or Sales Manager (PE-20)."""
        value = build_payload(request).get("value")
        view_settings.set_public(self._named(), value, user=request.user)
        return Response(Envelope(None, "message"))

    @action(detail=False, methods=("post",), url_path="set-as-default")
    def set_as_default(self, request):
        """`crm_view_settings.set_as_default`: `name` optional, in the body (PE-21)."""
        inputs = build_payload(request)
        view_settings.set_as_default(
            inputs.get("name"), inputs.get("type"), inputs.get("doctype"), user=request.user
        )
        return Response(Envelope(None, "message"))

    @action(detail=True, methods=("post",), url_path="kanban-columns")
    def kanban_columns(self, request, *args, **kwargs):
        """`crm_view_settings.fetch_and_update_kanban_columns`: a JSON string or `null`."""
        answer = view_settings.fetch_and_update_kanban_columns(self._named(), user=request.user)
        return Response(Envelope(answer, "message"))


class SavedViewsView(BaseAPIView):
    """`crm.api.views.get_views`, for any signed-in caller (configuration/view_settings.py).
    GET, as the route map says; the `.http` generator rewrites the old POST."""

    def get(self, request):
        inputs = self.get_inputs(request)
        return Response(view_settings.get_views(inputs.get("doctype"), user=request.user))


class QuickFiltersView(BaseAPIView):
    """`crm.api.doc.get_quick_filters`, for any signed-in caller
    (configuration/quick_filters.py)."""

    def get(self, request):
        inputs = self.get_inputs(request)
        return Response(
            quick_filters.get_quick_filters(
                inputs.get("doctype"), user=request.user, cached=inputs.get("cached", True)
            )
        )


class UpdateQuickFiltersView(BaseAPIView):
    """`crm.api.doc.update_quick_filters`, for any signed-in caller, as `backend/`;
    answers `None`."""

    def post(self, request):
        inputs = self.get_inputs(request)
        quick_filters.update_quick_filters(
            parse_json_param(inputs.get("quick_filters"), []),
            parse_json_param(inputs.get("old_filters"), []),
            inputs.get("doctype"),
            user=request.user,
        )
        return Response(None)
