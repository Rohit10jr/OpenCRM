"""A deal's contacts panel: add, remove, set primary, list (specs/SALES.md §3, milestone 8).

Ported from the old `crm_app/api/deal.py:23-120` (upstream `crm_deal.py:358-388`,
`crm_deal/api.py`). The three changes need write on the deal; a missing deal answers the same
403 as a refused one, with upstream's sentence. Listing needs read on the deal (the record
route's 404 and 403), where upstream asks nothing.
"""

from __future__ import annotations

from django.db import transaction

from core.exceptions import PermissionError as APIPermissionError
from core.translate import _

from .models import CRMContacts, CRMDeal


def deal_for_write(rules, user, name: str, denial: str) -> CRMDeal:
    """`frappe.has_permission("CRM Deal", "write", deal)` with upstream's sentence; a missing
    deal answers the same (old `api/deal.py:30-37`)."""
    deal = CRMDeal._default_manager.filter(pk=name).first()
    if deal is None or rules.has_object_rule(user, deal, "write") is False:
        raise APIPermissionError(_(denial))
    return deal


def _rows(deal) -> list[dict]:
    return [
        {"contact": row.contact_id, "is_primary": row.is_primary}
        for row in deal.contacts.all().order_by("idx", "pk")
    ]


def _write_rows(deal, rows: list[dict], *, user) -> None:
    """`deal.contacts = [...]; deal.save()`: the rows replaced, then the deal saved, so its
    validate (primary contact, its email and mobile) runs over them. Through the shared row
    writer, as the old `replace_children`: a missing contact is "Could not find Row #n: ..."
    (417) before any row is touched."""
    from core.children import child_table_specs, replace_children

    from .serializers import CRMDealSerializer

    spec = child_table_specs(CRMDeal, CRMDealSerializer.CHILD_TABLES)["contacts"]
    with transaction.atomic():
        replace_children(deal, "contacts", spec, rows, user=user)
        deal.refresh_from_db()
        deal.save(user=user)


def add_contact(deal: CRMDeal, contact: str, *, user) -> bool:
    """Upstream `crm_deal.py:358-366`: appended, with no check for a duplicate."""
    _write_rows(deal, _rows(deal) + [{"contact": contact}], user=user)
    return True


def remove_contact(deal: CRMDeal, contact: str, *, user) -> bool:
    """Upstream `crm_deal.py:369-377`."""
    _write_rows(deal, [row for row in _rows(deal) if row["contact"] != contact], user=user)
    return True


def set_primary_contact(deal: CRMDeal, contact: str, *, user) -> bool:
    """Upstream `crm_deal.py:380-388`: the named contact becomes primary and the rest are
    demoted; a contact not on the deal demotes every row and clears the deal's details."""
    with transaction.atomic():
        deal._row_writer = user
        deal.set_primary_contact(contact, user=user)
        deal.save(user=user)
    return True


def get_deal_contacts(deal: CRMDeal) -> list[dict]:
    """`crm_deal/api.py`: the panel's rows, each contact flattened to six keys; a repeated
    contact is listed once and a row whose contact is gone is skipped."""
    from contacts.models import Contact

    rows = (
        CRMContacts._default_manager.filter(parent_deal=deal)
        .exclude(contact__isnull=True)
        .order_by("idx", "pk")
        .values_list("contact_id", "is_primary")
    )
    seen: set[str] = set()
    result = []
    for contact_name, is_primary in rows:
        if contact_name in seen:
            continue
        seen.add(contact_name)
        contact = Contact._default_manager.filter(pk=contact_name).first()
        if contact is None:
            continue
        result.append({
            "name": contact.pk,
            "image": contact.image,
            "full_name": contact.full_name,
            "email": contact.email_id,
            "mobile_no": contact.mobile_no,
            "is_primary": is_primary,
        })
    return result
