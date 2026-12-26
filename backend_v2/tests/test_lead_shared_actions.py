"""Lead's shared actions and list view, the carried old cases (specs/SALES.md §9, §11;
milestone 10).

Ported (REBUILD_PLAN S14) from ``backend/tests/``, with expected answers unchanged:

- `test_bulk_actions.py:233`, `:255`, `:281`, `:297`, `:317` (Lead bulk update);
- `test_export_query.py:106` (the row rule applies to an export);
- `test_rename.py:112` (a lead with unique Facebook ids renames);
- `test_unlink_linked_docs.py:73` (a converted lead's deal link is cleared);
- `test_phase4_metadata.py:153` (the CRM Lead parameter: `converted` is not filterable),
  `:223` (one user's saved view is invisible to another), `:562` (create merges the
  default rows), `:900`, `:928` (a named view's `load_default_columns`);
- `test_kanban_defaults.py:23-33` (the CRM Lead part);
- `test_permissions.py:579`, `:616`, `:632` (count, kanban columns and `get_data` through
  the Lead rules);
- `test_phase3_endpoints.py:935` (`delete_bulk_docs` on Lead, answered per item under
  PE-40), `:1088` (quick filters drop `converted` for leads);
- `test_crm_behaviour.py:501`, `:537` (`get_data` against the real Lead defaults; kanban
  Lead status columns).

The old method paths become the Lead resource's routes: `submit_cancel_or_update_docs` is
`leads/bulk-update/`, `export_query` `leads/export/`, `rename_doc` `leads/<name>/rename/`,
`remove_linked_doc_reference` `leads/<name>/linked-documents/` (POST), `delete_bulk_docs`
`leads/bulk-delete/`, `get_data` (and the old `count_rows`, whose total the list view
answers as `total_count`) `leads/list-view/`, `get_quick_filters`
`meta/quick-filters/`, `get_filterable_fields` `meta/filterable-fields/`. The lead statuses
are `sales/0002`'s; documents are saved through the model as their user.
"""

import csv
import io
import json

import pytest

from configuration.models import CRMViewSettings, FCRMSettings
from configuration.view_settings import create_or_update_standard_view, create_view
from sales.list_views import LeadListView
from sales.models import CRMDeal, CRMDealStatus, CRMLead, CRMLeadStatus

pytestmark = pytest.mark.django_db

LEADS = "/api/v1/leads/"
MISSING = "CRM-LEAD-9999-00000"


def make_leads(owner, count, prefix="ZZ Bulk"):
    leads = []
    for i in range(count):
        lead = CRMLead(first_name=f"{prefix} {i}", lead_owner=owner)
        lead.save(user=owner)
        leads.append(lead)
    return leads


@pytest.fixture
def mine(alice):
    """Two leads alice owns, so she can write them."""
    return make_leads(alice, 2)


@pytest.fixture
def theirs(bob):
    """A lead alice can neither see nor write (org_hierarchy: owner or assignee)."""
    return make_leads(bob, 1, prefix="ZZ Bobs")[0]


def list_view(client, **inputs):
    inputs.setdefault("filters", {})
    inputs.setdefault("order_by", "modified desc")
    response = client.post(f"{LEADS}list-view/", inputs, format="json")
    assert response.status_code == 200, response.content[:300]
    return response.json()["message"]


# --- bulk update (`test_bulk_actions.py`) -----------------------------------------------------


def bulk_update(client, payload):
    return client.post(f"{LEADS}bulk-update/", payload, format="json")


def test_bulk_update_applies_the_field_to_every_document(auth_api, alice):
    """Under 20 names runs inline and returns ``failed`` - empty when all of them went
    through (``bulk_update.py:67-68``)."""
    leads = make_leads(alice, 3)
    response = bulk_update(
        auth_api,
        {
            "docnames": [lead.name for lead in leads],
            "action": "update",
            "data": {"job_title": "ZZ Engineer"},
        },
    )
    assert response.status_code == 200
    assert response.json()["message"] == []

    for lead in leads:
        lead.refresh_from_db()
        assert lead.job_title == "ZZ Engineer"


def test_bulk_update_fails_per_document_and_carries_on(auth_api, alice, mine, theirs):
    """Upstream catches per document, logs and rolls that one back
    (``bulk_update.py:120-123``); the rest of the batch still applies. A missing name and
    a denied one both land in ``failed`` - the first because ``frappe.get_doc`` raises, the
    second because ``doc.save()`` does.
    """
    ok = mine[0]
    response = bulk_update(
        auth_api,
        {
            "docnames": [MISSING, theirs.name, ok.name],
            "action": "update",
            "data": {"job_title": "ZZ Partial"},
        },
    )
    assert response.status_code == 200
    assert response.json()["message"] == [MISSING, theirs.name]

    ok.refresh_from_db()
    assert ok.job_title == "ZZ Partial"
    theirs.refresh_from_db()
    assert theirs.job_title == ""


def test_submit_fails_every_document_because_nothing_here_is_submittable(auth_api, mine):
    """No doctype in this port has a ``docstatus``, so there is nothing ``submit`` can
    apply to. Upstream reaches the same answer by a longer road: ``doc.submit()`` on a
    non-submittable doctype raises, the per-document handler catches it, and the name
    lands in ``failed``.
    """
    names = [lead.name for lead in mine]
    response = bulk_update(auth_api, {"docnames": names, "action": "submit"})
    assert response.status_code == 200
    assert response.json()["message"] == names


def test_more_than_500_documents_is_refused(auth_api):
    """``bulk_update.py:78-79``, verbatim - message and title both."""
    response = bulk_update(
        auth_api,
        {
            "docnames": [f"CRM-LEAD-{i}" for i in range(501)],
            "action": "update",
            "data": {"job_title": "ZZ Too Many"},
        },
    )
    assert response.status_code == 417
    body = response.json()
    assert body["exc_type"] == "ValidationError"
    assert body["message"] == "Bulk operations only support up to 500 documents."
    server_message = json.loads(json.loads(body["_server_messages"])[0])
    assert server_message["title"] == "Too Many Documents"


def test_twenty_documents_go_to_the_background_and_still_apply(auth_api, alice):
    """The enqueue band (``bulk_update.py:69-77``): 20 or more, up to 500, returns nothing.

    Upstream also ``msgprint``s "Bulk operation is enqueued in background." - this port
    has no message channel on a *success* response, so the alert is not delivered and not
    faked. Celery is eager under test, so the work itself still lands, which is also what
    proves the worker re-runs the permission check as alice rather than as Guest.
    """
    leads = make_leads(alice, 20)
    response = bulk_update(
        auth_api,
        {
            "docnames": [lead.name for lead in leads],
            "action": "update",
            "data": {"job_title": "ZZ Enqueued"},
        },
    )
    assert response.status_code == 200
    assert response.json()["message"] is None

    for lead in leads:
        lead.refresh_from_db()
        assert lead.job_title == "ZZ Enqueued"


# --- export (`test_export_query.py`) ----------------------------------------------------------


def export(client, **params):
    """The dialog's request: the list's columns, filters and order, plus the format."""
    query = {
        "file_format_type": "CSV",
        "title": "CRM Lead",
        "fields": json.dumps(["first_name"]),
        "filters": json.dumps({}),
        "order_by": "modified desc",
        "page_length": 20,
        "start": 0,
        "view": "Report",
        "with_comment_count": 1,
    }
    query.update(params)
    return client.get(f"{LEADS}export/", query)


def rows_of(response) -> list[list[str]]:
    return list(csv.reader(io.StringIO(response.content.decode("utf-8"))))


def test_the_row_rule_applies_to_an_export(api_as, alice, bob, administrator):
    """A Sales User exports the leads they may see, through the same query every list uses."""
    status = CRMLeadStatus.objects.get(pk="New")
    CRMLead(first_name="ZZ Mine", lead_owner=alice, status=status).save(user=administrator)
    CRMLead(first_name="ZZ Theirs", lead_owner=bob, status=status).save(user=administrator)
    response = export(api_as(alice), fields=json.dumps(["first_name"]))
    assert response.status_code == 200, response.content[:300]
    names = [row[1] for row in rows_of(response)[1:]]
    assert "ZZ Mine" in names and "ZZ Theirs" not in names


# --- rename (`test_rename.py`) ----------------------------------------------------------------


def test_a_row_under_a_non_key_unique_constraint_can_be_renamed(auth_api, alice):
    """A lead with Facebook ids is unique per form; the copy inserted beside the
    original would collide where upstream's in-place UPDATE never could, so the values
    are parked until the original is gone."""
    lead = CRMLead(first_name="ZZ Social", lead_owner=alice, facebook_form_id="f1", facebook_lead_id="l1")
    lead.save(user=alice)
    response = auth_api.post(f"{LEADS}{lead.name}/rename/", {"new_name": "CRM-LEAD-2099-00001"}, format="json")
    assert response.status_code == 200, response.content[:300]
    renamed = CRMLead.objects.get(pk="CRM-LEAD-2099-00001")
    assert (renamed.facebook_form_id, renamed.facebook_lead_id) == ("f1", "l1")
    assert not CRMLead.objects.filter(pk=lead.name).exists()


# --- unlink (`test_unlink_linked_docs.py`) ----------------------------------------------------


def test_unlink_clears_a_converted_leads_deal_link(api_as, administrator, alice):
    lead = CRMLead(
        first_name="ZZ Converted", lead_owner=alice, status=CRMLeadStatus.objects.get(pk="Qualified"), converted=True
    )
    lead.save(user=administrator)
    deal = CRMDeal(status=CRMDealStatus.objects.get(pk="Qualification"), deal_owner=alice, lead=lead)
    deal.save(user=administrator)

    response = api_as(administrator).post(
        f"{LEADS}{lead.pk}/linked-documents/",
        {"items": [{"doctype": "CRM Deal", "docname": deal.name}]},
        format="json",
    )
    assert response.status_code == 200 and response.json()["message"] == "success"
    deal.refresh_from_db()
    assert deal.lead_id is None


# --- metadata and saved views (`test_phase4_metadata.py`) -------------------------------------


def test_get_non_filterable_fields_is_honoured(auth_api):
    """`PHASE_4_METADATA.md` §3 - a controller may subtract from the filter list. The CRM
    Lead parameter (the Phase Zero Widget one is `test_field_helpers.py`'s)."""
    restricted = set(CRMLead.get_non_filterable_fields())
    assert restricted, "CRM Lead should declare non-filterable fields"
    response = auth_api.get("/api/v1/meta/filterable-fields/", {"doctype": "CRM Lead"})
    assert response.status_code == 200, response.content[:300]
    names = {f["fieldname"] for f in response.json()["message"]}
    assert not (names & restricted)


def make_standard_view(user, columns, rows, view_type="list", doctype="CRM Lead"):
    return create_or_update_standard_view(
        {"doctype": doctype, "type": view_type, "columns": columns, "rows": rows}, user=user
    )


def test_one_users_saved_view_is_invisible_to_another(alice, bob, api_as):
    """`PHASE_4_METADATA.md` §4's last criterion."""
    make_standard_view(alice, [{"key": "email", "label": "Email"}], ["name", "email"])

    alice_columns = [c["key"] for c in list_view(api_as(alice))["columns"]]
    bob_columns = [c["key"] for c in list_view(api_as(bob))["columns"]]

    assert alice_columns == ["email"]
    assert bob_columns != ["email"], "bob must get the controller default, not alice's view"


def test_create_merges_the_controller_default_rows(alice):
    view = create_view({"doctype": "CRM Lead", "label": "Mine", "type": "list", "rows": ["email"]}, user=alice)
    rows = json.loads(view["rows"])
    assert "email" in rows
    assert "lead_name" in rows, "controller default rows must be merged in"
    assert len(rows) == len(set(rows)), "and deduplicated"


def test_load_default_columns_is_read_off_the_named_view(alice, api_as):
    """Codex phase-4 Medium finding — the last phase-0 stub, now filled.

    ``crm/api/doc.py:485-486``: a named view flagged ``load_default_columns`` reports
    itself as default, which is how the frontend chooses between "reset to default" and
    "save changes".
    """
    view = create_view(
        {
            "doctype": "CRM Lead", "label": "Flagged", "type": "list",
            "load_default_columns": True,
            "columns": [{"key": "email", "label": "Email"}],
            "rows": ["name", "email"],
        },
        user=alice,
    )
    result = list_view(
        api_as(alice),
        columns=[{"key": "email", "label": "Email"}], rows=["name", "email"],
        view={"custom_view_name": view["name"]},
    )
    assert CRMViewSettings.objects.get(pk=view["name"]).load_default_columns is True
    assert result["is_default"] is True


def test_a_named_view_without_the_flag_is_not_default(alice, api_as):
    view = create_view(
        {
            "doctype": "CRM Lead", "label": "Plain", "type": "list",
            "columns": [{"key": "email", "label": "Email"}], "rows": ["name", "email"],
        },
        user=alice,
    )
    result = list_view(
        api_as(alice),
        columns=[{"key": "email", "label": "Email"}], rows=["name", "email"],
        view={"custom_view_name": view["name"]},
    )
    assert result["is_default"] is False


# --- kanban defaults (`test_kanban_defaults.py`) ----------------------------------------------


def test_the_three_doctypes_declare_upstreams_kanban_defaults():
    """The CRM Lead part; CRM Task's is ACTIVITIES', CRM Deal's milestone 11's."""
    expected = {
        "CRM Lead": ("status", "lead_name", ["organization", "email", "mobile_no", "_assign", "modified"]),
    }
    for doctype, (column_field, title_field, fields) in expected.items():
        settings = LeadListView.default_kanban_settings()
        assert settings["column_field"] == column_field, doctype
        assert settings["title_field"] == title_field, doctype
        assert json.loads(settings["kanban_fields"]) == fields, doctype


# --- through the Lead rules (`test_permissions.py`) -------------------------------------------


@pytest.fixture
def users(make_user):
    """boss -> manager -> rep, plus an unrelated outsider."""
    return {
        "boss": make_user("boss@example.com", roles=["Sales Manager"]),
        "manager": make_user("manager@example.com", roles=["Sales Manager"]),
        "rep": make_user("rep@example.com", roles=["Sales User"]),
        "outsider": make_user("outsider@example.com", roles=["Sales User"]),
        "sysmgr": make_user("sysmgr@example.com", roles=["System Manager"]),
    }


@pytest.fixture
def enable_hierarchy(administrator):
    def _set(enabled: bool):
        settings = FCRMSettings.load_or_create(user=administrator)
        settings.enable_sales_hierarchy = enabled
        settings.save(user=administrator)

    return _set


@pytest.fixture
def records(users, administrator):
    """One lead owned by each of boss / manager / rep / outsider. The old fixture created
    the one status "New"; `sales/0002` seeds seven, so the other six are removed here to
    keep that fixture."""
    CRMLeadStatus.objects.exclude(pk="New").delete()
    status = CRMLeadStatus.objects.get(pk="New")
    out = {"leads": {}}
    for key in ("boss", "manager", "rep", "outsider"):
        lead = CRMLead(status=status, first_name=key.title(), lead_owner=users[key])
        lead.save(user=administrator)
        out["leads"][key] = lead
    return out


def test_count_does_not_leak_hidden_rows(records, users, enable_hierarchy, api_as):
    """A total that includes invisible rows is itself a leak."""
    enable_hierarchy(False)
    assert list_view(api_as(users["rep"]))["total_count"] == 1


def test_kanban_columns_from_an_unrestricted_link_still_resolve(records, users, enable_hierarchy, api_as):
    """The fix must not break the normal case - status has no row rules."""
    enable_hierarchy(False)
    result = list_view(api_as(users["rep"]), view={"view_type": "kanban"}, column_field="status")
    assert [c["name"] for c in result["kanban_columns"]] == ["New"]


def test_get_data_respects_the_permission_filter(records, users, enable_hierarchy, api_as):
    enable_hierarchy(False)
    result = list_view(api_as(users["rep"]))
    assert result["total_count"] == 1
    assert {r["first_name"] for r in result["data"]} == {"Rep"}


# --- bulk delete and quick filters (`test_phase3_endpoints.py`) -------------------------------


def test_delete_bulk_docs_removes_permitted_rows(auth_api, alice):
    """The answer is PE-40's per-item report (DECISIONS 69) in place of the old "success":
    both items deleted, none failed."""
    status = CRMLeadStatus.objects.get(pk="New")
    a = CRMLead(first_name="A", lead_owner=alice, status=status)
    a.save(user=alice)
    b = CRMLead(first_name="B", lead_owner=alice, status=status)
    b.save(user=alice)

    response = auth_api.post(f"{LEADS}bulk-delete/", {"items": json.dumps([a.name, b.name])}, format="json")
    assert response.status_code == 200
    assert response.json()["message"] == {"deleted": [a.name, b.name], "failed": []}
    assert not CRMLead.objects.filter(pk__in=[a.name, b.name]).exists()


def test_quick_filters_drop_converted_for_leads(auth_api):
    """``crm/api/doc.py:201-202`` - the only doctype-specific exclusion."""
    response = auth_api.get("/api/v1/meta/quick-filters/", {"doctype": "CRM Lead"})
    names = [f["fieldname"] for f in response.json()["message"]]
    assert "converted" not in names
    assert "status" in names


# --- the real Lead defaults (`test_crm_behaviour.py`) -----------------------------------------


@pytest.fixture
def statuses():
    """The old fixture's "New" and "Junk", both `sales/0002`'s."""
    return {"open": CRMLeadStatus.objects.get(pk="New"), "lost": CRMLeadStatus.objects.get(pk="Junk")}


def test_get_data_works_against_the_real_lead_controller_defaults(alice, statuses, auth_api):
    """The keystone endpoint, driven by ``crm_lead.py``'s own ``default_list_data``.

    Phase 0 could only exercise ``get_data`` against a test doctype. This runs it against
    the real one, whose default rows name 15 fields including the SLA columns - which is
    what would break if any of them were missing or misnamed.
    """
    CRMLead(status=statuses["open"], first_name="Ada", email="ada@example.com", lead_owner=alice).save(user=alice)
    result = list_view(auth_api)

    assert len(result["data"]) == 1
    assert [c["key"] for c in result["columns"]] == [
        "lead_name",
        "organization",
        "status",
        "email",
        "mobile_no",
        "_assign",
        "modified",
    ]
    # Every field the controller names must be a real column on the model.
    available = {field.name for field in CRMLead._meta.concrete_fields}
    declared = LeadListView.default_rows()
    assert set(declared) <= available, f"missing: {sorted(set(declared) - available)}"


def test_get_data_kanban_resolves_lead_status_columns(alice, statuses, auth_api):
    """Kanban column resolution from a Link target, on real data."""
    CRMLead(status=statuses["open"], first_name="Ada").save(user=alice)
    result = list_view(auth_api, view={"view_type": "kanban"}, column_field="status")
    resolved = [c["name"] for c in result["kanban_columns"]]
    assert "New" in resolved and "Junk" in resolved
