"""Every served document resource takes an upload (specs/ACTIVITIES.md §5, act-6).

The old `upload_file` took any doctype as data; v2 serves `<resource>/upload/` on every
document resource instead (S24, A-155), by opt-in (`core.mixins.UploadMixin`), so the route
is written in each ViewSet's bases and listed in its PORT_MAP row. This guard turns a
resource that forgets the opt-in into a failure. Settings resources (`SingletonViewSet`)
serve no POST and are left out, and one that opts in fails the guard (Codex R-61); `files/`
opts in with `upload_attaches = False` (a file attached to nothing).

`delete-attachment/` (act-7, the old `delete_attachment`) goes with it: every resource that
takes an upload also opts in to `core.mixins.DeleteAttachmentMixin`, and no other; and to
`core.mixins.AssignedUsersMixin` (act-10, the old `get_assigned_users`), and no other.
"""

from core.mixins import AssignedUsersMixin, DeleteAttachmentMixin, UploadMixin
from core.views import SingletonViewSet
from tests.guards.test_resource_access import _resource_viewsets


def test_every_production_document_resource_serves_upload():
    missing = sorted(
        viewset.__name__
        for viewset in _resource_viewsets(("config.urls",))
        if not issubclass(viewset, SingletonViewSet) and not issubclass(viewset, UploadMixin)
    )
    assert not missing, f"Document resources without UploadMixin (spec §5): {missing}"


def test_only_the_file_resource_uploads_without_attaching():
    detached = sorted(
        viewset.__name__
        for viewset in _resource_viewsets(("config.urls",))
        if issubclass(viewset, UploadMixin) and not viewset.upload_attaches
    )
    assert detached == ["FileViewSet"]


def _uploading_settings_resources(viewsets):
    return sorted(
        viewset.__name__
        for viewset in viewsets
        if issubclass(viewset, SingletonViewSet) and issubclass(viewset, UploadMixin)
    )


def test_no_settings_resource_uploads():
    assert _uploading_settings_resources(_resource_viewsets(("config.urls",))) == []


def test_the_guard_catches_a_settings_resource_that_uploads():
    class UploadingSettings(UploadMixin, SingletonViewSet):
        pass

    assert _uploading_settings_resources([UploadingSettings]) == ["UploadingSettings"]


def test_every_resource_that_uploads_deletes_attachments_and_no_other():
    viewsets = [v for v in _resource_viewsets(("config.urls",)) if not issubclass(v, SingletonViewSet)]
    uploads = {v.__name__ for v in viewsets if issubclass(v, UploadMixin)}
    deletes = {v.__name__ for v in viewsets if issubclass(v, DeleteAttachmentMixin)}
    assert uploads == deletes, (
        f"UploadMixin without DeleteAttachmentMixin: {sorted(uploads - deletes)}; "
        f"the reverse: {sorted(deletes - uploads)}"
    )


def test_every_resource_that_uploads_answers_its_assignees_and_no_other():
    viewsets = [v for v in _resource_viewsets(("config.urls",)) if not issubclass(v, SingletonViewSet)]
    uploads = {v.__name__ for v in viewsets if issubclass(v, UploadMixin)}
    assigned = {v.__name__ for v in viewsets if issubclass(v, AssignedUsersMixin)}
    assert uploads == assigned, (
        f"UploadMixin without AssignedUsersMixin: {sorted(uploads - assigned)}; "
        f"the reverse: {sorted(assigned - uploads)}"
    )
