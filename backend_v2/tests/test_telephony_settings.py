"""The Twilio and Exotel settings (specs/INTEGRATIONS.md §3.2, §5; milestone int-1).

Ported from ``backend/tests/test_settings_access.py`` (the telephony cases),
``test_client_get_value.py:81-93``, ``test_singleton_names.py:21-24`` and
``test_phase7_review_fixes.py:50``, ``:84``, ``:94``, ``:104`` (REBUILD_PLAN S14).
`/api/resource/CRM Twilio Settings/CRM Twilio Settings` and `frappe.client.set_value` on it are
`GET`/`PATCH /api/v1/twilio-settings/`, `get_single_value` is its `value/`. The old fixtures
created the rows; here the data migration has written them. The old list case
(`test_the_list_route_hides_them_too`) has no route to port to: the root is the record itself.

New: PE-69 (the three credentials), the callers on every route, the rows' migration.
"""

import importlib

import pytest
from django.db import connection
from django.db.migrations.loader import MigrationLoader

from core import secrets
from core.models import Version
from integrations.models import CRMExotelSettings, CRMTwilioSettings

pytestmark = pytest.mark.django_db

TWILIO = "/api/v1/twilio-settings/"
EXOTEL = "/api/v1/exotel-settings/"
#: The telephony settings' managers, and the callers they refuse.
CALLERS = {
    "norole": False,
    "sales_user": False,
    "sales_manager": True,
    "system_manager": True,
    "administrator_by_name": True,
}


@pytest.fixture
def manager(make_user):
    return make_user("mgr@example.com", roles=["Sales Manager"])


@pytest.fixture
def twilio(administrator):
    row = CRMTwilioSettings.objects.get()
    row.enabled = True
    row.account_sid = "ACxxxx"
    row.api_key = "SKxxxx"
    row.api_secret = "the-api-secret"
    row.auth_token = "the-auth-token"
    row.twiml_sid = "APxxxx"
    row.save(user=administrator)
    return row


@pytest.fixture
def exotel(administrator):
    row = CRMExotelSettings.objects.get()
    row.enabled = True
    row.account_sid = "exo-account"
    row.api_key = "exo-key"
    row.api_token = "the-api-token"
    row.webhook_verify_token = "the-webhook-secret"
    row.save(user=administrator)
    return row


@pytest.fixture
def caller(make_user, administrator):
    def _caller(name):
        if name == "administrator_by_name":
            administrator.groups.clear()
            administrator.clear_roles_cache()
            return administrator
        roles = {
            "norole": [],
            "sales_user": ["Sales User"],
            "sales_manager": ["Sales Manager"],
            "system_manager": ["System Manager"],
        }[name]
        return make_user(f"{name}@example.com", roles=roles)

    return _caller


# --- ported: managers only ---------------------------------------------------------------


@pytest.mark.parametrize("path", [TWILIO, EXOTEL])
def test_an_ordinary_user_cannot_read_telephony_settings(alice, twilio, exotel, api_as, path):
    assert api_as(alice).get(path).status_code == 403


def test_an_ordinary_user_cannot_rewrite_the_telephony_credentials(alice, twilio, api_as):
    """`PUT` on the old resource and `frappe.client.set_value` are this one PATCH."""
    response = api_as(alice).patch(TWILIO, {"account_sid": "another-account"}, format="json")
    assert response.status_code == 403

    twilio.refresh_from_db()
    assert twilio.account_sid == "ACxxxx"


def test_a_manager_can_read_and_write_them(manager, twilio, api_as):
    body = api_as(manager).get(TWILIO)
    assert body.status_code == 200
    assert body.json()["message"]["account_sid"] == "ACxxxx"

    response = api_as(manager).patch(TWILIO, {"record_calls": True}, format="json")
    assert response.status_code == 200
    assert response.json()["message"]["record_calls"] is True


def test_the_webhook_token_is_served_to_a_manager(manager, exotel, api_as):
    """`test_the_webhook_token_is_never_served`: the manager who sets it reads it back; no one
    else reaches the record."""
    body = api_as(manager).get(EXOTEL).json()["message"]
    assert body["webhook_verify_token"] == "the-webhook-secret"


def test_the_row_rules_apply_to_one_value(api_as, alice):
    """`test_client_get_value.py:81-93`."""
    response = api_as(alice).get(f"{TWILIO}value/", {"field": "enabled"})
    assert response.status_code == 403, response.content[:300]


def test_a_loaded_singleton_is_named_after_its_doctype(administrator):
    assert CRMTwilioSettings.load(user=administrator).pk == "CRM Twilio Settings"
    assert CRMExotelSettings.load(user=administrator).pk == "CRM Exotel Settings"


@pytest.mark.parametrize(
    "path,field,value",
    [
        (EXOTEL, "webhook_verify_token", "the-webhook-secret"),
        (EXOTEL, "account_sid", "exo-account"),
        (TWILIO, "api_key", "SKxxxx"),
        (TWILIO, "twiml_sid", "APxxxx"),
    ],
)
def test_value_follows_the_records_rule(
    twilio, exotel, alice, manager, api_as, path, field, value
):
    """`test_phase7_review_fixes.py:50-112`, the `get_single_value` cases."""
    refused = api_as(alice).get(f"{path}value/", {"field": field})
    assert refused.status_code == 403 and value not in refused.content.decode()
    assert api_as(manager).get(f"{path}value/", {"field": field}).json() == {"message": value}


@pytest.mark.parametrize(
    "path,field", [(TWILIO, "auth_token"), (TWILIO, "api_secret"), (EXOTEL, "api_token")]
)
def test_value_refuses_a_secret_to_everyone(twilio, exotel, administrator, api_as, path, field):
    response = api_as(administrator).get(f"{path}value/", {"field": field})
    assert response.status_code == 403
    assert response.json()["message"] == f"Field '{field}' is not readable"


# --- ported: encryption at rest ------------------------------------------------------------


@pytest.mark.parametrize(
    "model,fieldname,value",
    [
        (CRMTwilioSettings, "api_secret", "the-api-secret"),
        (CRMTwilioSettings, "auth_token", "the-auth-token"),
        (CRMExotelSettings, "api_token", "the-api-token"),
    ],
)
def test_telephony_credentials_are_not_stored_in_plain_text(
    twilio, exotel, model, fieldname, value
):
    stored = model.objects.values_list(fieldname, flat=True).first()

    assert stored != value
    assert value not in stored
    assert secrets.is_encrypted(stored)


def test_a_credential_round_trips(twilio):
    twilio.refresh_from_db()
    assert twilio.get_password("auth_token") == "the-auth-token"


def test_saving_twice_does_not_double_encrypt(twilio, administrator):
    twilio.record_calls = True
    twilio.save(user=administrator)
    twilio.refresh_from_db()

    assert twilio.get_password("api_secret") == "the-api-secret"


# --- new: the callers ----------------------------------------------------------------------


@pytest.mark.parametrize("name", CALLERS)
@pytest.mark.parametrize("path", [TWILIO, EXOTEL])
def test_who_reads_and_writes_the_settings(caller, api_as, path, name):
    client = api_as(caller(name))
    expected = 200 if CALLERS[name] else 403
    assert client.get(path).status_code == expected
    assert client.patch(path, {"enabled": True}, format="json").status_code == expected
    assert client.get(f"{path}value/", {"field": "enabled"}).status_code == expected


@pytest.mark.parametrize("path", [TWILIO, EXOTEL])
def test_signed_out_and_the_methods_not_served(api, administrator, api_as, path):
    assert api.get(path).status_code == 401
    client = api_as(administrator)
    assert client.post(path, {"enabled": True}, format="json").status_code == 405
    assert client.delete(path).status_code == 405


# --- new: PE-69 ----------------------------------------------------------------------------


@pytest.mark.parametrize(
    "path,model,fieldname,old",
    [
        (TWILIO, CRMTwilioSettings, "auth_token", "the-auth-token"),
        (TWILIO, CRMTwilioSettings, "api_secret", "the-api-secret"),
        (EXOTEL, CRMExotelSettings, "api_token", "the-api-token"),
    ],
)
def test_a_credential_is_stored_as_sent_and_never_answered(
    twilio, exotel, manager, api_as, path, model, fieldname, old
):
    client = api_as(manager)
    response = client.patch(path, {fieldname: "  new *value*  "}, format="json")
    assert response.status_code == 200, response.content[:300]
    assert fieldname not in response.json()["message"]
    assert "new *value*" not in response.content.decode()
    assert fieldname not in client.get(path).json()["message"]
    assert model.objects.get().get_password(fieldname) == "  new *value*  "

    for kept in ("", None):
        assert client.patch(path, {fieldname: kept}, format="json").status_code == 200
        assert model.objects.get().get_password(fieldname) == "  new *value*  "
    # The mask a settings screen might send back is a value like any other.
    client.patch(path, {fieldname: "*****"}, format="json")
    assert model.objects.get().get_password(fieldname) == "*****"


def test_a_long_credential_is_refused_without_its_value(twilio, manager, api_as):
    response = api_as(manager).patch(
        TWILIO, {"auth_token": "t" * 141, "record_calls": True}, format="json"
    )
    assert response.status_code == 417
    body = response.json()
    assert body["message"] == (
        "CRM Twilio Settings CRM Twilio Settings: '<strong>Auth Token</strong>' will get "
        "truncated, as max characters allowed is 140"
    )
    assert "ttt" not in response.content.decode()
    twilio.refresh_from_db()
    assert (twilio.get_password("auth_token"), twilio.record_calls) == ("the-auth-token", False)

    longest = "\N{GRINNING FACE}" * 140
    assert api_as(manager).patch(TWILIO, {"auth_token": longest}, format="json").status_code == 200
    assert CRMTwilioSettings.objects.get().get_password("auth_token") == longest


def test_an_account_change_is_recorded_without_the_secrets(twilio, manager, api_as):
    """`TRACKED_FIELDS`: who changed the account and when."""
    api_as(manager).patch(
        TWILIO, {"account_sid": "ACnew", "auth_token": "another-token"}, format="json"
    )
    version = Version.objects.filter(ref_doctype="CRM Twilio Settings").latest("creation")
    assert version.owner_id == manager.name
    assert version.changes() == [["account_sid", "ACxxxx", "ACnew"]]


# --- new: the rows -------------------------------------------------------------------------


def test_the_migration_writes_both_rows_blank_and_leaves_one_that_exists():
    name = "0002_telephony_settings_rows"
    migration = importlib.import_module(f"integrations.migrations.{name}")
    apps = MigrationLoader(connection).project_state(("integrations", name)).apps
    CRMTwilioSettings.objects.all().delete()
    CRMExotelSettings.objects.update(account_sid="kept")

    migration.write_rows(apps, None)

    row = CRMTwilioSettings.objects.get()
    assert (row.pk, row.enabled, row.account_sid) == ("CRM Twilio Settings", False, "")
    assert (row.owner_id, row.modified_by_id) == ("Administrator", "Administrator")
    assert row.creation == row.modified is not None
    assert CRMExotelSettings.objects.get().account_sid == "kept"
