"""Data Import's services (specs/DATA_IMPORT.md §3.5, §5). di-2: the record lookup of the
three method routes and the preview; di-3 adds the claim, the job and the row writer."""

from __future__ import annotations

import json

from core.exceptions import DoesNotExistError, PermissionError
from core.translate import _

from .documents import build_import_file
from core.models import DataImport, DataImportLog
from .permissions import is_importer

#: The verb each method route checks, and the word its refusal names
#: (old `backend/crm_app/api/data_import.py:79-82`, `:98-101`, `:111-114`).
READ, WRITE = "read", "write"


def get_data_import(name, *, user, ptype: str) -> DataImport:
    """The old routes' own lookup: 404 "Data Import {name} not found", then 403 "Not permitted
    to {read|write} Data Import {name}", title "Not Permitted", in that order."""
    document = DataImport._default_manager.filter(pk=str(name)).first()
    if document is None:
        raise DoesNotExistError(_("Data Import {0} not found").format(name))
    if not is_importer(user):
        raise PermissionError(
            _("Not permitted to {0} Data Import {1}").format(ptype, name),
            title=_("Not Permitted"),
        )
    return document


def preview(document: DataImport, *, user):
    """`get_preview_from_template`: `None` without a file; else the parser's preview of the
    stored file, read as `user`, and up to ten `{row_indexes, success}` of its log in
    `log_index` order (old `documents.py:68-80`). A file or URL in the request is never read
    (UPSTREAM_BUGS.md 77)."""
    if not document.import_file:
        return None
    out = build_import_file(document, user=user).get_data_for_import_preview()
    logs = DataImportLog._default_manager.filter(data_import=str(document.pk)).order_by(
        "log_index"
    )[:10]
    out["import_log"] = [
        {"row_indexes": _json_string(log.row_indexes), "success": log.success}
        for log in logs
    ]
    return out


def _json_string(value) -> str:
    if isinstance(value, str) and value:
        try:
            json.loads(value)
        except (TypeError, ValueError):
            pass
        else:
            return value
    return json.dumps(value or [])
