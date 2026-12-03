"""Comment's carried cases (specs/ACTIVITIES.md §6, §9-§13, act-4).

TARGET: backend_v2/tests/test_comment_carried.py

Ported (REBUILD_PLAN S14) from ``backend/tests/``, expected answers unchanged:

- `test_attachment_access.py:69` (the Comment parameter), `:88`, `:98`, `:115`, `:136`,
  `:151`, `:156`, `:218`, `:227` (the Comment rule; `:245`, the timeline, is in `test_timeline.py`; the
  Communication and File cases are act-5's and act-6's);
- `test_doc_caches.py:51-135` (`_comments`; the tag cases `:162-222` are act-11's);
- `test_phase5_async.py:251`, `:271`, `:290`, `:308`, `:323` (a comment raises its lead);
- `test_platform_models.py:335` and the Comment parameter of `:343`;
- `test_permissions.py:757-870` (the registered-rule set), its Comment part;
- `test_rename.py:70-92` (dynamic links and versions follow a rename);
- `test_delete_link_check.py:160` (comments go with the deal);
- `test_delete_dialog_links.py:55`, `:65`, `:82` (their Comment parts; the CRM Task parts are
  in `test_task_carried.py`).

The old paths become the resources' routes: `/api/resource/Comment` is `comments/`, its PUT a
PATCH, `frappe.client.insert` the resource's create (`{"doc": {...}}` becomes the create's
own body, PORT_MAP), `frappe.client.rename_doc` `<resource>/<name>/rename/`,
`frappe.client.delete` the record's DELETE, `get_linked_docs_of_document` and
`remove_linked_doc_reference` `<resource>/<name>/linked-documents/` (GET, POST),
`delete_bulk_docs` `<resource>/bulk-delete/` (PE-40's per-item answer). A create answers 200
under `message`, where `/api/resource/` answered 201 (API_CONTRACT). Documents are saved
through the model as their user; the lead and deal statuses are `sales/0002`'s; the old
`session_user` blocks become `save(user=...)`. New, no old test: that the cleanup is not
wired onto Comment itself. The NOTIFICATIONS seam is `test_notification_comment.py`.
"""

from urllib.parse import quote

import pytest

from activities.models import Comment, CRMTask, ToDo
from activities.signals import rebuild_comment_cache
from configuration.models import FCRMSettings
from contacts.models import Contact, CRMOrganization
from core.models import Version
from sales.models import CRMContacts, CRMDeal, CRMDealStatus, CRMLead, CRMLeadStatus

pytestmark = pytest.mark.django_db

COMMENTS = "/api/v1/comments/"
DEALS = "/api/v1/deals/"
CONTACTS = "/api/v1/contacts/"

BODY = "We can go down to 400k if they push back."
REMARK = "Client is desperate, hold firm on price."


def at(base, name, action=""):
    return f"{base}{quote(str(name))}/{action}"


def make_comment(user, **fields):
    fields.setdefault("comment_type", "Comment")
    comment = Comment(**fields)
    comment.save(user=user)
    return comment


def make_deal(user, **fields):
    fields.setdefault("status", CRMDealStatus.objects.get(pk="Qualification"))
    deal = CRMDeal(**fields)
    deal.save(user=user)
    return deal


# --- test_attachment_access.py (the Comment parts) -------------------------------------------


@pytest.fixture
def hidden_deal(administrator, bob):
    """A deal owned by bob, with a comment on it (the old fixture's email and private
    attachment are act-5's and act-6's)."""
    deal = make_deal(administrator, deal_owner=bob, deal_value=555555)
    make_comment(administrator, content=REMARK, reference_doctype="CRM Deal", reference_name=deal.name)
    return deal


@pytest.fixture
def own_deal(administrator, alice):
    deal = make_deal(administrator, status=CRMDealStatus.objects.get(pk="Won"), deal_owner=alice, deal_value=10)
    make_comment(administrator, content="mine", reference_doctype="CRM Deal", reference_name=deal.name)
    return deal


@pytest.mark.parametrize("doctype", ["Comment"])
def test_the_list_hides_rows_hanging_off_an_invisible_record(alice, hidden_deal, api_as, doctype):
    client = api_as(alice)
    assert client.get(at(DEALS, hidden_deal.name)).status_code == 403
    assert client.get(COMMENTS).json()["message"] == []


def test_an_internal_remark_is_not_readable(alice, hidden_deal, api_as):
    row = Comment.objects.get(reference_name=hidden_deal.name, comment_type="Comment")
    assert api_as(alice).get(at(COMMENTS, row.name)).status_code == 403


def test_a_comment_cannot_be_forged_onto_an_invisible_record(alice, hidden_deal, api_as):
    """Commenting is an edit of the record's history, so it needs **write** on the parent,
    not read."""
    response = api_as(alice).post(
        COMMENTS,
        {
            "comment_type": "Comment",
            "content": "forged",
            "reference_doctype": "CRM Deal",
            "reference_name": hidden_deal.name,
        },
        format="json",
    )
    assert response.status_code == 403
    assert not Comment.objects.filter(content="forged").exists()


def test_the_other_create_door_is_closed_too(alice, hidden_deal, api_as):
    """The old `frappe.client.insert` door; in v2 it is the resource's create (PORT_MAP:
    "each resource's"), so the one create route is the door, checked against the parent."""
    response = api_as(alice).post(
        COMMENTS,
        {
            "comment_type": "Comment",
            "content": "forged via insert",
            "reference_doctype": "CRM Deal",
            "reference_name": hidden_deal.name,
        },
        format="json",
    )
    assert response.status_code == 403
    assert not Comment.objects.filter(content="forged via insert").exists()


def test_an_attachment_cannot_be_moved_onto_an_invisible_record(alice, own_deal, hidden_deal, api_as):
    """Reparenting is a write against the destination, and the destination is what
    matters."""
    mine = Comment.objects.get(reference_name=own_deal.name)
    response = api_as(alice).patch(at(COMMENTS, mine.name), {"reference_name": hidden_deal.name}, format="json")
    assert response.status_code in (403, 400)


def test_you_can_still_see_attachments_on_your_own_record(alice, own_deal, api_as):
    rows = api_as(alice).get(COMMENTS).json()["message"]
    assert [r["content"] for r in rows] == ["mine"]


def test_you_can_still_comment_on_your_own_record(alice, own_deal, api_as):
    assert api_as(alice).post(
        COMMENTS,
        {
            "comment_type": "Comment",
            "content": "my note",
            "reference_doctype": "CRM Deal",
            "reference_name": own_deal.name,
        },
        format="json",
    ).status_code == 200


def test_a_row_referencing_nothing_is_not_hidden(alice, api_as, administrator):
    """Orphans hide nothing, and the product creates them."""
    make_comment(administrator, content="standalone")
    rows = api_as(alice).get(COMMENTS).json()["message"]
    assert "standalone" in [r["content"] for r in rows]


def test_a_row_referencing_an_unrestricted_doctype_is_not_hidden(alice, api_as, administrator):
    """A comment on an Organization, which alice may read, is not hidden."""
    org = CRMOrganization(organization_name="Acme")
    org.save(user=administrator)
    make_comment(
        administrator, content="about acme", reference_doctype="CRM Organization", reference_name=org.name
    )
    rows = api_as(alice).get(COMMENTS).json()["message"]
    assert "about acme" in [r["content"] for r in rows]


# --- test_doc_caches.py:51-135 (`_comments`) -------------------------------------------------


@pytest.fixture
def lead(alice):
    lead = CRMLead(first_name="Ada", lead_owner=alice, status=CRMLeadStatus.objects.get(pk="New"))
    lead.save(user=alice)
    return lead


def _comment(user, lead, content, **kwargs):
    return make_comment(
        user,
        reference_doctype="CRM Lead",
        reference_name=lead.pk,
        content=content,
        comment_type=kwargs.pop("comment_type", "Comment"),
        **kwargs,
    )


def test_adding_a_comment_fills_the_cache(alice, lead):
    _comment(alice, lead, "First note")

    lead.refresh_from_db()
    assert len(lead._comments) == 1
    assert lead._comments[0]["comment"] == "First note"
    assert lead._comments[0]["by"] == alice.name


def test_the_cache_holds_the_comment_name(alice, lead):
    comment = _comment(alice, lead, "Note")

    lead.refresh_from_db()
    assert lead._comments[0]["name"] == comment.pk


def test_deleting_a_comment_removes_it_from_the_cache(alice, lead):
    comment = _comment(alice, lead, "Note")
    comment.delete()

    lead.refresh_from_db()
    assert lead._comments == []


def test_editing_a_comment_updates_the_cache(alice, lead):
    comment = _comment(alice, lead, "Original")
    comment.content = "Edited"
    comment.save(user=alice)

    lead.refresh_from_db()
    assert lead._comments[0]["comment"] == "Edited"
    assert len(lead._comments) == 1


def test_a_long_comment_is_truncated_in_the_cache(alice, lead):
    """`comment.py:130-131`: 97 characters plus an ellipsis, and only in the cache."""
    long_content = "x" * 150
    comment = _comment(alice, lead, long_content)

    lead.refresh_from_db()
    cached = lead._comments[0]["comment"]
    assert cached == "x" * 97 + "..."
    comment.refresh_from_db()
    assert comment.content == long_content


def test_a_comment_at_the_limit_is_not_truncated(alice, lead):
    _comment(alice, lead, "y" * 100)

    lead.refresh_from_db()
    assert lead._comments[0]["comment"] == "y" * 100


def test_non_comment_types_are_excluded(alice, lead):
    """`comment.py:127-128`: likes and assignments share the table but are not comments."""
    _comment(alice, lead, "A like", comment_type="Like")
    _comment(alice, lead, "An assignment", comment_type="Assignment")
    _comment(alice, lead, "A real comment")

    lead.refresh_from_db()
    assert [c["comment"] for c in lead._comments] == ["A real comment"]


def test_the_cache_is_capped_at_one_hundred(alice, lead):
    """`comment.py:195`: `_comments[-100:]`."""
    for i in range(105):
        _comment(alice, lead, f"Note {i}")

    lead.refresh_from_db()
    assert len(lead._comments) == 100
    assert lead._comments[-1]["comment"] == "Note 104"


def test_the_cache_write_does_not_bump_modified(alice, lead):
    """A cache refresh is not a document edit (`tag.py:114`). Exercises
    `rebuild_comment_cache` directly: a comment insert also queues the timestamp bump below,
    which deliberately does move `modified`."""
    _comment(alice, lead, "Note")

    before = CRMLead.objects.values_list("modified", flat=True).get(pk=lead.pk)
    rebuild_comment_cache("CRM Lead", lead.pk)
    after = CRMLead.objects.values_list("modified", flat=True).get(pk=lead.pk)
    assert before == after


# --- test_phase5_async.py:251, :271, :290, :308, :323 (update_modified_background) -----------
#
# The bump is queued when the transaction commits (PE-47, `temp` A-162), so each case runs its
# commit callbacks, the negative ones included, or they would pass without the bump ever being
# asked. A harness change only: the expected answers are the old ones.


def test_commenting_bumps_modified_so_the_lead_rises(alice, lead, django_capture_on_commit_callbacks):
    """`crm/utils/__init__.py:238-253`: the default list sort is `modified desc`."""
    before = CRMLead.objects.values_list("modified", flat=True).get(pk=lead.pk)
    with django_capture_on_commit_callbacks(execute=True):
        make_comment(alice, reference_doctype="CRM Lead", reference_name=lead.pk, content="Called them")
    after = CRMLead.objects.values_list("modified", flat=True).get(pk=lead.pk)
    assert after > before


def test_the_bump_does_not_rewrite_modified_by(alice, bob, lead, django_capture_on_commit_callbacks):
    """The whole reason it is a bare UPDATE (`update_modified=False` upstream)."""
    before = CRMLead.objects.values_list("modified_by", flat=True).get(pk=lead.pk)
    with django_capture_on_commit_callbacks(execute=True):
        make_comment(bob, reference_doctype="CRM Lead", reference_name=lead.pk, content="Someone else's note")
    after = CRMLead.objects.values_list("modified_by", flat=True).get(pk=lead.pk)
    assert after == before


def test_only_leads_and_deals_bump(alice, administrator, django_capture_on_commit_callbacks):
    """`crm/utils/__init__.py:165`: the guard is a two-item allowlist."""
    org = CRMOrganization(organization_name="Acme")
    org.save(user=administrator)
    before = CRMOrganization.objects.values_list("modified", flat=True).get(pk=org.pk)

    with django_capture_on_commit_callbacks(execute=True):
        make_comment(alice, reference_doctype="CRM Organization", reference_name=org.pk, content="hi")
    after = CRMOrganization.objects.values_list("modified", flat=True).get(pk=org.pk)
    assert after == before


def test_non_comment_types_do_not_bump(alice, lead, django_capture_on_commit_callbacks):
    """`crm/utils/__init__.py:242`: likes and assignments share the table."""
    before = CRMLead.objects.values_list("modified", flat=True).get(pk=lead.pk)
    with django_capture_on_commit_callbacks(execute=True):
        make_comment(alice, comment_type="Like", reference_doctype="CRM Lead", reference_name=lead.pk, content="liked")
    after = CRMLead.objects.values_list("modified", flat=True).get(pk=lead.pk)
    assert after == before


def test_the_bump_is_off_when_the_setting_is_off(alice, lead, administrator, django_capture_on_commit_callbacks):
    """FCRM Settings' `update_timestamp_on_new_communication`
    (`crm/utils/__init__.py:158-160`)."""
    settings_row = FCRMSettings.load_or_create(user=administrator)
    settings_row.update_timestamp_on_new_communication = False
    settings_row.save(user=administrator)

    before = CRMLead.objects.values_list("modified", flat=True).get(pk=lead.pk)
    with django_capture_on_commit_callbacks(execute=True):
        make_comment(alice, reference_doctype="CRM Lead", reference_name=lead.pk, content="quiet")
    after = CRMLead.objects.values_list("modified", flat=True).get(pk=lead.pk)
    assert after == before


# --- test_platform_models.py:335, and the Comment parameter of :343 ---------------------------


def test_comment_defaults_to_the_countable_type(alice):
    """`crm/api/doc.py:666` counts `comment_type="Comment"`."""
    c = Comment(content="Hi")
    c.save(user=alice)
    assert c.comment_type == "Comment"


@pytest.mark.parametrize("model", [Comment])
def test_platform_doctypes_carry_the_standard_fields(model):
    names = {f.name for f in model._meta.get_fields() if getattr(f, "concrete", False)}
    assert {"name", "owner", "modified_by", "creation", "modified", "idx", "docstatus"} <= names
    assert {"_assign", "_liked_by", "_comments", "_user_tags"} <= names


# --- test_permissions.py:757-870 (the registered-rule set), the Comment part -----------------


def test_exactly_the_intended_doctypes_have_row_rules():
    """`Comment` is in the old set (`added_by_phase_4`, "rows that hang off another
    document"): in v2 its resource is ruled, with the deferring rule and the destination
    re-check. The rest of the set is each resource's own `Access` (`tests/guards/`)."""
    from activities.permissions import CommentRules
    from activities.views import CommentViewSet
    from core.resources import routed_rule_map

    assert routed_rule_map()[Comment] is CommentViewSet
    assert CommentViewSet.access.kind == "ruled"
    assert {"list_rule", "has_object_rule"} <= set(CommentViewSet.__dict__)
    assert CommentViewSet.reference_fields == ("reference_doctype", "reference_name")
    # The resource's rules are the deferring rule, not a rule of its own.
    assert CommentViewSet.list_rule.__code__ is not CommentRules.list_rule.__code__
    assert "CommentRules" in CommentViewSet.list_rule.__code__.co_names
    assert "CommentRules" in CommentViewSet.has_object_rule.__code__.co_names


# --- test_rename.py:70-92 --------------------------------------------------------------------


@pytest.fixture
def linked(alice, administrator):
    """The old fixture's contact (the organization and deal parts are SALES')."""
    contact = Contact.objects.create_for_user(user=administrator, first_name="ZZ Jane", last_name="Roe")
    return contact


def test_dynamic_links_and_versions_follow(auth_api, alice, linked):
    """Comment, ToDo and Version name the document by doctype and name, with no foreign
    key; `rename_dynamic_links` and `rename_versions` upstream."""
    make_comment(alice, content="hi", reference_doctype="Contact", reference_name="ZZ Jane Roe")
    ToDo(allocated_to=alice, description="call", reference_type="Contact", reference_name="ZZ Jane Roe").save(
        user=alice
    )
    Version(ref_doctype="Contact", docname="ZZ Jane Roe", data="{}").save(user=alice)
    # The same name on another doctype must not move.
    make_comment(alice, content="other", reference_doctype="CRM Lead", reference_name="ZZ Jane Roe")

    response = auth_api.post(at(CONTACTS, "ZZ Jane Roe", "rename/"), {"new_name": "ZZ Jane Renamed"}, format="json")
    assert response.status_code == 200, response.content[:300]

    assert Comment.objects.filter(reference_doctype="Contact", reference_name="ZZ Jane Renamed").count() == 1
    assert ToDo.objects.filter(reference_type="Contact", reference_name="ZZ Jane Renamed").count() == 1
    assert Version.objects.filter(ref_doctype="Contact", docname="ZZ Jane Renamed").count() == 1
    assert Comment.objects.filter(reference_doctype="CRM Lead", reference_name="ZZ Jane Roe").count() == 1


# --- test_delete_link_check.py:160 -----------------------------------------------------------


@pytest.fixture
def deal(alice):
    """A deal alice owns and made herself, so no assignment notification points at it."""
    return make_deal(alice, deal_owner=alice)


def test_comments_do_not_block_and_go_with_the_deal(api_as, administrator, alice, deal):
    """Comment is in `ignore_links_on_delete`; `delete_dynamic_links` removes it."""
    make_comment(alice, reference_doctype="CRM Deal", reference_name=deal.pk, content="hi")
    response = api_as(administrator).delete(at(DEALS, deal.pk))
    assert response.status_code == 200, response.content[:300]
    assert not CRMDeal.objects.filter(pk=deal.pk).exists()
    assert not Comment.objects.filter(content="hi").exists()


# --- test_delete_dialog_links.py:55, :65, :82 (the Comment parts) ----------------------------


@pytest.fixture
def dialog_deal(administrator, alice):
    """A deal as the dialog makes it: one contact row, one comment, one task."""
    contact = Contact.objects.create_for_user(user=administrator, first_name="ZZ Dialog")
    deal = make_deal(administrator, deal_owner=alice)
    CRMContacts(parent_deal=deal, contact=contact, is_primary=True).save(user=administrator)
    make_comment(administrator, reference_doctype="CRM Deal", reference_name=deal.pk, content="hi")
    CRMTask(title="ZZ follow up", reference_doctype="CRM Deal", reference_docname=deal.pk).save(user=administrator)
    return deal


def linked_rows(client, base, name):
    response = client.get(at(base, name, "linked-documents/"))
    assert response.status_code == 200, response.content[:300]
    return [(row["reference_doctype"], row["reference_docname"]) for row in response.json()["message"]]


def test_a_deals_own_contact_row_and_its_comments_are_not_linked_documents(api_as, administrator, dialog_deal):
    deal = dialog_deal
    task = CRMTask.objects.get(reference_docname=deal.pk)
    rows = linked_rows(api_as(administrator), DEALS, deal.pk)
    assert ("CRM Task", str(task.pk)) in rows
    # The task's creation may notify the deal's owner; a CRM Notification is a linked
    # document upstream lists too. What must be absent is the deal's own row and its
    # comment.
    assert {doctype for doctype, _ in rows} <= {"CRM Task", "CRM Notification"}


def test_unlink_all_then_delete_works_and_the_comment_goes_with_the_deal(api_as, administrator, dialog_deal):
    """The page dialog's Unlink path: an unlinked comment was left orphaned."""
    deal = dialog_deal
    client = api_as(administrator)
    items = [{"doctype": d, "docname": n} for d, n in linked_rows(client, DEALS, deal.pk)]
    response = client.post(
        at(DEALS, deal.pk, "linked-documents/"),
        {"items": items, "remove_contact": False, "delete": False},
        format="json",
    )
    assert response.status_code == 200 and response.json()["message"] == "success"
    assert linked_rows(client, DEALS, deal.pk) == []

    response = client.delete(at(DEALS, deal.pk))
    assert response.status_code == 200, response.content[:300]
    assert not CRMDeal.objects.filter(pk=deal.pk).exists()
    assert not Comment.objects.filter(reference_doctype="CRM Deal", reference_name=deal.pk).exists()
    assert not Comment.objects.filter(reference_name="", content="hi").exists()
    assert CRMTask.objects.get(title="ZZ follow up").reference_docname == ""


def test_bulk_delete_deletes_the_comments_instead_of_orphaning_them(api_as, administrator, dialog_deal):
    deal = dialog_deal
    client = api_as(administrator)
    response = client.post(f"{DEALS}bulk-delete/", {"items": [deal.pk], "delete_linked": False}, format="json")
    assert response.status_code == 200, response.content[:300]
    assert not CRMDeal.objects.filter(pk=deal.pk).exists()
    assert not Comment.objects.filter(content="hi").exists()
    assert CRMTask.objects.get(title="ZZ follow up").reference_docname == ""


# --- new: the cleanup is not wired onto Comment itself (spec §3.1) ---------------------------


def test_deleting_a_comment_keeps_the_rows_that_name_it(api_as, alice, administrator):
    """Comment is a reference doctype in `core/children.py`, so deleting one runs no
    cleanup of its own, as `backend/` (`frappe_core/children.py:296-300`): a ToDo naming it
    stays (a File would too, act-6)."""
    comment = make_comment(administrator, content="standalone")
    todo = ToDo(allocated_to=alice, description="read", reference_type="Comment", reference_name=comment.pk)
    todo.save(user=administrator)
    response = api_as(administrator).delete(at(COMMENTS, comment.pk))
    assert response.status_code == 200, response.content[:300]
    assert not Comment.objects.filter(pk=comment.pk).exists()
    assert ToDo.objects.filter(pk=todo.pk).exists()
