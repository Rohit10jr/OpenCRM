"""The call recordings' address, outside `/api/v1/` (PE-82; specs/INTEGRATIONS.md §5): the
players are audio elements, which carry the cookie kept for `/private/files` and no header.
`config/urls.py` includes this module before `activities.file_urls`, whose private-file route
would match it too.
"""

from django.urls import re_path

from .views import CallRecordingView

urlpatterns = [
    re_path(
        r"^private/files/call-recordings/(?P<name>.+?)/?$", CallRecordingView.as_view(),
        name="call-recording",
    ),
]
