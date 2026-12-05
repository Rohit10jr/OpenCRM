"""The chart builders (specs/DASHBOARD.md §3.3; old `backend/crm_app/api/dashboard.py`).

Each builder is `(from_date, to_date, scope, *, user)`: `scope` is the owner the figures are
narrowed to (None for everyone the caller may list), `user` the caller whose Lead or Deal list
rule every queryset starts from (`dashboard.services`). `CHART_BUILDERS` is the table
`charts/<name>/` and `GET dashboard/` look names up in. Every title and tooltip is the old
code's, word for word.
"""

from __future__ import annotations

from django.db.models import Avg, Count, ExpressionWrapper, F, FloatField, Q, Sum, Value
from django.db.models.functions import Cast, Coalesce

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


#: name -> builder. The rest join in dash-3 to dash-5, in the old table's order.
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
