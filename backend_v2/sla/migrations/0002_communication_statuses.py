"""Write the two communication statuses, `Open` and `Replied` (specs/SLA.md §5; old
`crm_app/setup.py:87`, `:438-445`).

The list is the data constant `sla.reference_rows.COMMUNICATION_STATUSES`; the writing code
is frozen here, on the historical model, `create` with every column, as `contacts/0004`.
An existing row is left alone.
"""

from datetime import timedelta

from django.db import migrations
from django.utils import timezone

from sla.reference_rows import COMMUNICATION_STATUSES


def write_communication_statuses(apps, schema_editor):
    CRMCommunicationStatus = apps.get_model("sla", "CRMCommunicationStatus")
    existing = set(CRMCommunicationStatus._default_manager.values_list("pk", flat=True))
    now = timezone.now()
    for offset, value in enumerate(COMMUNICATION_STATUSES):
        if value in existing:
            continue
        stamp = now + timedelta(microseconds=offset)
        CRMCommunicationStatus._default_manager.create(
            name=value,
            status=value,
            owner_id="Administrator",
            modified_by_id="Administrator",
            creation=stamp,
            modified=stamp,
            idx=0,
            docstatus=0,
            _assign=[],
            _liked_by=[],
            _comments=[],
            _user_tags="",
        )


class Migration(migrations.Migration):
    dependencies = [
        ("sla", "0001_initial"),
        ("accounts", "0002_seed_roles_and_users"),
    ]

    operations = [
        migrations.RunPython(write_communication_statuses, migrations.RunPython.noop),
    ]
