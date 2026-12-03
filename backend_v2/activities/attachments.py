"""Which File rows are a document's attachments, apart from an upload (specs/ACTIVITIES.md §3.7,
§13; act-7).

**Attach-on-save** (old `backend/frappe_platform/files.py:181-279`, wired for every non-child
doctype at `backend/crm_app/apps.py:42-52`; upstream `frappe/core/doctype/file/utils.py:354-415`,
run on every document's `on_update`, `frappe/hooks.py:205,227`): after a save, the file an
Attach field names becomes an attachment of the document. The image uploaders (brand logo and
favicon, profile photo, the lead, contact, organization and product images) upload privately
and name no document, so the File row lands attached to nothing, readable by its owner alone
(`FileRules`). Attached, the File rule defers to the document: whoever may read it may fetch
the file (FINDINGS 85). `activities/signals.py` connects the receiver.

**`delete_attachment`** (old `backend/crm_app/api/misc.py:126-146`): the File rows at a URL on
one document, deleted by queryset, after `core.mixins.DeleteAttachmentMixin`'s checks.
"""

import logging

from django.db import transaction

logger = logging.getLogger(__name__)

#: `Attach` and `Attach Image`: the two fieldtypes whose value is a file URL (old `files.py:182`).
ATTACH_FIELDTYPES = ("Attach", "Attach Image")
#: `utils.py:367` (old `files.py:184`): a value that names a file, as opposed to a data URL or
#: free text.
FILE_URL_PREFIXES = ("/files", "/private/files", "http://", "https://")


def attach_fields_of(doctype: str) -> list[str]:
    """The Attach and Attach Image fields `doctype` declares, by name (old `files.py:187-199`):
    from the DocType JSON for a CRM doctype, from the model's `ATTACH_FIELDS` for a platform
    doctype (`configuration.field_meta._derive_from_model`). The receiver reads the model's
    `ATTACH_FIELDS`; `tests/test_attach_on_save.py` holds the two equal."""
    from configuration import field_meta

    return [
        field["fieldname"]
        for field in field_meta.get_fields(doctype)
        if field.get("fieldtype") in ATTACH_FIELDTYPES
    ]


def attach_files_to_document(instance, doctype: str, fieldnames, *, user) -> None:
    """The old `attach_files_to_document` (`files.py:202-256`), per field:

    - a value that does not name a file (empty, a data URL, free text) is skipped;
    - an attachment of this document at that URL, on that field, is left alone;
    - else the first row at that URL attached to nothing is stamped with the document and the
      field, `is_private` following the URL (`utils.py:398`), by `update()`: the insert
      pipeline does not run again, no bytes are touched, no comment is written. A row attached
      to another document is never taken (old `test_attach_on_save.py:118`);
    - else a URL-only row is saved as `user`, in `Home/Attachments`; its insert writes the
      `Attachment` comment on the document, as any attached File. That insert cannot fail the
      save that triggered it: upstream logs and moves on, and so does this, inside a savepoint
      so a database error does not spoil the caller's transaction.
    """
    from activities.models import File

    name = str(instance.pk)
    for fieldname in fieldnames:
        value = getattr(instance, fieldname, None) or ""
        if not isinstance(value, str) or not value.startswith(FILE_URL_PREFIXES):
            continue
        rows = File._default_manager.filter(file_url=value)
        if rows.filter(attached_to_doctype=doctype, attached_to_name=name, attached_to_field=fieldname).exists():
            continue
        unattached = rows.filter(attached_to_doctype="", attached_to_name="", attached_to_field="").first()
        if unattached is not None:
            File._default_manager.filter(pk=unattached.pk).update(
                attached_to_doctype=doctype,
                attached_to_name=name,
                attached_to_field=fieldname,
                is_private=value.startswith("/private"),
            )
            continue
        try:
            with transaction.atomic():
                File(
                    file_url=value,
                    attached_to_doctype=doctype,
                    attached_to_name=name,
                    attached_to_field=fieldname,
                    folder="Home/Attachments",
                ).save(user=user)
        except Exception:  # noqa: BLE001 - upstream's breadth: the document's save must stand
            logger.exception("Error Attaching File: %s %s.%s", doctype, name, fieldname)


def delete_attachment(doctype: str, name: str, file_url: str) -> None:
    """The old `delete_attachment`'s delete (`misc.py:144-146`): the File rows at `file_url`
    attached to this document, by queryset. So no "Attachment Removed" comment (that is
    `File.delete(user=...)`'s, the record route's), as `backend/`; the bytes go through the
    pre_delete receiver (`activities/signals.py`), when no other row names them."""
    from activities.models import File

    File._default_manager.filter(
        file_url=file_url, attached_to_doctype=doctype, attached_to_name=str(name)
    ).delete()
