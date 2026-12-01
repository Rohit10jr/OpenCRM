"""The Lead and Deal list definitions (specs/SALES.md §11; CONFIGURATION §4.8).

Lead's is the old one verbatim: `default_list_data` and `default_kanban_settings` from
`backend/crm_app/models/core_sales.py:718-759` (upstream `crm_lead.py:412-493`), and the
hidden `image` from `:607-609` (upstream `crm/api/doc.py:350-352` drops it from `get_data`).
Deal's is the old one verbatim too (`:1057-1095`, upstream `crm_deal.py:298-356`), its
"Amount" column keyed `annual_revenue` as there.
"""

from configuration.list_views import ListView


class LeadListView(ListView):
    columns = (
        {"label": "Full Name", "type": "Data", "key": "lead_name", "width": "12rem"},
        {"label": "Organization", "type": "Link", "key": "organization", "options": "CRM Organization", "width": "10rem"},
        {"label": "Status", "type": "Link", "options": "CRM Lead Status", "key": "status", "width": "8rem"},
        {"label": "Email", "type": "Data", "key": "email", "width": "12rem"},
        {"label": "Mobile No.", "type": "Data", "key": "mobile_no", "width": "11rem"},
        {"label": "Assigned To", "type": "Text", "key": "_assign", "width": "10rem"},
        {"label": "Last Modified", "type": "Datetime", "key": "modified", "width": "8rem"},
    )
    rows = (
        "name",
        "lead_name",
        "organization",
        "status",
        "email",
        "mobile_no",
        "lead_owner",
        "first_name",
        "sla_status",
        "response_by",
        "first_response_time",
        "first_responded_on",
        "modified",
        "_assign",
        "image",
    )
    kanban_settings = {
        "column_field": "status",
        "title_field": "lead_name",
        "kanban_fields": '["organization", "email", "mobile_no", "_assign", "modified"]',
    }
    hidden_fields = ("image",)


class DealListView(ListView):
    columns = (
        {"label": "Organization", "type": "Link", "key": "organization", "options": "CRM Organization", "width": "11rem"},
        {"label": "Amount", "type": "Currency", "key": "annual_revenue", "width": "9rem"},
        {"label": "Status", "type": "Link", "options": "CRM Deal Status", "key": "status", "width": "10rem"},
        {"label": "Email", "type": "Data", "key": "email", "width": "12rem"},
        {"label": "Mobile No.", "type": "Data", "key": "mobile_no", "width": "11rem"},
        {"label": "Assigned To", "type": "Text", "key": "_assign", "width": "10rem"},
        {"label": "Last Modified", "type": "Datetime", "key": "modified", "width": "8rem"},
    )
    rows = (
        "name",
        "organization",
        "annual_revenue",
        "currency",
        "status",
        "email",
        "mobile_no",
        "deal_owner",
        "sla_status",
        "response_by",
        "first_response_time",
        "first_responded_on",
        "modified",
        "_assign",
    )
    kanban_settings = {
        "column_field": "status",
        "title_field": "organization",
        "kanban_fields": '["annual_revenue", "email", "mobile_no", "_assign", "modified"]',
    }
