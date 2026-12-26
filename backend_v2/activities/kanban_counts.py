"""A kanban card's four badge counts, the provider `KANBAN_COUNTS_PROVIDER` names
(`configuration/kanban_counts.py`; specs/CONFIGURATION.md 4.8, specs/ACTIVITIES.md §12).

The old `get_counts` (`backend/frappe_core/api/doc.py:564-598`; upstream `crm/api/doc.py:644-674`):
`_email_count` is the Communication rows of type Communication or Automated Message naming the
card, `_comment_count` the Comment rows of type Comment, `_task_count` the CRM Task rows and
`_note_count` the FCRM Note rows. Counts of related rows, **not** filtered by the caller's rules,
as `backend/` and upstream (`frappe.db.count`); only the cards were filtered first, by the list
engine. The old code ran four counts per card; this runs one grouped query per kind for the
whole column, the batching the seam asks for.

`activities.E001` fails when this app is installed and the setting does not name this module
(CONFIGURATION 4.8: "ACTIVITIES' check fails when its app is installed and the setting does not
point at it"); `configuration.E001` still checks that whatever is named resolves.
"""

from __future__ import annotations

from django.conf import settings
from django.core.checks import Error, register
from django.db.models import Count

from configuration.kanban_counts import COUNT_KEYS

#: `crm/api/doc.py:645-663`: both types count as email.
EMAIL_TYPES = ("Communication", "Automated Message")


def _grouped(model, doctype_field: str, name_field: str, doctype: str, names: list[str], **extra) -> dict:
    """`{name: count}` for the rows of `model` naming one of `names` of `doctype`."""
    rows = (
        model._default_manager.filter(**{doctype_field: doctype, f"{name_field}__in": names}, **extra)
        .order_by()
        .values(name_field)
        .annotate(total=Count("pk"))
    )
    return {row[name_field]: row["total"] for row in rows}


def counts_for(doctype: str, names: list) -> dict:
    """`{name: {_email_count, _comment_count, _task_count, _note_count}}` for every name given.
    A name is compared as text, as the old `str(name)`: a task's integer key included."""
    from activities.models import Comment, Communication, CRMTask, FCRMNote

    keys = [str(name) for name in names]
    emails = _grouped(
        Communication, "reference_doctype", "reference_name", doctype, keys,
        communication_type__in=EMAIL_TYPES,
    )
    comments = _grouped(Comment, "reference_doctype", "reference_name", doctype, keys, comment_type="Comment")
    tasks = _grouped(CRMTask, "reference_doctype", "reference_docname", doctype, keys)
    notes = _grouped(FCRMNote, "reference_doctype", "reference_docname", doctype, keys)
    answer = {}
    for name in names:
        key = str(name)
        answer[name] = dict(
            zip(
                COUNT_KEYS,
                (emails.get(key, 0), comments.get(key, 0), tasks.get(key, 0), notes.get(key, 0)),
                strict=True,
            )
        )
    return answer


@register()
def check_this_provider_is_named(app_configs, **kwargs):
    """With ACTIVITIES installed, a setting naming anything else answers zeros or another
    module's counts on every kanban card."""
    path = getattr(settings, "KANBAN_COUNTS_PROVIDER", "") or ""
    if path == __name__:
        return []
    return [
        Error(
            f"KANBAN_COUNTS_PROVIDER is {path!r}, not {__name__!r}: kanban cards would not "
            "count their emails, comments, tasks and notes",
            hint=f"Set KANBAN_COUNTS_PROVIDER = {__name__!r}.",
            id="activities.E001",
        )
    ]
