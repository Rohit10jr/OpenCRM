"""The CRM Notification resource (specs/NOTIFICATIONS.md sections 4-5)."""

from django.db.models import Q
from rest_framework.decorators import action
from rest_framework.response import Response

from accounts.roles import ADMINISTRATOR, ROLE_SYSTEM_MANAGER
from core.access import Access
from core.inputs import build_payload
from core.mixins import AssignedUsersMixin, DeleteAttachmentMixin, RenameMixin, UploadMixin
from core.renderers import Envelope
from core.views import DocumentViewSet

from . import services
from .serializers import CRMNotificationSerializer


def _sees_every_notification(user) -> bool:
    return user.name == ADMINISTRATOR or user.has_role(ROLE_SYSTEM_MANAGER)


class CRMNotificationViewSet(UploadMixin, DeleteAttachmentMixin, AssignedUsersMixin, RenameMixin, DocumentViewSet):
    """A notification is its recipient's; Administrator and System Manager work on every
    one (old `crm_app/permissions/notification.py`, upstream `crm_notification.py:35-58`).

    `reference_fields` re-runs the write rule on the readdressed row, so a recipient
    cannot move a notification into another user's bell (PE-44)."""

    access = Access.ruled()
    serializer_class = CRMNotificationSerializer
    readable_fields = CRMNotificationSerializer.Meta.fields
    filterable_fields = CRMNotificationSerializer.Meta.fields
    sortable_fields = CRMNotificationSerializer.Meta.fields
    searchable_fields = ()
    reference_fields = ("to_user",)

    @staticmethod
    def list_rule(user):
        if _sees_every_notification(user):
            return None
        return Q(to_user=user.name)

    @staticmethod
    def has_object_rule(user, document, ptype):
        if _sees_every_notification(user):
            return True
        # Nobody else creates one: the opposite of the org-hierarchy rule.
        if ptype == "create":
            return False
        # Upstream allows a blank recipient; no saved row has one (`to_user` is not
        # null), and refusing keeps the record rule in line with the list rule.
        if not document.to_user_id:
            return False
        return document.to_user_id == user.name

    @action(detail=False, methods=("get",), url_path="inbox")
    def inbox(self, request):
        """`crm.api.notifications.get_notifications`: the caller's own bell."""
        return Response(Envelope(services.get_notifications(self.get_queryset(), request.user), "message"))

    @action(detail=False, methods=("post",), url_path="mark-as-read")
    def mark_as_read(self, request):
        """`crm.api.notifications.mark_as_read`; `doc` narrows it to one thread."""
        doc = build_payload(request).get("doc")
        services.mark_as_read(self.get_queryset(), request.user, doc or None)
        return Response(Envelope(None, "message"))
