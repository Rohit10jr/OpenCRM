"""What both phone providers share (specs/INTEGRATIONS.md §3.1, §3.2; old
`backend/crm_app/integrations/api.py`): which is on, and a user's default one."""

from __future__ import annotations

from django.conf import settings

from .models import CRMExotelSettings, CRMTelephonyAgent, CRMTwilioSettings


def _provider_enabled(flag: str, model) -> bool:
    """On only when the deployment's flag and the settings row both say so (UPSTREAM_BUGS
    #22); with the flag off the row is not read."""
    if not getattr(settings, flag):
        return False
    return bool(
        model.objects.filter(pk=model.singleton_name()).values_list("enabled", flat=True).first()
    )


def twilio_enabled() -> bool:
    return _provider_enabled("ENABLE_TWILIO", CRMTwilioSettings)


def exotel_enabled() -> bool:
    return _provider_enabled("ENABLE_EXOTEL", CRMExotelSettings)


def default_calling_medium(user) -> str | None:
    """`get_user_default_calling_medium`: the caller's own agent row's, or None."""
    return (
        CRMTelephonyAgent.objects.filter(user=user)
        .values_list("default_medium", flat=True)
        .first()
        or None
    )


def integrations_enabled(user) -> dict:
    """`is_call_integration_enabled`: what the screens ask before they offer a call."""
    return {
        "integrations": {"twilio": twilio_enabled(), "exotel": exotel_enabled()},
        "default_calling_medium": default_calling_medium(user),
    }


def set_default_calling_medium(medium, *, user) -> str | None:
    """`set_default_calling_medium`: the caller's own agent row, made when there is none. The
    value is not checked, as `backend/`; a row that exists keeps its stamps."""
    agents = CRMTelephonyAgent.objects.filter(user=user)
    if not agents.update(default_medium=medium):
        CRMTelephonyAgent(user=user, default_medium=medium).save(user=user)
    return default_calling_medium(user)
