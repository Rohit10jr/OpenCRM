"""Twilio calls: the request signature, the browser's access token, TwiML, who a call rings,
and the call log (specs/INTEGRATIONS.md §3.2, §5; old `backend/crm_app/integrations/twilio/`).

No SDK: each piece is a documented public format. `crm/integrations/twilio/api.py` and
`twilio_handler.py` are upstream's.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
import time
from datetime import UTC, datetime
from email.utils import parsedate_to_datetime
from urllib.parse import quote
from xml.sax.saxutils import escape, quoteattr

from django.conf import settings
from django.utils.dateparse import parse_datetime

from accounts.models import User
from activities.call_logs import resolve_and_link
from activities.models import CRMCallLog
from core import http, realtime
from core.exceptions import DoesNotExistError, PermissionError
from core.query import by_name
from core.translate import _

from .calls import MEDIUM_TWILIO, WEBHOOK_USER, record_call
from .models import CRMTelephonyAgent, CRMTwilioSettings
from .telephony import twilio_enabled

logger = logging.getLogger(__name__)

API_ROOT = "https://api.twilio.com/2010-04-01"
ACCESS_TOKEN_TTL = 60 * 60
XML_DECLARATION = '<?xml version="1.0" encoding="UTF-8"?>'


def twilio_settings() -> CRMTwilioSettings:
    return CRMTwilioSettings.objects.get(pk=CRMTwilioSettings.singleton_name())


# -- requests Twilio signs -------------------------------------------------------------------


def expected_signature(url: str, params: dict, token: str) -> str:
    """Twilio's scheme (twilio.com/docs/usage/security): the URL as it was called, query
    string included, then each form field's name and value sorted by name; HMAC-SHA1 with the
    account's auth token; base64."""
    payload = url + "".join(f"{key}{params[key]}" for key in sorted(params))
    digest = hmac.new(token.encode("utf-8"), payload.encode("utf-8"), hashlib.sha1).digest()
    return base64.b64encode(digest).decode("ascii")


def valid_signature(url: str, params: dict, signature: str | None, token: str) -> bool:
    if not signature or not token:
        return False
    return hmac.compare_digest(
        expected_signature(url, params, token).encode("ascii"), str(signature).encode("utf-8")
    )


def check_request(
    params: dict, *, url: str, signature: str | None, application: bool = False
) -> CRMTwilioSettings:
    """What every Twilio webhook must pass, in the old order (`handler.py:66-102`); answers
    the settings row. The signature comes first: an account's SID is in every request."""

    def refuse(sentence):
        raise PermissionError(sentence, title=_("Not Permitted"))

    if not twilio_enabled():
        refuse(_("Twilio configuration is missing"))
    row = twilio_settings()
    if not valid_signature(url, params, signature, row.get_password("auth_token")):
        logger.warning("twilio webhook refused: the signature is missing or does not match")
        refuse(_("Invalid Twilio signature"))
    if not row.account_sid or params.get("AccountSid") != row.account_sid:
        refuse(_("Invalid Twilio account"))
    if application and (not row.twiml_sid or params.get("ApplicationSid") != row.twiml_sid):
        refuse(_("Invalid Twilio application"))
    return row


# -- the browser's access token --------------------------------------------------------------


def safe_identity(identity: str) -> str:
    """Twilio's browser client refuses an identity holding `@` (its error 31105)."""
    return identity.replace("@", "(at)")


def user_from_identity(identity: str) -> str:
    return identity.replace("(at)", "@")


def voice_access_token(row: CRMTwilioSettings, identity: str) -> str:
    """The JWT the browser dials with, signed with the API secret: the API key, the account,
    and a voice grant naming the TwiML application."""
    import jwt

    now = int(time.time())
    claims = {
        "jti": f"{row.api_key}-{now}",
        "iss": row.api_key,
        "sub": row.account_sid,
        "iat": now,
        "exp": now + ACCESS_TOKEN_TTL,
        "grants": {
            "identity": safe_identity(identity),
            "voice": {
                "outgoing": {"application_sid": row.twiml_sid},
                "incoming": {"allow": True},
            },
        },
    }
    return jwt.encode(
        claims,
        row.get_password("api_secret"),
        algorithm="HS256",
        headers={"cty": "twilio-fpa;v=1", "typ": "JWT"},
    )


def access_token(user) -> dict:
    """`generate_access_token`: the caller's own identity, and the shape the call screen reads
    when they have no Twilio number."""
    if not twilio_enabled():
        return {}
    if not _twilio_number(user.name):
        return {
            "ok": False,
            "error": "caller_phone_identity_missing",
            "detail": _("Phone number is not mapped to the caller"),
        }
    return {"token": voice_access_token(twilio_settings(), user.name)}


def _twilio_number(user_name: str) -> str:
    return (
        CRMTelephonyAgent.objects.filter(user=user_name)
        .values_list("twilio_number", flat=True)
        .first()
        or ""
    )


# -- TwiML -----------------------------------------------------------------------------------


def _callback(route: str) -> str:
    return f"{settings.SITE_URL.rstrip('/')}/api/v1/webhooks/twilio/{route}/"


def _element(tag: str, attributes: dict, body: str) -> str:
    """Attributes and text are escaped: the numbers in them come from the request."""
    written = "".join(
        f" {name}={quoteattr(str(value))}"
        for name, value in attributes.items()
        if value not in (None, "")
    )
    return f"<{tag}{written}>{body}</{tag}>"


def _dial(verb: str, target: str, *, record: bool, **attributes) -> str:
    inner = _element(
        verb,
        {
            "statusCallbackEvent": "initiated ringing answered completed",
            "statusCallback": _callback("call-status"),
            "statusCallbackMethod": "POST",
        },
        escape(target),
    )
    dial = _element(
        "Dial",
        {
            **attributes,
            "record": "record-from-answer-dual" if record else "do-not-record",
            "recordingStatusCallback": _callback("recording"),
            "recordingStatusCallbackEvent": "completed",
        },
        inner,
    )
    return f"{XML_DECLARATION}<Response>{dial}</Response>"


def dial_number(number: str, *, caller_id: str, record: bool) -> str:
    return _dial("Number", number, record=record, callerId=caller_id)


def dial_browser(identity: str, *, record: bool) -> str:
    return _dial("Client", identity, record=record, ringTone="at")


def say(sentence: str) -> str:
    return f"{XML_DECLARATION}<Response><Say>{escape(sentence)}</Say></Response>"


# -- who a call rings ------------------------------------------------------------------------


def number_owners(phone_number: str) -> dict:
    """The agents whose Twilio number this is, by user, each with the device it rings and the
    phone to ring (the agent's number, else the user's)."""
    cleaned = "".join(c for c in phone_number or "" if c.isdigit() or c == "+")
    if not cleaned:
        return {}
    agents = CRMTelephonyAgent.objects.filter(twilio_number=cleaned).select_related("user")
    return {
        agent.user_id: {
            "name": agent.user_id,
            "call_receiving_device": agent.call_receiving_device,
            "mobile_no": agent.mobile_no or agent.user.mobile_no or "",
        }
        for agent in agents
    }


def call_attender(owners: dict, caller: str | None = None) -> dict | None:
    """The owner to ring: the caller's deal or lead owner first, then the first who can be
    reached. Upstream also asks who is logged in, which a token-based backend cannot
    (`handler.py:169-206`)."""
    preferred = _owner_for_caller(caller, owners) if caller and owners else None
    ordered = sorted(owners.values(), key=lambda details: details["name"] != preferred)
    for details in ordered:
        if details["call_receiving_device"] == "Computer" or details["mobile_no"]:
            return details
    return None


def _owner_for_caller(caller: str, owners: dict) -> str | None:
    from sales.models import CRMDeal, CRMLead

    owner = (
        CRMDeal.objects.filter(mobile_no=caller).values_list("deal_owner", flat=True).first()
        or CRMLead.objects.filter(mobile_no=caller, converted=False)
        .values_list("lead_owner", flat=True)
        .first()
    )
    return owner if owner in owners else None


# -- the call log ----------------------------------------------------------------------------


def call_status(twilio_status: str | None) -> str:
    """`no-answer` is "No Answer"."""
    return " ".join((twilio_status or "").split("-")).title()


def log_new_call(params: dict, *, from_number: str = "") -> None:
    """A call Twilio asks about: Outgoing when its `Caller` is a browser client, else Incoming.
    A new log is linked to the contact, lead or deal behind the other number."""
    call_id = params.get("CallSid")
    if not call_id:
        logger.warning("twilio: a call with no CallSid is not logged")
        return
    caller_field = params.get("Caller") or ""
    from_number = from_number or params.get("From") or ""
    to_number = params.get("To") or ""

    caller = receiver = None
    if caller_field.lower().startswith("client"):
        call_type, other = "Outgoing", to_number
        caller = _user(user_from_identity(_client_identity(caller_field)))
    else:
        call_type, other = "Incoming", from_number
        attender = call_attender(number_owners(to_number), from_number)
        receiver = _user(attender["name"]) if attender else None

    log, created = record_call(
        call_id=call_id,
        medium=MEDIUM_TWILIO,
        call_type=call_type,
        status=call_status(params.get("CallStatus")),
        from_number=from_number,
        to_number=to_number,
        caller=caller,
        receiver=receiver,
        user=WEBHOOK_USER,
    )
    if created and other:
        resolve_and_link(log, other, user=WEBHOOK_USER)


def _client_identity(caller_field: str) -> str:
    return caller_field.replace("client:", "").strip()


def _user(name: str) -> User | None:
    """The user as the name comes (Administrator), else in the lower case names are kept in
    (PE-94)."""
    name = name.strip()
    return (by_name(User, name).first() or by_name(User, name.lower()).first()) if name else None


def call_time(value) -> datetime | None:
    """PE-75: Twilio's `Tue, 31 Aug 2010 20:36:29 +0000`, or ISO, as an aware date; None when
    it is neither."""
    if not value:
        return None
    try:
        parsed = parse_datetime(str(value)) or parsedate_to_datetime(str(value))
    except (TypeError, ValueError):
        logger.warning("twilio: a call time could not be read: %r", value)
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=UTC)


def _account_request(row: CRMTwilioSettings, method: str, path: str, **kwargs):
    """One REST call on the settings' account; raises on a refusal."""
    response = http.request(
        method,
        f"{API_ROOT}/Accounts/{quote(row.account_sid, safe='')}{path}",
        auth=(row.account_sid, row.get_password("auth_token")),
        **kwargs,
    )
    response.raise_for_status()
    return response


def fetch_call(row: CRMTwilioSettings, call_sid: str) -> dict:
    """Twilio's own record of the call; `{}` when it cannot be had, so the webhook still
    writes what it brought."""
    try:
        return _account_request(row, "GET", f"/Calls/{quote(call_sid, safe='')}.json").json() or {}
    except Exception:
        logger.warning("twilio: call %s could not be fetched", call_sid, exc_info=True)
        return {}


def update_call(row: CRMTwilioSettings, call_sid: str, status: str | None = None) -> None:
    """Bring an existing log up to date from Twilio's record; 404 when there is no log."""
    if not call_sid or not CRMCallLog.objects.filter(pk=call_sid).exists():
        raise DoesNotExistError(_("Call log not found"), title=_("Not Found"))
    info = fetch_call(row, call_sid)
    try:
        duration = int(info.get("duration"))
    except (TypeError, ValueError):
        duration = None
    record_call(
        call_id=call_sid,
        medium=MEDIUM_TWILIO,
        call_type="",
        status=call_status(status or info.get("status")),
        duration=duration,
        start_time=call_time(info.get("start_time")),
        end_time=call_time(info.get("end_time")),
        user=WEBHOOK_USER,
    )


# -- what the four webhooks do ---------------------------------------------------------------


def voice(params: dict, row: CRMTwilioSettings) -> str:
    """The browser dials: log the call, answer how to dial the number."""
    identity = _client_identity(params.get("Caller") or "")
    from_number = _twilio_number(user_from_identity(identity))
    log_new_call(params, from_number=from_number)
    return dial_number(params.get("To") or "", caller_id=from_number, record=row.record_calls)


def incoming_call(params: dict, row: CRMTwilioSettings) -> str:
    """Someone dials a Twilio number: log the call, answer whom to ring."""
    log_new_call(params)
    from_number = params.get("From") or ""
    attender = call_attender(number_owners(params.get("To") or ""), from_number)
    if attender is None:
        return say(_("Agent is unavailable to take the call, please call after some time."))
    if attender["call_receiving_device"] == "Phone":
        return dial_number(attender["mobile_no"], caller_id=from_number, record=row.record_calls)
    return dial_browser(safe_identity(attender["name"]), record=row.record_calls)


def recording_ready(params: dict, row: CRMTwilioSettings) -> dict:
    call_sid = params.get("CallSid") or ""
    update_call(row, call_sid)
    CRMCallLog.objects.filter(pk=call_sid).update(recording_url=params.get("RecordingUrl") or "")
    return {"ok": True}


STATUS_FIELDS = ("ParentCallSid", "CallSid", "CallStatus", "CallDuration", "From", "To")


def call_status_changed(params: dict, row: CRMTwilioSettings) -> dict:
    """The dialled leg's status, kept on the parent call's log, published, and sent to the call
    itself for the call screen (PE-79)."""
    parent_sid = params.get("ParentCallSid") or ""
    update_call(row, parent_sid, status=params.get("CallStatus"))
    status = {**{name: params.get(name) for name in STATUS_FIELDS}, "ParentCallSid": parent_sid}
    realtime.publish("twilio_call_status", status)
    _send_to_call(row, parent_sid, status)
    return {"ok": True}


def _send_to_call(row: CRMTwilioSettings, call_sid: str, status: dict) -> None:
    """A user-defined message on the call, sent once. The log already holds the status, so a
    failure is logged and the webhook still succeeds."""
    try:
        _account_request(
            row,
            "POST",
            f"/Calls/{quote(call_sid, safe='')}/UserDefinedMessages.json",
            data={"Content": json.dumps(status)},
            attempts=1,
        )
    except Exception:
        logger.warning("twilio: the status of call %s was not sent", call_sid, exc_info=True)
