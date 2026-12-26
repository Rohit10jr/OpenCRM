"""The bell, mark-as-read and `notify_user` (specs/NOTIFICATIONS.md sections 4-5).

Ported from `backend/crm_app/api/notifications.py` and `backend/crm_app/async_signals.py:
319-338` (upstream `crm/api/notifications.py`, `crm_notification.py:notify_user`). The user
is an argument (S16).
"""

from __future__ import annotations

from django.db.models import Q

from accounts.models import User

from .models import CRMNotification

BELL_COLUMNS = (
    "creation",
    "from_user",
    "type",
    "to_user",
    "read",
    "message",
    "notification_text",
    "notification_type_doctype",
    "notification_type_doc",
    "reference_doctype",
    "reference_name",
)


def get_hash(notification: dict) -> str:
    """`crm/api/notifications.py:57-69`. The `"has been removed by"` test sniffs the
    message's wording, as upstream: the frontend routes on the result."""
    _hash = ""
    if notification["type"] == "Mention" and notification["notification_type_doc"]:
        _hash = "#" + notification["notification_type_doc"]

    if notification["type"] == "WhatsApp":
        _hash = "#whatsapp"

    if (
        notification["type"] == "Assignment"
        and notification["notification_type_doctype"] == "CRM Task"
    ):
        _hash = "#tasks"
        if "has been removed by" in (notification["message"] or ""):
            _hash = ""
    return _hash


def get_notifications(queryset, user) -> list[dict]:
    """The caller's bell, newest first. `queryset` is the resource's, already narrowed by
    its list rule; `to_user = caller` is stated for everyone, Administrator included, whose
    rule is unrestricted (FINDINGS 61; upstream filters on the session user)."""
    rows = list(
        queryset.filter(to_user=user.name).order_by("-creation").values(*BELL_COLUMNS)
    )
    senders = {row["from_user"] for row in rows if row["from_user"]}
    # The senders' names are what the bell shows, whoever may read their User rows, as
    # upstream's `frappe.get_value("User", ..., "full_name")`.
    full_names = dict(
        User._default_manager.filter(name__in=senders).values_list("name", "full_name")
    )

    notifications = []
    for row in rows:
        is_deal = row["reference_doctype"] == "CRM Deal"
        notifications.append(
            {
                "creation": row["creation"],
                "from_user": {
                    "name": row["from_user"],
                    "full_name": full_names.get(row["from_user"]),
                },
                "type": row["type"],
                "to_user": row["to_user"],
                "read": row["read"],
                "hash": get_hash(row),
                "notification_text": row["notification_text"],
                "notification_type_doctype": row["notification_type_doctype"],
                "notification_type_doc": row["notification_type_doc"],
                "reference_doctype": "deal" if is_deal else "lead",
                "reference_name": row["reference_name"],
                "route_name": "Deal" if is_deal else "Lead",
            }
        )
    return notifications


def mark_as_read(queryset, user, doc: str | None = None) -> None:
    """`crm/api/notifications.py:52-64`: the caller's unread notifications, or those
    raised by one comment or document. Saved one by one, so each publishes (milestone 2)."""
    rows = queryset.filter(to_user=user.name, read=False)
    if doc:
        rows = rows.filter(Q(comment=doc) | Q(notification_type_doc=doc))
    for notification in list(rows):
        notification.read = True
        notification.save(user=user)


def notify_user(notification: dict, *, user) -> CRMNotification | None:
    """`crm_notification.py:notify_user`: never notify yourself, never twice.

    `notification` carries upstream's keys (`owner`, `assigned_to`, `notification_type`,
    `message`, `notification_text`, `reference_doctype`, `reference_docname`,
    `redirect_to_doctype`, `redirect_to_docname`); `user` is who saves it."""
    if notification["owner"] == notification["assigned_to"]:
        return None
    values = {
        "from_user_id": notification["owner"],
        "to_user_id": notification["assigned_to"],
        "type": notification["notification_type"],
        "message": notification["message"],
        "notification_text": notification["notification_text"],
        "notification_type_doctype": notification["reference_doctype"],
        "notification_type_doc": notification["reference_docname"],
        "reference_doctype": notification["redirect_to_doctype"],
        "reference_name": notification["redirect_to_docname"],
    }
    if CRMNotification._default_manager.filter(**values).exists():
        return None
    created = CRMNotification(**values)
    created.save(user=user)
    return created
