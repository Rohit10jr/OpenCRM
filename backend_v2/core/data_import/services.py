"""Data Import's services (specs/DATA_IMPORT.md §3.5, §3.6, §5): the method routes' lookup, the
preview, the logs, the start and its claim, the job's six states, and the row writer."""

from __future__ import annotations

import json
import logging
import traceback
from contextlib import contextmanager
from datetime import datetime, timedelta

from billiard.exceptions import SoftTimeLimitExceeded
from django.contrib.auth import get_user_model
from django.db import DatabaseError, connection, transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework.exceptions import ValidationError as DRFValidationError

from core.exceptions import APIError, DoesNotExistError, PermissionError, _flatten_drf_detail
from core.models import DataImport, DataImportLog
from core.translate import _

from .documents import build_import_file
from .permissions import is_importer

logger = logging.getLogger(__name__)

#: The verb each method route checks, and the word its refusal names
#: (old `backend/crm_app/api/data_import.py:79-82`, `:98-101`, `:111-114`).
READ, WRITE = "read", "write"
#: A claim older than this is taken over: a job whose queue message was lost is recovered
#: (old `run.py:30`, UPSTREAM_BUGS.md 78).
CLAIM_TTL = timedelta(hours=3)
REFRESH_EVENT = "data_import_refresh"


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


def get_logs(document: DataImport) -> list[dict]:
    """`get_import_logs`: up to 5000 rows of the import's log by `log_index` (old `run.py:33-38`)."""
    return list(
        DataImportLog._default_manager.filter(data_import=str(document.pk))
        .order_by("log_index")
        .values("success", "docname", "messages", "exception", "row_indexes")[:5000]
    )


# --- The claim and the start --------------------------------------------------------------


def claim(name) -> datetime | None:
    """Claim an import once: one conditional UPDATE, taking a claim older than `CLAIM_TTL`
    (old `run.py:41-51`). The timestamp it returns is the claim the job will own."""
    claimed_at = timezone.now()
    stale_before = claimed_at - CLAIM_TTL
    updated = DataImport._default_manager.filter(pk=str(name)).filter(
        Q(job_claimed_at__isnull=True) | Q(job_claimed_at__lt=stale_before)
    ).update(job_claimed_at=claimed_at)
    return claimed_at if updated else None


def release(name, claimed_at=None) -> None:
    """Clear the claim; given `claimed_at`, only that claim (old `run.py:54-58`)."""
    queryset = DataImport._default_manager.filter(pk=str(name))
    if claimed_at is not None:
        queryset = queryset.filter(job_claimed_at=claimed_at)
    queryset.update(job_claimed_at=None)


def start(document: DataImport, *, user) -> bool:
    """`form_start_import` after its write check: `False` when already claimed; else the job
    is queued with the claim it owns and `True`. A queueing failure releases the claim and
    raises (old `api/data_import.py:116-126`)."""
    from core.tasks import start_data_import

    claimed_at = claim(document.pk)
    if claimed_at is None:
        return False
    try:
        start_data_import.delay(str(document.pk), str(user.pk), claimed_at.isoformat())
    except Exception:
        release(document.pk, claimed_at)
        raise
    return True


# --- The job ----------------------------------------------------------------------------------


def _try_lock(name) -> bool:
    # Port only: a session advisory lock stops a late redelivery running the same import
    # alongside (UPSTREAM_BUGS.md 79).
    with connection.cursor() as cursor:
        cursor.execute("SELECT pg_try_advisory_lock(hashtext(%s))", [str(name)])
        return bool(cursor.fetchone()[0])


def _unlock(name) -> None:
    """Give the lock back; when the query cannot run, close the session, which frees it."""
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT pg_advisory_unlock(hashtext(%s))", [str(name)])
    except DatabaseError:
        logger.exception("Data import lock not released, closing its session: %s", name)
        connection.close()


@contextmanager
def _import_lock(name):
    """Whether this delivery holds the import's lock, given back on the way out.

    v2 only: it counts as held until the query has answered "no", so an exception raised once
    the query ran (a soft time limit, a cursor failing to close) still gives it back. The old
    task took the lock before its `try` (`run.py:210-213`). Unlocking a lock this session does
    not hold does nothing."""
    held = True
    try:
        held = _try_lock(name)
        yield held
    finally:
        if held:
            _unlock(name)


def _publish_refresh(name) -> None:
    """The one task event not sent to the enqueuing user: a broadcast, as the old backend and
    version-15 publish it (`data_import.py:160-176`; specs/DATA_IMPORT.md §5)."""
    from core.realtime import publish

    publish(REFRESH_EVENT, {"data_import": str(name)})


def _set_status_unstamped(name, status) -> None:
    """The status when no importing user can stamp it (state 4: the user is gone or disabled)."""
    DataImport._default_manager.filter(pk=str(name)).update(status=status, modified=timezone.now())


def run_task(name, user_name, claimed_at) -> None:
    """The worker's six states, in order (specs/DATA_IMPORT.md §5; A-199, DECISIONS 106, 107).
    `claimed_at` is the ISO timestamp `start` queued; the job owns only that claim."""
    owned = datetime.fromisoformat(claimed_at) if isinstance(claimed_at, str) else claimed_at
    with _import_lock(name) as held:
        # 1. Another delivery holds the lock: touch nothing.
        if not held:
            return
        document = DataImport._default_manager.filter(pk=str(name)).first()
        # 2. The import is gone. 3. A stale or redelivered delivery: not its claim.
        if document is None or document.job_claimed_at is None or document.job_claimed_at != owned:
            return
        try:
            user = get_user_model()._default_manager.filter(pk=str(user_name)).first()
            if user is None or not user.enabled:
                # 4. The requester is gone or disabled (PE-6): no import.
                _set_status_unstamped(name, "Error")
            elif not is_importer(user):
                # 5. The requester may no longer write the import.
                _save_job_field(document, "status", "Error", user=user)
            else:
                # 6. Run it.
                try:
                    run_import(document, user=user)
                except SoftTimeLimitExceeded:
                    _save_job_field(_reload(name), "status", "Timed Out", user=user)
                except Exception:
                    logger.exception("Data import failed: %s", name)
                    _save_job_field(_reload(name), "status", "Error", user=user)
        finally:
            release(name, owned)
            _publish_refresh(name)


def _reload(name) -> DataImport:
    return DataImport._default_manager.get(pk=str(name))


def _save_job_field(document: DataImport, field: str, value, *, user) -> None:
    """A job-owned field, saved as the importing user without the save validation."""
    setattr(document, field, value)
    document.save(update_fields=[field, "modified", "modified_by"], user=user)


def _messages_for_exception(exc: Exception) -> str:
    if isinstance(exc, APIError):
        messages = list(exc.messages)
    elif isinstance(exc, DRFValidationError):
        messages = _flatten_drf_detail(exc.detail)
    else:
        messages = []
    return json.dumps([{"message": message} for message in messages])


def _create_log(data_import, log_index: int, *, user, **details) -> DataImportLog:
    log = DataImportLog(
        data_import=str(data_import),
        log_index=log_index,
        success=details.get("success", False),
        row_indexes=json.dumps(details.get("row_indexes") or []),
        docname=details.get("docname") or "",
        messages=details.get("messages"),
        exception=details.get("exception") or "",
    )
    log.save(user=user)
    return log


def _plain_value(value):
    """Plain dicts and lists, without the parser's attribute-access dict."""
    if isinstance(value, dict):
        return {key: _plain_value(item) for key, item in value.items()}
    if isinstance(value, list):
        return [_plain_value(item) for item in value]
    return value


def write_row(doctype: str, values: dict, *, user):
    """One imported document through its doctype's own create path: the routed resource's
    create rule on a candidate, its serializer with the importing user in the context, its
    save (A-198, A-199; specs/DATA_IMPORT.md §5). The serializer's own atomic block is a
    savepoint inside `run_import`'s row transaction."""
    from core.doctypes import model_for_doctype
    from core.resources import routed_rule_map

    model = model_for_doctype(doctype)
    viewset_class = routed_rule_map().get(model) if model is not None else None
    if viewset_class is None:
        raise PermissionError(_("Not permitted to create {0}").format(doctype), title=_("Not Permitted"))
    viewset = viewset_class()
    candidate = viewset._candidate_instance(values)
    if viewset.has_object_rule(user, candidate, "create") is False:
        raise PermissionError(_("Not permitted to create {0}").format(doctype), title=_("Not Permitted"))
    serializer = viewset.get_serializer_class()(data=values, context={"user": user})
    serializer.is_valid(raise_exception=True)
    return serializer.save(user=user)


def run_import(document: DataImport, *, user):
    """Version-15 `Importer.import_data` as the old `run_import` (old `run.py:101-190`)."""
    _save_job_field(document, "template_warnings", "", user=user)
    imported_file = build_import_file(document, user=user)
    payloads = imported_file.get_payloads_for_import()

    warnings = [warning for warning in imported_file.get_warnings() if warning.get("type") != "info"]
    if warnings:
        _save_job_field(document, "template_warnings", json.dumps(warnings), user=user)
        return None

    logs = DataImportLog._default_manager.filter(data_import=str(document.pk))
    import_log = list(logs.order_by("log_index").values("row_indexes", "success", "log_index"))
    log_index = 0

    if document.status in ("Partial Success", "Error") and len(import_log) >= document.payload_count:
        import_log = [log for log in import_log if log["success"]]
        logs.filter(success=False).delete()

    imported_rows: list[int] = []
    for log in import_log:
        if log["success"] or len(import_log) < document.payload_count:
            imported_rows.extend(json.loads(log["row_indexes"]))
        log_index = log["log_index"]

    total_payload_count = len(payloads)
    for payload in payloads:
        row_indexes = [row.row_number for row in payload.rows]
        if set(row_indexes).intersection(imported_rows):
            # Upstream publishes `data_import_progress` here and after each row; no CRM screen
            # listens, so only the terminal refresh is sent (UPSTREAM_BUGS.md 80).
            continue

        try:
            if payload.doc is None:
                raise TypeError("Import payload has no parent document")
            # The document, its success log and the first Partial Success commit together.
            with transaction.atomic():
                created = write_row(document.reference_doctype, _plain_value(payload.doc), user=user)
                _create_log(
                    document.pk, log_index, user=user,
                    success=True, docname=created.pk, row_indexes=row_indexes, messages=None,
                )
                if document.status != "Partial Success":
                    _save_job_field(document, "status", "Partial Success", user=user)
        # Port only: a soft time limit is the task's to record; the row rolled back and no
        # failed log is written (UPSTREAM_BUGS.md 81).
        except SoftTimeLimitExceeded:
            raise
        except Exception as exc:
            # Logged after the row's transaction rolled back.
            _create_log(
                document.pk, log_index, user=user,
                success=False, exception=traceback.format_exc(),
                messages=_messages_for_exception(exc), row_indexes=row_indexes,
            )
        log_index += 1

    import_log = list(logs.order_by("log_index").values("row_indexes", "success", "log_index"))
    successes = [log for log in import_log if log["success"]]
    failures = [log for log in import_log if not log["success"]]
    if len(failures) >= total_payload_count and not successes:
        status = "Error"
    elif failures and successes:
        status = "Partial Success"
    elif len(successes) == total_payload_count:
        status = "Success"
    else:
        status = "Pending"
    _save_job_field(document, "status", status, user=user)
    return import_log


# --- The template -----------------------------------------------------------------------------


def download_template(
    user,
    /,
    doctype=None,
    export_fields=None,
    export_records=None,
    export_filters=None,
    file_type="CSV",
    **_ignored,
):
    """`download_template` (old `api/data_import.py:26-68`), its checks in the old order: a
    System Manager or Administrator by name (403 "Not permitted"; UPSTREAM_BUGS.md 82); one of
    the six importable doctypes (403 "{doctype} is not available for data import"); a
    permission-filtered one-row read of it, an empty result accepted; CSV or Excel (417 "File
    type must be CSV or Excel"; UPSTREAM_BUGS.md 83). The old registry refusal after the
    six-doctype check cannot be reached and is not carried. Answers the file itself.

    The signature is the old function's, so a default stands only for an input that was not
    sent. `doctype` was required there; not sent, it is refused as `None` is, and so is a list
    or an object (PE-81). `user` is positional only: the caller, never an input."""
    from core.exceptions import throw
    from core.query import fetch_rows, parse_json_param

    from .documents import IMPORTABLE_DOCTYPES
    from .exporter import Exporter, resource_for, rule_queryset

    if not is_importer(user):
        raise PermissionError(_("Not permitted"))
    if not isinstance(doctype, str) or doctype not in IMPORTABLE_DOCTYPES:
        raise PermissionError(
            _("{0} is not available for data import").format(doctype), title=_("Not Permitted")
        )

    # Upstream's read check after the narrower gate: the same permission-filtered read the
    # resource's list route makes, for a blank template too.
    fetch_rows(rule_queryset(resource_for(doctype), user), user=user, fields=["name"], limit_page_length=1)

    if file_type not in ("CSV", "Excel"):
        throw(_("File type must be CSV or Excel"))

    return Exporter(
        doctype,
        export_fields=parse_json_param(export_fields, {}) or {},
        export_data=export_records != "blank_template",
        export_filters=parse_json_param(export_filters, export_filters),
        export_page_length=5 if export_records == "5_records" else None,
        file_type=file_type,
        user=user,
    ).build_response()


def _json_string(value) -> str:
    if isinstance(value, str) and value:
        try:
            json.loads(value)
        except (TypeError, ValueError):
            pass
        else:
            return value
    return json.dumps(value or [])
