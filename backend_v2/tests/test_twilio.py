"""Twilio: the request signature, the access token, TwiML, who a call rings and the call log
(specs/INTEGRATIONS.md §3.2, §5; milestone int-2).

Ported from ``backend/tests/test_twilio.py`` and ``test_phase7_review_fixes.py:133-165``
(REBUILD_PLAN S14). The old tests called the handlers with the signature as an argument; here
each webhook is a real form-encoded POST whose signature is in the header, so
`test_the_request_wins_over_the_parameters`, `test_only_webhooks_ask_for_the_request` and
`test_the_webhooks_are_guest_accessible` are what every case below shows. The old JSON body is
now a form (specs/INTEGRATIONS.md §5).

New: PE-67 (XML), PE-75 (call times), PE-79 (the status sent to the call), PE-90 (the proxy
opt-in), the Guest stamp, and the query string in the signed address. The signature is
computed here by hand, not by the code under test. Nothing reaches the network.
"""

import base64
import hashlib
import hmac
import json
from datetime import UTC, datetime
from urllib.parse import urlencode
from xml.etree import ElementTree

import jwt
import pytest

from activities.models import CRMCallLog
from core import http
from integrations import twilio
from integrations.models import CRMTelephonyAgent, CRMTwilioSettings

pytestmark = pytest.mark.django_db

AUTH_TOKEN = "twilio-auth-token-abc"
API_SECRET = "api-secret-0123456789abcdef0123456789ab"
ACCOUNT_SID = "AC-account-123"
TWIML_SID = "AP-app-456"
URL = "https://crm.example.com/api/v1/webhooks/twilio/voice/"
ROUTES = ("voice", "incoming-call", "recording", "call-status")
TOKEN = "/api/v1/telephony/twilio/access-token/"


@pytest.fixture
def twilio_on(settings, administrator):
    settings.ENABLE_TWILIO = True
    settings.SITE_URL = "https://crm.example.com"
    row = CRMTwilioSettings.objects.get()
    row.enabled = True
    row.account_sid = ACCOUNT_SID
    row.api_key = "SK-key-789"
    row.api_secret = API_SECRET
    row.auth_token = AUTH_TOKEN
    row.twiml_sid = TWIML_SID
    row.record_calls = True
    row.save(user=administrator)
    return row


@pytest.fixture(autouse=True)
def outbound(monkeypatch):
    """Every outbound request, recorded and answered from `answers` by the end of its URL; one
    with no answer fails as an unreachable service does."""
    import requests

    class Outbound(list):
        answers = {}

    sent = Outbound()

    class Answer:
        def __init__(self, body):
            self.body = body

        def raise_for_status(self):
            return None

        def json(self):
            return self.body

    def request(method, url, **kwargs):
        sent.append((method, url, kwargs))
        for ending, body in sent.answers.items():
            if url.endswith(ending):
                return Answer(body)
        raise requests.ConnectionError("no network in tests")

    sent.answers = {}
    monkeypatch.setattr(http, "request", request)
    return sent


def sign(url, params, token=AUTH_TOKEN):
    payload = url + "".join(f"{k}{params[k]}" for k in sorted(params))
    return base64.b64encode(
        hmac.new(token.encode(), payload.encode(), hashlib.sha1).digest()
    ).decode()


def _params(**overrides):
    params = {
        "AccountSid": ACCOUNT_SID,
        "ApplicationSid": TWIML_SID,
        "CallSid": "CA-twilio-1",
        "CallStatus": "in-progress",
        "Caller": "client:alice(at)example.com",
        "From": "+911111111111",
        "To": "+919876543210",
    }
    params.update(overrides)
    return params


def deliver(api, route, params, *, query="", signature=None, token=AUTH_TOKEN, **headers):
    """The webhook as Twilio sends it: a form POST, signed over the address it calls."""
    path = f"/api/v1/webhooks/twilio/{route}/{query}"
    signature = signature or sign(f"http://testserver{path}", params, token)
    return _form_post(api, path, params, signature, **headers)


def _form_post(api, path, params, signature, **headers):
    if signature:
        headers["HTTP_X_TWILIO_SIGNATURE"] = signature
    return api.post(
        path, urlencode(params), content_type="application/x-www-form-urlencoded", **headers
    )


def _log(name="CA-twilio-1"):
    return CRMCallLog.objects.get(pk=name)


def _agent(user, administrator, **fields):
    row = CRMTelephonyAgent(user=user, **fields)
    row.save(user=administrator)
    return row


# --- ported: the signature ------------------------------------------------------------------


def test_the_signature_matches_twilios_documented_scheme():
    """The second half is the worked example on twilio.com/docs/usage/security."""
    params = _params()
    assert twilio.expected_signature(URL, params, AUTH_TOKEN) == sign(URL, params)
    example = {
        "CallSid": "CA1234567890ABCDE", "Caller": "+14158675310", "Digits": "1234",
        "From": "+14158675310", "To": "+18005551212",
    }
    address = "https://example.com/myapp.php?foo=1&bar=2"
    signed = (
        "https://example.com/myapp.php?foo=1&bar=2CallSidCA1234567890ABCDECaller+14158675310"
        "Digits1234From+14158675310To+18005551212"
    )
    by_hand = base64.b64encode(hmac.new(b"12345", signed.encode(), hashlib.sha1).digest())
    assert twilio.expected_signature(address, example, "12345") == by_hand.decode()


def test_parameters_are_sorted_before_signing():
    params = {"z": "1", "a": "2", "m": "3"}
    unsorted = URL + "".join(f"{k}{v}" for k, v in params.items())
    unsorted_sig = base64.b64encode(
        hmac.new(AUTH_TOKEN.encode(), unsorted.encode(), hashlib.sha1).digest()
    ).decode()
    assert twilio.expected_signature(URL, params, AUTH_TOKEN) == sign(URL, params)
    assert twilio.expected_signature(URL, params, AUTH_TOKEN) != unsorted_sig


def test_what_a_signature_must_match():
    """`test_a_valid_signature_is_accepted` and the four that refuse one: missing, from another
    token, over a changed parameter, over another address."""
    params = _params()
    good = sign(URL, params)
    assert twilio.valid_signature(URL, params, good, AUTH_TOKEN) is True
    for missing in (None, ""):
        assert twilio.valid_signature(URL, params, missing, AUTH_TOKEN) is False
    assert twilio.valid_signature(URL, params, good, "") is False
    assert twilio.valid_signature(URL, params, sign(URL, params, "another"), AUTH_TOKEN) is False
    changed = {**params, "To": "+910000000000"}
    assert twilio.valid_signature(URL, changed, good, AUTH_TOKEN) is False
    other = URL.replace("voice", "recording")
    assert twilio.valid_signature(other, params, good, AUTH_TOKEN) is False
    assert twilio.valid_signature(URL, params, "é", AUTH_TOKEN) is False


def test_the_comparison_is_constant_time(monkeypatch):
    compared = []
    monkeypatch.setattr(twilio.hmac, "compare_digest", lambda *pair: compared.append(pair) or False)
    twilio.valid_signature(URL, _params(), "guess", AUTH_TOKEN)
    assert compared


@pytest.mark.parametrize("route", ROUTES)
def test_every_webhook_refuses_a_request_twilio_did_not_sign(twilio_on, api, route):
    """An unsigned request with the right account, a signature from another token, and a
    parameter in the signature's place."""
    params = _params(Caller="+919876543210", ParentCallSid="CA-twilio-1")
    path = f"/api/v1/webhooks/twilio/{route}/"
    for response in (
        _form_post(api, path, params, None),
        deliver(api, route, params, token="another-token"),
        _form_post(api, path, {**params, "_twilio_signature": sign(URL, params), "_twilio_url": URL}, None),
    ):
        assert response.status_code == 403, response.content[:300]
        body = response.json()
        assert body["message"] == "Invalid Twilio signature"
        assert json.loads(json.loads(body["_server_messages"])[0])["title"] == "Not Permitted"
    assert not CRMCallLog.objects.exists()


@pytest.mark.parametrize("route", ROUTES)
def test_the_checks_come_in_order(twilio_on, api, settings, route):
    """`test_a_signed_request_from_another_account_is_refused`,
    `test_the_application_sid_is_checked_when_required` (voice only) and
    `test_a_disabled_integration_refuses_webhooks`."""
    # R-80c 2: an address not signed for, with the wrong account and application too.
    for wrong in ({"AccountSid": "AC-someone-else"}, {"ApplicationSid": "AP-wrong"}):
        unsigned = deliver(api, route, _params(**wrong), token="another-token")
        assert (unsigned.status_code, unsigned.json()["message"]) == (403, "Invalid Twilio signature")

    other = deliver(api, route, _params(AccountSid="AC-someone-else", ApplicationSid="AP-wrong"))
    assert (other.status_code, other.json()["message"]) == (403, "Invalid Twilio account")

    wrong_app = deliver(api, route, _params(ApplicationSid="AP-wrong", ParentCallSid="none"))
    if route == "voice":
        assert (wrong_app.status_code, wrong_app.json()["message"]) == (403, "Invalid Twilio application")
    else:
        assert wrong_app.status_code in (200, 404)

    settings.ENABLE_TWILIO = False
    off = _form_post(api, f"/api/v1/webhooks/twilio/{route}/", _params(), None)
    assert (off.status_code, off.json()["message"]) == (403, "Twilio configuration is missing")
    settings.ENABLE_TWILIO = True
    CRMTwilioSettings.objects.update(enabled=False)
    assert deliver(api, route, _params()).json()["message"] == "Twilio configuration is missing"


# --- new: the request itself ----------------------------------------------------------------


def test_the_address_is_signed_with_its_query_string(twilio_on, api):
    """The query string is part of the address; a field added to it after signing is refused,
    and one that was signed is not read as a form field."""
    params = _params(Caller="+919876543210")
    assert deliver(api, "incoming-call", params, query="?site=a").status_code == 200
    signature = sign("http://testserver/api/v1/webhooks/twilio/incoming-call/", params)
    added = deliver(api, "incoming-call", params, query="?To=%2B15550000", signature=signature)
    assert added.status_code == 403


@pytest.mark.parametrize("route", ROUTES)
def test_only_a_form_post_is_taken(twilio_on, api, route):
    path = f"/api/v1/webhooks/twilio/{route}/"
    assert api.get(path).status_code == 405
    params = _params(ParentCallSid="CA-twilio-1")
    signed = {"HTTP_X_TWILIO_SIGNATURE": sign(f"http://testserver{path}", params)}
    for body in ("json", "multipart"):
        assert api.post(path, params, format=body, **signed).status_code == 415
    assert not CRMCallLog.objects.exists()


def test_the_proxy_opt_in(twilio_on, api, settings):
    """PE-90: off, the address is the one the server sees; on, the proxy's `https` counts."""
    params = _params(Caller="+919876543210")
    signature = sign("https://testserver/api/v1/webhooks/twilio/incoming-call/", params)
    forwarded = {
        "signature": signature, "HTTP_X_FORWARDED_PROTO": "https", "HTTP_HOST": "testserver",
    }
    assert settings.SECURE_PROXY_SSL_HEADER is None
    assert deliver(api, "incoming-call", params, **forwarded).status_code == 403
    settings.SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
    assert deliver(api, "incoming-call", params, **forwarded).status_code == 200


# --- ported: the call log -------------------------------------------------------------------


def test_an_inbound_call_is_logged(twilio_on, api):
    deliver(api, "incoming-call", _params(Caller="+919876543210", CallStatus="completed"))
    log = _log()
    assert (log.telephony_medium, log.type, log.status) == ("Twilio", "Incoming", "Completed")
    assert (getattr(log, "from"), getattr(log, "to")) == ("+911111111111", "+919876543210")


def test_the_call_log_shape_matches_exotels(twilio_on, api):
    from integrations.calls import MEDIUM_EXOTEL, record_call

    deliver(api, "incoming-call", _params(Caller="+919876543210", CallStatus="completed"))
    exotel, _ = record_call(
        call_id="EX-1", medium=MEDIUM_EXOTEL, call_type="Incoming", status="Completed", user="Guest"
    )
    exotel = _log(exotel.pk)
    assert set(vars(_log())) == set(vars(exotel))
    assert (exotel.type, exotel.status) == (_log().type, _log().status)


def test_a_redelivered_webhook_does_not_duplicate(twilio_on, api):
    for _ in range(2):
        deliver(api, "incoming-call", _params(Caller="+919876543210"))
    assert CRMCallLog.objects.count() == 1


@pytest.mark.parametrize(
    "raw,expected",
    [
        ("no-answer", "No Answer"),
        ("in-progress", "In Progress"),
        ("completed", "Completed"),
        ("busy", "Busy"),
        (None, ""),
    ],
)
def test_status_mapping(raw, expected):
    assert twilio.call_status(raw) == expected


def test_a_call_is_linked_and_stamped_guest(twilio_on, api, alice, administrator):
    """New: the row and its link are the webhook's, whoever the call is with; the agent rung is
    the receiver."""
    from sales.models import CRMLead

    lead = CRMLead(first_name="Ada", lead_owner=alice, mobile_no="+911111111111")
    lead.save(user=alice)
    _agent(alice, administrator, twilio_number="+919876543210")
    deliver(api, "incoming-call", _params(Caller="+911111111111"))
    log = _log()
    assert (log.owner_id, log.modified_by_id) == ("Guest", "Guest")
    assert (log.reference_doctype, log.reference_docname) == ("CRM Lead", lead.pk)
    assert (log.receiver_id, log.caller_id) == (alice.name, None)


# --- ported: TwiML --------------------------------------------------------------------------


def test_the_dial_response_is_well_formed_xml():
    root = ElementTree.fromstring(
        twilio.dial_number("+919876543210", caller_id="+911111111111", record=True)
    )
    assert root.tag == "Response"
    dial = root.find("Dial")
    assert dial.get("callerId") == "+911111111111"
    assert dial.find("Number").text == "+919876543210"


def test_twiml_escapes_the_values_it_is_given():
    xml = twilio.dial_number("<Hangup/>", caller_id='+91" evil="1', record=False)
    root = ElementTree.fromstring(xml)
    dial = root.find("Dial")
    assert dial.get("evil") is None
    assert dial.get("callerId") == '+91" evil="1'
    assert dial.find("Number").text == "<Hangup/>"
    assert root.find(".//Hangup") is None


def test_recording_is_off_when_the_setting_is_off():
    assert 'record="do-not-record"' in twilio.dial_number("+92", caller_id="+91", record=False)


def test_the_answer_is_xml_with_this_backends_callbacks(twilio_on, api, alice, administrator):
    """New, PE-67: `voice` answers the TwiML itself."""
    _agent(alice, administrator, twilio_number="+15550001")
    response = deliver(api, "voice", _params())
    assert response.status_code == 200, response.content[:300]
    assert response["Content-Type"].split(";")[0] == "text/xml"
    assert response.content.decode() == (
        '<?xml version="1.0" encoding="UTF-8"?><Response><Dial callerId="+15550001"'
        ' record="record-from-answer-dual" recordingStatusCallback='
        '"https://crm.example.com/api/v1/webhooks/twilio/recording/"'
        ' recordingStatusCallbackEvent="completed"><Number'
        ' statusCallbackEvent="initiated ringing answered completed" statusCallback='
        '"https://crm.example.com/api/v1/webhooks/twilio/call-status/"'
        ' statusCallbackMethod="POST">+919876543210</Number></Dial></Response>'
    )
    log = _log()
    assert (log.type, log.caller_id, getattr(log, "from")) == ("Outgoing", alice.name, "+15550001")


def test_a_call_by_administrator_has_its_caller(twilio_on, api, administrator):
    """PE-94."""
    _agent(administrator, administrator, twilio_number="+15550001")
    deliver(api, "voice", _params(Caller="client:Administrator"))
    assert _log().caller_id == "Administrator"


def test_an_unavailable_agent_gets_the_upstream_message(twilio_on, api):
    response = deliver(api, "incoming-call", _params(Caller="+919876543210", To="+910000000000"))
    assert response["Content-Type"].split(";")[0] == "text/xml"
    assert response.content.decode() == (
        '<?xml version="1.0" encoding="UTF-8"?><Response><Say>Agent is unavailable to take the '
        "call, please call after some time.</Say></Response>"
    )


def test_a_phone_agent_is_dialled_by_number(twilio_on, api, alice, administrator):
    _agent(
        alice, administrator,
        twilio_number="+919876543210", mobile_no="+911234567890", call_receiving_device="Phone",
    )
    xml = deliver(api, "incoming-call", _params(Caller="+911111111111")).content.decode()
    root = ElementTree.fromstring(xml)
    assert root.find("Dial/Number").text == "+911234567890"
    assert root.find("Dial").get("callerId") == "+911111111111"


def test_a_computer_agent_is_dialled_as_a_client(twilio_on, api, alice, administrator):
    _agent(alice, administrator, twilio_number="+919876543210", call_receiving_device="Computer")
    xml = deliver(api, "incoming-call", _params(Caller="+911111111111")).content.decode()
    assert ElementTree.fromstring(xml).find("Dial/Client").text == "alice(at)example.com"


# --- ported: the access token ---------------------------------------------------------------


def test_the_identity_round_trips():
    assert twilio.safe_identity("alice@example.com") == "alice(at)example.com"
    assert twilio.user_from_identity("alice(at)example.com") == "alice@example.com"


def test_the_access_token_is_a_jwt_twilio_will_accept(twilio_on, auth_api, alice, administrator):
    """And `test_the_token_is_signed_with_the_api_secret_not_the_auth_token`."""
    _agent(alice, administrator, twilio_number="+15550001")
    body = auth_api.post(TOKEN, {}, format="json").json()["message"]
    assert set(body) == {"token"}
    assert jwt.get_unverified_header(body["token"])["cty"] == "twilio-fpa;v=1"
    claims = jwt.decode(body["token"], API_SECRET, algorithms=["HS256"])
    assert (claims["iss"], claims["sub"]) == ("SK-key-789", ACCOUNT_SID)
    assert claims["exp"] - claims["iat"] == 3600
    assert claims["grants"] == {
        "identity": "alice(at)example.com",
        "voice": {"outgoing": {"application_sid": TWIML_SID}, "incoming": {"allow": True}},
    }
    with pytest.raises(jwt.InvalidSignatureError):
        jwt.decode(body["token"], AUTH_TOKEN, algorithms=["HS256"])


def test_the_access_tokens_other_answers(twilio_on, auth_api, api, settings):
    """`test_an_agent_without_a_twilio_number_gets_upstreams_error_shape` and
    `test_a_disabled_integration_returns_an_empty_token`."""
    assert auth_api.post(TOKEN, {}, format="json").json()["message"] == {
        "ok": False,
        "error": "caller_phone_identity_missing",
        "detail": "Phone number is not mapped to the caller",
    }
    settings.ENABLE_TWILIO = False
    assert auth_api.post(TOKEN, {}, format="json").json() == {"message": {}}
    assert api.post(TOKEN, {}, format="json").status_code == 401
    assert auth_api.get(TOKEN).status_code == 405


# --- ported: who a call rings ---------------------------------------------------------------


def test_the_deal_owner_is_preferred_when_several_agents_share_a_number(alice, bob, administrator):
    from sales.models import CRMDeal, CRMDealStatus

    for n, user in enumerate((alice, bob), start=1):
        _agent(
            user, administrator,
            twilio_number="+919876543210", mobile_no=f"+9100000000{n}", call_receiving_device="Phone",
        )
    CRMDeal(
        deal_owner=bob, status=CRMDealStatus.objects.get(pk="Qualification"), mobile_no="+911111111111"
    ).save(user=administrator)

    owners = twilio.number_owners("+91 98765-43210")
    assert list(owners) == [alice.name, bob.name]
    assert twilio.call_attender(owners, "+911111111111")["name"] == bob.name
    assert twilio.call_attender(owners, "+912222222222")["name"] == alice.name


def test_no_owners_means_no_attender():
    assert twilio.call_attender({}, "+911111111111") is None


# --- new: the two callbacks after the call --------------------------------------------------


@pytest.fixture
def published(monkeypatch):
    events = []
    monkeypatch.setattr(twilio.realtime, "publish", lambda *args, **kwargs: events.append(args))
    return events


@pytest.fixture
def logged(twilio_on, api):
    deliver(api, "incoming-call", _params(Caller="+919876543210"))
    return _log()


def test_a_recording_is_kept_with_the_calls_times(logged, api, outbound):
    """PE-75, with the strings Twilio's call record holds."""
    outbound.answers["/Calls/CA-twilio-1.json"] = {
        "status": "completed", "duration": "16",
        "start_time": "Tue, 31 Aug 2010 20:36:29 +0000", "end_time": "Tue, 31 Aug 2010 20:36:45 +0000",
    }
    params = _params(RecordingUrl="https://api.twilio.com/rec/RE1")
    response = deliver(api, "recording", params)
    assert (response.status_code, response.json()) == (200, {"message": {"ok": True}})
    log = _log()
    assert (log.recording_url, log.duration, log.status) == (
        "https://api.twilio.com/rec/RE1", 16, "Completed",
    )
    assert log.start_time == datetime(2010, 8, 31, 20, 36, 29, tzinfo=UTC)
    assert log.end_time == datetime(2010, 8, 31, 20, 36, 45, tzinfo=UTC)
    assert log.type == "Incoming"
    method, url, kwargs = outbound[-1]
    assert (method, url) == (
        "GET", "https://api.twilio.com/2010-04-01/Accounts/AC-account-123/Calls/CA-twilio-1.json",
    )
    assert kwargs["auth"] == (ACCOUNT_SID, AUTH_TOKEN)


@pytest.mark.parametrize(
    "value,expected",
    [
        ("2010-08-31T20:36:29Z", datetime(2010, 8, 31, 20, 36, 29, tzinfo=UTC)),
        ("Tue, 31 Aug 2010 20:36:29 -0000", datetime(2010, 8, 31, 20, 36, 29, tzinfo=UTC)),
        ("2010-13-45T00:00:00Z", None),
        ("soon", None),
        ("", None),
        (None, None),
    ],
)
def test_call_times(value, expected):
    assert twilio.call_time(value) == expected


def test_a_call_record_that_cannot_be_had_still_writes_the_recording(logged, api):
    response = deliver(api, "recording", _params(RecordingUrl="https://api.twilio.com/rec/RE1"))
    assert response.status_code == 200
    assert _log().recording_url == "https://api.twilio.com/rec/RE1"


def test_the_status_is_kept_published_and_sent_to_the_call(logged, api, outbound, published):
    """PE-79: once, on the parent call, the six fields."""
    outbound.answers["/UserDefinedMessages.json"] = {"sid": "KX1"}
    params = _params(
        CallSid="CA-leg-2", ParentCallSid="CA-twilio-1", CallStatus="no-answer", CallDuration="0",
        Caller="+919876543210",
    )
    response = deliver(api, "call-status", params)
    assert (response.status_code, response.json()) == (200, {"message": {"ok": True}})
    assert _log().status == "No Answer"

    status = {
        "ParentCallSid": "CA-twilio-1", "CallSid": "CA-leg-2", "CallStatus": "no-answer",
        "CallDuration": "0", "From": "+911111111111", "To": "+919876543210",
    }
    assert published == [("twilio_call_status", status)]
    method, url, kwargs = outbound[-1]
    assert (method, url) == (
        "POST",
        "https://api.twilio.com/2010-04-01/Accounts/AC-account-123/Calls/CA-twilio-1/"
        "UserDefinedMessages.json",
    )
    assert json.loads(kwargs["data"]["Content"]) == status
    assert (kwargs["attempts"], kwargs["auth"]) == (1, (ACCOUNT_SID, AUTH_TOKEN))


def test_the_log_then_the_event_then_one_message(logged, api, outbound, monkeypatch):
    """R-80c 1: the order, and what one outbound request may take."""
    steps = []
    real = twilio.record_call
    monkeypatch.setattr(
        twilio, "record_call", lambda **kwargs: steps.append("log") or real(**kwargs)
    )
    monkeypatch.setattr(twilio.realtime, "publish", lambda *args: steps.append("event"))
    sending = http.request

    def request(method, url, **kwargs):
        if method == "POST":
            steps.append("message")
        return sending(method, url, **kwargs)

    monkeypatch.setattr(http, "request", request)
    outbound.answers["/UserDefinedMessages.json"] = {"sid": "KX1"}
    deliver(api, "call-status", _params(ParentCallSid="CA-twilio-1", Caller="+919876543210"))
    assert steps == ["log", "event", "message"]
    # No request names a timeout of its own, so the shared one applies.
    assert all("timeout" not in kwargs for _, _, kwargs in outbound)
    assert http.DEFAULT_TIMEOUT == (5, 20)


def test_a_message_that_cannot_be_sent_leaves_the_webhook_done(logged, api, published, caplog):
    params = _params(ParentCallSid="CA-twilio-1", CallStatus="completed", Caller="+919876543210")
    response = deliver(api, "call-status", params)
    assert (response.status_code, response.json()) == (200, {"message": {"ok": True}})
    assert _log().status == "Completed"
    assert len(published) == 1
    assert "the status of call CA-twilio-1 was not sent" in caplog.text
    for secret in (AUTH_TOKEN, API_SECRET, "eyJ"):
        assert secret not in caplog.text


@pytest.mark.parametrize("route", ["recording", "call-status"])
def test_a_call_with_no_log_is_404(twilio_on, api, outbound, published, route):
    response = deliver(api, route, _params(ParentCallSid="CA-nothing", CallSid="CA-nothing"))
    assert response.status_code == 404
    body = response.json()
    assert body["message"] == "Call log not found"
    assert json.loads(json.loads(body["_server_messages"])[0])["title"] == "Not Found"
    assert (list(outbound), published) == ([], [])
