"""A ToDo on a Lead or a Deal moves its owner (specs/ASSIGNMENTS.md "Deferred seams"; old
`crm_app/async_signals.py:243-252`, `:383-404`; upstream `crm/api/todo.py`).

- A new assignment, unless it is born Cancelled, makes the assignee the record's owner: the
  latest assignment owns the record, as `assign_to` does.
- An assignment that becomes Cancelled clears the owner (upstream accepts that removing one
  of several assignees clears it too).

A bare `update()`, as upstream's `frappe.db.set_value(..., update_modified=False)`: no save,
no hooks, `modified` untouched. The notification half is `activities/todo_notifications.py`.
"""

from django.db.models.signals import post_save

OWNER_FIELD = {"CRM Lead": "lead_owner", "CRM Deal": "deal_owner"}


def _set_owner(reference_type: str, reference_name: str, user) -> None:
    from core.doctypes import model_for_doctype

    model = model_for_doctype(reference_type)
    if model is not None:
        model._default_manager.filter(pk=reference_name).update(
            **{f"{OWNER_FIELD[reference_type]}_id": user}
        )


def on_todo_write(sender, instance, created, **kwargs):
    if instance.reference_type not in OWNER_FIELD:
        return
    if not (instance.reference_name and instance.allocated_to_id):
        return
    if created:
        if instance.status != "Cancelled":
            _set_owner(instance.reference_type, instance.reference_name, instance.allocated_to_id)
        return
    previous = getattr(instance, "_previous_status", None)
    if previous != instance.status and instance.status == "Cancelled":
        _set_owner(instance.reference_type, instance.reference_name, None)


def on_contact_save(sender, instance, raw=False, **kwargs):
    """PE-51: a contact's save copies its `email_id` and `mobile_no` onto each deal where it is
    the primary contact (upstream `crm/api/contact.py:9-26`, the Contact `validate` hook), by
    `update()` as upstream's `frappe.db.set_value`: no deal save and no hooks, but the deal's
    `modified` and `modified_by` are stamped with the contact's writer, as `set_value` does
    (v15 `database.py:769-778`, `:931-953`). Whether that writer may read the deal does not
    matter, as upstream."""
    from django.utils import timezone

    from sales.models import CRMContacts, CRMDeal

    deals = CRMContacts._default_manager.filter(contact=instance, is_primary=True).values_list(
        "parent_deal_id", flat=True
    )
    CRMDeal._default_manager.filter(pk__in=list(deals)).exclude(
        email=instance.email_id, mobile_no=instance.mobile_no
    ).update(
        email=instance.email_id,
        mobile_no=instance.mobile_no,
        modified=timezone.now(),
        modified_by_id=instance.modified_by_id,
    )


def connect_signals() -> None:
    from activities.models import ToDo
    from contacts.models import Contact

    post_save.connect(on_todo_write, sender=ToDo, dispatch_uid="sales.todo.owner")
    post_save.connect(on_contact_save, sender=Contact, dispatch_uid="sales.contact.deals")
