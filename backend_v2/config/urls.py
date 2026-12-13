from django.contrib import admin
from django.urls import include, path, re_path
from django.views.defaults import page_not_found

from core.views import not_found

urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/v1/", include("core.urls")),
    path("api/v1/", include("accounts.urls")),
    path("api/v1/", include("configuration.urls")),
    # Before sales: `leads/<name>/whatsapp-messages/` and its neighbours are INTEGRATIONS', and
    # the lead and deal record routes take names with slashes.
    path("api/v1/", include("integrations.urls")),
    # Before contacts: `contacts/<name>/linked-deals/` is SALES' (it reads deals, which
    # `contacts` cannot import), and the contacts record route takes names with slashes.
    path("api/v1/", include("sales.urls")),
    path("api/v1/", include("contacts.urls")),
    path("api/v1/", include("sla.urls")),
    path("api/v1/", include("activities.urls")),
    path("api/v1/", include("notifications.urls")),
    path("api/v1/", include("dashboard.urls")),
    # The stored file URLs, outside `api/v1/` (activities/file_urls.py; spec §8 row 6).
    # The call recordings first: the private-file route would match their address too.
    path("", include("integrations.file_urls")),
    path("", include("activities.file_urls")),
    re_path(r"^.*$", not_found),
]


def handler404(request, exception):
    if request.path.startswith("/admin/"):
        return page_not_found(request, exception)
    return not_found(request)
