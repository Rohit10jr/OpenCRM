"""The Manager Dashboard's default layout (specs/DASHBOARD.md §3.1; old
`backend/crm_app/api/dashboard.py`, `DEFAULT_DASHBOARD_LAYOUT_JSON`).

Upstream's `crm_dashboard.py:default_manager_dashboard_layout`, verbatim, stored in the row as
upstream stores it. The frontend's grid places each tile by its `layout` (x, y, w, h, i) and
draws only `number_chart`, `axis_chart`, `donut_chart` and `spacer` (FINDINGS 41). `name` is
the chart a tile asks for; the spacer has none. `dashboard/0002` keeps its own frozen copy.
"""

import json

#: The one default row's name and title.
MANAGER_DASHBOARD = "Manager Dashboard"

DEFAULT_DASHBOARD_LAYOUT_JSON = (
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
#: The same, parsed, for anything that reads it.
DEFAULT_DASHBOARD_LAYOUT = json.loads(DEFAULT_DASHBOARD_LAYOUT_JSON)
