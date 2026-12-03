"""Uploaded bytes on disk, and the upload itself (specs/ACTIVITIES.md §3.5, §3.7; act-6).

Ported from `backend/frappe_platform/files.py` (the store) and
`backend/crm_app/api/upload.py` (the upload), which port upstream's
`frappe/core/doctype/file/utils.py`, `frappe.utils.get_files_path`,
`frappe/utils/image.py:optimize_image` and `frappe/handler.py:upload_file`.

**Where the bytes live.** Upstream keeps a site's files under `sites/<site>/public/files` and
`sites/<site>/private/files`, and `File.file_url` is the path a browser fetches them by:
`/files/<name>` or `/private/files/<name>`. Here the two folders sit under `MEDIA_ROOT` as
`files` and `private/files`, as in `backend/`, so a URL and its disk path differ only by the
root. Serving them is `activities/file_views.py`.

**The upload** (`upload_file`) is the old `upload_file` after the route's own checks: the
resource's write check is handed in by `core.mixins.upload.UploadMixin` (`check_write`), so
the user and the rule arrive as arguments, never from a global (S16).
"""

from __future__ import annotations

import hashlib
import io
import os
import re
import secrets
from mimetypes import guess_type
from pathlib import Path
from urllib.parse import unquote

from django.conf import settings
from django.db import transaction

from core.exceptions import PermissionError as APIPermissionError
from core.exceptions import throw
from core.query import by_name
from core.translate import _

URL_PREFIXES = ("http://", "https://")
PUBLIC_URL = "/files/"
PRIVATE_URL = "/private/files/"

#: `frappe/utils/response.py:311-327`: served as a download, never inline, because a
#: browser would run what is inside them.
FORCE_DOWNLOAD_EXTENSIONS = (
    ".svg", ".svgz", ".html", ".htm", ".xhtml", ".xht", ".shtml", ".shtm", ".mhtml", ".mht",
    ".xml",
)

#: `handler.py:28-45`: what a user without desk access may upload (old `upload.py:30-45`).
ALLOWED_MIMETYPES = (
    "image/png",
    "image/jpeg",
    "image/gif",
    "application/pdf",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.ms-excel",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/vnd.oasis.opendocument.text",
    "application/vnd.oasis.opendocument.spreadsheet",
    "text/plain",
    "video/quicktime",
    "video/mp4",
    "text/csv",
)

#: The file picker's limits (old `crm_app/api/misc.py:152-172`): upstream reads them from
#: System Settings and the DocType meta; no CRM doctype sets `max_attachments` or
#: `make_attachments_public`, so they are constants.
DEFAULT_ALLOWED_FILE_EXTENSIONS = [
    "JPG", "JPEG", "PNG", "GIF", "WEBP", "SVG", "PDF", "DOC", "DOCX", "XLS", "XLSX",
    "PPT", "PPTX", "CSV", "TXT", "ZIP", "MP3", "MP4", "MOV", "AVI",
]
DEFAULT_MAX_FILE_SIZE = 25 * 1024 * 1024


def uploader_defaults() -> dict:
    """The old `get_file_uploader_defaults` answer, verbatim (`misc.py:162-172`)."""
    return {
        "allowed_file_types": DEFAULT_ALLOWED_FILE_EXTENSIONS,
        "max_file_size": DEFAULT_MAX_FILE_SIZE,
        "max_number_of_files": None,
        "make_attachments_public": False,
    }


# --- the store (old `frappe_platform/files.py:51-176`) ---------------------------------------


def max_file_size() -> int:
    """`frappe/core/api/file.py:get_max_file_size`: 25 MB unless `settings.MAX_FILE_SIZE`."""
    return int(getattr(settings, "MAX_FILE_SIZE", DEFAULT_MAX_FILE_SIZE))


def get_files_path(*parts: str, is_private: bool = False) -> Path:
    """`MEDIA_ROOT/files` or `MEDIA_ROOT/private/files`."""
    root = Path(settings.MEDIA_ROOT)
    base = root / "private" / "files" if is_private else root / "files"
    return base.joinpath(*parts)


def file_url(file_name: str, is_private: bool) -> str:
    return (PRIVATE_URL if is_private else PUBLIC_URL) + file_name


def is_local_url(url: str | None) -> bool:
    return bool(url) and str(url).startswith((PUBLIC_URL, PRIVATE_URL))


def path_for_url(url: str | None) -> Path | None:
    """The disk path a local `file_url` names; None when the URL is not one of ours or
    would resolve outside its folder (`utils.py:check_path_safety`): a `file_url` is a
    database value, and `/files/../../x` must not read or write anything."""
    if not url:
        return None
    clean = str(url).split("?")[0].split("#")[0]
    if clean.startswith(PRIVATE_URL):
        private, rest = True, clean[len(PRIVATE_URL):]
    elif clean.startswith(PUBLIC_URL):
        private, rest = False, clean[len(PUBLIC_URL):]
    else:
        return None
    rest = unquote(rest)
    if "\x00" in rest:
        # A NUL byte names no file on any platform (PE-65): refused before any read or query.
        return None
    base = get_files_path(is_private=private).resolve()
    try:
        candidate = (base / rest).resolve()
    except OSError:
        return None
    if candidate == base or base not in candidate.parents:
        return None
    return candidate


def get_content_hash(content: bytes | str) -> str:
    if isinstance(content, str):
        content = content.encode()
    return hashlib.md5(content, usedforsecurity=False).hexdigest()  # nosec - a content id


def get_safe_file_name(file_name: str) -> str:
    return re.sub(r"[/\\%?#]", "_", file_name)


def get_file_name(fname: str, optional_suffix: str | None = None) -> str:
    partial, extn = os.path.splitext(str(fname))
    suffix = optional_suffix or secrets.token_hex(3)
    return f"{partial}{suffix}{extn}"


def generate_file_name(
    name: str, suffix: str | None = None, is_private: bool = False, content_hash: str | None = None
) -> str:
    """`utils.py:226-249`: the name itself if free (or taken by the same bytes), else the
    name with `suffix`, else the name with a random suffix."""

    def different_file_exists_at_path(candidate: str) -> bool:
        path = get_files_path(candidate, is_private=is_private)
        if not path.exists():
            return False
        if content_hash:
            return get_content_hash(path.read_bytes()) != content_hash
        return True

    if not different_file_exists_at_path(name):
        return name
    candidate = get_file_name(name, suffix)
    if different_file_exists_at_path(candidate):
        return generate_file_name(name, is_private=is_private)
    return candidate


def write_file(path: Path, content: bytes) -> Path:
    """`file.py:840-856`, the disk half: written and fsynced."""
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "wb") as handle:
        handle.write(content)
        handle.flush()
        os.fsync(handle.fileno())
    return path


def delete_file(url: str | None) -> None:
    """`utils.py:181-198`: the bytes behind a local `file_url`, if they are there."""
    if not url:
        return
    if ".." in url.split("/"):
        throw(_("It is risky to delete this file: {0}. Please contact your System Manager.").format(url))
    head, name = os.path.split(url.strip("/"))
    path = get_files_path(name, is_private=head != "files")
    if path.exists():
        path.unlink()


def optimize_image(
    content: bytes,
    content_type: str,
    max_width: int = 1024,
    max_height: int = 768,
    optimize: bool = True,
    quality: int = 85,
) -> bytes:
    """`frappe/utils/image.py:optimize_image`: shrink an uploaded picture; the original
    bytes when Pillow is missing or fails, as upstream (old `files.py:282-322`)."""
    if content_type == "image/svg+xml":
        return content
    try:
        from PIL import Image
    except ImportError:
        return content
    try:
        image = Image.open(io.BytesIO(content))
        exif = image.getexif()
        width, height = image.size
        max_height = max(min(max_height, height * 0.8), 200)
        max_width = max(min(max_width, width * 0.8), 200)
        image_format = content_type.split("/")[1]
        image.thumbnail((max_width, max_height), Image.Resampling.LANCZOS)
        output = io.BytesIO()
        image.save(
            output,
            format=image_format,
            optimize=optimize,
            quality=quality,
            save_all=True if image_format == "gif" else None,
            exif=exif,
        )
        optimized = output.getvalue()
        return optimized if len(optimized) < len(content) else content
    except Exception:  # noqa: BLE001 - upstream catches everything here too
        return content


# --- the upload (old `crm_app/api/upload.py:80-189`) ------------------------------------------


def _truthy(value) -> bool:
    return str(value).strip().lower() not in ("", "0", "false", "none", "null")


def _int(value, default: int = 0) -> int:
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def chunk_temp_name(user_name: str, filename: str) -> str:
    """The temporary file a chunked upload gathers in: one per (user, file name) pair, by a
    SHA-256 digest over both, each prefixed with its length, so no two pairs share a name
    whatever characters, case or length they have (A-182, Codex R-68)."""
    digest = hashlib.sha256()
    for part in (user_name, filename):
        encoded = part.encode("utf-8")
        digest.update(len(encoded).to_bytes(8, "big") + encoded)
    return ".temp-" + digest.hexdigest()


def _assemble(upload, filename: str, is_private: bool, inputs: dict, *, user) -> bytes | None:
    """The bytes of a whole upload, or None until the last chunk of a chunked one has
    landed (`handler.py:184-215`): chunks gather in a `.temp-` file beside the destination,
    written at `chunk_byte_offset`. The temporary file is named with the uploading user as
    well as the file name, so each user's chunks gather in their own file (A-182; the old
    `upload.py:146-148` named it by the file name alone)."""
    if inputs.get("chunk_index") is not None:
        current_chunk = _int(inputs.get("chunk_index"))
        total_chunks = _int(inputs.get("total_chunk_count"), 1)
        offset = _int(inputs.get("chunk_byte_offset"))
    else:
        current_chunk, total_chunks, offset = 0, 1, 0

    temp_path = get_files_path(chunk_temp_name(str(user.name), filename), is_private=is_private)
    temp_path.parent.mkdir(parents=True, exist_ok=True)
    with temp_path.open("ab" if current_chunk > 0 else "wb") as handle:
        handle.seek(offset)
        handle.write(upload.read())
        if handle.tell() < _int(inputs.get("total_file_size")) or current_chunk != total_chunks - 1:
            return None
    content = temp_path.read_bytes()
    temp_path.unlink()
    return content


def upload_file(*, user, inputs: dict, upload, doctype: str, check_write) -> dict | None:
    """The old `upload_file` (`upload.py:80-189`), in its order:

    1. `library_file_name`: an existing File whose bytes the new row shares; missing, or
       one `user` may not read (the File rule), is 403 "Not permitted".
    2. `check_write(docname)`: the resource's write check (`UploadMixin`); None on
       `files/upload/`, where nothing is attached and nothing is checked.
    3. The `file` part, chunked or whole; a chunk before the last answers None.
    4. A user who is not a System User may upload only `ALLOWED_MIMETYPES`, else 417.
    5. `method` is refused, 417 (upstream hands the bytes to a whitelisted function; no
       screen sends it).
    6. The File row, saved as `user` in one transaction; its serialized data is the answer.

    `doctype` is the resource's, from the URL ("" on `files/upload/`); every other input
    is the old form field of the same name.
    """
    from activities.models import File
    from activities.permissions import FileRules
    from activities.serializers import FileSerializer

    is_private = inputs.get("is_private", 1)
    is_private = _truthy(is_private) if is_private not in (None, "") else True
    folder = inputs.get("folder") or "Home"
    filename = inputs.get("file_name")
    url = inputs.get("file_url")
    docname = inputs.get("docname")
    content: bytes | None = None

    library_file_name = inputs.get("library_file_name")
    if library_file_name:
        source = by_name(File, str(library_file_name)).first()
        if source is None or FileRules.has_object_rule(user, source, "read") is False:
            raise APIPermissionError(_("Not permitted"), title=_("Not Permitted"))
        is_private = bool(source.is_private)
        url = source.file_url
        filename = source.file_name

    if check_write is not None:
        check_write(str(docname) if docname else None)

    if upload is not None:
        filename = upload.name
        content = _assemble(upload, filename, is_private, inputs, user=user)
        if content is None:
            return None
        content_type = guess_type(filename)[0]
        if _truthy(inputs.get("optimize")) and content_type and content_type.startswith("image/"):
            args = {"content": content, "content_type": content_type}
            if inputs.get("max_width"):
                args["max_width"] = _int(inputs.get("max_width"))
            if inputs.get("max_height"):
                args["max_height"] = _int(inputs.get("max_height"))
            content = optimize_image(**args)

    if content is not None:
        if getattr(user, "user_type", None) != "System User" and guess_type(filename)[0] not in ALLOWED_MIMETYPES:
            throw(_("You can only upload JPG, PNG, GIF, PDF, TXT, CSV or Microsoft documents."))

    if inputs.get("method"):
        throw(_("upload_file does not accept a method here"))

    row = File(
        attached_to_doctype=doctype or "",
        attached_to_name=str(docname) if docname else "",
        attached_to_field=inputs.get("fieldname") or "",
        folder=folder,
        file_name=filename or "",
        file_url=url or "",
        is_private=is_private,
    )
    row._content = content
    with transaction.atomic():
        row.save(user=user)
    return FileSerializer(row, context={"user": user}).data
