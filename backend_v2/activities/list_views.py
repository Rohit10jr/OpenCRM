"""The Task, Note and Call Log list definitions, verbatim from the old models
(`backend/crm_app/models/core_sales.py:1168-1201`, `:1268-1283`; `telephony.py:140-175`)."""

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
