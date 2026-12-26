"""A User's `user_emails` (their send-from accounts) are read by the user themself, System
Manager and Administrator; any other reader of a User record reads `[]` (A-90 item 5;
Codex R-11; PE-27). New: no old test covers it.
"""

from urllib.parse import quote

import pytest

from configuration.models import EmailAccount, UserEmail

pytestmark = pytest.mark.django_db
USERS = "/api/v1/users/"


@pytest.fixture
def ada(make_user, administrator):
    user = make_user("ada@example.com", email="ada@example.com")
    account = EmailAccount(email_account_name="Ada Mail", email_id="ada@example.com")
    account.save(user=administrator)
    if not UserEmail.objects.filter(parent_user=user).exists():
        UserEmail(parent_user=user, email_account=account, idx=1).save(user=administrator)
    return user


def emails(client, user):
    response = client.get(f"{USERS}{quote(user.pk)}/")
    assert response.status_code == 200, response.content[:300]
    return response.json()["message"]["user_emails"]


def test_a_colleague_reads_no_send_from_accounts(auth_api, ada):
    assert emails(auth_api, ada) == []


def test_the_user_reads_their_own(api_as, ada):
    assert len(emails(api_as(ada), ada)) == 1


def test_the_list_refuses_user_emails_as_a_field(auth_api, ada):
    """It is a child table, not a column, so the list and `value/` never select it (A-91)."""
    assert auth_api.get(USERS, {"fields": '["name", "user_emails"]'}).status_code >= 400


@pytest.mark.parametrize("who", ["system_manager", "administrator"])
def test_a_system_manager_or_administrator_reads_them(api_as, make_user, administrator, ada, who):
    caller = administrator if who == "administrator" else make_user("sm@example.com", roles=["System Manager"])
    assert len(emails(api_as(caller), ada)) == 1
