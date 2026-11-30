"""SLA's engine: which agreement applies, and the deadlines it writes (specs/SLA.md §3-§6,
milestone 2).

Ported from `backend/tests/test_sla_timing.py` (7 of 8 functions, 17 of 18 cases) and
`backend/tests/test_sla_selection.py:63-180`, `:207-223` (REBUILD_PLAN S14); expected answers
unchanged. **One fixture change** (§8 Q2): CRM Lead does not exist until SALES, so the
records are the `tests_support` stand-in (`Foundation SLA Record`), agreements apply to its
doctype, and each record is given the `Open` communication status Lead's own default would
set. `crm_app.sla` becomes `sla.engine`; `objects.create` becomes `save(user=...)`. SALES
points these at Lead and Deal and adds `test_sla_timing.py:233`, `test_sla_selection.py:89`,
`:96`.
"""

import ast
import json
from datetime import date, datetime, time, timedelta
from pathlib import Path
from unittest.mock import patch
from zoneinfo import ZoneInfo

import pytest
from django.db import IntegrityError
from django.utils import timezone

from config.settings import base as base_settings
from core.models import BaseDocument
from sla.engine import SLAEngine
from sla.models import (
    CRMCommunicationStatus,
    CRMHoliday,
    CRMHolidayList,
    CRMRollingResponseTime,
    CRMServiceDay,
    CRMServiceLevelAgreement,
    CRMServiceLevelPriority,
)
from tests_support.models import SLARecord

pytestmark = pytest.mark.django_db

IST = ZoneInfo("Asia/Kolkata")
UTC = ZoneInfo("UTC")
RECORD = SLARecord.DOCTYPE
NOW = "sla.engine.timezone.now"


def aware_local(year, month, day, hour=0, minute=0, second=0, microsecond=0):
    return datetime(year, month, day, hour, minute, second, microsecond, tzinfo=IST).astimezone(UTC)


def _record(administrator, **values):
    values.setdefault("communication_status_id", "Open")
    record = SLARecord(**values)
    record.save(user=administrator)
    return record


# --- timing (`test_sla_timing.py`) -----------------------------------------------------------


@pytest.fixture
def kolkata_time_zone(settings):
    settings.TIME_ZONE = "Asia/Kolkata"


@pytest.fixture
def sla_setup(kolkata_time_zone, administrator):
    open_status = CRMCommunicationStatus.objects.get(pk="Open")
    replied = CRMCommunicationStatus.objects.get(pk="Replied")
    holiday_list = CRMHolidayList(
        holiday_list_name="India Holidays", from_date=date(2026, 1, 1), to_date=date(2026, 12, 31)
    )
    holiday_list.save(user=administrator)
    CRMHoliday(
        parent_holiday_list=holiday_list, date=date(2026, 10, 15), description="Holiday"
    ).save(user=administrator)

    def make_sla(*, rolling=False):
        sla = CRMServiceLevelAgreement(
            sla_name=f"Record SLA{' rolling' if rolling else ''}",
            apply_on=RECORD,
            enabled=True,
            default=True,
            holiday_list=holiday_list,
            rolling_responses=rolling,
        )
        sla.save(user=administrator)
        CRMServiceLevelPriority(
            parent_sla=sla, priority=open_status, default_priority=True, first_response_time=3600
        ).save(user=administrator)
        CRMServiceLevelPriority(
            parent_sla=sla, priority=replied, first_response_time=3600, idx=2
        ).save(user=administrator)
        for index, workday in enumerate(("Monday", "Tuesday", "Wednesday", "Thursday", "Friday"), start=1):
            CRMServiceDay(
                parent_sla=sla, workday=workday, start_time=time(9), end_time=time(17), idx=index
            ).save(user=administrator)
        return sla

    return {"open": open_status, "replied": replied, "make_sla": make_sla}


@pytest.mark.parametrize(
    ("created", "expected"),
    [
        ((2026, 10, 14, 10, 0), (2026, 10, 14, 11, 0)),
        ((2026, 10, 14, 8, 0), (2026, 10, 14, 10, 0)),
        ((2026, 10, 13, 18, 0), (2026, 10, 14, 10, 0)),
        ((2026, 10, 16, 18, 0), (2026, 10, 19, 10, 0)),
        # Upstream's skip-day quirk preserves 15:00 through the holiday/weekend.
        ((2026, 10, 15, 15, 0), (2026, 10, 16, 16, 0)),
        ((2026, 10, 17, 15, 0), (2026, 10, 19, 16, 0)),
    ],
)
def test_response_by_across_working_time_and_skip_day_quirk(sla_setup, administrator, created, expected):
    sla_setup["make_sla"]()
    now = aware_local(*created)
    with patch(NOW, return_value=now):
        record = _record(administrator)
    assert record.response_by == aware_local(*expected)
    assert record.sla_creation == now


def test_an_sla_with_no_working_hours_sets_no_deadline_instead_of_hanging(sla_setup, administrator):
    """UPSTREAM_BUGS.md 57: upstream's `calc_time` loops forever when no day has working
    time, hanging the save. Here it gives up and leaves `response_by` empty."""
    sla = sla_setup["make_sla"]()
    CRMServiceDay.objects.filter(parent_sla=sla).delete()
    with patch(NOW, return_value=aware_local(2026, 10, 14, 10, 0)):
        record = _record(administrator)
    assert record.sla_id == sla.pk
    assert record.response_by is None


def test_first_response_status_moves_from_due_to_failed_or_fulfilled(sla_setup, administrator):
    sla_setup["make_sla"]()
    with patch(NOW, return_value=aware_local(2026, 10, 14, 10)):
        due = _record(administrator)
        failed = _record(administrator)
        fulfilled = _record(administrator)
    assert due.sla_status == "First Response Due"

    with patch(NOW, return_value=aware_local(2026, 10, 14, 12)):
        failed.save(user=administrator)
    assert failed.sla_status == "Failed"

    replied_at = aware_local(2026, 10, 14, 10, 30)
    fulfilled.communication_status = sla_setup["replied"]
    with patch(NOW, return_value=replied_at):
        fulfilled.save(user=administrator)
    assert fulfilled.sla_status == "Fulfilled"
    assert fulfilled.first_responded_on == replied_at
    assert fulfilled.first_response_time == 1800


def test_rolling_responses_append_and_restart_the_deadline(sla_setup, administrator):
    sla_setup["make_sla"](rolling=True)
    with patch(NOW, return_value=aware_local(2026, 10, 14, 10)):
        record = _record(administrator)

    record.communication_status = sla_setup["replied"]
    with patch(NOW, return_value=aware_local(2026, 10, 14, 10, 30)):
        record.save(user=administrator)
    assert list(
        CRMRollingResponseTime.objects.filter(parent=record.pk).values_list("status", flat=True)
    ) == ["Fulfilled"]

    record.communication_status = sla_setup["open"]
    with patch(NOW, return_value=aware_local(2026, 10, 14, 11)):
        record.save(user=administrator)
    assert record.response_by == aware_local(2026, 10, 14, 12)
    assert record.sla_status == "Rolling Response Due"

    record.communication_status = sla_setup["replied"]
    with patch(NOW, return_value=aware_local(2026, 10, 14, 11, 45)):
        record.save(user=administrator)
    rows = list(CRMRollingResponseTime.objects.filter(parent=record.pk).order_by("idx"))
    assert [row.status for row in rows] == ["Fulfilled", "Fulfilled"]
    assert rows[1].response_time == 4500
    assert record.sla_status == "Fulfilled"


def upstream_elapsed_oracle(engine, start, end):
    current = start
    total = 0
    holidays = engine.get_holidays()
    workdays = engine.get_working_days()
    working_hours = engine.get_working_hours()
    while current < end:
        if (
            current.date() not in holidays
            and current.strftime("%A") in workdays
            and engine.is_working_time(current, working_hours)
        ):
            total += 1
        current += timedelta(seconds=1)
    return total


@pytest.mark.parametrize(
    ("start", "end"),
    [
        ((2026, 10, 14, 8, 0, 0, 0), (2026, 10, 14, 9, 0, 2, 0)),
        ((2026, 10, 14, 16, 59, 58, 0), (2026, 10, 14, 17, 0, 2, 0)),
        ((2026, 10, 14, 8, 59, 59, 500000), (2026, 10, 14, 9, 0, 2, 0)),
        ((2026, 10, 14, 16, 59, 59, 500000), (2026, 10, 14, 17, 0, 1, 0)),
        ((2026, 10, 14, 16, 0, 0, 0), (2026, 10, 16, 10, 0, 0, 0)),
        ((2026, 10, 16, 16, 0, 0, 250000), (2026, 10, 19, 10, 0, 1, 0)),
    ],
)
def test_interval_elapsed_time_equals_upstream_second_loop(sla_setup, start, end):
    engine = SLAEngine(sla_setup["make_sla"]())
    local_start = datetime(*start)
    local_end = datetime(*end)
    assert engine.calc_elapsed_time(
        local_start.replace(tzinfo=IST), local_end.replace(tzinfo=IST)
    ) == upstream_elapsed_oracle(engine, local_start, local_end)


def test_partial_save_does_not_run_the_sla_engine(sla_setup, administrator):
    sla_setup["make_sla"]()
    with patch(NOW, return_value=aware_local(2026, 10, 14, 10)):
        record = _record(administrator)
    original = record.response_by
    record.communication_status = sla_setup["replied"]
    record.save(user=administrator, update_fields=["communication_status"])
    assert record.response_by == original
    assert record.first_responded_on is None


def test_rolling_response_is_rolled_back_when_the_parent_save_fails(sla_setup, administrator):
    sla_setup["make_sla"](rolling=True)
    with patch(NOW, return_value=aware_local(2026, 10, 14, 10)):
        record = _record(administrator)
    record.communication_status = sla_setup["replied"]
    original_save = BaseDocument.save

    def fail_parent_save(instance, *args, **kwargs):
        if isinstance(instance, SLARecord):
            raise IntegrityError("parent write failed")
        return original_save(instance, *args, **kwargs)

    with (
        patch(NOW, return_value=aware_local(2026, 10, 14, 10, 30)),
        patch("core.models.BaseDocument.save", new=fail_parent_save),
        pytest.raises(IntegrityError),
    ):
        record.save(user=administrator)
    assert not CRMRollingResponseTime.objects.filter(parent=record.pk).exists()


# --- selection (`test_sla_selection.py`) -----------------------------------------------------


def _sla(name, administrator, *, priority=None, **values):
    values.setdefault("apply_on", RECORD)
    values.setdefault("enabled", True)
    sla = CRMServiceLevelAgreement(sla_name=name, **values)
    sla.save(user=administrator)
    if priority:
        CRMServiceLevelPriority(parent_sla=sla, priority=priority, first_response_time=3600).save(
            user=administrator
        )
        for index, workday in enumerate(
            ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"), start=1
        ):
            CRMServiceDay(
                parent_sla=sla, workday=workday, start_time=time.min, end_time=time(23, 59, 59), idx=index
            ).save(user=administrator)
    return sla


@pytest.fixture
def statuses():
    return {
        "open": CRMCommunicationStatus.objects.get(pk="Open"),
        "replied": CRMCommunicationStatus.objects.get(pk="Replied"),
    }


def test_time_zone_setting_is_read_through_the_environment_code_path():
    source = Path(base_settings.__file__).read_text(encoding="utf-8")
    assignment = next(
        node
        for node in ast.parse(source).body
        if isinstance(node, ast.Assign)
        and any(isinstance(target, ast.Name) and target.id == "TIME_ZONE" for target in node.targets)
    )
    calls = []

    def fake_env(name, *, default):
        calls.append((name, default))
        return "Asia/Kolkata"

    namespace = {"env": fake_env}
    code = compile(ast.Module(body=[assignment], type_ignores=[]), base_settings.__file__, "exec")
    exec(code, namespace)
    assert namespace["TIME_ZONE"] == "Asia/Kolkata"
    assert calls == [("TIME_ZONE", "UTC")]


def test_selection_filters_candidates_and_considers_default_last(statuses, administrator):
    today = timezone.localdate()
    _sla("Disabled", administrator, priority=statuses["open"], enabled=False)
    _sla("Wrong doctype", administrator, priority=statuses["open"], apply_on="CRM Deal")
    _sla("Not started", administrator, priority=statuses["open"], start_date=today + timedelta(days=1))
    _sla("Expired", administrator, priority=statuses["open"], end_date=today - timedelta(days=1))
    _sla("Wrong priority", administrator, priority=statuses["replied"])
    default = _sla("Default", administrator, priority=statuses["open"], default=True)
    matching = _sla("Matching", administrator, priority=statuses["open"])

    record = _record(administrator)
    assert record.sla == matching
    assert record.sla != default


def test_editor_condition_decides_and_existing_sla_is_kept(statuses, administrator):
    _sla(
        "Wrong condition", administrator, priority=statuses["open"],
        condition='doc.organization == "Other"',
        condition_json=json.dumps([["organization", "equals", "Other"]]),
    )
    matching = _sla(
        "Editor condition", administrator, priority=statuses["open"],
        condition='doc.organization == "Acme"',
        condition_json=json.dumps([["organization", "equals", "Acme"]]),
    )
    explicit = _sla("Explicit but disabled", administrator, enabled=False)

    record = _record(administrator, organization="Acme")
    assert record.sla == matching

    record.sla = explicit
    record.organization = "Other"
    record.save(user=administrator)
    assert record.sla == explicit


def test_no_match_clears_first_response_fields(statuses, administrator):
    record = _record(administrator, first_responded_on=timezone.now(), first_response_time=10)
    assert record.sla_id is None
    assert record.first_responded_on is None
    assert record.first_response_time is None


def test_partial_save_does_not_select_an_sla(statuses, administrator):
    record = _record(administrator)
    _sla("Later", administrator, priority=statuses["open"])
    record.organization = "Acme"
    record.save(user=administrator, update_fields=["organization"])
    assert record.sla_id is None


def test_sla_screen_save_payload_is_accepted(administrator):
    sla = _sla(
        "From screen", administrator,
        condition='doc.status == "New"',
        condition_json=json.dumps([["status", "equals", "New"]]),
    )
    assert sla.pk == "From screen"


def test_a_stale_stored_condition_warns_and_does_not_block_selection(statuses, administrator, caplog):
    stale = _sla("Stale", administrator, priority=statuses["open"])
    CRMServiceLevelAgreement.objects.filter(pk=stale.pk).update(condition_json="not json")
    fallback = _sla("Fallback", administrator, priority=statuses["open"], default=True)

    record = _record(administrator)
    assert record.sla == fallback
    assert "SLA Stale condition could not be evaluated" in caplog.text


# --- no scheduled sweep (`test_phase5_async.py:71-83`) ---------------------------------------


def test_no_sla_job_exists_in_the_beat_schedule():
    """`PHASE_5_ASYNC.md` §4 — the absence is the point.

    Upstream computes SLA on write; `hooks.py` has no SLA scheduler entry at all. A
    periodic sweep would make a lead's `sla_status` differ from upstream's for
    identical data, so this asserts nothing SLA-shaped has crept in.
    """
    from config.celery import app as celery_app

    haystack = " ".join(
        [name for name in celery_app.conf.beat_schedule]
        + [entry["task"] for entry in celery_app.conf.beat_schedule.values()]
    ).lower()
    for forbidden in ("sla", "service_level", "response_by", "breach"):
        assert forbidden not in haystack, f"an SLA-shaped job appeared: {forbidden}"


def test_the_engine_picks_an_agreement_a_sales_user_may_not_read(statuses, alice, administrator):
    """`test_route_surface_review.py:114`'s point, on the stand-in: the manager rule limits
    the routes, not the engine (SALES ports the Lead case itself)."""
    sla = _sla("Managers only", administrator, priority=statuses["open"])
    record = SLARecord(communication_status_id="Open")
    record.save(user=alice)
    assert record.sla_id == sla.pk


def test_a_rolling_response_row_is_stamped_with_the_user_who_records_it(sla_setup, administrator, alice):
    """Codex R-38: the row takes the user making this save (S16), as the old row took the
    request's user, not the record's earlier writer."""
    sla_setup["make_sla"](rolling=True)
    with patch(NOW, return_value=aware_local(2026, 10, 14, 10)):
        record = _record(administrator)
    record.communication_status = sla_setup["replied"]
    with patch(NOW, return_value=aware_local(2026, 10, 14, 10, 30)):
        record.save(user=alice)
    row = CRMRollingResponseTime.objects.get(parent=record.pk)
    assert (row.owner_id, row.modified_by_id) == (alice.name, alice.name)
