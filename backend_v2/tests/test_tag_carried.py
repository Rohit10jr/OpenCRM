"""Tag's carried cases (specs/ACTIVITIES.md §6, §9; act-11).

Ported (REBUILD_PLAN S14) from `backend/tests/`, names, setups and expected answers unchanged:

- `test_doc_caches.py:162-222`, the seven `_user_tags` cases (the `_comments` cases `:51-135` are
  `test_comment_carried.py`'s; the cascade cases `:235-295` SALES');
- `test_route_surface_review.py:129`, `:155`, `:166` (Tag's role table; spec §9);
- `test_permissions.py:757-870` (the registered-rule set), its Tag part (`:862`).

The old helpers are `activities.tags` (`frappe_core.doc_caches` in `backend/`). The old paths
become the resource's routes: `/api/resource/Tag` is `tags/`, its PUT a PATCH (PUT is not served).
A create answers 200 under `message`, where `/api/resource/` answered 201 (`API_CONTRACT.md` §4).
The old `session_user` blocks become `save(user=...)` and `add_tag(..., user=...)` (S16); the
lead status "New" is `sales/0002`'s; a Tag row the old test made with `Tag.objects.create` is
saved as Administrator.
"""

from urllib.parse import quote

import pytest

from activities.models import Tag
from activities.tags import add_tag, get_tags, remove_all_tags, remove_tag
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
