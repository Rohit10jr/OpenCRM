"""Tag's carried cases (specs/ACTIVITIES.md §6, §9; act-11).

Ported (REBUILD_PLAN S14) from `backend/tests/`, names, setups and expected answers unchanged:

- `test_doc_caches.py:162-222`, the seven `_user_tags` cases (the `_comments` cases `:51-135` are
  `test_comment_carried.py`'s; the cascade cases `:235-295` SALES');
- `test_route_surface_review.py:129`, `:155`, `:166` (Tag's role table; spec §9);
- `test_permissions.py:757-870` (the registered-rule set), its Tag part (`:862`).

New cases (Codex R-66 F2), each citing the old code it pins: a duplicate create, `remove_tag`
and an invalid name on `add_tag`, and the other ways a Sales User or Sales Manager might try to
remove a tag (rename onto a taken name, bulk delete, a lead's linked-document delete).

The old helpers are `activities.tags` (`frappe_core.doc_caches` in `backend/`). The old paths
become the resource's routes: `/api/resource/Tag` is `tags/`, its PUT a PATCH (PUT is not served).
A create answers 200 under `message`, where `/api/resource/` answered 201 (`API_CONTRACT.md` §4).
The old `session_user` blocks become `save(user=...)` and `add_tag(..., user=...)` (S16); the
lead status "New" is `sales/0002`'s; a Tag row the old test made with `Tag.objects.create` is
saved as Administrator.
"""

import json
from urllib.parse import quote

import pytest

from activities.models import Tag
from activities.tags import add_tag, get_tags, remove_all_tags, remove_tag
from core.exceptions import NameError as FrappeNameError
from sales.models import CRMLead, CRMLeadStatus

pytestmark = pytest.mark.django_db

TAGS = "/api/v1/tags/"


def at(name):
    return f"{TAGS}{quote(name)}/"


# --- test_doc_caches.py:162-222 (`_user_tags`) -----------------------------------------------


@pytest.fixture
def lead(alice):
    lead = CRMLead(first_name="Ada", lead_owner=alice, status=CRMLeadStatus.objects.get(pk="New"))
    lead.save(user=alice)
    return lead


def test_adding_a_tag_stores_it_with_a_leading_comma(alice, lead):
    """``tag.py:110-112`` - ``"," + ",".join(...)``.

    The leading comma is what makes upstream's ``_user_tags LIKE '%,tag,%'`` search work
    (``tag.py:62``), so it is reproduced exactly rather than tidied away.
    """
    add_tag(lead, "urgent", user=alice)

    lead.refresh_from_db()
    assert lead._user_tags == ",urgent"


def test_several_tags_accumulate(alice, lead):
    add_tag(lead, "urgent", user=alice)
    add_tag(lead, "vip", user=alice)

    lead.refresh_from_db()
    assert lead._user_tags == ",urgent,vip"
    assert get_tags(lead) == ["urgent", "vip"]


def test_adding_the_same_tag_twice_is_a_no_op(alice, lead):
    add_tag(lead, "urgent", user=alice)
    add_tag(lead, "urgent", user=alice)

    lead.refresh_from_db()
    assert lead._user_tags == ",urgent"


def test_adding_a_tag_creates_the_Tag_row(alice, lead):
    add_tag(lead, "urgent", user=alice)

    assert Tag.objects.filter(pk="urgent").exists()


def test_removing_a_tag_is_case_insensitive(alice, lead):
    """``tag.py:99`` - ``x.lower() != tag.lower()``."""
    add_tag(lead, "Urgent", user=alice)
    remove_tag(lead, "URGENT")

    lead.refresh_from_db()
    assert lead._user_tags == ""


def test_remove_all_clears_the_column(alice, lead):
    add_tag(lead, "a", user=alice)
    add_tag(lead, "b", user=alice)
    remove_all_tags(lead)

    lead.refresh_from_db()
    assert lead._user_tags == ""
    assert get_tags(lead) == []


def test_tagging_does_not_bump_modified(alice, lead):
    before = CRMLead.objects.values_list("modified", flat=True).get(pk=lead.pk)

    add_tag(lead, "urgent", user=alice)

    after = CRMLead.objects.values_list("modified", flat=True).get(pk=lead.pk)
    assert before == after


# --- test_route_surface_review.py:129-170 (Tag) ----------------------------------------------


@pytest.fixture
def sales_manager(make_user):
    return make_user(
        "route-manager@example.com",
        first_name="Route Manager",
        roles=["Sales Manager"],
    )


@pytest.fixture
def system_manager(make_user):
    return make_user(
        "route-system@example.com",
        first_name="Route System",
        roles=["System Manager"],
    )


def test_a_sales_user_can_create_read_write_and_apply_a_tag(auth_api, alice):
    url = TAGS
    # The port's Tag has no field but its name (the tag text), so create sends the name
    # and the write sends nothing to change; a 200 is the write permission being granted.
    created = auth_api.post(url, {"name": "route-review"}, format="json")
    assert created.status_code == 200, created.content[:300]
    assert auth_api.get(at("route-review")).status_code == 200

    changed = auth_api.patch(at("route-review"), {}, format="json")
    assert changed.status_code == 200, changed.content[:300]

    status = CRMLeadStatus(lead_status="Taggable", type="Open")
    status.save(user=alice)
    lead = CRMLead(
        status=status,
        first_name="Tagged",
        lead_owner=alice,
    )
    lead.save(user=alice)
    add_tag(lead, "route-review", user=alice)

    lead.refresh_from_db()
    assert get_tags(lead) == ["route-review"]
    assert Tag.objects.filter(pk="route-review").exists()


@pytest.mark.parametrize("actor_fixture", ["alice", "sales_manager"])
def test_a_sales_user_and_sales_manager_cannot_delete_a_tag(
    api_as, request, administrator, actor_fixture
):
    tag = Tag(name=f"keep-{actor_fixture}")
    tag.save(user=administrator)
    response = api_as(request.getfixturevalue(actor_fixture)).delete(at(tag.pk))
    assert response.status_code == 403
    assert Tag.objects.filter(pk=tag.pk).exists()


def test_a_system_manager_can_delete_a_tag(api_as, administrator, system_manager):
    tag = Tag(name="delete-system-manager")
    tag.save(user=administrator)
    response = api_as(system_manager).delete(at(tag.pk))
    assert response.status_code == 200, response.content[:300]
    assert not Tag.objects.filter(pk=tag.pk).exists()


# --- New cases (Codex R-66 F2): the old code's answers no old test pinned --------------------


def _error_body(exc_type, message, title="Message"):
    """The whole error body (`core.exceptions.build_error_body`; old
    `backend/frappe_core/exceptions.py`)."""
    return {
        "exception": f"frappe.exceptions.{exc_type}: {message}",
        "exc_type": exc_type,
        "_server_messages": json.dumps([json.dumps({"message": message, "title": title})]),
        "message": message,
        "messages": [message],
    }


def test_creating_a_tag_under_a_taken_name_is_409(api_as, administrator, alice):
    """Old `backend/frappe_core/serializers.py:171-173`, `:195-223`: a create under a name that
    exists is 409 DuplicateEntryError "<DocType> <strong>name</strong> already exists", titled
    "Duplicate Name"; nothing is written."""
    Tag(name="taken").save(user=administrator)

    response = api_as(alice).post(TAGS, {"name": "taken"}, format="json")

    assert response.status_code == 409, response.content[:300]
    assert response.json() == _error_body(
        "DuplicateEntryError", "Tag <strong>taken</strong> already exists", "Duplicate Name"
    )
    assert list(Tag.objects.values_list("pk", "owner")) == [("taken", administrator.pk)]


def test_removing_a_tag_from_a_document_keeps_the_Tag_row(alice, lead):
    """Old `doc_caches.py:137-140` (upstream `tag.py:96-99`): `remove_tag` rewrites the
    document's `_user_tags` only; the `Tag` row is shared by every document using the name."""
    add_tag(lead, "urgent", user=alice)

    remove_tag(lead, "urgent")

    lead.refresh_from_db()
    assert lead._user_tags == ""
    assert Tag.objects.filter(pk="urgent").exists()


def test_adding_a_tag_with_an_invalid_name_is_refused(alice, lead):
    """Old `doc_caches.py:126-134` saves a missing `Tag` row, and the save validates its name
    (old `frappe_core/models.py:275-278`, `naming.py:114-118`): a name with `<` or `>` is
    NameError "Name cannot contain special characters like '<', '>'", raised before the
    document's `_user_tags` is written, so it keeps what it had."""
    add_tag(lead, "urgent", user=alice)

    with pytest.raises(FrappeNameError) as caught:
        add_tag(lead, "bad<tag>", user=alice)

    assert caught.value.message == "Name cannot contain special characters like '<', '>'"
    assert lead._user_tags == ",urgent"
    lead.refresh_from_db()
    assert lead._user_tags == ",urgent"
    assert set(Tag.objects.values_list("pk", flat=True)) == {"urgent"}


@pytest.mark.parametrize("actor_fixture", ["alice", "sales_manager"])
def test_renaming_onto_a_taken_name_does_not_remove_a_tag(api_as, request, administrator, actor_fixture):
    """Old `crm_app/api/client.py:478-489`: `merge` is refused first, 417 "Merging documents is
    not supported"; without it a taken name is 417 "Another Tag with name ... exists, select
    another name". Neither removes a tag: deleting one is Administrator's or System Manager's
    alone (old `metadata_docs.py:166-180`)."""
    for name in ("merge-from", "merge-into"):
        Tag(name=name).save(user=administrator)
    client = api_as(request.getfixturevalue(actor_fixture))

    merged = client.post(at("merge-from") + "rename/", {"new_name": "merge-into", "merge": True}, format="json")
    taken = client.post(at("merge-from") + "rename/", {"new_name": "merge-into"}, format="json")

    assert merged.status_code == 417, merged.content[:300]
    assert merged.json() == _error_body("ValidationError", "Merging documents is not supported")
    assert taken.status_code == 417, taken.content[:300]
    assert taken.json() == _error_body(
        "ValidationError", "Another Tag with name merge-into exists, select another name"
    )
    assert set(Tag.objects.values_list("pk", flat=True)) == {"merge-from", "merge-into"}


@pytest.mark.parametrize("actor_fixture", ["alice", "sales_manager"])
def test_tags_serve_no_bulk_delete(api_as, request, administrator, actor_fixture):
    """`TagViewSet` serves no `bulk-delete/` action (`activities/views.py`), so the path is the
    record route of a tag named "bulk-delete", which takes no POST: 405, and no tag goes. Deleting
    one is Administrator's or System Manager's alone (old `metadata_docs.py:166-180`)."""
    Tag(name="keep-bulk").save(user=administrator)

    response = api_as(request.getfixturevalue(actor_fixture)).post(
        f"{TAGS}bulk-delete/", {"items": json.dumps(["keep-bulk"])}, format="json"
    )

    assert response.status_code == 405, response.content[:300]
    assert Tag.objects.filter(pk="keep-bulk").exists()


@pytest.mark.parametrize("actor_fixture", ["alice", "sales_manager"])
def test_a_leads_linked_document_delete_keeps_a_tag(api_as, request, administrator, actor_fixture):
    """Old `crm_app/api/doc.py:589-634` (`remove_linked_doc_reference`) answers "success" and
    skips an item it may not act on; v2's `leads/<name>/linked-documents/` deletes a linked
    document only where the caller may delete it (PE-26, `core.delete.may_delete`). Deleting a
    tag is Administrator's or System Manager's alone (old `metadata_docs.py:166-180`), so the
    Tag stays."""
    actor = request.getfixturevalue(actor_fixture)
    own = CRMLead(first_name="Linked", lead_owner=actor, status=CRMLeadStatus.objects.get(pk="New"))
    own.save(user=actor)
    Tag(name="keep-linked").save(user=administrator)

    response = api_as(actor).post(
        f"/api/v1/leads/{quote(own.name)}/linked-documents/",
        {"items": [{"doctype": "Tag", "docname": "keep-linked"}], "delete": True},
        format="json",
    )

    assert response.status_code == 200, response.content[:300]
    assert response.json() == {"message": "success"}
    assert Tag.objects.filter(pk="keep-linked").exists()


# --- test_permissions.py:757-870 (the registered-rule set), the Tag part ---------------------


def test_exactly_the_intended_doctypes_have_row_rules():
    """`Tag` is in the old set (`added_by_the_route_surface_review`, `:862`: open for read,
    write and create, System Manager alone for delete, with a list hook too). In v2 its resource
    is ruled with `TagRules` (a CRM role first, PE-55). The rest of the set is each resource's
    own `Access` (`tests/guards/`)."""
    from activities.permissions import TagRules
    from activities.views import TagViewSet
    from core.resources import routed_rule_map

    assert routed_rule_map()[Tag] is TagViewSet
    assert TagViewSet.access.kind == "ruled"
    assert {"list_rule", "has_object_rule"} <= set(TagViewSet.__dict__)
    assert TagViewSet.list_rule.__code__ is not TagRules.list_rule.__code__
    assert "TagRules" in TagViewSet.list_rule.__code__.co_names
    assert "TagRules" in TagViewSet.has_object_rule.__code__.co_names
