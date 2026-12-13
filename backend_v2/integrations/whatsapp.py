"""WhatsApp conversations on leads and deals (specs/INTEGRATIONS.md §3.5, §5; old
`backend/crm_app/integrations/whatsapp/`; upstream `crm/api/whatsapp.py`). Nothing is sent:
there is no provider (`WhatsAppMessage`)."""

from __future__ import annotations

import logging

from django.conf import settings
from django.utils.html import escape

from activities.assignment import get_assigned_users
from activities.permissions import CommunicationRules
from activities.phone import get_contact_lead_or_deal_from_number
from core import realtime
from core.doctypes import model_for_doctype
from core.exceptions import DoesNotExistError, PermissionError
from core.query import by_name
from core.resources import rules_for
from core.roles import has_crm_role
from core.translate import _
from notifications.services import notify_user

from .models import WhatsAppMessage

logger = logging.getLogger(__name__)

REACTION = "reaction"

#: What the old list answered of each message, in its order; the rest is `_enrich`'s.
MESSAGE_FIELDS = (
    "name", "type", "to", "from", "content_type", "message_type", "attach", "template",
    "use_template", "message_id", "is_reply", "reply_to_message_id", "creation", "message",
    "status", "reference_doctype", "reference_name", "template_parameters",
    "template_header_parameters",
)


# -- who ----------------------------------------------------------------------------------------


def check_enabled() -> None:
    """What the three that write ask first. Reading does not: a conversation stays readable when
    WhatsApp is turned off."""
    if not settings.ENABLE_WHATSAPP:
        raise PermissionError(
            _("WhatsApp is not enabled for this deployment."), title=_("Not Permitted")
        )


def check_role(user) -> None:
    """The three CRM roles, and Administrator by name (PE-74)."""
    if not has_crm_role(user):
        raise PermissionError(
            _("Only sales users can access WhatsApp features."), title=_("Not Permitted")
        )


def record_for(user, doctype: str, name: str):
    """The role, then the record, then read on it, as the old `validate_access`; None when no
    record is named."""
    check_role(user)
    if not doctype or not name:
        return None
    model = model_for_doctype(doctype)
    record = by_name(model, name).first() if model else None
    if record is None:
        raise DoesNotExistError(
            _("Reference document {0} {1} does not exist.").format(doctype, name)
        )
    rules = rules_for(model)
    if rules is not None and rules.has_object_rule(user, record, "read") is False:
        raise PermissionError(
            _("Not permitted to access reference document {0} {1}.").format(doctype, name),
            title=_("Not Permitted"),
        )
    return record


def _answered_message(user, name: str) -> WhatsAppMessage:
    """The message a reply or a reaction is to: it exists, the caller reads it, and its record is
    asked too, since answering reaches that record."""
    original = by_name(WhatsAppMessage, name).first()
    if original is None:
        raise DoesNotExistError(_("Referenced WhatsApp message does not exist."))
    if CommunicationRules.has_object_rule(user, original, "read") is False:
        raise PermissionError(
            _("Not permitted to access the referenced WhatsApp message."), title=_("Not Permitted")
        )
    record_for(user, original.reference_doctype, original.reference_name)
    return original


# -- the three that write ------------------------------------------------------------------------


def create_message(
    doctype, name, *, user, message="", to="", attach="", reply_to="", content_type="text"
) -> str:
    check_enabled()
    record_for(user, doctype, name)
    row = WhatsAppMessage(
        reference_doctype=doctype, reference_name=str(name), message=message or attach or "",
        attach=attach or "", content_type=content_type or "", **{"to": to or ""},
    )
    if reply_to:
        row.is_reply = True
        row.reply_to_message_id = _link_to(_answered_message(user, reply_to))
    row.save(user=user)
    return row.pk


def create_template_message(doctype, name, *, user, template, to) -> str:
    check_enabled()
    record_for(user, doctype, name)
    row = WhatsAppMessage(
        reference_doctype=doctype, reference_name=str(name), message_type="Template",
        message=_("Template message"), use_template=True, template=template or "", **{"to": to or ""},
    )
    row.save(user=user)
    return row.pk


def react(message_name, *, user, emoji) -> str:
    """The role is asked before the message is looked for."""
    check_enabled()
    check_role(user)
    original = _answered_message(user, message_name)
    other_party = getattr(original, "from") if original.type == "Incoming" else original.to
    row = WhatsAppMessage(
        reference_doctype=original.reference_doctype, reference_name=original.reference_name,
        message=emoji or "", content_type=REACTION, reply_to_message_id=_link_to(original),
        **{"to": other_party},
    )
    row.save(user=user)
    return row.pk


def _link_to(original: WhatsAppMessage) -> str:
    """PE-85: what a reply or a reaction is found by."""
    return original.message_id or original.pk


# -- the conversation ----------------------------------------------------------------------------


def conversation(doctype: str, name: str, *, user) -> list[dict]:
    """The record's messages, oldest first; a deal's after its lead's, which the caller must read
    too."""
    record = record_for(user, doctype, name)
    records = [(doctype, record)]
    if doctype == "CRM Deal" and record.lead_id:
        records.insert(0, ("CRM Lead", record_for(user, "CRM Lead", record.lead_id)))

    rows, names = [], {}
    for of_doctype, of in records:
        names[of_doctype, str(of.pk)] = _other_party(of_doctype, of)
        messages = WhatsAppMessage.objects.filter(
            reference_doctype=of_doctype, reference_name=str(of.pk)
        ).order_by("creation")
        rows += [{field: getattr(message, field) for field in MESSAGE_FIELDS} for message in messages]
    return _enrich(rows, names)


def _other_party(doctype: str, record) -> str:
    """`get_from_name`: a lead by its first and last name; a deal by its primary contact's name
    or number, or by its lead's name when it has no contacts."""
    if doctype == "CRM Lead":
        return " ".join(part for part in (record.first_name, record.last_name) if part)
    contacts = list(record.contacts.all())
    if not contacts:
        return record.lead_name
    primary = next((contact for contact in contacts if contact.is_primary), None)
    return (primary.full_name or primary.mobile_no) if primary else ""


def _enrich(rows: list[dict], names: dict) -> list[dict]:
    """PE-68: who wrote each message, the newest reaction to it, and what it answers. An original
    is looked for among these rows alone, by the provider's id or by name (PE-85)."""

    def written_by(row, answering):
        record = answering["reference_doctype"], answering["reference_name"]
        return names[record] if row["from"] else _("You")

    originals = {}
    for row in rows:
        row["from_name"] = written_by(row, row)
        originals[row["name"]] = row
        if row["message_id"]:
            originals[row["message_id"]] = row

    for row in rows:
        original = originals.get(row["reply_to_message_id"])
        if original is None:
            continue
        if row["content_type"] == REACTION:
            original["reaction"] = row["message"]
        elif row["is_reply"]:
            is_template = original["message_type"] == "Template"
            row.update(
                reply_message=original["template"] if is_template else original["message"],
                header="",
                footer="",
                reply_to=original["name"],
                reply_to_type=original["type"],
                reply_to_from=written_by(original, row),
            )
    return [row for row in rows if row["content_type"] != REACTION]


# -- a new message (`WhatsAppMessage.save`) --------------------------------------------------------


def resolve_reference(message: WhatsAppMessage) -> None:
    """A message that names no record gets the one its number belongs to. One whose number
    cannot be looked up is kept without."""
    if message.reference_doctype and message.reference_name:
        return
    number = getattr(message, "from") if message.type == "Incoming" else message.to
    if not number:
        return
    try:
        name, doctype = get_contact_lead_or_deal_from_number(number)
    except Exception:
        logger.warning("whatsapp: the record of a number could not be looked up", exc_info=True)
        return
    if name and doctype:
        message.reference_doctype, message.reference_name = doctype, str(name)


def announce(message: WhatsAppMessage) -> None:
    """To every open screen; each asks for the conversation again if it shows that record."""
    realtime.publish(
        "whatsapp_message",
        {
            "reference_doctype": message.reference_doctype,
            "reference_name": message.reference_name,
        },
    )


def notify_assignees(message: WhatsAppMessage, *, user) -> None:
    """PE-70: an incoming message, to each assignee of its record; the bell opens the record."""
    doctype, name = message.reference_doctype, message.reference_name
    if message.type != "Incoming" or not doctype or not name:
        return
    for assignee in get_assigned_users(doctype, name):
        notify_user(
            {
                "owner": message.owner_id,
                "assigned_to": assignee,
                "notification_type": "WhatsApp",
                "message": message.message,
                "notification_text": notification_text(doctype, name),
                "reference_doctype": message.DOCTYPE,
                "reference_docname": message.pk,
                "redirect_to_doctype": doctype,
                "redirect_to_docname": name,
            },
            user=user,
        )


def notification_text(doctype: str, name: str) -> str:
    """Upstream's markup (`crm/api/whatsapp.py:59-72`), the two names escaped."""
    said = doctype[4:].lower() if doctype.startswith("CRM ") else doctype
    received = _("received a whatsapp message in {0}").format(escape(said))
    return (
        '\n            <div class="mb-2 leading-5 text-ink-gray-5">\n'
        f'                <span class="font-medium text-ink-gray-9">{_("You")}</span>\n'
        f"                <span>{received}</span>\n"
        f'                <span class="font-medium text-ink-gray-9">{escape(name)}</span>\n'
        "            </div>\n        "
    )
