"""ASGI entry point for Django HTTP and the realtime WebSocket.

With `ENABLE_REALTIME` off this is the plain HTTP application, so a WebSocket connect is
refused by the server; the client already treats that as "no realtime"
(old `backend/config/asgi.py`).
"""

import os

from django.core.asgi import get_asgi_application

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.local")

# Before anything that imports models or the routing module.
django_asgi_app = get_asgi_application()


def _build_application():
    from django.conf import settings

    if not getattr(settings, "ENABLE_REALTIME", True):
        return django_asgi_app

    from channels.routing import ProtocolTypeRouter, URLRouter

    from config.routing import websocket_urlpatterns

    return ProtocolTypeRouter(
        {
            "http": django_asgi_app,
            # No session-cookie middleware: the consumer authenticates from the JWT.
            "websocket": URLRouter(websocket_urlpatterns),
        }
    )


application = _build_application()
