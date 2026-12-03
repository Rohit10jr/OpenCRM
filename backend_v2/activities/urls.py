"""ACTIVITIES' routes (specs/ACTIVITIES.md §5)."""

from django.urls import re_path

from core.routers import DocumentRouter

from .views import (
    ContactByNumberView,
    CRMCallLogViewSet,
    CRMTaskViewSet,
    CommentViewSet,
    FCRMNoteViewSet,
    RecordByNumberView,
)

router = DocumentRouter()
router.register("tasks", CRMTaskViewSet, basename="task")
router.register("notes", FCRMNoteViewSet, basename="note")
router.register("call-logs", CRMCallLogViewSet, basename="call-log")
router.register("comments", CommentViewSet, basename="comment")
urlpatterns = [
    re_path(r"^telephony/contact-by-number/?$", ContactByNumberView.as_view(), name="telephony-contact-by-number"),
    re_path(r"^telephony/record-by-number/?$", RecordByNumberView.as_view(), name="telephony-record-by-number"),
    *router.urls,
]
