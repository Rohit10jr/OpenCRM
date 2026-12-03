"""Shared actions that document resources opt in to explicitly."""

from core.mixins.bulk_delete import BulkDeleteMixin
from core.mixins.bulk_update import BulkUpdateMixin
from core.mixins.delete_attachment import DeleteAttachmentMixin
from core.mixins.export import ListExportMixin
from core.mixins.linked import LinkedDocumentsMixin
from core.mixins.rename import RenameMixin
from core.mixins.search import LinkSearchMixin
from core.mixins.upload import UploadMixin

__all__ = (
    "BulkDeleteMixin",
    "BulkUpdateMixin",
    "DeleteAttachmentMixin",
    "LinkedDocumentsMixin",
    "LinkSearchMixin",
    "ListExportMixin",
    "RenameMixin",
    "UploadMixin",
)
