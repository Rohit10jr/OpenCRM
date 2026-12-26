"""The one way a provider's call reaches CRM Call Log (specs/INTEGRATIONS.md §3.2; old
`backend/crm_app/integrations/call_log.py:134-202`). Twilio and Exotel both write through
`record_call`, so their rows are the same shape."""

from __future__ import annotations

from django.db import transaction

from activities.models import CRMCallLog

MEDIUM_TWILIO = "Twilio"
MEDIUM_EXOTEL = "Exotel"

#: Who a provider's webhook writes as: the old guest request stamped Guest. Passed to every
#: save (S16).
WEBHOOK_USER = "Guest"


@transaction.atomic
def record_call(
    *,
    call_id: str,
    medium: str,
    call_type: str,
    status: str,
    user,
    from_number: str = "",
    to_number: str = "",
    duration: int | None = None,
    recording_url: str = "",
    start_time=None,
    end_time=None,
    caller=None,
    receiver=None,
) -> tuple[CRMCallLog, bool]:
    """Create or update one call log, keyed on the provider's call id. Answers `(log,
    created)`.

    The id is the row's name, so a webhook delivered twice updates the row it made. An
    existing row always takes the new status; any other detail only when the new value is not
    empty, because a later callback may leave out what an earlier one said; its type and
    provider never change. The update is a plain `update()`: no stamps."""
    details = {
        "duration": duration,
        "recording_url": recording_url or "",
        "start_time": start_time,
        "end_time": end_time,
        "from": from_number or "",
        "to": to_number or "",
        "caller": caller,
        "receiver": receiver,
    }
    log = CRMCallLog.objects.filter(pk=call_id).first()
    if log is None:
        log = CRMCallLog(
            id=call_id, telephony_medium=medium, type=call_type, status=status, **details
        )
        log.save(user=user)
        return log, True

    supplied = {name: value for name, value in details.items() if value not in (None, "")}
    CRMCallLog.objects.filter(pk=log.pk).update(status=status, **supplied)
    log.refresh_from_db()
    return log, False
