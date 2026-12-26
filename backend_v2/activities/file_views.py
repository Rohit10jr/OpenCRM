"""`/files/<path>` and `/private/files/<path>`: the bytes behind a File row (specs/ACTIVITIES.md
§3.7, §8 row 6; old `backend/frappe_core/file_views.py`, `backend/config/urls.py:9-13`).

Outside `/api/v1/` and unchanged, because the URL is what `File.file_url` holds and what note
and comment HTML embeds. Plain Django views (`activities/file_urls.py`), GET only.

- **`/files/`** is public, as upstream's web server serves it: no session, no rule.
- **`/private/files/`** is upstream's `download_private_file` (`response.py:296-308`): a
  signed-in caller, then 403 "You don't have permission to access this file" unless one File
  row at that URL is readable under the File rule (`find_file_by_url`); the `fid` query input
  narrows that to the one row named; readable but missing bytes is 404.

**Who the caller is.** The bearer header, as on every API call, else the `access_token`
cookie the frontend keeps for this route alone (a browser puts no header on an `<img>`). A
stale or invalid header falls back to the cookie; both go through
`VersionedJWTAuthentication`, so a token revoked by a version bump (PE-32) opens no file.
The cookie is read here and nowhere else, and only on a GET.
"""

from __future__ import annotations

from pathlib import Path

from django.http import FileResponse, Http404, HttpResponseForbidden
from django.views.decorators.http import require_GET

from activities import files as file_store

#: The cookie the frontend keeps a copy of the access token in, for this route only.
ACCESS_COOKIE = "access_token"

#: `response.py:301` and `305`, verbatim.
FORBIDDEN = "You don't have permission to access this file"


def authenticated_user(request):
    """The user the bearer header names, else the one the cookie names, else None."""
    from rest_framework_simplejwt.exceptions import AuthenticationFailed, InvalidToken, TokenError

    from accounts.authentication import VersionedJWTAuthentication

    auth = VersionedJWTAuthentication()
    try:
        pair = auth.authenticate(request)
    except (InvalidToken, TokenError, AuthenticationFailed):
        pair = None
    if pair is not None:
        return pair[0]
    raw = request.COOKIES.get(ACCESS_COOKIE)
    if not raw:
        return None
    try:
        return auth.get_user(auth.get_validated_token(raw))
    except (InvalidToken, TokenError, AuthenticationFailed):
        return None


def find_file_by_url(url: str, user, name: str | None = None):
    """`utils.py:494-507` (old `files.py:161-176`): the first File row at `url` that `user`
    may read. A file can hang off several documents; if any one lets the user in, the bytes
    are theirs to fetch. `name` (`fid`) narrows the rows to that one."""
    from activities.models import File
    from activities.permissions import FileRules

    rows = File._default_manager.filter(file_url=str(url))
    if name:
        rows = rows.filter(pk=str(name))
    for row in rows:
        if FileRules.has_object_rule(user, row, "read") is not False:
            return row
    return None


def _serve(path: Path, file_name: str, private: bool) -> FileResponse:
    """`response.py:329-360`: inline, except the types a browser would execute."""
    as_attachment = path.suffix.lower() in file_store.FORCE_DOWNLOAD_EXTENSIONS
    response = FileResponse(open(path, "rb"), as_attachment=as_attachment, filename=file_name)
    if private:
        response["Cache-Control"] = "private"
    return response


@require_GET
def public_file(request, path: str):
    """`/files/<path>`: public, no session needed."""
    disk = file_store.path_for_url(file_store.PUBLIC_URL + path)
    if disk is None or not disk.is_file():
        raise Http404
    return _serve(disk, disk.name, private=False)


@require_GET
def private_file(request, path: str):
    """`/private/files/<path>`: a signed-in caller the File rule admits. An address that names
    no file (an escape, a NUL byte) is refused first, before the token's user is looked up,
    with the same 403 (Codex R-68)."""
    url = file_store.PRIVATE_URL + path
    disk = file_store.path_for_url(url)
    if disk is None:
        return HttpResponseForbidden(FORBIDDEN)
    user = authenticated_user(request)
    if user is None:
        return HttpResponseForbidden(FORBIDDEN)
    row = find_file_by_url(url, user, name=request.GET.get("fid"))
    if row is None:
        return HttpResponseForbidden(FORBIDDEN)
    if not disk.is_file():
        raise Http404
    return _serve(disk, row.file_name or disk.name, private=True)
