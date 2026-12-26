"""The deal-only lifecycle: forecasting fields and the primary contact (specs/SALES.md §3,
milestone 5).

Ported (REBUILD_PLAN S14) from `backend/tests/test_deal_forecasting.py` (21); expected
answers unchanged. Fixture changes only: the statuses are `sales/0002`'s rows, given the old
fixture's probabilities (Qualification 20, Negotiation 60); `objects.create` inside
`session_user` becomes `save(user=...)`; the contact helpers take the acting user (S16).
"""

import pytest

from configuration.models import FCRMSettings
from contacts.models import Contact, ContactEmail, ContactPhone
from core.exceptions import MandatoryError, ValidationError
from sales.models import CRMContacts, CRMDeal, CRMDealStatus, CRMLostReason

pytestmark = pytest.mark.django_db


@pytest.fixture
def statuses():
    CRMDealStatus.objects.filter(pk="Qualification").update(probability=20)
    CRMDealStatus.objects.filter(pk="Negotiation").update(probability=60)
    return {key: CRMDealStatus.objects.get(pk=pk) for key, pk in (
        ("qualification", "Qualification"), ("negotiation", "Negotiation"), ("won", "Won"), ("lost", "Lost"),
    )}


@pytest.fixture
def settings_flags(administrator):
    def _set(**flags):
        settings = FCRMSettings.load_or_create(user=administrator)
        for key, value in flags.items():
            setattr(settings, key, value)
        settings.save(user=administrator)

    return _set


def _deal(user, **values):
    deal = CRMDeal(**values)
    deal.save(user=user)
    return deal


def _status(user, **values):
    row = CRMDealStatus(**values)
    row.save(user=user)
    return row


# --- probability ---------------------------------------------------------------------------


def test_probability_is_inherited_from_the_status(alice, statuses):
    assert _deal(alice, status=statuses["negotiation"]).probability == 60


def test_an_explicit_probability_is_kept(alice, statuses):
    assert _deal(alice, status=statuses["negotiation"], probability=35).probability == 35


def test_a_status_without_a_probability_yields_zero(alice, administrator):
    blank = _status(administrator, deal_status="Fresh", type="Open")
    assert _deal(alice, status=blank).probability == 0


# --- closed_date ---------------------------------------------------------------------------


def test_moving_to_a_Won_status_sets_the_closed_date(alice, statuses):
    deal = _deal(alice, status=statuses["qualification"])
    assert deal.closed_date is None
    reloaded = CRMDeal.objects.get(pk=deal.pk)
    reloaded.status = statuses["won"]
    reloaded.save(user=alice)
    assert reloaded.closed_date is not None


def test_a_non_won_status_leaves_the_closed_date_alone(alice, statuses):
    deal = _deal(alice, status=statuses["qualification"])
    reloaded = CRMDeal.objects.get(pk=deal.pk)
    reloaded.status = statuses["negotiation"]
    reloaded.save(user=alice)
    assert reloaded.closed_date is None


def test_a_won_status_by_a_different_name_still_closes(alice, administrator):
    """`update_closed_date` compares the status *name* to "Won", the save the *type*;
    renaming the status leaves only the type check firing - the one that matters."""
    open_status = _status(administrator, deal_status="Open", type="Open")
    closed_won = _status(administrator, deal_status="Closed Won", type="Won")
    deal = _deal(alice, status=open_status)
    reloaded = CRMDeal.objects.get(pk=deal.pk)
    reloaded.status = closed_won
    reloaded.save(user=alice)
    assert reloaded.closed_date is not None


# --- expected deal value -------------------------------------------------------------------


def test_expected_value_tracks_the_total_when_already_set(alice, statuses, settings_flags):
    settings_flags(auto_update_expected_deal_value=True)
    deal = _deal(alice, status=statuses["qualification"], total=5000, expected_deal_value=1)
    assert deal.expected_deal_value == 5000


def test_an_empty_expected_value_is_not_populated(alice, statuses, settings_flags):
    """Faithful to `crm_deal.py:238-243`: it only keeps a non-empty value in step."""
    settings_flags(auto_update_expected_deal_value=True)
    assert not _deal(alice, status=statuses["qualification"], total=5000).expected_deal_value


def test_net_total_wins_over_total(alice, statuses, settings_flags):
    settings_flags(auto_update_expected_deal_value=True)
    deal = _deal(alice, status=statuses["qualification"], total=5000, net_total=4500, expected_deal_value=1)
    assert deal.expected_deal_value == 4500


def test_the_flag_switches_it_off(alice, statuses, settings_flags):
    settings_flags(auto_update_expected_deal_value=False)
    deal = _deal(alice, status=statuses["qualification"], total=5000, expected_deal_value=1)
    assert deal.expected_deal_value == 1


# --- forecasting mandatory checks ----------------------------------------------------------


def test_forecasting_requires_an_expected_value(alice, statuses, settings_flags):
    settings_flags(enable_forecasting=True)
    with pytest.raises(MandatoryError, match="Expected deal value is required."):
        _deal(alice, status=statuses["qualification"])


def test_forecasting_requires_a_closure_date(alice, statuses, settings_flags):
    settings_flags(enable_forecasting=True)
    with pytest.raises(MandatoryError, match="Expected closure date is required."):
        _deal(alice, status=statuses["qualification"], expected_deal_value=100)


def test_forecasting_off_requires_nothing(alice, statuses, settings_flags):
    settings_flags(enable_forecasting=False)
    assert _deal(alice, status=statuses["qualification"]).pk


def test_the_flag_is_read_from_settings_when_not_passed(alice, statuses, settings_flags):
    settings_flags(enable_forecasting=True)
    with pytest.raises(MandatoryError):
        CRMDeal(status=statuses["qualification"]).validate_forecasting()


# --- primary contact -----------------------------------------------------------------------


def _add_contact(deal, user, **kwargs):
    """Details go on the **Contact**: the row fetches them on every save."""
    email = kwargs.pop("email", "")
    mobile_no = kwargs.pop("mobile_no", "")
    contact = Contact(first_name=kwargs.pop("first_name", "Jane"), last_name=kwargs.pop("last_name", "Doe"))
    contact.save(user=user)
    if email:
        ContactEmail(parent_contact=contact, email_id=email, is_primary=True).save(user=user)
    if mobile_no:
        ContactPhone(parent_contact=contact, phone=mobile_no, is_primary_mobile_no=True).save(user=user)
    contact.refresh_from_db()
    contact.save(user=user)
    row = CRMContacts(parent_deal=deal, contact=contact, **kwargs)
    row.save(user=user)
    return row


def test_a_lone_contact_becomes_primary(alice, statuses):
    deal = _deal(alice, status=statuses["qualification"])
    _add_contact(deal, alice, email="jane@acme.com", mobile_no="555")
    deal.sync_contact_fields(user=alice)
    deal.refresh_from_db()
    assert deal.email == "jane@acme.com"
    assert deal.mobile_no == "555"


def test_naming_a_contact_promotes_it_and_demotes_the_rest(alice, statuses):
    deal = _deal(alice, status=statuses["qualification"])
    _add_contact(deal, alice, email="jane@acme.com", first_name="Jane")
    second = _add_contact(deal, alice, email="john@acme.com", first_name="John")
    deal.set_primary_contact(second.contact_id, user=alice)
    deal.set_primary_email_mobile_no()
    assert deal.email == "john@acme.com"
    assert CRMContacts.objects.filter(parent_deal=deal, is_primary=True).count() == 1


def test_two_primaries_are_rejected(alice, statuses):
    deal = _deal(alice, status=statuses["qualification"])
    _add_contact(deal, alice, is_primary=True, first_name="Jane")
    _add_contact(deal, alice, is_primary=True, first_name="John")
    with pytest.raises(ValidationError, match="Only one Contact can be set as primary."):
        deal.set_primary_email_mobile_no()


def test_no_contacts_clears_the_fields(alice, statuses):
    deal = _deal(alice, status=statuses["qualification"])
    deal.email = "stale@acme.com"
    deal.set_primary_email_mobile_no()
    assert deal.email == ""


def test_contacts_with_no_primary_clear_the_fields(alice, statuses):
    """Upstream clears rather than guessing - stale values would be worse."""
    deal = _deal(alice, status=statuses["qualification"])
    _add_contact(deal, alice, email="jane@acme.com", first_name="Jane")
    _add_contact(deal, alice, email="john@acme.com", first_name="John")
    deal.email = "stale@acme.com"
    deal.set_primary_email_mobile_no()
    assert deal.email == ""


def test_lost_reason_still_applies(alice, statuses):
    """Guards the ordering: forecasting runs before the lost-reason check in save()."""
    with pytest.raises(ValidationError, match="losing the deal"):
        _deal(alice, status=statuses["lost"])


def test_a_lost_deal_with_a_reason_saves(alice, statuses):
    assert _deal(alice, status=statuses["lost"], lost_reason=CRMLostReason.objects.get(pk="Budget Constraints")).pk
