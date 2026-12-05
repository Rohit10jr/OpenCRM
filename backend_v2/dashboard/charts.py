"""The chart builders (specs/DASHBOARD.md §3.3; old `backend/crm_app/api/dashboard.py`).

Each builder is `(from_date, to_date, scope, *, user)`: `scope` is the owner the figures are
narrowed to (None for everyone the caller may list), `user` the caller whose Lead or Deal list
rule every queryset starts from (`dashboard.services`). `CHART_BUILDERS` is the table
`charts/<name>/` and `GET dashboard/` look names up in. Every title and tooltip is the old
code's, word for word.
"""

from __future__ import annotations

import datetime

from dateutil.relativedelta import relativedelta
from django.db.models import Avg, Count, ExpressionWrapper, F, FloatField, Q, Sum, Value
from django.db.models.functions import Cast, Coalesce, TruncDate
from django.utils import timezone

from . import services

from .services import (
    base_currency_symbol, deal_queryset, delta, lead_queryset, period_before, require_dashboard_role, resolve_range,
    resolve_scope,
)


def _count_card(queryset, from_date, to_date, date_field: str, title: str, tooltip: str) -> dict:
    """A count in the window, its % change against the window before (`delta`)."""
    prev_from, _prev_to = period_before(from_date, to_date)
    prefix = f"{date_field}__date" if date_field == "creation" else date_field
    aggregate = queryset.aggregate(
        current=Count("pk", filter=Q(**{f"{prefix}__gte": from_date, f"{prefix}__lte": to_date})),
        previous=Count("pk", filter=Q(**{f"{prefix}__gte": prev_from, f"{prefix}__lt": from_date})),
    )
    current, previous = aggregate["current"] or 0, aggregate["previous"] or 0
    return {
        "title": title,
        "tooltip": tooltip,
        "value": current,
        "delta": delta(current, previous),
        "deltaSuffix": "%",
    }


def get_total_leads(from_date, to_date, scope=None, *, user):
    """#1 (`get_total_leads`): leads on `creation`."""
    return _count_card(
        lead_queryset(user, scope), from_date, to_date, "creation", "Total leads", "Total number of leads"
    )


def get_ongoing_deals(from_date, to_date, scope=None, *, user):
    """#2 (`get_ongoing_deals`): deals whose status type is neither Won nor Lost, on `creation`."""
    return _count_card(
        deal_queryset(user, scope).exclude(status__type__in=["Won", "Lost"]),
        from_date, to_date, "creation", "Ongoing deals", "Total number of ongoing deals",
    )


def get_won_deals(from_date, to_date, scope=None, *, user):
    """#3 (`get_won_deals`): deals of type Won on `closed_date` (a deal won this month may have
    been created last year)."""
    return _count_card(
        deal_queryset(user, scope).filter(status__type="Won"),
        from_date, to_date, "closed_date", "Won deals", "Total number of won deals based on its closure date",
    )



#: `deal_value * IfNull(exchange_rate, 1)` (old `_DEAL_VALUE_IN_BASE_CURRENCY`): a deal counts in
#: the dashboard currency.
_DEAL_VALUE_IN_BASE_CURRENCY = ExpressionWrapper(
    Cast("deal_value", FloatField()) * Coalesce(F("exchange_rate"), Value(1.0)),
    output_field=FloatField(),
)


def _average_card(queryset, from_date, to_date, date_field: str, title: str, tooltip: str, percent_suffix=False):
    """The average converted value in the window; the delta is the difference of the two
    averages, 0 with no earlier one (not a percentage). Only "Avg. deal value" puts "%" after
    it, which labels an amount as a percentage (UPSTREAM_BUGS 51, reproduced)."""
    prev_from, _prev_to = period_before(from_date, to_date)
    prefix = f"{date_field}__date" if date_field == "creation" else date_field
    aggregate = queryset.aggregate(
        current=Avg(_DEAL_VALUE_IN_BASE_CURRENCY, filter=Q(**{f"{prefix}__gte": from_date, f"{prefix}__lte": to_date})),
        previous=Avg(_DEAL_VALUE_IN_BASE_CURRENCY, filter=Q(**{f"{prefix}__gte": prev_from, f"{prefix}__lt": from_date})),
    )
    current = float(aggregate["current"] or 0)
    previous = float(aggregate["previous"] or 0)
    card = {
        "title": title,
        "tooltip": tooltip,
        "value": current,
        "delta": current - previous if previous else 0,
        "prefix": base_currency_symbol(),
    }
    if percent_suffix:
        card["deltaSuffix"] = "%"
    return card


def get_average_deal_value(from_date, to_date, scope=None, *, user):
    """#4: ongoing and won deals, a lost one left out, on `creation`."""
    return _average_card(
        deal_queryset(user, scope).exclude(status__type="Lost"), from_date, to_date, "creation",
        "Avg. deal value", "Average deal value of ongoing & won deals", percent_suffix=True,
    )


def get_average_won_deal_value(from_date, to_date, scope=None, *, user):
    """#5: won deals on `closed_date`."""
    return _average_card(
        deal_queryset(user, scope).filter(status__type="Won"), from_date, to_date, "closed_date",
        "Avg. won deal value", "Average deal value of won deals",
    )


def get_average_ongoing_deal_value(from_date, to_date, scope=None, *, user):
    """#6: deals neither Won nor Lost, on `creation`."""
    return _average_card(
        deal_queryset(user, scope).exclude(status__type__in=["Won", "Lost"]), from_date, to_date, "creation",
        "Avg. ongoing deal value", "Average deal value of non won/lost deals",
    )

def _in_window(queryset, from_date, to_date):
    return queryset.filter(creation__date__gte=from_date, creation__date__lte=to_date)


def _grouped(queryset, from_date, to_date, field: str, alias: str, empty_label="Empty"):
    """The shape every group-by chart shares: count per value, most first; a null value is
    `empty_label`. Rows with the same count come back in the database's order, as `backend/`."""
    rows = _in_window(queryset, from_date, to_date).values(field).annotate(count=Count("pk")).order_by("-count")
    return [{alias: row[field] or empty_label, "count": row["count"]} for row in rows]


def get_deals_by_stage_donut(from_date, to_date, scope=None, *, user):
    """#7: deals per status with the status's type, most first."""
    rows = (
        _in_window(deal_queryset(user, scope), from_date, to_date)
        .values("status", "status__type")
        .annotate(count=Count("pk"))
        .order_by("-count")
    )
    return {
        "data": [{"stage": r["status"], "count": r["count"], "status_type": r["status__type"]} for r in rows],
        "title": "Deals by stage",
        "subtitle": "Current pipeline distribution",
        "categoryColumn": "stage",
        "valueColumn": "count",
    }


def get_deals_by_stage_axis(from_date, to_date, scope=None, *, user):
    """#8: #7's rows in the axis-chart envelope."""
    donut = get_deals_by_stage_donut(from_date, to_date, scope, user=user)
    return {
        "data": donut["data"],
        "title": "Deals by stage",
        "subtitle": "Current pipeline distribution",
        "xAxis": {"title": "Stage", "key": "stage", "type": "category"},
        "yAxis": {"title": "Count"},
        "series": [{"name": "count", "type": "bar"}],
    }


def get_leads_by_source(from_date, to_date, scope=None, *, user):
    """#9: leads per source, no source as "Empty"."""
    return {
        "data": _grouped(lead_queryset(user, scope), from_date, to_date, "source", "source"),
        "title": "Leads by source",
        "subtitle": "Lead generation channel analysis",
        "categoryColumn": "source",
        "valueColumn": "count",
    }


def get_deals_by_source(from_date, to_date, scope=None, *, user):
    """#10: deals per source, no source as "Empty"."""
    return {
        "data": _grouped(deal_queryset(user, scope), from_date, to_date, "source", "source"),
        "title": "Deals by source",
        "subtitle": "Deal generation channel analysis",
        "categoryColumn": "source",
        "valueColumn": "count",
    }


def _deals_and_value(queryset, from_date, to_date, *fields):
    """`deals` (a count) and `value` (the converted deal values summed, a missing one as 0) per
    `fields`, most deals first, then most value (FINDINGS 88)."""
    value = Sum(Coalesce(_DEAL_VALUE_IN_BASE_CURRENCY, Value(0.0)), output_field=FloatField())
    return (
        _in_window(queryset, from_date, to_date)
        .values(*fields)
        .annotate(deals=Count("pk"), value=value)
        .order_by("-deals", "-value")
    )


def _deals_and_value_chart(data, title: str, subtitle: str, axis_title: str, key: str) -> dict:
    return {
        "data": data,
        "title": title,
        "subtitle": subtitle,
        "xAxis": {"title": axis_title, "key": key, "type": "category"},
        "yAxis": {"title": "Number of deals"},
        "y2Axis": {"title": f"Deal value ({base_currency_symbol()})"},
        "series": [
            {"name": "deals", "type": "bar"},
            {"name": "value", "type": "line", "showDataPoints": True, "axis": "y2"},
        ],
    }


def get_deals_by_territory(from_date, to_date, scope=None, *, user):
    """#11: deals and value per territory, no territory as "Empty"."""
    rows = _deals_and_value(deal_queryset(user, scope), from_date, to_date, "territory")
    data = [{"territory": r["territory"] or "Empty", "deals": r["deals"], "value": r["value"] or 0} for r in rows]
    return _deals_and_value_chart(
        data, "Deals by territory", "Geographic distribution of deals and revenue", "Territory", "territory"
    )


def get_deals_by_salesperson(from_date, to_date, scope=None, *, user):
    """#12: deals and value per owner, named by the owner's full name, the owner's id when it
    has none."""
    rows = _deals_and_value(deal_queryset(user, scope), from_date, to_date, "deal_owner", "deal_owner__full_name")
    data = [
        {"salesperson": r["deal_owner__full_name"] or r["deal_owner"], "deals": r["deals"], "value": r["value"] or 0}
        for r in rows
    ]
    return _deals_and_value_chart(
        data, "Deals by salesperson", "Number of deals and total value per salesperson", "Salesperson", "salesperson"
    )


def get_lost_deal_reasons(from_date, to_date, scope=None, *, user):
    """#13: Lost deals per reason; a loss with no reason is left out, not "Empty"
    (upstream's `HAVING lost_reason IS NOT NULL AND != ''`)."""
    rows = (
        _in_window(deal_queryset(user, scope).filter(status__type="Lost"), from_date, to_date)
        .exclude(lost_reason__isnull=True)
        .exclude(lost_reason="")
        .values("lost_reason")
        .annotate(count=Count("pk"))
        .order_by("-count")
    )
    return {
        "data": [{"reason": r["lost_reason"], "count": r["count"]} for r in rows],
        "title": "Lost deal reasons",
        "subtitle": "Common reasons for losing deals",
        "xAxis": {"title": "Reason", "key": "reason", "type": "category"},
        "yAxis": {"title": "Count"},
        "series": [{"name": "count", "type": "bar"}],
    }


def _days_between(start: datetime.datetime, end) -> int:
    """`TIMESTAMPDIFF(DAY, start, end)`: whole days, truncated toward zero. A `closed_date` is
    a date and stands for its midnight in the site's time zone."""
    if isinstance(end, datetime.date) and not isinstance(end, datetime.datetime):
        end = timezone.make_aware(datetime.datetime.combine(end, datetime.time.min))
    return int((end - start).total_seconds() / 86400)


def _average_days_to_close(from_date, to_date, scope, user, *, from_lead: bool, title: str, tooltip: str):
    """Deals currently Won with a `closed_date` in the window (and the one before, for the
    delta): whole days from the deal's creation, or its lead's when `from_lead` and it came
    from one, to `closed_date`. The delta is in days, 0 with no earlier figure."""
    prev_from, _prev_to = period_before(from_date, to_date)
    rows = (
        deal_queryset(user, scope)
        .filter(status__type="Won", closed_date__isnull=False, closed_date__gte=prev_from, closed_date__lte=to_date)
        .order_by()
        .values("creation", "closed_date", "lead__creation")
    )
    current: list[int] = []
    previous: list[int] = []
    for row in rows:
        start = row["lead__creation"] if from_lead and row["lead__creation"] else row["creation"]
        days = _days_between(start, row["closed_date"])
        if from_date <= row["closed_date"] <= to_date:
            current.append(days)
        elif prev_from <= row["closed_date"] < from_date:
            previous.append(days)
    current_avg = sum(current) / len(current) if current else 0
    previous_avg = sum(previous) / len(previous) if previous else 0
    return {
        "title": title,
        "tooltip": tooltip,
        "value": current_avg,
        "suffix": " days",
        "delta": current_avg - previous_avg if previous_avg else 0,
        "deltaSuffix": " days",
        "negativeIsBetter": True,
    }


def get_average_time_to_close_a_lead(from_date, to_date, scope=None, *, user):
    """#14: from the lead's creation when the deal came from one."""
    return _average_days_to_close(
        from_date, to_date, scope, user, from_lead=True,
        title="Avg. time to close a lead", tooltip="Average time taken from lead creation to deal closure",
    )


def get_average_time_to_close_a_deal(from_date, to_date, scope=None, *, user):
    """#15: from the deal's own creation."""
    return _average_days_to_close(
        from_date, to_date, scope, user, from_lead=False,
        title="Avg. time to close a deal", tooltip="Average time taken from deal creation to deal closure",
    )


def get_sales_trend(from_date, to_date, scope=None, *, user):
    """#16: per day of `creation`, leads, deals and "won" deals (created that day and
    currently Won, not closed that day); a day with nothing is absent."""
    by_day: dict[str, dict] = {}

    def bucket(day):
        key = day.strftime("%Y-%m-%d")
        return by_day.setdefault(key, {"date": key, "leads": 0, "deals": 0, "won_deals": 0})

    lead_rows = (
        _in_window(lead_queryset(user, scope), from_date, to_date)
        .order_by()
        .annotate(day=TruncDate("creation"))
        .values("day")
        .annotate(count=Count("pk"))
    )
    for row in lead_rows:
        bucket(row["day"])["leads"] += row["count"]
    deal_rows = (
        _in_window(deal_queryset(user, scope), from_date, to_date)
        .order_by()
        .annotate(day=TruncDate("creation"))
        .values("day")
        .annotate(count=Count("pk"), won=Count("pk", filter=Q(status__type="Won")))
    )
    for row in deal_rows:
        day = bucket(row["day"])
        day["deals"] += row["count"]
        day["won_deals"] += row["won"]
    return {
        "data": [by_day[key] for key in sorted(by_day)],
        "title": "Sales trend",
        "subtitle": "Daily performance of leads, deals, and wins",
        "xAxis": {"title": "Date", "key": "date", "type": "time", "timeGrain": "day"},
        "yAxis": {"title": "Count"},
        "series": [
            {"name": "leads", "type": "line", "showDataPoints": True},
            {"name": "deals", "type": "line", "showDataPoints": True},
            {"name": "won_deals", "type": "line", "showDataPoints": True},
        ],
    }


def get_forecasted_revenue(from_date, to_date, scope=None, *, user):
    """#17: every deal whose expected closure is on or after today twelve months ago (no upper
    bound; the chosen dates are not used), by month of `expected_closure_date`. Forecast: a
    Lost deal's whole expected value, any other's weighted by its probability; actual: a Won
    deal's value; both times the rate. A month's zero is `""`, which is what the chart plots."""
    del from_date, to_date
    twelve_months_ago = services._today() - relativedelta(months=12)
    rows = (
        deal_queryset(user, scope)
        .filter(expected_closure_date__gte=twelve_months_ago)
        .order_by()
        .values("expected_closure_date", "expected_deal_value", "deal_value", "probability", "exchange_rate", "status__type")
    )
    months: dict[str, dict] = {}
    for row in rows:
        key = row["expected_closure_date"].strftime("%Y-%m-01")
        month = months.setdefault(key, {"forecasted": 0.0, "actual": 0.0})
        rate = row["exchange_rate"] if row["exchange_rate"] is not None else 1
        expected = float(row["expected_deal_value"] or 0)
        if row["status__type"] == "Lost":
            month["forecasted"] += expected * rate
        else:
            month["forecasted"] += expected * (row["probability"] or 0) / 100 * rate
        if row["status__type"] == "Won":
            month["actual"] += float(row["deal_value"] or 0) * rate
    data = [
        {"month": key, "forecasted": months[key]["forecasted"] or "", "actual": months[key]["actual"] or ""}
        for key in sorted(months)
    ]
    return {
        "data": data,
        "title": "Forecasted revenue",
        "subtitle": "Projected vs actual revenue based on deal probability",
        "xAxis": {"title": "Month", "key": "month", "type": "time", "timeGrain": "month"},
        "yAxis": {"title": f"Revenue ({base_currency_symbol()})"},
        "series": [
            {"name": "forecasted", "type": "line", "showDataPoints": True},
            {"name": "actual", "type": "line", "showDataPoints": True},
        ],
    }


def get_deal_status_change_counts(from_date, to_date, scope=None, *, user):
    """#18: the status-change rows of the deals created in the window and not currently Lost,
    counted per target status (a deal that reached a status twice counts twice); a target
    that is not a deal status is left out. Ordered by the status's position, a status with
    no position first. A bare list: the funnel appends it after its leads count. Scoped
    through the caller's Deal rule, as `backend/` (upstream's direct call ignores `user`)."""
    from sales.models import CRMDealStatus, CRMStatusChangeLog

    deals = list(
        _in_window(deal_queryset(user, scope), from_date, to_date)
        .exclude(status__type="Lost")
        .values_list("pk", flat=True)
    )
    if not deals:
        return []
    positions = dict(CRMDealStatus._default_manager.values_list("pk", "position"))
    rows = (
        CRMStatusChangeLog._default_manager.filter(parenttype="CRM Deal", parent__in=deals)
        .exclude(to="")
        .exclude(to__isnull=True)
        .order_by()
        .values("to")
        .annotate(count=Count("pk"))
    )
    result = [{"stage": row["to"], "count": row["count"]} for row in rows if row["to"] in positions]
    result.sort(key=lambda row: (positions[row["stage"]] is not None, positions[row["stage"]] or 0))
    return result


def get_funnel_conversion(from_date, to_date, scope=None, *, user):
    """#19: the leads created in the window, then #18's rows."""
    total_leads = _in_window(lead_queryset(user, scope), from_date, to_date).count()
    data = [{"stage": "Leads", "count": total_leads}]
    data += get_deal_status_change_counts(from_date, to_date, scope, user=user)
    return {
        "data": data,
        "title": "Funnel conversion",
        "subtitle": "Lead to deal conversion pipeline",
        "xAxis": {"title": "Stage", "key": "stage", "type": "category"},
        "yAxis": {"title": "Count"},
        "swapXY": True,
        "series": [{"name": "count", "type": "bar", "echartOptions": {"colorBy": "data"}}],
    }


#: name -> builder, in the old table's order (`api/dashboard.py:779-799`).
CHART_BUILDERS = {
    "total_leads": get_total_leads,
    "ongoing_deals": get_ongoing_deals,
    "won_deals": get_won_deals,
    "average_deal_value": get_average_deal_value,
    "average_won_deal_value": get_average_won_deal_value,
    "average_ongoing_deal_value": get_average_ongoing_deal_value,
    "deals_by_stage_donut": get_deals_by_stage_donut,
    "deals_by_stage_axis": get_deals_by_stage_axis,
    "leads_by_source": get_leads_by_source,
    "deals_by_source": get_deals_by_source,
    "deals_by_territory": get_deals_by_territory,
    "deals_by_salesperson": get_deals_by_salesperson,
    "lost_deal_reasons": get_lost_deal_reasons,
    "average_time_to_close_a_lead": get_average_time_to_close_a_lead,
    "average_time_to_close_a_deal": get_average_time_to_close_a_deal,
    "sales_trend": get_sales_trend,
    "forecasted_revenue": get_forecasted_revenue,
    "funnel_conversion": get_funnel_conversion,
    "deal_status_change_counts": get_deal_status_change_counts,
}


def get_chart(name: str, *, from_date=None, to_date=None, requested_user=None, user):
    """`get_chart` (`:846-866`): the role check, the dates (417), the scope, then the builder;
    an unknown name answers `{"error": "Invalid chart name"}` (the dashboard draws one broken
    tile rather than failing whole). The old `type` input is never read (PE-61)."""
    require_dashboard_role(user)
    resolved_from, resolved_to = resolve_range(from_date, to_date)
    scope = resolve_scope(user, requested_user)
    builder = CHART_BUILDERS.get(name)
    if builder is None:
        return {"error": "Invalid chart name"}
    return builder(resolved_from, resolved_to, scope, user=user)


def get_dashboard(*, from_date=None, to_date=None, requested_user=None, user):
    """`get_dashboard` (`:829-843`): the role check, the dates, the scope; then the Manager
    Dashboard's tiles (the row created when missing, saved as the caller, as `backend/`), each
    with `data` from its builder, or null for a name the table lacks (the spacer, an unknown
    tile)."""
    import json

    from .layout import MANAGER_DASHBOARD
    from .models import CRMDashboard
    from .restore import manager_dashboard

    require_dashboard_role(user)
    resolved_from, resolved_to = resolve_range(from_date, to_date)
    scope = resolve_scope(user, requested_user)
    manager_dashboard(user)
    layout = json.loads(CRMDashboard._default_manager.get(pk=MANAGER_DASHBOARD).layout or "[]")
    for tile in layout:
        builder = CHART_BUILDERS.get(tile.get("name"))
        tile["data"] = builder(resolved_from, resolved_to, scope, user=user) if builder else None
    return layout
