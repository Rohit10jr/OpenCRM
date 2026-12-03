"""The call-log services (specs/ACTIVITIES.md §3.4, §3.7; act-3).

Ported from `backend/crm_app/integrations/call_log.py` (the shared links path:
`has_link`, `link_with_reference_doc`, `get_links`, `set_reference`, `resolve_and_link`),
`backend/crm_app/api/call_log.py:28-141` (`get_call_log`, `create_lead_from_call_log`) and
`backend/crm_app/integrations/api.py:100-174` (`add_note_to_call_log`,
`add_task_to_call_log`). `record_call` and the providers are INTEGRATIONS' (spec §8 row 8).

The checks on the call itself (missing 404, PE-55, the old write check) are the route's,
in `CRMCallLogViewSet`; these functions take the call already authorized and the user who
acts (S16).

**Links are Dynamic Link rows**, not a foreign key: a call can point at a lead, a deal, a
note and a task at once. `reference_doctype` / `reference_docname` are the primary
association the timeline reads; the `links` rows are the looser "also mentions" set.
"""

from __future__ import annotations

from django.db import transaction

from core.exceptions import DoesNotExistError, PermissionError as APIPermissionError, throw
from core.query import by_name, parse_json_param
from core.translate import _

PARENTTYPE = "CRM Call Log"

#: The old `recording_url_path` (`api/call_log.py:41-46`), unchanged (spec §8 row 10): a
#: path `backend/` does not serve either; INTEGRATIONS decides the recording route.
RECORDING_URL_PATH = "/api/method/crm.integrations.api.get_recording_url?call_log_name={0}"

#: The standard fields upstream's `meta.fields` leaves out (`call_log.py:115-121`): a
#: caller cannot pick the new lead's name or stamps.
STANDARD_FIELDS = frozenset(
    {
        "name", "owner", "modified_by", "creation", "modified", "idx", "docstatus",
        "_assign", "_liked_by", "_comments", "_user_tags",
    }
)


# -- links (old `integrations/call_log.py:36-131`) -----------------------------------------


def has_link(call_log, link_doctype: str, link_name) -> bool:
    """`crm_call_log.py:130-133`."""
    from contacts.models import DynamicLink

    return DynamicLink._default_manager.filter(
        parenttype=PARENTTYPE,
        parent=str(call_log.pk),
        link_doctype=link_doctype,
        link_name=str(link_name),
    ).exists()


def link_with_reference_doc(call_log, link_doctype: str, link_name, *, user) -> bool:
    """`crm_call_log.py:135-139`: append one `links` row unless the same one is there.
    Answers True when a row was added. Idempotent, so a second "add note" or a redelivered
    webhook adds nothing."""
    from contacts.models import DynamicLink

    if not link_doctype or not link_name:
        return False
    if has_link(call_log, link_doctype, link_name):
        return False

    idx = DynamicLink._default_manager.filter(parenttype=PARENTTYPE, parent=str(call_log.pk)).count() + 1
    DynamicLink(
        parenttype=PARENTTYPE,
        parentfield="links",
        parent=str(call_log.pk),
        link_doctype=link_doctype,
        link_name=str(link_name),
        idx=idx,
    ).save(user=user)
    return True


def get_links(call_log) -> list[dict]:
    from contacts.models import DynamicLink

    return list(
        DynamicLink._default_manager.filter(parenttype=PARENTTYPE, parent=str(call_log.pk))
        .order_by("idx")
        .values("link_doctype", "link_name", "link_title")
    )


def set_reference(call_log, doctype: str | None, docname) -> None:
    """The primary association, written with `update()` as `backend/`: it runs from a
    webhook, and a `save()` would restamp `modified_by`."""
    if not doctype or not docname:
        return
    type(call_log)._default_manager.filter(pk=call_log.pk).update(
        reference_doctype=doctype, reference_docname=str(docname)
    )
    call_log.reference_doctype = doctype
    call_log.reference_docname = str(docname)


def resolve_and_link(call_log, number: str, *, user) -> tuple[str | None, str | None]:
    """Who a call was with, recorded both ways: the reference and a `links` row. Answers
    `(docname, doctype)`. A number that resolves to nothing leaves the call as it is; an
    unexpected lookup error is logged and swallowed, as `backend/`, so the call stays."""
    from .phone import get_contact_lead_or_deal_from_number

    try:
        docname, doctype = get_contact_lead_or_deal_from_number(number)
    except Exception:  # pragma: no cover - a lookup must not lose the call
        import logging

        logging.getLogger(__name__).warning(
            "call log %s: could not resolve %r", call_log.pk, number, exc_info=True
        )
        return None, None

    if docname and doctype:
        set_reference(call_log, doctype, docname)
        link_with_reference_doc(call_log, doctype, docname, user=user)
    return docname, doctype


# -- details (old `api/call_log.py:28-79`) -------------------------------------------------


def get_call_log(call, *, user) -> dict:
    """The call as the timeline reads it: its document, parsed like a list row, the lead or
    deal from its reference and then its links (a linked one wins), and its own note plus
    the notes and tasks its links name under `_notes` and `_tasks`."""
    from .models import CRMTask, FCRMNote
    from .phone import parse_call_log
    from .serializers import CRMCallLogSerializer, CRMTaskSerializer, FCRMNoteSerializer

    context = {"user": user}
    data = dict(CRMCallLogSerializer(call, context=context).data)
    if data.get("recording_url"):
        data["recording_url_path"] = RECORDING_URL_PATH.format(call.pk)
    data = parse_call_log(data)

    notes: list[dict] = []
    tasks: list[dict] = []
    if call.note_id:
        note = by_name(FCRMNote, call.note_id).first()
        if note is not None:
            notes.append(FCRMNoteSerializer(note, context=context).data)

    if call.reference_doctype and call.reference_docname:
        if call.reference_doctype == "CRM Lead":
            data["_lead"] = call.reference_docname
        elif call.reference_doctype == "CRM Deal":
            data["_deal"] = call.reference_docname

    for link in get_links(call):
        link_doctype, link_name = link["link_doctype"], link["link_name"]
        if link_doctype == "CRM Task":
            task = by_name(CRMTask, link_name).first()
            if task is not None:
                tasks.append(CRMTaskSerializer(task, context=context).data)
        elif link_doctype == "FCRM Note":
            note = by_name(FCRMNote, link_name).first()
            if note is not None:
                notes.append(FCRMNoteSerializer(note, context=context).data)
        elif link_doctype == "CRM Lead":
            data["_lead"] = link_name
        elif link_doctype == "CRM Deal":
            data["_deal"] = link_name

    data["_tasks"] = tasks
    data["_notes"] = notes
    return data


# -- create-lead (old `api/call_log.py:82-141`) --------------------------------------------


def call_log_name(value):
    """The old `call_log` input, now the URL's name, read as the old code read it
    (`call_log.py:93-101`): parsed as JSON, a string is the name, a dict gives its `name`,
    anything else (a number, `null`) is no name: 417 "A valid call log is required."."""
    parsed = parse_json_param(value, value) if value else {}
    if isinstance(parsed, str):
        name = parsed
    elif isinstance(parsed, dict):
        name = parsed.get("name")
    else:
        name = None
    if not name:
        throw(_("A valid call log is required."))
    return name


def _lead_candidate(model, data: dict):
    """An unsaved lead for the create rule, as the resource's create builds it."""
    plain = {
        field.name
        for field in model._meta.get_fields()
        if getattr(field, "concrete", False) and not field.is_relation
    }
    try:
        return model(**{key: value for key, value in data.items() if key in plain})
    except Exception:
        return model()


def create_lead_from_call_log(call, lead_details, *, user) -> str:
    """`call_log.py:111-141`: the lead's own fields from `lead_details` (standard fields
    dropped), the owner defaulting to the caller, the mobile to the call's `from`, the
    first name to "Lead from call <number>"; the Lead create rule; the lead saved and linked
    to the call in one transaction. Answers the new lead's name."""
    from sales.models import CRMLead
    from sales.permissions import LeadRules
    from sales.serializers import CRMLeadSerializer

    details = parse_json_param(lead_details, lead_details) if lead_details else {}
    if details and not isinstance(details, dict):
        throw(_("Invalid lead details supplied."))

    valid_fieldnames = {
        field.name for field in CRMLead._meta.get_fields() if getattr(field, "concrete", False)
    } - STANDARD_FIELDS
    sanitized = {key: value for key, value in (details or {}).items() if key in valid_fieldnames}
    if not sanitized.get("lead_owner"):
        sanitized["lead_owner"] = user.pk
    if not sanitized.get("mobile_no"):
        sanitized["mobile_no"] = getattr(call, "from") or ""
    if not sanitized.get("first_name"):
        reference_label = sanitized.get("mobile_no") or call.pk
        sanitized["first_name"] = f"Lead from call {reference_label}"

    if LeadRules.has_object_rule(user, _lead_candidate(CRMLead, sanitized), "create") is False:
        raise APIPermissionError(_("You are not permitted to create leads."))

    with transaction.atomic():
        serializer = CRMLeadSerializer(data=sanitized, context={"user": user})
        serializer.is_valid(raise_exception=True)
        lead = serializer.save(user=user)
        link_with_reference_doc(call, "CRM Lead", lead.pk, user=user)
    return lead.pk


# -- add-note, add-task (old `integrations/api.py:116-174`) --------------------------------


def add_note_to_call_log(call, note, *, user) -> dict:
    """`api.py:116-137`: a new note ("Call Note" when untitled), or an existing note's
    `content` replaced by `update()` (no save, no stamps); then linked to the call."""
    from .models import FCRMNote

    note = note or {}
    if not note.get("name"):
        record = FCRMNote(title=note.get("title") or "Call Note", content=note.get("content") or "")
        record.save(user=user)
    else:
        record = by_name(FCRMNote, note["name"]).first()
        if record is None:
            raise DoesNotExistError(_("FCRM Note {0} not found").format(note["name"]))
        FCRMNote._default_manager.filter(pk=record.pk).update(content=note.get("content") or "")
        record.refresh_from_db()

    link_with_reference_doc(call, "FCRM Note", record.pk, user=user)
    return {"name": record.pk, "title": record.title, "content": record.content}


def add_task_to_call_log(call, task, *, user) -> dict:
    """`api.py:140-174`: a new task, or an existing one's six fields set and saved (its
    assignment follows `assigned_to`, as any task save); then linked to the call."""
    from .models import CRMTask

    task = task or {}
    fields = {
        "title": task.get("title") or "",
        "description": task.get("description") or "",
        "assigned_to_id": task.get("assigned_to") or None,
        "due_date": task.get("due_date") or None,
        "status": task.get("status") or "",
        "priority": task.get("priority") or "",
    }

    if not task.get("name"):
        record = CRMTask(**fields)
    else:
        record = by_name(CRMTask, task["name"]).first()
        if record is None:
            raise DoesNotExistError(_("CRM Task {0} not found").format(task["name"]))
        for key, value in fields.items():
            setattr(record, key, value)
    record.save(user=user)

    link_with_reference_doc(call, "CRM Task", record.pk, user=user)
    return {
        "name": record.pk,
        "title": record.title,
        "description": record.description,
        "status": record.status,
        "priority": record.priority,
    }
