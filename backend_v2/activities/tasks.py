"""ACTIVITIES' queued work."""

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


BEAT_SCHEDULE = {}
