"""File's carried cases (specs/ACTIVITIES.md §6, §9, §12, §13; act-6).

Ported (REBUILD_PLAN S14) from `backend/tests/`, expected answers unchanged:

- `test_attachment_access.py:69` (the File parameter), `:83`, `:169`, `:179`, `:193`, `:210`
  (the File rule; the Comment cases are in `test_comment_carried.py`, the Communication ones
  act-5's, `:245`, the timeline, in `test_timeline.py`);
- `test_platform_models.py:319`, and the File parameter of `:343`;
- `test_token_version.py:236` (the file route refuses a stale token, header and cookie;
  FOUNDATION's carried case, spec §9);
- `test_delete_dependants.py:68` (deleting a lead removes its Comment, ToDo, Version and
  File rows and clears its Communication; SALES' carried case, spec §13).

`test_upload_file.py:301` (a note's delete clears its files' bytes) comes with the other 28 of
that file in act-6b's `test_upload_file.py`: they upload through the resources' `upload/`.

New, no old test: ACCOUNTS' carried case (spec §12), deleting a User cleans the File and
Comment rows attached to it, as `backend/` (`crm_app/apps.py:30-34`); and three File
behaviours `backend/` has without a test of its own (the Attachment comment only when the
parent exists, no "Attachment Removed" on a queryset delete, the privacy flip repointing
the parent's Attach field).

The old paths become the resources' routes: `/api/resource/File` is `files/`,
`/api/resource/CRM Deal/<name>` `deals/<name>/`, `remove_linked_doc_reference`
`<resource>/<name>/linked-documents/` (POST). Documents are saved through the model as their
user; the old `session_user` blocks become `save(user=...)`. Lists answer under `message`,
where `/api/resource/` answered under `data` (API_CONTRACT).
"""

from urllib.parse import quote

import pytest
from django.test import RequestFactory
from rest_framework.test import APIClient

from accounts.authentication import bump_token_version
from activities.models import Comment, Communication, File, ToDo
from core.models import Version
from notifications.models import CRMNotification
from sales.models import CRMDeal, CRMDealStatus, CRMLead, CRMLeadStatus

pytestmark = pytest.mark.django_db

FILES = "/api/v1/files/"
DEALS = "/api/v1/deals/"
LEADS = "/api/v1/leads/"
USERS = "/api/v1/users/"


@pytest.fixture(autouse=True)
def media(settings, tmp_path):
    """A throwaway `MEDIA_ROOT` for every case here (a File save reads it)."""
    settings.MEDIA_ROOT = tmp_path
    return tmp_path


def at(base, name, action=""):
    return f"{base}{quote(str(name))}/{action}"


def make_file(user, **fields):
    row = File(**fields)
    row.save(user=user)
    return row


def make_deal(user, **fields):
    fields.setdefault("status", CRMDealStatus.objects.get(pk="Qualification"))
    deal = CRMDeal(**fields)
    deal.save(user=user)
    return deal


# --- test_attachment_access.py (the File parts) ----------------------------------------------


@pytest.fixture
def hidden_deal(administrator, bob):
    """A deal owned by bob, with a private attachment on it (the old fixture's email and
    comment are act-5's and `test_comment_carried.py`'s)."""
    deal = make_deal(administrator, deal_owner=bob, deal_value=555555)
    make_file(
        administrator,
        file_name="signed-contract.pdf",
        file_url="/private/files/signed-contract.pdf",
        is_private=True,
        attached_to_doctype="CRM Deal",
        attached_to_name=deal.name,
    )
    return deal


@pytest.mark.parametrize("doctype", ["File"])
def test_the_list_hides_rows_hanging_off_an_invisible_record(alice, hidden_deal, api_as, doctype):
    client = api_as(alice)
    assert client.get(at(DEALS, hidden_deal.name)).status_code == 403
    assert client.get(FILES).json()["message"] == []


def test_a_private_attachment_is_not_readable(alice, hidden_deal, api_as):
    row = File.objects.get(attached_to_name=hidden_deal.name)
    assert api_as(alice).get(at(FILES, row.name)).status_code == 403


def test_a_public_file_stays_public(alice, administrator, api_as):
    """`is_private = 0` is upstream's own carve-out (`file.py:916`): brand logos and avatars
    are Files every client must fetch."""
    logo = make_file(administrator, file_name="brand-logo.png", file_url="/files/brand-logo.png", is_private=False)
    assert api_as(alice).get(at(FILES, logo.name)).status_code == 200


def test_your_own_upload_is_yours(alice, hidden_deal, api_as):
    """`file.py:919`. Ownership survives wherever the file ended up attached."""
    mine = make_file(
        alice,
        file_name="my-notes.pdf",
        file_url="/private/files/my-notes.pdf",
        is_private=True,
        attached_to_doctype="CRM Deal",
        attached_to_name=hidden_deal.name,
    )
    assert api_as(alice).get(at(FILES, mine.name)).status_code == 200


def test_a_private_file_attached_to_nothing_is_its_owners_alone(alice, bob, api_as):
    """`file.py:932-951`: past the public and own-upload short-circuits a file is reachable
    only through its document; one attached to nothing is refused (FINDINGS.md 22)."""
    mine = make_file(alice, file_name="draft.pdf", file_url="/private/files/draft.pdf", is_private=True)
    assert api_as(alice).get(at(FILES, mine.name)).status_code == 200
    response = api_as(bob).get(at(FILES, mine.name))
    assert response.status_code == 403
    assert response.json()["exc_type"] == "PermissionError"
    names = [r["name"] for r in api_as(bob).get(FILES).json()["message"]]
    assert mine.name not in names
    assert mine.name in [r["name"] for r in api_as(alice).get(FILES).json()["message"]]


def test_a_public_file_attached_to_nothing_is_still_public(alice, bob, api_as):
    logo = make_file(alice, file_name="avatar.png", file_url="/files/avatar.png", is_private=False)
    assert api_as(bob).get(at(FILES, logo.name)).status_code == 200


# --- test_platform_models.py:319, and the File parameter of :343 ------------------------------


def test_file_records_what_it_is_attached_to(alice):
    f = make_file(alice, file_name="a.pdf", file_url="/files/a.pdf", attached_to_doctype="Comment", attached_to_name="c1")
    assert f.attached_to_doctype == "Comment"


@pytest.mark.parametrize("model", [File])
def test_platform_doctypes_carry_the_standard_fields(model):
    names = {f.name for f in model._meta.get_fields() if getattr(f, "concrete", False)}
    assert {"name", "owner", "modified_by", "creation", "modified", "idx", "docstatus"} <= names
    assert {"_assign", "_liked_by", "_comments", "_user_tags"} <= names


# --- test_token_version.py:236 ----------------------------------------------------------------


def _login(user):
    response = APIClient().post("/api/v1/auth/login/", {"usr": user.name, "pwd": "secret123"}, format="json")
    assert response.status_code == 200, response.json()
    return response.json()["message"]


def test_the_file_route_refuses_a_stale_token(alice):
    """`activities/file_views.py` authenticates on its own, by header or by cookie. (The
    old `authenticated_user` answered the name; v2's answers the user, so the comparison
    reads `.pk`.)"""
    from activities.file_views import ACCESS_COOKIE, authenticated_user

    access = _login(alice)["access"]
    by_header = RequestFactory().get("/", HTTP_AUTHORIZATION=f"Bearer {access}")
    by_cookie = RequestFactory().get("/")
    by_cookie.COOKIES[ACCESS_COOKIE] = access
    assert authenticated_user(by_header).pk == authenticated_user(by_cookie).pk == alice.pk

    bump_token_version(alice)

    assert authenticated_user(by_header) is None
    assert authenticated_user(by_cookie) is None


# --- test_delete_dependants.py:68 -------------------------------------------------------------


@pytest.fixture
def admin_api(api_as, administrator):
    return api_as(administrator)


@pytest.fixture
def lead_with_dependants(alice, bob):
    """The old fixture: a lead with a comment, a ToDo for bob, a version, a private file
    and an email, and a second lead whose comment must survive."""
    status = CRMLeadStatus.objects.get(pk="New")
    lead = CRMLead(first_name="ZZ Doomed", lead_owner=alice, status=status)
    lead.save(user=alice)
    name = lead.name
    Comment(comment_type="Comment", content="bye", reference_doctype="CRM Lead", reference_name=name).save(user=alice)
    ToDo(allocated_to=bob, description="call", reference_type="CRM Lead", reference_name=name).save(user=alice)
    Version(ref_doctype="CRM Lead", docname=name, data="{}").save(user=alice)
    make_file(
        alice,
        file_name="brief.pdf",
        file_url="/private/files/brief.pdf",
        is_private=True,
        attached_to_doctype="CRM Lead",
        attached_to_name=name,
    )
    Communication(subject="Re: ZZ", content="mail", reference_doctype="CRM Lead", reference_name=name).save(user=alice)
    other = CRMLead(first_name="ZZ Survivor", lead_owner=alice, status=status)
    other.save(user=alice)
    Comment(comment_type="Comment", content="stay", reference_doctype="CRM Lead", reference_name=other.name).save(
        user=alice
    )
    return lead, other


def _unlink_notifications(client, name):
    """bob's ToDo notified him, and that notification names the lead; upstream refuses the
    delete while it does (FINDINGS.md 76), so unlink it first, as the delete dialog would."""
    items = [
        {"doctype": "CRM Notification", "docname": n.pk}
        for n in CRMNotification.objects.filter(reference_doctype="CRM Lead", reference_name=name)
    ]
    response = client.post(at(LEADS, name, "linked-documents/"), {"items": items}, format="json")
    assert response.status_code == 200, response.content[:300]


def test_deleting_a_lead_removes_its_references(admin_api, lead_with_dependants):
    lead, other = lead_with_dependants
    name = lead.name
    _unlink_notifications(admin_api, name)

    response = admin_api.delete(at(LEADS, name))
    assert response.status_code == 200, response.content[:300]

    assert not Comment.objects.filter(reference_doctype="CRM Lead", reference_name=name).exists()
    assert not ToDo.objects.filter(reference_type="CRM Lead", reference_name=name).exists()
    assert not Version.objects.filter(ref_doctype="CRM Lead", docname=name).exists()
    assert not File.objects.filter(attached_to_doctype="CRM Lead", attached_to_name=name).exists()
    # The email is kept, unlinked (delete_doc.py:471 clear_references).
    mail = Communication.objects.get(subject="Re: ZZ")
    assert mail.reference_doctype == "" and mail.reference_name == ""
    assert Comment.objects.filter(reference_name=other.name).count() == 1


# --- new: ACCOUNTS' carried case (spec §12) ---------------------------------------------------


def test_deleting_a_user_cleans_the_rows_attached_to_it(api_as, administrator, bob, media):
    """`backend/` wires the reference cleanup onto every non-child doctype, User included
    (`crm_app/apps.py:30-34`): a file and a comment on bob's User row go with bob, and the
    file's bytes with it. Saved by Administrator: a user who stamps a record stays
    undeletable (PE-41)."""
    row = File(file_name="cv.txt", is_private=True, attached_to_doctype="User", attached_to_name=bob.name)
    row._content = b"curriculum"
    row.save(user=administrator)
    on_disk = media / "private" / "files" / "cv.txt"
    assert on_disk.exists()
    Comment(comment_type="Comment", content="about bob", reference_doctype="User", reference_name=bob.name).save(
        user=administrator
    )

    response = api_as(administrator).delete(at(USERS, bob.name))
    assert response.status_code == 200, response.content[:300]
    assert not File.objects.filter(attached_to_doctype="User", attached_to_name=bob.name).exists()
    assert not Comment.objects.filter(reference_doctype="User", reference_name=bob.name).exists()
    assert not on_disk.exists()


# --- new: behaviours `backend/` has without a test of its own ---------------------------------


def test_the_attachment_comment_is_written_only_when_the_parent_exists(alice):
    """`file.py:988-994` (old `models.py:1344-1368`): a file on a record that does not exist
    (not saved yet, `new-crm-lead-1`) writes no Attachment comment."""
    make_file(alice, file_name="a.pdf", file_url="/files/a.pdf", attached_to_doctype="CRM Lead", attached_to_name="new-crm-lead-1")
    assert not Comment.objects.filter(comment_type="Attachment").exists()


def test_a_public_attachment_comment_has_no_lock(alice):
    lead = CRMLead(first_name="ZZ Open", lead_owner=alice, status=CRMLeadStatus.objects.get(pk="New"))
    lead.save(user=alice)
    make_file(alice, file_name="a.pdf", file_url="/files/a.pdf", attached_to_doctype="CRM Lead", attached_to_name=lead.name)
    comment = Comment.objects.get(comment_type="Attachment", reference_name=lead.name)
    assert comment.content == "<a href='/files/a.pdf' target='_blank'>a.pdf</a>"
    assert (comment.comment_email, comment.comment_by) == (alice.name, alice.full_name or alice.name)


def test_a_queryset_delete_writes_no_removed_comment(alice):
    """Only a direct delete by a user notes the removal (old `models.py:1091-1098`); the
    cascade and `delete_attachment` delete by queryset and write none."""
    lead = CRMLead(first_name="ZZ Kept", lead_owner=alice, status=CRMLeadStatus.objects.get(pk="New"))
    lead.save(user=alice)
    make_file(alice, file_name="a.pdf", file_url="/files/a.pdf", attached_to_doctype="CRM Lead", attached_to_name=lead.name)
    File.objects.filter(attached_to_name=lead.name).delete()
    assert not Comment.objects.filter(comment_type="Attachment Removed").exists()


def test_making_a_file_public_repoints_the_parents_attach_field(auth_api, alice, media):
    """`file.py:378-405` (old `models.py:1295-1319`): the field that held the old URL gets
    the new one."""
    row = File(file_name="me.png", is_private=True, attached_to_doctype="User", attached_to_name=alice.name)
    row._content = b"\x89PNG me"
    row.save(user=alice)
    type(alice).objects.filter(pk=alice.pk).update(user_image=row.file_url)

    response = auth_api.patch(at(FILES, row.name), {"is_private": 0}, format="json")
    assert response.status_code == 200, response.content[:300]
    alice.refresh_from_db()
    assert alice.user_image == "/files/me.png"
    row.refresh_from_db()
    assert row.attached_to_field == "user_image"
