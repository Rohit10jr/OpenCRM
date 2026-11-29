"""The CRM Notification resource: its rules, its routes and its links.

Ported from `backend/tests/test_permissions.py:344-530` (the CRM Notification block),
`test_notification_scope.py:70-75`, `test_phase3_endpoints.py:1245-1252` and
`test_rename.py:95-109` (REBUILD_PLAN S14); expected answers unchanged.
`fetch_rows("CRM Notification", ...)` under a session user becomes the resource's list as
that user; `/api/resource/CRM Notification` becomes `/api/v1/notifications/`, its create
answers the collection route's 200 and `frappe.client.insert` is that create.
`test_leads_are_still_creatable` (`:423`) is SALES'.

New, no old test: PE-44 (readdressing), PE-45 (deleting a named user), the rename route
(PE-24), the linked-document hooks, the model against upstream's fields.
"""

import json

import pytest

from accounts.models import CRMSalesHierarchy
from configuration.models import FCRMSettings
from contacts.models import Contact
from notifications.models import CRMNotification
from notifications.views import CRMNotificationViewSet

pytestmark = pytest.mark.django_db
NOTIFICATIONS = "/api/v1/notifications/"


def notify(to_user, saved_by, **values):
    notification = CRMNotification(type=values.pop("type", "Mention"), to_user=to_user, **values)
    notification.save(user=saved_by)
    return notification


def listed(client) -> set[str]:
    response = client.get(NOTIFICATIONS, {"fields": '["name"]', "limit_page_length": 0})
    assert response.status_code == 200, response.content[:300]
    return {row["name"] for row in response.json()["message"]}


@pytest.fixture
def users(make_user, alice, bob):
    """The old fixture's actors: a rep, their boss, an outsider and a System Manager."""
    return {
        "rep": alice,
        "boss": make_user("boss@example.com", roles=["Sales Manager"]),
        "manager": make_user("manager@example.com", roles=["Sales Manager"]),
        "outsider": bob,
        "sysmgr": make_user("sysmgr@example.com", roles=["System Manager"]),
    }


@pytest.fixture
def notifications(users, administrator):
    return {
        "for_rep": notify(users["rep"], administrator),
        "for_boss": notify(users["boss"], administrator),
    }


# --- test_permissions.py: CRM Notification uses its own rule ---------------------------------


def test_notification_is_visible_only_to_its_recipient(api_as, notifications, users):
    assert listed(api_as(users["rep"])) == {notifications["for_rep"].name}


def test_notification_uses_its_own_rule_not_the_hierarchy_one(
    api_as, notifications, users, administrator
):
    """A manager does **not** see their subtree's notifications."""
    FCRMSettings.objects.update(enable_sales_hierarchy=True)
    top = CRMSalesHierarchy(user=users["manager"])
    top.save(user=administrator)
    CRMSalesHierarchy(user=users["rep"], reports_to=top).save(user=administrator)
    assert listed(api_as(users["manager"])) == set()


def test_notification_create_is_denied(notifications, users):
    """`crm_notification.py:52-53` returns **False**, the opposite of lead/deal."""
    rule = CRMNotificationViewSet.has_object_rule
    assert rule(users["rep"], notifications["for_rep"], "create") is False


def test_notification_cannot_be_created_over_http(api_as, users):
    response = api_as(users["rep"]).post(
        NOTIFICATIONS, {"type": "Mention", "to_user": users["boss"].name}, format="json"
    )
    assert response.status_code == 403
    assert response.json()["exc_type"] == "PermissionError"
    assert not CRMNotification.objects.filter(to_user=users["boss"]).exists()


def test_a_system_manager_may_still_create_a_notification(api_as, users):
    response = api_as(users["sysmgr"]).post(
        NOTIFICATIONS, {"type": "Mention", "to_user": users["boss"].name}, format="json"
    )
    assert response.status_code == 200, response.content[:300]
    assert CRMNotification.objects.filter(to_user=users["boss"]).exists()


def test_notification_system_manager_sees_all(api_as, notifications, users):
    assert len(listed(api_as(users["sysmgr"]))) == 2


def test_to_user_is_not_nullable_which_is_what_makes_the_blank_branch_unreachable():
    field = CRMNotification._meta.get_field("to_user")
    assert field.null is False, (
        "to_user became nullable: the record rule's blank-recipient branch is now reachable. "
        "Fix the rule before relaxing this column."
    )


def test_list_and_object_agree_for_every_real_notification(api_as, notifications, users):
    for actor in ("rep", "boss", "outsider"):
        user = users[actor]
        names = listed(api_as(user))
        for notification in notifications.values():
            allowed = CRMNotificationViewSet.has_object_rule(user, notification, "read")
            assert allowed == (notification.name in names), f"{actor} disagrees on {notification.name}"


class _Recipientless:
    to_user_id = None


def test_notification_without_a_recipient_is_denied(users):
    """Upstream returns True (`crm_notification.py:55-56`); denying makes the record rule
    agree with the list rule, and no saved row can reach it."""
    assert CRMNotificationViewSet.has_object_rule(users["outsider"], _Recipientless(), "read") is False


def test_notification_list_and_object_rules_agree_on_a_blank_recipient(users):
    condition = CRMNotificationViewSet.list_rule(users["outsider"])
    assert "to_user" in str(condition)
    assert CRMNotificationViewSet.has_object_rule(users["outsider"], _Recipientless(), "read") is False


# --- test_notification_scope.py:70: the resource is the rule's, not the bell's --------------


def test_the_resource_route_still_lets_an_administrator_read_them_all(
    api_as, administrator, alice, bob
):
    notify(alice, administrator)
    notify(bob, alice)
    notify(administrator, alice)
    assert len(listed(api_as(administrator))) == 3


# --- the record routes --------------------------------------------------------------------


def test_someone_elses_notification_cannot_be_read_changed_or_deleted(api_as, notifications, users):
    client = api_as(users["outsider"])
    name = notifications["for_rep"].name
    assert client.get(f"{NOTIFICATIONS}{name}/").status_code == 403
    assert client.patch(f"{NOTIFICATIONS}{name}/", {"read": True}, format="json").status_code == 403
    assert client.delete(f"{NOTIFICATIONS}{name}/").status_code == 403
    assert CRMNotification.objects.filter(pk=name, read=False).exists()


def test_the_recipient_reads_marks_and_deletes_their_own(api_as, notifications, users):
    client = api_as(users["rep"])
    name = notifications["for_rep"].name
    assert client.get(f"{NOTIFICATIONS}{name}/").status_code == 200
    assert client.patch(f"{NOTIFICATIONS}{name}/", {"read": True}, format="json").status_code == 200
    assert CRMNotification.objects.get(pk=name).read is True
    assert client.delete(f"{NOTIFICATIONS}{name}/").status_code == 200
    assert not CRMNotification.objects.filter(pk=name).exists()


# --- PE-44: a recipient may not readdress a notification ------------------------------------


def test_pe44_the_recipient_cannot_move_a_notification_into_another_bell(api_as, notifications, users):
    name = notifications["for_rep"].name
    response = api_as(users["rep"]).patch(
        f"{NOTIFICATIONS}{name}/",
        {"to_user": users["boss"].name, "message": "forged"},
        format="json",
    )
    assert response.status_code == 403
    assert response.json()["message"] == "Not permitted to move CRM Notification there"
    row = CRMNotification.objects.get(pk=name)
    assert (row.to_user_id, row.message) == (users["rep"].name, "")


def test_pe44_a_system_manager_may_readdress_one(api_as, notifications, users):
    name = notifications["for_rep"].name
    response = api_as(users["sysmgr"]).patch(
        f"{NOTIFICATIONS}{name}/", {"to_user": users["boss"].name}, format="json"
    )
    assert response.status_code == 200, response.content[:300]
    assert CRMNotification.objects.get(pk=name).to_user_id == users["boss"].name


def test_pe44_the_recipient_may_still_change_their_own_fields(api_as, notifications, users):
    name = notifications["for_rep"].name
    response = api_as(users["rep"]).patch(
        f"{NOTIFICATIONS}{name}/", {"to_user": users["rep"].name, "read": True}, format="json"
    )
    assert response.status_code == 200, response.content[:300]


# --- PE-45: a user named in a notification cannot be deleted --------------------------------

DISABLE = "You can disable this User instead of deleting it."


@pytest.mark.parametrize("link", ["to_user", "from_user"])
def test_pe45_a_user_named_in_a_notification_cannot_be_deleted(
    api_as, administrator, alice, bob, link
):
    """Upstream's Link check refuses; the old backend cascaded. The static-link check
    answers here, before PE-41's stamp check (`core/delete.py`); bob stamps nothing."""
    if link == "to_user":
        notification = notify(bob, administrator)
    else:
        notification = notify(alice, administrator, from_user=bob)
    response = api_as(administrator).delete(f"/api/v1/users/{bob.name}/")
    assert response.status_code == 417, response.content[:300]
    assert response.json()["message"] == DISABLE
    assert CRMNotification.objects.filter(pk=notification.pk).exists()

    notification.delete()
    assert api_as(administrator).delete(f"/api/v1/users/{bob.name}/").status_code == 200


# --- the rename route (PE-24) and the linked-document hooks ---------------------------------


def test_the_recipient_renames_their_own_and_nobody_else_does(api_as, notifications, users):
    name = notifications["for_rep"].name
    refused = api_as(users["outsider"]).post(
        f"{NOTIFICATIONS}{name}/rename/", {"new_name": "zz-renamed"}, format="json"
    )
    assert refused.status_code == 417
    assert refused.json()["message"] == f"You need write permission on CRM Notification {name} to rename"
    renamed = api_as(users["rep"]).post(
        f"{NOTIFICATIONS}{name}/rename/", {"new_name": "zz-renamed"}, format="json"
    )
    assert renamed.status_code == 200, renamed.content[:300]
    assert CRMNotification.objects.filter(pk="zz-renamed").exists()


def test_a_notifications_type_reference_follows_a_rename_too(auth_api, alice):
    """CRM Notification names the document twice: as the thing notified about
    (`notification_type_*`) and as the place to land (`reference_*`)."""
    contact = Contact(first_name="ZZ Jane", last_name="Roe", user=alice)
    contact.save(user=alice)
    notify(
        alice, alice, from_user=alice, message="m",
        notification_type_doctype="Contact", notification_type_doc=contact.name,
        reference_doctype="Contact", reference_name=contact.name,
    )
    response = auth_api.post(
        f"/api/v1/contacts/{contact.name}/rename/", {"new_name": "ZZ Jane Renamed"}, format="json"
    )
    assert response.status_code == 200, response.content[:300]
    row = CRMNotification.objects.get(notification_type_doctype="Contact")
    assert row.notification_type_doc == "ZZ Jane Renamed"
    assert row.reference_name == "ZZ Jane Renamed"


def test_the_linked_document_title_is_the_message_else_the_name(alice, administrator):
    titled = notify(alice, administrator, message="Ada mentioned you")
    untitled = notify(alice, administrator)
    assert CRMNotification.linked_document_title(titled) == "Ada mentioned you"
    assert CRMNotification.linked_document_title(untitled) == untitled.name


@pytest.mark.parametrize(
    "type_doctype,cleared", [("Contact", True), ("Comment", False)]
)
def test_clearing_the_reference_clears_the_type_pair_only_when_it_matches(
    alice, administrator, type_doctype, cleared
):
    row = notify(
        alice, administrator,
        notification_type_doctype=type_doctype, notification_type_doc="x",
        reference_doctype="Contact", reference_name="ZZ Jane",
    )
    CRMNotification.clear_linked_document_reference(row)
    row.refresh_from_db()
    assert (row.reference_doctype, row.reference_name) == ("", "")
    assert (row.notification_type_doctype == "") is cleared


# --- the model against upstream (test_crm_models.py:145-304, for CRM Notification) ----------


def test_every_upstream_data_field_exists_on_the_model():
    from configuration import field_meta

    present = {field.name for field in CRMNotification._meta.get_fields()}
    missing = [
        field["fieldname"]
        for field in field_meta.get_fields("CRM Notification")
        if field.get("fieldname") and field.get("fieldtype") not in field_meta.NO_VALUE_FIELDTYPES
        and field["fieldname"] not in present
    ]
    assert not missing, f"CRM Notification is missing {missing}"


def test_the_notification_is_hash_named_and_routed(api_as, administrator, alice):
    from core.naming import Hash
    from core.resources import routed_rule_map

    assert isinstance(CRMNotification.NAME_STRATEGY, Hash)
    assert routed_rule_map().get(CRMNotification) is CRMNotificationViewSet
    row = notify(alice, administrator)
    assert len(row.name) == 10


def test_the_user_links_point_at_user():
    from accounts.models import User

    for fieldname in ("to_user", "from_user"):
        assert CRMNotification._meta.get_field(fieldname).related_model is User


def test_a_list_filter_on_the_recipient_reaches_the_rule(api_as, notifications, users):
    """A filter only narrows the rule: the rep asking for the boss's rows gets none."""
    response = api_as(users["rep"]).get(
        NOTIFICATIONS,
        {"fields": '["name"]', "filters": json.dumps({"to_user": users["boss"].name})},
    )
    assert response.status_code == 200
    assert response.json()["message"] == []
