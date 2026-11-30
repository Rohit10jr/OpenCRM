from core.routers import DocumentRouter

from notifications.views import CRMNotificationViewSet

router = DocumentRouter()
router.register("notifications", CRMNotificationViewSet, basename="notification")

urlpatterns = [
    *router.urls,
]
