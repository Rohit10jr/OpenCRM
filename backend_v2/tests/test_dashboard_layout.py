"""The dashboard's tile list is what the frontend renders: docs/FINDINGS.md 41 (specs/DASHBOARD.md
§6; ported from `backend/tests/test_dashboard_layout.py`).

`DashboardGrid.vue` places each tile by its `layout` (x, y, w, h, i) and `DashboardItem.vue`
draws only `number_chart`, `axis_chart`, `donut_chart` and `spacer`.

Ported in dash-1: `:49`, `:57`, `:85` (the migration is `dashboard/0002`, which keeps its own
copy); in dash-6 `:65` and `:70` (`GET /api/v1/dashboard/` for the old `get_dashboard`). `:111`, `:117` and
`:123` are not ported: they test the old `0009` repair of a layout written before it, and v2 has
no migration history that wrote the old default (A-156).
"""

import importlib

import pytest
from django.db import connection
from django.db.migrations.loader import MigrationLoader

from dashboard.charts import CHART_BUILDERS
from dashboard.layout import DEFAULT_DASHBOARD_LAYOUT, DEFAULT_DASHBOARD_LAYOUT_JSON, MANAGER_DASHBOARD
from dashboard.models import CRMDashboard
from tests.upstream_source import CRM_DOCTYPE_DIR

RENDERED_TYPES = {"number_chart", "axis_chart", "donut_chart", "spacer"}

UPSTREAM = CRM_DOCTYPE_DIR / "crm_dashboard" / "crm_dashboard.py"


def _migration():
    return importlib.import_module("dashboard.migrations.0002_manager_dashboard")


# --- the default ------------------------------------------------------------------------


def test_the_default_is_upstreams_verbatim():
    """The string is copied from `default_manager_dashboard_layout`; when the upstream
    checkout is beside this repo, hold it to that."""
    if not UPSTREAM.exists():
        pytest.skip("upstream checkout not present")
    assert DEFAULT_DASHBOARD_LAYOUT_JSON in UPSTREAM.read_text(encoding="utf-8")


def test_every_default_tile_has_a_grid_position_and_a_type_the_frontend_draws():
    assert len(DEFAULT_DASHBOARD_LAYOUT) == 17
    for tile in DEFAULT_DASHBOARD_LAYOUT:
        assert set(tile["layout"]) == {"x", "y", "w", "h", "i"}, tile["name"]
        assert tile["layout"]["i"] == tile["name"]
        assert tile["type"] in RENDERED_TYPES, tile["name"]


def test_every_default_tile_but_the_spacer_has_a_builder():
    names = {tile["name"] for tile in DEFAULT_DASHBOARD_LAYOUT}
    assert names - set(CHART_BUILDERS) == {"spacer"}


@pytest.mark.django_db
def test_get_dashboard_places_and_fills_every_tile_but_the_spacer(auth_api):
    response = auth_api.get("/api/v1/dashboard/")
    assert response.status_code == 200, response.content
    tiles = response.json()["message"]
    assert [tile["name"] for tile in tiles] == [tile["name"] for tile in DEFAULT_DASHBOARD_LAYOUT]
    for tile in tiles:
        assert tile["layout"]["i"] == tile["name"]
        if tile["name"] == "spacer":
            assert tile["data"] is None
        else:
            assert tile["data"] is not None, tile["name"]
    # The row holds upstream's string, byte for byte.
    assert CRMDashboard.objects.get(pk=MANAGER_DASHBOARD).layout == DEFAULT_DASHBOARD_LAYOUT_JSON


def test_the_migration_carries_the_same_default():
    """The migration keeps its own copy so it stays what it was when it ran; today the
    two agree, and a later change to one is a decision, not an accident."""
    assert _migration().DEFAULT_LAYOUT_JSON == DEFAULT_DASHBOARD_LAYOUT_JSON
    assert _migration().MANAGER_DASHBOARD == MANAGER_DASHBOARD


# --- the row the migration wrote (new: the old row was written lazily) -------------------


@pytest.mark.django_db
def test_a_migrated_database_holds_the_manager_dashboard():
    row = CRMDashboard.objects.get(pk=MANAGER_DASHBOARD)
    assert row.title == MANAGER_DASHBOARD
    assert row.layout == DEFAULT_DASHBOARD_LAYOUT_JSON
    assert row.user_id is None and row.private is False
    assert row.owner_id == row.modified_by_id == "Administrator"
    assert CRMDashboard.objects.count() == 1


@pytest.mark.django_db
def test_the_migration_on_its_own_apps_writes_the_row_when_missing_and_keeps_an_edited_one():
    apps = MigrationLoader(connection).project_state(("dashboard", "0002_manager_dashboard")).apps
    CRMDashboard.objects.filter(pk=MANAGER_DASHBOARD).update(layout="[]")
    _migration().write_manager_dashboard(apps, None)
    assert CRMDashboard.objects.get(pk=MANAGER_DASHBOARD).layout == "[]"

    CRMDashboard.objects.all().delete()
    _migration().write_manager_dashboard(apps, None)
    row = CRMDashboard.objects.get(pk=MANAGER_DASHBOARD)
    assert (row.title, row.layout, row.user_id, row.private) == (
        MANAGER_DASHBOARD, DEFAULT_DASHBOARD_LAYOUT_JSON, None, False,
    )
    assert row.owner_id == row.modified_by_id == "Administrator"
    assert row.creation == row.modified
    assert (row.idx, row.docstatus) == (0, 0)
    assert (row._assign, row._liked_by, row._comments, row._user_tags) == ([], [], [], "")


# --- the model (Codex R-69 F3) ------------------------------------------------------------


@pytest.mark.django_db
def test_a_dashboard_goes_with_its_user(make_user, administrator):
    """`user` is CASCADE, as the old model (`models/metadata.py:146-161`)."""
    owner = make_user("board-owner@example.com")
    CRMDashboard(title="zz-mine", user=owner).save(user=administrator)
    owner.delete()
    assert not CRMDashboard.objects.filter(pk="zz-mine").exists()
    assert CRMDashboard.objects.filter(pk=MANAGER_DASHBOARD).exists()


@pytest.mark.django_db
def test_user_and_private_are_not_validated(administrator):
    """`mandatory_depends_on` on `user` is metadata only (`doctype_meta.json:258-263`): a
    private dashboard with no user saves, as in `backend/`."""
    CRMDashboard(title="zz-private", private=True).save(user=administrator)
    row = CRMDashboard.objects.get(pk="zz-private")
    assert (row.user_id, row.private, row.layout) == (None, True, "[]")


def test_the_migration_reverses_as_a_no_op():
    from django.db import migrations

    (operation,) = _migration().Migration.operations
    assert operation.reverse_code is migrations.RunPython.noop
