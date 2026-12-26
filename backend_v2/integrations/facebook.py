"""Facebook lead sync (specs/INTEGRATIONS.md §3.4, §5; old
`backend/crm_app/integrations/facebook/sync.py`; upstream
`crm/lead_syncing/doctype/lead_sync_source/facebook.py`)."""

from __future__ import annotations

import json
import logging
import traceback

from django.conf import settings
from django.db import IntegrityError, transaction
from django.utils import timezone
from psycopg.errors import UniqueViolation

from accounts.models import User
from accounts.roles import ADMINISTRATOR
from core.exceptions import PermissionError, ValidationError, throw
from core.query import by_name, parse_json_param
from core.roles import is_manager
from core.translate import _
from sales.models import CRMLead
from sales.serializers import CRMLeadSerializer

from . import graph
from .models import (
    FacebookLeadForm,
    FacebookLeadFormQuestion,
    FacebookPage,
    FailedLeadSyncLog,
    LeadSyncSource,
)

logger = logging.getLogger(__name__)

#: A default lead source (`sales/0002`).
LEAD_SOURCE = "Facebook"


def sync_enabled() -> bool:
    return settings.ENABLE_FACEBOOK_LEAD_SYNC


# -- the pages and forms a token can see (PE-77) ----------------------------------------------


def find_pages(token: str) -> list[dict]:
    """What Facebook says of the token: its pages, each with its forms and the account they are
    reached through. Only asks; stores nothing. The account's two refusals are upstream's; any
    later request that fails is raised as it is."""
    try:
        account = graph.get("me", token)
    except Exception:
        throw(_("Please check your access token"))
    if not account.get("id"):
        throw(_("Invalid access token provided for Facebook."))

    pages, _complete = graph.get_all("me/accounts", token)
    for page in pages:
        page["account_id"] = str(account["id"])
        page["forms"], _complete = graph.get_all(
            f"{page['id']}/leadgen_forms", page.get("access_token") or "", fields="id,name,questions"
        )
    return pages


@transaction.atomic
def store_pages(pages: list[dict], *, user) -> None:
    """The pages and forms not stored yet; one that is stays as it is, its mapping included. A
    new form's questions are each mapped to no field: that is the manager's choice."""
    for page in pages:
        page_id = str(page["id"])
        if not FacebookPage.objects.filter(pk=page_id).exists():
            FacebookPage(
                id=page_id,
                page_name=page.get("name") or "",
                category=page.get("category") or "",
                account_id=page["account_id"],
                access_token=page.get("access_token") or "",
            ).save(user=user)
        for form in page["forms"]:
            _store_form(form, page_id, user=user)


def _store_form(form: dict, page_id: str, *, user) -> None:
    form_id = str(form["id"])
    if FacebookLeadForm.objects.filter(pk=form_id).exists():
        return
    row = FacebookLeadForm(id=form_id, form_name=form.get("name") or "", page_id=page_id)
    row.save(user=user)
    for idx, question in enumerate(form.get("questions") or [], start=1):
        FacebookLeadFormQuestion(
            parent_form=row,
            idx=idx,
            label=question.get("label") or "",
            key=question.get("key") or "",
            type=question.get("type") or "",
            id=str(question.get("id") or ""),
        ).save(user=user)


# -- one lead (PE-73, PE-84) -------------------------------------------------------------------


class DuplicateLeadError(ValidationError):
    """This form's lead is in the CRM already. No sentence of its own, as upstream."""


def question_mapping(form_id: str) -> dict[str, str]:
    """Question key to lead field; a question mapped to none is dropped."""
    rows = FacebookLeadFormQuestion.objects.filter(parent_form=form_id)
    return {key: field for key, field in rows.values_list("key", "mapped_to_crm_field") if key and field}


def create_lead(lead: dict, form_id: str, *, user):
    """The CRM lead behind one of Facebook's, written through its serializer, so an answer
    mapped to a link names its record. `source` is always Facebook; the owner is the one a
    question names, else Administrator (UPSTREAM_BUGS #29): a lead with none is the managers'
    alone to see. Raises `DuplicateLeadError`, or whatever refused the lead."""
    mapping = question_mapping(form_id)
    answers = {
        mapping[item["name"]]: (item.get("values") or [""])[0]
        for item in lead.get("field_data") or []
        if item.get("name") in mapping
    }
    values = {
        **answers,
        "lead_owner": answers.get("lead_owner") or ADMINISTRATOR,
        "source": LEAD_SOURCE,
        "facebook_lead_id": str(lead.get("id") or ""),
        "facebook_form_id": form_id,
    }
    if _in_crm(values, {field: values[field] for field in answers}):
        raise DuplicateLeadError

    serializer = CRMLeadSerializer(data=values, context={"user": user})
    serializer.is_valid(raise_exception=True)
    try:
        with transaction.atomic():
            return serializer.save(user=user)
    except IntegrityError as error:
        # PE-73: the form and lead id are unique in the database too, whichever worker is first.
        if isinstance(error.__cause__, UniqueViolation):
            raise DuplicateLeadError from error
        raise


def _in_crm(values: dict, answered: dict) -> bool:
    """Whether this form already gave this lead: Facebook's own id, or the same answers. Only the
    answers given count (UPSTREAM_BUGS #30), and only on this form: the same person on another
    form is another lead. With no question mapped, the form alone decides; with no form, there is
    nothing to compare."""
    if not values["facebook_form_id"]:
        return False
    given = CRMLead.objects.filter(facebook_form_id=values["facebook_form_id"])
    lead_id = values["facebook_lead_id"]
    if lead_id and given.filter(facebook_lead_id=lead_id).exists():
        return True
    return given.filter(**answered).exists()


# -- one source --------------------------------------------------------------------------------


def require_form(source: LeadSyncSource) -> str:
    if not source.facebook_lead_form_id:
        throw(_("Please select a lead gen form before syncing!"))
    return source.facebook_lead_form_id


def sync_source(source: LeadSyncSource, *, user) -> dict:
    """Every lead on the source's form since the last sync. A lead that is refused is logged and
    the next one read; a request that is refused raises, with nothing written.

    `last_synced_at` becomes the time just before the request, so a lead sent while this runs
    is the next sync's (PE-97). It moves only when every page was read (PE-96)."""
    if source.type != "Facebook":
        return {"skipped": f"unsupported source type {source.type}"}
    form_id = require_form(source)
    token = source.get_password("access_token")
    if not token:
        return {"skipped": "no access token"}

    params = {"fields": "id,created_time,field_data"}
    if source.last_synced_at:
        since = int(source.last_synced_at.timestamp())
        params["filtering"] = json.dumps(
            [{"field": "time_created", "operator": "GREATER_THAN", "value": since}]
        )
    started = timezone.now()
    leads, complete = graph.get_all(f"{form_id}/leads", token, **params)

    counts = {"created": 0, "duplicate": 0, "failed": 0}
    for lead in leads:
        counts[_sync_lead(lead, source, form_id, user=user)] += 1

    if complete:
        # update(): the time of a sync is not a change somebody made.
        LeadSyncSource.objects.filter(pk=source.pk).update(last_synced_at=started)
    else:
        logger.warning(
            "facebook: source %s has more than %s pages of leads; its starting point stays, so "
            "every sync reads them again", source.pk, graph.MAX_PAGES,
        )
    return {"fetched": len(leads), **counts}


def _sync_lead(lead: dict, source: LeadSyncSource, form_id: str, *, user) -> str:
    try:
        create_lead(lead, form_id, user=user)
        return "created"
    except DuplicateLeadError:
        outcome, log_type, details = "duplicate", "Duplicate", ""
    except Exception:
        outcome, log_type, details = "failed", "Failure", traceback.format_exc()
    FailedLeadSyncLog(
        type=log_type, lead_data=json.dumps(lead), traceback=details, source=source
    ).save(user=user)
    return outcome


# -- the scheduled jobs, "Sync Now" and "Retry Sync" ---------------------------------------------


def sync_due_sources(frequency: str) -> dict:
    """The enabled sources on this schedule, as Administrator (PE-87). One that fails does not
    stop the others."""
    if not sync_enabled():
        return {"skipped": "ENABLE_FACEBOOK_LEAD_SYNC is off", "frequency": frequency}
    user = User.objects.get(pk=ADMINISTRATOR)
    due = LeadSyncSource.objects.filter(enabled=True, background_sync_frequency=frequency)
    return {
        "frequency": frequency,
        "sources": {source.pk: _sync_or_log(source, user=user) for source in due},
    }


def _sync_or_log(source: LeadSyncSource, *, user) -> dict:
    try:
        return sync_source(source, user=user)
    except Exception as error:
        logger.warning("facebook: source %s was not synced", source.pk, exc_info=True)
        return {"error": str(error)}


def check_switch() -> None:
    if not sync_enabled():
        raise PermissionError(
            _("Facebook lead sync is not enabled for this deployment."), title=_("Not Permitted")
        )


def sync_for_user(source_name: str, user_name: str) -> dict:
    """The job `sync/` queues: what it asked is asked again, for a user, a switch or a source
    that changed since (PE-6)."""
    user = by_name(User, user_name).first()
    if user is None or not user.enabled or not is_manager(user):
        return {"skipped": "the user may no longer sync"}
    if not sync_enabled():
        return {"skipped": "ENABLE_FACEBOOK_LEAD_SYNC is off"}
    source = by_name(LeadSyncSource, source_name).first()
    if source is None:
        return {"skipped": "the source is gone"}
    return _sync_or_log(source, user=user)


@transaction.atomic
def retry_lead(log: FailedLeadSyncLog, *, user):
    """`retry_sync`: the lead Facebook sent, tried again as `user`. The source's form is not
    asked for, as upstream: a lead with none is the lead's own to refuse. Whatever refuses it
    leaves the log as it was."""
    if log.source is None:
        throw(_("Can't retry sync for this without source!"))
    if log.source.type != "Facebook":
        throw(_("Not implemented yet!"))
    lead = parse_json_param(log.lead_data, {})
    created = create_lead(
        lead if isinstance(lead, dict) else {}, log.source.facebook_lead_form_id or "", user=user
    )
    log.type = "Synced"
    log.save(user=user)
    return created
