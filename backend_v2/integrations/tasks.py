"""INTEGRATIONS' jobs (specs/INTEGRATIONS.md §3.4, §5), all on the `long` queue."""

from celery import shared_task
from celery.schedules import crontab

QUEUE_LONG = "long"


@shared_task(name="integrations.sync_leads")
def sync_leads(frequency: str) -> dict:
    """The scheduled Facebook lead sync, once per frequency a source may have."""
    from integrations.facebook import sync_due_sources

    return sync_due_sources(frequency)


@shared_task(name="integrations.sync_lead_source", queue=QUEUE_LONG)
def sync_lead_source(source: str, user_name: str) -> dict:
    """One source, for the manager who pressed "Sync Now"."""
    from integrations.facebook import sync_for_user

    return sync_for_user(source, user_name)


def _lead_sync(frequency: str, **when) -> dict:
    return {
        "task": "integrations.sync_leads",
        "schedule": crontab(**when),
        "args": (frequency,),
        "options": {"queue": QUEUE_LONG},
    }


#: Old `config/celery.py:57-85`.
BEAT_SCHEDULE = {
    "lead-sync-daily": _lead_sync("Daily", hour=0, minute=30),
    "lead-sync-hourly": _lead_sync("Hourly", minute=0),
    "lead-sync-monthly": _lead_sync("Monthly", hour=0, minute=45, day_of_month=1),
    "lead-sync-5-minutes": _lead_sync("Every 5 Minutes", minute="*/5"),
    "lead-sync-10-minutes": _lead_sync("Every 10 Minutes", minute="*/10"),
    "lead-sync-15-minutes": _lead_sync("Every 15 Minutes", minute="*/15"),
}
