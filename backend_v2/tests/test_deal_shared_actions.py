"""Deal's shared actions and list view, the carried old cases (specs/SALES.md §9, §10, §11;
milestone 11).

Ported (REBUILD_PLAN S14) from ``backend/tests/``, with expected answers unchanged:

- `test_rename.py:45` (an organization a deal points at renames, the deal follows), `:58`
  (a contact keeps its rows and its place on a deal), `:167` (a deal needs write to rename);
- `test_unlink_linked_docs.py:38`, `:112`, `:134`, `:153` (a deal's organization unlinked,
  kept for a deal the caller cannot write, cleared by the organization's bulk delete, and
  the deal deleted from the organization's dialog);
- `test_delete_dialog_links.py:91` (a contact's dialog lists the deal it is on; "remove
  contact" takes it off);
- `test_delete_link_check.py:137` (a notification the caller cannot see blocks the delete);
- `test_contact_rules.py:121` (a lead's email is validated), `:136` (a deal's email comes
  from its contact rows);
- `test_salutation_gender.py:76` (Lead, Deal and CRM Contacts point the two fields at the
  lookups);
- `test_phase4_metadata.py:140` (no layout row in the allowlists), `:347` (kanban columns
  from the deal status Link), `:716`, `:744` (the CRM Deal parameter: every advertised
  filter and group-by field works on the list);
- `test_kanban_defaults.py:23-33` (the CRM Deal part);
- `test_permissions.py:588` (kanban columns from `lead` go through the Lead rules);
- `test_phase3_endpoints.py:1078`, `:1096` (the CRM Deal quick filters; `test_quick_filters.py`
  runs the same names on CRM Fields Layout).

The old method paths become the resources' routes: `rename_doc` is `<resource>/<name>/rename/`,
`get_linked_docs_of_document` `<resource>/<name>/linked-documents/` (GET) and
`remove_linked_doc_reference` the same route (POST), whose source record, the document
being deleted, is the one in the URL (PE-26, DECISIONS 73); `delete_bulk_docs`
`<resource>/bulk-delete/`, answered per item under PE-40 (DECISIONS 69); `frappe.client.delete`
and `DELETE /api/resource/...` the record's DELETE; `PUT /api/resource/...` its PATCH, the
document under `message`; `get_data` `deals/list-view/`; `get_quick_filters` and
`update_quick_filters` `meta/quick-filters/` and `meta/quick-filters/update/`;
`get_filterable_fields` and `get_group_by_fields` `meta/filterable-fields/` and
`meta/group-by-fields/`; `fetch_rows` the deal list. The deal statuses are `sales/0002`'s;
documents are saved through the model as their user.

New (no old test): the deal's linked-document title, its organization else its name (old
`crm_app/api/doc.py:465-466`); `organization` stays readable and filterable (A-12).
"""

import json
from urllib.parse import quote

import pytest

from configuration import field_meta
from configuration.models import FCRMSettings
from contacts.models import Contact, ContactEmail, ContactPhone, CRMOrganization
from notifications.models import CRMNotification
from sales.list_views import DealListView
from sales.models import CRMContacts, CRMDeal, CRMDealStatus, CRMLead, CRMLeadStatus
from sales.views import CRMDealViewSet

pytestmark = pytest.mark.django_db

DEALS = "/api/v1/deals/"
ORGS = "/api/v1/organizations/"
CONTACTS = "/api/v1/contacts/"


def at(base, name, action=""):
    return f"{base}{quote(str(name))}/{action}"


def qualification():
    return CRMDealStatus.objects.get(pk="Qualification")


def make_deal(user, **fields):
    fields.setdefault("status", qualification())
    deal = CRMDeal(**fields)
    deal.save(user=user)
    return deal


def make_org(user, name):
    org = CRMOrganization(organization_name=name)
    org.save(user=user)
    return org


def list_view(client, **inputs):
    inputs.setdefault("filters", {})
    inputs.setdefault("order_by", "modified desc")
    response = client.post(f"{DEALS}list-view/", inputs, format="json")
    assert response.status_code == 200, response.content[:300]
    return response.json()["message"]


def linked(client, base, name):
    response = client.get(at(base, name, "linked-documents/"))
    assert response.status_code == 200, response.content[:300]
    return [(row["reference_doctype"], row["reference_docname"]) for row in response.json()["message"]]


def unlink(client, base, name, items, **extra):
    return client.post(at(base, name, "linked-documents/"), {"items": items, **extra}, format="json")


# --- rename (`test_rename.py`) ----------------------------------------------------------------


def rename(client, base, old, new, **extra):
    return client.post(at(base, old, "rename/"), {"new_name": new, **extra}, format="json")


@pytest.fixture
def renamed_links(alice, administrator):
    """An organization a deal points at (PROTECT), and a contact with email and phone
    rows (CASCADE) that the same deal lists in its contacts table."""
    org = make_org(administrator, "ZZ Contact Org")
    contact = Contact.objects.create_for_user(user=administrator, first_name="ZZ Jane", last_name="Roe")
    ContactEmail.objects.create_for_user(
        user=administrator, parent_contact=contact, email_id="jane@zz.test", is_primary=True, idx=1
    )
    ContactEmail.objects.create_for_user(user=administrator, parent_contact=contact, email_id="jane.alt@zz.test", idx=2)
    ContactPhone.objects.create_for_user(user=administrator, parent_contact=contact, phone="+1 111", idx=1)
    deal = make_deal(alice, deal_owner=alice, organization=org)
    CRMContacts(parent_deal=deal, contact=contact, is_primary=True, idx=1).save(user=alice)
    return org, contact, deal


def test_a_protected_document_can_be_renamed_and_its_links_follow(auth_api, renamed_links):
    org, contact, deal = renamed_links

    response = rename(auth_api, ORGS, "ZZ Contact Org", "ZZ Renamed Org")

    assert response.status_code == 200, response.content[:300]
    assert response.json()["message"] == "ZZ Renamed Org"
    deal.refresh_from_db()
    assert deal.organization_id == "ZZ Renamed Org"
    assert CRMOrganization.objects.filter(pk="ZZ Renamed Org").exists()
    assert not CRMOrganization.objects.filter(pk="ZZ Contact Org").exists()


def test_a_cascading_document_keeps_its_rows_and_its_place_on_others(auth_api, renamed_links):
    org, contact, deal = renamed_links

    assert rename(auth_api, CONTACTS, "ZZ Jane Roe", "ZZ Jane Renamed").status_code == 200

    renamed = Contact.objects.get(pk="ZZ Jane Renamed")
    assert ContactEmail.objects.filter(parent_contact=renamed).count() == 2
    assert ContactPhone.objects.filter(parent_contact=renamed).count() == 1
    assert CRMContacts.objects.get(parent_deal=deal).contact_id == "ZZ Jane Renamed"
    assert not Contact.objects.filter(pk="ZZ Jane Roe").exists()


def test_renaming_needs_write_permission(api_as, bob, renamed_links):
    """bob is a Sales User who owns nothing here; upstream refuses with a 417 and this
    sentence, not a 403."""
    deal = renamed_links[2]
    response = rename(api_as(bob), DEALS, deal.name, "CRM-DEAL-2099-00001")
    assert response.status_code == 417
    assert response.json()["message"] == f"You need write permission on CRM Deal {deal.name} to rename"


# --- unlink from an organization (`test_unlink_linked_docs.py`) ------------------------------


def test_unlink_clears_a_deals_organization_and_frees_the_organization(api_as, administrator, alice):
    organization = make_org(administrator, "ZZ Linked Org")
    deal = make_deal(administrator, deal_owner=alice, organization=organization)
    client = api_as(administrator)

    response = unlink(client, ORGS, organization.pk, [{"doctype": "CRM Deal", "docname": deal.name}])
    assert response.status_code == 200 and response.json()["message"] == "success"
    deal.refresh_from_db()
    assert deal.organization_id is None

    assert linked(client, ORGS, organization.pk) == []

    deleted = client.delete(at(ORGS, organization.pk))
    assert deleted.status_code == 200


def test_unlink_does_not_clear_a_deal_the_user_cannot_write(api_as, administrator, alice, bob):
    organization = make_org(administrator, "ZZ Protected Org")
    deal = make_deal(administrator, deal_owner=alice, organization=organization)

    response = unlink(api_as(bob), ORGS, organization.pk, [{"doctype": "CRM Deal", "docname": deal.name}])
    assert response.status_code == 200 and response.json()["message"] == "success"
    deal.refresh_from_db()
    assert deal.organization_id == organization.pk


def test_bulk_unlink_clears_the_deals_organization_before_deleting_it(api_as, administrator, alice):
    """The answer is PE-40's per-item report (DECISIONS 69) in place of the old "success"."""
    organization = make_org(administrator, "ZZ Bulk Org")
    deal = make_deal(administrator, deal_owner=alice, organization=organization)

    response = api_as(administrator).post(
        f"{ORGS}bulk-delete/", {"items": [organization.pk], "delete_linked": False}, format="json"
    )
    assert response.status_code == 200
    assert response.json()["message"] == {"deleted": [organization.pk], "failed": []}
    assert not CRMOrganization.objects.filter(pk=organization.pk).exists()
    deal.refresh_from_db()
    assert deal.organization_id is None


def test_delete_in_the_dialog_removes_the_deal_and_frees_the_organization(api_as, administrator, alice):
    organization = make_org(administrator, "ZZ Freed Org")
    # Made by alice herself: a deal assigned to her by someone else carries her
    # assignment notification, which refuses the deal's delete as upstream's
    # delete_doc does (FINDINGS.md 76), and the dialog would skip it.
    deal = make_deal(alice, deal_owner=alice, organization=organization)
    client = api_as(administrator)

    unlink(client, ORGS, organization.pk, [{"doctype": "CRM Deal", "docname": deal.name}], delete=True)
    assert not CRMDeal.objects.filter(pk=deal.pk).exists()
    deleted = client.delete(at(ORGS, organization.pk))
    assert deleted.status_code == 200


# --- a contact's dialog (`test_delete_dialog_links.py`) ---------------------------------------


@pytest.fixture
def dialog_deal(administrator, alice):
    """A deal with one contact row. The old fixture also added a comment and a task on the
    deal, which this case never reads (Comment and CRM Task are ACTIVITIES')."""
    contact = Contact.objects.create_for_user(user=administrator, first_name="ZZ Dialog")
    deal = make_deal(administrator, deal_owner=alice)
    CRMContacts(parent_deal=deal, contact=contact, is_primary=True).save(user=administrator)
    return deal


def test_a_contacts_dialog_lists_the_deal_it_is_on_and_unlink_takes_it_off(api_as, administrator, dialog_deal):
    """``delete_doc.py:352-384``: a link from a child row is reported as its parent.
    ``remove_contact`` then clears the deal's contact rows (``crm/api/doc.py:752-766``)."""
    deal = dialog_deal
    client = api_as(administrator)
    contact = Contact.objects.get(first_name="ZZ Dialog")
    assert linked(client, CONTACTS, contact.pk) == [("CRM Deal", deal.pk)]

    response = unlink(
        client, CONTACTS, contact.pk, [{"doctype": "CRM Deal", "docname": deal.pk}], remove_contact=True, delete=False
    )
    assert response.status_code == 200
    assert deal.contacts.count() == 0
    assert linked(client, CONTACTS, contact.pk) == []


# --- a hidden reference (`test_delete_link_check.py`) -----------------------------------------


def test_a_reference_the_caller_cannot_see_still_blocks_the_delete(api_as, alice, bob):
    """The case the dialog cannot catch: alice's list is permission-filtered, so a
    notification addressed to bob does not appear, Unlink All leaves it, and the delete
    must still refuse. The message names it as upstream's would, and no more. The bulk
    delete answers PE-40's per-item report (DECISIONS 69) in place of the old 417; the
    item's message is the same sentence."""
    deal = make_deal(alice, deal_owner=alice)  # made by alice: no assignment notification
    hidden = CRMNotification(
        type="Mention", from_user=bob, to_user=bob, message="private",
        reference_doctype="CRM Deal", reference_name=deal.pk,
    )
    hidden.save(user=bob)
    refusal = f"Cannot delete or cancel because CRM Deal {deal.pk} is linked with CRM Notification {hidden.pk}"
    client = api_as(alice)
    assert client.get(at(DEALS, deal.pk, "linked-documents/")).json()["message"] == []

    response = client.delete(at(DEALS, deal.pk))
    assert response.status_code == 417, response.content[:300]
    assert response.json()["exc_type"] == "LinkExistsError"
    assert response.json()["message"] == refusal
    assert "private" not in response.content.decode()
    assert CRMDeal.objects.filter(pk=deal.pk).exists()

    response = client.post(f"{DEALS}bulk-delete/", {"items": [deal.pk], "delete_linked": True}, format="json")
    assert response.status_code == 200, response.content[:300]
    assert response.json()["message"] == {"deleted": [], "failed": [{"name": deal.pk, "message": refusal}]}
    assert CRMDeal.objects.filter(pk=deal.pk).exists()


# --- email and the two lookups (`test_contact_rules.py`, `test_salutation_gender.py`) ---------


def test_a_lead_email_is_validated(auth_api, alice):
    """crm_lead.py:146 validates the lead's email explicitly, before the owner check."""
    response = auth_api.post(
        "/api/v1/leads/", {"first_name": "ZZ", "email": "nope", "lead_owner": alice.name}, format="json"
    )
    assert response.status_code == 417
    assert response.json()["exc_type"] == "InvalidEmailAddressError"
    assert response.json()["message"] == "nope is not a valid Email Address"
    assert not CRMLead.objects.filter(first_name="ZZ").exists()


def test_a_deals_email_comes_from_its_contact_rows(auth_api, alice):
    """A deal's email is derived from its primary contact on every save
    (crm_deal.py:120-149), upstream too, so a typed value never reaches the Email
    check there; the address is validated on the contact's row instead."""
    deal = make_deal(alice, deal_owner=alice)
    response = auth_api.patch(at(DEALS, deal.name), {"email": "x y"}, format="json")
    assert response.status_code == 200
    assert response.json()["message"]["email"] == ""


def test_wherever_a_crm_doctype_has_the_fields_they_point_at_the_two_lookups():
    """Their metadata is upstream's JSON and always said Link; only the target doctypes
    were missing, which is why the lead's dropdowns listed nothing."""
    targets = {"salutation": "Salutation", "gender": "Gender"}
    seen = 0
    for doctype in ("CRM Lead", "CRM Deal", "CRM Contacts"):
        fields = {f["fieldname"]: f for f in field_meta.get_fields(doctype)}
        for fieldname, target in targets.items():
            if fieldname in fields:
                assert fields[fieldname]["fieldtype"] == "Link", (doctype, fieldname)
                assert fields[fieldname]["options"] == target, (doctype, fieldname)
                seen += 1
    assert seen >= 2


# --- metadata (`test_phase4_metadata.py`, `test_phase3_endpoints.py`) -------------------------


def meta_names(client, route, doctype):
    response = client.get(f"/api/v1/meta/{route}/", {"doctype": doctype})
    assert response.status_code == 200, response.content[:300]
    return [f["fieldname"] for f in response.json()["message"]]


def test_layout_fieldtypes_never_reach_the_allowlists(auth_api):
    for doctype in ("CRM Lead", "CRM Deal"):
        for route in ("filterable-fields", "group-by-fields"):
            names = set(meta_names(auth_api, route, doctype))
            layout = {
                f["fieldname"]
                for f in field_meta.get_fields(doctype)
                if f["fieldtype"] in field_meta.LAYOUT_FIELDTYPES
            }
            assert not (names & layout)


@pytest.mark.parametrize("doctype", ["CRM Deal"])
def test_every_filterable_field_is_actually_filterable(doctype, auth_api):
    """C7 moved the allowlists off the Django model and onto the DocType JSON.

    That is right, but it introduces a way to be wrong that did not exist before: a
    field present in the JSON but never materialised as a column would now be offered
    in the filter dropdown and then 417 when used. Every advertised field is exercised
    against the real query layer. (The CRM Deal parameter; the list route answers
    anything but 200 where the old query raised.)
    """
    failures = []
    for fieldname in meta_names(auth_api, "filterable-fields", doctype):
        response = auth_api.get(
            DEALS,
            {"fields": json.dumps(["name"]), "filters": json.dumps({fieldname: ["is", "set"]}), "limit_page_length": 1},
        )
        if response.status_code != 200:
            failures.append(f"{fieldname}: {response.json().get('message')}")
    assert not failures, f"{doctype} advertises unfilterable fields: {failures}"


@pytest.mark.parametrize("doctype", ["CRM Deal"])
def test_every_group_by_field_is_actually_orderable(doctype, auth_api):
    """Same risk on the group-by list, which the UI turns into an ``order_by``."""
    failures = []
    for fieldname in meta_names(auth_api, "group-by-fields", doctype):
        response = auth_api.get(
            DEALS, {"fields": json.dumps(["name"]), "order_by": f"{fieldname} asc", "limit_page_length": 1}
        )
        if response.status_code != 200:
            failures.append(f"{fieldname}: {response.json().get('message')}")
    assert not failures, f"{doctype} advertises ungroupable fields: {failures}"


def test_quick_filters_fall_back_to_the_standard_filter_fields(auth_api):
    """The old database had no stored row unless its `seeded` fixture ran; v2 writes the six
    by migration (`configuration/0012`), so the Deal row is removed to reach the fallback."""
    from configuration.models import CRMGlobalSettings

    CRMGlobalSettings.objects.filter(type="Quick Filters", dt="CRM Deal").delete()
    response = auth_api.get("/api/v1/meta/quick-filters/", {"doctype": "CRM Deal"})
    assert response.status_code == 200
    assert [f["fieldname"] for f in response.json()["message"]] == [
        "organization",
        "email",
        "status",
    ]


def test_update_quick_filters_is_read_back_by_get_quick_filters(auth_api):
    auth_api.post(
        "/api/v1/meta/quick-filters/update/",
        {"quick_filters": ["email"], "old_filters": [], "doctype": "CRM Deal"},
        format="json",
    )
    response = auth_api.get("/api/v1/meta/quick-filters/", {"doctype": "CRM Deal"})
    assert [f["fieldname"] for f in response.json()["message"]] == ["email"]


# --- kanban (`test_phase4_metadata.py`, `test_kanban_defaults.py`) ----------------------------


def test_kanban_columns_from_a_link_target(auth_api):
    """The old fixture created the two statuses "Qualification" and "Won"; `sales/0002`
    seeds seven, so the other five are removed here to keep that fixture."""
    CRMDealStatus.objects.exclude(pk__in=["Qualification", "Won"]).delete()
    result = list_view(auth_api, view={"view_type": "kanban"}, column_field="status")
    assert {c["name"] for c in result["kanban_columns"]} == {"Qualification", "Won"}


def test_the_three_doctypes_declare_upstreams_kanban_defaults():
    """The CRM Deal part; CRM Lead's is `test_lead_shared_actions.py`'s, CRM Task's
    ACTIVITIES'."""
    expected = {
        "CRM Deal": ("status", "organization", ["annual_revenue", "email", "mobile_no", "_assign", "modified"]),
    }
    for doctype, (column_field, title_field, fields) in expected.items():
        settings = DealListView.default_kanban_settings()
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
    """One lead and one deal owned by each of boss / manager / rep / outsider."""
    lead_status = CRMLeadStatus.objects.get(pk="New")
    out = {"leads": {}, "deals": {}}
    for key in ("boss", "manager", "rep", "outsider"):
        lead = CRMLead(status=lead_status, first_name=key.title(), lead_owner=users[key])
        lead.save(user=administrator)
        out["leads"][key] = lead
        out["deals"][key] = make_deal(administrator, deal_owner=users[key])
    return out


def test_kanban_columns_from_a_restricted_link_are_permission_filtered(records, users, enable_hierarchy, api_as):
    """Also found by probing rather than by review.

    Kanban resolves its columns from the Link target's rows. Upstream does that with
    ``frappe.get_all``, which applies permissions; going straight to the manager would
    enumerate rows the user cannot see. Grouping deals by ``lead`` is the case that
    exposes it - CRM Lead *is* restricted.
    """
    enable_hierarchy(False)
    result = list_view(api_as(users["rep"]), view={"view_type": "kanban"}, column_field="lead")
    resolved = {c["name"] for c in result["kanban_columns"]}
    # Four leads exist; rep may see exactly one, so exactly one column may appear.
    assert resolved == {records["leads"]["rep"].name}
    for hidden in ("boss", "manager", "outsider"):
        assert records["leads"][hidden].name not in resolved


# --- new: the deal's title and its organization (SALES §9) ------------------------------------


def test_a_deal_in_a_linked_list_is_titled_by_its_organization_else_its_name(api_as, administrator, alice):
    """Old `crm_app/api/doc.py:465-466` (upstream `crm/api/doc.py:700-708`)."""
    organization = make_org(administrator, "ZZ Titled Org")
    with_org = make_deal(administrator, deal_owner=alice, organization=organization)
    contact = Contact.objects.create_for_user(user=administrator, first_name="ZZ Titled")
    without_org = make_deal(administrator, deal_owner=alice)
    CRMContacts(parent_deal=without_org, contact=contact, is_primary=True).save(user=administrator)
    client = api_as(administrator)

    titles = {row["reference_docname"]: row["title"] for row in client.get(at(ORGS, organization.pk, "linked-documents/")).json()["message"]}
    assert titles == {with_org.name: "ZZ Titled Org"}
    titles = {row["reference_docname"]: row["title"] for row in client.get(at(CONTACTS, contact.pk, "linked-documents/")).json()["message"]}
    assert titles == {without_org.name: without_org.name}


def test_organization_stays_readable_and_filterable(auth_api, administrator, alice):
    """A-12: `organization` is the deal's `SEARCH_FIELD`; it stays in the readable and
    filterable fields, or link search stops matching on it."""
    assert "organization" in CRMDealViewSet.readable_fields
    assert "organization" in CRMDealViewSet.filterable_fields
    organization = make_org(administrator, "ZZ Filter Org")
    deal = make_deal(alice, deal_owner=alice, organization=organization)
    make_deal(alice, deal_owner=alice)
    response = auth_api.get(
        DEALS,
        {"fields": json.dumps(["name", "organization"]), "filters": json.dumps({"organization": organization.pk})},
    )
    assert response.status_code == 200, response.content[:300]
    assert response.json()["message"] == [{"name": deal.name, "organization": organization.pk}]
