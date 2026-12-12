"""`integrations.calls.record_call`, the one way a provider's call is logged
(specs/INTEGRATIONS.md §3.2; milestone int-2).

Ported from ``backend/tests/test_telephony_shared.py:221-286`` (REBUILD_PLAN S14); the rest of
that file is ACTIVITIES' (`tests/test_telephony_shared.py`). The writer is passed (S16).
"""

from datetime import UTC, datetime

import pytest

from activities.models import CRMCallLog
from integrations.calls import MEDIUM_EXOTEL, MEDIUM_TWILIO, record_call

pytestmark = pytest.mark.django_db


def record(call_id, medium=MEDIUM_TWILIO, call_type="Incoming", status="Completed", **details):
    return record_call(
        call_id=call_id, medium=medium, call_type=call_type, status=status, user="Guest", **details
    )


def test_a_call_is_logged_under_the_providers_id():
    log, created = record("CA-abc", status="Ringing")
    assert created is True
    assert (log.pk, log.telephony_medium, log.owner_id) == ("CA-abc", "Twilio", "Guest")


def test_a_redelivered_webhook_updates_rather_than_duplicating():
    record("CA-dup", MEDIUM_EXOTEL, status="Ringing")
    log, created = record("CA-dup", MEDIUM_EXOTEL, duration=42)
    assert created is False
    assert CRMCallLog.objects.filter(pk="CA-dup").count() == 1
    assert (log.status, log.duration) == ("Completed", 42)


def test_a_later_callback_does_not_blank_what_an_earlier_one_set():
    record(
        "CA-partial", call_type="Outgoing", status="In Progress",
        from_number="+911111111111", to_number="+912222222222",
        recording_url="https://example.com/rec.mp3",
    )
    log, _ = record("CA-partial", MEDIUM_EXOTEL, call_type="", duration=0)
    assert log.recording_url == "https://example.com/rec.mp3"
    assert (getattr(log, "from"), getattr(log, "to")) == ("+911111111111", "+912222222222")
    # New: a call that lasted no time is a value; the type and the provider never change.
    assert (log.duration, log.type, log.telephony_medium) == (0, "Outgoing", "Twilio")


def test_a_redelivery_keeps_who_and_when(alice, bob):
    """New (R-80c 3): the four details a later callback leaves out."""
    start, end = datetime(2026, 12, 1, 9, 0, tzinfo=UTC), datetime(2026, 12, 1, 9, 5, tzinfo=UTC)
    record("CA-who", status="Ringing", caller=alice, receiver=bob, start_time=start, end_time=end)
    log, created = record("CA-who")
    assert created is False
    assert (log.caller_id, log.receiver_id) == (alice.name, bob.name)
    assert (log.start_time, log.end_time) == (start, end)


def test_both_providers_produce_the_same_shape():
    details = {"from_number": "+911", "to_number": "+912", "duration": 10}
    twilio, _ = record("CA-t", MEDIUM_TWILIO, **details)
    exotel, _ = record("CA-e", MEDIUM_EXOTEL, **details)

    def shape(log):
        names = ("status", "type", "duration", "reference_doctype", "reference_docname", "from", "to")
        return {name: getattr(log, name) for name in names}

    assert shape(twilio) == shape(exotel)
    assert {twilio.telephony_medium, exotel.telephony_medium} == {"Twilio", "Exotel"}
