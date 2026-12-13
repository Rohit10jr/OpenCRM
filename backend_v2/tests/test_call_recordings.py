"""A call's recording (PE-82; specs/INTEGRATIONS.md §5; milestone int-9). New: the old backend
does not serve it; the rules are upstream's `crm/integrations/api.py:166-299` with PE-82's four
limits.

`names` answers for the DNS and `web` for what the checked address sends back; nothing reaches
the network. Each request is looked at as it would leave: the address connected to, the host it
is for, and its credentials.
"""

import asyncio
import datetime
import io
import ssl
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest
import requests
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import NameOID
from requests.adapters import HTTPAdapter
from requests.auth import _basic_auth_str
from urllib3 import HTTPResponse

from accounts.services import issue_tokens
from activities.models import CRMCallLog
from integrations import recordings
from integrations.models import CRMExotelSettings, CRMTwilioSettings

pytestmark = pytest.mark.django_db

TWILIO_URL = "https://api.twilio.com/2010-04-01/Accounts/AC1/Recordings/RE1"
SOUND = b"ID3" + b"\0" * 200_000
FORBIDDEN = b"You don't have permission to access this file"


@pytest.fixture(autouse=True)
def names(monkeypatch):
    """Every host is at 93.184.216.34 but those named here."""
    hosts = {}

    def getaddrinfo(host, port, **kwargs):
        found = hosts.get(host, ["93.184.216.34"])
        if isinstance(found, Exception):
            raise found
        return [(None, None, None, "", (address, port)) for address in found]

    monkeypatch.setattr(recordings.socket, "getaddrinfo", getaddrinfo)
    return hosts


@pytest.fixture(autouse=True)
def web(monkeypatch):
    """Answers by address, `(status, headers, body)` or an exception; the requests it got."""

    class Web(dict):
        sent = None

    answers = Web()
    answers.sent = []

    def send(adapter, request, **kwargs):
        pool = adapter.poolmanager.connection_pool_kw
        answers.sent.append(
            {
                "url": request.url,
                "host": request.headers["Host"],
                "auth": request.headers.get("Authorization"),
                "range": request.headers.get("Range"),
                "tls": (pool.get("server_hostname"), pool.get("assert_hostname")),
                "timeout": kwargs["timeout"],
                "proxies": dict(kwargs.get("proxies") or {}),
            }
        )
        path = request.url.split("/", 3)[3]
        found = answers.get(f"{request.headers['Host']}/{path}", (200, {"Content-Type": "audio/mpeg"}, SOUND))
        if isinstance(found, Exception):
            raise found
        status, headers, body = found
        answer = requests.Response()
        answer.status_code = status
        answer.headers = requests.structures.CaseInsensitiveDict(headers)
        answer.raw = HTTPResponse(io.BytesIO(body), headers=headers, status=status, preload_content=False)
        answer.url, answer.request = request.url, request
        return answer

    monkeypatch.setattr(HTTPAdapter, "send", send)
    return answers


@pytest.fixture
def providers(administrator):
    twilio = CRMTwilioSettings.objects.get()
    twilio.api_key, twilio.api_secret = "SK1", "twilio-secret"
    twilio.save(user=administrator)
    exotel = CRMExotelSettings.objects.get()
    exotel.api_key, exotel.api_token, exotel.subdomain = "EK1", "exotel-token", "ccm.example.net"
    exotel.save(user=administrator)


@pytest.fixture
def call(alice):
    def _call(url=TWILIO_URL, medium="Twilio"):
        log = CRMCallLog(
            id="CA 1/2", status="Completed", type="Incoming", telephony_medium=medium,
            recording_url=url, **{"from": "+1", "to": "+2"},
        )
        log.save(user=alice)
        return log

    return _call


PATH = "/private/files/call-recordings/CA%201%2F2/"


def body_of(response):
    """Read as daphne reads it, part by part."""

    async def read():
        return [part async for part in response.streaming_content]

    return asyncio.run(read())


def message(response):
    return response.status_code, response.json()["message"]


# --- who, and how the player asks ----------------------------------------------------------------


@pytest.mark.parametrize(
    "roles,allowed",
    [([], False), (["Sales User"], True), (["Sales Manager"], True), (["System Manager"], True), (None, True)],
)
def test_who_plays_a_recording(call, api_as, make_user, administrator, web, roles, allowed):
    """Whoever reads the call log (PE-55); None is Administrator by name."""
    log = call()
    if roles is None:
        administrator.groups.clear()
        administrator.clear_roles_cache()
        user = administrator
    else:
        user = make_user("caller@example.com", roles=roles)
    response = api_as(user).get(PATH)
    if allowed:
        assert response.status_code == 200, response
        assert b"".join(body_of(response)) == SOUND
    else:
        assert message(response) == (403, f"No permission for CRM Call Log {log.pk}")
        assert web.sent == []


def test_the_player_is_known_by_its_cookie(call, api, alice):
    """An audio element sends the cookie kept for `/private/files` and its own Accept."""
    call()
    assert (api.get(PATH).status_code, api.get(PATH).content) == (403, FORBIDDEN)
    api.cookies["access_token"] = "not-a-token"
    assert api.get(PATH).content == FORBIDDEN
    api.cookies["access_token"] = issue_tokens(alice)["access"]
    assert api.get(PATH, HTTP_ACCEPT="audio/webm,audio/ogg").status_code == 200
    assert api.post(PATH).status_code == 405


def test_details_names_this_route(call, auth_api):
    log = call()
    details = auth_api.get(f"/api/v1/call-logs/{log.pk}/details/").json()["message"]
    assert details["recording_url_path"] == PATH
    assert auth_api.get(details["recording_url_path"]).status_code == 200


def test_what_is_not_there(call, auth_api):
    assert message(auth_api.get(PATH)) == (404, "Call log not found")
    call(url="")
    assert message(auth_api.get(PATH)) == (404, "Recording URL not found")


# --- what is passed on -----------------------------------------------------------------------------


def test_the_part_asked_for_and_its_lengths(call, auth_api, web, providers):
    call()
    web[TWILIO_URL.removeprefix("https://")] = (
        206,
        {"Content-Type": "audio/wav", "Content-Length": "4", "Content-Range": "bytes 0-3/9", "Set-Cookie": "a=b"},
        b"RIFF",
    )
    response = auth_api.get(PATH, HTTP_RANGE="bytes=0-3")
    assert response.status_code == 206
    assert b"".join(body_of(response)) == b"RIFF"
    assert {name: response[name] for name in (
        "Content-Type", "Content-Length", "Content-Range", "Accept-Ranges", "Cache-Control",
        "X-Content-Type-Options",
    )} == {
        "Content-Type": "audio/wav", "Content-Length": "4", "Content-Range": "bytes 0-3/9",
        "Accept-Ranges": "bytes", "Cache-Control": "private", "X-Content-Type-Options": "nosniff",
    }
    assert "Set-Cookie" not in response
    sent = web.sent[0]
    assert (sent["range"], sent["timeout"]) == ("bytes=0-3", 30)


def test_it_is_streamed_in_parts(call, auth_api):
    call()
    parts = body_of(auth_api.get(PATH))
    assert len(parts) > 1 and max(map(len, parts)) <= recordings.CHUNK


@pytest.mark.parametrize(
    "sent,answered",
    [
        ("audio/ogg; codecs=opus", "audio/ogg; codecs=opus"), ("Video/MP4", "Video/MP4"),
        ("text/html", "audio/mpeg"), ("image/svg+xml", "audio/mpeg"), (None, "audio/mpeg"),
    ],
)
def test_only_sound_or_video_is_answered_as_itself(call, auth_api, web, sent, answered):
    call()
    headers = {"Content-Type": sent} if sent else {}
    web[TWILIO_URL.removeprefix("https://")] = (200, headers, b"x")
    assert auth_api.get(PATH)["Content-Type"] == answered


@pytest.mark.parametrize(
    "answer", [(404, {}, b""), (500, {}, b""), requests.ConnectionError("refused"), requests.Timeout("slow")]
)
def test_a_provider_that_does_not_give_it(call, auth_api, web, providers, caplog, answer):
    """Logged with the call's name and nothing of the credentials it was asked with (R-84c 2)."""
    log = call()
    web[TWILIO_URL.removeprefix("https://")] = answer
    assert message(auth_api.get(PATH)) == (404, "Recording URL not found")
    assert web.sent[0]["auth"] == TWILIO
    assert log.pk in caplog.text
    for secret in ("SK1", "twilio-secret", "EK1", "exotel-token", TWILIO.removeprefix("Basic "), "Authorization"):
        assert secret not in caplog.text


# --- which addresses -------------------------------------------------------------------------------


@pytest.mark.parametrize(
    "url", ["ftp://example.com/a", "file:///etc/hosts", "/a.mp3", "https://", "https://example.com:99999/a"]
)
def test_what_is_no_web_address(call, auth_api, web, url):
    call(url=url)
    assert message(auth_api.get(PATH)) == (417, "Invalid recording URL")
    assert web.sent == []


def test_a_host_with_no_address(call, auth_api, names):
    names["api.twilio.com"] = OSError("unknown host")
    call()
    assert message(auth_api.get(PATH)) == (417, "Invalid recording URL")


@pytest.mark.parametrize(
    "addresses",
    [
        ["127.0.0.1"], ["10.0.0.5"], ["192.168.1.1"], ["172.16.0.1"], ["169.254.169.254"], ["0.0.0.0"],
        ["100.64.0.1"], ["224.0.0.1"], ["::1"], ["fd00::1"], ["fe80::1"], ["::ffff:127.0.0.1"],
        ["93.184.216.34", "10.0.0.5"],
    ],
)
def test_only_public_addresses_are_fetched(call, auth_api, names, web, addresses):
    """Every one a host has."""
    names["example.com"] = addresses
    call(url="http://example.com/a.mp3", medium="Manual")
    assert message(auth_api.get(PATH)) == (417, "Recording URL is not allowed")
    assert web.sent == []


def test_the_connection_is_to_the_address_that_was_checked(call, auth_api, web, names):
    names["cdn.example.com"] = ["2606:2800:220:1::1"]
    call(url="https://ann:pw@cdn.example.com:8443/a.mp3?x=1#t", medium="Manual")
    assert auth_api.get(PATH).status_code == 200
    sent = web.sent[0]
    assert sent["url"] == "https://[2606:2800:220:1::1]:8443/a.mp3?x=1"
    assert (sent["host"], sent["tls"]) == ("cdn.example.com:8443", ("cdn.example.com",) * 2)
    # The address's own userinfo is not sent.
    assert sent["auth"] is None


def test_the_machines_proxy_is_not_used(call, auth_api, web, monkeypatch):
    for name in ("HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY"):
        monkeypatch.setenv(name, "http://proxy.example.com:3128")
    call()
    assert auth_api.get(PATH).status_code == 200
    assert web.sent[0]["proxies"] == {}


@pytest.fixture
def https_server(tmp_path):
    """A real HTTPS server on this machine whose certificate is for `rec.example.com`."""
    key = ec.generate_private_key(ec.SECP256R1())
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "rec.example.com")])
    now = datetime.datetime.now(datetime.UTC)
    certificate = (
        x509.CertificateBuilder()
        .subject_name(name).issuer_name(name).public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - datetime.timedelta(days=1))
        .not_valid_after(now + datetime.timedelta(days=1))
        .add_extension(x509.SubjectAlternativeName([x509.DNSName("rec.example.com")]), critical=False)
        .add_extension(x509.BasicConstraints(ca=True, path_length=None), critical=True)
        .sign(key, hashes.SHA256())
    )
    pem = tmp_path / "server.pem"
    pem.write_bytes(
        key.private_bytes(
            serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()
        )
        + certificate.public_bytes(serialization.Encoding.PEM)
    )
    asked = []

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            asked.append((self.headers["Host"], self.path))
            self.send_response(200)
            self.send_header("Content-Length", "2")
            self.end_headers()
            self.wfile.write(b"ok")

        def log_message(self, *args):
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(pem)
    server.socket = context.wrap_socket(server.socket, server_side=True)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield server.server_port, str(pem), asked
    server.shutdown()
    server.server_close()


def test_a_pinned_connection_still_checks_the_certificate(https_server, monkeypatch):
    """The one test with a real connection, to this machine: the adapter connects to the address
    it is given, and the certificate must be the named host's."""
    monkeypatch.undo()
    port, trusted, asked = https_server

    def get(host):
        with requests.Session() as session:
            session.trust_env = False
            session.mount("https://", recordings.PinnedAdapter("127.0.0.1", host))
            return session.get(f"https://{host}:{port}/a?b=1", verify=trusted, timeout=10)

    assert get("rec.example.com").content == b"ok"
    assert asked == [(f"rec.example.com:{port}", "/a?b=1")]
    with pytest.raises(requests.exceptions.SSLError):
        get("other.example.com")
    assert len(asked) == 1


# --- redirects ----------------------------------------------------------------------------------------


def test_a_redirect_is_checked_and_goes_without_the_credentials(call, auth_api, web, providers):
    call()
    web[TWILIO_URL.removeprefix("https://")] = (302, {"Location": "https://media.example.com/RE1.mp3?sig=1"}, b"")
    assert auth_api.get(PATH, HTTP_RANGE="bytes=0-").status_code == 200
    first, second = web.sent
    assert first["auth"] == _basic_auth_str("SK1", "twilio-secret")
    assert (second["host"], second["auth"], second["range"]) == ("media.example.com", None, "bytes=0-")


def test_a_redirect_within_the_provider_goes_without_them_too(call, auth_api, web, providers):
    call()
    web[TWILIO_URL.removeprefix("https://")] = (307, {"Location": "/elsewhere"}, b"")
    auth_api.get(PATH)
    assert [(sent["host"], bool(sent["auth"])) for sent in web.sent] == [
        ("api.twilio.com", True), ("api.twilio.com", False),
    ]


def test_a_redirect_inward_is_refused(call, auth_api, web, names):
    names["inside.example.com"] = ["10.0.0.5"]
    for number, target in enumerate(("http://inside.example.com/", "ftp://example.com/", "http://127.0.0.1/")):
        names["127.0.0.1"] = ["127.0.0.1"]
        web.sent.clear()
        CRMCallLog.objects.all().delete()
        call(url=f"https://example.com/{number}", medium="Manual")
        web[f"example.com/{number}"] = (302, {"Location": target}, b"")
        assert auth_api.get(PATH).status_code == 417
        assert len(web.sent) == 1


def test_five_requests_at_most(call, auth_api, web):
    call(url="https://example.com/0", medium="Manual")
    for number in range(5):
        web[f"example.com/{number}"] = (302, {"Location": f"/{number + 1}"}, b"")
    assert message(auth_api.get(PATH)) == (417, "Too many redirects while fetching recording")
    assert len(web.sent) == 5
    web["example.com/4"] = (200, {"Content-Type": "audio/mpeg"}, b"x")
    assert auth_api.get(PATH).status_code == 200


# --- where the credentials go ---------------------------------------------------------------------------


TWILIO, EXOTEL = _basic_auth_str("SK1", "twilio-secret"), _basic_auth_str("EK1", "exotel-token")


@pytest.mark.parametrize(
    "medium,url,auth",
    [
        ("Twilio", TWILIO_URL, TWILIO),
        ("Twilio", "https://API.TWILIO.COM./a", TWILIO),
        ("Twilio", "http://api.twilio.com/a", None),
        ("Twilio", "https://example.com/a", None),
        ("Twilio", "https://api.twilio.com.example.com/a", None),
        ("Twilio", "https://api.twilio.com@example.com/a", None),
        ("Twilio", "https://evil-api.twilio.com/a", None),
        ("Twilio", "https://recordings.exotel.com/a", None),
        ("Exotel", "https://recordings.exotel.com/a", EXOTEL),
        ("Exotel", "https://api.in.exotel.in/a", EXOTEL),
        ("Exotel", "https://exotel.com/a", EXOTEL),
        ("Exotel", "https://ccm.example.net/a", EXOTEL),
        ("Exotel", "http://recordings.exotel.com/a", None),
        ("Exotel", "https://evil-exotel.com/a", None),
        ("Exotel", "https://exotel.com.example.com/a", None),
        ("Exotel", "https://other.example.net/a", None),
        ("Manual", TWILIO_URL, None),
    ],
)
def test_the_credentials_go_to_the_provider_only(call, auth_api, web, providers, medium, url, auth):
    call(url=url, medium=medium)
    assert auth_api.get(PATH).status_code == 200
    assert web.sent[0]["auth"] == auth


def test_a_provider_with_no_credentials_is_asked_without(call, auth_api, web):
    call()
    assert auth_api.get(PATH).status_code == 200
    assert web.sent[0]["auth"] is None
