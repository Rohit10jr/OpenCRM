"""Ports of the old seed command tests for FOUNDATION's development data."""

import io

import pytest
from django.contrib.auth.models import Group
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import override_settings

from accounts.models import User
from accounts.roles import SEEDED_ROLES

pytestmark = pytest.mark.django_db

PASSWORDS = {
    "ADMIN_PWD": "admin-dev-pass",
    "SALES_PWD": "sales-dev-pass",
    "MANAGER_PWD": "manager-dev-pass",
    "SALES2_PWD": "sales-two-dev-pass",
}

EXPECTED_USERS = {
    "Administrator": ("admin-dev-pass", {"Administrator", "System Manager"}),
    "ada@example.com": ("sales-dev-pass", {"Sales User"}),
    "grace@example.com": ("manager-dev-pass", {"Sales Manager"}),
    "alan@example.com": ("sales-two-dev-pass", {"Sales User"}),
}


def _suite_user_rows():
    rows = []
    for account in User.objects.filter(name__in=EXPECTED_USERS).order_by("name"):
        fields = {
            field.name: getattr(account, field.name)
            for field in account._meta.concrete_fields
        }
        roles = tuple(account.groups.order_by("name").values_list("name", flat=True))
        rows.append((fields, roles))
    return rows


@pytest.fixture(autouse=True)
def _dev_data_allowed(settings):
    """The test settings leave the flag off (A-48 group 5 item 7); these tests run the
    commands, so they turn it on. A refusal test's override_settings(False) still wins."""
    settings.DEV_DATA_ALLOWED = True


@pytest.fixture
def passwords(monkeypatch):
    for variable, value in PASSWORDS.items():
        monkeypatch.setenv(variable, value)


@pytest.mark.parametrize("command", ("seed_dev_data", "clear_dev_data"))
@override_settings(DEV_DATA_ALLOWED=False)
def test_dev_data_commands_refuse_without_opt_in_and_change_nothing(
    command, make_user, passwords
):
    for name in ("ada@example.com", "grace@example.com", "alan@example.com"):
        make_user(name, first_name="Must remain", roles=["Sales User"])
    administrator = User.objects.get(name="Administrator")
    administrator.set_password("must-remain")
    administrator.enabled = False
    administrator.save()
    before_count = User.objects.count()
    before_rows = _suite_user_rows()

    with pytest.raises(
        CommandError,
        match=rf"{command} refuses to run: DEV_DATA_ALLOWED is not set",
    ):
        call_command(command)

    assert User.objects.count() == before_count
    assert _suite_user_rows() == before_rows


def test_seed_creates_the_four_users_with_passwords_and_roles(passwords):
    output = io.StringIO()

    call_command("seed_dev_data", stdout=output)

    for name, (password, roles) in EXPECTED_USERS.items():
        account = User.objects.get(name=name)
        assert account.check_password(password)
        assert set(account.groups.values_list("name", flat=True)) == roles
    assert "users: 3 created, 4 reset" in output.getvalue()
    assert "3 row(s) created" in output.getvalue()


def test_seed_refuses_before_writing_when_a_password_is_missing(
    passwords, monkeypatch
):
    monkeypatch.delenv("MANAGER_PWD")

    with pytest.raises(CommandError, match="MANAGER_PWD") as error:
        call_command("seed_dev_data")

    assert PASSWORDS["MANAGER_PWD"] not in str(error.value)
    assert not User.objects.filter(name="ada@example.com").exists()
    assert not User.objects.get(name="Administrator").has_usable_password()


def test_running_seed_twice_creates_nothing_and_restores_all_users(passwords):
    call_command("seed_dev_data", stdout=io.StringIO())
    unexpected_role = Group.objects.get(name="Sales Manager")
    for name in EXPECTED_USERS:
        account = User.objects.get(name=name)
        account.set_password("changed-by-http-suite")
        account.enabled = False
        account.save(update_fields=("password", "enabled", "modified"))
        account.groups.set([unexpected_role])
    output = io.StringIO()

    call_command("seed_dev_data", stdout=output)

    for name, (password, roles) in EXPECTED_USERS.items():
        account = User.objects.get(name=name)
        assert account.enabled is True
        assert account.check_password(password)
        assert set(account.groups.values_list("name", flat=True)) == roles
    assert "users: 0 created, 4 reset" in output.getvalue()
    assert "0 row(s) created" in output.getvalue()


def test_seed_runs_each_step_as_administrator(passwords, monkeypatch):
    actors = []
    from core.dev_data import DevDataStep
    from core.management.commands import seed_dev_data

    def tracked_seed(user, force):
        actors.append(user)
        return 0

    monkeypatch.setattr(
        seed_dev_data,
        "STEPS",
        (DevDataStep("tracked", tracked_seed, lambda user, force: 0),),
    )

    call_command("seed_dev_data", stdout=io.StringIO())

    assert len(actors) == 1
    assert actors[0].name == "Administrator"


def test_clear_removes_only_the_three_non_builtin_seed_users(passwords, make_user):
    call_command("seed_dev_data", stdout=io.StringIO())
    handmade = make_user("handmade@example.com", roles=["Sales User"])
    role_names = set(Group.objects.values_list("name", flat=True))
    output = io.StringIO()

    call_command("clear_dev_data", stdout=output)

    assert not User.objects.filter(
        name__in=("ada@example.com", "grace@example.com", "alan@example.com")
    ).exists()
    assert User.objects.filter(name="Administrator").exists()
    assert User.objects.filter(name="Guest").exists()
    assert User.objects.filter(name=handmade.name).exists()
    assert User.objects.get(name="Administrator").check_password("admin-dev-pass")
    assert set(Group.objects.values_list("name", flat=True)) == role_names
    assert set(SEEDED_ROLES) <= role_names
    assert "users: 3" in output.getvalue()
    assert "3 row(s) removed" in output.getvalue()


def test_demo_is_accepted_and_reports_that_it_adds_nothing_yet(passwords):
    output = io.StringIO()

    call_command("seed_dev_data", demo=True, stdout=output)

    assert "Demo records are not available yet." in output.getvalue()


# --- ACCOUNTS milestone 3: the flag comes from the database's .env (DECISIONS 9) ----------

FLAG_PROBE = (
    "import os; os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings.local'); "
    "import django; from django.conf import settings; "
    "print(f'FLAG:{settings.DEV_DATA_ALLOWED}')"
)


def test_the_test_settings_keep_the_flag_off_whatever_the_environment_says():
    """A-90 item 14 (Codex R-14): an inherited `DEV_DATA_ALLOWED=True` does not reach the
    test settings."""
    import os
    import subprocess
    import sys
    from pathlib import Path

    probe = FLAG_PROBE.replace("config.settings.local", "config.settings.test")
    env = dict(os.environ, DEV_DATA_ALLOWED="True", DJANGO_SETTINGS_MODULE="config.settings.test")
    result = subprocess.run(
        [sys.executable, "-c", probe],
        cwd=Path(__file__).resolve().parents[1],
        env=env,
        capture_output=True,
        text=True,
        timeout=120,
    )
    assert result.returncode == 0, result.stderr
    assert "FLAG:False" in result.stdout


@pytest.mark.parametrize("value,expected", [("False", "FLAG:False"), ("True", "FLAG:True")])
def test_the_local_settings_take_the_flag_from_the_environment(value, expected):
    """No settings module turns it on any more: the environment (the database's .env)
    decides. The explicit value overrides whatever the developer's .env says."""
    import os
    import subprocess
    import sys
    from pathlib import Path

    env = dict(
        os.environ,
        DEV_DATA_ALLOWED=value,
        DJANGO_SETTINGS_MODULE="config.settings.local",
    )
    result = subprocess.run(
        [sys.executable, "-c", FLAG_PROBE],
        cwd=Path(__file__).resolve().parents[1],
        env=env,
        capture_output=True,
        text=True,
        timeout=180,
    )
    assert result.returncode == 0, result.stderr[-2000:]
    assert expected in result.stdout.splitlines()


def test_the_test_settings_leave_it_off():
    """Owner, A-48 group 5 item 7 (was "keep it on for the scratch database"): the test
    settings keep the flag off; since A-90 item 14 they set it False explicitly."""
    from config.settings import test as test_settings

    assert not getattr(test_settings, "DEV_DATA_ALLOWED", False)


@pytest.mark.parametrize("command", ("seed_dev_data", "clear_dev_data"))
def test_the_commands_refuse_under_the_plain_test_settings(settings, command):
    """No module turns it on behind the tests' back: with the settings' own value, the
    commands refuse with their sentence."""
    from config.settings import test as test_settings

    settings.DEV_DATA_ALLOWED = getattr(test_settings, "DEV_DATA_ALLOWED", False)
    with pytest.raises(CommandError, match=rf"{command} refuses to run: DEV_DATA_ALLOWED is not set"):
        call_command(command, stdout=io.StringIO())


# --- ACCOUNTS milestone 3: clear deletes only what the seed created (DECISIONS 9) -------


def test_clear_deletes_only_the_accounts_the_seed_created(make_user, passwords):
    from core.models import DevDataRecord

    pre_existing = make_user("ada@example.com", first_name="Real Ada")

    call_command("seed_dev_data", stdout=io.StringIO())
    recorded = set(
        DevDataRecord.objects.filter(step="users").values_list("object_pk", flat=True)
    )
    assert recorded == {"grace@example.com", "alan@example.com"}

    call_command("clear_dev_data", stdout=io.StringIO())

    assert User.objects.filter(pk=pre_existing.pk).exists(), "never created by the seed"
    assert not User.objects.filter(pk__in=["grace@example.com", "alan@example.com"]).exists()
    assert User.objects.filter(pk="Administrator").exists()
    assert not DevDataRecord.objects.exists()


def test_a_second_seed_keeps_the_first_seeds_record(passwords):
    from core.models import DevDataRecord

    call_command("seed_dev_data", stdout=io.StringIO())
    call_command("seed_dev_data", stdout=io.StringIO())

    assert DevDataRecord.objects.filter(step="users").count() == 3
    call_command("clear_dev_data", stdout=io.StringIO())
    assert not User.objects.filter(
        pk__in=["ada@example.com", "grace@example.com", "alan@example.com"]
    ).exists()


def test_a_stale_record_never_deletes_a_hand_made_row(make_user, passwords):
    """A-26: the seeded grace is deleted by hand and a new one made under the same name;
    clear leaves the new one and forgets the record."""
    from core.models import DevDataRecord

    call_command("seed_dev_data", stdout=io.StringIO())
    User.objects.filter(pk="grace@example.com").delete()
    make_user("grace@example.com", first_name="Real Grace")

    call_command("clear_dev_data", stdout=io.StringIO())

    assert User.objects.filter(pk="grace@example.com", first_name="Real Grace").exists()
    assert not User.objects.filter(pk__in=["ada@example.com", "alan@example.com"]).exists()
    assert not DevDataRecord.objects.exists()
