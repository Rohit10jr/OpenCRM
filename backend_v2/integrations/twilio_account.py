"""What saving the Twilio settings does at Twilio (PE-78; specs/INTEGRATIONS.md §5; upstream
`crm/fcrm/doctype/crm_twilio_settings/crm_twilio_settings.py:32-125`).

An API key or an application made at Twilio stays there when a later step fails; the caller's
transaction rolls back this side only.
"""

from __future__ import annotations

from django.conf import settings

from core.exceptions import throw
from core.translate import _

from .models import CRMTwilioSettings
from .twilio import account_request

#: The name upstream gives the key and the application it makes.
RESOURCE_NAME = "Frappe CRM"
#: Twilio's largest page, and as many applications as an account may hold
#: (twilio.com/docs/usage/api/applications), so one page is all of them.
PAGE_SIZE = 1000


def check_account(row: CRMTwilioSettings) -> None:
    try:
        if not row.account_sid or not row.auth_token:
            raise ValueError("the settings name no account")
        account_request(row, "GET", ".json")
    except Exception:
        throw(_("Invalid Account SID or Auth Token."))


def set_up_account(row: CRMTwilioSettings, *, new_account: bool, user) -> None:
    """After the settings are saved: a key and an application when the row has none, then the
    account's applications by name."""
    if new_account or not row.api_key or not row.api_secret:
        row.api_key, row.api_secret = _create_key(row)
    application = _application(row) or _create_application(row)
    row.twiml_sid = application["sid"]
    row.app_name = application["friendly_name"]
    fetch_applications(row, user=user)


def fetch_applications(row: CRMTwilioSettings, *, user) -> None:
    """`fetch_applications`, the settings screen's "Refresh Apps"."""
    check_account(row)
    row.twilio_apps = ",".join(app["friendly_name"] for app in _applications(row))
    row.save(user=user)


def _create_key(row: CRMTwilioSettings) -> tuple[str, str]:
    """Sent once: a repeat would make a second key. Twilio shows the secret only now."""
    try:
        key = account_request(
            row, "POST", "/Keys.json", data={"FriendlyName": RESOURCE_NAME}, attempts=1
        ).json()
        return key["sid"], key["secret"]
    except Exception:
        throw(_("Twilio API credential creation error."))


def _applications(row: CRMTwilioSettings, **named) -> list[dict]:
    params = {"PageSize": PAGE_SIZE, **named}
    return account_request(row, "GET", "/Applications.json", params=params).json()["applications"]


def _application(row: CRMTwilioSettings) -> dict | None:
    """The one the settings name, else the one upstream makes, asked for in that order. Twilio
    does not say how its filter matches, so the name is compared here too."""
    for name in (row.app_name or RESOURCE_NAME, RESOURCE_NAME):
        for app in _applications(row, FriendlyName=name):
            if app["friendly_name"] == name:
                return app
    return None


def _create_application(row: CRMTwilioSettings) -> dict:
    """Sent once, as the key. It calls `voice/` when the browser dials."""
    return account_request(
        row,
        "POST",
        "/Applications.json",
        data={
            "FriendlyName": RESOURCE_NAME,
            "VoiceMethod": "POST",
            "VoiceUrl": f"{settings.SITE_URL.rstrip('/')}/api/v1/webhooks/twilio/voice/",
        },
        attempts=1,
    ).json()
