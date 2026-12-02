"""The "Create Deal" modal, onboarding's first records, and a contact's deals (specs/SALES.md §3-§5,
milestone 9).

Ported from the old `crm_app/api/deal.py:126-241` (upstream `crm_deal.py:391-475`),
`api/onboarding.py:17-36` and `api/contact.py:13-72`.
"""

from __future__ import annotations

from django.db import transaction

from core.exceptions import PermissionError as APIPermissionError
from core.translate import _

#: `crm/api/contact.py:47-57`: the fields of each linked deal.
LINKED_DEAL_FIELDS = [
    "name", "organization", "currency", "deal_value", "status", "email", "mobile_no", "deal_owner", "modified",
]


def _contact_exists(doc: dict):
    """`crm_deal.py:415-425`: the contact holding the email, else the mobile number; never
    raises (conversion's helper raises; this one does not)."""
    from contacts.models import ContactEmail, ContactPhone

    if doc.get("email"):
        row = ContactEmail._default_manager.filter(email_id=doc["email"]).first()
        if row is not None:
            return row.parent_contact_id
    if doc.get("mobile_no"):
        row = ContactPhone._default_manager.filter(phone=doc["mobile_no"]).first()
        if row is not None:
            return row.parent_contact_id
    return False


def _may_create(viewset_class, user, model, values) -> bool:
    return viewset_class.has_object_rule(user, model(**values), "create") is not False


def _create_contact(doc: dict, *, user) -> str:
    """`crm_deal.py:428-453`: an existing contact is reused (no create check); a new one is
    created only by a caller the Contact resource lets create (DECISIONS 84)."""
    from contacts.models import Contact, ContactEmail, ContactPhone
    from contacts.views import ContactViewSet

    existing = _contact_exists(doc)
    if existing:
        return existing
    values = {
        "first_name": doc.get("first_name") or "",
        "last_name": doc.get("last_name") or "",
        "salutation": doc.get("salutation") or "",
        "company_name": doc.get("organization") or doc.get("organization_name") or "",
        "gender": doc.get("gender") or "",
    }
    if not _may_create(ContactViewSet, user, Contact, values):
        raise APIPermissionError(_("Not permitted to create Contact"), title=_("Not Permitted"))
    contact = Contact(**values)
    contact.save(user=user)
    if doc.get("email"):
        ContactEmail(parent_contact=contact, email_id=doc["email"], is_primary=True).save(user=user)
    if doc.get("mobile_no"):
        ContactPhone(parent_contact=contact, phone=doc["mobile_no"], is_primary_mobile_no=True).save(user=user)
    contact.refresh_from_db()
    contact.save(user=user)
    return contact.pk


def _create_organization(doc: dict, *, user):
    """`crm_deal.py:391-412`: nothing without an `organization_name`; an existing organization
    of that name is reused (no create check); a new one only by a caller the Organization
    resource lets create (DECISIONS 84)."""
    from contacts.models import CRMOrganization
    from contacts.views import CRMOrganizationViewSet

    if not doc.get("organization_name"):
        return None
    existing = (
        CRMOrganization._default_manager.filter(organization_name=doc["organization_name"])
        .values_list("pk", flat=True)
        .first()
    )
    if existing:
        return existing
    values = {
        "organization_name": doc["organization_name"],
        "website": doc.get("website") or "",
        "territory_id": doc.get("territory") or None,
        "industry_id": doc.get("industry") or None,
        "annual_revenue": doc.get("annual_revenue") or None,
    }
    if not _may_create(CRMOrganizationViewSet, user, CRMOrganization, values):
        raise APIPermissionError(_("Not permitted to create CRM Organization"), title=_("Not Permitted"))
    organization = CRMOrganization(**values)
    organization.save(user=user)
    return organization.pk


def create_deal(payload: dict, *, user, deal_rules, serializer_class):
    """`crm_deal.py:456-475`, as the old backend: the Deal create check on the candidate
    payload ("Not permitted to create CRM Deal"); then, in one transaction, a contact made or
    reused when a name, email or mobile is given and none chosen; an organization made or
    reused from `organization_name`; the deal, keeping a chosen `contact`, with the contact as
    its primary row. Answers the deal's name."""
    from .models import CRMDeal

    deal_fields = {f.name for f in CRMDeal._meta.get_fields() if getattr(f, "concrete", False)}
    candidate = CRMDeal(**{
        (f"{k}_id" if CRMDeal._meta.get_field(k).is_relation else k): v
        for k, v in payload.items()
        if k in deal_fields and k != "name"
    })
    if deal_rules.has_object_rule(user, candidate, "create") is False:
        raise APIPermissionError(_("Not permitted to create CRM Deal"), title=_("Not Permitted"))

    with transaction.atomic():
        contact = payload.get("contact")
        if not contact and any(payload.get(k) for k in ("first_name", "last_name", "email", "mobile_no")):
            contact = _create_contact(payload, user=user)
        organization = payload.get("organization") or _create_organization(payload, user=user)
        data = {k: v for k, v in payload.items() if k in deal_fields and k != "organization"}
        data["organization"] = organization
        data["contacts"] = [{"contact": contact, "is_primary": 1}] if contact else []
        serializer = serializer_class(data=data, context={"user": user})
        serializer.is_valid(raise_exception=True)
        deal = serializer.save()
    return deal.pk


def first_record(queryset, *, unconverted: bool):
    """Onboarding (`crm/api/onboarding.py:5-24`): the oldest record the caller may read (the
    lead not yet converted), or None."""
    if unconverted:
        queryset = queryset.filter(converted=False)
    return queryset.order_by("creation").values_list("name", flat=True).first()


def linked_deals(contact_name: str, *, user, deal_queryset, contact_viewset):
    """`crm/api/contact.py:29-60`: the contact check first (a missing or refused contact is
    "Not permitted"); the deals through the caller's Deal row rule, stricter than upstream on
    purpose (old `contact.py:48-53`)."""
    from contacts.models import Contact

    from .models import CRMContacts

    contact = Contact._default_manager.filter(pk=contact_name).first()
    if contact is None or contact_viewset.has_object_rule(user, contact, "read") is False:
        raise APIPermissionError(_("Not permitted"))
    names = list(
        CRMContacts._default_manager.filter(contact=contact, parenttype="CRM Deal")
        .exclude(parent_deal__isnull=True)
        .values_list("parent_deal_id", flat=True)
        .distinct()
    )
    if not names:
        return []
    return list(deal_queryset.filter(name__in=names).values(*LINKED_DEAL_FIELDS))
