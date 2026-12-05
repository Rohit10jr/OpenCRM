"""The dashboard's charts, each against a small hand-built dataset whose answer can be worked
out on paper (specs/DASHBOARD.md §3.3, §6). Ported from `backend/tests/test_dashboard_charts.py`:
the builders take the caller as `user` (S16) where the old ones read the session, and
`objects.create` becomes `save(user=...)`; expected answers unchanged.

dash-4: the category charts #7-#13 (the territory and salesperson case is ported; the stage,
source and lost-reason cases are new: the old suite has none). Who gets which figures is
`test_dashboard_charts_access.py`.
"""

import datetime

import pytest
from django.utils import timezone

from contacts.models import CRMTerritory
from dashboard.charts import (
    get_deals_by_salesperson,
    get_deals_by_source,
    get_deals_by_stage_axis,
    get_deals_by_stage_donut,
    get_deals_by_territory,
    get_leads_by_source,
    get_lost_deal_reasons,
)
from sales.models import CRMDeal, CRMDealStatus, CRMLead, CRMLeadSource, CRMLeadStatus, CRMLostReason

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
    lead = CRMLead(lead_owner=owner, status=CRMLeadStatus.objects.get(pk="New"), first_name="ZZ", **fields)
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
