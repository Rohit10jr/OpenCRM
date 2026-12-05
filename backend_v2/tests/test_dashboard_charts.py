"""The dashboard's charts, each against a small hand-built dataset whose answer can be worked
out on paper (specs/DASHBOARD.md §3.3, §6). Ported from `backend/tests/test_dashboard_charts.py`:
the builders take the caller as `user` (S16) where the old ones read the session, and
`objects.create` becomes `save(user=...)`; expected answers unchanged.

dash-4: the category charts #7-#13 (the territory and salesperson case is ported; the stage,
source and lost-reason cases are new: the old suite has none). dash-5: the time charts #14-#17,
the status-change counts #18 and the funnel #19, all ported. Who gets which figures is
`test_dashboard_charts_access.py`.

The `pipeline` data is the old fixture's. Statuses: v2's shipped Qualification, Negotiation,
Won and Lost, in the old fixture's position order. A deal's own save sets its probability,
expected value and status-change rows, so those columns are set after it and the rows the save
wrote are cleared: the log holds exactly the old fixture's rows.
"""

import datetime

import pytest
from django.utils import timezone

from contacts.models import CRMTerritory
from dashboard.charts import (
    CHART_BUILDERS,
    get_average_time_to_close_a_deal,
    get_average_time_to_close_a_lead,
    get_chart,
    get_deal_status_change_counts,
    get_forecasted_revenue,
    get_funnel_conversion,
    get_sales_trend,
    get_deals_by_salesperson,
    get_deals_by_source,
    get_deals_by_stage_axis,
    get_deals_by_stage_donut,
    get_deals_by_territory,
    get_leads_by_source,
    get_lost_deal_reasons,
)
from sales.models import (
    CRMDeal,
    CRMDealStatus,
    CRMLead,
    CRMLeadSource,
    CRMLeadStatus,
    CRMLostReason,
    CRMStatusChangeLog,
)

pytestmark = pytest.mark.django_db

FROM = datetime.date(2026, 3, 1)
TO = datetime.date(2026, 3, 31)


def _at(day: int, month: int = 3) -> datetime.datetime:
    """Midnight, so the day arithmetic is whole days."""
    return timezone.make_aware(datetime.datetime(2026, month, day, 0, 0))


def _stamp(instance, created: datetime.datetime, **columns):
    """Set `creation` (and any other column) behind the model's back, so the dataset has the
    dates the arithmetic is checked against."""
    type(instance)._default_manager.filter(pk=instance.pk).update(creation=created, **columns)
    instance.refresh_from_db()
    return instance


def _deal(owner, status, **fields):
    deal = CRMDeal(deal_owner=owner, status=CRMDealStatus.objects.get(pk=status), **fields)
    deal.save(user=owner)
    return deal


def _lead(owner, **fields):
    lead = CRMLead(lead_owner=owner, status=CRMLeadStatus.objects.get(pk="New"), **{"first_name": "ZZ", **fields})
    lead.save(user=owner)
    return lead


# --- ported -----------------------------------------------------------------------------------


def test_deals_by_territory_and_salesperson_carry_count_and_value(alice, bob, administrator):
    """FINDINGS.md 88: `dashboard.py:1029-1147`. Two series each, the count as bars
    and the value in the dashboard currency as a line on the second axis; most deals
    first, then most value; "Empty" for no territory; the owner's full name."""
    europe = CRMTerritory(territory_name="ZZ Europe")
    europe.save(user=alice)
    deals = [
        _deal(alice, "Qualification", territory=europe, deal_value=100),
        _deal(alice, "Qualification", territory=europe, deal_value=50),
        _deal(bob, "Qualification", deal_value=400),
    ]
    for deal in deals:
        _stamp(deal, _at(10))
    CRMDeal.objects.filter(pk=deals[0].pk).update(exchange_rate=2)

    territory = get_deals_by_territory(FROM, TO, user=administrator)
    salesperson = get_deals_by_salesperson(FROM, TO, user=administrator)

    assert territory["data"] == [
        {"territory": europe.name, "deals": 2, "value": 250.0},
        {"territory": "Empty", "deals": 1, "value": 400.0},
    ]
    assert salesperson["data"] == [
        {"salesperson": "Alice", "deals": 2, "value": 250.0},
        {"salesperson": "Bob", "deals": 1, "value": 400.0},
    ]
    for chart in (territory, salesperson):
        assert chart["yAxis"] == {"title": "Number of deals"}
        assert chart["y2Axis"] == {"title": "Deal value ($)"}
        assert chart["series"] == [
            {"name": "deals", "type": "bar"},
            {"name": "value", "type": "line", "showDataPoints": True, "axis": "y2"},
        ]
    assert territory["subtitle"] == "Geographic distribution of deals and revenue"
    assert salesperson["subtitle"] == "Number of deals and total value per salesperson"


# --- new: the stage, source and lost-reason charts ----------------------------------------------


def test_deals_by_stage_counts_per_status_with_its_type(alice):
    """`dashboard.py:859-899` and `:810-856`: one row per status in the window, most deals
    first; the donut and the axis carry the same rows in their own envelopes."""
    for status, created in (
        ("Qualification", _at(2)), ("Qualification", _at(3)), ("Won", _at(4)), ("Lost", _at(1, 4)),
    ):
        _stamp(_deal(alice, "Qualification"), created, status=status)
    donut = get_deals_by_stage_donut(FROM, TO, user=alice)
    axis = get_deals_by_stage_axis(FROM, TO, user=alice)
    assert donut == {
        "data": [
            {"stage": "Qualification", "count": 2, "status_type": "Open"},
            {"stage": "Won", "count": 1, "status_type": "Won"},
        ],
        "title": "Deals by stage",
        "subtitle": "Current pipeline distribution",
        "categoryColumn": "stage",
        "valueColumn": "count",
    }
    assert axis == {
        "data": donut["data"],
        "title": "Deals by stage",
        "subtitle": "Current pipeline distribution",
        "xAxis": {"title": "Stage", "key": "stage", "type": "category"},
        "yAxis": {"title": "Count"},
        "series": [{"name": "count", "type": "bar"}],
    }


def test_leads_and_deals_by_source_put_no_source_under_empty(alice):
    """`dashboard.py:953-1026`."""
    email = CRMLeadSource.objects.get(pk="Email")
    for fields in ({"source": email}, {"source": email}, {}):
        _stamp(_lead(alice, **fields), _at(5))
        _stamp(_deal(alice, "Qualification", **fields), _at(5))
    _stamp(_lead(alice), _at(5, 4))  # outside the window
    leads = get_leads_by_source(FROM, TO, user=alice)
    deals = get_deals_by_source(FROM, TO, user=alice)
    assert leads == {
        "data": [{"source": "Email", "count": 2}, {"source": "Empty", "count": 1}],
        "title": "Leads by source",
        "subtitle": "Lead generation channel analysis",
        "categoryColumn": "source",
        "valueColumn": "count",
    }
    assert deals == {
        "data": [{"source": "Email", "count": 2}, {"source": "Empty", "count": 1}],
        "title": "Deals by source",
        "subtitle": "Deal generation channel analysis",
        "categoryColumn": "source",
        "valueColumn": "count",
    }


def test_lost_deal_reasons_count_lost_deals_and_drop_those_without_a_reason(alice):
    """`dashboard.py:902-950`: `HAVING lost_reason IS NOT NULL AND != ''`, so a loss with no
    reason is left out, not counted as "Empty"; a deal that is not Lost never counts."""
    other = CRMLostReason.objects.get(pk="Other")
    for status, reason in (("Lost", other), ("Lost", other), ("Lost", None), ("Qualification", other)):
        deal = _deal(alice, "Qualification")
        _stamp(deal, _at(7), status=status, lost_reason=reason)
    assert get_lost_deal_reasons(FROM, TO, user=alice) == {
        "data": [{"reason": "Other", "count": 2}],
        "title": "Lost deal reasons",
        "subtitle": "Common reasons for losing deals",
        "xAxis": {"title": "Reason", "key": "reason", "type": "category"},
        "yAxis": {"title": "Count"},
        "series": [{"name": "count", "type": "bar"}],
    }


def test_a_salesperson_with_no_full_name_is_named_by_the_id(make_user, administrator):
    """`IfNull(User.full_name, CRMDeal.deal_owner)` (`dashboard.py:1106-1118`)."""
    nameless = make_user("nameless@example.com", roles=["Sales User"])
    get_user = type(nameless)._default_manager
    get_user.filter(pk=nameless.pk).update(full_name="")
    _stamp(_deal(nameless, "Qualification", deal_value=10), _at(3))
    chart = get_deals_by_salesperson(FROM, TO, user=administrator)
    assert chart["data"] == [{"salesperson": "nameless@example.com", "deals": 1, "value": 10.0}]


# --- dash-5: ported ------------------------------------------------------------------------


@pytest.fixture
def pipeline(alice, administrator):
    """Two won deals closed in March (5 and 15 days after creation, the first from a
    lead created 14 days before it closed), one won in February (20 days), one lost, one
    open; three leads created in March; status-change rows for the March deals."""
    lead = _stamp(_lead(alice, first_name="ZZ Origin"), _at(20, 2))
    for day in (2, 2, 9):
        _stamp(_lead(alice, first_name="ZZ March"), _at(day))

    won_a = _stamp(
        _deal(alice, "Qualification", lead=lead), _at(1), status="Won", deal_value=1000, exchange_rate=1,
        closed_date=datetime.date(2026, 3, 6), expected_closure_date=datetime.date(2026, 3, 6),
    )  # 5 days; 14 from the lead
    won_b = _stamp(
        _deal(alice, "Qualification"), _at(10), status="Won", deal_value=500,
        closed_date=datetime.date(2026, 3, 25), expected_closure_date=datetime.date(2026, 4, 1),
    )  # 15 days
    won_feb = _stamp(
        _deal(alice, "Qualification"), _at(1, 2), status="Won", closed_date=datetime.date(2026, 2, 21),
    )  # 20 days, previous window
    churn = CRMLostReason(lost_reason="ZZ Churn")
    churn.save(user=administrator)
    lost = _stamp(
        _deal(alice, "Qualification"), _at(9), status="Lost", lost_reason=churn, expected_deal_value=800,
        probability=50, expected_closure_date=datetime.date(2026, 3, 20),
    )
    open_deal = _stamp(
        _deal(alice, "Qualification"), _at(9), status="Negotiation", expected_deal_value=2000,
        probability=25, expected_closure_date=datetime.date(2026, 4, 15),
    )

    CRMStatusChangeLog.objects.filter(parenttype="CRM Deal").delete()
    for deal, reached in (
        (won_a, ("Qualification", "Negotiation", "Won")),
        (won_b, ("Qualification", "Won")),
        (lost, ("Qualification", "Lost")),
        (open_deal, ("Qualification", "Negotiation")),
    ):
        for status in reached:
            CRMStatusChangeLog(
                parenttype="CRM Deal", parentfield="status_change_log", parent=deal.name, **{"to": status},
            ).save(user=alice)
    return {"lead": lead, "won_a": won_a, "won_b": won_b, "won_feb": won_feb, "lost": lost, "open_deal": open_deal}


def test_every_upstream_chart_is_registered():
    for name in (
        "sales_trend", "forecasted_revenue", "funnel_conversion",
        "average_time_to_close_a_lead", "average_time_to_close_a_deal",
        "deal_status_change_counts",
    ):
        assert name in CHART_BUILDERS


def test_the_table_is_the_old_nineteen_in_order():
    """New (Codex R-71 F2): every name, its builder and the order of the old
    `CHART_BUILDERS` (`backend/crm_app/api/dashboard.py:779-799`)."""
    from dashboard import charts

    assert [(name, builder.__name__) for name, builder in CHART_BUILDERS.items()] == [
        (name, f"get_{name}")
        for name in (
            "total_leads", "ongoing_deals", "won_deals", "average_deal_value", "average_won_deal_value",
            "average_ongoing_deal_value", "deals_by_stage_donut", "deals_by_stage_axis", "leads_by_source",
            "deals_by_source", "deals_by_territory", "deals_by_salesperson", "lost_deal_reasons",
            "average_time_to_close_a_lead", "average_time_to_close_a_deal", "sales_trend",
            "forecasted_revenue", "funnel_conversion", "deal_status_change_counts",
        )
    ]
    assert all(builder.__module__ == charts.__name__ for builder in CHART_BUILDERS.values())


def test_average_time_to_close_a_deal(alice, pipeline):
    chart = get_average_time_to_close_a_deal(FROM, TO, user=alice)
    assert chart["value"] == 10  # (5 + 15) / 2
    assert chart["suffix"] == " days"
    assert chart["delta"] == 10 - 20  # the February deal took 20
    assert chart["negativeIsBetter"] is True


def test_average_time_to_close_a_lead_starts_at_the_leads_creation(alice, pipeline):
    chart = get_average_time_to_close_a_lead(FROM, TO, user=alice)
    assert chart["value"] == 14.5  # (14 from the lead + 15) / 2
    assert chart["tooltip"] == "Average time taken from lead creation to deal closure"


def test_sales_trend_counts_per_day(alice, pipeline):
    chart = get_sales_trend(FROM, TO, user=alice)
    rows = {row["date"]: row for row in chart["data"]}
    assert rows["2026-03-02"] == {"date": "2026-03-02", "leads": 2, "deals": 0, "won_deals": 0}
    assert rows["2026-03-01"] == {"date": "2026-03-01", "leads": 0, "deals": 1, "won_deals": 1}
    assert rows["2026-03-09"] == {"date": "2026-03-09", "leads": 1, "deals": 2, "won_deals": 0}
    assert rows["2026-03-10"]["won_deals"] == 1
    assert [row["date"] for row in chart["data"]] == sorted(rows)
    assert chart["xAxis"]["timeGrain"] == "day"
    assert [s["name"] for s in chart["series"]] == ["leads", "deals", "won_deals"]


def test_forecasted_revenue_by_month(alice, pipeline, monkeypatch):
    monkeypatch.setattr("dashboard.services._today", lambda: datetime.date(2026, 4, 1))
    chart = get_forecasted_revenue(FROM, TO, user=alice)
    rows = {row["month"]: row for row in chart["data"]}
    # March: the lost deal at its full 800, the won deal has no expected value; actual
    # is that won deal's 1000. April: 2000 * 25% = 500 forecast, and won_b's 500 actual.
    assert rows["2026-03-01"] == {"month": "2026-03-01", "forecasted": 800.0, "actual": 1000.0}
    assert rows["2026-04-01"] == {"month": "2026-04-01", "forecasted": 500.0, "actual": 500.0}
    assert list(rows) == ["2026-03-01", "2026-04-01"]
    assert chart["xAxis"]["timeGrain"] == "month"


def test_a_month_with_nothing_plots_empty_strings(alice, monkeypatch):
    monkeypatch.setattr("dashboard.services._today", lambda: datetime.date(2026, 4, 1))
    _stamp(
        _deal(alice, "Qualification"), _at(1), status="Negotiation",
        expected_deal_value=None, probability=None, expected_closure_date=datetime.date(2026, 5, 1),
    )
    chart = get_forecasted_revenue(FROM, TO, user=alice)
    assert chart["data"] == [{"month": "2026-05-01", "forecasted": "", "actual": ""}]


def test_deal_status_change_counts_in_position_order(alice, pipeline):
    rows = get_deal_status_change_counts(FROM, TO, user=alice)
    # The lost deal is excluded outright (current status Lost), so its Qualification row
    # does not count either.
    assert rows == [
        {"stage": "Qualification", "count": 3},
        {"stage": "Negotiation", "count": 2},
        {"stage": "Won", "count": 2},
    ]


def test_a_status_without_a_position_sorts_first(alice, pipeline, administrator):
    """`ORDER BY st.position` ascending, and MariaDB sorts NULL before every number."""
    CRMDealStatus(deal_status="Unranked", type="Open", position=None).save(user=administrator)
    CRMStatusChangeLog(
        parenttype="CRM Deal", parentfield="status_change_log",
        parent=pipeline["open_deal"].name, **{"to": "Unranked"},
    ).save(user=alice)
    rows = get_deal_status_change_counts(FROM, TO, user=alice)
    assert rows[0] == {"stage": "Unranked", "count": 1}
    assert [row["stage"] for row in rows[1:]] == ["Qualification", "Negotiation", "Won"]


def test_funnel_conversion_starts_with_the_leads(alice, pipeline):
    chart = get_funnel_conversion(FROM, TO, user=alice)
    assert chart["data"][0] == {"stage": "Leads", "count": 3}
    assert chart["data"][1]["stage"] == "Qualification"
    assert chart["swapXY"] is True
    assert chart["series"][0]["echartOptions"] == {"colorBy": "data"}


def test_the_six_answer_through_get_chart(alice, pipeline):
    for name in (
        "sales_trend", "forecasted_revenue", "funnel_conversion",
        "average_time_to_close_a_lead", "average_time_to_close_a_deal",
    ):
        chart = get_chart(name, from_date="2026-03-01", to_date="2026-03-31", user=alice)
        assert "error" not in chart, name
