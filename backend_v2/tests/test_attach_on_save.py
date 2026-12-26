"""Attach-on-save: the file an Attach field names becomes the document's attachment
(specs/ACTIVITIES.md §13, act-7).

Ported from `backend/tests/test_attach_on_save.py` (all eight, names, setups and expected
answers kept). Upstream runs `attach_files_to_document` (`frappe/core/doctype/file/utils.py:
354-415`) on every document's `on_update` (`frappe/hooks.py:205,227`). frappe-ui uploads
privately unless told otherwise, and the image uploaders - brand logo and favicon, profile
photo, the lead, contact and organization images - never tell it otherwise nor name a
document, so each lands as a private, unattached File row that only its uploader may read.
Attaching it to the document is what lets a colleague fetch it: the File rule defers to the
attached document, and FCRM Settings is readable by every CRM role (FINDINGS.md 85).

What changed in the port, and only that: the session user becomes `.save(user=...)`; the old
`set_value` call becomes `PATCH /api/v1/crm-settings/` (the Brand page's save, PORT_MAP's
`frappe.client.set_value` row); `find_file_by_url(url)` under a session becomes
`find_file_by_url(url, user)` (`activities/file_views.py`); `attach_fields_of` moves from
`frappe_platform.files` to `activities.attachments`. The tests after the eight are new: v2's
receiver reads the model's `ATTACH_FIELDS`, so one test holds them equal to the metadata; the
spec names Contact and Organization; the user a URL-only row is saved as comes from the
document, not a session; a failed insert leaves the save standing.
"""

import logging

import pytest

from activities.attachments import attach_fields_of
from activities.file_views import find_file_by_url
from activities.models import Comment, File
from configuration import field_meta
from configuration.models import FCRMSettings
from contacts.models import Contact, CRMOrganization
from core.doctypes import declared_doctypes

pytestmark = pytest.mark.django_db

SETTINGS = "/api/v1/crm-settings/"
LOGO = "/private/files/acme-logo.png"


@pytest.fixture(autouse=True)
def media(settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path
    return tmp_path


def private_upload(owner, url=LOGO):
    """What the uploader leaves behind: a private row, attached to nothing."""
    row = File(file_url=url, is_private=True)
    row.save(user=owner)
    assert row.attached_to_doctype == "" and row.is_private is True
    return row


def attachment(url):
    row = File.objects.get(file_url=url)
    return row.attached_to_doctype, row.attached_to_name, row.attached_to_field


# --- which fields count ---------------------------------------------------------------


def test_the_attach_fields_come_from_the_json_for_crm_doctypes_and_the_model_otherwise():
    assert set(attach_fields_of("FCRM Settings")) == {"brand_logo", "favicon"}
    assert attach_fields_of("CRM Organization") == ["organization_logo"]
    # Platform doctypes ship no JSON; the model's ATTACH_FIELDS stands in.
    assert attach_fields_of("User") == ["user_image"]
    assert attach_fields_of("Contact") == ["image"]
    assert attach_fields_of("CRM Task") == []


# --- the brand logo, the case that was reported ---------------------------------------


def test_the_brand_logo_is_the_uploaders_alone_until_the_settings_are_saved(administrator, bob):
    private_upload(administrator)
    assert find_file_by_url(LOGO, bob) is None, "unattached and private: the owner only"

    settings = FCRMSettings.load_or_create(user=administrator)
    settings.brand_logo = LOGO
    settings.save(user=administrator)

    assert attachment(LOGO) == ("FCRM Settings", "FCRM Settings", "brand_logo")
    assert File.objects.get(file_url=LOGO).is_private is True, "utils.py:398: follows the URL"
    assert find_file_by_url(LOGO, bob) is not None, "attached: whoever may read the settings may fetch it"


def test_the_brand_page_save_attaches_through_the_api(api_as, administrator, bob):
    """The path the Brand page takes: the settings save as a manager (old `set_value` on FCRM
    Settings; here `PATCH /api/v1/crm-settings/`)."""
    FCRMSettings.load_or_create(user=administrator)
    private_upload(administrator)

    response = api_as(administrator).patch(SETTINGS, {"brand_logo": LOGO}, format="json")

    assert response.status_code == 200, response.content[:300]
    assert attachment(LOGO) == ("FCRM Settings", "FCRM Settings", "brand_logo")
    assert find_file_by_url(LOGO, bob) is not None


# --- the other images ------------------------------------------------------------------


def test_a_profile_photo_becomes_the_users_attachment(alice, bob):
    url = "/private/files/alice.png"
    private_upload(alice, url)

    alice.user_image = url
    alice.save()

    assert attachment(url) == ("User", alice.name, "user_image")
    assert find_file_by_url(url, bob) is not None, "a colleague sees the avatar"


# --- the branches of utils.py:370-415 --------------------------------------------------


def test_an_attachment_of_this_document_is_left_as_it_is(administrator):
    private_upload(administrator)
    settings = FCRMSettings.load_or_create(user=administrator)
    settings.brand_logo = LOGO
    settings.save(user=administrator)
    settings.brand_name = "Acme"
    settings.save(user=administrator)

    assert File.objects.filter(file_url=LOGO).count() == 1, "a second save adds nothing"


def test_another_documents_attachment_is_not_stolen(administrator, alice):
    """`utils.py:381-386`: only an *unattached* row is claimed; otherwise a new row."""
    File(
        file_url=LOGO,
        is_private=True,
        attached_to_doctype="User",
        attached_to_name=alice.name,
        attached_to_field="user_image",
    ).save(user=administrator)
    settings = FCRMSettings.load_or_create(user=administrator)
    settings.brand_logo = LOGO
    settings.save(user=administrator)

    rows = File.objects.filter(file_url=LOGO).order_by("attached_to_doctype")
    assert [(r.attached_to_doctype, r.attached_to_field) for r in rows] == [
        ("FCRM Settings", "brand_logo"),
        ("User", "user_image"),
    ]


def test_a_url_with_no_file_row_gets_one(administrator):
    """`utils.py:404-415`: a URL-only row, in Home/Attachments, public when the URL is."""
    url = "/files/acme-favicon.png"
    settings = FCRMSettings.load_or_create(user=administrator)
    settings.favicon = url
    settings.save(user=administrator)

    row = File.objects.get(file_url=url)
    assert (row.attached_to_doctype, row.attached_to_field) == ("FCRM Settings", "favicon")
    assert row.is_private is False
    assert row.file_name == "acme-favicon.png"
    assert row.folder == "Home/Attachments"


def test_an_empty_or_foreign_value_attaches_nothing(administrator):
    settings = FCRMSettings.load_or_create(user=administrator)
    settings.brand_logo = ""
    settings.favicon = "data:image/png;base64,AAAA"
    settings.save(user=administrator)

    assert File.objects.count() == 0


# --- v2 only: where the receiver's field list comes from, and the spec's two doctypes ------


def test_every_models_attach_fields_match_its_metadata():
    """The receiver connects to the models declaring `ATTACH_FIELDS` and reads that list
    (`activities/signals.py`); the old one read the field metadata (`files.py:187-199`). For a
    doctype with a DocType JSON entry the two must agree, or a JSON Attach field would never
    attach (a platform doctype's metadata is derived from `ATTACH_FIELDS` itself)."""
    for doctype, model in declared_doctypes().items():
        if field_meta.has_meta(doctype):
            declared = set(getattr(model, "ATTACH_FIELDS", ()) or ())
            assert set(attach_fields_of(doctype)) == declared, doctype


def test_a_contact_image_and_an_organization_logo_become_attachments(administrator, bob):
    """Spec §13: Contact's `image` on an update, CRM Organization's `organization_logo` on the
    insert (upstream's `on_update` runs after an insert too)."""
    image, logo = "/private/files/zz-face.png", "/private/files/zz-org-logo.png"
    private_upload(administrator, image)
    private_upload(administrator, logo)

    contact = Contact.objects.create_for_user(user=administrator, first_name="ZZ Attach")
    contact.image = image
    contact.save(user=administrator)
    organization = CRMOrganization(organization_name="ZZ Attach Org", organization_logo=logo)
    organization.save(user=administrator)

    assert attachment(image) == ("Contact", contact.name, "image")
    assert attachment(logo) == ("CRM Organization", organization.name, "organization_logo")
    assert find_file_by_url(image, bob) is not None, "a Sales User reads the contact"
    assert find_file_by_url(logo, bob) is not None, "a Sales User reads the organization"


def test_a_url_only_row_is_saved_as_the_documents_saver(administrator, alice):
    """`user` is not a global in v2 (S16): the new row and its `Attachment` comment are the
    saver's, read from the `modified_by` the document's save just stamped."""
    url = "/files/zz-alice-contact.png"
    contact = Contact.objects.create_for_user(user=administrator, first_name="ZZ Saver")
    contact.image = url
    contact.save(user=alice)

    row = File.objects.get(file_url=url)
    assert row.owner_id == alice.pk
    comment = Comment.objects.get(reference_doctype="Contact", reference_name=contact.name, comment_type="Attachment")
    assert comment.comment_email == alice.pk


def test_a_url_only_row_on_a_user_is_the_savers_too(administrator, alice):
    """`User` keeps no `modified_by`; its save remembers the `user` it was handed
    (`accounts/models.py`), so a System Manager setting someone's photo owns the new row, as
    the old session user did. Saved with no user, the user's own row stands in."""
    alice.user_image = "/files/zz-set-by-admin.png"
    alice.save(user=administrator)
    assert File.objects.get(file_url="/files/zz-set-by-admin.png").owner_id == administrator.pk

    alice.user_image = "/files/zz-set-by-nobody.png"
    alice.save()
    assert File.objects.get(file_url="/files/zz-set-by-nobody.png").owner_id == alice.pk


def test_a_failed_insert_is_logged_and_the_save_stands(administrator, caplog):
    """`files.py:247-256`: the URL-only insert cannot fail the save that triggered it."""
    url = "/files/../../zz-outside.png"
    settings = FCRMSettings.load_or_create(user=administrator)
    settings.favicon = url
    with caplog.at_level(logging.ERROR, logger="activities.attachments"):
        settings.save(user=administrator)

    assert FCRMSettings.objects.get(pk="FCRM Settings").favicon == url
    assert File.objects.count() == 0
    assert "Error Attaching File: FCRM Settings FCRM Settings.favicon" in caplog.text
