"""Write SALES' default rows: 7 lead statuses, 7 deal statuses, 14 lead sources and 9 lost
reasons (specs/SALES.md §4; `temp\\drafts\\5_lists.md` §E; old `crm_app/setup.py:418-497`).

The lists are the data constants in `sales.reference_rows`; the writing code is frozen here,
on the historical models, `create` with every column, as `sla/0002`. An existing row is left
alone.
"""

from datetime import timedelta

from django.db import migrations
from django.utils import timezone

from sales.reference_rows import DEAL_STATUSES, LEAD_SOURCES, LEAD_STATUSES, LOST_REASONS

STANDARD = {
    "owner_id": "Administrator",
    "modified_by_id": "Administrator",
    "idx": 0,
    "docstatus": 0,
    "_assign": [],
    "_liked_by": [],
    "_comments": [],
    "_user_tags": "",
}


def write_reference_rows(apps, schema_editor):
    now = timezone.now()
    offset = 0

    def write(model_name, name, **values):
        nonlocal offset
        model = apps.get_model("sales", model_name)
        if model._default_manager.filter(pk=name).exists():
            return
        stamp = now + timedelta(microseconds=offset)
        offset += 1
        model._default_manager.create(name=name, creation=stamp, modified=stamp, **STANDARD, **values)

    for status, spec in LEAD_STATUSES.items():
        write(
            "CRMLeadStatus", status, lead_status=status,
            color=spec["color"], type=spec["type"], position=spec["position"],
        )
    for status, spec in DEAL_STATUSES.items():
        write(
            "CRMDealStatus", status, deal_status=status, color=spec["color"], type=spec["type"],
            probability=spec["probability"], position=spec["position"],
        )
    for source in LEAD_SOURCES:
        write("CRMLeadSource", source, source_name=source, details="")
    for reason, description in LOST_REASONS:
        write("CRMLostReason", reason, lost_reason=reason, description=description)


class Migration(migrations.Migration):
    dependencies = [
        ("sales", "0001_initial"),
        ("accounts", "0002_seed_roles_and_users"),
    ]

    operations = [
        migrations.RunPython(write_reference_rows, migrations.RunPython.noop),
    ]
