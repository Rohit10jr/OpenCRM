"""The stored file URLs (specs/ACTIVITIES.md §5 routes, §8 row 6): outside `/api/v1/`, at the
paths `File.file_url` holds, so `config/urls.py` includes this module at the root, before
its catch-all. A module of its own because `activities/urls.py` is included under
`api/v1/`.
"""

from django.urls import re_path

from .file_views import private_file, public_file

urlpatterns = [
    re_path(r"^files/(?P<path>.+)$", public_file, name="public-file"),
    re_path(r"^private/files/(?P<path>.+)$", private_file, name="private-file"),
]
