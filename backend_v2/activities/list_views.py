"""The Task, Note, Call Log and Email Template list definitions, verbatim from the old models
(`backend/crm_app/models/core_sales.py:1168-1201`, `:1268-1283`; `telephony.py:140-175`;
`frappe_platform/models.py:991-1012`, upstream `crm/overrides/email_template.py`)."""

from configuration.list_views import ListView


class TaskListView(ListView):
    columns = (
        {"label": "Title", "type": "Data", "key": "title", "width": "16rem"},
        {"label": "Status", "type": "Select", "key": "status", "width": "8rem"},
        {"label": "Priority", "type": "Select", "key": "priority", "width": "8rem"},
        {"label": "Due Date", "type": "Date", "key": "due_date", "width": "8rem"},
        {"label": "Assigned To", "type": "Link", "key": "assigned_to", "width": "10rem"},
        {"label": "Last Modified", "type": "Datetime", "key": "modified", "width": "8rem"},
    )
    rows = (
        "name", "title", "description", "assigned_to", "due_date", "status", "priority",
        "reference_doctype", "reference_docname", "modified",
    )
    kanban_settings = {
        "column_field": "status",
        "title_field": "title",
        "kanban_fields": '["description", "priority", "creation"]',
    }


class NoteListView(ListView):
    """No columns: the Notes page is a card grid that reads the rows (the list engine then
    offers Name and Last Modified, FINDINGS 16)."""

    columns = ()
    rows = ("name", "title", "content", "reference_doctype", "reference_docname", "owner", "modified")


class CallLogListView(ListView):
    """Old `telephony.py:140-175`: every row goes through `parse_call_log`, which the Call
    Logs page and the timeline's call area read (`_duration`, `_caller`, `_receiver`,
    `activity_type`)."""

    columns = (
        {"label": "Caller", "type": "Link", "key": "caller", "options": "User", "width": "9rem"},
        {"label": "Receiver", "type": "Link", "key": "receiver", "options": "User", "width": "9rem"},
        {"label": "Type", "type": "Select", "key": "type", "width": "9rem"},
        {"label": "Status", "type": "Select", "key": "status", "width": "9rem"},
        {"label": "Duration", "type": "Duration", "key": "duration", "width": "6rem"},
        {"label": "From (number)", "type": "Data", "key": "from", "width": "9rem"},
        {"label": "To (number)", "type": "Data", "key": "to", "width": "9rem"},
        {"label": "Created On", "type": "Datetime", "key": "creation", "width": "8rem"},
    )
    rows = (
        "name", "caller", "receiver", "type", "status", "duration", "from", "to", "note",
        "recording_url", "reference_doctype", "reference_docname", "creation",
    )

    @classmethod
    def parse(cls, data: list[dict]) -> list[dict]:
        from .phone import parse_call_log

        return [parse_call_log(call) for call in data] if data else []


class EmailTemplateListView(ListView):
    """Upstream's override (`crm/overrides/email_template.py`), as the old model's
    `default_list_data` (`frappe_platform/models.py:991-1012`)."""

    columns = (
        {"label": "Name", "type": "Data", "key": "name", "width": "17rem"},
        {"label": "Subject", "type": "Data", "key": "subject", "width": "12rem"},
        {"label": "Enabled", "type": "Check", "key": "enabled", "width": "6rem"},
        {"label": "Doctype", "type": "Link", "key": "reference_doctype", "width": "12rem"},
        {"label": "Last Modified", "type": "Datetime", "key": "modified", "width": "8rem"},
    )
    rows = (
        "name", "enabled", "use_html", "reference_doctype", "subject", "response", "response_html",
        "modified",
    )
