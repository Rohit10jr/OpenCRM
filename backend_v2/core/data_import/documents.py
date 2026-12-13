"""Which doctypes may be imported, and how an import's stored file is found and read
(specs/DATA_IMPORT.md §3.3; old `backend/crm_app/data_import/documents.py`)."""

from __future__ import annotations

from pathlib import Path
from urllib.parse import urlsplit

from core.exceptions import throw

from .importer import INSERT, ImportFile

IMPORTABLE_DOCTYPES = frozenset(
    {
        "CRM Lead",
        "CRM Deal",
        "Contact",
        "CRM Organization",
        "CRM Task",
        "CRM Call Log",
    }
)


def read_attached_file(data_import, *, user) -> bytes:
    """The stored `import_file`'s bytes, when `user` may read its File row. Only the stored
    URL is read, never a path or URL from a request; the path stays inside the file folders.
    Every refusal is 417, title "Message", but the non-CSV one ("Template Error")."""
    from activities.file_views import find_file_by_url
    from activities.files import path_for_url

    file_doc = find_file_by_url(data_import.import_file, user)
    if file_doc is None:
        throw("Invalid template file for import")

    extension = Path(urlsplit(file_doc.file_url).path).suffix.lower()
    if extension != ".csv":
        # Upstream accepts Excel workbooks here.
        # Port only: CSV is the sole parser (UPSTREAM_BUGS.md 76).
        throw(
            "Import template should be of type .csv, .xlsx or .xls",
            title="Template Error",
        )

    path = path_for_url(file_doc.file_url)
    if path is None:
        throw("Invalid template file for import")
    try:
        return path.read_bytes()
    except OSError:
        throw("Invalid template file for import")


def build_import_file(data_import, *, user) -> ImportFile:
    return ImportFile(
        data_import.reference_doctype,
        read_attached_file(data_import, user=user),
        data_import.template_options,
        data_import.import_type or INSERT,
    )
