"""Facebook's Graph API (specs/INTEGRATIONS.md §3.4, §5; old
`backend/crm_app/integrations/facebook/graph.py`)."""

from __future__ import annotations

import logging
import re
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from core import http

logger = logging.getLogger(__name__)

API_HOST = "graph.facebook.com"
API_ROOT = f"https://{API_HOST}/v23.0"
PAGE_SIZE = 500
MAX_PAGES = 100


class FacebookApiError(Exception):
    """A request Facebook refused, or an answer that cannot be read."""


def get(endpoint: str, token: str, **params) -> dict:
    """One call, the token in a header and never in the address (UPSTREAM_BUGS #33). Raises
    `FacebookApiError`, or the transport's own error."""
    return _request(f"{API_ROOT}/{endpoint.lstrip('/')}", token, params)


def get_all(endpoint: str, token: str, **params) -> tuple[list[dict], bool]:
    """Every row behind Facebook's pages, and whether that is all of them: False when
    `MAX_PAGES` were read and more remain. A page that fails, the first or a later one, raises
    (PE-96); so does a next page on another host, which is not requested (PE-89)."""
    body = get(endpoint, token, limit=PAGE_SIZE, **params)
    rows = list(body.get("data") or [])
    for _page in range(1, MAX_PAGES):
        following = (body.get("paging") or {}).get("next")
        if not following:
            return rows, True
        body = _request(_next_page(following), token, None)
        rows.extend(body.get("data") or [])
    return rows, not (body.get("paging") or {}).get("next")


def _next_page(address: str) -> str:
    """Facebook's own next address, without the token it writes into it."""
    parts = urlsplit(address)
    if (parts.scheme, parts.netloc) != ("https", API_HOST):
        raise FacebookApiError("The next page is not on Facebook's API host")
    query = [
        (name, value)
        for name, value in parse_qsl(parts.query)
        if name.casefold() != "access_token"
    ]
    return urlunsplit(parts._replace(query=urlencode(query)))


def _request(address: str, token: str, params: dict | None) -> dict:
    response = http.request(
        "GET", address, params=params, headers={"Authorization": f"Bearer {token}"}
    )
    try:
        body = response.json()
    except ValueError:
        body = None
    if not isinstance(body, dict):
        raise FacebookApiError(f"HTTP {response.status_code}, no readable answer")
    if response.status_code >= 400 or "error" in body:
        error = body.get("error")
        message = error.get("message") if isinstance(error, dict) else error
        raise FacebookApiError(_cleaned(str(message or f"HTTP {response.status_code}"), token))
    return body


def _cleaned(message: str, token: str) -> str:
    """Facebook's sentence with `[REDACTED]` for the token in use, for the userinfo of an address
    in it, and for an address's `access_token`."""
    if token:
        message = message.replace(token, "[REDACTED]")
    message = re.sub(r"(://)[^/\s@]+@", r"\1[REDACTED]@", message)
    return re.sub(r"(access_token=)[^&\s\"'<>]+", r"\1[REDACTED]", message, flags=re.IGNORECASE)
