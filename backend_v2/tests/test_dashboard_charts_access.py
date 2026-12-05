"""`GET /api/v1/dashboard/charts/<name>/`: who may call it and whose figures they get
(specs/DASHBOARD.md §3.2, §6 "Figures by caller"; PE-60, PE-61; dash-2, Codex R-70).

The data is built once for the module (A-187), with the hierarchy on: a Sales Manager `mgr` at
the top, `lead_su` (Sales User only) reporting to it, `rep` and `sibling` (Sales Users)
reporting to `lead_su`. Outside the tree: a Sales User `plain`, a Sales Manager `outside_mgr`, a
caller holding Sales User and Sales Manager `su_mgr`, a System Manager, a caller with no CRM
role, and Administrator with no group. Every kind of record has its own count, so a rule that
lets in a wrong kind changes the figure (R-70 F1):

| Records (one open lead and one open deal each, 15 Nov 2026) | Count |
|---|---|
| no owner, assigned to `rep` by an Open ToDo | 1 |
| no owner, assigned to `rep` by a Closed ToDo | 2 |
| no owner, assigned to `rep` by a Cancelled ToDo (the row rule leaves it out) | 4 |
| `rep`'s | 8 |
| `sibling`'s | 16 |
| `lead_su`'s (a report of `mgr`) | 32 |
| `mgr`'s | 64 |
| `plain`'s (outside the tree) | 5 |
| `outside_mgr`'s (outside the tree) | 6 |

Each open deal is worth 100. `rep` also owns a lead created on 20 Oct (the window before) and
four more deals (R-70 F2): Won, created 20 Oct and closed 1 Nov (1000); Won, created 15 Nov and
closed 30 Nov (400); Won, created 10 Nov and closed 2 Dec (700); Lost, created 12 Nov (5000). A
Sales User `edge` owns four leads on the window's edges: 1 Nov 00:00 UTC, 30 Nov 23:59:59 UTC,
30 Nov 20:00 UTC and 31 Oct 20:00 UTC (the last two on another date in Asia/Kolkata). The
window is November 2026.

Expected, as `backend/` (`crm_app/api/dashboard.py`: `sales_user_only`, `resolve_scope`,
`base_queryset`): no CRM role is refused; a caller holding Sales User and no manager role gets
their own figures whatever `user` says; a Sales Manager in the tree gets its subtree's (owned,
or assigned by an Open or Closed ToDo), and `user=` names one owner inside it; a Sales Manager
outside the tree, a System Manager and Administrator get everyone's. Administrator with no group
is let in by name (PE-60), where `backend/` refused it.

Ported: `test_phase3_endpoints.py:1152` and `:1166` (at the end). New: the rest.
"""

import datetime
import json

import pytest
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.db import transaction

from accounts.models import CRMSalesHierarchy
from activities.models import ToDo
from configuration.models import FCRMSettings
from sales.models import CRMDeal, CRMDealStatus, CRMLead, CRMLeadStatus, CRMStatusChangeLog

CHARTS = "/api/v1/dashboard/charts/"
NOVEMBER = {"from_date": "2026-11-01", "to_date": "2026-11-30", "type": "number_chart"}
UTC = datetime.UTC


def _utc(month, day, hour=12, minute=0, second=0):
    return datetime.datetime(2026, month, day, hour, minute, second, tzinfo=UTC)


IN_WINDOW = _utc(11, 15)
ROLES = {
    "mgr": ("Sales Manager",),
    "lead_su": ("Sales User",),
    "rep": ("Sales User",),
    "sibling": ("Sales User",),
    "plain": ("Sales User",),
    "outside_mgr": ("Sales Manager",),
    "su_mgr": ("Sales User", "Sales Manager"),
    "sysmgr": ("System Manager",),
    "norole": (),
    "edge": ("Sales User",),
}
OWNED = {"rep": 8, "sibling": 16, "lead_su": 32, "mgr": 64, "plain": 5, "outside_mgr": 6}
ASSIGNED = {"Open": 1, "Closed": 2, "Cancelled": 4}
#: `edge`'s leads: (creation, in November in UTC, in November in Asia/Kolkata).
EDGES = (
    (_utc(11, 1, 0, 0, 0), True, True),
    (_utc(11, 30, 23, 59, 59), True, False),
    (_utc(11, 30, 20), True, False),
    (_utc(10, 31, 20), False, True),
)
EVERYONE = ("outside_mgr", "su_mgr", "sysmgr", "administrator")
#: The open records each scope reaches.
SUBTREE = OWNED["mgr"] + OWNED["lead_su"] + OWNED["rep"] + OWNED["sibling"] + ASSIGNED["Open"] + ASSIGNED["Closed"]
ALL_OPEN = sum(OWNED.values()) + sum(ASSIGNED.values())
OPEN = {
    "plain": OWNED["plain"], "rep": OWNED["rep"], "sibling": OWNED["sibling"], "lead_su": OWNED["lead_su"],
    "mgr": SUBTREE, **{caller: ALL_OPEN for caller in EVERYONE},
}
#: Who reaches `rep`'s own records (the extra lead and the four deals).
SEES_REP = {"rep", "mgr", *EVERYONE}
#: caller -> (leads in November, leads in the window before), in UTC.
LEADS = {
    caller: (
        OPEN[caller] + (3 if caller in EVERYONE else 0),
        (1 if caller in SEES_REP else 0) + (1 if caller in EVERYONE else 0),
    )
    for caller in OPEN
}
#: caller -> won deals closed in November (1 Nov and 30 Nov; not the one closed 2 Dec).
WON = {caller: 2 if caller in SEES_REP else 0 for caller in OPEN}

#: Won and open deals created in November: `rep`'s two Won ones (400, 700) where seen.
_REP_WON_CREATED_IN_NOVEMBER = (400, 700)


def _average_deal_value(caller):
    """caller -> (Avg. deal value in November, in the window before): open deals at 100 and,
    where `rep`'s are seen, the Won deals created in each window; never the Lost one."""
    values = [100] * OPEN[caller]
    previous = []
    if caller in SEES_REP:
        values += list(_REP_WON_CREATED_IN_NOVEMBER)
        previous = [1000]
    current = sum(values) / len(values)
    return current, (current - sum(previous) / len(previous)) if previous else 0


#: caller -> "Avg. won deal value": the deals closed 1 Nov (1000) and 30 Nov (400).
AVERAGE_WON = {caller: 700.0 if caller in SEES_REP else 0.0 for caller in OPEN}

def _status_counts(caller):
    """#18 per caller: the log rows of the deals created in November that the caller reaches
    and that are not Lost now, in status position order. Out: `rep`'s Lost deal (all its rows),
    the Won deal created in October, the target that is no deal status, and every deal the
    caller's rule or scope leaves out."""
    rows = [{"stage": "Qualification", "count": OPEN[caller] + (2 if caller in SEES_REP else 0)}]
    if caller in SEES_REP:
        rows += [{"stage": "Negotiation", "count": 1}, {"stage": "Won", "count": 2}]
    return rows


#: (caller, the `user` asked for, the leads counted in November).
REQUESTED = [
    # A caller holding Sales User and no manager role gets their own, whoever they name.
    ("plain", "outside_mgr@example.com", OWNED["plain"]),
    ("rep", "sibling@example.com", OWNED["rep"]),
    ("lead_su", "rep@example.com", OWNED["lead_su"]),
    # A manager in the tree: one owner inside it, nothing outside it; "" is no `user`.
    ("mgr", "rep@example.com", OWNED["rep"]),
    ("mgr", "sibling@example.com", OWNED["sibling"]),
    ("mgr", "lead_su@example.com", OWNED["lead_su"]),
    ("mgr", "plain@example.com", 0),
    ("mgr", "", SUBTREE),
    ("mgr", "nobody@example.com", 0),
    # Everyone's managers, and Sales User with a manager role: the owner named.
    ("outside_mgr", "outside_mgr@example.com", OWNED["outside_mgr"]),
    ("su_mgr", "rep@example.com", OWNED["rep"]),
    ("su_mgr", "", LEADS["su_mgr"][0]),
    ("sysmgr", "edge@example.com", 3),
    # Administrator with no group gets the scope it asks for (A-189).
    ("administrator", "rep@example.com", OWNED["rep"]),
    ("administrator", "", LEADS["administrator"][0]),
    ("administrator", "nobody@example.com", 0),
]


def _user(name, roles):
    user = get_user_model().objects.create_user(name=name, password="secret123")
    for role in roles:
        group, _ = Group.objects.get_or_create(name=role)
        user.groups.add(group)
    return user


def _assign(record, doctype, assignee, status):
    todo = ToDo(reference_type=doctype, reference_name=record.name, allocated_to=assignee,
                status="Cancelled" if status == "Cancelled" else "Open")
    todo.save(user=assignee)
    if status == "Closed":
        todo.status = "Closed"
        todo.save(user=assignee)


def _build():
    administrator, _ = get_user_model().objects.get_or_create(
        name="Administrator",
        defaults={"email": "administrator@example.com", "first_name": "Administrator",
                  "full_name": "Administrator", "enabled": True, "user_type": "System User"},
    )
    # `accounts/0002` gives the account the System Manager group; without it, only the name
    # lets it in (PE-60; Codex R-69 F1).
    administrator.groups.clear()
    administrator.clear_roles_cache()
    users = {key: _user(f"{key}@example.com", roles) for key, roles in ROLES.items()}
    users["administrator"] = administrator
    settings = FCRMSettings.load_or_create(user=administrator)
    settings.enable_sales_hierarchy = True
    settings.save(user=administrator)
    top = CRMSalesHierarchy(user=users["mgr"], full_name="Mgr")
    top.save(user=administrator)
    middle = CRMSalesHierarchy(user=users["lead_su"], full_name="Lead", reports_to=top)
    middle.save(user=administrator)
    for key in ("rep", "sibling"):
        CRMSalesHierarchy(user=users[key], full_name=key.title(), reports_to=middle).save(user=administrator)

    new = CRMLeadStatus.objects.get(pk="New")
    qualification = CRMDealStatus.objects.get(pk="Qualification")

    def lead(owner, label, saver=None):
        row = CRMLead(status=new, first_name=label, lead_owner=owner)
        row.save(user=saver or owner)
        return row

    def deal(owner, label, saver=None, value=100):
        row = CRMDeal(status=qualification, deal_owner=owner, organization_name=label, deal_value=value)
        row.save(user=saver or owner)
        return row

    for key, count in OWNED.items():
        for _ in range(count):
            lead(users[key], key)
            deal(users[key], key)
    for status, count in ASSIGNED.items():
        for _ in range(count):
            label = f"assigned {status}"
            _assign(lead(None, label, saver=administrator), "CRM Lead", users["rep"], status)
            _assign(deal(None, label, saver=administrator), "CRM Deal", users["rep"], status)
    # An Open ToDo makes the assignee the owner (sales/signals.py); put that back, so the
    # assignment alone is what reaches `rep`.
    CRMLead.objects.filter(first_name__startswith="assigned").update(lead_owner=None)
    CRMDeal.objects.filter(organization_name__startswith="assigned").update(deal_owner=None)
    CRMLead.objects.update(creation=IN_WINDOW)
    CRMDeal.objects.update(creation=IN_WINDOW)

    earlier = lead(users["rep"], "earlier")
    CRMLead.objects.filter(pk=earlier.pk).update(creation=_utc(10, 20))
    for created, _utc_in, _local_in in EDGES:
        row = lead(users["edge"], "edge")
        CRMLead.objects.filter(pk=row.pk).update(creation=created)
    specials = {}
    for key, status, created, closed, value in (
        ("won_before", "Won", _utc(10, 20), datetime.date(2026, 11, 1), 1000),
        ("won_in", "Won", _utc(11, 15), datetime.date(2026, 11, 30), 400),
        ("won_later", "Won", _utc(11, 10), datetime.date(2026, 12, 2), 700),
        ("lost", "Lost", _utc(11, 12), None, 5000),
    ):
        row = deal(users["rep"], f"rep {status}", value=value)
        CRMDeal.objects.filter(pk=row.pk).update(status=status, creation=created, closed_date=closed)
        specials[key] = row

    # The status-change log (R-71 F1): the rows the saves wrote are replaced by these, so each
    # caller's counts show which deals' rows it reached. Every deal reached Qualification;
    # `rep`'s Won and Lost deals went on, and one open deal of `rep`'s names a target that is
    # no deal status.
    CRMStatusChangeLog.objects.filter(parenttype="CRM Deal").delete()
    reached = {pk: ["Qualification"] for pk in CRMDeal.objects.values_list("pk", flat=True)}
    reached[specials["won_in"].pk] += ["Won"]
    reached[specials["won_later"].pk] += ["Negotiation", "Won"]
    reached[specials["lost"].pk] += ["Lost"]
    reached[CRMDeal.objects.filter(deal_owner=users["rep"], status="Qualification").first().pk] += ["ZZ Unknown"]
    CRMStatusChangeLog.objects.bulk_create(
        CRMStatusChangeLog(
            name=f"zz-log-{index}", parenttype="CRM Deal", parentfield="status_change_log", parent=parent,
            **{"to": target},
        )
        for index, (parent, target) in enumerate(
            (parent, target) for parent, targets in reached.items() for target in targets
        )
    )
    return users


@pytest.fixture(scope="module")
def world(django_db_setup, django_db_blocker):
    """Built once, inside a transaction rolled back after the module; each test runs in its
    own savepoint within it."""
    with django_db_blocker.unblock():
        with transaction.atomic():
            yield _build()
            transaction.set_rollback(True)


@pytest.fixture(autouse=True)
def utc(settings):
    """The figures above are UTC dates; one test moves the site to Asia/Kolkata."""
    settings.TIME_ZONE = "UTC"


pytestmark = pytest.mark.django_db


def _chart(api_as, caller, name, **params):
    return api_as(caller).get(f"{CHARTS}{name}/", {**NOVEMBER, **params})


def _count_card(response, title, tooltip, value, delta):
    assert response.status_code == 200, response.content[:300]
    assert response.json() == {
        "message": {"title": title, "tooltip": tooltip, "value": value, "delta": delta, "deltaSuffix": "%"}
    }


def _percent(current, previous):
    return (current - previous) / previous * 100 if previous else 0


def test_administrator_holds_no_group(world):
    assert not world["administrator"].groups.exists()


@pytest.mark.parametrize("caller", list(LEADS))
def test_total_leads_for_each_caller(world, api_as, caller):
    current, previous = LEADS[caller]
    _count_card(
        _chart(api_as, world[caller], "total_leads"),
        "Total leads", "Total number of leads", current, _percent(current, previous),
    )


@pytest.mark.parametrize("caller", list(OPEN))
def test_ongoing_deals_for_each_caller(world, api_as, caller):
    """Neither the Won nor the Lost deals; the deal created on 20 Oct is Won, so the window
    before has no open deal."""
    _count_card(
        _chart(api_as, world[caller], "ongoing_deals"),
        "Ongoing deals", "Total number of ongoing deals", OPEN[caller], 0,
    )


@pytest.mark.parametrize("caller", list(WON))
def test_won_deals_for_each_caller(world, api_as, caller):
    """On `closed_date`, both bounds inclusive: the deal created in October and closed 1 Nov
    counts, the one created in November and closed 2 Dec does not."""
    _count_card(
        _chart(api_as, world[caller], "won_deals"),
        "Won deals", "Total number of won deals based on its closure date", WON[caller], 0,
    )


@pytest.mark.parametrize("caller", list(OPEN))
def test_the_value_cards_for_each_caller(world, api_as, caller):
    """dash-3 (`dashboard.py:299-360`): the delta is the difference of the averages; only
    "Avg. deal value" has `deltaSuffix` "%"; USD's "$" as no currency is set. The Lost deal
    (5000) and the Won deal closed on 2 Dec stay out of the won average."""
    average, average_delta = _average_deal_value(caller)
    cards = {
        "average_deal_value": (
            "Avg. deal value", "Average deal value of ongoing & won deals", average, average_delta,
        ),
        "average_won_deal_value": (
            "Avg. won deal value", "Average deal value of won deals", AVERAGE_WON[caller], 0,
        ),
        "average_ongoing_deal_value": (
            "Avg. ongoing deal value", "Average deal value of non won/lost deals", 100.0, 0,
        ),
    }
    for name, (title, tooltip, value, delta) in cards.items():
        response = _chart(api_as, world[caller], name)
        assert response.status_code == 200, response.content[:300]
        expected = {
            "title": title, "tooltip": tooltip, "value": pytest.approx(value),
            "delta": pytest.approx(delta), "prefix": "$",
        }
        if name == "average_deal_value":
            expected["deltaSuffix"] = "%"
        assert response.json()["message"] == expected, name


def _stage_rows(caller):
    """dash-4: the deals created in November per status: the open ones, and where `rep`'s are
    seen the two Won ones created in November and the Lost one."""
    rows = [{"stage": "Qualification", "count": OPEN[caller], "status_type": "Open"}]
    if caller in SEES_REP:
        rows += [
            {"stage": "Won", "count": 2, "status_type": "Won"},
            {"stage": "Lost", "count": 1, "status_type": "Lost"},
        ]
    return rows


@pytest.mark.parametrize("caller", list(OPEN))
def test_deals_by_stage_for_each_caller(world, api_as, caller):
    for name in ("deals_by_stage_donut", "deals_by_stage_axis"):
        response = _chart(api_as, world[caller], name)
        assert response.status_code == 200, response.content[:300]
        assert response.json()["message"]["data"] == _stage_rows(caller), name


#: owner -> (deals created in November, their value): the open ones at 100; `rep`'s also the
#: Won ones of 15 Nov (400) and 10 Nov (700) and the Lost one (5000).
_BY_OWNER = {
    **{f"{key}@example.com": (count, count * 100.0) for key, count in OWNED.items()},
    "rep@example.com": (OWNED["rep"] + 3, OWNED["rep"] * 100.0 + 6100),
}
_SALESPEOPLE = {
    "plain": ["plain"], "rep": ["rep"], "sibling": ["sibling"], "lead_su": ["lead_su"],
    "mgr": ["mgr", "lead_su", "sibling", "rep", None],
    **{caller: ["mgr", "lead_su", "sibling", "rep", None, "outside_mgr", "plain"] for caller in EVERYONE},
}


@pytest.mark.parametrize("caller", list(OPEN))
def test_deals_by_salesperson_for_each_caller(world, api_as, caller):
    """Most deals first; the deals with no owner (assigned) are one row with no name, as
    `backend/`'s `IfNull(full_name, deal_owner)` of two nulls. The users here have no full
    name, so each is named by the id."""
    unowned = ASSIGNED["Open"] + ASSIGNED["Closed"] + (ASSIGNED["Cancelled"] if caller in EVERYONE else 0)
    expected = []
    for key in _SALESPEOPLE[caller]:
        if key is None:
            expected.append({"salesperson": None, "deals": unowned, "value": unowned * 100.0})
        else:
            deals, value = _BY_OWNER[f"{key}@example.com"]
            expected.append({"salesperson": f"{key}@example.com", "deals": deals, "value": value})
    response = _chart(api_as, world[caller], "deals_by_salesperson")
    assert response.status_code == 200, response.content[:300]
    assert response.json()["message"]["data"] == expected


@pytest.mark.parametrize("caller", list(OPEN))
def test_time_to_close_for_each_caller(world, api_as, caller):
    """dash-5: `rep`'s Won deals closed in November, from creation (12:00 UTC) to the closing
    date's midnight, in whole days, truncated: 20 Oct to 1 Nov is 11, 15 Nov to 30 Nov is 14.
    None came from a lead, so both charts agree. No Won deal closed in October: delta 0."""
    value = (11 + 14) / 2 if caller in SEES_REP else 0
    for name, title in (
        ("average_time_to_close_a_lead", "Avg. time to close a lead"),
        ("average_time_to_close_a_deal", "Avg. time to close a deal"),
    ):
        response = _chart(api_as, world[caller], name)
        assert response.status_code == 200, response.content[:300]
        message = response.json()["message"]
        assert (message["title"], message["value"], message["delta"]) == (title, value, 0), name


def _trend(caller):
    """Per day: the leads and deals created then, and those deals now Won."""
    days = {"2026-11-15": {"leads": OPEN[caller], "deals": OPEN[caller], "won_deals": 0}}
    if caller in SEES_REP:
        days["2026-11-15"]["deals"] += 1  # Won, created 15 Nov
        days["2026-11-15"]["won_deals"] += 1
        days["2026-11-10"] = {"leads": 0, "deals": 1, "won_deals": 1}  # Won, closed 2 Dec
        days["2026-11-12"] = {"leads": 0, "deals": 1, "won_deals": 0}  # Lost
    if caller in EVERYONE:
        days["2026-11-01"] = {"leads": 1, "deals": 0, "won_deals": 0}  # `edge`'s, at 00:00
        days["2026-11-30"] = {"leads": 2, "deals": 0, "won_deals": 0}  # `edge`'s, 20:00 and 23:59
    return [{"date": day, **days[day]} for day in sorted(days)]


@pytest.mark.parametrize("caller", list(OPEN))
def test_sales_trend_for_each_caller(world, api_as, caller):
    trend = _chart(api_as, world[caller], "sales_trend")
    assert trend.status_code == 200, trend.content[:300]
    assert trend.json()["message"]["data"] == _trend(caller)


@pytest.mark.parametrize("caller", list(OPEN))
def test_status_counts_and_the_funnel_for_each_caller(world, api_as, caller):
    """R-71 F1: the log rows read after the caller's deals are chosen reach only those deals."""
    counts = _chart(api_as, world[caller], "deal_status_change_counts")
    assert counts.status_code == 200, counts.content[:300]
    assert counts.json() == {"message": _status_counts(caller)}
    funnel = _chart(api_as, world[caller], "funnel_conversion")
    assert funnel.status_code == 200, funnel.content[:300]
    assert funnel.json() == {
        "message": {
            "data": [{"stage": "Leads", "count": LEADS[caller][0]}, *_status_counts(caller)],
            "title": "Funnel conversion",
            "subtitle": "Lead to deal conversion pipeline",
            "xAxis": {"title": "Stage", "key": "stage", "type": "category"},
            "yAxis": {"title": "Count"},
            "swapXY": True,
            "series": [{"name": "count", "type": "bar", "echartOptions": {"colorBy": "data"}}],
        }
    }


@pytest.mark.parametrize("caller,requested", [("mgr", "rep@example.com"), ("administrator", "plain@example.com")])
def test_status_counts_follow_the_user_input(world, api_as, caller, requested):
    key = requested.split("@")[0]
    expected = _status_counts(key)
    response = _chart(api_as, world[caller], "deal_status_change_counts", user=requested)
    assert response.json() == {"message": expected}


@pytest.mark.parametrize("caller", list(OPEN))
def test_the_dashboard_for_each_caller(world, api_as, caller):
    """dash-6: `GET dashboard/` fills each tile through the same builders and the same scope:
    the first tile is `total_leads` with the caller's figure."""
    response = api_as(world[caller]).get("/api/v1/dashboard/", NOVEMBER)
    assert response.status_code == 200, response.content[:300]
    tiles = response.json()["message"]
    assert len(tiles) == 17
    current, previous = LEADS[caller]
    assert tiles[0]["data"]["value"] == current
    assert tiles[0]["data"]["delta"] == _percent(current, previous)
    assert tiles[2]["data"]["value"] == WON[caller]


def test_the_dashboard_refuses_a_caller_with_no_crm_role(world, api_as):
    response = api_as(world["norole"]).get("/api/v1/dashboard/", NOVEMBER)
    assert response.status_code == 403, response.content[:300]
    assert _error_body(response) == FORBIDDEN


@pytest.mark.parametrize("caller,requested,expected", [
    ("plain", "outside_mgr@example.com", OWNED["plain"]),
    ("mgr", "rep@example.com", OWNED["rep"]),
    ("administrator", "nobody@example.com", 0),
])
def test_the_dashboard_takes_the_user_input(world, api_as, caller, requested, expected):
    response = api_as(world[caller]).get("/api/v1/dashboard/", {**NOVEMBER, "user": requested})
    assert response.status_code == 200, response.content[:300]
    assert response.json()["message"][0]["data"]["value"] == expected


@pytest.mark.parametrize("caller,requested,expected", REQUESTED)
def test_the_user_input_for_each_caller(world, api_as, caller, requested, expected):
    response = _chart(api_as, world[caller], "total_leads", user=requested)
    assert response.status_code == 200, response.content[:300]
    assert response.json()["message"]["value"] == expected


def test_the_window_edges_in_utc(world, api_as):
    """Both bounds count; the 20:00 UTC lead of 31 Oct is in the window before."""
    _count_card(
        _chart(api_as, world["sysmgr"], "total_leads", user="edge@example.com"),
        "Total leads", "Total number of leads",
        sum(1 for _created, in_utc, _local in EDGES if in_utc), _percent(3, 1),
    )


def test_the_window_edges_follow_the_site_time_zone(world, api_as, settings):
    """`creation__date` is the date in the site's zone: in Asia/Kolkata the 31 Oct 20:00 UTC
    lead is on 1 Nov, and the two late ones of 30 Nov are on 1 Dec."""
    settings.TIME_ZONE = "Asia/Kolkata"
    response = _chart(api_as, world["sysmgr"], "total_leads", user="edge@example.com")
    assert response.status_code == 200, response.content[:300]
    assert response.json()["message"]["value"] == sum(1 for _created, _utc_in, local in EDGES if local)


# --- refusals and the order of the steps --------------------------------------------------


def _error_body(response):
    """The error envelope, `_server_messages` decoded."""
    body = response.json()
    body["_server_messages"] = [json.loads(item) for item in json.loads(body["_server_messages"])]
    return body


#: `sales_user_only`'s refusal, upstream's sentence and title (`crm/utils/__init__.py:127-141`,
#: PE-66), the whole envelope.
FORBIDDEN = {
    "exc_type": "PermissionError",
    "exception": "frappe.exceptions.PermissionError: You are not permitted to access this resource.",
    "message": "You are not permitted to access this resource.",
    "messages": ["You are not permitted to access this resource."],
    "_server_messages": [{"message": "You are not permitted to access this resource.", "title": "Not Allowed"}],
}
#: `getdate`'s refusal (`data.py:87-107`), the whole envelope.
_BAD_DATE = "<strong>yesterday</strong> is not a valid date string."
INVALID_DATE = {
    "exc_type": "ValidationError",
    "exception": f"frappe.exceptions.ValidationError: {_BAD_DATE}",
    "message": _BAD_DATE,
    "messages": [_BAD_DATE],
    "_server_messages": [{"message": _BAD_DATE, "title": "Invalid Date"}],
}


@pytest.mark.parametrize(
    "name",
    [
        "total_leads", "ongoing_deals", "won_deals", "average_deal_value", "average_won_deal_value",
        "average_ongoing_deal_value", "deals_by_stage_donut", "deals_by_stage_axis", "leads_by_source",
        "deals_by_source", "deals_by_territory", "deals_by_salesperson", "lost_deal_reasons",
        "average_time_to_close_a_lead", "average_time_to_close_a_deal", "sales_trend", "forecasted_revenue",
        "funnel_conversion", "deal_status_change_counts", "no_such_chart",
    ],
)
def test_a_caller_with_no_crm_role_is_refused(world, api_as, name):
    response = _chart(api_as, world["norole"], name)
    assert response.status_code == 403, response.content[:300]
    assert _error_body(response) == FORBIDDEN


def test_no_crm_role_is_refused_before_the_dates_are_read(world, api_as):
    response = _chart(api_as, world["norole"], "total_leads", from_date="yesterday")
    assert response.status_code == 403, response.content[:300]
    assert _error_body(response) == FORBIDDEN


@pytest.mark.parametrize("name", ["total_leads", "no_such_chart"])
def test_an_unparseable_date_is_417_before_the_name_is_looked_up(world, api_as, name):
    """FINDINGS 21: `getdate`'s sentence and title."""
    response = _chart(api_as, world["rep"], name, from_date="yesterday")
    assert response.status_code == 417, response.content[:300]
    assert _error_body(response) == INVALID_DATE


@pytest.mark.parametrize("name", ["no_such_chart", "zz.é$ x", "Total_Leads"])
def test_an_unknown_name_is_200_with_the_error(world, api_as, name):
    """Any name the table lacks, odd characters and another case included."""
    response = api_as(world["rep"]).get(f"{CHARTS}{name}/", NOVEMBER)
    assert response.status_code == 200, response.content[:300]
    assert response.json() == {"message": {"error": "Invalid chart name"}}


def test_a_builder_that_fails_is_a_500(world, api_as, monkeypatch):
    """Nothing catches a builder's own failure, as the old endpoint."""
    from dashboard import charts

    def broken(*args, **kwargs):
        raise RuntimeError("broken")

    monkeypatch.setitem(charts.CHART_BUILDERS, "total_leads", broken)
    client = api_as(world["rep"])
    client.raise_request_exception = False
    assert client.get(f"{CHARTS}total_leads/", NOVEMBER).status_code == 500


def test_signed_out_is_401(world, api):
    assert api.get(f"{CHARTS}total_leads/", NOVEMBER).status_code == 401


def test_only_get_is_served(world, api_as):
    client = api_as(world["rep"])
    before = CRMLead.objects.count()
    assert client.post(f"{CHARTS}total_leads/", NOVEMBER, format="json").status_code == 405
    assert CRMLead.objects.count() == before


def test_a_missing_type_answers_as_with_one(world, api_as):
    """PE-61: the old `get_chart` failed without `type` (a required argument it never read)."""
    with_type = _chart(api_as, world["mgr"], "total_leads")
    without = api_as(world["mgr"]).get(f"{CHARTS}total_leads/", {"from_date": "2026-11-01", "to_date": "2026-11-30"})
    assert without.status_code == 200, without.content[:300]
    assert without.json() == with_type.json()


def test_no_dates_is_the_current_month(world, api_as, monkeypatch):
    """`:132-140`, under a fixed clock: 15 Nov 2026 gives November."""
    monkeypatch.setattr("dashboard.services._today", lambda: datetime.date(2026, 11, 15))
    response = api_as(world["mgr"]).get(f"{CHARTS}total_leads/")
    assert response.status_code == 200, response.content[:300]
    assert response.json()["message"]["value"] == LEADS["mgr"][0]


# --- ported from backend/tests/test_phase3_endpoints.py --------------------------------------


def test_dashboard_scopes_a_sales_user_to_their_own_numbers(auth_api, alice, bob, administrator):
    """`:1152`. This month's leads (the module's are in 2026's October and November)."""
    status = CRMLeadStatus.objects.get(pk="New")
    CRMLead(first_name="Theirs", lead_owner=bob, status=status).save(user=bob)
    CRMLead(first_name="Mine", lead_owner=alice, status=status).save(user=alice)

    response = auth_api.get(f"{CHARTS}total_leads/", {"type": "number"})
    assert response.status_code == 200
    assert response.json()["message"]["value"] == 1


def test_get_chart_rejects_an_unknown_name(auth_api):
    """`:1166`."""
    response = auth_api.get(f"{CHARTS}no_such_chart/", {"type": "number"})
    assert response.json()["message"] == {"error": "Invalid chart name"}

