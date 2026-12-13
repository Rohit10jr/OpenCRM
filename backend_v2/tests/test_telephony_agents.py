"""CRM Telephony Agent, its phone table and its rename (specs/INTEGRATIONS.md §3.2, §5;
milestone int-1).

Ported from ``backend/tests/test_route_surface_review.py:187-200`` (REBUILD_PLAN S14).
New: who may use it (PE-91), the numbers kept in step (PE-92, upstream's
`crm_telephony_agent.py:33-80`), the rename (PE-31), and `get_users`' `is_telephony_agent`.
"""

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile

from accounts.models import User
from activities.models import File
from integrations.models import CRMTelephonyAgent, CRMTelephonyPhone

pytestmark = pytest.mark.django_db

AGENTS = "/api/v1/telephony-agents/"
CALLERS = {
    "norole": False,
    "sales_user": True,
    "sales_manager": True,
    "system_manager": True,
    "administrator_by_name": True,
}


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


@pytest.fixture
def agent(bob, administrator):
    row = CRMTelephonyAgent(user=bob, mobile_no="+911", twilio_number="+15550001")
    row.save(user=administrator)
    return row


def numbers(agent):
    return [
        (row.idx, row.number, row.is_primary)
        for row in CRMTelephonyPhone.objects.filter(parent_agent=agent).order_by("idx")
    ]


# --- ported --------------------------------------------------------------------------------


def test_a_sales_user_can_create_and_read_an_agent(auth_api, alice):
    response = auth_api.post(AGENTS, {"user": alice.name}, format="json")
    assert response.status_code == 200, response.content[:300]
    body = response.json()["message"]
    assert (body["name"], body["user"], body["user_name"]) == (alice.name, alice.name, alice.full_name)
    assert (body["call_receiving_device"], body["default_medium"]) == ("Computer", "")
    assert auth_api.get(f"{AGENTS}{alice.name}/").status_code == 200


# --- new: who (PE-91) ----------------------------------------------------------------------


@pytest.mark.parametrize("name", CALLERS)
def test_who_uses_the_agents(caller, agent, api_as, make_user, name):
    user = caller(name)
    client, allowed = api_as(user), CALLERS[name]
    other = make_user("other@example.com")
    record = f"{AGENTS}{agent.pk}/"

    listed = client.get(AGENTS)
    assert listed.status_code == 200
    assert [row["name"] for row in listed.json()["message"]] == ([agent.pk] if allowed else [])

    expected = 200 if allowed else 403
    assert client.get(record).status_code == expected
    assert client.patch(record, {"exotel_number": "080"}, format="json").status_code == expected
    assert client.post(AGENTS, {"user": other.name}, format="json").status_code == expected
    assert client.delete(record).status_code in ((200, 202) if allowed else (403,))
    assert CRMTelephonyAgent.objects.filter(pk=agent.pk).exists() is not allowed


@pytest.mark.parametrize("name", CALLERS)
def test_who_uses_the_agents_other_actions(
    caller, agent, api_as, make_user, settings, tmp_path, name
):
    """The same rule on every routed action (R-79b 1)."""
    settings.MEDIA_ROOT = tmp_path
    client, allowed = api_as(caller(name)), CALLERS[name]
    record, expected = f"{AGENTS}{agent.pk}/", 200 if allowed else 403

    query = {"fieldname": "twilio_number", "filters": agent.pk}
    value = client.get(f"{AGENTS}value/", query).json()["message"]
    assert value == ({"twilio_number": "+15550001"} if allowed else {})
    for found in (
        client.get(f"{AGENTS}search/", {"txt": "bob"}),
        client.post(f"{AGENTS}search/", {"txt": "bob"}, format="json"),
    ):
        assert found.status_code == 200
        assert bool(found.json()["message"]) is allowed

    assert client.get(f"{record}permissions/").status_code == expected
    assert client.get(f"{record}assigned-users/").status_code == expected
    attached = File.objects.filter(attached_to_doctype="CRM Telephony Agent", attached_to_name=agent.pk)
    sent = client.post(
        f"{AGENTS}upload/",
        {"file": SimpleUploadedFile("zz.txt", b"zz"), "docname": agent.pk},
        format="multipart",
    )
    assert (sent.status_code, attached.count()) == (expected, int(allowed))
    removed = client.post(f"{record}delete-attachment/", {"file_url": "/files/none"}, format="json")
    assert removed.status_code == expected

    make_user("new@example.com")
    renamed = client.post(f"{record}rename/", {"new_name": "new@example.com"}, format="json")
    assert renamed.status_code == (200 if allowed else 417)
    assert CRMTelephonyAgent.objects.get().user_id == ("new@example.com" if allowed else agent.pk)


def test_the_rename_asks_the_same_rule(caller, agent, api_as, make_user):
    make_user("new@example.com")
    response = api_as(caller("norole")).post(
        f"{AGENTS}{agent.pk}/rename/", {"new_name": "nobody@example.com"}, format="json"
    )
    assert response.status_code == 417
    assert response.json()["message"] == (
        f"You need write permission on CRM Telephony Agent {agent.pk} to rename"
    )
    assert CRMTelephonyAgent.objects.get().user_id == agent.pk


# --- new: the rename (PE-31) ----------------------------------------------------------------


def test_a_rename_moves_the_agent_to_the_new_user(auth_api, agent, make_user):
    make_user("new@example.com", first_name="New")
    response = auth_api.post(
        f"{AGENTS}{agent.pk}/rename/", {"new_name": "new@example.com"}, format="json"
    )
    assert response.status_code == 200, response.content[:300]
    assert response.json()["message"] == "new@example.com"
    row = CRMTelephonyAgent.objects.get()
    assert (row.pk, row.user_id, row.twilio_number) == (
        "new@example.com", "new@example.com", "+15550001",
    )
    assert numbers(row) == [(1, "+911", True)]


def test_a_rename_to_no_user_is_refused_before_anything_is_written(auth_api, agent):
    response = auth_api.post(
        f"{AGENTS}{agent.pk}/rename/", {"new_name": "nobody@example.com"}, format="json"
    )
    assert response.status_code == 417
    body = response.json()
    assert (body["exc_type"], body["message"]) == (
        "LinkValidationError", "Could not find User: nobody@example.com",
    )
    assert CRMTelephonyAgent.objects.get().pk == agent.pk


def test_deleting_the_user_deletes_the_agent(agent, bob):
    User.objects.filter(pk=bob.pk).delete()
    assert not CRMTelephonyAgent.objects.exists()
    assert not CRMTelephonyPhone.objects.exists()


# --- new: the numbers in step (PE-92) --------------------------------------------------------


def test_a_new_agents_number_is_its_primary_row(auth_api, alice):
    response = auth_api.post(AGENTS, {"user": alice.name, "mobile_no": "+911"}, format="json")
    assert response.status_code == 200, response.content[:300]
    rows = response.json()["message"]["phone_nos"]
    assert [(row["number"], row["is_primary"]) for row in rows] == [("+911", True)]


def test_a_new_agent_takes_its_number_from_the_primary_row(auth_api, alice):
    response = auth_api.post(
        AGENTS,
        {
            "user": alice.name,
            "mobile_no": "+911",
            "phone_nos": [{"number": "+912"}, {"number": "+913", "is_primary": True}],
        },
        format="json",
    )
    assert response.json()["message"]["mobile_no"] == "+913"
    assert numbers(alice.name) == [(1, "+912", False), (2, "+913", True)]


def test_a_changed_number_replaces_the_old_row(auth_api, agent):
    response = auth_api.patch(f"{AGENTS}{agent.pk}/", {"mobile_no": "+912"}, format="json")
    assert response.json()["message"]["mobile_no"] == "+912"
    assert numbers(agent) == [(1, "+912", True)]

    auth_api.patch(f"{AGENTS}{agent.pk}/", {"mobile_no": ""}, format="json")
    agent.refresh_from_db()
    assert (agent.mobile_no, numbers(agent)) == ("", [])


def test_the_primary_row_sets_the_number(auth_api, agent):
    rows = [{"number": "+911"}, {"number": "+914", "is_primary": True}]
    body = auth_api.patch(f"{AGENTS}{agent.pk}/", {"phone_nos": rows}, format="json").json()
    assert body["message"]["mobile_no"] == "+914"

    body = auth_api.patch(
        f"{AGENTS}{agent.pk}/", {"phone_nos": [{"number": "+911"}]}, format="json"
    ).json()
    assert body["message"]["mobile_no"] == ""


def test_two_primary_rows_are_refused(auth_api, agent):
    rows = [{"number": "+914", "is_primary": True}, {"number": "+915", "is_primary": True}]
    response = auth_api.patch(f"{AGENTS}{agent.pk}/", {"phone_nos": rows}, format="json")
    assert response.status_code == 417
    assert response.json()["message"] == (
        "Only one <strong>Mobile No</strong> can be set as primary."
    )
    agent.refresh_from_db()
    assert (agent.mobile_no, numbers(agent)) == ("+911", [(1, "+911", True)])


# --- new: the user directory (ACCOUNTS §8) ---------------------------------------------------


def test_get_users_marks_the_agents(auth_api, alice, agent):
    users, _ = auth_api.get("/api/v1/users/directory/").json()["message"]
    flags = {row["name"]: row["is_telephony_agent"] for row in users}
    assert (flags[agent.pk], flags[alice.name]) == (True, False)
