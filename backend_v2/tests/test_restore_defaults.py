"""`restore_defaults` (specs/CONFIGURATION.md §10.3, §10.6 "Restore plain" and
"Restore --force"; owner, temp A-61 item 1, A-62 item 1). New: the old backend's
`seed_defaults` has no ported test of these.
"""

import io

import pytest
from django.core.management import CommandError, call_command
from django.test import override_settings

from configuration import restore
from configuration.models import (
    Country,
    CRMDropdownItem,
    CRMFieldsLayout,
    CRMFormScript,
    CRMGlobalSettings,
    Currency,
    FCRMSettings,
    Language,
    SystemSettings,
)
from contacts.models import CRMIndustry, Gender, Salutation
from dashboard.layout import DEFAULT_DASHBOARD_LAYOUT_JSON, MANAGER_DASHBOARD
from dashboard.models import CRMDashboard
from integrations.models import CRMExotelSettings, CRMTwilioSettings

pytestmark = pytest.mark.django_db

KEYS = [
    "fields_layouts",
    "quick_filters",
    "form_scripts",
    "countries",
    "currencies",
    "languages",
    "system_settings",
    "fcrm_settings",
    "dropdown_items",
    "salutations",
    "genders",
    "industries",
    "dashboard",
    "telephony_settings",
]


def run(*args):
    out = io.StringIO()
    call_command("restore_defaults", *args, stdout=out)
    lines = out.getvalue().strip().splitlines()
    counts = dict(line.split(": ") for line in lines[:-1])
    return {k: int(v) for k, v in counts.items()}, lines[-1]


def test_a_migrated_database_needs_nothing():
    counts, total = run()
    assert list(counts) == KEYS
    assert set(counts.values()) == {0}
    assert total == "0 row(s) written"


@pytest.mark.parametrize(
    "key,remove",
    [
        ("fields_layouts", lambda: CRMFieldsLayout.objects.filter(pk="CRM Deal-Side Panel").delete()),
        ("quick_filters", lambda: CRMGlobalSettings.objects.filter(dt="CRM Task", type="Quick Filters").delete()),
        ("form_scripts", lambda: CRMFormScript.objects.filter(pk="Forecasting Script").delete()),
        ("countries", lambda: Country.objects.filter(pk="India").delete()),
        ("currencies", lambda: Currency.objects.filter(pk="XAF").delete()),
        ("languages", lambda: Language.objects.filter(pk="fr").delete()),
        ("salutations", lambda: Salutation.objects.filter(pk="Prof").delete()),
        ("genders", lambda: Gender.objects.filter(pk="Other").delete()),
        ("industries", lambda: CRMIndustry.objects.filter(pk="Banking").delete()),
        ("dashboard", lambda: CRMDashboard.objects.filter(pk=MANAGER_DASHBOARD).delete()),
    ],
)
def test_a_deleted_default_comes_back_and_a_second_run_writes_nothing(key, remove):
    remove()
    counts, total = run()
    assert counts[key] == 1
    assert sum(counts.values()) == 1
    assert total == "1 row(s) written"
    again, _ = run()
    assert set(again.values()) == {0}


def test_a_missing_fcrm_settings_row_comes_back_with_its_six_items():
    FCRMSettings.objects.all().delete()
    counts, _ = run()
    assert counts["fcrm_settings"] == 1
    assert counts["dropdown_items"] == 6
    assert CRMDropdownItem.objects.count() == 6


def test_a_missing_system_settings_row_comes_back():
    SystemSettings.objects.all().delete()
    counts, _ = run()
    assert counts["system_settings"] == 1
    assert SystemSettings.objects.filter(pk="System Settings").exists()


def test_a_missing_telephony_settings_row_comes_back_and_the_other_is_left():
    CRMExotelSettings.objects.all().delete()
    CRMTwilioSettings.objects.update(account_sid="ACkept")
    counts, _ = run("--force")
    assert counts["telephony_settings"] == 1
    assert CRMExotelSettings.objects.get().pk == "CRM Exotel Settings"
    assert CRMTwilioSettings.objects.get().account_sid == "ACkept"


def test_an_edited_default_stays_edited():
    CRMFieldsLayout.objects.filter(pk="CRM Lead-Quick Entry").update(layout="[]")
    CRMGlobalSettings.objects.filter(dt="CRM Lead", type="Quick Filters").update(json=["status"])
    CRMFormScript.objects.filter(pk="Forecasting Script").update(script="mine()")
    run()
    assert CRMFieldsLayout.objects.get(pk="CRM Lead-Quick Entry").layout == "[]"
    assert CRMGlobalSettings.objects.get(dt="CRM Lead", type="Quick Filters").json == ["status"]
    assert CRMFormScript.objects.get(pk="Forecasting Script").script == "mine()"


def test_a_drifted_product_script_is_resynced_and_nothing_else_of_it():
    """Owner, temp A-62 item 1: as upstream's crm_products.py:90-105."""
    name = restore.product_script_name("CRM Deal")
    CRMFormScript.objects.filter(pk=name).update(script="changed()", enabled=False)
    counts, _ = run()
    assert counts["form_scripts"] == 1
    script = CRMFormScript.objects.get(pk=name)
    assert script.script == restore.product_details_script("CRM Deal")
    assert script.enabled is False


def test_a_renamed_standard_script_is_added_again_and_the_renamed_one_kept(administrator):
    name = restore.product_script_name("CRM Lead")
    from core.rename import rename_document

    rename_document(CRMFormScript, name, "My Lead Script")
    counts, _ = run()
    assert counts["form_scripts"] == 1
    assert CRMFormScript.objects.filter(pk=name).exists()
    assert CRMFormScript.objects.filter(pk="My Lead Script").exists()


def test_a_restored_default_layout_takes_over_from_a_renamed_one(administrator):
    """DECISIONS 72 (A-90 item 15, Codex R-14): after a rename to a name that sorts
    first, then a restore, the layout calls read the shipped row again (PE-33)."""
    from core.rename import rename_document

    rename_document(CRMFieldsLayout, "CRM Lead-Quick Entry", "AAA Lead Layout")
    assert CRMFieldsLayout.row_for("CRM Lead", "Quick Entry").pk == "AAA Lead Layout"
    run()
    assert CRMFieldsLayout.objects.filter(pk="AAA Lead Layout").exists(), "the renamed one is kept"
    assert CRMFieldsLayout.row_for("CRM Lead", "Quick Entry").pk == "CRM Lead-Quick Entry"


def test_an_administrators_own_rows_are_untouched(administrator):
    CRMFieldsLayout(dt="CRM Task", type="Side Panel", layout="[]").save(user=administrator)
    CRMIndustry(industry="Handmade").save(user=administrator)
    run("--force")
    assert CRMFieldsLayout.objects.get(pk="CRM Task-Side Panel").layout == "[]"
    assert CRMIndustry.objects.filter(pk="Handmade").exists()


def test_force_rewrites_an_edited_default_layout_owned_by_administrator(make_user):
    other = make_user("editor@example.com")
    CRMFieldsLayout.objects.filter(pk="CRM Lead-Quick Entry").update(layout="[]", owner=other)
    counts, total = run("--force")
    assert counts["fields_layouts"] == 14
    assert counts["dashboard"] == 1
    row = CRMFieldsLayout.objects.get(pk="CRM Lead-Quick Entry")
    assert row.layout != "[]"
    assert row.owner_id == "Administrator"
    assert total == "15 row(s) written"


def _dashboard_fields(row):
    return {
        field.attname: getattr(row, field.attname)
        for field in CRMDashboard._meta.concrete_fields
    }


def test_a_deleted_manager_dashboard_comes_back_whole():
    """Codex R-69 F2: the row the writer puts back, every column (old
    `create_default_manager_dashboard`, `backend/crm_app/api/dashboard.py:802-816`)."""
    CRMDashboard.objects.filter(pk=MANAGER_DASHBOARD).delete()
    counts, _ = run()
    assert counts["dashboard"] == 1
    row = CRMDashboard.objects.get(pk=MANAGER_DASHBOARD)
    fields = _dashboard_fields(row)
    assert fields.pop("creation") == fields.pop("modified")
    assert fields == {
        "name": MANAGER_DASHBOARD,
        "title": MANAGER_DASHBOARD,
        "layout": DEFAULT_DASHBOARD_LAYOUT_JSON,
        "user_id": None,
        "private": False,
        "owner_id": "Administrator",
        "modified_by_id": "Administrator",
        "idx": 0,
        "docstatus": 0,
        "_assign": [],
        "_liked_by": [],
        "_comments": [],
        "_user_tags": "",
    }


def test_force_rewrites_the_manager_dashboards_layout_in_place(make_user):
    """As the old `create_default_manager_dashboard(force=True)` (`backend/crm_app/api/
    dashboard.py:813-815`; ported seed test `test_seed_defaults.py:192-200`): only `layout`
    goes back, with the save's stamps; the owner, title, `user` and `private` stay. A plain
    run leaves an edited layout (Codex R-69 F3)."""
    other = make_user("editor@example.com")
    CRMDashboard.objects.filter(pk=MANAGER_DASHBOARD).update(layout="[]", owner=other, user=other, private=True)
    counts, _ = run()
    assert counts["dashboard"] == 0
    before = _dashboard_fields(CRMDashboard.objects.get(pk=MANAGER_DASHBOARD))
    assert before["layout"] == "[]"
    counts, _ = run("--force")
    assert counts["dashboard"] == 1
    after = _dashboard_fields(CRMDashboard.objects.get(pk=MANAGER_DASHBOARD))
    assert after["layout"] == DEFAULT_DASHBOARD_LAYOUT_JSON
    assert after["modified"] > before["modified"]
    assert after["modified_by_id"] == "Administrator"
    for key in ("layout", "modified", "modified_by_id"):
        before.pop(key), after.pop(key)
    assert after == before
    assert (after["owner_id"], after["user_id"], after["private"]) == (other.pk, other.pk, True)


def test_force_leaves_an_edited_quick_filter():
    CRMGlobalSettings.objects.filter(dt="CRM Lead", type="Quick Filters").update(json=["status"])
    run("--force")
    assert CRMGlobalSettings.objects.get(dt="CRM Lead", type="Quick Filters").json == ["status"]


@override_settings(DEV_DATA_ALLOWED=False)
def test_it_runs_without_dev_data_allowed():
    Salutation.objects.filter(pk="Prof").delete()
    counts, _ = run()
    assert counts["salutations"] == 1


def test_a_failing_writer_rolls_everything_back(monkeypatch):
    from core import defaults

    def fail(user, force):
        raise RuntimeError("forced")

    Salutation.objects.filter(pk="Prof").delete()
    CRMIndustry.objects.filter(pk="Banking").delete()
    restorers = list(defaults.RESTORERS)
    restorers.insert(len(restorers) - 2, ("broken", fail))  # after genders, before industries
    monkeypatch.setattr(
        "core.management.commands.restore_defaults.RESTORERS", tuple(restorers)
    )
    with pytest.raises(CommandError):
        call_command("restore_defaults", stdout=io.StringIO())
    assert not Salutation.objects.filter(pk="Prof").exists()
    assert not CRMIndustry.objects.filter(pk="Banking").exists()
