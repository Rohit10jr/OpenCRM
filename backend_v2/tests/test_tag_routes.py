"""The Tag routes for every caller (specs/ACTIVITIES.md §6 matrix, the act-11 row; act-11).

The callers are the SALES matrix's, over the rep's lead and deal with the hierarchy on (`world`,
`_caller` and `CALLERS` from `test_file_protection.py`, as `test_upload_resources.py` takes them):
(a) no CRM role, (e) a Cancelled assignment and (g) a sibling peer may not read the rep's lead or
deal; the others may read and write them.

- **Tag records** (`tags/`, PE-55): a caller with a CRM role lists, searches, reads, creates,
  changes and renames a tag, attaches a file to it and removes one, and reads its assignees;
  System Manager and Administrator also delete one (old
  `backend/crm_app/permissions/metadata_docs.py:166-180`). A caller with no CRM role lists
  nothing and is refused every record route, create and action. The answer does not depend on
  who made the tag: each route runs over a tag saved by a Sales User, by a Sales Manager and by
  the caller with no CRM role.
- **A tagged lead and deal**: a document's tags are its own `_user_tags`, which no route writes
  (spec §8 row 7). A caller who may read the rep's lead or deal sees its tags on the record and
  finds it by them in the list; a PATCH of `_user_tags` leaves them as they were; a caller who may
  not read it is refused the record and lists nothing.

Asserted: the status, the body (whole on list, search, read, create, PATCH and upload; Codex
R-66 F1), and the rows after it (a tag created, changed, renamed or
deleted or not; a File attached or removed or not; the document's `_user_tags`).

New tests: the old suite tests Tag with one Sales User, one Sales Manager and one System Manager
(`test_route_surface_review.py:129-170`, ported in `test_tag_carried.py`). No tag route is served
on every resource, so there is no floor test here; `tags/` is counted in the `upload/` and
`delete-attachment/` floors (`test_upload_resources.py`, `test_delete_attachment.py`).
"""

import json
from urllib.parse import quote

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework.fields import DateTimeField

from activities.models import File, Tag
from activities.tags import add_tag
from sales.models import CRMDeal, CRMLead
# The File matrix's `world` fixture (the hierarchy, the rep's lead and deal).
from tests.test_file_protection import CALLERS, _caller, world  # noqa: F401

pytestmark = pytest.mark.django_db

TAGS = "/api/v1/tags/"
RESOURCE = {"lead": ("leads", "CRM Lead", CRMLead), "deal": ("deals", "CRM Deal", CRMDeal)}
#: Who saves the tag each route runs over: a CRM role, a manager, the caller with no CRM role.
TAG_OWNERS = {"rep": "zz-rep-tag", "manager": "zz-manager-tag", "norole": "zz-norole-tag"}
#: Tag's deleters (old `metadata_docs.py:52-53`, `:171-180`): System Manager and Administrator.
DELETERS = {"sysmgr", "administrator"}
#: Every permission the `permissions/` route answers.
PTYPES = ("read", "write", "delete", "create", "share", "print", "email")
TAG_ROUTES = (
    "list", "search_get", "search_post", "value", "read", "permissions", "assigned_users",
    "create", "patch", "rename", "upload", "delete_attachment", "delete",
)
#: The private File a `delete-attachment/` call names.
URL = "/private/files/zz-tag-attached.pdf"
REFUSED_ATTACHMENT = "You don't have permission to delete this attachment"
HOT = "zz-hot"
#: How the serializers render `creation` and `modified`.
DATETIME = DateTimeField()


@pytest.fixture(autouse=True)
def media(settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path
    return tmp_path


def _fresh_tag(owner, name):
    Tag.objects.all().delete()
    File.objects.all().delete()
    Tag(name=name).save(user=owner)


def _tag_call(client, route, name, administrator):
    record = f"{TAGS}{quote(name)}/"
    if route == "list":
        return client.get(TAGS, {"fields": json.dumps(["name"])})
    if route == "search_get":
        return client.get(f"{TAGS}search/", {"txt": name})
    if route == "search_post":
        return client.post(f"{TAGS}search/", {"txt": name}, format="json")
    if route == "value":
        return client.get(f"{TAGS}value/", {"fieldname": "name", "filters": json.dumps({"name": name})})
    if route == "read":
        return client.get(record)
    if route == "permissions":
        return client.get(f"{record}permissions/")
    if route == "assigned_users":
        return client.get(f"{record}assigned-users/")
    if route == "create":
        return client.post(TAGS, {"name": "zz-created"}, format="json")
    if route == "patch":
        return client.patch(record, {}, format="json")
    if route == "rename":
        return client.post(f"{record}rename/", {"new_name": f"{name}-2"}, format="json")
    if route == "upload":
        upload = SimpleUploadedFile("zz-tag.txt", b"ZZ tag", content_type="text/plain")
        return client.post(f"{TAGS}upload/", {"file": upload, "docname": name}, format="multipart")
    if route == "delete_attachment":
        File(file_url=URL, is_private=True, attached_to_doctype="Tag", attached_to_name=name).save(user=administrator)
        return client.post(f"{record}delete-attachment/", {"file_url": URL}, format="json")
    return client.delete(record)


def _record(row, doctype, *, owner, modified_by, **fields):
    """A record as its serializer answers it: the standard columns, `doctype`, then `fields`.
    The two timestamps are the row's, rendered as the serializer renders them."""
    return {
        "name": row.pk,
        "owner": owner.pk,
        "modified_by": modified_by.pk,
        "creation": DATETIME.to_representation(row.creation),
        "modified": DATETIME.to_representation(row.modified),
        "idx": 0,
        "docstatus": 0,
        "_assign": "[]",
        "_liked_by": "[]",
        "_comments": "[]",
        "_user_tags": "",
        "doctype": doctype,
        **fields,
    }


def _check_tag_allowed(route, response, name, deleter, caller, saved_by):
    """`caller` made the request; `saved_by` saved the tag it runs over."""
    text = response.content.decode()
    assert response.status_code == 200, (route, text[:300])
    body = response.json()
    stored = Tag.objects.filter(pk=name).exists()
    if route == "list":
        assert body == {"message": [{"name": name}]}, route
    elif route.startswith("search"):
        assert body == {"message": [{"value": name, "description": ""}]}, route
    elif route == "value":
        assert body["message"] == {"name": name}
    elif route == "read":
        row = Tag.objects.get(pk=name)
        assert body == {"message": _record(row, "Tag", owner=saved_by, modified_by=saved_by)}
    elif route == "patch":
        row = Tag.objects.get(pk=name)
        assert body == {"message": _record(row, "Tag", owner=saved_by, modified_by=caller)}
    elif route == "permissions":
        expected = {ptype: deleter or ptype != "delete" for ptype in PTYPES}
        assert body["message"]["permissions"] == expected
    elif route == "assigned_users":
        assert body["message"] == []
    elif route == "create":
        row = Tag.objects.get(pk="zz-created")
        assert body == {"message": _record(row, "Tag", owner=caller, modified_by=caller)}
    elif route == "rename":
        assert body["message"] == f"{name}-2"
        assert not stored and Tag.objects.filter(pk=f"{name}-2").exists()
    elif route == "upload":
        row = File.objects.get(file_name="zz-tag.txt")
        assert (row.attached_to_doctype, row.attached_to_name) == ("Tag", name)
        # The generated name, the stored URL and the content hash are the row's.
        assert body == {
            "message": _record(
                row,
                "File",
                owner=caller,
                modified_by=caller,
                file_name="zz-tag.txt",
                file_url=row.file_url,
                is_private=True,
                attached_to_doctype="Tag",
                attached_to_name=name,
                attached_to_field="",
                folder="Home",
                file_size=len(b"ZZ tag"),
                content_hash=row.content_hash,
            )
        }
    elif route == "delete_attachment":
        assert body == {"message": None}
        assert not File.objects.filter(file_url=URL).exists()
    elif route == "delete":
        assert body == {"message": None}
        assert not stored
    if route not in ("rename", "delete"):
        assert stored, route


def _check_tag_refused(route, response, name):
    text = response.content.decode()
    body = response.json()
    assert Tag.objects.filter(pk=name).exists(), route
    assert not Tag.objects.filter(pk__in=["zz-created", f"{name}-2"]).exists(), route
    if route in ("list", "search_get", "search_post"):
        assert response.status_code == 200 and body["message"] == [], (route, text[:300])
    elif route == "value":
        assert response.status_code == 200 and body["message"] == {}, (route, text[:300])
    elif route == "create":
        assert response.status_code == 403, text[:300]
        assert body["message"] == "Not permitted to create Tag"
    elif route == "rename":
        assert response.status_code == 417, text[:300]
        assert body["message"] == f"You need write permission on Tag {name} to rename"
    elif route == "upload":
        assert response.status_code == 403, text[:300]
        assert body["message"] == "Not permitted to write Tag"
        assert not File.objects.filter(file_name="zz-tag.txt").exists()
    elif route == "delete_attachment":
        assert response.status_code == 403, text[:300]
        assert body["message"] == REFUSED_ATTACHMENT
        assert File.objects.filter(file_url=URL, attached_to_name=name).exists()
    else:
        assert response.status_code == 403, (route, text[:300])
        assert body["exc_type"] == "PermissionError", route
        assert body["message"] == f"No permission for Tag {name}", route


@pytest.mark.parametrize("owner", list(TAG_OWNERS))
@pytest.mark.parametrize("caller", list(CALLERS))
def test_every_tag_route_for_each_caller(world, administrator, make_user, api_as, caller, owner):  # noqa: F811
    """A CRM role reads, writes and creates; System Manager and Administrator also delete; no
    CRM role, nothing. Whoever saved the tag, the answer is the same."""
    user = _caller(caller, world, administrator, make_user)
    client = api_as(user)
    name = TAG_OWNERS[owner]
    saved_by = world["users"][owner]
    member = caller != "norole"
    deleter = caller in DELETERS
    for route in TAG_ROUTES:
        _fresh_tag(saved_by, name)
        response = _tag_call(client, route, name, administrator)
        allowed = deleter if route == "delete" else member
        if allowed:
            _check_tag_allowed(route, response, name, deleter, user, saved_by)
        else:
            _check_tag_refused(route, response, name)


def test_a_missing_tag_is_404_on_every_record_route(world, api_as):  # noqa: F811
    client = api_as(world["users"]["rep"])
    record = f"{TAGS}{quote('ZZ Nope')}/"
    for response in (
        client.get(record),
        client.patch(record, {}, format="json"),
        client.delete(record),
        client.get(f"{record}permissions/"),
        client.get(f"{record}assigned-users/"),
    ):
        assert response.status_code == 404, response.content[:300]
        assert response.json()["message"] == "Tag ZZ Nope not found"


def test_signed_out_is_401_on_the_tag_routes(world, api):  # noqa: F811
    _fresh_tag(world["users"]["rep"], TAG_OWNERS["rep"])
    record = f"{TAGS}{TAG_OWNERS['rep']}/"
    assert api.get(TAGS).status_code == 401
    assert api.post(TAGS, {"name": "zz-created"}, format="json").status_code == 401
    assert api.get(record).status_code == 401
    assert api.patch(record, {}, format="json").status_code == 401
    assert api.delete(record).status_code == 401
    assert api.post(f"{record}rename/", {"new_name": "zz-renamed"}, format="json").status_code == 401
    assert set(Tag.objects.values_list("pk", flat=True)) == {TAG_OWNERS["rep"]}


# --- a tagged lead and deal ------------------------------------------------------------------


def _tagged(world, kind):  # noqa: F811
    record = world[kind]
    add_tag(record, HOT, user=world["users"]["rep"])
    return record


@pytest.mark.parametrize("kind", ["lead", "deal"])
@pytest.mark.parametrize("caller", list(CALLERS))
def test_a_records_tags_for_each_caller(world, administrator, make_user, api_as, caller, kind):  # noqa: F811
    prefix, doctype, model = RESOURCE[kind]
    record = _tagged(world, kind)
    client = api_as(_caller(caller, world, administrator, make_user))
    url = f"/api/v1/{prefix}/{quote(record.name)}/"

    read = client.get(url)
    listed = client.get(
        f"/api/v1/{prefix}/",
        {
            "fields": json.dumps(["name", "_user_tags"]),
            "filters": json.dumps([["_user_tags", "like", f"%,{HOT}%"]]),
        },
    )
    patched = client.patch(url, {"_user_tags": ",zz-planted"}, format="json")

    assert listed.status_code == 200, listed.content[:300]
    assert model.objects.get(pk=record.pk)._user_tags == f",{HOT}", caller
    if CALLERS[caller]:
        assert read.status_code == 200, (caller, read.content[:300])
        assert read.json()["message"]["_user_tags"] == f",{HOT}"
        assert listed.json()["message"] == [{"name": record.name, "_user_tags": f",{HOT}"}]
        assert patched.status_code == 200, (caller, patched.content[:300])
        assert patched.json()["message"]["_user_tags"] == f",{HOT}"
    else:
        for response in (read, patched):
            assert response.status_code == 403, (caller, response.content[:300])
            assert response.json()["message"] == f"No permission for {doctype} {record.name}"
        assert listed.json()["message"] == []


def test_renaming_or_deleting_a_tag_leaves_the_documents_tags(world, administrator, api_as):  # noqa: F811
    """A Tag row is a name; the document keeps its own `_user_tags` (old `metadata_docs.py:
    171-177`; `backend/` wires no cleanup, nor does upstream's `tag.py`)."""
    record = _tagged(world, "lead")
    renamed = api_as(world["users"]["rep"]).post(f"{TAGS}{HOT}/rename/", {"new_name": "zz-cold"}, format="json")
    assert renamed.status_code == 200, renamed.content[:300]
    assert api_as(administrator).delete(f"{TAGS}zz-cold/").status_code == 200
    assert not Tag.objects.exists()
    assert CRMLead.objects.get(pk=record.pk)._user_tags == f",{HOT}"
