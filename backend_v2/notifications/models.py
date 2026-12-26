"""CRM Notification (specs/NOTIFICATIONS.md section 5; old `crm_app/models/metadata.py:164-222`)."""

from django.db import models, transaction

from accounts.models import User
from core import realtime
from core.models import BaseDocument
from core.naming import Hash

NOTIFICATION_TYPE_CHOICES = [(c, c) for c in ("Mention", "Task", "Assignment", "WhatsApp")]


class CRMNotification(BaseDocument):
    """One notification in a user's bell.

    Both User links are PROTECT, so a user named in a notification, as recipient or
    sender, cannot be deleted while it exists, as upstream (PE-45); the old model cascades.
    `comment` is the Comment that raised it (ACTIVITIES act-4), cleared when the comment is
    deleted, as the old model (`crm_app/models/metadata.py:187-193`).
    """

    DOCTYPE = "CRM Notification"
    NAME_STRATEGY = Hash()
    DYNAMIC_LINK_FIELDS = (
        ("reference_doctype", "reference_name"),
        ("notification_type_doctype", "notification_type_doc"),
    )

    type = models.CharField(max_length=20, choices=NOTIFICATION_TYPE_CHOICES)
    from_user = models.ForeignKey(
        User,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="sent_notifications",
    )
    to_user = models.ForeignKey(
        User,
        on_delete=models.PROTECT,
        related_name="notifications",
        db_index=True,
    )
    read = models.BooleanField(default=False)
    comment = models.ForeignKey(
        "activities.Comment",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="+",
    )
    message = models.TextField(blank=True, default="")
    notification_text = models.TextField(blank=True, default="")
    reference_doctype = models.CharField(max_length=140, blank=True, default="")
    reference_name = models.CharField(max_length=140, blank=True, default="")
    notification_type_doctype = models.CharField(max_length=140, blank=True, default="")
    notification_type_doc = models.CharField(max_length=140, blank=True, default="")

    class Meta(BaseDocument.Meta):
        ordering = ["-creation"]

    def save(self, *args, user, **kwargs):
        result = super().save(*args, user=user, **kwargs)
        self.on_update()
        return result

    def on_update(self) -> None:
        """`crm_notification.py:30-32`: tell the recipient's open tabs to reload the bell.

        When the surrounding transaction commits (PE-47, the owner's decision of 30 Nov
        2026, DECISIONS 77), as upstream's current code does (`after_commit=True`, commit
        `328f20ef7`): an event is never sent for a write that rolled back, nor before the
        row can be read. Outside a transaction `on_commit` runs at once. The publish never
        raises (`core.realtime`)."""
        if self.to_user_id:
            to_user = self.to_user_id
            transaction.on_commit(lambda: realtime.publish("crm_notification", user=to_user))

    @staticmethod
    def linked_document_title(instance) -> str:
        """The linked-documents dialog's title (old `api/doc.py:467-468`)."""
        return instance.message or str(instance.pk)

    @staticmethod
    def clear_linked_document_reference(instance) -> None:
        """Blank the reference; the notification-type pair only when it names the same
        doctype (old `api/doc.py:530-534`, upstream `crm/api/doc.py:721-749`)."""
        updates = {"reference_doctype": "", "reference_name": ""}
        if instance.notification_type_doctype == instance.reference_doctype:
            updates.update({"notification_type_doctype": "", "notification_type_doc": ""})
        CRMNotification._default_manager.filter(pk=instance.pk).update(**updates)
