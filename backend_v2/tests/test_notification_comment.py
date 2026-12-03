"""A notification's `comment` is the Comment foreign key (specs/NOTIFICATIONS.md §7, §8
decision 1; specs/ACTIVITIES.md §12, act-4).


New, no old test: the old model always had the foreign key (`backend/crm_app/models/
metadata.py:187-193`, SET_NULL), so `backend/` never tested the change. What changes in v2:
the column holds a Comment's name, a deleted comment clears it and the notification stays,
`mark_as_read`'s `comment = doc` half matches it (`crm/api/notifications.py:52-64`), and the
resource still answers the name.
"""

from urllib.parse import quote

import pytest

from activities.models import Comment
from notifications.models import CRMNotification

pytestmark = pytest.mark.django_db

MARK = "/api/v1/notifications/mark-as-read/"
NOTIFICATIONS = "/api/v1/notifications/"


def _comment(administrator, content="hey @alice"):
    comment = Comment(comment_type="Comment", content=content)
    comment.save(user=administrator)
    return comment


def _notification(to_user, comment, saved_by):
    notification = CRMNotification(
        type="Mention", from_user=saved_by, to_user=to_user, message="mentioned", comment=comment,
        notification_type_doctype="CRM Lead", notification_type_doc="CRM-LEAD-0001",
    )
    notification.save(user=saved_by)
    return notification


def test_a_notifications_comment_is_the_comment_row(alice, administrator):
    comment = _comment(administrator)
    notification = _notification(alice, comment, administrator)
    notification.refresh_from_db()
    assert notification.comment_id == comment.pk
    assert CRMNotification._meta.get_field("comment").related_model is Comment


def test_deleting_the_comment_clears_the_notifications_comment(alice, administrator):
    """SET_NULL, as the old model: the notification stays in the bell."""
    comment = _comment(administrator)
    notification = _notification(alice, comment, administrator)
    comment.delete()
    notification.refresh_from_db()
    assert notification.comment_id is None


def test_mark_as_read_by_comment_follows_the_foreign_key(api_as, alice, administrator):
    comment = _comment(administrator)
    by_comment = _notification(alice, comment, administrator)
    other = _notification(alice, None, administrator)
    response = api_as(alice).post(MARK, {"doc": comment.pk}, format="json")
    assert response.status_code == 200 and response.json() == {"message": None}
    read = {row.pk: row.read for row in CRMNotification.objects.all()}
    assert read == {by_comment.pk: True, other.pk: False}


def test_the_resource_answers_the_comments_name(api_as, administrator, alice):
    comment = _comment(administrator)
    notification = _notification(alice, comment, administrator)
    response = api_as(alice).get(f"{NOTIFICATIONS}{quote(notification.pk)}/")
    assert response.status_code == 200, response.content[:300]
    assert response.json()["message"]["comment"] == comment.pk
