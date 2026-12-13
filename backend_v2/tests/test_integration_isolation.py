"""The integrations' switches, and what the phone screens ask first (specs/INTEGRATIONS.md
§3.1, §3.2; milestone int-1).

Ported from ``backend/tests/test_integration_isolation.py`` (REBUILD_PLAN S14), without
`ENABLE_ERPNEXT` (PE-83); `:106-120`, a call logged with every switch off, is ACTIVITIES'
(`tests/test_telephony_shared.py`). `is_call_integration_enabled` is
`GET /api/v1/telephony/integrations/`.

New: who may ask, the provider `enabled/` routes, and `telephony/default-medium/`.
"""

import subprocess
import sys
from pathlib import Path

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext

from integrations.models import CRMExotelSettings, CRMTelephonyAgent, CRMTwilioSettings

BACKEND = Path(__file__).resolve().parent.parent
PROVIDER_MODULES = ("twilio", "exotel", "facebook", "facebook_business")
FLAGS = ("ENABLE_TWILIO", "ENABLE_EXOTEL", "ENABLE_FACEBOOK_LEAD_SYNC", "ENABLE_WHATSAPP")

INTEGRATIONS = "/api/v1/telephony/integrations/"
DEFAULT_MEDIUM = "/api/v1/telephony/default-medium/"
ENABLED = {
    "/api/v1/telephony/twilio/enabled/": ("ENABLE_TWILIO", CRMTwilioSettings),
    "/api/v1/telephony/exotel/enabled/": ("ENABLE_EXOTEL", CRMExotelSettings),
}


# --- ported --------------------------------------------------------------------------------


def test_every_integration_flag_is_off_by_default_and_has_its_own_switch():
    """`test_every_integration_flag_is_off_by_default` and `test_each_flag_is_independent`. The
    default is read from the source: the test settings turn each off whatever `.env` says."""
    import config.settings.base as base_settings

    source = Path(base_settings.__file__).read_text(encoding="utf-8")
    for flag in FLAGS:
        assert f'{flag} = env.bool("{flag}", default=False)' in source, flag
    # R-79b 4: the two other places that name them.
    test_lines = (BACKEND / "config/settings/test.py").read_text(encoding="utf-8").splitlines()
    example = (BACKEND / ".env.example").read_text(encoding="utf-8").splitlines()
    for flag in FLAGS:
        assert f"{flag} = False" in test_lines, flag
        assert f"{flag}=False" in example, flag


def test_no_provider_sdk_is_imported():
    """In a fresh interpreter, since this one has imported what other tests needed."""
    script = (
        "import django, os, sys; "
        "os.environ['DJANGO_SETTINGS_MODULE'] = 'config.settings.test'; "
        "django.setup(); import config.urls; "
        f"leaked = [m for m in {PROVIDER_MODULES!r} if m in sys.modules]; "
        "print('LEAKED:' + ','.join(leaked))"
    )
    result = subprocess.run(
        [sys.executable, "-c", script],
        cwd=BACKEND, capture_output=True, text=True, timeout=180, stdin=subprocess.DEVNULL,
    )
    assert result.returncode == 0, result.stderr[-2000:]
    assert "LEAKED:\n" in result.stdout.replace("\r\n", "\n"), result.stdout[-500:]


@pytest.mark.django_db
def test_the_call_integration_endpoint_answers_no_rather_than_failing(auth_api):
    response = auth_api.get(INTEGRATIONS)
    assert response.status_code == 200, response.content[:300]
    assert response.json() == {
        "message": {
            "integrations": {"twilio": False, "exotel": False},
            "default_calling_medium": None,
        }
    }


@pytest.mark.django_db
def test_a_settings_row_alone_does_not_enable_a_provider(auth_api, settings):
    CRMTwilioSettings.objects.update(enabled=True)
    assert auth_api.get(INTEGRATIONS).json()["message"]["integrations"]["twilio"] is False

    settings.ENABLE_TWILIO = True
    answer = auth_api.get(INTEGRATIONS).json()["message"]["integrations"]
    assert answer == {"twilio": True, "exotel": False}


# --- new -----------------------------------------------------------------------------------


@pytest.mark.django_db
@pytest.mark.parametrize("path", ENABLED)
def test_a_provider_is_on_with_its_switch_and_its_row_only(make_user, api_as, settings, path):
    """Any signed-in account may ask, one with no CRM role too."""
    flag, model = ENABLED[path]
    client = api_as(make_user("norole@example.com"))
    for switch, row, expected in (
        (False, False, False), (False, True, False), (True, False, False), (True, True, True),
    ):
        setattr(settings, flag, switch)
        model.objects.update(enabled=row)
        assert client.get(path).json() == {"message": expected}, (switch, row)

    model.objects.all().delete()
    assert client.get(path).json() == {"message": False}
    assert not model.objects.exists()


@pytest.mark.django_db
@pytest.mark.parametrize("path", [INTEGRATIONS, *ENABLED])
def test_a_switch_that_is_off_reads_no_settings(auth_api, path):
    """R-79b 3: the switch is asked first."""
    CRMTwilioSettings.objects.update(enabled=True)
    CRMExotelSettings.objects.update(enabled=True)
    with CaptureQueriesContext(connection) as queries:
        assert auth_api.get(path).status_code == 200
    tables = (CRMTwilioSettings._meta.db_table, CRMExotelSettings._meta.db_table)
    assert queries.captured_queries
    assert not [q["sql"] for q in queries if any(table in q["sql"] for table in tables)]


@pytest.mark.django_db
def test_signed_out_and_the_other_methods(api, auth_api):
    for path in (INTEGRATIONS, *ENABLED):
        assert api.get(path).status_code == 401
        assert auth_api.post(path, {}, format="json").status_code == 405
    assert api.post(DEFAULT_MEDIUM, {"medium": "Twilio"}, format="json").status_code == 401
    assert auth_api.get(DEFAULT_MEDIUM).status_code == 405


@pytest.mark.django_db
def test_the_default_medium_is_the_callers_own(make_user, bob, administrator, api_as):
    """Any signed-in account sets its own row, whatever other names it sends."""
    CRMTelephonyAgent(user=bob, default_medium="Exotel").save(user=administrator)
    caller = make_user("norole@example.com", first_name="No Role")
    client = api_as(caller)

    response = client.post(
        DEFAULT_MEDIUM, {"medium": "Twilio", "user": bob.name, "name": bob.name}, format="json"
    )
    assert response.json() == {"message": "Twilio"}
    row = CRMTelephonyAgent.objects.get(pk=caller.name)
    assert (row.user_id, row.user_name, row.owner_id) == (caller.name, "No Role", caller.name)
    assert CRMTelephonyAgent.objects.get(pk=bob.name).default_medium == "Exotel"
    assert client.get(INTEGRATIONS).json()["message"]["default_calling_medium"] == "Twilio"

    # R-79b 2: the value is not checked, as `backend/`.
    assert client.post(DEFAULT_MEDIUM, {"medium": "SIP"}, format="json").json() == {"message": "SIP"}
    assert CRMTelephonyAgent.objects.get(pk=caller.name).default_medium == "SIP"
    assert client.post(DEFAULT_MEDIUM, {"medium": ""}, format="json").json() == {"message": None}
    assert CRMTelephonyAgent.objects.filter(user=caller).count() == 1


@pytest.mark.django_db
def test_a_medium_that_is_not_sent_is_named(auth_api):
    """PE-93."""
    response = auth_api.post(DEFAULT_MEDIUM, {}, format="json")
    assert response.status_code == 417
    assert response.json()["message"] == "medium is required"
    assert not CRMTelephonyAgent.objects.exists()
