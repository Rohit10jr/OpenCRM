"""ACTIVITIES' queued work."""

import smtplib

from celery import shared_task
from django.utils import timezone


@shared_task(name="activities.update_modified_background")
def update_modified_background(doctype: str, docname: str) -> bool:
    """Raise a lead or deal a comment was added to (old `crm_app/tasks.py:198-216`;
    `crm/utils/__init__.py:252-253`): a bare update of `modified`, never `modified_by`, so
    the worker rewrites no authorship. The default list sort is `modified desc`."""
    from core.doctypes import model_for_doctype

    model = model_for_doctype(doctype)
    if model is None:
        return False
    return bool(model._default_manager.filter(pk=docname).update(modified=timezone.now()))


@shared_task(
    name="activities.send_communication_email",
    # The transport failing, and nothing else: a bug in the message builder is not retried
    # (old `crm_app/tasks.py:286-295`).
    autoretry_for=(smtplib.SMTPException, OSError),
    retry_backoff=True,
    retry_jitter=True,
    max_retries=3,
)
def send_communication_email(communication_name: str, copy_to: str | None = None) -> bool:
    """The queued half of the old `email.make` (`crm_app/tasks.py:296-318`): Celery is the
    Email Queue. Takes the Communication's name and re-reads the row, so the worker sends what
    is stored; idempotent through the claim in `activities.mail.send_communication`. `copy_to`
    is the "send me a copy" address, resolved at request time."""
    from activities.mail import send_communication

    return send_communication(communication_name, copy_to=copy_to or None)


@shared_task(name="activities.apply_assignment_rules")
def apply_assignment_rules(doctype: str, name: str, user: str | None = None):
    """The queued half of the old `bulk_apply` (`crm_app/assignment_rules.py:466-469`, the old
    `crm.assignment_rule.apply`): the enabled rules applied to one document as the user who
    asked (S16), who must still be able to read it when the job runs
    (`activities.engine.apply_queued`)."""
    from activities.engine import apply_queued

    return apply_queued(doctype, name, user)


BEAT_SCHEDULE = {}
