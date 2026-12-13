"""Facebook lead sync (specs/INTEGRATIONS.md §3.4, §5; old
`backend/crm_app/integrations/facebook/sync.py`; upstream
`crm/lead_syncing/doctype/lead_sync_source/facebook.py`)."""

from __future__ import annotations

from django.conf import settings
from django.db import transaction

from core.exceptions import throw
from core.translate import _

from . import graph
from .models import FacebookLeadForm, FacebookLeadFormQuestion, FacebookPage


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
