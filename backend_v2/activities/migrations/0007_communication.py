import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('activities', '0006_comment'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name='Communication',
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
                ('subject', models.TextField(blank=True, default='')),
                ('content', models.TextField(blank=True, default='')),
                ('communication_type', models.CharField(db_index=True, default='Communication', max_length=50)),
                ('communication_medium', models.CharField(blank=True, default='', max_length=50)),
                ('sent_or_received', models.CharField(blank=True, default='', max_length=50)),
                ('sender', models.CharField(blank=True, default='', max_length=140)),
                ('sender_full_name', models.CharField(blank=True, default='', max_length=280)),
                ('recipients', models.TextField(blank=True, default='')),
                ('cc', models.TextField(blank=True, default='')),
                ('bcc', models.TextField(blank=True, default='')),
                ('reference_doctype', models.CharField(blank=True, db_index=True, default='', max_length=140)),
                ('reference_name', models.CharField(blank=True, db_index=True, default='', max_length=140)),
                ('status', models.CharField(blank=True, default='Linked', max_length=50)),
                ('read_by_recipient', models.BooleanField(default=False)),
                ('seen', models.BooleanField(default=False)),
                ('has_attachment', models.BooleanField(default=False)),
                ('communication_date', models.DateTimeField(blank=True, null=True)),
                ('message_id', models.CharField(blank=True, db_index=True, default='', max_length=280)),
                ('in_reply_to', models.CharField(blank=True, db_index=True, default='', max_length=140)),
                ('email_account', models.CharField(blank=True, default='', max_length=140)),
                ('modified_by', models.ForeignKey(blank=True, db_column='modified_by', editable=False, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='+', to=settings.AUTH_USER_MODEL)),
                ('owner', models.ForeignKey(blank=True, db_column='owner', editable=False, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='+', to=settings.AUTH_USER_MODEL)),
            ],
            options={
                'ordering': ['-creation'],
                'abstract': False,
                'indexes': [models.Index(fields=['reference_doctype', 'reference_name'], name='communication_reference_idx')],
            },
        ),
    ]
