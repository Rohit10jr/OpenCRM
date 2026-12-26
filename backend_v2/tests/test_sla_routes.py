"""SLA's three resources, their rules and their child tables (specs/SLA.md §4-§6, milestone 1).

Ported from `backend/tests/test_route_surface_review.py:58-111` and
`backend/tests/test_crm_behaviour.py:320-421` (REBUILD_PLAN S14); expected answers unchanged.
The old `/api/resource/<doctype>` paths become the REST routes, `PUT` becomes `PATCH`,
`frappe.client.get` becomes the record route, and the list's `data` is the envelope's
`message` (API_CONTRACT §4). New: the route matrix through every served route for each kind
of caller (§6), PE-49's CRM-role rule, rename, the two delete refusals.
"""

import json
from datetime import date, time

import pytest

from core.children import child_table_specs
from sla.models import (
    CRMHoliday,
    CRMHolidayList,
    CRMServiceDay,
    CRMServiceLevelAgreement,
    CRMServiceLevelPriority,
)
from sla.serializers import CRMHolidayListSerializer, CRMServiceLevelAgreementSerializer

pytestmark = pytest.mark.django_db

AGREEMENTS = "/api/v1/service-level-agreements/"
HOLIDAY_LISTS = "/api/v1/holiday-lists/"
STATUSES = "/api/v1/communication-statuses/"


@pytest.fixture
def outsider(make_user):
    """Signed in, with no CRM role."""
    return make_user("outsider@example.com")


@pytest.fixture
def system_manager(make_user):
    return make_user("sysman@example.com", roles=["System Manager"])


@pytest.fixture
def sales_manager(make_user):
    return make_user("salesman@example.com", roles=["Sales Manager"])


@pytest.fixture
def sla_policy(system_manager):
    sla = CRMServiceLevelAgreement(
        sla_name="Route Review SLA", apply_on="CRM Lead", enabled=True, default=True
    )
    sla.save(user=system_manager)
    return sla


@pytest.fixture
def holiday_list(administrator):
    row = CRMHolidayList(
        holiday_list_name="India 2026", from_date=date(2026, 1, 1), to_date=date(2026, 12, 31)
    )
    row.save(user=administrator)
    return row


# --- CRM Service Level Agreement: managers only, reads included -----------------------------


def test_a_sales_user_cannot_access_sla_policies(auth_api, sla_policy):
    detail = f"{AGREEMENTS}{sla_policy.pk}/"

    assert auth_api.get(AGREEMENTS).json()["message"] == []
    assert auth_api.get(detail).status_code == 403
    assert auth_api.post(
        AGREEMENTS, {"sla_name": "Sales User SLA", "apply_on": "CRM Lead"}, format="json"
    ).status_code == 403
    assert auth_api.patch(detail, {"enabled": False}, format="json").status_code == 403
    assert auth_api.delete(detail).status_code == 403

    sla_policy.refresh_from_db()
    assert sla_policy.enabled is True


@pytest.mark.parametrize("actor_fixture", ["sales_manager", "system_manager"])
def test_each_manager_can_do_everything_to_an_sla(api_as, request, actor_fixture, sla_policy):
    actor = request.getfixturevalue(actor_fixture)
    client = api_as(actor)
    name = f"{actor_fixture} SLA"

    created = client.post(
        AGREEMENTS, {"sla_name": name, "apply_on": "CRM Deal", "enabled": True}, format="json"
    )
    assert created.status_code == 200, created.content[:300]
    assert client.get(f"{AGREEMENTS}{name}/").status_code == 200
    assert any(row["name"] == name for row in client.get(AGREEMENTS).json()["message"])

    changed = client.patch(f"{AGREEMENTS}{name}/", {"enabled": False}, format="json")
    assert changed.status_code == 200, changed.content[:300]
    assert client.delete(f"{AGREEMENTS}{name}/").status_code == 200
    assert not CRMServiceLevelAgreement.objects.filter(pk=name).exists()


# --- the route matrix (§5): every served route, for each kind of caller ---------------------

#: Each resource: its route, its doctype, the record the fixtures make, a create payload, and
#: which callers its rule lets in (managers for agreements, a CRM role for the other two).
RESOURCES = {
    "agreement": (
        AGREEMENTS, "CRM Service Level Agreement", "Route Review SLA", "sla_name",
        {"sla_name": "New SLA", "apply_on": "CRM Deal"},
        {"administrator", "sales_manager", "system_manager"},
    ),
    "holiday_list": (
        HOLIDAY_LISTS, "CRM Holiday List", "India 2026", "holiday_list_name",
        {"holiday_list_name": "UK 2026", "from_date": "2026-01-01", "to_date": "2026-12-31"},
        {"administrator", "sales_manager", "system_manager", "alice"},
    ),
    "communication_status": (
        STATUSES, "CRM Communication Status", "Open", "status",
        {"status": "Waiting"},
        {"administrator", "sales_manager", "system_manager", "alice"},
    ),
}
CALLERS = ["administrator", "sales_manager", "system_manager", "alice", "outsider"]
ROUTES = [
    "list", "search_get", "search_post", "value", "read", "patch", "permissions",
    "rename", "delete", "create",
]


def _call(client, route, base, name, field, payload):
    if route == "list":
        return client.get(base, {"filters": json.dumps({"name": name})})
    if route == "search_get":
        return client.get(f"{base}search/", {"txt": name[:4]})
    if route == "search_post":
        return client.post(f"{base}search/", {"txt": name[:4]}, format="json")
    if route == "value":
        return client.get(f"{base}value/", {"fieldname": field, "filters": json.dumps({"name": name})})
    if route == "read":
        return client.get(f"{base}{name}/")
    if route == "patch":
        return client.patch(f"{base}{name}/", {}, format="json")
    if route == "permissions":
        return client.get(f"{base}{name}/permissions/")
    if route == "rename":
        return client.post(f"{base}{name}/rename/", {"new_name": f"{name} 2"}, format="json")
    if route == "delete":
        return client.delete(f"{base}{name}/")
    return client.post(base, payload, format="json")


@pytest.mark.parametrize("route", ROUTES)
@pytest.mark.parametrize("resource", list(RESOURCES))
@pytest.mark.parametrize("caller", CALLERS)
def test_the_route_matrix(request, api_as, sla_policy, holiday_list, caller, resource, route):
    base, doctype, name, field, payload, allowed = RESOURCES[resource]
    client = api_as(request.getfixturevalue(caller))
    response = _call(client, route, base, name, field, payload)
    body = response.json()

    if caller in allowed:
        assert response.status_code == 200, (route, response.content[:300])
        if route in ("list", "search_get", "search_post"):
            assert any(name in json.dumps(row) for row in body["message"]), route
        elif route == "value":
            assert body["message"] == {field: name}
        return

    if route in ("list", "search_get", "search_post"):
        assert response.status_code == 200 and body["message"] == [], route
    elif route == "value":
        assert response.status_code == 200 and body["message"] == {}, route
    elif route == "rename":
        # As upstream's `rename_doc` refuses (`core/mixins/rename.py`).
        assert response.status_code == 417
        assert body["message"] == f"You need write permission on {doctype} {name} to rename"
    elif route == "create":
        assert response.status_code == 403
        assert body["message"] == f"Not permitted to create {doctype}"
    else:
        assert response.status_code == 403, route
        assert body["message"] == f"No permission for {doctype} {name}", route


def test_the_engine_reads_agreements_whatever_the_caller(alice, sla_policy):
    """The manager rule limits the routes only: the model's own reads are unruled."""
    assert CRMServiceLevelAgreement.objects.filter(apply_on="CRM Lead", enabled=True).count() == 1


# --- what is not served ---------------------------------------------------------------------


@pytest.mark.parametrize("base", [AGREEMENTS, HOLIDAY_LISTS, STATUSES])
@pytest.mark.parametrize(
    "path",
    ["bulk-delete/", "bulk-update/", "export/", "list-view/", "{name}/linked-documents/"],
)
def test_the_shared_actions_and_list_view_are_not_served(api_as, administrator, holiday_list, sla_policy, base, path):
    """GET on each: a served bulk action would answer 405 and a served export, list view or
    linked documents 200; withheld, each path is a 404 (a record of that name, or no route)."""
    name = {AGREEMENTS: sla_policy.pk, HOLIDAY_LISTS: holiday_list.pk, STATUSES: "Open"}[base]
    assert api_as(administrator).get(f"{base}{path.format(name=name)}").status_code == 404


@pytest.mark.parametrize(
    "path", ["holidays/", "service-days/", "service-level-priorities/", "rolling-response-times/"]
)
def test_child_tables_are_not_routable_over_http(api_as, administrator, path):
    assert api_as(administrator).get(f"/api/v1/{path}").status_code == 404


# --- the delete refusals --------------------------------------------------------------------


def test_a_holiday_list_in_use_cannot_be_deleted(api_as, administrator, holiday_list, sla_policy):
    sla_policy.holiday_list = holiday_list
    sla_policy.save(user=administrator)
    response = api_as(administrator).delete(f"{HOLIDAY_LISTS}{holiday_list.pk}/")
    assert response.status_code == 417, response.content[:300]
    assert response.json()["message"] == (
        "Cannot delete or cancel because CRM Holiday List India 2026 is linked with "
        "CRM Service Level Agreement Route Review SLA"
    )


def test_a_communication_status_an_sla_names_cannot_be_deleted(api_as, administrator, sla_policy):
    CRMServiceLevelPriority(parent_sla=sla_policy, priority_id="Open", first_response_time=3600).save(
        user=administrator
    )
    response = api_as(administrator).delete(f"{STATUSES}Open/")
    assert response.status_code == 417, response.content[:300]
    assert response.json()["message"] == (
        "Cannot delete or cancel because CRM Communication Status Open is linked with "
        "CRM Service Level Agreement Route Review SLA"
    )


# --- child tables (`test_crm_behaviour.py:320-421`) -----------------------------------------


def test_single_parent_child_is_discovered_automatically():
    """`CRM Holiday` -> `CRM Holiday List` via a real FK."""
    spec = child_table_specs(CRMHolidayList, CRMHolidayListSerializer.CHILD_TABLES)
    assert spec["holidays"]["model"] is CRMHoliday
    assert spec["holidays"]["polymorphic"] is False


def test_children_serialise_inline(api_as, alice, holiday_list, administrator):
    CRMHoliday(
        parent_holiday_list=holiday_list, date=date(2026, 1, 1), description="New Year", idx=1
    ).save(user=administrator)
    data = api_as(alice).get(f"{HOLIDAY_LISTS}{holiday_list.pk}/").json()["message"]
    assert len(data["holidays"]) == 1
    assert data["holidays"][0]["description"] == "New Year"


def test_writing_a_parent_replaces_children_wholesale(auth_api, holiday_list, administrator):
    """Frappe semantics - not a merge."""
    CRMHoliday(
        parent_holiday_list=holiday_list, date=date(2026, 1, 1), description="Old", idx=1
    ).save(user=administrator)
    response = auth_api.patch(
        f"{HOLIDAY_LISTS}{holiday_list.pk}/",
        {"holidays": [{"date": "2026-07-04", "description": "New"}]},
        format="json",
    )
    assert response.status_code == 200, response.content[:300]

    remaining = CRMHoliday.objects.filter(parent_holiday_list=holiday_list)
    assert remaining.count() == 1, "old rows must be removed, not merged"
    assert remaining.first().description == "New"


def test_replacing_children_assigns_idx_from_position(auth_api, holiday_list):
    auth_api.patch(
        f"{HOLIDAY_LISTS}{holiday_list.pk}/",
        {"holidays": [
            {"date": "2026-01-01", "description": "A"},
            {"date": "2026-02-01", "description": "B"},
        ]},
        format="json",
    )
    rows = list(CRMHoliday.objects.filter(parent_holiday_list=holiday_list).order_by("idx"))
    assert [r.idx for r in rows] == [1, 2]
    assert [r.description for r in rows] == ["A", "B"]


def test_sla_children_serialise_inline(api_as, system_manager, sla_policy):
    CRMServiceDay(
        parent_sla=sla_policy, workday="Monday", start_time=time(9), end_time=time(17), idx=1
    ).save(user=system_manager)
    data = api_as(system_manager).get(f"{AGREEMENTS}{sla_policy.pk}/").json()["message"]
    assert [d["workday"] for d in data["working_hours"]] == ["Monday"]
    assert set(child_table_specs(
        CRMServiceLevelAgreement, CRMServiceLevelAgreementSerializer.CHILD_TABLES
    )) == {"working_hours", "priorities"}


# --- writes that fail leave nothing behind; rename follows; delete removes the children -----


OUT_OF_RANGE = "The holiday on {0} is not between From Date and To Date"


def test_a_create_with_an_out_of_range_holiday_leaves_nothing_behind(auth_api):
    from configuration.models import SystemSettings

    SystemSettings.load_or_create()
    SystemSettings.objects.update(date_format="yyyy-mm-dd")
    response = auth_api.post(
        HOLIDAY_LISTS,
        {"holiday_list_name": "UK 2026", "from_date": "2026-01-01", "to_date": "2026-12-31",
         "holidays": [{"date": "2027-01-01", "description": "Too late"}]},
        format="json",
    )
    assert response.status_code == 417, response.content[:300]
    assert response.json()["message"] == OUT_OF_RANGE.format("2027-01-01")
    assert not CRMHolidayList.objects.filter(pk="UK 2026").exists()
    assert not CRMHoliday.objects.filter(description="Too late").exists()


def test_a_row_replacement_with_an_out_of_range_holiday_keeps_the_earlier_rows(
    auth_api, holiday_list, administrator
):
    CRMHoliday(
        parent_holiday_list=holiday_list, date=date(2026, 1, 26), description="Kept", idx=1
    ).save(user=administrator)
    response = auth_api.patch(
        f"{HOLIDAY_LISTS}{holiday_list.pk}/",
        {"holidays": [{"date": "2027-01-01", "description": "Too late"}]},
        format="json",
    )
    assert response.status_code == 417, response.content[:300]
    assert list(
        CRMHoliday.objects.filter(parent_holiday_list=holiday_list).values_list("description", flat=True)
    ) == ["Kept"]


def test_a_crm_role_creates_a_holiday_list_with_its_rows(auth_api):
    created = auth_api.post(
        HOLIDAY_LISTS,
        {"holiday_list_name": "UK 2026", "from_date": "2026-01-01", "to_date": "2026-12-31",
         "holidays": [{"date": "2026-12-25", "description": "Christmas"}]},
        format="json",
    )
    assert created.status_code == 200, created.content[:300]
    assert created.json()["message"]["total_holidays"] == 1


def test_renaming_a_holiday_list_follows_into_the_agreement(api_as, administrator, holiday_list, sla_policy):
    sla_policy.holiday_list = holiday_list
    sla_policy.save(user=administrator)
    CRMHoliday(
        parent_holiday_list=holiday_list, date=date(2026, 12, 25), description="Christmas", idx=1
    ).save(user=administrator)
    client = api_as(administrator)
    assert client.post(f"{HOLIDAY_LISTS}{holiday_list.pk}/rename/", {"new_name": "India"}, format="json").status_code == 200
    sla_policy.refresh_from_db()
    assert sla_policy.holiday_list_id == "India"
    assert client.get(f"{HOLIDAY_LISTS}India/").json()["message"]["holidays"][0]["description"] == "Christmas"


def test_renaming_a_communication_status_follows_into_the_priority_rows(api_as, administrator, sla_policy):
    row = CRMServiceLevelPriority(parent_sla=sla_policy, priority_id="Replied", first_response_time=60)
    row.save(user=administrator)
    assert api_as(administrator).post(
        f"{STATUSES}Replied/rename/", {"new_name": "Answered"}, format="json"
    ).status_code == 200
    row.refresh_from_db()
    assert row.priority_id == "Answered"


def test_renaming_an_agreement_keeps_its_rows(api_as, administrator, sla_policy):
    CRMServiceDay(
        parent_sla=sla_policy, workday="Monday", start_time=time(9), end_time=time(17), idx=1
    ).save(user=administrator)
    CRMServiceLevelPriority(parent_sla=sla_policy, priority_id="Open", first_response_time=60).save(
        user=administrator
    )
    client = api_as(administrator)
    assert client.post(f"{AGREEMENTS}{sla_policy.pk}/rename/", {"new_name": "Gold"}, format="json").status_code == 200
    data = client.get(f"{AGREEMENTS}Gold/").json()["message"]
    assert [d["workday"] for d in data["working_hours"]] == ["Monday"]
    assert [p["priority"] for p in data["priorities"]] == ["Open"]


def test_deleting_an_agreement_removes_its_rows(api_as, administrator, sla_policy):
    CRMServiceDay(
        parent_sla=sla_policy, workday="Monday", start_time=time(9), end_time=time(17), idx=1
    ).save(user=administrator)
    CRMServiceLevelPriority(parent_sla=sla_policy, priority_id="Open", first_response_time=60).save(
        user=administrator
    )
    assert api_as(administrator).delete(f"{AGREEMENTS}{sla_policy.pk}/").status_code == 200
    assert not CRMServiceDay.objects.exists()
    assert not CRMServiceLevelPriority.objects.exists()
