"""Write the Manager Dashboard (specs/DASHBOARD.md §3.1, §7 dash-1).

The row a database is promised from its first migrate, as `backend/`'s seed and upstream's
`after_install` write it. Historical model only, `create` with every column; the layout is a
frozen copy of `dashboard/layout.py`'s, kept here so a later change to the live constant
cannot change what this migration wrote (a changed default reaches an existing database by a
new migration). An existing row is skipped and never updated.
"""

from django.db import migrations
from django.utils import timezone

MANAGER_DASHBOARD = "Manager Dashboard"

DEFAULT_LAYOUT_JSON = (
    '[{"name":"total_leads","type":"number_chart","tooltip":"Total number of leads",'
    '"layout":{"x":0,"y":0,"w":4,"h":3,"i":"total_leads"}},'
    '{"name":"ongoing_deals","type":"number_chart","tooltip":"Total number of ongoing deals",'
    '"layout":{"x":8,"y":0,"w":4,"h":3,"i":"ongoing_deals"}},'
    '{"name":"won_deals","type":"number_chart","tooltip":"Total number of won deals",'
    '"layout":{"x":12,"y":0,"w":4,"h":3,"i":"won_deals"}},'
    '{"name":"average_won_deal_value","type":"number_chart","tooltip":"Average value of won deals",'
    '"layout":{"x":16,"y":0,"w":4,"h":3,"i":"average_won_deal_value"}},'
    '{"name":"average_deal_value","type":"number_chart",'
    '"tooltip":"Average deal value of ongoing and won deals",'
    '"layout":{"x":0,"y":2,"w":4,"h":3,"i":"average_deal_value"}},'
    '{"name":"average_time_to_close_a_lead","type":"number_chart",'
    '"tooltip":"Average time taken to close a lead",'
    '"layout":{"x":4,"y":0,"w":4,"h":3,"i":"average_time_to_close_a_lead"}},'
    '{"name":"average_time_to_close_a_deal","type":"number_chart",'
    '"layout":{"x":4,"y":2,"w":4,"h":3,"i":"average_time_to_close_a_deal"}},'
    '{"name":"spacer","type":"spacer","layout":{"x":8,"y":2,"w":12,"h":3,"i":"spacer"}},'
    '{"name":"sales_trend","type":"axis_chart","layout":{"x":0,"y":4,"w":10,"h":9,"i":"sales_trend"}},'
    '{"name":"forecasted_revenue","type":"axis_chart",'
    '"layout":{"x":10,"y":4,"w":10,"h":9,"i":"forecasted_revenue"}},'
    '{"name":"funnel_conversion","type":"axis_chart",'
    '"layout":{"x":0,"y":11,"w":10,"h":9,"i":"funnel_conversion"}},'
    '{"name":"deals_by_stage_donut","type":"donut_chart",'
    '"layout":{"x":10,"y":11,"w":10,"h":9,"i":"deals_by_stage_donut"}},'
    '{"name":"lost_deal_reasons","type":"axis_chart",'
    '"layout":{"x":0,"y":32,"w":20,"h":9,"i":"lost_deal_reasons"}},'
    '{"name":"leads_by_source","type":"donut_chart",'
    '"layout":{"x":0,"y":18,"w":10,"h":9,"i":"leads_by_source"}},'
    '{"name":"deals_by_source","type":"donut_chart",'
    '"layout":{"x":10,"y":18,"w":10,"h":9,"i":"deals_by_source"}},'
    '{"name":"deals_by_territory","type":"axis_chart",'
    '"layout":{"x":0,"y":25,"w":10,"h":9,"i":"deals_by_territory"}},'
    '{"name":"deals_by_salesperson","type":"axis_chart",'
    '"layout":{"x":10,"y":25,"w":10,"h":9,"i":"deals_by_salesperson"}}]'
)


def write_manager_dashboard(apps, schema_editor):
    CRMDashboard = apps.get_model("dashboard", "CRMDashboard")
    if CRMDashboard._default_manager.filter(pk=MANAGER_DASHBOARD).exists():
        return
    now = timezone.now()
    CRMDashboard._default_manager.create(
        name=MANAGER_DASHBOARD,
        title=MANAGER_DASHBOARD,
        layout=DEFAULT_LAYOUT_JSON,
        user=None,
        private=False,
        owner_id="Administrator",
        modified_by_id="Administrator",
        creation=now,
        modified=now,
        idx=0,
        docstatus=0,
        _assign=[],
        _liked_by=[],
        _comments=[],
        _user_tags="",
    )


class Migration(migrations.Migration):
    dependencies = [
        ("dashboard", "0001_initial"),
        ("accounts", "0002_seed_roles_and_users"),
    ]

    operations = [migrations.RunPython(write_manager_dashboard, migrations.RunPython.noop)]
