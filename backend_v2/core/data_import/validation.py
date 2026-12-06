"""Data Import's save validation (specs/DATA_IMPORT.md §3.2; old
`backend/crm_app/data_import/validation.py`, there a `pre_save` signal). `DataImport.save`
calls it, except for a save naming only the job's fields."""

from __future__ import annotations

from core.exceptions import throw

from .documents import IMPORTABLE_DOCTYPES, build_import_file
from .importer import INSERT


def validate_data_import(instance, *, user) -> None:
    previous_file = None
    if not instance._state.adding:
        previous_file = (
            type(instance)
            ._default_manager.filter(pk=instance.pk)
            .values_list("import_file", flat=True)
            .first()
        )
    if not instance.import_file or (
        not instance._state.adding and previous_file != instance.import_file
    ):
        instance.template_options = ""
        instance.template_warnings = ""

    if instance.reference_doctype not in IMPORTABLE_DOCTYPES:
        throw(
            "Data Import is not allowed for {0}. Enable 'Allow Import' in DocType settings.".format(
                instance.reference_doctype
            )
        )

    # Upstream accepts both sources and both import modes.
    # Port only: uploaded CSV inserts only (UPSTREAM_BUGS.md 76).
    if (instance.google_sheets_url or "").strip():
        throw("Google Sheets imports are not supported")
    if instance.import_type == "Update Existing Records":
        throw("Updating existing records is not supported")
    if not instance.import_type:
        instance.import_type = INSERT

    if instance.import_file:
        imported = build_import_file(instance, user=user)
        # Warnings do not refuse the save; the job checks them when it starts.
        instance.payload_count = len(imported.get_payloads_for_import())
