"""Sending an email from a lead or a deal (specs/ACTIVITIES.md §3.7, §4; act-9): the old
`frappe.core.doctype.communication.email.make`, its endpoint (`backend/crm_app/api/communication.py:76-193`,
`make` and `_send`) and its model half (`backend/crm_app/communication.py:85-685`: the row, the
attachments, the account stamp, the message, the send). Upstream: `email.py` (`_make`,
`validate_email`, `add_attachments`), `mixins.py` (the recipient lists, the From, the account),
`email_body.py` (Message-ID, `replace_sender`, In-Reply-To).

Two doors call `make`. `core.mixins.SendEmailMixin` (`POST leads/<name>/send-email/`,
`POST deals/<name>/send-email/`) asks the record's own rule for **read** first, as the old
`_require_reference`; `CommunicationViewSet.send_email` (`POST communications/send-email/`) is
the send naming no record, which asks for a CRM role first (PE-63) and nothing else, as
the old `if doctype and name`.

- **The row is saved before the account check** (old `communication.py:102-105`): a deployment
  with no outgoing account still records what the user typed, and answers 417 with upstream's
  sentence. `make` therefore runs no transaction around the send.
- **The account** is `core.mail.find_outgoing_account`, in the old order (the saved Email
  Account steps through CONFIGURATION's provider, then the settings account), recorded on the
  row by `update()` when it is a saved one (`outgoing_account_for`). **The connection** is
  `core.mail.open_backend`, imported here by name: the tests patch `activities.mail.open_backend`.
- **Celery is the queue** (`activities.send_communication_email`, retried on a transport error);
  `now` sends inside the request, and a transport error is then 417 "Could not send the email:
  {exc}".
- **The sent stamp is `communication_date`**, claimed under `select_for_update` before the
  message goes out and released when the send raises, so two deliveries cannot both send.
- **"Send me a copy"** goes to the caller's own address, or the sender's for Administrator and
  Guest, resolved here and carried into the task as an address.
- `Message-ID` (stored without its angle brackets), `In-Reply-To` from the answered row, and
  the subject's line breaks joined in the header only (KNOWN_ISSUES §7).
- A name in `attachments` that names no File is skipped; a copied file whose bytes are not on
  disk is left out of the message. Both log a warning and the email still goes, as `backend/`.

Not ported, as `backend/`: read receipts, print formats, `send_after`, unsubscribe lists (so
`emails_not_sent_to` is always ""), inbound mail, and Email Queue as a table. `email_template`
is accepted and not stored.
"""

from __future__ import annotations

import email.utils
import logging
import mimetypes
import smtplib
from email.utils import formataddr, parseaddr
from urllib.parse import urlsplit

from django.conf import settings
from django.core.mail import EmailMultiAlternatives
from django.db import transaction
from django.utils import timezone
from django.utils.html import strip_tags

from accounts.roles import ADMINISTRATOR, GUEST
from core.exceptions import OutgoingEmailError, throw
from core.mail import find_outgoing_account, open_backend
from core.models import validate_email_address
from core.query import parse_json_param
from core.translate import _

logger = logging.getLogger(__name__)

#: `frappe.STANDARD_USERS`, matched case-insensitively (old `communication.py:75-77`, `:159-164`).
STANDARD_USERS = ("guest", "administrator")


def _cint(value) -> int:
    """`frappe.utils.cint` (old `api/communication.py:69-73`): `1`, `"1"`, `true`."""
    if isinstance(value, str):
        return 1 if value.strip().lower() in ("1", "true", "yes") else 0
    return 1 if value else 0


# --- addresses (old `communication.py:85-182`) ---------------------------------------------


def _split_emails(raw) -> list[str]:
    """`frappe.utils.split_emails`: a comma- or newline-separated string, or a list."""
    if not raw:
        return []
    if isinstance(raw, (list, tuple)):
        entries = [str(item) for item in raw]
    else:
        entries = str(raw).replace("\n", ",").split(",")
    return [entry.strip() for entry in entries if entry and entry.strip()]


def list_to_str(value) -> str:
    """`frappe.utils.list_to_str`: the composer joins with ", " itself; other callers send a list."""
    if value is None:
        return ""
    if isinstance(value, (list, tuple)):
        return ", ".join(str(item).strip() for item in value if str(item).strip())
    return str(value)


def bare_address(value: str) -> str:
    """`parse_addr(value)[1]`: `Jane <jane@x.test>` -> `jane@x.test`."""
    return parseaddr(value or "")[1]


def _deduped(entries: list[str]) -> list[tuple[str, str]]:
    """`[(lowercased bare address, the entry as written)]`, first spelling wins, in the order
    written (old `:114-130`; upstream's `set` would reorder the header)."""
    seen: set[str] = set()
    out: list[tuple[str, str]] = []
    for entry in entries:
        address = bare_address(entry).lower()
        if not address or address in seen:
            continue
        seen.add(address)
        out.append((address, entry))
    return out


def copy_address_for(user, sender: str) -> str:
    """`mail_cc(include_sender=True)` (`mixins.py:88-93`; old `:133-144`): the caller's own
    address; the sender's for Administrator and Guest, who have no mailbox."""
    if user.name in (ADMINISTRATOR, GUEST):
        return bare_address(sender)
    return user.email or user.name or bare_address(sender)


def _recipient_lists(communication, copy_to: str | None = None):
    """`mail_recipients` / `mail_cc` / `mail_bcc` (old `:147-182`): `cc` and `bcc` each lose
    what `to` has (an address in both `cc` and `bcc` is addressed twice, as upstream);
    `copy_to` joins `cc` on the message only; the standard users are dropped."""
    to = _deduped(_split_emails(communication.recipients))
    cc_entries = _split_emails(communication.cc)
    if copy_to:
        cc_entries.append(copy_to)
    cc = _deduped(cc_entries)
    bcc = _deduped(_split_emails(communication.bcc))

    def keep(pairs, *taken):
        blocked = {address for group in taken for address, _entry in group}
        return [entry for address, entry in pairs if address not in blocked and address not in STANDARD_USERS]

    return keep(to), keep(cc, to), keep(bcc, to)


# --- Message-ID (old `:190-206`) -------------------------------------------------------------


def site_domain() -> str:
    """`frappe.local.site`: `SITE_URL`'s host, without its port."""
    return urlsplit(settings.SITE_URL).hostname or "localhost"


def new_message_id() -> str:
    """`get_message_id()` (`email_body.py:517`), stored without the angle brackets."""
    return email.utils.make_msgid(domain=site_domain()).strip("<>")


# --- the row (old `:214-345`) ----------------------------------------------------------------


def validate_addresses(communication_type: str, communication_medium: str, *values) -> None:
    """`email.py:validate_email`: only an emailed `Communication` is held to address syntax;
    417 "<addr> is not a valid Email Address" (`InvalidEmailAddressError`)."""
    if communication_type != "Communication" or communication_medium != "Email":
        return
    for value in values:
        for address in _split_emails(value):
            validate_email_address(address)


def formatted_email(user) -> str:
    """`get_formatted_email(frappe.session.user)` (old `:231-244`): `Full Name <email>`, the
    bare address without a full name, the user's name without an email."""
    address = user.email or str(user.name)
    return formataddr((user.full_name, address)) if user.full_name else address


def create_communication(
    *, doctype=None, name=None, content=None, subject=None, sent_or_received="Sent", sender=None,
    sender_full_name=None, recipients=None, communication_medium="Email", attachments=None, cc=None,
    bcc=None, communication_type=None, in_reply_to=None, user,
):
    """`_make`'s first half (old `:247-301`): the addresses checked, then the row validated by
    Communication's serializer and saved as the caller, as the old one went through the
    registry serializer (`:280-301`): a value of the wrong type or too long is 417 with the
    field's message. The caller was already asked about the record, where the decision belongs."""
    from activities.serializers import CommunicationSerializer

    communication_type = communication_type or "Communication"
    recipients, cc, bcc = list_to_str(recipients), list_to_str(cc), list_to_str(bcc)
    validate_addresses(communication_type, communication_medium, recipients, cc, bcc)
    serializer = CommunicationSerializer(
        data={
            "subject": subject or "",
            "content": content or "",
            "sender": sender or "",
            "sender_full_name": sender_full_name or "",
            "recipients": recipients,
            "cc": cc,
            "bcc": bcc,
            "communication_medium": communication_medium or "",
            "sent_or_received": sent_or_received or "",
            "reference_doctype": doctype or "",
            "reference_name": str(name) if name else "",
            "communication_type": communication_type,
            "message_id": new_message_id(),
            "in_reply_to": in_reply_to or "",
            "has_attachment": bool(attachments),
        },
        context={"user": user},
    )
    serializer.is_valid(raise_exception=True)
    return serializer.save(user=user)


def add_attachments(communication, attachments, *, user) -> int:
    """`email.py:add_attachments` (old `:304-345`): each File named is copied onto the
    Communication as a new row at the same URL; a name that is not a string or names no File
    is skipped with a warning (upstream crashes there). Answers how many were copied."""
    from activities.models import File

    copied = 0
    for attachment in attachments or []:
        if not isinstance(attachment, str):
            continue
        source = File._default_manager.filter(pk=attachment).first()
        if source is None:
            logger.warning("Communication %s: attachment %r no longer exists, skipped", communication.pk, attachment)
            continue
        File(
            file_url=source.file_url,
            file_name=source.file_name,
            is_private=source.is_private,
            file_size=source.file_size,
            attached_to_doctype="Communication",
            attached_to_name=str(communication.pk),
            folder="Home/Attachments",
        ).save(user=user)
        copied += 1
    return copied


# --- the account (old `:448-472`) ------------------------------------------------------------


def outgoing_account_for(communication):
    """`mixins.py:get_outgoing_email_account`: the stamped account, else the lookup, stamped
    by `update()` (not an edit: no `modified`) on a sent row when it is a saved account. The
    settings account has no row, so it is never stamped."""
    from activities.models import Communication
    from configuration.models import EmailAccount

    if communication.email_account:
        return EmailAccount._default_manager.filter(pk=communication.email_account).first()
    account = find_outgoing_account(communication.sender, communication.reference_doctype)
    saved = getattr(account, "pk", None)
    if account is not None and saved and communication.sent_or_received == "Sent":
        Communication._default_manager.filter(pk=communication.pk).update(email_account=saved)
        communication.email_account = saved
    return account


# --- the message (old `:480-586`) ------------------------------------------------------------


def attachment_path(file_url: str):
    """The file a local `file_url` names, when it is on disk; else None (a remote URL, a
    path outside its folder, missing bytes)."""
    from activities.files import path_for_url

    path = path_for_url(file_url)
    return path if path is not None and path.is_file() else None


def sender_with_displayname(communication, account) -> str:
    """`get_mail_sender_with_displayname` + `replace_sender` (old `:504-520`): the sender's
    full name, else the account's name, else "Notification"; the sender's address, else the
    account's, and always the account's under `always_use_account_email_id_as_sender`."""
    display = communication.sender_full_name or account.email_account_name or "Notification"
    address = bare_address(communication.sender) or account.email_id
    if account.always_use_account_email_id_as_sender:
        address = account.email_id
    return formataddr((display, address))


def build_message(communication, account, copy_to: str | None = None):
    """`sendmail_input_dict` + `EmailBody` (old `:523-586`), or None when nobody is addressed.
    HTML with a text alternative; the attachments read from disk."""
    from activities.models import Communication, File

    to, cc, bcc = _recipient_lists(communication, copy_to=copy_to)
    if not (to or cc or bcc):
        return None

    headers = {}
    if communication.message_id:
        headers["Message-ID"] = f"<{communication.message_id}>"
    if communication.in_reply_to:
        parent = (
            Communication._default_manager.filter(pk=communication.in_reply_to)
            .values_list("message_id", flat=True)
            .first()
        )
        if parent:
            headers["In-Reply-To"] = f"<{parent}>"

    html = communication.content or ""
    # `sanitize_email_header` (`email_body.py:343`, `:376`, `:659`): Django refuses a header
    # with a line break, so a subject holding one was a 500 (KNOWN_ISSUES §7). The row keeps it.
    subject = "".join((communication.subject or "").strip().splitlines())
    message = EmailMultiAlternatives(
        subject=subject,
        body=strip_tags(html),
        from_email=sender_with_displayname(communication, account),
        to=to,
        cc=cc,
        bcc=bcc,
        headers=headers,
    )
    message.attach_alternative(html, "text/html")

    for attachment in File._default_manager.filter(
        attached_to_doctype="Communication", attached_to_name=str(communication.pk)
    ).order_by("creation", "pk"):
        path = attachment_path(attachment.file_url)
        if path is None:
            logger.warning(
                "Communication %s: attachment %s (%s) is not on disk, not attached",
                communication.pk, attachment.pk, attachment.file_url,
            )
            continue
        content_type = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
        message.attach(attachment.file_name or path.name, path.read_bytes(), content_type)
    return message


# --- the send (old `:634-685`, `api/communication.py:175-193`) --------------------------------


def send_communication(name: str, copy_to: str | None = None) -> bool:
    """Send a saved Communication; True when a message went out. Idempotent: the row is
    claimed (`communication_date`, under a row lock) before the send and released when the
    send raises, so a retry sends and a redelivery does not. Transport errors are raised: the
    task retries on them, the inline caller answers 417."""
    from activities.models import Communication

    with transaction.atomic():
        communication = Communication._default_manager.select_for_update().filter(pk=name).first()
        if communication is None:
            logger.warning("Communication %s no longer exists, not sending", name)
            return False
        if communication.communication_date:
            return False
        account = outgoing_account_for(communication)
        if account is None:
            logger.warning("Communication %s: no outgoing Email Account, not sending", name)
            return False
        message = build_message(communication, account, copy_to=copy_to)
        if message is None:
            return False
        Communication._default_manager.filter(pk=name).update(communication_date=timezone.now())

    try:
        message.connection = open_backend(account)
        message.send(fail_silently=False)
    except Exception:
        Communication._default_manager.filter(pk=name).update(communication_date=None)
        raise
    return True


def _send(communication, *, copy_to: str | None, now: int) -> None:
    """`_make`'s tail: refuse without an account (upstream's sentence, verbatim), then queue
    the send, or send now."""
    from activities import tasks

    if outgoing_account_for(communication) is None:
        raise OutgoingEmailError(
            _(
                "Unable to send mail because of a missing email account. "
                "Please setup default Email Account from Settings > Email Account"
            )
        )
    if not now:
        tasks.send_communication_email.delay(communication.pk, copy_to)
        return
    try:
        send_communication(communication.pk, copy_to=copy_to)
    except (smtplib.SMTPException, OSError) as exc:
        throw(_("Could not send the email: {0}").format(exc))


def make(inputs: dict, *, doctype=None, name=None, user) -> dict:
    """`email.make` after the door's check (old `api/communication.py:76-164`): the row and its
    attachments in one transaction, then, with `send_email`, the send. `inputs` are the old
    ones but `doctype` and `name`, which the door supplies (a body `doctype` or `name` is
    ignored). Answers `{"name", "emails_not_sent_to": ""}`."""
    sender = inputs.get("sender") or formatted_email(user)
    raw = inputs.get("attachments")
    attachments = parse_json_param(raw, raw) or []
    if isinstance(attachments, str):
        attachments = [attachments]

    with transaction.atomic():
        communication = create_communication(
            doctype=doctype,
            name=name,
            content=inputs.get("content"),
            subject=inputs.get("subject"),
            sent_or_received=inputs.get("sent_or_received", "Sent"),
            sender=sender,
            sender_full_name=inputs.get("sender_full_name"),
            recipients=inputs.get("recipients"),
            communication_medium=inputs.get("communication_medium", "Email"),
            attachments=attachments,
            cc=inputs.get("cc"),
            bcc=inputs.get("bcc"),
            communication_type=inputs.get("communication_type"),
            in_reply_to=inputs.get("in_reply_to"),
            user=user,
        )
        if attachments:
            add_attachments(communication, attachments, user=user)

    if _cint(inputs.get("send_email")):
        copy_to = copy_address_for(user, sender) if _cint(inputs.get("send_me_a_copy")) else None
        _send(communication, copy_to=copy_to, now=_cint(inputs.get("now")))
    return {"name": communication.pk, "emails_not_sent_to": ""}
