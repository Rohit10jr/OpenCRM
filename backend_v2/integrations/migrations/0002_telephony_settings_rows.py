"""Write the CRM Twilio Settings and CRM Exotel Settings rows, blank and off.

The settings resources read and change one row and never create it (PE-1), and upstream's
settings documents always exist, so the two rows are written here as Administrator. A row
that exists is left alone.
"""

from django.db import migrations
from django.utils import timezone

ROWS = (
    ("CRMTwilioSettings", "CRM Twilio Settings"),
    ("CRMExotelSettings", "CRM Exotel Settings"),
)


def write_rows(apps, schema_editor):
    now = timezone.now()
    for model_name, name in ROWS:
        model = apps.get_model("integrations", model_name)
        if not model.objects.filter(pk=name).exists():
            model.objects.create(
                name=name,
                owner_id="Administrator",
                modified_by_id="Administrator",
                creation=now,
                modified=now,
            )


class Migration(migrations.Migration):
    dependencies = [
        ("integrations", "0001_initial"),
        ("accounts", "0002_seed_roles_and_users"),
    ]

    operations = [migrations.RunPython(write_rows, migrations.RunPython.noop)]
