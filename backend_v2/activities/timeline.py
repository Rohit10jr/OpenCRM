"""A lead's or deal's timeline (specs/ACTIVITIES.md §3.7, §4; act-8): the old
`crm.api.activities.get_activities` (`backend/crm_app/api/activities.py:38-469`), reading v2's
models. `core.mixins.TimelineMixin` finds the record and asks its resource's rule for read
(the old `_require_readable`, `:370-377`), then calls `get_activities`.

The answer is five lists, `[activities, calls, notes, tasks, attachments]`:

- **activities**: the creation entry, the status periods (`status_change_log`), the tracked
  field changes (`core.versions`; a declared list per model, the old port's product decision,
  `TRACKED_FIELDS`), the `Comment`-type comments and the emails, newest first, then
  consecutive change entries by one owner folded into the first, the rest under
  `other_versions` (`handle_multiple_versions`, verbatim, quirks included: a non-change entry
  that ends a run is placed before the run it ends);
- **calls**: the calls naming the record, and the calls a Dynamic Link row ties to it, each
  through `parse_call_log`; a link row on such a call that names a note or a task puts that
  note or task in its own list instead;
- **notes**, **tasks**: those naming the record (`reference_docname` only, as the old
  filter), then the linked ones;
- **attachments**: the File rows attached to the record.

A deal converted from a lead **inherits the lead's five lists first**, and its creation entry
reads "converted the lead to this deal"; when the lead is missing or the caller may not read
it, nothing is inherited and nothing is said (`:425-433`).

Comments, emails and attachments are read whole, as `backend/` reads them over the ORM: the
caller may read the record, and that is the rule they follow (§4). Tasks, notes and calls went
through the old permission layer (`fetch_rows`), so here they go through their resource's list
rule (PE-55, a CRM role, which a reader of a lead or deal already has).
"""

from core.query import by_name
from core.resources import rules_for
from core.versions import versions_for

#: `activities.py:38-50`, the columns of each list, in the old order.
CALL_FIELDS = [
    "name", "caller", "receiver", "from", "to", "duration", "start_time",
    "end_time", "status", "type", "recording_url", "creation", "note",
]
NOTE_FIELDS = ["name", "title", "content", "owner", "modified", "creation"]
TASK_FIELDS = [
    "name", "title", "description", "assigned_to", "due_date", "priority",
    "status", "modified", "creation",
]
ATTACHMENT_FIELDS = [
    "name", "file_name", "file_url", "file_size", "is_private", "modified",
    "creation", "owner",
]
#: A note or task reached through a call's link row has no `creation` (`:141-163`).
LINKED_NOTE_FIELDS = ["name", "title", "content", "owner", "modified"]
LINKED_TASK_FIELDS = [
    "name", "title", "description", "assigned_to", "due_date", "priority", "status", "modified",
]
#: The entry types `handle_multiple_versions` folds (`:338`).
VERSION_TYPES = ("changed", "added", "removed")


def _listed(model, user):
    """A Task, Note or Call Log read through its resource's list rule, as the old `fetch_rows`
    went through `base_queryset` (`frappe_core/query.py:199-204`)."""
    queryset = model._default_manager.all()
    rule = rules_for(model).list_rule(user)
    return queryset if rule is None else queryset.filter(rule)


def get_attachments(doctype: str, name) -> list[dict]:
    """`:53-61`. The order is the old model's (`-creation`)."""
    from activities.models import File

    return list(
        File._default_manager.filter(attached_to_doctype=doctype, attached_to_name=str(name))
        .order_by("-creation")
        .values(*ATTACHMENT_FIELDS)
    )


def _attachments_by_name(doctype: str, names) -> dict[str, list[dict]]:
    """`get_attachments` for many records of one doctype in one query (Codex R-63): each
    name's rows, in the same order and columns."""
    from activities.models import File

    by_name: dict[str, list[dict]] = {str(name): [] for name in names}
    if not by_name:
        return by_name
    rows = (
        File._default_manager.filter(attached_to_doctype=doctype, attached_to_name__in=list(by_name))
        .order_by("-creation")
        .values("attached_to_name", *ATTACHMENT_FIELDS)
    )
    for row in rows:
        by_name[row.pop("attached_to_name")].append(row)
    return by_name


def get_linked_notes(name, *, user) -> list[dict]:
    """`:64-71`."""
    from activities.models import FCRMNote

    return list(
        _listed(FCRMNote, user).filter(reference_docname=str(name)).order_by("-modified").values(*NOTE_FIELDS)
    )


def get_linked_tasks(name, *, user) -> list[dict]:
    """`:74-81`."""
    from activities.models import CRMTask

    return list(
        _listed(CRMTask, user).filter(reference_docname=str(name)).order_by("-modified").values(*TASK_FIELDS)
    )


def get_linked_calls(name, *, user) -> dict:
    """`:84-173`: the calls naming the record, then those a Dynamic Link row ties to it. Every
    link row of such a call is looked at: one naming a note or a task puts it in its own list;
    any other keeps the call (the old port filters the joined rows, not the calls, `:118-121`).
    Each call goes through `parse_call_log` (FINDINGS 69)."""
    from activities.models import CRMCallLog, CRMTask, FCRMNote
    from activities.phone import parse_call_log
    from contacts.models import DynamicLink

    calls = list(
        _listed(CRMCallLog, user).filter(reference_docname=str(name)).order_by("-creation").values(*CALL_FIELDS)
    )
    linked_call_names = list(
        DynamicLink._default_manager.filter(link_name=str(name), parenttype="CRM Call Log").values_list(
            "parent", flat=True
        )
    )
    note_names: list[str] = []
    task_names: list[str] = []
    if linked_call_names:
        rows = list(
            DynamicLink._default_manager.filter(parenttype="CRM Call Log", parent__in=linked_call_names)
            .order_by("idx")
            .values("parent", "link_doctype", "link_name")
        )
        extra_calls = set()
        for row in rows:
            if row["link_doctype"] == "FCRM Note":
                note_names.append(row["link_name"])
            elif row["link_doctype"] == "CRM Task":
                task_names.append(row["link_name"])
            else:
                extra_calls.add(row["parent"])
        already = {call["name"] for call in calls}
        remaining = [call_name for call_name in extra_calls if call_name not in already]
        if remaining:
            calls = calls + list(
                _listed(CRMCallLog, user).filter(name__in=remaining).order_by("-creation").values(*CALL_FIELDS)
            )
    notes = (
        list(_listed(FCRMNote, user).filter(name__in=note_names).order_by("-modified").values(*LINKED_NOTE_FIELDS))
        if note_names
        else []
    )
    tasks = (
        list(_listed(CRMTask, user).filter(name__in=task_names).order_by("-modified").values(*LINKED_TASK_FIELDS))
        if task_names
        else []
    )
    return {"calls": [parse_call_log(call) for call in calls], "notes": notes, "tasks": tasks}


def _field_label(doctype: str, fieldname: str) -> str:
    """The DocField's label, else the field name, as upstream (`crm/api/activities.py:79`,
    `:220`); `backend/` showed its models' unset `verbose_name` (PE-62)."""
    from configuration.field_meta import get_field

    field = get_field(doctype, fieldname) or {}
    return field.get("label") or fieldname


def _field_change_activities(doctype: str, name) -> list[dict]:
    """`:176-221`: one entry per changed field per version; `added` when it went from empty to
    set, without `old_value`."""
    activities = []
    for version in versions_for(doctype, name):
        for fieldname, old_value, value in version.changes():
            label = _field_label(doctype, fieldname)
            activity_type = "changed"
            data = {"field": fieldname, "field_label": label, "old_value": old_value, "value": value}
            if not old_value and value:
                activity_type = "added"
                data = {"field": fieldname, "field_label": label, "value": value}
            activities.append(
                {"activity_type": activity_type, "creation": version.creation, "owner": version.owner_id, "data": data}
            )
    return activities


def _status_change_activities(doctype: str, name, is_lead: bool) -> list[dict]:
    """`:224-263`: each status period; a row with neither side is skipped."""
    from sales.models import CRMStatusChangeLog

    rows = CRMStatusChangeLog._default_manager.filter(parenttype=doctype, parent=str(name)).order_by("idx")
    activities = []
    for row in rows:
        old_value = getattr(row, "from")
        value = getattr(row, "to")
        if not old_value and not value:
            continue
        activity_type = "changed"
        data = {"field": "status", "field_label": "Status", "old_value": old_value, "value": value}
        if not old_value and value:
            activity_type = "added"
            data = {"field": "status", "field_label": "Status", "value": value}
        activities.append(
            {
                "activity_type": activity_type,
                "creation": row.to_date or row.creation,
                "owner": row.log_owner_id or row.owner_id,
                "data": data,
                "is_lead": is_lead,
                "options": "CRM Lead Status" if is_lead else "CRM Deal Status",
            }
        )
    return activities


def _comment_activities(doctype: str, name, is_lead: bool) -> list[dict]:
    """`:266-283`: `Comment`-type rows only, each with its own attachments."""
    from activities.models import Comment

    rows = list(
        Comment._default_manager.filter(
            reference_doctype=doctype, reference_name=str(name), comment_type="Comment"
        ).order_by("creation")
    )
    attachments = _attachments_by_name("Comment", [row.name for row in rows])
    return [
        {
            "name": row.name,
            "activity_type": "comment",
            "creation": row.creation,
            "owner": row.owner_id,
            "content": row.content,
            "attachments": attachments[str(row.name)],
            "is_lead": is_lead,
        }
        for row in rows
    ]


def _communication_activities(doctype: str, name, is_lead: bool) -> list[dict]:
    """`:286-323`: types `Communication` and `Automated Message`; `delivery_status` is not a
    column, so null."""
    from activities.models import Communication

    rows = list(
        Communication._default_manager.filter(
            reference_doctype=doctype,
            reference_name=str(name),
            communication_type__in=["Communication", "Automated Message"],
        ).order_by("creation")
    )
    attachments = _attachments_by_name("Communication", [row.name for row in rows])
    return [
        {
            "activity_type": "communication",
            "communication_type": row.communication_type,
            "communication_date": row.communication_date or row.creation,
            "creation": row.creation,
            "data": {
                "subject": row.subject,
                "content": row.content,
                "sender_full_name": row.sender_full_name,
                "sender": row.sender,
                "recipients": row.recipients,
                "cc": row.cc,
                "bcc": row.bcc,
                "attachments": attachments[str(row.name)],
                "read_by_recipient": row.read_by_recipient,
                "delivery_status": None,
            },
            "is_lead": is_lead,
        }
        for row in rows
    ]


def handle_multiple_versions(versions: list) -> list:
    """`:326-358`, verbatim: consecutive change entries by the same owner fold into the first."""
    activities: list = []
    grouped: list = []
    previous = None

    for version in versions:
        is_version = version["activity_type"] in VERSION_TYPES
        if not is_version:
            activities.append(version)
        if previous is None:
            previous = version
            if is_version:
                grouped.append(version)
            continue
        if is_version and previous.get("owner") and version["owner"] == previous["owner"]:
            grouped.append(version)
        else:
            if grouped:
                activities.append(parse_grouped_versions(grouped))
            grouped = []
            if is_version:
                grouped.append(version)
        previous = version
        if version is versions[-1] and grouped:
            activities.append(parse_grouped_versions(grouped))

    return activities


def parse_grouped_versions(versions: list) -> dict:
    """`:361-367`."""
    version = versions[0]
    if len(versions) == 1:
        return version
    version["other_versions"] = versions[1:]
    return version


def lead_activities(lead, *, user):
    """`:380-406`."""
    name = str(lead.pk)
    activities = [
        {
            "activity_type": "creation",
            "creation": lead.creation,
            "owner": lead.owner_id,
            "data": "created this lead",
            "is_lead": True,
        }
    ]
    activities += _status_change_activities("CRM Lead", name, is_lead=True)
    activities += _field_change_activities("CRM Lead", name)
    activities += _comment_activities("CRM Lead", name, is_lead=True)
    activities += _communication_activities("CRM Lead", name, is_lead=True)

    linked = get_linked_calls(name, user=user)
    calls = linked["calls"]
    notes = get_linked_notes(name, user=user) + linked["notes"]
    tasks = get_linked_tasks(name, user=user) + linked["tasks"]
    attachments = get_attachments("CRM Lead", name)

    activities.sort(key=lambda activity: activity["creation"], reverse=True)
    activities = handle_multiple_versions(activities)
    return activities, calls, notes, tasks, attachments


def deal_activities(deal, *, user):
    """`:409-457`: the lead's five lists first, when the deal names a lead that exists and the
    caller may read (the Lead resource's own rule, as the old `_require_readable`)."""
    from sales.models import CRMLead

    name = str(deal.pk)
    activities: list = []
    calls: list = []
    notes: list = []
    tasks: list = []
    attachments: list = []
    creation_text = "created this deal"

    if deal.lead_id:
        lead = by_name(CRMLead, deal.lead_id).first()
        if lead is not None and rules_for(CRMLead).has_object_rule(user, lead, "read") is not False:
            activities, calls, notes, tasks, attachments = lead_activities(lead, user=user)
            creation_text = "converted the lead to this deal"

    activities.append(
        {
            "activity_type": "creation",
            "creation": deal.creation,
            "owner": deal.owner_id,
            "data": creation_text,
            "is_lead": False,
        }
    )
    activities += _status_change_activities("CRM Deal", name, is_lead=False)
    activities += _field_change_activities("CRM Deal", name)
    activities += _comment_activities("CRM Deal", name, is_lead=False)
    activities += _communication_activities("CRM Deal", name, is_lead=False)

    linked = get_linked_calls(name, user=user)
    calls = calls + linked["calls"]
    notes = notes + get_linked_notes(name, user=user) + linked["notes"]
    tasks = tasks + get_linked_tasks(name, user=user) + linked["tasks"]
    attachments = attachments + get_attachments("CRM Deal", name)

    activities.sort(key=lambda activity: activity["creation"], reverse=True)
    activities = handle_multiple_versions(activities)
    return activities, calls, notes, tasks, attachments


def get_activities(doctype: str, document, *, user) -> list:
    """The five lists for a lead or a deal the caller may read (`TimelineMixin` checked)."""
    if doctype == "CRM Deal":
        return list(deal_activities(document, user=user))
    return list(lead_activities(document, user=user))
