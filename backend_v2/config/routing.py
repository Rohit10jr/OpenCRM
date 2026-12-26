"""The WebSocket route (specs/NOTIFICATIONS.md section 5; old `backend/config/routing.py`).

Apart from `config/urls.py` because the two halves of `config/asgi.py` read them, and a
Channels route is not a Django view.
"""

from django.urls import path

from notifications.consumers import RealtimeConsumer

websocket_urlpatterns = [
    # One endpoint. Upstream's socket.io namespace was the site name; there is one site.
    path("ws/realtime", RealtimeConsumer.as_asgi()),
]
