"""SALES' resources (specs/SALES.md §4-§5).

Milestone 1: the five vocabularies. Each serves list, create, read, PATCH, delete, `value/`,
`permissions/`, `search/` and rename, to a caller with a CRM role (PE-49); every column is
readable, filterable and sortable. Each class declares its access decision itself.
"""

from core.access import Access
from core.renderers import Envelope
from core.translate import _
from rest_framework.decorators import action
from rest_framework.response import Response
from core.mixins import LinkSearchMixin, RenameMixin
from core.views import DocumentViewSet
from sla.permissions import crm_role_list_rule, has_crm_role

from .models import CRMLead
from .permissions import DealRules, LeadRules
from .serializers import (
    DEAL_FIELDS,
    DOCUMENT_FIELDS,
    LEAD_FIELDS,
    CRMDealSerializer,
    CRMLeadSerializer,
    CRMDealStatusSerializer,
    CRMLeadSourceSerializer,
    CRMLeadStatusSerializer,
    CRMLostReasonSerializer,
    CRMProductSerializer,
)


class CRMLeadStatusViewSet(RenameMixin, LinkSearchMixin, DocumentViewSet):
    access = Access.ruled()
    serializer_class = CRMLeadStatusSerializer
    readable_fields = filterable_fields = sortable_fields = CRMLeadStatusSerializer.Meta.fields
    searchable_fields = ()

    @staticmethod
    def list_rule(user):
        return crm_role_list_rule(user)

    @staticmethod
    def has_object_rule(user, document, ptype):
        return has_crm_role(user)


class CRMDealStatusViewSet(RenameMixin, LinkSearchMixin, DocumentViewSet):
    access = Access.ruled()
    serializer_class = CRMDealStatusSerializer
    readable_fields = filterable_fields = sortable_fields = CRMDealStatusSerializer.Meta.fields
    searchable_fields = ()

    @staticmethod
    def list_rule(user):
        return crm_role_list_rule(user)

    @staticmethod
    def has_object_rule(user, document, ptype):
        return has_crm_role(user)


class CRMLeadSourceViewSet(RenameMixin, LinkSearchMixin, DocumentViewSet):
    access = Access.ruled()
    serializer_class = CRMLeadSourceSerializer
    readable_fields = filterable_fields = sortable_fields = CRMLeadSourceSerializer.Meta.fields
    searchable_fields = ()

    @staticmethod
    def list_rule(user):
        return crm_role_list_rule(user)

    @staticmethod
    def has_object_rule(user, document, ptype):
        return has_crm_role(user)


class CRMLostReasonViewSet(RenameMixin, LinkSearchMixin, DocumentViewSet):
    access = Access.ruled()
    serializer_class = CRMLostReasonSerializer
    readable_fields = filterable_fields = sortable_fields = CRMLostReasonSerializer.Meta.fields
    searchable_fields = ()

    @staticmethod
    def list_rule(user):
        return crm_role_list_rule(user)

    @staticmethod
    def has_object_rule(user, document, ptype):
        return has_crm_role(user)


class CRMProductViewSet(RenameMixin, LinkSearchMixin, DocumentViewSet):
    access = Access.ruled()
    serializer_class = CRMProductSerializer
    readable_fields = filterable_fields = sortable_fields = CRMProductSerializer.Meta.fields
    searchable_fields = ()

    @staticmethod
    def list_rule(user):
        return crm_role_list_rule(user)

    @staticmethod
    def has_object_rule(user, document, ptype):
        return has_crm_role(user)


class CRMLeadViewSet(RenameMixin, LinkSearchMixin, DocumentViewSet):
    """Leads (specs/SALES.md §4, milestone 4): a CRM role first (PE-50), then the hierarchy
    rule (`sales/permissions.py`), through every route. The inline tables are read and
    written with the lead, never filtered or sorted on; link search matches `name` and
    `lead_name`. A writer may set `lead_owner` to anyone, as `backend/` (no destination
    check, temp A-115). The shared actions and the list view come with milestone 10."""

    access = Access.ruled()
    serializer_class = CRMLeadSerializer
    readable_fields = (*DOCUMENT_FIELDS, *LEAD_FIELDS)
    filterable_fields = readable_fields
    sortable_fields = readable_fields
    searchable_fields = ()

    @staticmethod
    def list_rule(user):
        return LeadRules.list_rule(user)

    @staticmethod
    def has_object_rule(user, document, ptype):
        return LeadRules.has_object_rule(user, document, ptype)

    @action(detail=True, methods=("post",), url_path="convert-to-deal")
    def convert_to_deal(self, request, pk=None):
        """The old `crm.fcrm.doctype.crm_lead.crm_lead.convert_to_deal` (`api/lead.py:55-77`):
        a missing lead is 404 "CRM Lead {name} not found"; a caller who may not write it, 403
        "Not allowed to convert Lead to Deal" (upstream's sentence). `deal` is the modal's
        deal form, a dict or its JSON; its deal fields go through the deal serializer as on
        create (FINDINGS 73). Answers the new deal's name."""
        from core.exceptions import DoesNotExistError, PermissionError as APIPermissionError
        from core.inputs import build_payload
        from core.query import parse_json_param

        from .conversion import convert_to_deal

        lead = CRMLead._default_manager.filter(pk=str(pk)).first()
        if lead is None:
            raise DoesNotExistError(_("CRM Lead {0} not found").format(pk))
        if self.has_object_rule(request.user, lead, "write") is False:
            raise APIPermissionError(_("Not allowed to convert Lead to Deal"))
        inputs = build_payload(request)
        deal = inputs.get("deal")
        overrides = parse_json_param(deal, deal) if deal else None
        overrides = _deal_overrides(overrides, request.user) if isinstance(overrides, dict) else None
        created = convert_to_deal(
            lead,
            user=request.user,
            deal=overrides,
            existing_contact=inputs.get("existing_contact") or None,
            existing_organization=inputs.get("existing_organization") or None,
        )
        return Response(Envelope(created.pk, "message"))


class CRMDealViewSet(RenameMixin, LinkSearchMixin, DocumentViewSet):
    """Deals (specs/SALES.md §4, milestone 6): a CRM role first (PE-50), then the hierarchy
    rule (`sales/permissions.py`), through every route. The inline tables are read and written
    with the deal, never filtered or sorted on; link search matches `name` and `organization`. A
    writer may set `deal_owner` to anyone, as `backend/` (no destination check, temp A-115).
    The shared actions and the list view come with milestone 11."""

    access = Access.ruled()
    serializer_class = CRMDealSerializer
    readable_fields = (*DOCUMENT_FIELDS, *DEAL_FIELDS)
    filterable_fields = readable_fields
    sortable_fields = readable_fields
    searchable_fields = ()

    @staticmethod
    def list_rule(user):
        return DealRules.list_rule(user)

    @staticmethod
    def has_object_rule(user, document, ptype):
        return DealRules.has_object_rule(user, document, ptype)

    # -- the contacts panel (old api/deal.py:57-120) ---------------------------------------------

    def _contact_change(self, request, pk, denial, change):
        from core.inputs import build_payload

        from . import deal_contacts

        deal = deal_contacts.deal_for_write(self, request.user, str(pk), denial)
        contact = build_payload(request).get("contact")
        return Response(Envelope(change(deal, contact, user=request.user), "message"))

    @action(detail=True, methods=("post",), url_path="add-contact")
    def add_contact(self, request, pk=None):
        """The old `crm_deal.add_contact`: "Not allowed to add contact to Deal"."""
        from . import deal_contacts

        return self._contact_change(request, pk, "Not allowed to add contact to Deal", deal_contacts.add_contact)

    @action(detail=True, methods=("post",), url_path="remove-contact")
    def remove_contact(self, request, pk=None):
        """The old `crm_deal.remove_contact`: "Not allowed to remove contact from Deal"."""
        from . import deal_contacts

        return self._contact_change(
            request, pk, "Not allowed to remove contact from Deal", deal_contacts.remove_contact
        )

    @action(detail=True, methods=("post",), url_path="set-primary-contact")
    def set_primary_contact(self, request, pk=None):
        """The old `crm_deal.set_primary_contact`: "Not allowed to set primary contact for Deal"."""
        from . import deal_contacts

        return self._contact_change(
            request, pk, "Not allowed to set primary contact for Deal", deal_contacts.set_primary_contact
        )

    @action(detail=True, methods=("get",), url_path="contacts")
    def deal_contacts(self, request, pk=None):
        """The old `crm_deal.api.get_deal_contacts`: read on the deal (the record route's 404 and
        403; upstream asks nothing)."""
        from . import deal_contacts

        return Response(Envelope(deal_contacts.get_deal_contacts(self._object_by_name("read")), "message"))


def _deal_overrides(deal: dict, user) -> dict | None:
    """The convert modal's deal form, as `new_deal.update(deal)` takes it (old
    `api/lead.py:20-52`, FINDINGS 73): the keys that are deal fields go through the deal
    serializer, with its read-only rules and validation, a Link arriving as its name; the rest
    (`__newDocument`, `doctype`) are dropped. Keyed as `create_deal` builds its payload."""
    from .models import CRMDeal

    concrete = {f.name: f for f in CRMDeal._meta.get_fields() if getattr(f, "concrete", False)}
    data = {key: value for key, value in deal.items() if key in concrete}
    if not data:
        return None
    serializer = CRMDealSerializer(data=data, partial=True, context={"user": user})
    serializer.is_valid(raise_exception=True)
    overrides: dict = {}
    for name, value in serializer.validated_data.items():
        field = concrete.get(name)
        if field is None:
            continue
        overrides[f"{name}_id" if field.is_relation else name] = getattr(value, "pk", value) if field.is_relation else value
    return overrides or None
