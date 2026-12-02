# TARGET: backend_v2/activities/migrations/0006_comment.py
# Hand-written (makemigrations not run, per the brief): after copying, run
# `python manage.py makemigrations activities --check --dry-run` and expect "No changes".
# The field list follows `Comment` in snippets.md §1 and the shape of 0004_fcrmnote.py.

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('activities', '0005_crmcalllog'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name='Comment',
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
                ('comment_type', models.CharField(db_index=True, default='Comment', max_length=50)),
                ('comment_email', models.CharField(blank=True, default='', max_length=140)),
                ('comment_by', models.CharField(blank=True, default='', max_length=280)),
                ('subject', models.TextField(blank=True, default='')),
                ('content', models.TextField(blank=True, default='')),
                ('reference_doctype', models.CharField(blank=True, db_index=True, default='', max_length=140)),
                ('reference_name', models.CharField(blank=True, db_index=True, default='', max_length=140)),
                ('published', models.BooleanField(default=False)),
                ('modified_by', models.ForeignKey(blank=True, db_column='modified_by', editable=False, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='+', to=settings.AUTH_USER_MODEL)),
                ('owner', models.ForeignKey(blank=True, db_column='owner', editable=False, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='+', to=settings.AUTH_USER_MODEL)),
            ],
            options={
                'ordering': ['-creation'],
                'abstract': False,
                'indexes': [models.Index(fields=['reference_doctype', 'reference_name'], name='comment_reference_idx')],
            },
        ),
    ]
