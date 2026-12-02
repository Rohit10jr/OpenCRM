# Written by hand for ACTIVITIES act-3 (no makemigrations run on this machine); check with
# `makemigrations --check --dry-run` before committing.

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('activities', '0004_fcrmnote'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name='CRMCallLog',
            fields=[
                ('name', models.CharField(editable=False, max_length=140, primary_key=True, serialize=False)),
                ('creation', models.DateTimeField(blank=True, editable=False, null=True)),
                ('modified', models.DateTimeField(blank=True, db_index=True, editable=False, null=True)),
                ('idx', models.IntegerField(default=0)),
                ('docstatus', models.SmallIntegerField(default=0)),
                ('_assign', models.JSONField(blank=True, db_column='_assign', default=list)),
                ('_liked_by', models.JSONField(blank=True, db_column='_liked_by', default=list)),
                ('_comments', models.JSONField(blank=True, db_column='_comments', default=list)),
                ('_user_tags', models.CharField(blank=True, db_column='_user_tags', default='', max_length=500)),
                ('id', models.CharField(blank=True, default='', max_length=140)),
                ('status', models.CharField(choices=[('Initiated', 'Initiated'), ('Ringing', 'Ringing'), ('In Progress', 'In Progress'), ('Completed', 'Completed'), ('Failed', 'Failed'), ('Busy', 'Busy'), ('No Answer', 'No Answer'), ('Queued', 'Queued'), ('Canceled', 'Canceled')], max_length=20)),
                ('type', models.CharField(choices=[('Incoming', 'Incoming'), ('Outgoing', 'Outgoing')], max_length=20)),
                ('medium', models.CharField(blank=True, default='', max_length=140)),
                ('telephony_medium', models.CharField(blank=True, choices=[('', ''), ('Manual', 'Manual'), ('Twilio', 'Twilio'), ('Exotel', 'Exotel')], default='', max_length=20)),
                ('start_time', models.DateTimeField(blank=True, null=True)),
                ('end_time', models.DateTimeField(blank=True, null=True)),
                ('duration', models.IntegerField(blank=True, null=True)),
                ('recording_url', models.TextField(blank=True, default='')),
                ('reference_doctype', models.CharField(blank=True, db_index=True, default='CRM Lead', max_length=140)),
                ('reference_docname', models.CharField(blank=True, db_index=True, default='', max_length=140)),
                ('from', models.CharField(max_length=140)),
                ('to', models.CharField(max_length=140)),
                ('caller', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='placed_calls', to=settings.AUTH_USER_MODEL)),
                ('modified_by', models.ForeignKey(blank=True, db_column='modified_by', editable=False, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='+', to=settings.AUTH_USER_MODEL)),
                ('note', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to='activities.fcrmnote')),
                ('owner', models.ForeignKey(blank=True, db_column='owner', editable=False, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='+', to=settings.AUTH_USER_MODEL)),
                ('receiver', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='received_calls', to=settings.AUTH_USER_MODEL)),
            ],
            options={
                'ordering': ['-creation'],
                'abstract': False,
                'indexes': [models.Index(fields=['reference_doctype', 'reference_docname'], name='call_log_reference_idx')],
            },
        ),
    ]
