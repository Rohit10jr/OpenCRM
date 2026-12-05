"""`GET /api/v1/dashboard/` and `POST /api/v1/dashboard/reset-to-default/` (specs/DASHBOARD.md
§3.2, §5; PE-60; dash-6). The old `get_dashboard` and `reset_to_default`
(`backend/crm_app/api/dashboard.py`).

Ported: `test_phase3_endpoints.py:1171` (reset is System Manager only), and the dashboard rows
of the route and signature tables `:188-190`, `:283-290`: the three routes exist, and each
reads the inputs the old signature named (`type` no longer required, PE-61). New: the rest. Who
gets which figures in the tiles is `test_dashboard_charts_access.py`.
"""

import json

import pytest

from dashboard.layout import DEFAULT_DASHBOARD_LAYOUT, DEFAULT_DASHBOARD_LAYOUT_JSON, MANAGER_DASHBOARD
from dashboard.models import CRMDashboard

pytestmark = pytest.mark.django_db

DASHBOARD = "/api/v1/dashboard/"
RESET = "/api/v1/dashboard/reset-to-default/"
#: caller -> its role groups; `administrator` is the built-in account with its groups cleared.
CALLERS = {
    "norole": (),
    "sales_user": ("Sales User",),
    "sales_manager": ("Sales Manager",),
    "sysmgr": ("System Manager",),
    "administrator": None,
}
RESETTERS = {"sysmgr", "administrator"}
READERS = {"sales_user", "sales_manager", "sysmgr", "administrator"}
FORBIDDEN = {
    "exc_type": "PermissionError",
    "exception": "frappe.exceptions.PermissionError: Not permitted",
    "message": "Not permitted",
    "messages": ["Not permitted"],
    "_server_messages": [{"message": "Not permitted", "title": "Not Permitted"}],
}
TWO_TILES = json.dumps([
    {"name": "total_leads", "type": "number_chart", "layout": {"x": 0, "y": 0, "w": 4, "h": 3, "i": "total_leads"}},
    {"name": "no_such_chart", "type": "number_chart", "layout": {"x": 4, "y": 0, "w": 4, "h": 3, "i": "no_such_chart"}},
])


@pytest.fixture
def users(make_user, administrator):
    made = {key: make_user(f"{key}@example.com", roles=roles) for key, roles in CALLERS.items() if roles is not None}
    # `accounts/0002` gives the account the System Manager group; without it, only the name
    # lets it in (PE-60; Codex R-69 F1).
    administrator.groups.clear()
    administrator.clear_roles_cache()
    made["administrator"] = administrator
    return made


def _error_body(response):
    body = response.json()
    body["_server_messages"] = [json.loads(item) for item in json.loads(body["_server_messages"])]
    return body


# --- reset-to-default/ ---------------------------------------------------------------------


@pytest.mark.parametrize("caller", list(CALLERS))
def test_reset_for_each_caller(users, api_as, caller):
    """System Manager and Administrator put the default layout back and get it as a string;
    everyone else, Sales Manager included, 403 and the layout stays."""
    CRMDashboard.objects.filter(pk=MANAGER_DASHBOARD).update(layout=TWO_TILES)
    response = api_as(users[caller]).post(RESET, {}, format="json")
    stored = CRMDashboard.objects.get(pk=MANAGER_DASHBOARD)
    if caller in RESETTERS:
        assert response.status_code == 200, response.content[:300]
        assert response.json() == {"message": DEFAULT_DASHBOARD_LAYOUT_JSON}
        assert stored.layout == DEFAULT_DASHBOARD_LAYOUT_JSON
        assert stored.modified_by_id == users[caller].pk
    else:
        assert response.status_code == 403, response.content[:300]
        assert _error_body(response) == FORBIDDEN
        assert stored.layout == TWO_TILES


def test_reset_writes_the_row_when_it_is_missing(users, api_as):
    CRMDashboard.objects.all().delete()
    response = api_as(users["sysmgr"]).post(RESET, {}, format="json")
    assert response.status_code == 200, response.content[:300]
    row = CRMDashboard.objects.get(pk=MANAGER_DASHBOARD)
    assert (row.title, row.layout, row.owner_id) == (MANAGER_DASHBOARD, DEFAULT_DASHBOARD_LAYOUT_JSON, users["sysmgr"].pk)


def test_reset_is_post_only_and_signed_in(users, api, api_as):
    assert api_as(users["sysmgr"]).get(RESET).status_code == 405
    assert api.post(RESET, {}, format="json").status_code == 401


def test_reset_to_default_is_system_manager_only(auth_api):
    """`test_phase3_endpoints.py:1171`."""
    response = auth_api.post(RESET, {}, format="json")
    assert response.status_code == 403


# --- dashboard/ ----------------------------------------------------------------------------


@pytest.mark.parametrize("caller", list(CALLERS))
def test_the_dashboard_for_each_caller(users, api_as, caller):
    response = api_as(users[caller]).get(DASHBOARD)
    if caller in READERS:
        assert response.status_code == 200, response.content[:300]
        tiles = response.json()["message"]
        assert [tile["name"] for tile in tiles] == [tile["name"] for tile in DEFAULT_DASHBOARD_LAYOUT]
    else:
        assert response.status_code == 403, response.content[:300]
        assert _error_body(response) == FORBIDDEN


def test_the_dashboard_follows_the_saved_layout(users, api_as):
    """`10` 1.10-1.12: the stored tiles, in order, each with its stored keys; an unknown
    chart's tile has `data: null` and the page still answers."""
    CRMDashboard.objects.filter(pk=MANAGER_DASHBOARD).update(layout=TWO_TILES)
    response = api_as(users["sales_manager"]).get(DASHBOARD, {"from_date": "2026-11-01", "to_date": "2026-11-30"})
    assert response.status_code == 200, response.content[:300]
    tiles = response.json()["message"]
    stored = json.loads(TWO_TILES)
    assert [{k: v for k, v in tile.items() if k != "data"} for tile in tiles] == stored
    assert tiles[0]["data"] == {
        "title": "Total leads", "tooltip": "Total number of leads", "value": 0, "delta": 0, "deltaSuffix": "%",
    }
    assert tiles[1]["data"] is None


def test_the_dashboard_writes_the_row_when_it_is_missing(users, api_as):
    """`create_default_manager_dashboard()` from `get_dashboard`: the row, saved as the caller."""
    CRMDashboard.objects.all().delete()
    response = api_as(users["sales_user"]).get(DASHBOARD)
    assert response.status_code == 200, response.content[:300]
    assert len(response.json()["message"]) == 17
    row = CRMDashboard.objects.get(pk=MANAGER_DASHBOARD)
    assert (row.layout, row.owner_id) == (DEFAULT_DASHBOARD_LAYOUT_JSON, users["sales_user"].pk)


def test_the_dashboard_refuses_a_bad_date_after_the_role(users, api_as):
    refused = api_as(users["norole"]).get(DASHBOARD, {"from_date": "yesterday"})
    assert refused.status_code == 403
    bad = api_as(users["sales_user"]).get(DASHBOARD, {"from_date": "yesterday"})
    assert bad.status_code == 417, bad.content[:300]
    assert bad.json()["message"] == "<strong>yesterday</strong> is not a valid date string."


def test_the_dashboard_is_get_only_and_signed_in(users, api, api_as):
    assert api_as(users["sales_user"]).post(DASHBOARD, {}, format="json").status_code == 405
    assert api.get(DASHBOARD).status_code == 401


# --- ported: the route and signature rows (`test_phase3_endpoints.py:188-190`, `:283-290`) -------


@pytest.mark.parametrize(
    "url,inputs",
    [
        (DASHBOARD, {"from_date": "2026-11-01", "to_date": "2026-11-30", "user": "sales_user@example.com"}),
        (
            "/api/v1/dashboard/charts/total_leads/",
            {"type": "number", "from_date": "2026-11-01", "to_date": "2026-11-30", "user": "sales_user@example.com"},
        ),
    ],
)
def test_the_reads_take_the_old_inputs(users, api_as, url, inputs):
    """Every input the old signature named is read: a bad value in each date is refused."""
    client = api_as(users["sales_manager"])
    assert client.get(url, inputs).status_code == 200
    for key in ("from_date", "to_date"):
        response = client.get(url, {**inputs, key: "yesterday"})
        assert response.status_code == 417, (key, response.content[:300])


def test_the_three_routes_exist(users, api_as):
    client = api_as(users["sysmgr"])
    assert client.get(DASHBOARD).status_code == 200
    assert client.get("/api/v1/dashboard/charts/total_leads/").status_code == 200
    assert client.post(RESET, {}, format="json").status_code == 200
