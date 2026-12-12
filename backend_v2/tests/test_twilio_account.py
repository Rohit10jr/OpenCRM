"""Saving the Twilio settings sets the account up, and "Refresh Apps" (PE-78;
specs/INTEGRATIONS.md §5; milestone int-4). New: the old backend only stored the settings.

A small stand-in for Twilio answers the requests; nothing reaches the network.
"""

import pytest
import requests

from core import http
from core.models import Version
from integrations.models import CRMTwilioSettings

pytestmark = pytest.mark.django_db

SETTINGS = "/api/v1/twilio-settings/"
REFRESH = f"{SETTINGS}fetch-applications/"
ROOT = "https://api.twilio.com/2010-04-01/Accounts/AC1"
TOKEN = "the-token"


class _Answer:
    def __init__(self, body, status=200):
        self.body, self.status = body, status

    def raise_for_status(self):
        if self.status >= 400:
            raise requests.HTTPError(f"HTTP {self.status}")

    def json(self):
        return self.body


class Twilio:
    """One account, `AC1`, whose auth token is `the-token`."""

    def __init__(self):
        self.sent, self.apps, self.keys, self.failing = [], [], 0, set()
        #: The nth time (from 1) something is asked that fails, and what to look at meanwhile.
        self.failing_at, self.watch = {}, {}

    def request(self, method, url, **kwargs):
        self.sent.append((method, url, kwargs))
        what = (method, url.removeprefix(ROOT))
        if what in self.watch:
            self.watch[what]()
        if what in self.failing or self.asked().count(what) == self.failing_at.get(what):
            return _Answer({}, 500)
        if kwargs["auth"] != ("AC1", TOKEN):
            return _Answer({}, 401)
        if what == ("GET", ".json"):
            return _Answer({"sid": "AC1"})
        if what == ("POST", "/Keys.json"):
            self.keys += 1
            return _Answer({"sid": f"SK{self.keys}", "secret": f"secret-{self.keys}"}, 201)
        if what == ("GET", "/Applications.json"):
            named = kwargs["params"].get("FriendlyName", "")
            return _Answer({"applications": [a for a in self.apps if named in a["friendly_name"]]})
        if what == ("POST", "/Applications.json"):
            app = {"sid": f"AP{len(self.apps) + 1}", "friendly_name": kwargs["data"]["FriendlyName"]}
            self.apps.append(app)
            return _Answer(app, 201)
        raise AssertionError(what)

    def asked(self):
        return [(method, url.removeprefix(ROOT)) for method, url, _ in self.sent]


@pytest.fixture
def twilio(settings, monkeypatch):
    settings.ENABLE_TWILIO = True
    settings.SITE_URL = "https://crm.example.com"
    stand_in = Twilio()
    monkeypatch.setattr(http, "request", stand_in.request)
    return stand_in


@pytest.fixture
def client(make_user, api_as):
    client = api_as(make_user("mgr@example.com", roles=["Sales Manager"]))
    # A failure nothing translates is the server's error page, not the test's.
    client.raise_request_exception = False
    return client


@pytest.fixture
def ready(twilio, client):
    """Set up once, and what that asked forgotten."""
    assert save(client).status_code == 200
    twilio.sent.clear()
    return CRMTwilioSettings.objects.get()


def save(client, **values):
    values = values or {"enabled": True, "account_sid": "AC1", "auth_token": TOKEN}
    return client.patch(SETTINGS, values, format="json")


def stored():
    row = CRMTwilioSettings.objects.get()
    return (
        row.account_sid, row.api_key, row.get_password("api_secret"), row.twiml_sid, row.app_name,
        row.twilio_apps,
    )


def test_the_first_save_makes_the_key_and_the_application(twilio, client):
    response = save(client)
    assert response.status_code == 200, response.content[:300]
    body = response.json()["message"]
    assert (body["api_key"], body["twiml_sid"], body["app_name"], body["twilio_apps"]) == (
        "SK1", "AP1", "Frappe CRM", "Frappe CRM",
    )
    assert "api_secret" not in body and "secret-1" not in response.content.decode()
    assert stored() == ("AC1", "SK1", "secret-1", "AP1", "Frappe CRM", "Frappe CRM")
    assert twilio.asked() == [
        ("GET", ".json"),
        ("POST", "/Keys.json"),
        ("GET", "/Applications.json"),
        ("GET", "/Applications.json"),
        ("POST", "/Applications.json"),
        ("GET", ".json"),
        ("GET", "/Applications.json"),
    ]
    key, app = twilio.sent[1][2], twilio.sent[4][2]
    assert (key["data"], key["attempts"]) == ({"FriendlyName": "Frappe CRM"}, 1)
    assert (app["data"], app["attempts"]) == (
        {
            "FriendlyName": "Frappe CRM",
            "VoiceMethod": "POST",
            "VoiceUrl": "https://crm.example.com/api/v1/webhooks/twilio/voice/",
        },
        1,
    )


def test_the_settings_are_saved_before_the_key_is_made(twilio, client):
    """R-81c 2: checked first, then stored, then set up."""
    seen = {}

    def look(step):
        seen[step] = CRMTwilioSettings.objects.values_list("account_sid", "enabled").get()

    twilio.watch = {
        ("GET", ".json"): lambda: seen.setdefault("check", stored()[0]),
        ("POST", "/Keys.json"): lambda: look("key"),
    }
    assert save(client).status_code == 200
    assert seen == {"check": "", "key": ("AC1", True)}


def test_neither_secret_is_shown_anywhere(twilio, client, caplog):
    """R-81c 2: the answer, the record read back, the history rows and the log."""
    shown = save(client).content.decode() + client.get(SETTINGS).content.decode() + caplog.text
    versions = Version.objects.filter(ref_doctype="CRM Twilio Settings")
    shown += "".join(versions.values_list("data", flat=True))
    assert versions.exists()
    for secret in (TOKEN, "secret-1", "auth_token", "api_secret"):
        assert secret not in shown


def test_a_later_save_makes_nothing(twilio, client, ready):
    """With the stored credentials: the check, the application, the check, the names."""
    assert save(client, record_calls=True).status_code == 200
    assert twilio.asked() == [
        ("GET", ".json"), ("GET", "/Applications.json"), ("GET", ".json"), ("GET", "/Applications.json"),
    ]
    assert {kwargs["auth"] for _, _, kwargs in twilio.sent} == {("AC1", TOKEN)}
    assert [kwargs.get("params") for _, _, kwargs in twilio.sent] == [
        None, {"PageSize": 1000, "FriendlyName": "Frappe CRM"}, None, {"PageSize": 1000},
    ]
    assert stored() == ("AC1", "SK1", "secret-1", "AP1", "Frappe CRM", "Frappe CRM")


def test_the_application_the_settings_name_is_used(twilio, client, ready):
    """Its name, else "Frappe CRM"; a name no application has falls back, and one that only
    holds the name is not it."""
    twilio.apps += [{"sid": "AP2", "friendly_name": "Sales line"}]
    twilio.apps.insert(0, {"sid": "AP0", "friendly_name": "Old Sales line"})
    assert save(client, app_name="Sales line").status_code == 200
    assert stored()[3:] == ("AP2", "Sales line", "Old Sales line,Frappe CRM,Sales line")
    assert save(client, app_name="Nobody").status_code == 200
    assert stored()[3:5] == ("AP1", "Frappe CRM")


def test_another_account_gets_its_own_key(twilio, client, ready, monkeypatch):
    CRMTwilioSettings.objects.update(account_sid="AC0")
    assert save(client, account_sid="AC1").status_code == 200
    assert stored()[:3] == ("AC1", "SK2", "secret-2")


@pytest.mark.parametrize(
    "values", [{"auth_token": "wrong"}, {"account_sid": "AC9"}, {"auth_token": "wrong", "enabled": False}]
)
def test_an_account_twilio_does_not_know_is_refused(twilio, client, ready, values):
    before = stored()
    response = save(client, **values)
    assert response.status_code == 417
    assert response.json()["message"] == "Invalid Account SID or Auth Token."
    assert stored() == before
    assert CRMTwilioSettings.objects.get().get_password("auth_token") == TOKEN


def test_an_account_with_no_token_is_refused_without_asking(twilio, client):
    assert save(client, account_sid="AC1").json()["message"] == "Invalid Account SID or Auth Token."
    assert twilio.sent == []


def test_a_value_that_is_refused_asks_nothing(twilio, client):
    assert save(client, account_sid="AC1", auth_token="t" * 141).status_code == 417
    assert twilio.sent == []


def test_a_key_that_cannot_be_made_stores_nothing(twilio, client):
    twilio.failing.add(("POST", "/Keys.json"))
    response = save(client)
    assert response.status_code == 417
    assert response.json()["message"] == "Twilio API credential creation error."
    assert stored() == ("", "", "", "", "", "")


@pytest.mark.parametrize(
    "step,occurrence,status",
    [
        (("GET", "/Applications.json"), 1, 500),
        (("POST", "/Applications.json"), 1, 500),
        (("GET", ".json"), 2, 417),
        (("GET", "/Applications.json"), 3, 500),
    ],
)
def test_a_failure_after_the_key_rolls_this_side_back(
    twilio, client, caplog, step, occurrence, status
):
    """The application asked for, made, the second check, the names. Twilio keeps the key; the
    next save, with none stored, makes another."""
    twilio.failing_at[step] = occurrence
    response = save(client)
    assert response.status_code == status
    if status == 417:
        assert response.json()["message"] == "Invalid Account SID or Auth Token."
    for secret in (TOKEN, "secret-1"):
        assert secret not in response.content.decode() + caplog.text
    assert stored() == ("", "", "", "", "", "")
    assert not Version.objects.filter(ref_doctype="CRM Twilio Settings").exists()
    assert twilio.keys == 1

    twilio.failing_at.clear()
    assert save(client).status_code == 200
    assert stored()[1] == "SK2"


def test_with_the_switch_off_or_no_account_the_settings_are_only_stored(twilio, client, settings):
    assert save(client, record_calls=True).status_code == 200
    settings.ENABLE_TWILIO = False
    assert save(client).status_code == 200
    assert twilio.sent == []
    assert stored() == ("AC1", "", "", "", "", "")


def test_many_applications_fit(twilio, client):
    twilio.apps = [{"sid": f"AP{n}", "friendly_name": f"{n:064d}"} for n in range(1000)]
    assert save(client).status_code == 200
    assert len(stored()[5].split(",")) == 1001
    assert twilio.sent[-1][2]["params"] == {"PageSize": 1000}


# --- Refresh Apps -----------------------------------------------------------------------------


def test_refresh_lists_the_applications(twilio, client, ready):
    twilio.apps.append({"sid": "AP2", "friendly_name": "Sales line"})
    response = client.post(REFRESH, {}, format="json")
    assert (response.status_code, response.json()) == (200, {"message": None})
    assert stored() == ("AC1", "SK1", "secret-1", "AP1", "Frappe CRM", "Frappe CRM,Sales line")
    assert twilio.asked() == [("GET", ".json"), ("GET", "/Applications.json")]


def test_refreshs_refusals(twilio, client, settings):
    empty = client.post(REFRESH, {}, format="json")
    assert (empty.status_code, empty.json()["message"]) == (417, "Invalid Account SID or Auth Token.")
    settings.ENABLE_TWILIO = False
    off = client.post(REFRESH, {}, format="json")
    assert (off.status_code, off.json()["message"]) == (417, "Twilio configuration is missing")
    assert twilio.sent == []


@pytest.mark.parametrize(
    "roles,expected",
    [([], 403), (["Sales User"], 403), (["Sales Manager"], 200), (["System Manager"], 200), (None, 200)],
)
def test_who_refreshes(
    twilio, ready, make_user, administrator, api_as, api, settings, roles, expected
):
    if roles is None:
        administrator.groups.clear()
        administrator.clear_roles_cache()
        user = administrator
    else:
        user = make_user("caller@example.com", roles=roles)
    assert api_as(user).post(REFRESH, {}, format="json").status_code == expected
    assert bool(twilio.sent) is (expected == 200)
    assert api.post(REFRESH, {}, format="json").status_code == 401
    assert api_as(user).get(REFRESH).status_code == 405
    # The rule is asked before the switch.
    settings.ENABLE_TWILIO = False
    assert api_as(user).post(REFRESH, {}, format="json").status_code == (
        417 if expected == 200 else 403
    )
