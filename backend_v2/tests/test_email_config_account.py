"""A lead's mail and the settings-configured outgoing account (docs/FINDINGS.md 79;
specs/ACTIVITIES.md §4, §12; act-9).

Ported (REBUILD_PLAN S14) from `backend/tests/test_mail_config_account.py` `:233`, `:250`, `:262`,
`:282`, names, setups and expected answers unchanged (the account's own cases are
`core/tests/test_mail_config_account.py`, FOUNDATION and ACCOUNTS). The old `email.make` path is
`POST /api/v1/leads/<name>/send-email/`; `crm_app.communication` is `activities.mail`; the old
`session_user` blocks become `save(user=...)`.

The settings account's connection is Django's own `get_connection()`, which the test settings
(and the fixture below) point at locmem, so its sends reach `django.core.mail.outbox` through the
real `open_backend`. A saved account's connection would be SMTP, so the fixture patches that case
only, as the old one did.
"""

from urllib.parse import quote

import pytest
from django.core import mail
from django.test import override_settings

from activities import mail as communication_service
from activities.models import Communication
from configuration.models import EmailAccount
from sales.models import CRMLead, CRMLeadStatus

pytestmark = pytest.mark.django_db

HOST = "smtp.example.test"
FROM = "notifications@example.test"


@pytest.fixture(autouse=True)
def local_backend_for_saved_accounts(settings, monkeypatch):
    """A saved account's `open_backend` reaches for its relay; send it to locmem. The settings
    account keeps the real function: its `get_connection()` already is locmem here."""
    from django.core.mail.backends.locmem import EmailBackend

    settings.EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
    real = communication_service.open_backend

    def open_backend(account):
        if getattr(account, "from_site_config", False):
            return real(account)
        return EmailBackend()

    monkeypatch.setattr(communication_service, "open_backend", open_backend)


@pytest.fixture
def config_account():
    """`mail_server` set, and the rest pinned so a developer's `.env` cannot vary the From."""
    with override_settings(
        EMAIL_HOST=HOST,
        DEFAULT_FROM_EMAIL=FROM,
        EMAIL_SENDER_NAME="Frappe",
        EMAIL_ALWAYS_USE_ACCOUNT_EMAIL_ID_AS_SENDER=False,
    ):
        yield


@pytest.fixture
def outgoing_account(administrator):
    """A saved default-outgoing Email Account, as `test_email_make.py` builds one."""
    account = EmailAccount(
        email_account_name="Support",
        email_id="support@example.com",
        password="hunter2",
        smtp_server="smtp.example.com",
        smtp_port=587,
        use_tls=True,
        enable_outgoing=True,
        default_outgoing=True,
    )
    account.save(user=administrator)
    return account


@pytest.fixture
def alice_lead(alice):
    lead = CRMLead(first_name="Ada", lead_owner=alice, status=CRMLeadStatus.objects.get(pk="New"))
    lead.save(user=alice)
    return lead


def make_url(lead):
    return f"/api/v1/leads/{quote(str(lead.name))}/send-email/"


def _payload(**overrides):
    payload = {
        "subject": "Re: your quote",
        "content": "<p>We can do <b>400k</b>.</p>",
        "recipients": "buyer@example.test",
        "sender": "alice@example.com",
        "sender_full_name": "Alice",
        "send_email": 1,
        "now": 1,
    }
    payload.update(overrides)
    return payload


def test_a_lead_mail_falls_through_to_the_config_account(auth_api, alice_lead, config_account):
    """No saved account matches, so step 4 carries it - and the From is still the user's own."""
    response = auth_api.post(make_url(alice_lead), _payload(), format="json")
    assert response.status_code == 200, response.content[:300]

    assert len(mail.outbox) == 1
    message = mail.outbox[0]
    assert message.from_email == "Alice <alice@example.com>"
    assert message.to == ["buyer@example.test"]

    row = Communication.objects.get(pk=response.json()["message"]["name"])
    # Not stamped: the field names a row and the config account has none.
    assert row.email_account == ""
    assert row.communication_date is not None


def test_the_sender_flag_replaces_the_address_on_the_config_account(auth_api, alice_lead, config_account):
    """`replace_sender` (`email_body.py:300`) applies to the config account as to any other."""
    with override_settings(EMAIL_ALWAYS_USE_ACCOUNT_EMAIL_ID_AS_SENDER=True):
        response = auth_api.post(make_url(alice_lead), _payload(), format="json")

    assert response.status_code == 200
    assert mail.outbox[0].from_email == f"Alice <{FROM}>"


def test_a_saved_default_outgoing_account_wins_over_the_config_account(
    auth_api, alice_lead, config_account, outgoing_account
):
    """Step 3 before step 4 (`find_default_outgoing`, `email_account.py:537-538`). The saved
    account's sender flag is on so the From says which account carried the mail."""
    EmailAccount.objects.filter(pk=outgoing_account.name).update(always_use_account_email_id_as_sender=True)

    response = auth_api.post(make_url(alice_lead), _payload(), format="json")
    assert response.status_code == 200

    assert mail.outbox[0].from_email == "Alice <support@example.com>"
    row = Communication.objects.get(pk=response.json()["message"]["name"])
    assert row.email_account == outgoing_account.name


def test_the_queued_path_sends_through_the_config_account_too(auth_api, alice_lead, config_account):
    """`now=0`: `_send` accepts it, the task finds the same account again - nothing was
    stamped - and sends."""
    response = auth_api.post(make_url(alice_lead), _payload(now=0), format="json")
    assert response.status_code == 200

    assert len(mail.outbox) == 1
    assert mail.outbox[0].from_email == "Alice <alice@example.com>"
    row = Communication.objects.get(pk=response.json()["message"]["name"])
    assert row.email_account == ""
    assert row.communication_date is not None
