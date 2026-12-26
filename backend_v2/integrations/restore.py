"""INTEGRATIONS' restore writer for `restore_defaults` (specs/INTEGRATIONS.md §5;
CONFIGURATION §10.3)."""

from __future__ import annotations


def telephony_settings(user, force: bool = False) -> int:
    """The Twilio and Exotel settings rows, blank, when missing (`integrations/0002`). An
    existing row is never changed, with `force` too: it holds an account."""
    from integrations.models import CRMExotelSettings, CRMTwilioSettings

    del force
    written = 0
    for model in (CRMTwilioSettings, CRMExotelSettings):
        if not model.objects.filter(pk=model.singleton_name()).exists():
            model().save(user=user)
            written += 1
    return written
