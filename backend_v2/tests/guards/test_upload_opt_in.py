"""Every served document resource takes an upload (specs/ACTIVITIES.md §5, act-6).


The old `upload_file` took any doctype as data; v2 serves `<resource>/upload/` on every
document resource instead (S24, A-155), by opt-in (`core.mixins.UploadMixin`), so the route
is written in each ViewSet's bases and listed in its PORT_MAP row. This guard turns a
resource that forgets the opt-in into a failure. Settings resources (`SingletonViewSet`)
serve no POST and are left out; `files/` opts in with `upload_attaches = False` (a file
attached to nothing).
"""

from core.mixins import UploadMixin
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
