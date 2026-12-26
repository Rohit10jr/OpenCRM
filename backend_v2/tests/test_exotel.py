"""Exotel: the events it reports, the status mapping, and placing a call
(specs/INTEGRATIONS.md §3.2, §5; milestone int-3).

Ported from ``backend/tests/test_exotel.py`` (REBUILD_PLAN S14). The old tests called the
handlers; here each event is a real request with its key in the address, by GET with the event
in the query string (an incoming call: the Passthru applet and the popup) and by POST with it in
the body (the status callback: multipart, form or JSON). Nothing reaches the network.

New: the two ways in, the key's place, the stamps, and the order of `exotel/calls/`' refusals.
"""

import json
import logging
from urllib.parse import urlencode

import pytest

from activities.models import CRMCallLog
from core import http
from integrations import exotel
from integrations.models import CRMExotelSettings, CRMTelephonyAgent
from integrations.request_log import REQUEST_LOGGERS

pytestmark = pytest.mark.django_db

KEY = "s3cret-webhook-token"
HOOK = "/api/v1/webhooks/exotel/"
CALLS = "/api/v1/telephony/exotel/calls/"


@pytest.fixture
def exotel_on(settings, administrator):
    settings.ENABLE_EXOTEL = True
    settings.SITE_URL = "https://crm.example.com"
    row = CRMExotelSettings.objects.get()
    row.enabled = True
    row.account_sid = "acct-123"
    row.api_key = "key-123"
    row.api_token = "token-123"
    row.subdomain = "api.exotel.com"
    row.webhook_verify_token = KEY
    row.record_call = True
    row.save(user=administrator)
    return row


class _Answer:
    def __init__(self, body, status_code=200):
        self.body = body
        self.status_code = status_code

    def json(self):
        if self.body is None:
            raise ValueError("not JSON")
        return self.body

    def raise_for_status(self):
        if self.status_code >= 400:
            raise RuntimeError(f"HTTP {self.status_code}")


@pytest.fixture(autouse=True)
def outbound(monkeypatch):
    """Every outbound request, recorded; `numbers` and `connect` are what Exotel answers, an
    exception when it is to fail."""

    class Outbound(list):
        numbers = _Answer({"incoming_phone_numbers": [{"friendly_name": "+912222222222"}]})
        connect = RuntimeError("no network in tests")

    sent = Outbound()

    def request(method, url, **kwargs):
        sent.append((method, url, kwargs))
        answer = sent.numbers if "IncomingPhoneNumbers" in url else sent.connect
        if isinstance(answer, Exception):
            raise answer
        return answer

    monkeypatch.setattr(http, "request", request)
    return sent


@pytest.fixture
def published(monkeypatch):
    events = []
    monkeypatch.setattr(
        exotel.realtime, "publish", lambda *args, **kwargs: events.append((args, kwargs))
    )
    return events


def _event(**overrides):
    event = {
        "CallSid": "EX-call-1",
        "CallFrom": "+919876543210",
        "DialWhomNumber": "+911111111111",
        "To": "+912222222222",
        "Direction": "incoming",
        "CallType": "completed",
        "Status": "completed",
        "DialCallDuration": "42",
    }
    event.update(overrides)
    return event


def report(api, event, key=KEY):
    """An incoming call as Exotel reports it."""
    query = {**event} if key is None else {**event, "key": key}
    return api.get(f"{HOOK}?{urlencode(query)}")


# --- ported: the key -------------------------------------------------------------------------


@pytest.mark.parametrize("key", [None, "", "not-the-token", "é"])
def test_a_request_without_the_key_is_refused(exotel_on, api, published, key):
    """The five refusals of the old file, through the route."""
    response = report(api, _event(), key)
    assert response.status_code == 403
    body = response.json()
    assert body["message"] == "Unauthorized request"
    assert json.loads(json.loads(body["_server_messages"])[0])["title"] == "Unauthorized"
    assert not CRMCallLog.objects.exists() and not published


def test_the_key_is_checked_before_the_body_is_read(exotel_on, api, published):
    """R-81a 1."""

    def post(address):
        return api.post(address, "{not JSON", content_type="application/json")

    for address in (HOOK, f"{HOOK}?key=wrong"):
        response = post(address)
        assert (response.status_code, response.json()["message"]) == (403, "Unauthorized request")
    assert post(f"{HOOK}?key={KEY}").status_code == 400
    assert not published and not CRMCallLog.objects.exists()


@pytest.mark.parametrize("name", REQUEST_LOGGERS)
def test_the_request_line_is_written_without_the_key(name):
    """R-81b 1, as each server writes it: daphne's `runserver` with a dict, Django's with a
    tuple."""
    lines = []

    class Keep(logging.Handler):
        def emit(self, record):
            lines.append(self.format(record))

    logger, keep = logging.getLogger(name), Keep()
    logger.addHandler(keep)
    try:
        for query in (f"key={KEY}", f"CallSid=EX1&key={KEY}&To=%2B91"):
            path = f"{HOOK}?{query}"
            logger.warning("HTTP %(method)s %(path)s", {"method": "GET", "path": path})
            logger.warning('"%s" %s', f"GET {path} HTTP/1.1", 200, extra={"status_code": 200})
        logger.warning("HTTP GET /api/v1/leads/?key=value")
    finally:
        logger.removeHandler(keep)
    assert len(lines) == 5 and KEY not in "".join(lines)
    assert lines[2] == f"HTTP GET {HOOK}?CallSid=EX1&key=[REDACTED]&To=%2B91"
    assert lines[4] == "HTTP GET /api/v1/leads/?key=value"


def test_an_unset_token_refuses_everything(exotel_on, api):
    CRMExotelSettings.objects.update(webhook_verify_token="")
    for key in ("", "anything"):
        assert report(api, _event(), key).status_code == 403
    CRMExotelSettings.objects.all().delete()
    assert report(api, _event()).status_code == 403


def test_the_comparison_is_constant_time(exotel_on, api, monkeypatch):
    compared = []
    monkeypatch.setattr(exotel.hmac, "compare_digest", lambda *pair: compared.append(pair) or False)
    assert report(api, _event(), "guess").status_code == 403
    assert compared


def test_the_webhook_authenticates_before_checking_whether_it_is_enabled(exotel_on, api, settings):
    settings.ENABLE_EXOTEL = False
    assert report(api, _event(), "wrong").status_code == 403


# --- ported: the call log --------------------------------------------------------------------


def test_an_incoming_call_is_logged(exotel_on, api):
    response = report(api, _event())
    assert response.status_code == 200, response.content[:300]
    assert response.json() == {"message": {"ok": True, "call_log": "EX-call-1"}}
    log = CRMCallLog.objects.get(pk="EX-call-1")
    assert (log.telephony_medium, log.type, log.status, log.duration) == (
        "Exotel", "Incoming", "Completed", 42,
    )
    assert (getattr(log, "from"), getattr(log, "to")) == ("+919876543210", "+911111111111")
    assert (log.owner_id, log.modified_by_id, log.medium) == ("Guest", "Guest", "")


@pytest.mark.parametrize("body", ["multipart", "json", "form"])
def test_the_status_callback_is_a_post(exotel_on, api, body):
    """New: the three bodies, the key still in the address; a key in the body is not read."""
    event = _event(Direction="outbound-api", From="+911", CallFrom="", AgentEmail="")

    def post(address, data):
        if body == "form":
            return api.post(address, urlencode(data), content_type="application/x-www-form-urlencoded")
        return api.post(address, data, format=body)

    assert post(HOOK, {**event, "key": KEY}).status_code == 403
    response = post(f"{HOOK}?key={KEY}", event)
    assert response.json() == {"message": {"ok": True, "call_log": "EX-call-1"}}
    assert CRMCallLog.objects.get().type == "Outgoing"


def test_a_redelivered_webhook_does_not_duplicate(exotel_on, api):
    report(api, _event())
    report(api, _event())
    assert CRMCallLog.objects.count() == 1


def test_an_incoming_call_is_linked_to_the_lead_it_came_from(exotel_on, api, alice):
    from sales.models import CRMLead

    lead = CRMLead(first_name="Ada", lead_owner=alice, mobile_no="+919876543210")
    lead.save(user=alice)
    report(api, _event(AgentEmail="Alice@Example.com"))
    log = CRMCallLog.objects.get()
    assert (log.reference_doctype, log.reference_docname) == ("CRM Lead", lead.pk)
    assert (log.receiver_id, log.caller_id) == (alice.name, None)


def test_a_number_without_its_plus_sign_is_still_the_leads(exotel_on, api, alice, published):
    """PE-98: the value stays text, so the lookup reads it."""
    from sales.models import CRMLead

    lead = CRMLead(first_name="Ada", lead_owner=alice, mobile_no="+919876543210")
    lead.save(user=alice)
    report(api, _event(CallFrom="9876543210"))
    assert CRMCallLog.objects.get().reference_docname == lead.pk
    assert published[0][0][1]["CallFrom"] == "9876543210"


def test_a_json_bodys_values_are_text(exotel_on, api, alice, published):
    """R-81a 2: the event, the lookup and the log, from a number written without quotes."""
    from sales.models import CRMLead

    lead = CRMLead(first_name="Ada", lead_owner=alice, mobile_no="+919876543210")
    lead.save(user=alice)
    body = (
        '{"CallSid": "EX-json", "CallFrom": 9876543210, "Status": "completed", "Price": 1.50,'
        ' "Answered": true, "AgentEmail": null, "Legs": [{"OnCallDuration": 21}]}'
    )
    response = api.post(f"{HOOK}?key={KEY}", body, content_type="application/json")
    assert response.json() == {"message": {"ok": True, "call_log": "EX-json"}}
    assert published[0][0][1] == {
        "CallSid": "EX-json", "CallFrom": "9876543210", "Status": "completed", "Price": "1.50",
        "Answered": "true", "AgentEmail": "", "Legs": [{"OnCallDuration": "21"}],
    }
    log = CRMCallLog.objects.get()
    assert (getattr(log, "from"), log.reference_docname) == ("9876543210", lead.pk)


def test_a_json_body_that_is_no_object_adds_nothing(exotel_on, api, published):
    """As the old dispatcher (`frappe_core/method_views.py:77-88`): the query string is the
    event."""
    address = f"{HOOK}?{urlencode({'key': KEY, 'CallSid': 'EX-query'})}"
    response = api.post(address, "[1, 2]", content_type="application/json")
    assert response.json() == {"message": {"ok": True, "call_log": "EX-query"}}
    assert published[0][0][1] == {"CallSid": "EX-query"}


def test_a_free_status_is_acknowledged_without_logging(exotel_on, api, published):
    response = report(api, _event(Status="free"))
    assert response.json() == {"message": {"ok": True, "skipped": "free"}}
    assert not CRMCallLog.objects.exists()
    assert len(published) == 1


def test_the_disabled_integration_acknowledges_without_logging(exotel_on, api, settings, published):
    settings.ENABLE_EXOTEL = False
    response = report(api, _event())
    assert response.json() == {"message": {"ok": False, "reason": "integration disabled"}}
    assert not CRMCallLog.objects.exists() and not published


def test_a_payload_with_no_call_id_does_not_raise(exotel_on, api):
    assert report(api, _event(CallSid="")).json() == {"message": {"ok": True, "call_log": None}}


def test_a_broken_payload_is_contained(exotel_on, api, published):
    """The old test replaced the writer; here the call's id is one the column cannot hold."""
    response = report(api, _event(CallSid="x" * 200))
    assert response.status_code == 200
    assert response.json() == {"message": {"ok": False, "reason": "error"}}
    assert len(published) == 1


def test_the_event_is_broadcast_without_the_key(exotel_on, api, published):
    """`test_the_key_is_not_stored_on_the_call_log` and
    `test_the_call_event_is_broadcast_not_sent_to_one_user`."""
    report(api, _event())
    (event, payload), kwargs = published[0]
    assert (event, payload, kwargs) == ("exotel_call", _event(), {})


# --- ported: the status mapping ---------------------------------------------------------------


@pytest.mark.parametrize(
    "event,expected",
    [
        ({"CallType": "completed"}, "Completed"),
        ({"CallType": "incomplete", "Status": "no-answer"}, "No Answer"),
        ({"CallType": "client-hangup", "Status": "canceled"}, "Canceled"),
        ({"CallType": "incomplete", "Status": "failed"}, "Failed"),
        ({"Status": "busy"}, "Ringing"),
        ({}, "Ringing"),
    ],
)
def test_inbound_status_mapping(event, expected):
    assert exotel.log_status(event) == expected


@pytest.mark.parametrize(
    "status,expected",
    [
        ("completed", "Completed"),
        ("in-progress", "In Progress"),
        # Upstream's, for both directions (`test_busy_maps_to_ringing_deliberately`).
        ("busy", "Ringing"),
        ("no-answer", "No Answer"),
        ("failed", "Failed"),
    ],
)
def test_outbound_status_mapping(status, expected):
    assert exotel.log_status({"Status": status}, "outbound-api") == expected


# --- ported: placing a call ---------------------------------------------------------------------


@pytest.fixture
def agent(alice, administrator):
    row = CRMTelephonyAgent(user=alice, mobile_no="+911111111111", exotel_number="+912222222222")
    row.save(user=administrator)
    return row


def _placed(**call):
    return _Answer({"Call": {"Sid": "EX-out-9", "From": "+911111111111", "To": "+919999999999", **call}})


def call(client, **inputs):
    return client.post(CALLS, {"to_number": "+919999999999", **inputs}, format="json")


def refusal(response):
    body = response.json()
    title = json.loads(json.loads(body["_server_messages"])[0])["title"]
    return response.status_code, body["message"], title


def test_an_outbound_call_is_logged_against_the_caller(exotel_on, agent, auth_api, alice, outbound):
    outbound.connect = _placed(Status="in-progress")
    response = call(auth_api)
    assert response.status_code == 200, response.content[:300]
    assert response.json()["message"] == {
        "Sid": "EX-out-9", "From": "+911111111111", "To": "+919999999999",
        "Status": "in-progress", "CallSid": "EX-out-9",
    }
    log = CRMCallLog.objects.get(pk="EX-out-9")
    assert (log.type, log.status, log.caller_id, log.telephony_medium, log.owner_id) == (
        "Outgoing", "In Progress", alice.name, "Exotel", alice.name,
    )


def test_what_is_sent_to_exotel(exotel_on, agent, auth_api, outbound):
    """`test_the_endpoint_url_carries_no_credentials`, `test_the_token_is_sent_as_basic_auth`,
    `test_the_decrypted_token_is_used_not_the_ciphertext` and
    `test_the_status_callback_url_carries_the_shared_secret`."""
    outbound.connect = _placed()
    call(auth_api)
    (_, numbers_url, numbers_sent), (method, url, sent) = outbound
    assert numbers_url == "https://api.exotel.com/v2_beta/Accounts/acct-123/IncomingPhoneNumbers"
    assert (method, url) == (
        "POST", "https://api.exotel.com/v1/Accounts/acct-123/Calls/connect.json?details=true",
    )
    assert numbers_sent["auth"] == sent["auth"] == ("key-123", "token-123")
    assert sent["data"] == {
        "From": "+911111111111",
        "To": "+919999999999",
        "CallerId": "+912222222222",
        "Record": "true",
        "StatusCallback": f"https://crm.example.com/api/v1/webhooks/exotel/?key={KEY}",
        "StatusCallbackEvents[0]": "terminal",
        "StatusCallbackEvents[1]": "answered",
    }
    # Neither request names its own, so the shared timeout and attempts apply (R-81b 3).
    for _, _, kwargs in outbound:
        assert not {"timeout", "attempts"} & set(kwargs)
    assert (http.DEFAULT_TIMEOUT, http.DEFAULT_ATTEMPTS) == ((5, 20), 3)


def test_an_answer_without_a_sid_is_not_logged(exotel_on, agent, auth_api, outbound):
    """R-81b 3."""
    outbound.connect = _Answer({"Call": {"Status": "queued"}})
    assert call(auth_api).json() == {"message": {"Status": "queued", "CallSid": ""}}
    assert not CRMCallLog.objects.exists()


def test_numbers_that_are_sent_come_before_the_agents(exotel_on, auth_api, outbound):
    """New: an account with no agent row may name both numbers."""
    outbound.connect = _placed()
    assert call(auth_api, from_number="+913", caller_id="+912222222222").status_code == 200
    assert outbound[-1][2]["data"]["From"] == "+913"


def test_the_refusals_in_order(exotel_on, auth_api, alice, administrator, settings, outbound):
    """`test_calling_with_the_integration_off_refuses_with_upstream_wording`,
    `test_an_agent_without_an_exotel_number_is_refused`, `test_an_invalid_caller_id_is_refused`
    and `test_an_unreachable_exotel_does_not_break_the_caller_id_check`."""
    settings.ENABLE_EXOTEL = False
    missing = auth_api.post(CALLS, {}, format="json")  # PE-95
    assert (missing.status_code, missing.json()["message"]) == (417, "to_number is required")
    assert refusal(call(auth_api)) == (
        417, "Please setup Exotel intergration", "Integration Not Enabled",
    )
    settings.ENABLE_EXOTEL = True
    assert refusal(call(auth_api)) == (
        417, "You do not have Exotel Number set in your Telephony Agent", "Exotel Number Missing",
    )
    row = CRMTelephonyAgent(user=alice, exotel_number="+915555555555")
    row.save(user=administrator)
    invalid = (417, "Exotel Number +915555555555 is not valid", "Invalid Exotel Number")
    assert refusal(call(auth_api)) == invalid
    outbound.numbers = RuntimeError("network")
    assert refusal(call(auth_api)) == invalid
    outbound.numbers = _Answer({"incoming_phone_numbers": [{"friendly_name": "+915555555555"}]})
    assert refusal(call(auth_api)) == (
        417, "You do not have mobile number set in your Telephony Agent", "Mobile Number Missing",
    )


def test_what_exotel_refuses(exotel_on, agent, auth_api, outbound):
    """`test_a_rest_exception_is_surfaced_with_upstream_wording`, and the two other failures."""
    assert refusal(call(auth_api)) == (417, "Could not reach Exotel", "Exotel Unreachable")
    outbound.connect = _Answer({"RestException": {"Message": "Invalid caller id"}}, 400)
    assert refusal(call(auth_api)) == (417, "Invalid caller id", "Exotel Exception")
    outbound.connect = _Answer(None, 500)
    assert refusal(call(auth_api)) == (417, "Exotel request failed", "Exotel Exception")
    assert not CRMCallLog.objects.exists()


@pytest.mark.parametrize(
    "roles", [[], ["Sales User"], ["Sales Manager"], ["System Manager"], None]
)
def test_who_places_a_call(exotel_on, api, make_user, administrator, api_as, outbound, roles):
    """Any signed-in account, as `backend/`; None is Administrator by name."""
    outbound.connect = _placed()
    if roles is None:
        administrator.groups.clear()
        administrator.clear_roles_cache()
        user = administrator
    else:
        user = make_user("caller@example.com", roles=roles)
    client = api_as(user)
    assert call(client, from_number="+913", caller_id="+912222222222").status_code == 200
    assert CRMCallLog.objects.get().caller_id == user.name
    assert call(api).status_code == 401
    assert client.get(CALLS).status_code == 405
