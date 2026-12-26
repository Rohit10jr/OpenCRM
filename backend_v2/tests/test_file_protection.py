"""File's rule through every route (specs/ACTIVITIES.md §3.5, §6 matrix, act-6).

A file follows the document it is attached to (old `backend/crm_app/permissions/attachments.py:
120-151`), with the File short-circuits (`:154-166`, `:193-223`): a public file is readable by
anyone; the file's owner passes every operation; a private file attached to nothing is its
owner's alone, for everything but create. The list rule is public, or the caller's own, or
attached to a parent the caller may list. No CRM role is asked first (PE-55 leaves File on
the old rule). New tests: `backend/` tests the rule against one deal
(`test_attachment_access.py`, ported in `test_file_carried.py`); this is the SALES matrix of
callers over every kind of parent, on every route: the record routes and `search/`, the
resource's create, `files/upload/`, `/private/files/` (with `fid`) and `/files/`. A record's
own `<resource>/upload/` and the 29 ported cases of `backend/tests/test_upload_file.py` come
with act-6b (`test_upload_resources.py`, `test_upload_file.py`).

The callers are `test_comment_protection.py`'s, with the sales hierarchy on (boss -> manager
-> rep, `sibling` beside rep under manager), over a lead and a deal owned by `rep`; an
assignee holds one ToDo on each. The Lead and Deal rules do not split read from write, so a
caller who may read the parent may also write it. Each route runs on a fresh file
(`zz-matrix-file`, private, owned by Administrator, bytes on disk) and asserts the status,
the body and the rows after it. The spec's (k), the file's owner without access to the
parent, and (l), anyone on a public file, have tests of their own below, as does a file
attached to nothing (the `none` parent).
"""

import json

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework.test import APIClient

from accounts.authentication import bump_token_version
from accounts.models import CRMSalesHierarchy
from accounts.services import issue_tokens
from activities.models import File, ToDo
from configuration.models import FCRMSettings
from sales.models import CRMDeal, CRMDealStatus, CRMLead, CRMLeadStatus

pytestmark = pytest.mark.django_db

FILES = "/api/v1/files/"
DOCNAME = "zz-matrix-file"
FILE_NAME = "zz-matrix.txt"
BYTES = b"ZZ matrix bytes"
PUBLIC_ORPHAN = "zz-public-orphan.txt"
PTYPES = ("read", "write", "delete", "create", "share", "print", "email")
MISSING = "CRM-LEAD-MISSING"
FORBIDDEN = b"You don't have permission to access this file"
RESOURCE = {"CRM Lead": "/api/v1/leads/", "CRM Deal": "/api/v1/deals/"}

#: Who may use the rep's lead and deal (`test_lead_protection.CALLERS`).
CALLERS = {
    "owner": True, "manager_above": True, "assigned_open": True, "assigned_closed": True,
    "sales_manager_outside_tree": True, "sysmgr": True, "administrator": True,
    "sibling_peer": False, "outside_peer": False, "assigned_cancelled": False, "norole": False,
}
PARENTS = ["lead", "deal", "none", "missing"]
RECORD_ROUTES = ["list", "search_get", "search_post", "value", "read", "patch", "permissions", "delete", "serve"]
ROUTES = [*RECORD_ROUTES, "create", "upload"]


@pytest.fixture(autouse=True)
def media(settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path
    return tmp_path


@pytest.fixture
def world(make_user, administrator):
    """The tree, the hierarchy on, and a lead and a deal owned by `rep`, each saved by its
    owner (self-assignment raises no notification)."""
    settings = FCRMSettings.load_or_create(user=administrator)
    settings.enable_sales_hierarchy = True
    settings.save(user=administrator)
    users = {
        "boss": make_user("boss@example.com", roles=["Sales Manager"]),
        "manager": make_user("manager@example.com", roles=["Sales Manager"]),
        "rep": make_user("rep@example.com", roles=["Sales User"]),
        "sibling": make_user("sibling@example.com", roles=["Sales User"]),
        "outsider": make_user("outsider@example.com", roles=["Sales User"]),
        "outside_manager": make_user("outsidemgr@example.com", roles=["Sales Manager"]),
        "sysmgr": make_user("sysmgr@example.com", roles=["System Manager"]),
        "norole": make_user("norole@example.com"),
    }
    boss = CRMSalesHierarchy(user=users["boss"], full_name="Boss")
    boss.save(user=administrator)
    manager = CRMSalesHierarchy(user=users["manager"], full_name="Manager", reports_to=boss)
    manager.save(user=administrator)
    for key in ("rep", "sibling"):
        CRMSalesHierarchy(user=users[key], full_name=key.title(), reports_to=manager).save(user=administrator)
    lead = CRMLead(status=CRMLeadStatus.objects.get(pk="New"), first_name="Subject", lead_owner=users["rep"])
    lead.save(user=users["rep"])
    deal = CRMDeal(
        status=CRMDealStatus.objects.get(pk="Qualification"), deal_owner=users["rep"], organization_name="Subject"
    )
    deal.save(user=users["rep"])
    return {"users": users, "lead": lead, "deal": deal}


def _caller(name, world, administrator, make_user):
    users = world["users"]
    simple = {
        "owner": "rep", "manager_above": "manager", "sibling_peer": "sibling",
        "outside_peer": "outsider", "sales_manager_outside_tree": "outside_manager",
        "sysmgr": "sysmgr", "norole": "norole",
    }
    if name in simple:
        return users[simple[name]]
    if name == "administrator":
        return administrator
    status = name.split("_", 1)[1].title()
    assignee = make_user(f"{name}@example.com", roles=["Sales User"])
    for doctype, record in (("CRM Lead", world["lead"]), ("CRM Deal", world["deal"])):
        todo = ToDo(reference_type=doctype, reference_name=record.name, allocated_to=assignee,
                    status="Cancelled" if status == "Cancelled" else "Open")
        todo.save(user=assignee)
        if status == "Closed":
            todo.status = "Closed"
            todo.save(user=assignee)
    # The ToDo moved the owner (sales/signals.py); put it back, so the assignment alone is
    # what grants access.
    CRMLead.objects.filter(pk=world["lead"].pk).update(lead_owner=users["rep"])
    CRMDeal.objects.filter(pk=world["deal"].pk).update(deal_owner=users["rep"])
    return assignee


def _parent(kind, world):
    return {
        "lead": ("CRM Lead", world["lead"].name),
        "deal": ("CRM Deal", world["deal"].name),
        "none": ("", ""),
        "missing": ("CRM Lead", MISSING),
    }[kind]


def _file(owner, parent, *, private=True, name=DOCNAME, file_name=FILE_NAME, content=BYTES):
    """A file with its bytes on disk. `name` is fixed: the merged inputs JSON-decode a query
    value, so a random hex name such as `123e456789` would reach `search/` as a number."""
    doctype, docname = parent
    row = File(name=name, file_name=file_name, is_private=private, attached_to_doctype=doctype, attached_to_name=docname)
    row._content = content
    row.save(user=owner)
    return row


def _fresh(administrator, owner, parent, route, *, private=True):
    File.objects.all().delete()
    row = _file(owner, parent, private=private)
    if route == "list":
        File(file_name=PUBLIC_ORPHAN, file_url=f"/files/{PUBLIC_ORPHAN}", is_private=False).save(user=administrator)
    return row


def _call(client, route, row, parent):
    name = row.pk
    if route == "list":
        return client.get(FILES, {"fields": json.dumps(["name", "file_name"]), "limit_page_length": 0})
    if route == "search_get":
        return client.get(f"{FILES}search/", {"txt": name})
    if route == "search_post":
        return client.post(f"{FILES}search/", {"txt": name}, format="json")
    if route == "value":
        return client.get(f"{FILES}value/", {"fieldname": "file_name", "filters": json.dumps({"name": name})})
    if route == "read":
        return client.get(f"{FILES}{name}/")
    if route == "patch":
        return client.patch(f"{FILES}{name}/", {"folder": "ZZ Edited"}, format="json")
    if route == "permissions":
        return client.get(f"{FILES}{name}/permissions/")
    if route == "delete":
        return client.delete(f"{FILES}{name}/")
    if route == "serve":
        return client.get(row.file_url, {"fid": name})
    doctype, docname = parent
    if route == "create":
        return client.post(
            FILES,
            {"file_name": "zz-created.txt", "file_url": "/private/files/zz-created.txt", "is_private": 1,
             "attached_to_doctype": doctype, "attached_to_name": docname},
            format="json",
        )
    url = f"{RESOURCE[doctype]}upload/" if doctype else f"{FILES}upload/"
    data = {"file": SimpleUploadedFile("zz-uploaded.txt", b"ZZ uploaded", content_type="text/plain")}
    if docname:
        data["docname"] = docname
    return client.post(url, data, format="multipart")


def _check_allowed(route, response, row, parent, permissions=None):
    assert response.status_code == 200, (route, response.content[:300])
    stored = File.objects.filter(pk=row.pk).first()
    if route == "serve":
        assert b"".join(response.streaming_content) == BYTES
    else:
        body = response.json()
    if route == "list":
        rows = body["message"]
        assert {"name": row.pk, "file_name": FILE_NAME} in rows, route
        assert PUBLIC_ORPHAN in [r["file_name"] for r in rows]
    elif route.startswith("search"):
        assert any(str(r.get("value", r.get("name"))) == row.pk for r in body["message"]), (route, body)
    elif route == "value":
        assert body["message"] == {"file_name": FILE_NAME}
    elif route == "read":
        assert (body["message"]["name"], body["message"]["file_name"]) == (row.pk, FILE_NAME)
    elif route == "patch":
        assert body["message"]["folder"] == "ZZ Edited" and stored.folder == "ZZ Edited"
    elif route == "permissions":
        assert body["message"] == {"permissions": permissions or dict.fromkeys(PTYPES, True)}
    elif route == "delete":
        assert body["message"] is None and stored is None
    elif route == "create":
        created = File.objects.get(file_name="zz-created.txt")
        assert body["message"]["name"] == created.pk
        assert (created.attached_to_doctype, created.attached_to_name) == parent
    elif route == "upload":
        created = File.objects.get(file_name="zz-uploaded.txt")
        assert body["message"]["name"] == created.pk
        assert (created.attached_to_doctype, created.attached_to_name) == parent
    if route not in ("patch", "delete"):
        assert stored is not None and stored.folder == row.folder, route


def _check_refused(route, response, row, parent):
    stored = File.objects.get(pk=row.pk)
    assert stored.folder == row.folder, route
    assert not File.objects.filter(file_name__in=["zz-created.txt", "zz-uploaded.txt"]).exists()
    if route == "serve":
        assert response.status_code == 403 and response.content == FORBIDDEN, route
        return
    body = response.json()
    if route == "list":
        assert response.status_code == 200, response.content[:300]
        names = [r["file_name"] for r in body["message"]]
        assert FILE_NAME not in names and PUBLIC_ORPHAN in names
    elif route.startswith("search"):
        assert response.status_code == 200 and body["message"] == [], (route, body)
    elif route == "value":
        assert response.status_code == 200 and body["message"] == {}, route
    elif route == "create":
        assert response.status_code == 403, response.content[:300]
        assert body["message"] == "Not permitted to create File"
    elif route == "upload":
        assert response.status_code == 403, response.content[:300]
        assert body["message"] == f"Not permitted to write {parent[0]}"
    else:
        assert response.status_code == 403, (route, response.content[:300])
        assert body["message"] == f"No permission for File {row.pk}", route


def _allowed(caller, kind, route) -> bool:
    if kind in ("lead", "deal"):
        return CALLERS[caller]
    if route == "upload":
        # files/upload/ checks nothing; a lead not saved yet is checked on a candidate
        # lead, which every CRM role may write (old `upload.py:73-77`, the Lead rule).
        return kind == "none" or caller != "norole"
    if route == "create" and kind == "none":
        # Create skips the "attached to nothing" refusal (`attachments.py:217-222`).
        return True
    return caller == "administrator"


@pytest.mark.parametrize("caller", list(CALLERS))
def test_every_file_route_for_each_caller(world, administrator, make_user, api_as, caller):
    client = api_as(_caller(caller, world, administrator, make_user))
    for kind in PARENTS:
        parent = _parent(kind, world)
        for route in ROUTES:
            if route == "upload" and kind != "none":
                # A record's own `upload/` comes with the resources' opt-ins (act-6b,
                # `tests/test_upload_resources.py`); here `files/upload/`, attached to nothing.
                continue
            row = _fresh(administrator, administrator, parent, route)
            response = _call(client, route, row, parent)
            if _allowed(caller, kind, route):
                _check_allowed(route, response, row, parent)
            else:
                _check_refused(route, response, row, parent)


@pytest.mark.parametrize("kind", PARENTS)
def test_the_files_owner_passes_every_record_route_without_the_parent(world, administrator, api_as, kind):
    """(k): `outsider` may neither read nor write the rep's lead and deal, but owns the
    file: every record route and the private URL pass (`attachments.py:163-165`). Create
    and upload still ask the parent: the owner of a new row is not known before it exists."""
    outsider = world["users"]["outsider"]
    client = api_as(outsider)
    parent = _parent(kind, world)
    for route in ROUTES:
        if route == "upload" and kind != "none":
            continue  # a record's own `upload/`: act-6b, `tests/test_upload_resources.py`
        row = _fresh(administrator, outsider, parent, route)
        response = _call(client, route, row, parent)
        if route in RECORD_ROUTES:
            allowed = True
        elif route == "create":
            allowed = kind == "none"
        else:
            allowed = kind in ("none", "missing")
        if allowed:
            _check_allowed(route, response, row, parent)
        else:
            _check_refused(route, response, row, parent)


#: (l) on a public file: read is anyone's, every other operation follows the parent; for a
#: file attached to nothing, create alone passes (`attachments.py:154-166`, `:209-223`).
PUBLIC_PERMISSIONS = {
    "lead": {**dict.fromkeys(PTYPES, False), "read": True},
    "deal": {**dict.fromkeys(PTYPES, False), "read": True},
    "none": {**dict.fromkeys(PTYPES, False), "read": True, "create": True},
}


@pytest.mark.parametrize("caller", ["norole", "outside_peer"])
@pytest.mark.parametrize("kind", ["lead", "deal", "none"])
def test_a_public_file_is_readable_by_anyone(world, administrator, make_user, api, api_as, caller, kind):
    client = api_as(_caller(caller, world, administrator, make_user))
    parent = _parent(kind, world)
    for route in ("list", "search_get", "search_post", "value", "read", "permissions"):
        row = _fresh(administrator, administrator, parent, route, private=False)
        _check_allowed(route, _call(client, route, row, parent), row, parent, permissions=PUBLIC_PERMISSIONS[kind])
    for route in ("patch", "delete"):
        row = _fresh(administrator, administrator, parent, route, private=False)
        _check_refused(route, _call(client, route, row, parent), row, parent)
    row = _fresh(administrator, administrator, parent, "serve", private=False)
    assert row.file_url == f"/files/{FILE_NAME}"
    for anyone in (client, api):
        served = anyone.get(row.file_url)
        assert served.status_code == 200 and b"".join(served.streaming_content) == BYTES


@pytest.mark.parametrize("caller", ["norole", "owner", "sysmgr", "administrator"])
def test_a_file_on_a_task_follows_the_tasks_rule(world, administrator, api_as, caller):
    """PE-55: a task is a CRM role's; a file on one follows it, in the list as on the record."""
    from activities.models import CRMTask

    users = world["users"]
    user = administrator if caller == "administrator" else users.get(caller) or users["rep"]
    task = CRMTask(title="ZZ File host")
    task.save(user=administrator)
    row = _file(administrator, ("CRM Task", str(task.pk)))
    client = api_as(user)
    listed = row.pk in [r["name"] for r in client.get(FILES, {"fields": json.dumps(["name"])}).json()["message"]]
    read = client.get(f"{FILES}{row.pk}/")
    if caller == "norole":
        assert not listed and read.status_code == 403
        assert read.json()["message"] == f"No permission for File {row.pk}"
    else:
        assert listed and read.status_code == 200, (caller, read.content[:300])


# --- the destination re-check (`frappe_core/views.py:110-147`; spec §3.5) --------------------


@pytest.fixture
def hidden(world):
    """A lead and a deal owned by the outside peer: `rep` may neither read nor write them."""
    outsider = world["users"]["outsider"]
    lead = CRMLead(status=CRMLeadStatus.objects.get(pk="New"), first_name="Hidden", lead_owner=outsider)
    lead.save(user=outsider)
    deal = CRMDeal(status=CRMDealStatus.objects.get(pk="Qualification"), deal_owner=outsider)
    deal.save(user=outsider)
    return {"lead": lead, "deal": deal}


@pytest.mark.parametrize(
    "target",
    [
        lambda w, h: {"attached_to_name": h["lead"].name},
        lambda w, h: {"attached_to_doctype": "CRM Deal", "attached_to_name": h["deal"].name},
        lambda w, h: {"attached_to_name": MISSING},
        lambda w, h: {"attached_to_doctype": "", "attached_to_name": ""},
    ],
    ids=["hidden_lead", "hidden_deal", "missing_lead", "nothing"],
)
def test_moving_a_file_where_the_caller_may_not_write_is_refused(world, hidden, administrator, api_as, target):
    """Unlike a comment, a private file moved off every record is refused too: it would be
    attached to nothing, which is its owner's alone (`attachments.py:217-222`)."""
    rep = world["users"]["rep"]
    row = _file(administrator, ("CRM Lead", world["lead"].name))
    response = api_as(rep).patch(f"{FILES}{row.pk}/", target(world, hidden), format="json")
    assert response.status_code == 403, response.content[:300]
    assert response.json()["message"] == "Not permitted to move File there"
    stored = File.objects.get(pk=row.pk)
    assert (stored.attached_to_doctype, stored.attached_to_name) == ("CRM Lead", world["lead"].name)


def test_moving_a_file_onto_a_record_the_caller_may_write_is_allowed(world, administrator, api_as):
    rep = world["users"]["rep"]
    row = _file(administrator, ("CRM Lead", world["lead"].name))
    response = api_as(rep).patch(
        f"{FILES}{row.pk}/", {"attached_to_doctype": "CRM Deal", "attached_to_name": world["deal"].name},
        format="json",
    )
    assert response.status_code == 200, response.content[:300]
    stored = File.objects.get(pk=row.pk)
    assert (stored.attached_to_doctype, stored.attached_to_name) == ("CRM Deal", world["deal"].name)


def test_the_owner_may_move_their_own_file_anywhere(world, hidden, api_as):
    """The owner passes every operation (`attachments.py:163-165`), the destination
    re-check included, as `backend/`: a file you uploaded stays yours wherever you put it."""
    rep = world["users"]["rep"]
    row = _file(rep, ("CRM Lead", world["lead"].name))
    response = api_as(rep).patch(f"{FILES}{row.pk}/", {"attached_to_name": hidden["lead"].name}, format="json")
    assert response.status_code == 200, response.content[:300]
    assert File.objects.get(pk=row.pk).attached_to_name == hidden["lead"].name


def test_rename_is_not_served(world, administrator, api_as):
    """Upstream's version-15 `file.json` sets no `allow_rename` (PE-24): no route."""
    row = _file(administrator, ("", ""))
    response = api_as(administrator).post(f"{FILES}{row.pk}/rename/", {"new_name": "zz-renamed"}, format="json")
    assert response.status_code in (404, 405)


# --- the private-file route: fid, missing bytes, the cookie fallback, GET only ----------------


def test_fid_narrows_the_check_to_one_row(world, administrator, api_as):
    """`file_views.py:91-100`: two rows at one URL, one readable through the rep's lead and
    one attached to nothing; `fid` decides which one is asked."""
    rep = world["users"]["rep"]
    on_lead = _file(administrator, ("CRM Lead", world["lead"].name))
    orphan = _file(administrator, ("", ""), name="zz-orphan-file")
    assert orphan.file_url == on_lead.file_url
    client = api_as(rep)
    assert client.get(on_lead.file_url).status_code == 200
    assert client.get(on_lead.file_url, {"fid": on_lead.pk}).status_code == 200
    refused = client.get(on_lead.file_url, {"fid": orphan.pk})
    assert refused.status_code == 403 and refused.content == FORBIDDEN


def test_a_readable_file_whose_bytes_are_gone_is_a_404(world, administrator, api_as):
    rep = world["users"]["rep"]
    row = File(file_name="zz-gone.txt", file_url="/private/files/zz-gone.txt", is_private=True,
               attached_to_doctype="CRM Lead", attached_to_name=world["lead"].name)
    row.save(user=administrator)
    assert api_as(rep).get(row.file_url).status_code == 404


def test_a_stale_header_falls_back_to_the_cookie(world, administrator):
    """Spec §4: a stale or invalid bearer header is not the end; the `access_token` cookie
    is asked next."""
    rep = world["users"]["rep"]
    row = _file(administrator, ("CRM Lead", world["lead"].name))
    stale = issue_tokens(rep)["access"]
    bump_token_version(rep)
    browser = APIClient()
    browser.credentials(HTTP_AUTHORIZATION=f"Bearer {stale}")
    assert browser.get(row.file_url).status_code == 403
    browser.cookies["access_token"] = issue_tokens(rep)["access"]
    assert browser.get(row.file_url).status_code == 200
    browser.credentials(HTTP_AUTHORIZATION="Bearer not-a-token")
    assert browser.get(row.file_url).status_code == 200


def test_the_file_urls_answer_get_only(world, administrator, api_as):
    private = _file(administrator, ("CRM Lead", world["lead"].name))
    public = _file(administrator, ("", ""), private=False, name="zz-public-file", file_name="zz-public.txt",
                   content=b"ZZ public")
    client = api_as(administrator)
    assert client.post(private.file_url).status_code == 405
    assert client.post(public.file_url).status_code == 405


# --- uploader-defaults/ -----------------------------------------------------------------------


def test_uploader_defaults_answer_the_constant(api_as, world):
    """The old `get_file_uploader_defaults` (`misc.py:152-172`): `doctype` accepted, unused."""
    response = api_as(world["users"]["norole"]).get(f"{FILES}uploader-defaults/", {"doctype": "CRM Lead"})
    assert response.status_code == 200, response.content[:300]
    message = response.json()["message"]
    assert "PDF" in message["allowed_file_types"]
    assert message["max_file_size"] == 26214400
    assert message["max_number_of_files"] is None and message["make_attachments_public"] is False


def test_uploader_defaults_without_a_doctype_answers_the_same(api_as, world):
    """The old call raised on the missing argument (a 500); PE-57 (A-165): `doctype` accepted
    and not required, the same constant answered."""
    client = api_as(world["users"]["rep"])
    response = client.get(f"{FILES}uploader-defaults/")
    assert response.status_code == 200, response.content[:300]
    assert response.json() == client.get(f"{FILES}uploader-defaults/", {"doctype": "CRM Lead"}).json()


def test_uploader_defaults_is_get_only_and_signed_in(api, api_as, world):
    assert api_as(world["users"]["rep"]).post(f"{FILES}uploader-defaults/", {"doctype": "CRM Lead"}).status_code == 405
    assert api.get(f"{FILES}uploader-defaults/", {"doctype": "CRM Lead"}).status_code == 401
