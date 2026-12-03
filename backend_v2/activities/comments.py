"""A comment added from a lead's or deal's timeline (specs/ACTIVITIES.md §3.5, §3.7; act-8): the old
`crm.api.comment.add_comment` (`backend/crm_app/api/comment.py:24-197`). `core.mixins.AddCommentMixin`
finds the record and asks its resource's rule for **write** (404 "{doctype} {name} not found",
403 "No permission for {doctype} {name}", the old sentences), then calls `add_comment`.

- The Comment is saved as the caller: `comment_email` their name, `comment_by` their full
  name, else their name. Its save does the rest act-4 built (`activities/signals.py`): the
  parent's `_comments`, the queued `modified` bump, `docinfo_update`.
- Each File named in `attachments` is copied onto the Comment as a new row at the same URL
  (`:173-197`, upstream `crm/api/comment.py:93-126`); a name that is not a string or names no
  File is skipped. The copy's insert writes its `Attachment` comment on the Comment, as any
  attached File.
- **Mentions** (`:19-114`): each `<span data-type="mention" data-id="...">` in the content is
  a CRM Notification of type Mention to that user, never to the author, skipped when no such
  user exists, and not de-duplicated (the old port creates directly, where upstream's
  `notify_user` skips an identical row). Mention notifications come only from here, not from a
  Comment saved any other way (§3.5). As `backend/`, the notification's `comment` is not set;
  `notification_type_doc` names the comment.
"""

import re

from core.query import parse_json_param

#: `comment.py:24-28`: the editor's mention markup, by regex rather than an HTML parser (the
#: markup is generated, its shape fixed); either attribute order.
_MENTION_SPAN = re.compile(r"<span[^>]*data-type=[\"']mention[\"'][^>]*>", re.IGNORECASE)
_DATA_ID = re.compile(r"data-id=[\"']([^\"']+)[\"']", re.IGNORECASE)
_DATA_LABEL = re.compile(r"data-label=[\"']([^\"']*)[\"']", re.IGNORECASE)


def extract_mentions(html: str) -> list[dict]:
    """`comment.py:31-44`: `[{"full_name", "email"}, ...]`, in the order they appear."""
    if not html:
        return []
    mentions = []
    for span in _MENTION_SPAN.findall(html):
        email = _DATA_ID.search(span)
        if not email:
            continue
        label = _DATA_LABEL.search(span)
        mentions.append({"full_name": label.group(1) if label else "", "email": email.group(1)})
    return mentions


def _display_name(document, doctype_word: str) -> str:
    """`comment.py:78-83`: a lead's full name; a deal's organization, else its lead name."""
    if doctype_word == "lead":
        return getattr(document, "lead_name", "") or ""
    return getattr(document, "organization_id", None) or getattr(document, "lead_name", "") or ""


def notify_mentions(comment, document, *, user) -> None:
    """`comment.py:47-114`. The text is the old HTML, byte for byte: the frontend renders it."""
    from accounts.models import User
    from notifications.models import CRMNotification

    if not comment.content:
        return
    mentions = extract_mentions(comment.content)
    if not mentions:
        return

    doctype_word = comment.reference_doctype
    if doctype_word.startswith("CRM "):
        doctype_word = doctype_word[4:].lower()
    display = _display_name(document, doctype_word)
    owner_full_name = user.full_name or user.name
    notification_text = (
        '\n            <div class="mb-2 leading-5 text-ink-gray-5">\n'
        f'                <span class="font-medium text-ink-gray-9">{owner_full_name}</span>\n'
        f"                <span>mentioned you in {doctype_word}</span>\n"
        f'                <span class="font-medium text-ink-gray-9">{display}</span>\n'
        "            </div>\n        "
    )

    for mention in mentions:
        # `crm_notification.notify_user`: never notify yourself.
        if mention["email"] == user.name:
            continue
        if not User._default_manager.filter(pk=mention["email"]).exists():
            continue
        CRMNotification(
            from_user_id=user.name,
            to_user_id=mention["email"],
            type="Mention",
            message=comment.content,
            notification_text=notification_text,
            notification_type_doctype="Comment",
            notification_type_doc=str(comment.pk),
            reference_doctype=comment.reference_doctype,
            reference_name=str(comment.reference_name),
        ).save(user=user)


def _add_attachments(comment, attachments, *, user) -> None:
    """`comment.py:173-197`: a File name becomes a new File row on the Comment. The old port
    skips upstream's `{"fname", "fcontent"}` form (a rendered print, which nothing here
    produces)."""
    from activities.models import File

    for attachment in attachments:
        if not isinstance(attachment, str):
            continue
        source = File._default_manager.filter(pk=attachment).first()
        if source is None:
            continue
        File(
            file_url=source.file_url,
            file_name=source.file_name,
            is_private=source.is_private,
            attached_to_doctype="Comment",
            attached_to_name=str(comment.pk),
            folder="Home/Attachments",
        ).save(user=user)


def add_comment(doctype: str, name: str, document, *, content, attachments, user) -> dict:
    """`comment.py:117-170`, after the mixin's checks: the Comment, its attachments, the
    mentions; the answer is the Comment's data."""
    from activities.models import Comment
    from activities.serializers import CommentSerializer

    comment = Comment(
        comment_type="Comment",
        reference_doctype=doctype,
        reference_name=str(name),
        content=content,
        comment_email=user.name,
        comment_by=user.full_name or user.name,
    )
    comment.save(user=user)

    parsed = parse_json_param(attachments, []) or []
    if parsed:
        _add_attachments(comment, parsed, user=user)

    notify_mentions(comment, document, user=user)
    return CommentSerializer(comment, context={"user": user}).data
