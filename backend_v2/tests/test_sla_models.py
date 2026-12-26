"""SLA's models and their validations (specs/SLA.md §3-§5, milestone 1).

Ported from `backend/tests/test_sla_selection.py:182-205` (REBUILD_PLAN S14); expected answers
unchanged. `objects.create` becomes `save(user=...)`, which v2's documents require. New: the
unknown `apply_on` refusal (§8 Q4), Holiday List's upstream validation (PE-48) and the
communication-status rows.
"""

from datetime import date

import pytest

from core.exceptions import DoesNotExistError, ValidationError
from sla.models import (
    CRMCommunicationStatus,
    CRMHoliday,
    CRMHolidayList,
    CRMServiceLevelAgreement,
)

pytestmark = pytest.mark.django_db


def _sla(name, administrator, **values):
    values.setdefault("apply_on", "CRM Lead")
    values.setdefault("enabled", True)
    sla = CRMServiceLevelAgreement(sla_name=name, **values)
    sla.save(user=administrator)
    return sla


def _holiday_list(administrator, *holidays, **values):
    values.setdefault("from_date", date(2026, 1, 1))
    values.setdefault("to_date", date(2026, 12, 31))
    holiday_list = CRMHolidayList(holiday_list_name="India 2026", **values)
    holiday_list.save(user=administrator)
    for idx, day in enumerate(holidays, start=1):
        CRMHoliday(
            parent_holiday_list=holiday_list, date=day, description="Holiday", idx=idx
        ).save(user=administrator)
    return holiday_list


# --- CRM Communication Status ---------------------------------------------------------------


def test_the_two_communication_statuses_are_there_from_the_first_migrate():
    assert set(CRMCommunicationStatus.objects.values_list("name", "status")) == {
        ("Open", "Open"),
        ("Replied", "Replied"),
    }


# --- CRM Service Level Agreement ------------------------------------------------------------


def test_only_one_default_sla_is_allowed_per_doctype(administrator):
    _sla("First", administrator, default=True)
    with pytest.raises(ValidationError) as caught:
        _sla("Second", administrator, default=True)
    assert caught.value.message == (
        "Default Service Level Agreement already exists for CRM Lead"
    )


def test_code_only_and_invalid_json_conditions_are_refused(administrator):
    with pytest.raises(ValidationError) as caught:
        _sla("Code only", administrator, condition='doc.status == "New"')
    assert caught.value.message == (
        "This condition was written as code. Build it with the condition editor in "
        "Settings → SLA Policies; conditions written as code are not evaluated here."
    )

    with pytest.raises(ValidationError) as caught:
        _sla("Bad JSON", administrator, condition='doc.status == "New"', condition_json="not json")
    assert caught.value.message == (
        "The Condition 'doc.status == \"New\"' is invalid: Condition is not valid JSON: "
        "Expecting value"
    )


def test_a_condition_on_a_doctype_with_no_model_is_refused_as_not_found(administrator):
    """§8 Q4: `backend/` answers `registry.get_model`'s 404, not the condition message. The
    doctype is one no unit of this rebuild builds: CRM Lead, its first example, got a model
    in SALES milestone 3 (CI on #119)."""
    with pytest.raises(DoesNotExistError) as caught:
        _sla(
            "No model", administrator, apply_on="No Such DocType",
            condition='doc.status == "New"', condition_json='[["status", "equals", "New"]]',
        )
    assert caught.value.message == "DocType No Such DocType not found"
    assert not CRMServiceLevelAgreement.objects.filter(pk="No model").exists()


def test_an_agreement_without_a_condition_needs_no_model(administrator):
    assert _sla("Plain", administrator, apply_on="CRM Lead").pk == "Plain"


def test_a_partial_save_skips_the_validations(administrator):
    first = _sla("First", administrator, default=True)
    second = _sla("Second", administrator)
    second.default = True
    second.save(user=administrator, update_fields=["default"])
    assert CRMServiceLevelAgreement.objects.filter(default=True).count() == 2
    assert first.pk == "First"


# --- CRM Holiday List (PE-48) ---------------------------------------------------------------


def test_a_to_date_before_the_from_date_is_refused(administrator):
    with pytest.raises(ValidationError) as caught:
        _holiday_list(administrator, from_date=date(2026, 12, 31), to_date=date(2026, 1, 1))
    assert caught.value.message == "To Date cannot be before From Date"


@pytest.mark.parametrize(
    ("date_format", "shown"), [("dd-mm-yyyy", "26-01-2027"), ("mm/dd/yyyy", "01/26/2027")]
)
def test_a_holiday_outside_the_range_is_refused_in_the_system_date_format(
    administrator, date_format, shown
):
    from configuration.models import SystemSettings

    SystemSettings.load_or_create()
    SystemSettings.objects.update(date_format=date_format)
    holiday_list = _holiday_list(administrator, date(2027, 1, 26))
    with pytest.raises(ValidationError) as caught:
        holiday_list.save(user=administrator)
    assert caught.value.message == f"The holiday on {shown} is not between From Date and To Date"


def test_total_holidays_is_counted_on_every_save(administrator):
    holiday_list = _holiday_list(administrator, date(2026, 1, 26), date(2026, 8, 15))
    assert holiday_list.total_holidays == 0  # the first save comes before its rows
    holiday_list.total_holidays = 99
    holiday_list.save(user=administrator)
    holiday_list.refresh_from_db()
    assert holiday_list.total_holidays == 2
