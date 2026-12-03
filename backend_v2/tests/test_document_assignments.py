"""The assignment routes on a lead, a deal and an organization (specs/ACTIVITIES.md §3.7, §6 act-10
rows; act-10).

Ported (REBUILD_PLAN S14) from `backend/tests/`, expected answers unchanged:

- `test_phase3_endpoints.py:619`, `:634` (`remove_assignments`), `:669`, `:728`, `:742`
  (`get_assigned_users`), `:762` (`remove_assignments` cancels), `:1362` (`assign_to.add`);
- `test_bulk_actions.py:83`, `:113`, `:126`, `:157` (`assign_to.add_multiple`), `:172`, `:210`
  (`assign_to.remove_multiple`);
- `test_unrouted_doctypes.py:148` (an assignment grants the record route; it calls no
  assignment path, and is ported here, with the assignments, by name).

The old method paths become routes on the record's resource, the doctype and the name in the
URL: `assign_to.add` is `POST <resource>/<name>/assign/`, `add_multiple` `POST
<resource>/bulk-assign/` (`name` the list, in the body), `remove_multiple` `POST
<resource>/bulk-unassign/`, `get_assigned_users` `GET <resource>/<name>/assigned-users/`,
`remove_assignments` `POST <resource>/<name>/remove-assignments/`. The old `session_user` blocks
are `save(user=...)` and `assign_to_user(..., by=...)` (S16; `by=None` where the old call ran with
no session, PE-46); the lead and deal statuses are `sales/0002`'s, where the old tests created
their own. The protection matrix is `test_assignment_routes.py`.

New: `assign/` naming a user who does not exist answers as `backend/` does (409, the database's
refusal; nothing written).
"""

import json
from urllib.parse import quote

import pytest

from activities.assignment import assign_to_user, get_assigned_users
from activities.models import ToDo
from contacts.models import CRMOrganization
from sales.models import CRMDeal, CRMDealStatus, CRMLead, CRMLeadStatus

pytestmark = pytest.mark.django_db

LEADS = "/api/v1/leads/"
MISSING = "CRM-LEAD-9999-00000"


def at(base, name, action):
    return f"{base}{quote(str(name))}/{action}/"


def _lead(owner, saver=None, **fields):
    lead = CRMLead(status=CRMLeadStatus.objects.get(pk="New"), lead_owner=owner, **{"first_name": "Ada", **fields})
    lead.save(user=saver or owner)
    return lead


@pytest.fixture
def lead_fixture(alice):
    """`test_phase3_endpoints.py:426-433`: alice's own lead."""
    return _lead(alice)


# --- ported: test_phase3_endpoints.py -------------------------------------------------------------


def test_remove_assignments_requires_write(auth_api, bob, administrator):
    lead = _lead(bob, saver=administrator, first_name="Bobs")

    response = auth_api.post(at(LEADS, lead.name, "remove-assignments"), {"assignees": [bob.name]}, format="json")
    assert response.status_code == 403


def test_remove_assignments_ignores_a_client_supplied_ignore_permissions(auth_api, bob, administrator):
    """Codex phase-3 High finding: the flag is accepted and write on the record is still asked."""
    lead = _lead(bob, saver=administrator, first_name="Theirs")
    assign_to_user("CRM Lead", lead.name, bob.name, by=None)

    response = auth_api.post(
        at(LEADS, lead.name, "remove-assignments"),
        {"assignees": [bob.name], "ignore_permissions": True},
        format="json",
    )
    assert response.status_code == 403
    assert ToDo.objects.get(reference_type="CRM Lead", reference_name=lead.name, allocated_to=bob).status == "Open"


def test_get_assigned_users_denies_an_invisible_document(auth_api, bob, administrator):
    """Codex phase-3 High finding: the assignees of a record the caller may not read."""
    lead = _lead(bob, saver=administrator, first_name="Theirs")

    response = auth_api.get(at(LEADS, lead.name, "assigned-users"))
    assert response.status_code == 403


def test_get_assigned_users_reads_todo(auth_api, lead_fixture, bob):
    assign_to_user("CRM Lead", lead_fixture.name, bob.name, by=None)
    response = auth_api.get(at(LEADS, lead_fixture.name, "assigned-users"))
    # alice is already assigned: a lead's owner is assigned on create (SALES), so this list
    # is owner + the explicit assignee.
    assert bob.name in response.json()["message"]


def test_get_assigned_users_falls_back_to_the_default(auth_api, bob, administrator):
    """The fallback only fires when there is genuinely no assignment, so this needs a document
    that was never auto-assigned: an organization, not a lead."""
    org = CRMOrganization(organization_name="Acme")
    org.save(user=administrator)

    response = auth_api.get(
        at("/api/v1/organizations/", org.name, "assigned-users"), {"default_assigned_to": bob.name}
    )
    assert response.json()["message"] == [bob.name]


def test_remove_assignments_cancels_rather_than_deletes(auth_api, lead_fixture, bob):
    """A cancelled ToDo grants no access but keeps the audit trail."""
    assign_to_user("CRM Lead", lead_fixture.name, bob.name, by=None)
    response = auth_api.post(
        at(LEADS, lead_fixture.name, "remove-assignments"), {"assignees": [bob.name]}, format="json"
    )
    assert response.status_code == 200

    todo = ToDo.objects.get(reference_type="CRM Lead", reference_name=lead_fixture.name, allocated_to=bob)
    assert todo.status == "Cancelled"
    remaining = get_assigned_users("CRM Lead", lead_fixture.name)
    assert bob.name not in remaining
    lead_fixture.refresh_from_db()
    assert bob.name not in lead_fixture._assign


def test_assign_to_add_creates_the_todo_and_requires_write(auth_api, lead_fixture, bob):
    response = auth_api.post(at(LEADS, lead_fixture.name, "assign"), {"assign_to": [bob.name]}, format="json")
    assert response.status_code == 200
    assert ToDo.objects.filter(reference_type="CRM Lead", reference_name=lead_fixture.name, allocated_to=bob).exists()


# --- ported: test_bulk_actions.py -------------------------------------------------------------------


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
def carol(make_user):
    """A third Sales User who owns nothing, so an assignment to her is always new."""
    return make_user("carol@example.com", first_name="Carol", roles=["Sales User"])


@pytest.fixture
def theirs(bob):
    """A lead alice can neither see nor write (owner or assignee)."""
    return make_leads(bob, 1, prefix="ZZ Bobs")[0]


def open_todos(lead, user):
    return ToDo.objects.filter(reference_type="CRM Lead", reference_name=lead.name, allocated_to=user, status="Open")


def test_add_multiple_assigns_every_document_in_the_list(auth_api, alice, bob, mine):
    """`assign_to.py:148-156`: `add` per name, so a ToDo per (document, user) pair. `name` is
    the *list*, JSON-encoded, and `bulk_assign` / `re_assign` ride along from
    `AssignmentModal.vue`; neither may change the outcome."""
    response = auth_api.post(
        f"{LEADS}bulk-assign/",
        {
            "name": json.dumps([lead.name for lead in mine]),
            "assign_to": [bob.name],
            "bulk_assign": True,
            "re_assign": True,
        },
        format="json",
    )
    assert response.status_code == 200
    # Upstream's add_multiple has no return statement; only single-document `add` answers.
    assert response.json()["message"] is None

    for lead in mine:
        assert open_todos(lead, bob.name).count() == 1
        lead.refresh_from_db()
        # alice is in there too: a lead is assigned to its own owner on insert (SALES). The
        # route adds an assignee, it does not replace the set.
        assert sorted(lead._assign) == sorted([alice.name, bob.name])


def test_add_multiple_accepts_a_real_list_as_well_as_a_json_string(auth_api, bob, mine):
    response = auth_api.post(
        f"{LEADS}bulk-assign/", {"name": [lead.name for lead in mine], "assign_to": bob.name}, format="json"
    )
    assert response.status_code == 200
    assert all(open_todos(lead, bob.name).exists() for lead in mine)


def test_add_multiple_refuses_the_whole_batch_when_one_document_is_denied(auth_api, alice, carol, mine, theirs):
    """One transaction: a refusal anywhere unassigns everything in the call. carol rather than
    bob as the assignee: bob owns `theirs` and is therefore already assigned to it."""
    first = mine[0]
    response = auth_api.post(
        f"{LEADS}bulk-assign/",
        {"name": json.dumps([first.name, theirs.name]), "assign_to": [carol.name]},
        format="json",
    )
    assert response.status_code == 403
    assert response.json()["exc_type"] == "PermissionError"

    assert not open_todos(first, carol.name).exists(), "the earlier document was rolled back"
    assert not open_todos(theirs, carol.name).exists()
    first.refresh_from_db()
    # The ToDo's owner move (sales/signals.py) would have made carol the owner; that went back too.
    assert first.lead_owner_id == alice.name


def test_add_multiple_404s_on_a_name_that_does_not_exist(auth_api, bob, mine):
    first = mine[0]
    response = auth_api.post(
        f"{LEADS}bulk-assign/", {"name": json.dumps([first.name, MISSING]), "assign_to": [bob.name]}, format="json"
    )
    assert response.status_code == 404
    assert response.json()["exc_type"] == "DoesNotExistError"
    assert not open_todos(first, bob.name).exists(), "same transaction rule"


def test_remove_multiple_cancels_every_open_assignment(api_as, administrator, alice, bob, mine):
    """`assign_to.py:191-201`: `get()` then `remove()` per assignee, which is
    `set_status(status="Cancelled")`. Cancelled, never deleted. Run as Administrator because
    assigning a lead hands ownership to the assignee."""
    for lead in mine:
        assign_to_user("CRM Lead", lead.name, bob.name, by=alice.name)
        assign_to_user("CRM Lead", lead.name, alice.name, by=alice.name)

    response = api_as(administrator).post(
        f"{LEADS}bulk-unassign/",
        {
            "names": json.dumps([lead.name for lead in mine]),
            "ignore_permissions": True,  # ListBulkActions.vue sends it; it changes nothing
        },
        format="json",
    )
    assert response.status_code == 200
    assert response.json()["message"] is None

    for lead in mine:
        assert get_assigned_users("CRM Lead", lead.name) == []
        statuses = set(
            ToDo.objects.filter(reference_type="CRM Lead", reference_name=lead.name).values_list("status", flat=True)
        )
        assert statuses == {"Cancelled"}, "cancelled, not deleted"
        lead.refresh_from_db()
        assert lead._assign == []


def test_remove_multiple_needs_write_permission_on_every_document(auth_api, bob, theirs):
    """`ignore_permissions: true` from the frontend must not buy anything."""
    assign_to_user("CRM Lead", theirs.name, bob.name, by=bob.name)

    response = auth_api.post(
        f"{LEADS}bulk-unassign/", {"names": json.dumps([theirs.name]), "ignore_permissions": True}, format="json"
    )
    assert response.status_code == 403
    assert get_assigned_users("CRM Lead", theirs.name) == [bob.name]


# --- ported: test_unrouted_doctypes.py:148 ---------------------------------------------------------


def test_assignment_still_works_through_the_gated_endpoint(alice, bob, administrator, api_as):
    """Assignment is a real feature: an assignee reads the record it was given."""
    deal = CRMDeal(status=CRMDealStatus.objects.get(pk="Qualification"), deal_owner=bob, deal_value=100)
    deal.save(user=administrator)
    assign_to_user("CRM Deal", deal.name, alice.name, by=administrator.name)

    assert alice.name in get_assigned_users("CRM Deal", deal.name)
    # And the assignment does what assignments are for.
    assert api_as(alice).get(f"/api/v1/deals/{quote(deal.name)}/").status_code == 200


# --- new --------------------------------------------------------------------------------------------


@pytest.mark.django_db(transaction=True)
def test_assign_to_a_user_who_does_not_exist_is_the_database_refusal(auth_api, alice, administrator):
    """`backend/`'s answer, pinned (supervisor A-173). The old `assign_to.add`
    (`crm_app/api/client.py:520-540`) passes the name to `assign_to_user`
    (`frappe_core/assignment.py:155-214`), which creates the ToDo with `allocated_to_id=<name>`
    and looks nobody up (`frappe_core/models.py:258-297` validates only text links). No
    transaction is open around it (no `ATOMIC_REQUESTS` in `config/settings/base.py:88-95`;
    `frappe_core/method_views.py:63` calls the function bare), so the insert's own commit checks
    the deferred foreign key and raises `IntegrityError`, which the old handler answers 409
    DuplicateEntryError, title "Duplicate", the database's text as the message
    (`frappe_core/exceptions.py:343-345`). v2 answers the same (`core.exceptions
    .api_exception_handler`) and writes nothing. Transactional: inside a test's own transaction
    the deferred check would never run, so this case flushes `sales/0002`'s rows and writes the
    lead status itself."""
    if not CRMLeadStatus.objects.filter(pk="New").exists():
        CRMLeadStatus(lead_status="New", type="Open").save(user=administrator)
    lead = _lead(alice)

    response = auth_api.post(at(LEADS, lead.name, "assign"), {"assign_to": ["nobody@example.com"]}, format="json")
    assert response.status_code == 409
    body = response.json()
    assert body["exc_type"] == "DuplicateEntryError"
    assert "nobody@example.com" in body["message"]
    assert not ToDo.objects.filter(reference_type="CRM Lead", reference_name=lead.name, allocated_to_id="nobody@example.com").exists()
