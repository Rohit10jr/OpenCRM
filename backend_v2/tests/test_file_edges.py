"""The edges of File: serving, its headers, the upload's side doors, the writable columns and
the seven File messages (specs/ACTIVITIES.md §3.5, §3.7; act-6).

New tests (Codex R-60, temp A-167): the old ones cover the main paths (test_upload_file.py);
these pin the edges. Every expectation is the old backend's answer; the old code each edge
follows:

1. Escapes on `/files/` and `/private/files/`: `backend/frappe_core/file_views.py:76-101`
   (404 on the public route, 403 "You don't have permission to access this file" on the
   private one) through `backend/frappe_platform/files.py:72-95` (`path_for_url`: the path is
   resolved, symlinks included, and must stay under its own folder). A public file is looked
   up under `files/`, a private one needs a File row at its `/private/files/` URL
   (`files.py:161-176`), so neither is served from the other's route.
2. Headers: `file_views.py:67-73` (Django's `FileResponse`: the guessed type, `inline` with
   the file name, `Cache-Control: private` on the private route; the private download is
   named after the row, `:101`) and `files.py:36-48` (`FORCE_DOWNLOAD_EXTENSIONS`, sent as
   `attachment`).
3. `library_file_name`: `backend/crm_app/api/upload.py:127-130`, 403 "Not permitted" when
   the row is missing or the File rule refuses read (`crm_app/permissions/attachments.py:
   207-223`); nothing is saved.
4. `method`: `upload.py:174-175`, 417 "upload_file does not accept a method here".
5. Chunks: `upload.py:139-157`; the temp file is `.temp-<safe name>` (`:146-148`), in v2
   named with the user as well (A-182).
6. What a client writes on `files/`: `backend/frappe_core/serializers.py:40-49, 62-66`; every
   concrete File column is writable but the standard stamps and caches.
7. The seven messages: `backend/frappe_platform/models.py:1123, 1132, 1149, 1156, 1183, 1224,
   1277`, each a 417 (`throw`; `MandatoryError` for the missing name and URL).

Some escape paths are platform-dependent: a backslash and a drive letter are separators on
Windows and plain name characters elsewhere. Either way nothing outside the folder is served,
so each case asserts the one answer both readings give.
"""

import json
import os
from urllib.parse import quote, unquote

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile

from activities.models import File
from core.exceptions import ValidationError

pytestmark = pytest.mark.django_db

FILES = "/api/v1/files/"
UPLOAD = "/api/v1/files/upload/"
PNG = b"\x89PNG\r\n\x1a\n" + b"not really a picture, but bytes are bytes" * 3
#: `response.py:301` and `305`, as `backend/frappe_core/file_views.py:38` copies them.
FORBIDDEN = b"You don't have permission to access this file"
#: `backend/frappe_platform/files.py:36-48`, as the old backend lists them.
FORCE_DOWNLOAD_EXTENSIONS = (
    ".svg", ".svgz", ".html", ".htm", ".xhtml", ".xht", ".shtml", ".shtm", ".mhtml", ".mht",
    ".xml",
)


@pytest.fixture
def media(settings, tmp_path):
    """A throwaway `MEDIA_ROOT`; nothing lands in the repository's `media/`."""
    settings.MEDIA_ROOT = tmp_path
    return tmp_path


@pytest.fixture
def secret(media):
    """A file beside the two folders, under `MEDIA_ROOT` but outside both."""
    path = media / "secret.txt"
    path.write_bytes(b"outside")
    return path


def upload(client, name="pic.png", content=PNG, content_type="image/png", url=UPLOAD, **fields):
    data = {"file": SimpleUploadedFile(name, content, content_type=content_type)}
    data.update(fields)
    return client.post(url, data, format="multipart")


def body(response) -> bytes:
    return b"".join(response.streaming_content)


def error(response) -> tuple[str, str, str]:
    """`exc_type`, the first message and its title, from the old error body."""
    data = response.json()
    first = json.loads(json.loads(data["_server_messages"])[0])
    return data["exc_type"], data["message"], first["title"]


def private_row(user, name="x.txt", url=None) -> File:
    """A private File row of `user`'s with no bytes behind it (accepted, as `backend/`)."""
    row = File(file_name=name, file_url=url or f"/private/files/{name}", is_private=True)
    row.save(user=user)
    return row


def symlink_or_skip(target, link) -> None:
    try:
        os.symlink(target, link)
    except (OSError, NotImplementedError) as exc:
        pytest.skip(f"the OS refused to create a symlink: {exc}")


# --------------------------------------------------------------------------- 1. escapes

#: Each request path after the route's prefix; `{posix}` is the outside file's absolute
#: path with forward slashes, `{native}` the same with the OS's own separators, encoded.
ESCAPES = [
    pytest.param("%2e%2e/secret.txt", id="encoded-dots"),
    pytest.param("%2e%2e%2fsecret.txt", id="encoded-dots-and-slash"),
    pytest.param("%2E%2E%2Fsecret.txt", id="encoded-upper-case"),
    pytest.param("..%5csecret.txt", id="encoded-backslash"),
    pytest.param("..\\secret.txt", id="backslash"),
    pytest.param("{posix}", id="absolute-path"),
    pytest.param("{native}", id="absolute-native-path"),
    pytest.param("C:/secret.txt", id="drive-slash"),
    pytest.param("C:%5csecret.txt", id="drive-backslash"),
]


def _render(template: str, secret) -> str:
    return template.format(posix=secret.as_posix(), native=quote(str(secret), safe="/:"))


def _escapes_on_this_os(template: str) -> bool:
    """A backslash or a drive letter is path syntax on Windows only; elsewhere it is part of a
    file name, so the path stays in the folder and names a file that does not exist."""
    return os.name == "nt" or not ("\\" in template or "%5c" in template or template.startswith("C:"))


def _content(response) -> bytes:
    return body(response) if response.streaming else response.content


@pytest.mark.parametrize("template", ESCAPES)
def test_an_escape_is_not_served_from_the_public_folder(api, secret, template):
    """`file_views.py:76-82`: a path that does not resolve under `files/` is a 404."""
    response = api.get("/files/" + _render(template, secret))
    assert response.status_code == 404
    assert b"outside" not in _content(response)


@pytest.mark.parametrize("template", ESCAPES)
def test_an_escape_is_not_served_from_the_private_folder(auth_api, alice, secret, template):
    """`file_views.py:91-94`: refused before the File rule, even with a row of the caller's
    own at exactly that URL (planted with a bare UPDATE: a save refuses the URL). Where the
    path does not escape on this OS (`_escapes_on_this_os`), the file is missing: 404."""
    path = _render(template, secret)
    row = private_row(alice)
    File.objects.filter(pk=row.pk).update(file_url="/private/files/" + unquote(path))

    response = auth_api.get("/private/files/" + path)
    assert b"outside" not in _content(response)
    if _escapes_on_this_os(template):
        assert response.status_code == 403
        assert response.content == FORBIDDEN
    else:
        assert response.status_code == 404


def test_a_nul_byte_is_refused_on_both_folders(api, auth_api, secret):
    """PE-65: a NUL byte names no file, so each folder answers as for a path it does not
    serve (404 public, 403 private) where the old `path_for_url` let `Path.resolve`'s
    ValueError through (`files.py:88-95`, a 500)."""
    assert api.get("/files/secret.txt%00.png").status_code == 404
    refused = auth_api.get("/private/files/secret.txt%00.png")
    assert refused.status_code == 403
    assert refused.content == FORBIDDEN


@pytest.mark.parametrize("signed_in", [False, True])
def test_a_nul_address_makes_no_database_query(api, auth_api, secret, django_assert_num_queries, signed_in):
    """Codex R-68: the private route checks the address before it looks up the token's user,
    so a NUL address is refused without a query, anonymous or signed in."""
    client = auth_api if signed_in else api
    with django_assert_num_queries(0):
        refused = client.get("/private/files/secret.txt%00.png")
        public = client.get("/files/secret.txt%00.png")
    assert (refused.status_code, refused.content, public.status_code) == (403, FORBIDDEN, 404)


@pytest.mark.parametrize(
    "first, second",
    [
        (("alice@example.com", "a?.txt"), ("alice@example.com", "a%.txt")),  # lossy escaping
        (("a@b.co", "x-y.txt"), ("a@b.co-x", "y.txt")),  # an ambiguous separator
        (("alice@example.com", "Report.txt"), ("alice@example.com", "report.txt")),  # case folding
        (("alice@example.com", "a" * 300 + "1"), ("alice@example.com", "a" * 300 + "2")),  # long names
    ],
)
def test_each_user_and_file_name_pair_has_its_own_temporary_file(first, second):
    """Codex R-68: the temporary name is a SHA-256 digest over the length-delimited user and
    file name, short and of one case, so pairs that escaping, a separator, case folding or
    truncation would merge stay apart."""
    from activities.files import chunk_temp_name

    one, two = chunk_temp_name(*first), chunk_temp_name(*second)
    assert one != two and one.lower() == one and two.lower() == two
    assert len(one) == len(two) == len(".temp-") + 64


def test_a_symlink_out_of_the_public_folder_is_not_followed(api, media, secret):
    """`files.py:88-95`: the path is resolved, so a link inside `files/` that points out of it
    lands outside the folder and is a 404."""
    (media / "files").mkdir(exist_ok=True)
    symlink_or_skip(secret, media / "files" / "link.txt")
    assert api.get("/files/link.txt").status_code == 404


def test_a_symlink_out_of_the_private_folder_is_not_followed(auth_api, alice, media, secret):
    """The same on the private route, with a row of the caller's own at the link's URL
    (saved before the link exists: a save would refuse the URL after)."""
    private_row(alice, name="link.txt")
    (media / "private" / "files").mkdir(parents=True, exist_ok=True)
    symlink_or_skip(secret, media / "private" / "files" / "link.txt")

    response = auth_api.get("/private/files/link.txt")
    assert response.status_code == 403
    assert response.content == FORBIDDEN


def test_a_public_file_is_not_served_from_the_private_route(auth_api, api_as, administrator, media):
    """`file_views.py:95-98`: no File row at `/private/files/pic.png`, so even
    Administrator is refused; the public route serves it."""
    assert upload(auth_api, is_private="0").json()["message"]["file_url"] == "/files/pic.png"

    for client in (auth_api, api_as(administrator)):
        refused = client.get("/private/files/pic.png")
        assert refused.status_code == 403
        assert refused.content == FORBIDDEN
    assert auth_api.get("/files/pic.png").status_code == 200


def test_a_private_file_is_not_served_from_the_public_route(auth_api, api, media):
    """`file_views.py:79-81`: `/files/pic.png` names `files/pic.png`, which does not exist."""
    assert upload(auth_api).json()["message"]["file_url"] == "/private/files/pic.png"
    assert api.get("/files/pic.png").status_code == 404
    assert auth_api.get("/files/pic.png").status_code == 404
    assert auth_api.get("/private/files/pic.png").status_code == 200


# --------------------------------------------------------------------------- 2. headers


def test_a_public_file_is_served_inline_with_its_type_and_no_private_cache(auth_api, api, media):
    upload(auth_api, is_private="0")
    served = api.get("/files/pic.png")
    assert served.status_code == 200
    assert served["Content-Type"] == "image/png"
    assert served["Content-Disposition"] == 'inline; filename="pic.png"'
    assert served["Content-Length"] == str(len(PNG))
    assert served.get("Cache-Control") != "private"
    assert body(served) == PNG


def test_a_private_file_is_served_inline_and_marked_private(auth_api, media):
    upload(auth_api)
    served = auth_api.get("/private/files/pic.png")
    assert served.status_code == 200
    assert served["Content-Type"] == "image/png"
    assert served["Content-Disposition"] == 'inline; filename="pic.png"'
    assert served["Cache-Control"] == "private"
    assert body(served) == PNG


def test_the_private_download_is_named_after_the_row(auth_api, alice, media):
    """`file_views.py:101`: `row.file_name`, the row `fid` picks among those at the URL."""
    upload(auth_api)
    second = private_row(alice, name="Report.png", url="/private/files/pic.png")
    assert second.file_name == "Report.png"

    served = auth_api.get(f"/private/files/pic.png?fid={second.name}")
    assert served.status_code == 200
    assert served["Content-Disposition"] == 'inline; filename="Report.png"'
    assert body(served) == PNG


@pytest.mark.parametrize("extension", [*FORCE_DOWNLOAD_EXTENSIONS, ".SVG", ".Html"])
def test_markup_is_sent_as_an_attachment(api, media, extension):
    """`file_views.py:69`: the suffix, lower-cased, against `FORCE_DOWNLOAD_EXTENSIONS`."""
    (media / "files").mkdir(exist_ok=True)
    (media / "files" / f"page{extension}").write_bytes(b"<svg><script>1</script></svg>")
    served = api.get(f"/files/page{extension}")
    assert served.status_code == 200
    assert served["Content-Disposition"] == f'attachment; filename="page{extension}"'


def test_private_markup_is_sent_as_an_attachment(auth_api, alice, media):
    (media / "private" / "files").mkdir(parents=True, exist_ok=True)
    (media / "private" / "files" / "page.html").write_bytes(b"<html></html>")
    private_row(alice, name="page.html")

    served = auth_api.get("/private/files/page.html")
    assert served.status_code == 200
    assert served["Content-Disposition"] == 'attachment; filename="page.html"'
    assert served["Cache-Control"] == "private"


def test_a_plain_file_is_not_forced_to_download(api, media):
    (media / "files").mkdir(exist_ok=True)
    (media / "files" / "notes.txt").write_bytes(b"hello")
    assert api.get("/files/notes.txt")["Content-Disposition"] == 'inline; filename="notes.txt"'


# --------------------------------------------------------------------------- 3. the library


def test_a_missing_library_file_is_not_permitted(auth_api, media):
    response = auth_api.post(UPLOAD, {"library_file_name": "no-such-file"}, format="multipart")
    assert response.status_code == 403
    assert error(response) == ("PermissionError", "Not permitted", "Not Permitted")
    assert File.objects.count() == 0


def test_a_library_file_the_caller_may_not_read_is_not_permitted(auth_api, api_as, bob, media):
    """Alice's private file, attached to nothing, is hers alone (FINDINGS.md 22)."""
    source = upload(auth_api).json()["message"]
    before = File.objects.count()

    response = api_as(bob).post(UPLOAD, {"library_file_name": source["name"]}, format="multipart")
    assert response.status_code == 403
    assert error(response) == ("PermissionError", "Not permitted", "Not Permitted")
    assert File.objects.count() == before


# --------------------------------------------------------------------------- 4. method


def test_a_method_is_refused(auth_api, media):
    response = upload(auth_api, method="crm.api.anything")
    assert response.status_code == 417
    assert error(response) == ("ValidationError", "upload_file does not accept a method here", "Message")
    assert File.objects.count() == 0
    assert not (media / "private" / "files" / "pic.png").exists()
    assert not (media / "private" / "files" / ".temp-pic.png").exists()


# --------------------------------------------------------------------------- 5. chunks


def test_two_users_chunking_one_file_name_each_get_their_own_bytes(auth_api, api_as, bob, media):
    """`upload.py:139-157`, chunks appended in a temporary file; v2 names that file with the
    uploading user as well as the file name (A-182), so two users sending the same file name
    at once each get their own bytes, and no temporary file is left."""
    common = {"total_chunk_count": "2", "total_file_size": "8", "name": "big.txt", "content_type": "text/plain"}
    bob_api = api_as(bob)

    first = upload(auth_api, content=b"AAAA", chunk_index="0", chunk_byte_offset="0", **common)
    assert first.status_code == 200 and first.json()["message"] is None
    other = upload(bob_api, content=b"BBBB", chunk_index="0", chunk_byte_offset="0", **common)
    assert other.status_code == 200 and other.json()["message"] is None

    mine = upload(auth_api, content=b"aaaa", chunk_index="1", chunk_byte_offset="4", **common)
    assert mine.status_code == 200, mine.content[:300]
    theirs = upload(bob_api, content=b"bbbb", chunk_index="1", chunk_byte_offset="4", **common)
    assert theirs.status_code == 200, theirs.content[:300]

    folder = media / "private" / "files"
    for answer, content in ((mine, b"AAAAaaaa"), (theirs, b"BBBBbbbb")):
        url = answer.json()["message"]["file_url"]
        assert (folder / url.rsplit("/", 1)[1]).read_bytes() == content
    assert not [path.name for path in folder.iterdir() if path.name.startswith(".temp-")]


# --------------------------------------------------------------------------- 6. writable columns

STAMPS = {
    "creation": "2020-01-01 00:00:00",
    "modified": "2020-01-01 00:00:00",
    "_assign": ["bob@example.com"],
    "_liked_by": ["bob@example.com"],
    "_comments": [{"comment": "planted", "by": "bob@example.com"}],
    "_user_tags": "planted",
}


def _assert_stamps_ignored(row, user) -> None:
    assert row.owner_id == user.name
    assert row.modified_by_id == user.name
    assert row.creation.year != 2020 and row.modified.year != 2020
    assert (row._assign, row._liked_by, row._comments, row._user_tags) == ([], [], [], "")


def test_create_ignores_the_standard_read_only_fields(auth_api, alice, bob, media):
    """`serializers.py:40-49`: the stamps and caches are read-only; the File columns are not,
    so a remote row keeps the `file_size` and `content_hash` it was given (no bytes to
    measure)."""
    payload = {
        **STAMPS,
        "owner": bob.name,
        "modified_by": bob.name,
        "file_name": "brochure.pdf",
        "file_url": "https://example.com/brochure.pdf",
        "folder": "Home",
        "file_size": 7,
        "content_hash": "abc",
    }
    response = auth_api.post(FILES, payload, format="json")
    assert response.status_code == 200, response.content[:300]
    row = File.objects.get(pk=response.json()["message"]["name"])
    _assert_stamps_ignored(row, alice)
    assert (row.file_name, row.file_url, row.folder, row.file_size, row.content_hash) == (
        "brochure.pdf",
        "https://example.com/brochure.pdf",
        "Home",
        7,
        "abc",
    )


def test_patch_ignores_the_stamps_and_writes_every_file_column(auth_api, alice, bob, media):
    """A PATCH changes `file_name`, `file_url`, `attached_to_doctype`, `attached_to_name`,
    `attached_to_field`, `folder`, `file_size` and `content_hash` as sent; `is_private` is
    writable too and moves the bytes (`test_upload_file.py`). The stamps and caches stay."""
    message = upload(auth_api).json()["message"]
    created = File.objects.get(pk=message["name"]).creation
    payload = {
        **STAMPS,
        "owner": bob.name,
        "modified_by": bob.name,
        "file_name": "Renamed.png",
        "file_url": "/private/files/other.png",
        "attached_to_doctype": "User",
        "attached_to_name": alice.name,
        "attached_to_field": "user_image",
        "folder": "Home/Other",
        "file_size": 1,
        "content_hash": "f" * 32,
    }
    response = auth_api.patch(f"{FILES}{message['name']}/", payload, format="json")
    assert response.status_code == 200, response.content[:300]

    row = File.objects.get(pk=message["name"])
    _assert_stamps_ignored(row, alice)
    assert row.creation == created
    assert (
        row.file_name, row.file_url, row.attached_to_doctype, row.attached_to_name,
        row.attached_to_field, row.folder, row.file_size, row.content_hash, row.is_private,
    ) == (
        "Renamed.png", "/private/files/other.png", "User", alice.name,
        "user_image", "Home/Other", 1, "f" * 32, True,
    )


# --------------------------------------------------------------------------- 7. the messages


def test_an_invalid_attached_to_field_is_refused(auth_api, alice, media):
    """`models.py:1121-1123`."""
    response = auth_api.post(
        FILES,
        {
            "file_url": "https://example.com/a.pdf",
            "attached_to_doctype": "User",
            "attached_to_name": alice.name,
            "attached_to_field": "user image",
        },
        format="json",
    )
    assert response.status_code == 417
    assert error(response) == (
        "ValidationError",
        "The fieldname you've specified in Attached To Field is invalid",
        "Message",
    )
    assert File.objects.count() == 0


def test_a_file_with_neither_name_nor_url_is_a_mandatory_error(auth_api, media):
    """`models.py:1131-1132`, on `files/` and on the upload with nothing to upload."""
    for response in (
        auth_api.post(FILES, {"folder": "Home"}, format="json"),
        auth_api.post(UPLOAD, {"folder": "Home"}, format="multipart"),
    ):
        assert response.status_code == 417
        assert error(response) == (
            "MandatoryError",
            "Fields `file_name` or `file_url` must be set for File",
            "Message",
        )
    assert File.objects.count() == 0


def test_a_file_url_outside_its_folder_is_refused_with_its_title(auth_api, media):
    """`models.py:1144-1149`, on create and on a PATCH."""
    expected = ("ValidationError", "The File URL you've entered is incorrect", "Invalid File URL")
    created = auth_api.post(FILES, {"file_name": "x", "file_url": "/files/../settings.py"}, format="json")
    assert created.status_code == 417
    assert error(created) == expected

    message = upload(auth_api).json()["message"]
    patched = auth_api.patch(
        f"{FILES}{message['name']}/", {"file_url": "/private/files/../../secret.txt"}, format="json"
    )
    assert patched.status_code == 417
    assert error(patched) == expected
    assert File.objects.get(pk=message["name"]).file_url == "/private/files/pic.png"


def test_a_url_neither_local_nor_http_is_refused(auth_api, media):
    """`models.py:1151-1156`: not remote (`http(s)://`), not `/files/` or `/private/files/`."""
    response = auth_api.post(FILES, {"file_url": "ftp://example.com/brochure.pdf"}, format="json")
    assert response.status_code == 417
    assert error(response) == ("ValidationError", "URL must start with http:// or https://", "Invalid URL")
    assert File.objects.count() == 0


def test_the_size_limit_message_names_the_limit_in_mb(auth_api, settings, media):
    """`models.py:1178-1183`: the limit divided by 1048576, as Python prints the float."""
    settings.MAX_FILE_SIZE = 1572864
    response = upload(auth_api, name="big.txt", content=b"x" * 1572865, content_type="text/plain")
    assert response.status_code == 417
    assert error(response) == (
        "ValidationError",
        "File size exceeded the maximum allowed size of 1.5 MB",
        "Message",
    )
    assert File.objects.count() == 0
    assert not (media / "private" / "files" / "big.txt").exists()


def test_a_file_name_that_names_no_file_cannot_be_written(alice, media):
    """`models.py:1220-1224`. No route reaches it: the upload's parser drops a part named
    `..`, and `files/` takes no bytes; so through the model's save. `..` survives the name
    cleaning (`get_safe_file_name`) and `/private/files/..` resolves outside the folder."""
    row = File(file_name="..", is_private=True)
    row._content = b"some bytes"
    with pytest.raises(ValidationError) as raised:
        row.save(user=alice)
    assert raised.value.message == "There is some problem with the file url: /private/files/.."
    assert File.objects.count() == 0


def test_making_public_a_file_missing_from_disk_is_refused(auth_api, alice, media):
    """`models.py:1276-1277`: a 417 here, where upstream raises a bare FileNotFoundError."""
    row = private_row(alice, name="gone.png")
    response = auth_api.patch(f"{FILES}{row.name}/", {"is_private": 0}, format="json")
    assert response.status_code == 417
    source = media / "private" / "files" / "gone.png"
    assert error(response) == ("ValidationError", f"Cannot find file {source} on disk", "Message")
    row.refresh_from_db()
    assert row.is_private is True and row.file_url == "/private/files/gone.png"
