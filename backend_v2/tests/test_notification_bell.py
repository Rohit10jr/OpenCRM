"""The bell, mark-as-read and `notify_user`.

Ported from `backend/tests/test_notification_scope.py:1-67` (REBUILD_PLAN S14): the bell
is the caller's own (docs/FINDINGS.md 61). `crm.api.notifications.get_notifications`
becomes `GET /api/v1/notifications/inbox/`, `mark_as_read` `POST
/api/v1/notifications/mark-as-read/`; expected answers unchanged. The fourth old test (the
resource reads them all) is in `test_notification_resource.py`.

New, no old test: a System Manager's bell, the answer's shape, `hash`, the deal/lead
rewrite, the `doc` narrowing, `notify_user`'s two rules.
"""

import pytest

from notifications import services
from notifications.models import CRMNotification

pytestmark = pytest.mark.django_db

LIST = "/api/v1/notifications/inbox/"
MARK = "/api/v1/notifications/mark-as-read/"


def notify(to_user, from_user, text, saved_by, **values):
    values.setdefault("type", "Assignment")
    values.setdefault("notification_type_doctype", "CRM Lead")
    values.setdefault("notification_type_doc", "CRM-LEAD-0001")
    values.setdefault("reference_doctype", "CRM Lead")
    values.setdefault("reference_name", "CRM-LEAD-0001")
    notification = CRMNotification(
        from_user=from_user, to_user=to_user, message=text, notification_text=text, **values
    )
    notification.save(user=saved_by)
    return notification


@pytest.fixture
def notifications(administrator, alice, bob):
    return {
        "alice": notify(alice, administrator, "for alice", administrator),
        "bob": notify(bob, alice, "for bob", administrator),
        "admin": notify(administrator, alice, "for the administrator", administrator),
    }


def bell(client) -> list[dict]:
    response = client.get(LIST)
    assert response.status_code == 200, response.content[:300]
    return response.json()["message"]


def listed(client) -> list[str]:
    return [row["notification_text"] for row in bell(client)]


# --- test_notification_scope.py ------------------------------------------------------------


def test_an_administrator_sees_only_their_own(api_as, administrator, notifications):
    assert listed(api_as(administrator)) == ["for the administrator"]


def test_a_sales_user_sees_only_their_own(api_as, alice, bob, notifications):
    assert listed(api_as(alice)) == ["for alice"]
    assert listed(api_as(bob)) == ["for bob"]


def test_mark_all_as_read_touches_only_the_callers(api_as, administrator, notifications):
    response = api_as(administrator).post(MARK, {}, format="json")
    assert response.status_code == 200, response.content[:300]
    for row in notifications.values():
        row.refresh_from_db()
    assert notifications["admin"].read is True
    assert notifications["alice"].read is False
    assert notifications["bob"].read is False


# --- new ----------------------------------------------------------------------------------


def test_a_system_managers_bell_is_their_own_too(api_as, make_user, administrator, alice, notifications):
    manager = make_user("sysmgr@example.com", roles=["System Manager"])
    notify(manager, alice, "for the manager", administrator)
    assert listed(api_as(manager)) == ["for the manager"]
    api_as(manager).post(MARK, {}, format="json")
    notifications["alice"].refresh_from_db()
    assert notifications["alice"].read is False


def test_the_answer_has_the_old_twelve_keys_newest_first(api_as, administrator, alice, make_user):
    sender = make_user("sender@example.com", first_name="Ada", last_name="Lovelace")
    notify(alice, sender, "older", administrator)
    notify(alice, None, "newer", administrator, reference_doctype="CRM Deal", reference_name="D-1")
    rows = bell(api_as(alice))
    assert [row["notification_text"] for row in rows] == ["newer", "older"]
    assert set(rows[0]) == {
        "creation", "from_user", "type", "to_user", "read", "hash", "notification_text",
        "notification_type_doctype", "notification_type_doc", "reference_doctype",
        "reference_name", "route_name",
    }
    assert rows[0]["from_user"] == {"name": None, "full_name": None}
    assert (rows[0]["reference_doctype"], rows[0]["route_name"]) == ("deal", "Deal")
    assert rows[1]["from_user"] == {"name": sender.name, "full_name": sender.full_name}
    assert (rows[1]["reference_doctype"], rows[1]["route_name"]) == ("lead", "Lead")
    assert rows[1]["to_user"] == alice.name and rows[1]["read"] is False


@pytest.mark.parametrize(
    "values,expected",
    [
        ({"type": "Mention", "notification_type_doc": "c1"}, "#c1"),
        ({"type": "Mention", "notification_type_doc": ""}, ""),
        ({"type": "WhatsApp"}, "#whatsapp"),
        ({"type": "Assignment", "notification_type_doctype": "CRM Task"}, "#tasks"),
        (
            {"type": "Assignment", "notification_type_doctype": "CRM Task",
             "message": "Your assignment on task T has been removed by Ada"},
            "",
        ),
        ({"type": "Assignment", "notification_type_doctype": "CRM Lead"}, ""),
        ({"type": "Task"}, ""),
    ],
)
def test_the_hash_rule(values, expected):
    row = {"type": "", "notification_type_doc": "", "notification_type_doctype": "", "message": ""}
    row.update(values)
    assert services.get_hash(row) == expected


def test_mark_as_read_with_doc_narrows_to_that_thread(api_as, administrator, alice):
    # `comment` is the Comment foreign key since ACTIVITIES act-4: a real comment named `c1`
    # stands for the old plain name; the expected answers are unchanged.
    from activities.models import Comment

    comment = Comment(name="c1", content="hi")
    comment.save(user=administrator)
    by_comment = notify(alice, administrator, "a", administrator, comment=comment, notification_type_doc="x")
    by_doc = notify(alice, administrator, "b", administrator, notification_type_doc="c1")
    other = notify(alice, administrator, "c", administrator, notification_type_doc="c2")
    response = api_as(alice).post(MARK, {"doc": "c1"}, format="json")
    assert response.status_code == 200
    assert response.json() == {"message": None}
    read = {row.pk: row.read for row in CRMNotification.objects.all()}
    assert read == {by_comment.pk: True, by_doc.pk: True, other.pk: False}


def upstream_values(owner, assigned_to, **extra):
    values = {
        "owner": owner,
        "assigned_to": assigned_to,
        "notification_type": "Assignment",
        "message": "Ada assigned a CRM Lead L-1 to you",
        "notification_text": "<div>…</div>",
        "reference_doctype": "CRM Lead",
        "reference_docname": "L-1",
        "redirect_to_doctype": "CRM Lead",
        "redirect_to_docname": "L-1",
    }
    values.update(extra)
    return values


def test_notify_user_never_notifies_yourself(alice):
    assert services.notify_user(upstream_values(alice.name, alice.name), user=alice) is None
    assert not CRMNotification.objects.exists()


def test_notify_user_never_writes_the_same_notification_twice(alice, bob):
    first = services.notify_user(upstream_values(alice.name, bob.name), user=alice)
    assert first is not None
    assert (first.from_user_id, first.to_user_id, first.owner_id) == (alice.name, bob.name, alice.name)
    assert services.notify_user(upstream_values(alice.name, bob.name), user=alice) is None
    # Any value that differs is a new notification: the check is on the whole set.
    other = services.notify_user(upstream_values(alice.name, bob.name, message="other"), user=alice)
    assert other is not None
    assert CRMNotification.objects.count() == 2


def test_a_guest_has_no_bell(api):
    assert api.get(LIST).status_code == 401
    assert api.post(MARK, {}, format="json").status_code == 401
