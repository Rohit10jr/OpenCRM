# CRM Notification's `comment` was a nullable plain name until Comment existed
# (specs/NOTIFICATIONS.md §8 decision 1); 0003 makes it the Comment foreign key, SET_NULL, as
# the old model (`backend/crm_app/models/metadata.py:187-193`).
#
# This is the data step before it (CLAUDE.md rule 17: historical models only, the writing
# logic here, no live import): a value naming no Comment row would fail the new constraint.
# Comment's table is created by activities 0006, so every non-null value names nothing (no v2
# code writes the column before act-8's `add_comment`); each is cleared, which is what
# SET_NULL would have done to it. Reversing leaves the values cleared. Kept apart from the
# AlterField so the update and the ALTER TABLE never share a transaction on Postgres
# ("pending trigger events").

from django.db import migrations


def clear_dangling_comment_names(apps, schema_editor):
    CRMNotification = apps.get_model("notifications", "CRMNotification")
    Comment = apps.get_model("activities", "Comment")
    existing = Comment._default_manager.values("pk")
    (
        CRMNotification._default_manager.exclude(comment__isnull=True)
        .exclude(comment__in=existing)
        .update(comment=None)
    )


class Migration(migrations.Migration):

    dependencies = [
        ('notifications', '0001_initial'),
        ('activities', '0006_comment'),
    ]

    operations = [
        migrations.RunPython(clear_dangling_comment_names, migrations.RunPython.noop),
    ]
