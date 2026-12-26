"""Converting a lead into a deal (specs/SALES.md §3, milestone 7).

Ported from the old `crm_app/conversion.py` (upstream `crm_lead.py`: `convert_to_deal`
:489-510, `create_contact` :203-238, `create_organization` :240-262, `contact_exists` :278-301,
`create_deal` :303-378). One transaction: a lead marked converted with no deal is worse than a
failed conversion.

Upstream writes the lead with `db_set` throughout: no validation and no status change log row,
so the move to "Qualified" logs nothing. The Django equivalent is a queryset `update()`.
"""

from __future__ import annotations

from django.db import transaction

from core.exceptions import ValidationError
from core.translate import _

#: `crm_lead.py:18`: the only renamed field.
LEAD_DEAL_FIELD_MAP = {"lead_owner": "deal_owner"}

#: `crm_lead.py:307-329`: identity, audit, status and SLA columns never copy across; the SLA
#: block is added back by `create_deal` when the lead was responded to.
RESTRICTED_MAP_FIELDS = frozenset({
    "name", "naming_series", "creation", "owner", "modified", "modified_by", "idx", "docstatus",
    "status", "email", "mobile_no", "phone", "sla", "sla_status", "response_by",
    "first_response_time", "first_responded_on", "communication_status", "sla_creation",
    "status_change_log",
})

#: Not upstream: these are real columns on both models here, where Frappe keeps them off the
#: field list, so a plain copy would clone the lead's assignee cache onto the deal.
_UNDERSCORE_FIELDS = frozenset({"_assign", "_liked_by", "_comments", "_user_tags"})


def contact_exists(lead, throw: bool = True):
    """`crm_lead.py:278-301`: a Contact already holding the lead's email, else its phone, else
    its mobile number. None: `False`. Found and `throw`: "Contact already exists with
    {Email|Phone|Mobile No}: {value}". Found, no `throw`: the contact's name."""
    from contacts.models import ContactEmail, ContactPhone

    email_row = ContactEmail._default_manager.filter(email_id=lead.email).first() if lead.email else None
    phone_row = ContactPhone._default_manager.filter(phone=lead.phone).first() if lead.phone else None
    mobile_row = ContactPhone._default_manager.filter(phone=lead.mobile_no).first() if lead.mobile_no else None
    row = email_row or phone_row or mobile_row
    if not row:
        return False
    if email_row:
        label, value = "Email", lead.email
    elif phone_row:
        label, value = "Phone", lead.phone
    else:
        label, value = "Mobile No", lead.mobile_no
    if throw:
        raise ValidationError(_("Contact already exists with {0}: {1}").format(label, value))
    return row.parent_contact_id


def update_lead_contact(lead, contact_name) -> None:
    """`crm_lead.py:264-276`: the matched contact's details copied back onto the lead
    (`db.set_value`: no validation, no `modified`)."""
    from contacts.models import Contact
    from sales.models import CRMLead

    contact = Contact._default_manager.get(pk=contact_name)
    CRMLead._default_manager.filter(pk=lead.pk).update(
        salutation=contact.salutation,
        first_name=contact.first_name,
        last_name=contact.last_name,
        email=contact.email_id,
        mobile_no=contact.mobile_no,
    )


def create_contact(lead, existing_contact=None, *, user, throw: bool = True):
    """`crm_lead.py:203-238`: the given or matching contact (its details copied onto the lead),
    else a new Contact with the lead's email, phone and mobile rows."""
    from contacts.models import Contact, ContactEmail, ContactPhone

    existing = existing_contact or contact_exists(lead, throw)
    if existing:
        update_lead_contact(lead, existing)
        return existing
    contact = Contact(
        first_name=lead.first_name or lead.lead_name,
        last_name=lead.last_name,
        gender=lead.gender,
        salutation=lead.salutation,
        designation=lead.job_title,
        company_name=lead.organization,
        image=lead.image or "",
    )
    contact.save(user=user)
    if lead.email:
        ContactEmail(parent_contact=contact, email_id=lead.email, is_primary=True).save(user=user)
    if lead.phone:
        ContactPhone(parent_contact=contact, phone=lead.phone, is_primary_phone=True).save(user=user)
    if lead.mobile_no:
        ContactPhone(parent_contact=contact, phone=lead.mobile_no, is_primary_mobile_no=True).save(user=user)
    contact.refresh_from_db()
    contact.save(user=user)
    return contact.pk


def create_organization(lead, existing_organization=None, *, user):
    """`crm_lead.py:240-262`: `None` when the lead names none; else the given one or the one of
    that name (recorded on the lead), else a new one."""
    from contacts.models import CRMOrganization
    from sales.models import CRMLead

    if not lead.organization and not existing_organization:
        return None
    existing = existing_organization or (
        CRMOrganization._default_manager.filter(organization_name=lead.organization)
        .values_list("pk", flat=True)
        .first()
    )
    if existing:
        CRMLead._default_manager.filter(pk=lead.pk).update(organization=existing)
        return existing
    organization = CRMOrganization(
        organization_name=lead.organization,
        website=lead.website,
        territory_id=lead.territory_id,
        industry_id=lead.industry_id,
        annual_revenue=lead.annual_revenue,
    )
    organization.save(user=user)
    return organization.pk


def _copyable_fields(lead_model, deal_model) -> dict[str, str]:
    """Lead field -> deal field, for everything that carries over. Custom-field matching
    (upstream `crm_lead.py:519-550`) is not in the old backend and not part of this rebuild."""
    deal_names = {f.name for f in deal_model._meta.get_fields() if getattr(f, "concrete", False)}
    mapping: dict[str, str] = {}
    for field in lead_model._meta.get_fields():
        if not getattr(field, "concrete", False):
            continue
        name = field.name
        if name in RESTRICTED_MAP_FIELDS or name in _UNDERSCORE_FIELDS:
            continue
        target = LEAD_DEAL_FIELD_MAP.get(name, name)
        if target in deal_names:
            mapping[name] = target
    return mapping


def create_deal(lead, contact, organization, overrides: dict | None = None, *, user):
    """`crm_lead.py:303-378`, as the old backend: the seven SLA fields (with `sla`) are copied
    when the lead was responded to; the lead's assignees, except the deal owner, are carried."""
    from activities.assignment import get_assigned_users
    from sales.models import CRMContacts, CRMDeal

    payload: dict = {}
    for source, target in _copyable_fields(type(lead), CRMDeal).items():
        if target == "organization":
            # Free text on the lead, a Link on the deal: the resolved organization replaces it.
            continue
        field = type(lead)._meta.get_field(source)
        payload[f"{target}_id" if field.is_relation else target] = getattr(
            lead, f"{source}_id" if field.is_relation else source
        )
    payload["organization_id"] = organization
    payload["lead_id"] = lead.pk
    if lead.first_responded_on:
        payload.update(
            sla_id=lead.sla_id,
            sla_creation=lead.sla_creation,
            response_by=lead.response_by,
            sla_status=lead.sla_status,
            communication_status_id=lead.communication_status_id,
            first_response_time=lead.first_response_time,
            first_responded_on=lead.first_responded_on,
        )
    if overrides:
        payload.update(overrides)
    deal = CRMDeal(**payload)
    deal.save(user=user)
    if contact:
        CRMContacts(parent_deal=deal, contact_id=contact, is_primary=True).save(user=user)
        deal.sync_contact_fields(user=user)
    user_name = getattr(user, "pk", user)
    for assignee in get_assigned_users("CRM Lead", lead.pk):
        if assignee and assignee != deal.deal_owner_id:
            deal.assign_agent(assignee, by=user_name)
    return deal


@transaction.atomic
def convert_to_deal(lead, *, user, deal: dict | None = None, existing_contact=None, existing_organization=None):
    """`crm_lead.py:489-510`. The caller has checked write on the lead. Returns the deal."""
    from sales.models import CRMLead, CRMLeadStatus
    from sla.models import CRMCommunicationStatus

    updates: dict = {"converted": True}
    if CRMLeadStatus._default_manager.filter(pk="Qualified").exists():
        updates["status_id"] = "Qualified"
    if lead.sla_id and CRMCommunicationStatus._default_manager.filter(pk="Replied").exists():
        updates["communication_status_id"] = "Replied"
    CRMLead._default_manager.filter(pk=lead.pk).update(**updates)
    lead.refresh_from_db()
    contact = create_contact(lead, existing_contact, user=user, throw=False)
    organization = create_organization(lead, existing_organization, user=user)
    lead.refresh_from_db()
    return create_deal(lead, contact, organization, deal, user=user)
