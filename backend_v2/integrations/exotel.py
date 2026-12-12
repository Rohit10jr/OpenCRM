"""Exotel calls: the events it reports and the calls placed through it (specs/INTEGRATIONS.md
§3.2, §5; old `backend/crm_app/integrations/exotel/`; upstream
`crm/integrations/exotel/handler.py`)."""

from __future__ import annotations

import hmac
import logging

from django.conf import settings

from accounts.models import User
from activities.call_logs import resolve_and_link
from core import http, realtime
from core.exceptions import PermissionError, throw
from core.query import by_name
from core.translate import _

from .calls import MEDIUM_EXOTEL, WEBHOOK_USER, record_call
from .models import CRMExotelSettings, CRMTelephonyAgent
from .telephony import exotel_enabled

logger = logging.getLogger(__name__)

OUTBOUND_DIRECTIONS = ("outbound-api", "outbound-dial")

#: `handler.py:224-236`, `busy` included: the value upstream stores (UPSTREAM_BUGS #26).
OUTBOUND_STATUS = {
    "completed": "Completed",
    "in-progress": "In Progress",
    "busy": "Ringing",
    "no-answer": "No Answer",
    "failed": "Failed",
}


def exotel_settings() -> CRMExotelSettings:
    """The row; a blank one when there is none, so a check against it refuses."""
    return (
        CRMExotelSettings.objects.filter(pk=CRMExotelSettings.singleton_name()).first()
        or CRMExotelSettings()
    )


# -- events Exotel reports -------------------------------------------------------------------


def check_key(key: str | None) -> None:
    """Exotel does not sign its requests; the token it was given is what it shows. Compared in
    constant time (UPSTREAM_BUGS #25), and refused when none is set."""
    token = exotel_settings().webhook_verify_token
    if not token:
        logger.warning("exotel webhook refused: the settings hold no webhook_verify_token")
    if not token or not key or not hmac.compare_digest(str(key).encode(), token.encode()):
        raise PermissionError(_("Unauthorized request"), title=_("Unauthorized"))


def handle_event(event: dict, *, key: str | None) -> dict:
    """`handle_request`, in the old order: the key, the switch, the live event for the call
    screen, then the call log. A call that cannot be logged is acknowledged, not raised,
    since Exotel sends a refused event again."""
    check_key(key)
    if not exotel_enabled():
        return {"ok": False, "reason": "integration disabled"}

    event = {name: value for name, value in event.items() if name != "key"}
    realtime.publish("exotel_call", event)
    if event.get("Status") == "free":
        return {"ok": True, "skipped": "free"}

    direction = event.get("Direction") or "inbound"
    try:
        log = _record(event, direction=direction, user=WEBHOOK_USER)
    except Exception:
        logger.exception("exotel: a call could not be logged")
        return {"ok": False, "reason": "error"}
    return {"ok": True, "call_log": log.pk if log else None}


def log_status(event: dict, direction: str = "inbound") -> str:
    """`handler.py:224-250`."""
    if direction in OUTBOUND_DIRECTIONS and event.get("Status") in OUTBOUND_STATUS:
        return OUTBOUND_STATUS[event["Status"]]
    call_type = event.get("CallType")
    status = event.get("DialCallStatus") or event.get("Status")
    if call_type == "incomplete" and status == "no-answer":
        return "No Answer"
    if call_type == "client-hangup" and status == "canceled":
        return "Canceled"
    if call_type == "incomplete" and status == "failed":
        return "Failed"
    if call_type == "completed":
        return "Completed"
    if status == "busy":
        return "Ringing"
    return status or "Ringing"


def _duration(value) -> int | None:
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _agent(email) -> User | None:
    """The user an event names, as the name comes and then in lower case (PE-94); a call is
    logged without one it does not know."""
    email = str(email or "").strip()
    if not email:
        return None
    return by_name(User, email).first() or by_name(User, email.lower()).first()


def _record(event: dict, *, direction: str, user):
    """One call log from an event or from the answer to a placed call; a new one is linked to
    whoever the other number belongs to."""
    call_id = event.get("CallSid") or event.get("Sid")
    if not call_id:
        logger.warning("exotel: an event with no CallSid is not logged")
        return None

    outgoing = direction in OUTBOUND_DIRECTIONS
    agent = _agent(event.get("AgentEmail"))
    to_number = event.get("DialWhomNumber") or event.get("To") or ""
    from_number = event.get("CallFrom") or event.get("From") or ""
    log, created = record_call(
        call_id=str(call_id),
        medium=MEDIUM_EXOTEL,
        call_type="Outgoing" if outgoing else "Incoming",
        status=log_status(event, direction),
        from_number=from_number,
        to_number=to_number,
        duration=_duration(event.get("DialCallDuration") or event.get("ConversationDuration")),
        recording_url=event.get("RecordingUrl") or "",
        start_time=event.get("StartTime") or None,
        end_time=event.get("EndTime") or None,
        caller=agent if outgoing else None,
        receiver=None if outgoing else agent,
        user=user,
    )
    other = to_number if outgoing else from_number
    if created and other:
        resolve_and_link(log, other, user=user)
    return log


# -- placing a call --------------------------------------------------------------------------


def _credentials(row: CRMExotelSettings) -> tuple[str, str]:
    """Sent as basic auth, never in the address (UPSTREAM_BUGS #23)."""
    return row.api_key, row.get_password("api_token")


def _endpoint(row: CRMExotelSettings, action: str, version: str = "v1") -> str:
    subdomain = row.subdomain.strip().rstrip("/")
    return f"https://{subdomain}/{version}/Accounts/{row.account_sid}/{action}"


def account_numbers(row: CRMExotelSettings) -> list[str]:
    """The numbers the account may call from; none when Exotel cannot be asked, as
    `backend/`, so the caller's number is then refused."""
    try:
        response = http.request(
            "GET", _endpoint(row, "IncomingPhoneNumbers", "v2_beta"), auth=_credentials(row)
        )
        response.raise_for_status()
        numbers = response.json().get("incoming_phone_numbers") or []
    except Exception:
        logger.warning("exotel: the account's numbers could not be read", exc_info=True)
        return []
    return [number["friendly_name"] for number in numbers if number.get("friendly_name")]


def status_callback_url(row: CRMExotelSettings) -> str:
    """Where Exotel reports this call's progress. It carries the token, so it is not logged."""
    return f"{settings.SITE_URL.rstrip('/')}/api/v1/webhooks/exotel/?key={row.webhook_verify_token}"


def _connect(row: CRMExotelSettings, *, from_number, to_number, caller_id) -> dict:
    """`Calls/connect.json`: Exotel rings `from_number`, then `to_number`. Repeating it is
    safe to the log, which is keyed on the call's id (`core/http.py`)."""
    try:
        response = http.request(
            "POST",
            _endpoint(row, "Calls/connect.json?details=true"),
            auth=_credentials(row),
            data={
                "From": from_number,
                "To": to_number,
                "CallerId": caller_id,
                "Record": "true" if row.record_call else "false",
                "StatusCallback": status_callback_url(row),
                "StatusCallbackEvents[0]": "terminal",
                "StatusCallbackEvents[1]": "answered",
            },
        )
    except Exception:
        logger.warning("exotel: a call could not be placed", exc_info=True)
        throw(_("Could not reach Exotel"), title=_("Exotel Unreachable"))

    try:
        answer = response.json() or {}
    except ValueError:
        answer = {}
    if response.status_code >= 400:
        refusal = (answer.get("RestException") or {}).get("Message")
        throw(refusal or _("Exotel request failed"), title=_("Exotel Exception"))
    return answer


def make_a_call(to_number, from_number=None, caller_id=None, *, user) -> dict:
    """`make_a_call`: the caller's own agent numbers unless others are sent; the call logged as
    the caller's; Exotel's `Call` with its `Sid` also as `CallSid`, which the screen reads."""
    if not exotel_enabled():
        throw(_("Please setup Exotel intergration"), title=_("Integration Not Enabled"))

    agent = CRMTelephonyAgent.objects.filter(user=user).first()
    from_number = from_number or (agent.mobile_no if agent else "")
    caller_id = caller_id or (agent.exotel_number if agent else "")
    if not caller_id:
        throw(
            _("You do not have Exotel Number set in your Telephony Agent"),
            title=_("Exotel Number Missing"),
        )
    row = exotel_settings()
    if caller_id not in account_numbers(row):
        throw(
            _("Exotel Number {0} is not valid").format(caller_id), title=_("Invalid Exotel Number")
        )
    if not from_number:
        throw(
            _("You do not have mobile number set in your Telephony Agent"),
            title=_("Mobile Number Missing"),
        )

    answer = _connect(row, from_number=from_number, to_number=to_number, caller_id=caller_id)
    call = answer.get("Call") or {}
    if call.get("Sid"):
        _record(
            {**call, "CallSid": call["Sid"], "AgentEmail": user.name},
            direction="outbound-api",
            user=user,
        )
    return {**call, "CallSid": call.get("Sid", "")}
