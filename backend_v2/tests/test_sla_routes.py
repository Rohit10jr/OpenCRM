"""SLA's three resources, their rules and their child tables (specs/SLA.md §4-§6, milestone 1).

Ported from `backend/tests/test_route_surface_review.py:58-111` and
`backend/tests/test_crm_behaviour.py:320-421` (REBUILD_PLAN S14); expected answers unchanged.
The old `/api/resource/<doctype>` paths become the REST routes, `PUT` becomes `PATCH`,
`frappe.client.get` becomes the record route, and the list's `data` is the envelope's
`message` (API_CONTRACT §4). New: the route matrix through every served route for each kind
of caller (§6), PE-49's CRM-role rule, rename, the two delete refusals.
"""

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


def _every_record_route(client, base, name):
    """Each served record or action route, as a response (the route matrix, §5)."""
    return {
        "read": client.get(f"{base}{name}/"),
        "patch": client.patch(f"{base}{name}/", {}, format="json"),
        "permissions": client.get(f"{base}{name}/permissions/"),
        "rename": client.post(f"{base}{name}/rename/", {"new_name": f"{name} 2"}, format="json"),
        "delete": client.delete(f"{base}{name}/"),
    }


def _assert_refused(responses, doctype, name):
    """403 "No permission for …" on every record route; rename refuses as upstream's
    `rename_doc` does, 417 (`core/mixins/rename.py`)."""
    for route, response in responses.items():
        if route == "rename":
            assert response.status_code == 417, route
            assert response.json()["message"] == (
                f"You need write permission on {doctype} {name} to rename"
            )
            continue
        assert response.status_code == 403, route
        assert response.json()["message"] == f"No permission for {doctype} {name}", route


def test_a_sales_user_is_refused_every_agreement_record_route(auth_api, sla_policy):
    _assert_refused(
        _every_record_route(auth_api, AGREEMENTS, sla_policy.pk),
        "CRM Service Level Agreement", sla_policy.pk,
    )
    assert CRMServiceLevelAgreement.objects.filter(pk=sla_policy.pk).exists()


def test_a_sales_user_finds_no_agreement_by_search_or_value(auth_api, sla_policy):
    assert auth_api.get(f"{AGREEMENTS}search/", {"txt": "Route"}).json()["message"] == []
    value = auth_api.get(
        f"{AGREEMENTS}value/", {"fieldname": "sla_name", "filters": '{"name": "Route Review SLA"}'}
    )
    assert value.status_code == 200
    assert value.json()["message"] == {}


@pytest.mark.parametrize("actor_fixture", ["administrator", "sales_manager", "system_manager"])
def test_each_manager_reaches_every_agreement_route(api_as, request, actor_fixture, sla_policy):
    client = api_as(request.getfixturevalue(actor_fixture))
    assert client.get(f"{AGREEMENTS}search/", {"txt": "Route"}).json()["message"]
    responses = _every_record_route(client, AGREEMENTS, sla_policy.pk)
    for route in ("read", "patch", "permissions"):
        assert responses[route].status_code == 200, route
    assert responses["rename"].status_code == 200, responses["rename"].content[:300]
    renamed = f"{sla_policy.pk} 2"
    assert client.delete(f"{AGREEMENTS}{renamed}/").status_code == 200


def test_the_engine_reads_agreements_whatever_the_caller(alice, sla_policy):
    """The manager rule limits the routes only: the model's own reads are unruled."""
    assert CRMServiceLevelAgreement.objects.filter(apply_on="CRM Lead", enabled=True).count() == 1


# --- CRM Holiday List and CRM Communication Status: a CRM role (PE-49) ----------------------


@pytest.mark.parametrize("base", [HOLIDAY_LISTS, STATUSES])
def test_an_outsider_is_refused_every_vocabulary_route(outsider, api_as, holiday_list, base):
    client = api_as(outsider)
    doctype, name = (
        ("CRM Holiday List", holiday_list.pk) if base == HOLIDAY_LISTS
        else ("CRM Communication Status", "Open")
    )
    assert client.get(base).json()["message"] == []
    assert client.get(f"{base}search/", {"txt": name[:3]}).json()["message"] == []
    _assert_refused(_every_record_route(client, base, name), doctype, name)
    created = client.post(base, {"status": "Waiting", "holiday_list_name": "X"}, format="json")
    assert created.status_code == 403
    assert created.json()["message"] == f"Not permitted to create {doctype}"


@pytest.mark.parametrize("role", ["Sales User", "Sales Manager", "System Manager"])
def test_each_crm_role_uses_holiday_lists_and_communication_statuses(make_user, api_as, role):
    client = api_as(make_user("crm@example.com", roles=[role]))
    created = client.post(STATUSES, {"status": "Waiting"}, format="json")
    assert created.status_code == 200, created.content[:300]
    assert client.post(f"{STATUSES}Waiting/rename/", {"new_name": "Awaiting"}, format="json").status_code == 200
    assert client.delete(f"{STATUSES}Awaiting/").status_code == 200

    created = client.post(
        HOLIDAY_LISTS,
        {"holiday_list_name": "UK 2026", "from_date": "2026-01-01", "to_date": "2026-12-31",
         "holidays": [{"date": "2026-12-25", "description": "Christmas"}]},
        format="json",
    )
    assert created.status_code == 200, created.content[:300]
    assert created.json()["message"]["total_holidays"] == 1
    assert client.post(f"{HOLIDAY_LISTS}UK 2026/rename/", {"new_name": "UK"}, format="json").status_code == 200
    assert client.get(f"{HOLIDAY_LISTS}UK/").json()["message"]["holidays"][0]["description"] == "Christmas"


# --- what is not served ---------------------------------------------------------------------


@pytest.mark.parametrize("base", [AGREEMENTS, HOLIDAY_LISTS, STATUSES])
@pytest.mark.parametrize("suffix", ["bulk-delete/", "bulk-update/", "export/", "list-view/"])
def test_the_shared_actions_and_list_view_are_not_served(api_as, administrator, base, suffix):
    assert api_as(administrator).post(f"{base}{suffix}", {}, format="json").status_code in (404, 405)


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
