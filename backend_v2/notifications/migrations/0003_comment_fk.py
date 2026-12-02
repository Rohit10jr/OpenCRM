# The AlterField renames the column `comment` to `comment_id` and adds the constraint.

import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('notifications', '0002_clear_dangling_comment_names'),
        ('activities', '0006_comment'),
    ]

    operations = [
        migrations.AlterField(
            model_name='crmnotification',
            name='comment',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='+', to='activities.comment'),
        ),
    ]
