"""A call's recording, fetched from its provider and passed on to the player (PE-82;
specs/INTEGRATIONS.md §5; upstream `crm/integrations/api.py:166-299`).

The recording's address comes from the call log. Only a public address is fetched, at every
redirect; the provider's credentials are sent to the provider's host only, over HTTPS; and
only sound or video is passed on as what it says it is.
"""

from __future__ import annotations

import ipaddress
import logging
import socket
from urllib.parse import urljoin, urlsplit, urlunsplit

import requests
from asgiref.sync import sync_to_async
from django.http import StreamingHttpResponse
from requests.adapters import HTTPAdapter

from core.exceptions import DoesNotExistError, throw
from core.translate import _

from .calls import MEDIUM_EXOTEL, MEDIUM_TWILIO
from .exotel import exotel_settings
from .twilio import twilio_settings

logger = logging.getLogger(__name__)

#: The first request and at most four redirects, as upstream's loop.
MAX_FETCHES = 5
TIMEOUT = 30
CHUNK = 64 * 1024
TWILIO_HOST = "api.twilio.com"
EXOTEL_DOMAINS = ("exotel.com", "exotel.in")
PLAYABLE = ("audio/", "video/")


def recording_response(log, *, range_header: str | None) -> StreamingHttpResponse:
    """The recording, or the part the player asked for, with the lengths it needs to show the
    time and to seek."""
    if not log.recording_url:
        raise DoesNotExistError(_("Recording URL not found"))
    # As it is stored: what is passed on keeps its length.
    headers = {"Accept-Encoding": "identity"}
    if range_header:
        headers["Range"] = range_header
    try:
        answer, session = _fetch(log.recording_url, log.telephony_medium, headers)
    except requests.RequestException:
        logger.warning("recording: call %s's could not be fetched", log.pk, exc_info=True)
        raise DoesNotExistError(_("Recording URL not found")) from None
    if answer.status_code >= 400:
        logger.warning("recording: call %s's was refused, HTTP %s", log.pk, answer.status_code)
        _close(answer, session)
        raise DoesNotExistError(_("Recording URL not found"))

    response = StreamingHttpResponse(
        _chunks(answer, session),
        status=answer.status_code,
        content_type=_content_type(answer.headers.get("Content-Type")),
    )
    response["Accept-Ranges"] = "bytes"
    response["Cache-Control"] = "private"
    response["X-Content-Type-Options"] = "nosniff"
    for name in ("Content-Length", "Content-Range"):
        if answer.headers.get(name):
            response[name] = answer.headers[name]
    return response


def _content_type(sent: str | None) -> str:
    sent = (sent or "").strip()
    return sent if sent.lower().startswith(PLAYABLE) else "audio/mpeg"


async def _chunks(answer, session):
    """Read as the player takes it: the server is ASGI, where a plain iterator would be read to
    its end before anything is sent."""
    parts = answer.raw.stream(CHUNK, decode_content=False)
    try:
        while (part := await sync_to_async(next)(parts, None)) is not None:
            yield part
    finally:
        await sync_to_async(_close)(answer, session)


def _close(answer, session) -> None:
    answer.close()
    session.close()


# -- where the credentials go ------------------------------------------------------------------


def _credentials(address: str, medium: str) -> tuple[str, str] | None:
    """The provider's key and secret when `address` is the provider's own, over HTTPS; None for
    any other, which is fetched without them, as a call logged by hand."""
    parts = urlsplit(address)
    if parts.scheme != "https":
        return None
    host = (parts.hostname or "").rstrip(".").lower()
    if medium == MEDIUM_TWILIO and host == TWILIO_HOST:
        row = twilio_settings()
        pair = row.api_key, row.get_password("api_secret")
    elif medium == MEDIUM_EXOTEL and _is_exotel(host):
        row = exotel_settings()
        pair = row.api_key, row.get_password("api_token")
    else:
        return None
    return pair if all(pair) else None


def _is_exotel(host: str) -> bool:
    configured = exotel_settings().subdomain.strip().rstrip("/").lower()
    return (bool(configured) and host == configured) or any(
        host == domain or host.endswith(f".{domain}") for domain in EXOTEL_DOMAINS
    )


# -- the fetch ----------------------------------------------------------------------------------


def _fetch(address: str, medium: str, headers: dict):
    """Follow each redirect by hand, so that every address is checked, and the credentials are
    sent with the first request only."""
    auth = _credentials(address, medium)
    for _fetched in range(MAX_FETCHES):
        answer, session = _get(address, auth, headers)
        following = answer.headers.get("Location") if answer.is_redirect else None
        if not following:
            return answer, session
        _close(answer, session)
        address, auth = urljoin(address, following), None
    throw(_("Too many redirects while fetching recording"))


def _get(address: str, auth, headers: dict):
    try:
        parts = urlsplit(address)
        port = parts.port or (443 if parts.scheme == "https" else 80)
    except ValueError:
        throw(_("Invalid recording URL"))
    if parts.scheme not in ("http", "https") or not parts.hostname:
        throw(_("Invalid recording URL"))

    session = requests.Session()
    # Neither the machine's proxy, which would connect for us, nor its .netrc.
    session.trust_env = False
    session.mount(f"{parts.scheme}://", PinnedAdapter(_public_address(parts.hostname, port), parts.hostname))
    # Userinfo in an address would be sent as credentials of its own.
    host = f"[{parts.hostname}]" if ":" in parts.hostname else parts.hostname
    netloc = f"{host}:{parts.port}" if parts.port else host
    try:
        answer = session.get(
            urlunsplit(parts._replace(netloc=netloc, fragment="")),
            auth=auth, headers=headers, stream=True, timeout=TIMEOUT, allow_redirects=False,
        )
    except requests.RequestException:
        session.close()
        raise
    return answer, session


def _public_address(hostname: str, port: int) -> str:
    """The address to connect to: refused unless every one the host resolves to is public."""
    try:
        found = socket.getaddrinfo(hostname, port, proto=socket.IPPROTO_TCP)
    except (OSError, UnicodeError):
        throw(_("Invalid recording URL"))
    addresses = [info[4][0] for info in found]
    if not addresses:
        throw(_("Invalid recording URL"))
    for address in addresses:
        ip = ipaddress.ip_address(address)
        if not ip.is_global or ip.is_multicast:
            throw(_("Recording URL is not allowed"))
    return addresses[0]


class PinnedAdapter(HTTPAdapter):
    """Connects to the address that was checked, while the request, the certificate check and
    its SNI keep the host's name."""

    def __init__(self, address: str, hostname: str):
        self._address = address
        self._hostname = hostname
        super().__init__()

    def send(self, request, **kwargs):
        parts = urlsplit(request.url)
        port = f":{parts.port}" if parts.port else ""
        literal = f"[{self._address}]" if ":" in self._address else self._address
        name = f"[{parts.hostname}]" if ":" in parts.hostname else parts.hostname
        request.url = urlunsplit(parts._replace(netloc=f"{literal}{port}"))
        request.headers["Host"] = f"{name}{port}"
        if parts.scheme == "https":
            self.poolmanager.connection_pool_kw["server_hostname"] = self._hostname
            self.poolmanager.connection_pool_kw["assert_hostname"] = self._hostname
        return super().send(request, **kwargs)
