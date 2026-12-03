"""Shared actions that document resources opt in to explicitly."""

from core.mixins.bulk_delete import BulkDeleteMixin
from core.mixins.bulk_update import BulkUpdateMixin
from core.mixins.comment import AddCommentMixin
from core.mixins.delete_attachment import DeleteAttachmentMixin
from core.mixins.export import ListExportMixin
from core.mixins.like import ToggleLikeMixin
from core.mixins.linked import LinkedDocumentsMixin
from core.mixins.rename import RenameMixin
from core.mixins.search import LinkSearchMixin
from core.mixins.send_email import SendEmailMixin
from core.mixins.timeline import TimelineMixin
from core.mixins.upload import UploadMixin

__all__ = (
    "AddCommentMixin",
    "BulkDeleteMixin",
    "BulkUpdateMixin",
    "DeleteAttachmentMixin",
    "LinkedDocumentsMixin",
    "LinkSearchMixin",
    "ListExportMixin",
    "RenameMixin",
    "SendEmailMixin",
    "TimelineMixin",
    "ToggleLikeMixin",
    "UploadMixin",
)
