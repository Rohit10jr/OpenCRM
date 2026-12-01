"""A Lead's or Deal's partial save (`update_fields`) runs what the old one runs (Codex R-44, R-45
on SALES milestone 5; old `core_sales.py:684-705`, `:1008-1042`).

The old saves always validate, write the status change log when the status moved, and sync the
owner; only the helpers that read the save's kwargs skip on a partial save: the `Open` default
and the SLA selection (`set_sla_before_validation`), the transaction, the SLA engine
(`apply_sla`), Deal's exchange rate (`update_exchange_rate`) and the Assignment Rules
(`run_assignment_rules`). New tests: no old test pins the partial path for Lead or Deal.
"""

from unittest.mock import patch

import pytest

from activities.assignment import get_assigned_users
from activities.models import ToDo
from core.exceptions import MandatoryError, ValidationError
from sales.models import CRMDeal, CRMDealStatus, CRMLead, CRMLeadStatus, CRMLostReason, CRMStatusChangeLog

pytestmark = pytest.mark.django_db

#: model, its owner field, its open status, another status, its Lost status, its lost message.
KINDS = {
    "lead": (CRMLead, "lead_owner", CRMLeadStatus, "New", "Contacted", "Junk", "lead"),
    "deal": (CRMDeal, "deal_owner", CRMDealStatus, "Qualification", "Negotiation", "Lost", "deal"),
}


def _make(kind, user, **values):
    model, _, status_model, open_status, *_ = KINDS[kind]
    extra = {"first_name": "Ada"} if kind == "lead" else {}
    record = model(status=status_model.objects.get(pk=open_status), **extra, **values)
    record.save(user=user)
    return model.objects.get(pk=record.pk)


@pytest.mark.parametrize("kind", list(KINDS))
def test_a_partial_save_still_validates(alice, kind):
    model, _, status_model, _, _, lost, word = KINDS[kind]
    record = _make(kind, alice)
    record.status = status_model.objects.get(pk=lost)
    with pytest.raises(ValidationError) as caught:
        record.save(user=alice, update_fields=["status"])
    assert caught.value.message == f"Please specify a reason for losing the {word}."


@pytest.mark.parametrize("kind", list(KINDS))
def test_a_partial_status_change_is_logged(alice, kind):
    _, _, status_model, open_status, other, *_ = KINDS[kind]
    record = _make(kind, alice)
    record.status = status_model.objects.get(pk=other)
    record.save(user=alice, update_fields=["status"])
    rows = CRMStatusChangeLog.objects.filter(parent=record.pk).order_by("idx")
    assert [getattr(row, "from") for row in rows] == [open_status, other]


@pytest.mark.parametrize("kind", list(KINDS))
def test_a_status_left_out_of_update_fields_is_not_written_but_is_logged(alice, kind):
    """The old save compares the in-memory status: the log row is written, the column is not."""
    model, _, status_model, open_status, other, *_ = KINDS[kind]
    record = _make(kind, alice)
    record.status = status_model.objects.get(pk=other)
    record.save(user=alice, update_fields=["modified"])
    assert model.objects.get(pk=record.pk).status_id == open_status
    rows = CRMStatusChangeLog.objects.filter(parent=record.pk).order_by("idx")
    assert [getattr(row, "from") for row in rows] == [open_status, other]


@pytest.mark.parametrize("kind", list(KINDS))
def test_a_partial_owner_change_assigns_the_new_owner(alice, bob, kind):
    model, owner_field, *_ = KINDS[kind]
    record = _make(kind, alice, **{owner_field: alice})
    setattr(record, owner_field, bob)
    record.save(user=alice, update_fields=[owner_field])
    assert bob.name in get_assigned_users(model.DOCTYPE, record.pk)


@pytest.mark.parametrize("kind", list(KINDS))
def test_an_owner_left_out_of_update_fields_is_not_written_but_is_assigned(alice, bob, kind):
    model, owner_field, *_ = KINDS[kind]
    record = _make(kind, alice, **{owner_field: alice})
    setattr(record, owner_field, bob)
    record.save(user=alice, update_fields=["modified"])
    assert ToDo.objects.filter(reference_type=model.DOCTYPE, reference_name=record.pk, allocated_to=bob).exists()


@pytest.mark.parametrize("kind", list(KINDS))
def test_a_partial_save_runs_no_sla_selection_engine_or_rule(alice, kind):
    record = _make(kind, alice)
    with (
        patch("activities.engine.run_after_save") as rules,
        patch("sla.models.SLAFieldsMixin.set_sla") as select,
        patch("sla.models.SLAFieldsMixin.apply_sla") as engine,
    ):
        record.save(user=alice, update_fields=["modified"])
    rules.assert_not_called()
    select.assert_not_called()
    engine.assert_not_called()


@pytest.mark.parametrize("kind", list(KINDS))
def test_a_full_save_runs_all_three(alice, kind):
    record = _make(kind, alice)
    with (
        patch("activities.engine.run_after_save") as rules,
        patch("sla.models.SLAFieldsMixin.set_sla") as select,
        patch("sla.models.SLAFieldsMixin.apply_sla") as engine,
    ):
        record.save(user=alice)
    rules.assert_called_once()
    select.assert_called_once()
    engine.assert_called_once()


# --- Deal's own ------------------------------------------------------------------------------


def test_a_deals_partial_save_keeps_its_exchange_rate(alice, monkeypatch):
    deal = _make("deal", alice, currency="USD")
    calls = []
    monkeypatch.setattr(CRMDeal, "update_exchange_rate", lambda self, user: calls.append(user))
    deal.next_step = "Call"
    deal.save(user=alice, update_fields=["next_step"])
    assert calls == []
    deal.save(user=alice)
    assert calls == [alice]


def test_a_deals_partial_save_still_resolves_its_primary_contact(alice):
    """`set_primary_email_mobile_no` runs on every update (old `:1019-1021`)."""
    deal = _make("deal", alice)
    deal.email = "stale@acme.com"
    deal.save(user=alice, update_fields=["next_step"])
    assert deal.email == ""


def test_a_deals_partial_save_checks_forecasting(alice, administrator):
    from configuration.models import FCRMSettings

    deal = _make("deal", alice)
    settings = FCRMSettings.load_or_create(user=administrator)
    settings.enable_forecasting = True
    settings.save(user=administrator)
    with pytest.raises(MandatoryError, match="Expected deal value is required."):
        deal.save(user=alice, update_fields=["next_step"])


def test_a_deals_partial_save_checks_its_text_links(alice):
    from core.exceptions import LinkValidationError

    deal = _make("deal", alice)
    deal.currency = "XXX-NONE"
    with pytest.raises(LinkValidationError):
        deal.save(user=alice, update_fields=["currency"])


def test_a_partial_move_to_won_sets_the_closed_date(alice):
    deal = _make("deal", alice)
    deal.status = CRMDealStatus.objects.get(pk="Won")
    deal.save(user=alice, update_fields=["status", "closed_date"])
    assert CRMDeal.objects.get(pk=deal.pk).closed_date is not None


def test_a_partial_lost_deal_with_a_reason_saves(alice):
    deal = _make("deal", alice)
    deal.status = CRMDealStatus.objects.get(pk="Lost")
    deal.lost_reason = CRMLostReason.objects.get(pk="Pricing")
    deal.save(user=alice, update_fields=["status", "lost_reason"])
    assert CRMDeal.objects.get(pk=deal.pk).status_id == "Lost"
