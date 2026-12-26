"""SALES' five vocabularies (specs/SALES.md §4, milestone 1).

Ported (REBUILD_PLAN S14) from `backend/tests/test_seed_defaults.py:81-93`, `:124-128` (the
default rows, written here by `sales/0002` instead of `seed_defaults`) and
`backend/tests/test_crm_behaviour.py:243-250` (CRM Product's name); expected answers
unchanged. New: PE-49 on every served route of each vocabulary, for each kind of caller.
"""

import json

import pytest

from sales.models import CRMDealStatus, CRMLeadSource, CRMLeadStatus, CRMLostReason, CRMProduct
from sla.models import CRMCommunicationStatus

pytestmark = pytest.mark.django_db


# --- the default rows -----------------------------------------------------------------------


def test_lead_and_deal_statuses_match_upstream():
    ordered = CRMLeadStatus.objects.order_by("position").values_list("lead_status", flat=True)
    assert list(ordered) == ["New", "Contacted", "Nurture", "Qualified", "Converted", "Unqualified", "Junk"]
    qualified = CRMLeadStatus.objects.get(pk="Qualified")
    assert (qualified.color, qualified.type, qualified.position) == ("green", "Won", 4)

    deals = {s.deal_status: s for s in CRMDealStatus.objects.all()}
    assert deals["Ready to Close"].probability == 90
    assert (deals["Lost"].probability, deals["Lost"].type, deals["Lost"].position) == (0, "Lost", 7)
    assert deals["Negotiation"].color == "yellow"

    assert sorted(CRMCommunicationStatus.objects.values_list("status", flat=True)) == ["Open", "Replied"]


def test_the_reference_lists():
    assert CRMLeadSource.objects.count() == 14
    assert CRMLeadSource.objects.filter(pk="Web Form").exists()
    assert CRMLostReason.objects.count() == 9
    assert CRMLostReason.objects.get(pk="Pricing").description.startswith("The prospect found the pricing")
    assert CRMLostReason.objects.get(pk="Other").description == ""


def test_every_default_row_and_column_is_exact():
    """Codex R-40: each row the migration writes, with every business column."""
    from sales import reference_rows

    assert {
        s.pk: {"lead_status": s.lead_status, "color": s.color, "type": s.type, "position": s.position}
        for s in CRMLeadStatus.objects.all()
    } == {name: {"lead_status": name, **spec} for name, spec in reference_rows.LEAD_STATUSES.items()}
    assert {
        s.pk: {
            "deal_status": s.deal_status, "color": s.color, "type": s.type,
            "probability": s.probability, "position": s.position,
        }
        for s in CRMDealStatus.objects.all()
    } == {name: {"deal_status": name, **spec} for name, spec in reference_rows.DEAL_STATUSES.items()}
    assert {s.pk: (s.source_name, s.details) for s in CRMLeadSource.objects.all()} == {
        name: (name, "") for name in reference_rows.LEAD_SOURCES
    }
    assert {r.pk: (r.lost_reason, r.description) for r in CRMLostReason.objects.all()} == {
        name: (name, description) for name, description in reference_rows.LOST_REASONS
    }
    assert len(reference_rows.LEAD_SOURCES) == 14 and len(reference_rows.LOST_REASONS) == 9


def test_the_rows_are_written_by_administrator():
    row = CRMLeadStatus.objects.get(pk="New")
    assert (row.owner_id, row.modified_by_id) == ("Administrator", "Administrator")


# --- CRM Product ----------------------------------------------------------------------------


def test_product_name_defaults_to_the_product_code(alice):
    """Codex phase-1 finding. `crm_product.py:51-52`."""
    product = CRMProduct(product_code="WIDGET-1")
    product.save(user=alice)
    assert product.product_name == "WIDGET-1"


# --- PE-49: a CRM role on every route -------------------------------------------------------

VOCABULARIES = {
    "lead-statuses": ("CRM Lead Status", "New", "lead_status", {"lead_status": "Hot"}),
    "deal-statuses": ("CRM Deal Status", "Won", "deal_status", {"deal_status": "Paused"}),
    "lead-sources": ("CRM Lead Source", "Email", "source_name", {"source_name": "Podcast"}),
    "lost-reasons": ("CRM Lost Reason", "Pricing", "lost_reason", {"lost_reason": "Timing"}),
    "products": ("CRM Product", "WIDGET-1", "product_code", {"product_code": "GADGET-1"}),
}
ROUTES = [
    "list", "search_get", "search_post", "value", "read", "patch", "permissions",
    "rename", "delete", "create",
]
LEAD_SOURCE_WRITES = ("patch", "rename", "delete", "create")
#: A real change for each PATCH (Codex R-54 F2: an empty body proved nothing).
PATCHES = {
    "lead-statuses": ("color", "orange"),
    "deal-statuses": ("color", "orange"),
    "lead-sources": ("details", "ZZ changed"),
    "lost-reasons": ("description", "ZZ changed"),
    "products": ("description", "ZZ changed"),
}
MODELS = {
    "lead-statuses": CRMLeadStatus,
    "deal-statuses": CRMDealStatus,
    "lead-sources": CRMLeadSource,
    "lost-reasons": CRMLostReason,
    "products": CRMProduct,
}


def _rows(resource):
    """Every row of the vocabulary, every column: what a refused write must leave as it was."""
    return sorted(json.dumps(row, sort_keys=True, default=str) for row in MODELS[resource].objects.values())


@pytest.fixture
def outsider(make_user):
    """Signed in, with no CRM role."""
    return make_user("outsider@example.com")


@pytest.fixture
def sales_manager(make_user):
    return make_user("salesman@example.com", roles=["Sales Manager"])


@pytest.fixture
def system_manager(make_user):
    return make_user("sysman@example.com", roles=["System Manager"])


@pytest.fixture
def product(administrator):
    row = CRMProduct(product_code="WIDGET-1")
    row.save(user=administrator)
    return row


def _call(client, route, base, name, field, payload, patch):
    if route == "list":
        return client.get(base, {"filters": json.dumps({"name": name})})
    if route == "search_get":
        return client.get(f"{base}search/", {"txt": name[:3]})
    if route == "search_post":
        return client.post(f"{base}search/", {"txt": name[:3]}, format="json")
    if route == "value":
        return client.get(f"{base}value/", {"fieldname": field, "filters": json.dumps({"name": name})})
    if route == "read":
        return client.get(f"{base}{name}/")
    if route == "patch":
        return client.patch(f"{base}{name}/", {patch[0]: patch[1]}, format="json")
    if route == "permissions":
        return client.get(f"{base}{name}/permissions/")
    if route == "rename":
        return client.post(f"{base}{name}/rename/", {"new_name": f"{name} 2"}, format="json")
    if route == "delete":
        return client.delete(f"{base}{name}/")
    return client.post(base, payload, format="json")


@pytest.mark.parametrize("route", ROUTES)
@pytest.mark.parametrize("resource", list(VOCABULARIES))
@pytest.mark.parametrize(
    "caller", ["administrator", "sales_manager", "system_manager", "alice", "outsider"]
)
def test_the_vocabulary_route_matrix(request, api_as, product, caller, resource, route):
    doctype, name, field, payload = VOCABULARIES[resource]
    base = f"/api/v1/{resource}/"
    if route in ("rename", "delete"):
        # A row of each kind that nothing links to, so delete and rename are free to go.
        name = {"lead-statuses": "Junk", "deal-statuses": "Lost", "lead-sources": "Walk In",
                "lost-reasons": "Poor Fit", "products": "WIDGET-1"}[resource]
    before = _rows(resource)
    patch = PATCHES[resource]
    response = _call(api_as(request.getfixturevalue(caller)), route, base, name, field, payload, patch)
    body = response.json()
    # PE-49 option B (L-11): a Sales User only reads lead sources; managers write them.
    read_only = resource == "lead-sources" and caller == "alice" and route in LEAD_SOURCE_WRITES
    model = MODELS[resource]

    if caller != "outsider" and not read_only:
        assert response.status_code == 200, (route, response.content[:300])
        if route in ("list", "search_get", "search_post"):
            assert any(name in json.dumps(row) for row in body["message"]), route
        elif route == "value":
            assert body["message"] == {field: name}
        elif route == "read":
            assert body["message"]["name"] == name
        elif route == "patch":
            assert body["message"][patch[0]] == patch[1]
            assert getattr(model.objects.get(pk=name), patch[0]) == patch[1]
        elif route == "permissions":
            assert body["message"]["permissions"]["read"] is True
        elif route == "rename":
            assert body["message"] == f"{name} 2"
            assert model.objects.filter(pk=f"{name} 2").exists() and not model.objects.filter(pk=name).exists()
        elif route == "delete":
            assert not model.objects.filter(pk=name).exists()
        elif route == "create":
            created = next(iter(payload.values()))
            assert body["message"]["name"] == created and model.objects.filter(pk=created).exists()
        return

    # Refused, or read-only: the rows are exactly as they were.
    assert _rows(resource) == before, (caller, route)

    if route in ("list", "search_get", "search_post"):
        assert response.status_code == 200 and body["message"] == [], route
    elif route == "value":
        assert response.status_code == 200 and body["message"] == {}, route
    elif route == "rename":
        assert response.status_code == 417
        assert body["message"] == f"You need write permission on {doctype} {name} to rename"
    elif route == "create":
        assert response.status_code == 403
        assert body["message"] == f"Not permitted to create {doctype}"
    else:
        assert response.status_code == 403, route
        assert body["message"] == f"No permission for {doctype} {name}", route


@pytest.mark.parametrize(
    "caller, writes",
    [("administrator", True), ("sales_manager", True), ("system_manager", True), ("alice", False)],
)
def test_lead_source_permissions_and_rows_for_each_caller(request, api_as, caller, writes):
    """PE-49 option B (L-11): the permission map a Sales User gets, and that her refused
    create, rename and delete leave the rows as they were."""
    client = api_as(request.getfixturevalue(caller))
    body = client.get("/api/v1/lead-sources/Email/permissions/").json()["message"]["permissions"]
    assert body["read"] and body["share"] and body["print"] and body["email"]
    assert (body["write"], body["create"], body["delete"]) == (writes, writes, writes)

    client.post("/api/v1/lead-sources/", {"source_name": "Podcast"}, format="json")
    client.post("/api/v1/lead-sources/Walk In/rename/", {"new_name": "Walk In 2"}, format="json")
    client.delete("/api/v1/lead-sources/Email/")
    names = set(CRMLeadSource.objects.values_list("pk", flat=True))
    if writes:
        assert "Podcast" in names and "Walk In 2" in names and "Email" not in names
    else:
        assert "Podcast" not in names and {"Walk In", "Email"} <= names and "Walk In 2" not in names


@pytest.mark.parametrize("resource", list(VOCABULARIES))
@pytest.mark.parametrize(
    "path", ["bulk-delete/","bulk-update/", "export/", "list-view/", "{name}/linked-documents/"]
)
def test_the_shared_actions_and_list_view_are_not_served(api_as, administrator, product, resource, path):
    """GET: a served bulk action would answer 405, a served export, list view or linked
    documents 200; withheld, each is a 404."""
    name = VOCABULARIES[resource][1]
    assert api_as(administrator).get(f"/api/v1/{resource}/{path.format(name=name)}").status_code == 404
