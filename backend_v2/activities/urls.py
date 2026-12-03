"""ACTIVITIES' routes (specs/ACTIVITIES.md §5)."""

from django.urls import re_path

from core.routers import DocumentRouter

from .views import (
    AssignmentRuleViewSet,
    ContactByNumberView,
    CRMCallLogViewSet,
    CRMTaskViewSet,
    CommentViewSet,
    CommunicationViewSet,
    EmailTemplateViewSet,
    FCRMNoteViewSet,
    FileViewSet,
    RecordByNumberView,
    TagViewSet,
)

router = DocumentRouter()
router.register("tasks", CRMTaskViewSet, basename="task")
router.register("notes", FCRMNoteViewSet, basename="note")
router.register("call-logs", CRMCallLogViewSet, basename="call-log")
router.register("comments", CommentViewSet, basename="comment")
router.register("communications", CommunicationViewSet, basename="communication")
router.register("files", FileViewSet, basename="file")
router.register("assignment-rules", AssignmentRuleViewSet, basename="assignment-rule")
router.register("email-templates", EmailTemplateViewSet, basename="email-template")
router.register("tags", TagViewSet, basename="tag")
urlpatterns = [
    re_path(r"^telephony/contact-by-number/?$", ContactByNumberView.as_view(), name="telephony-contact-by-number"),
    re_path(r"^telephony/record-by-number/?$", RecordByNumberView.as_view(), name="telephony-record-by-number"),
    *router.urls,
]
