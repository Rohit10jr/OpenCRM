"""The Facebook lead sync: leads once each, their owner, what is logged, the schedules, "Sync
Now" and "Retry Sync" (specs/INTEGRATIONS.md §3.4, §5; milestone int-6).

Ported from ``backend/tests/test_facebook_lead_sync.py:114-460``, ``test_phase5_async.py:94``,
``:216``, ``:225`` and ``test_phase7_review_fixes.py:341-400`` (REBUILD_PLAN S14); `:486-562` are
int-5's (`tests/test_facebook_resources.py`). The engine's `sync()` is
`integrations.facebook.sync_source`, with the acting user passed (S16).

New: PE-73, PE-76, PE-84, PE-87, PE-96 and PE-97. A stand-in answers for Facebook; nothing
reaches the network.
"""

import json
from datetime import UTC, datetime, timedelta

import pytest
import requests
from django.db import IntegrityError, transaction

from config.celery import app as celery_app
from core import http
from integrations import facebook, graph, tasks
from integrations.models import (
    SYNC_FREQUENCIES,
    FacebookLeadForm,
    FacebookLeadFormQuestion,
    FailedLeadSyncLog,
    LeadSyncSource,
)
from sales.models import CRMLead

pytestmark = pytest.mark.django_db

ROOT = "https://graph.facebook.com/v23.0"
SYNC = "/api/v1/lead-sync-sources/acme/sync/"


def _form(user, form_id, mapping):
    row = FacebookLeadForm(id=form_id, form_name=form_id)
    row.save(user=user)
    for idx, (key, field) in enumerate(mapping.items(), start=1):
        FacebookLeadFormQuestion(
            parent_form=row, idx=idx, key=key, mapped_to_crm_field=field
        ).save(user=user)
    return row


def _source(user, name, form, **fields):
    fields = {"enabled": True, "access_token": f"{name}-token",
              "background_sync_frequency": "Every 5 Minutes", **fields}
    row = LeadSyncSource(name=name, facebook_lead_form=form, **fields)
    row.save(user=user)
    return row


@pytest.fixture
def source(administrator):
    """A form with two questions mapped and one not, and an enabled source."""
    mapping = {"email": "email", "full_name": "first_name", "how_did_you_hear": ""}
    return _source(administrator, "acme", _form(administrator, "form-1", mapping))


def _lead(lead_id="lead-1", email="ada@example.com", name="Ada Lovelace", **answers):
    given = {"email": email, "full_name": name, "how_did_you_hear": "A friend", **answers}
    return {
        "id": lead_id,
        "created_time": "2026-08-20T10:00:00+0000",
        "field_data": [{"name": key, "values": [value]} for key, value in given.items()],
    }


@pytest.fixture(autouse=True)
def leads(settings, monkeypatch):
    """What Facebook answers for each form's leads, by form; an exception is raised."""
    settings.ENABLE_FACEBOOK_LEAD_SYNC = True

    class Leads(dict):
        sent = []
        during = None

    answers = Leads()
    answers.sent = []

    def request(method, url, *, params=None, headers=None, **kwargs):
        answers.sent.append((url, params, headers))
        if answers.during:
            answers.during()
        answer = answers[url.removeprefix(f"{ROOT}/").replace("/leads", "")]
        if isinstance(answer, Exception):
            raise answer
        body = {"data": answer} if isinstance(answer, list) else answer

        class Response:
            status_code = 400 if "error" in body else 200

            @staticmethod
            def json():
                return body

        return Response

    monkeypatch.setattr(http, "request", request)
    return answers


def sync(source, user):
    source.refresh_from_db()
    return facebook.sync_source(source, user=user)


# --- ported: each lead once ---------------------------------------------------------------------


def test_a_lead_is_created(source, leads, administrator):
    leads["form-1"] = [_lead()]
    assert sync(source, administrator) == {"fetched": 1, "created": 1, "duplicate": 0, "failed": 0}
    lead = CRMLead.objects.get(facebook_lead_id="lead-1")
    assert (lead.email, lead.first_name, lead.source_id, lead.facebook_form_id) == (
        "ada@example.com", "Ada Lovelace", "Facebook", "form-1",
    )


def test_re_running_the_same_batch_creates_no_duplicates(source, leads, administrator):
    leads["form-1"] = [_lead()]
    sync(source, administrator)
    second = sync(source, administrator)
    assert (second["duplicate"], second["created"]) == (1, 0)
    assert CRMLead.objects.filter(facebook_lead_id="lead-1").count() == 1


def test_the_duplicate_check_is_scoped_to_the_form(source, leads, administrator):
    other = _form(administrator, "form-2", {"email": "email", "full_name": "first_name"})
    webinar = _source(administrator, "webinar", other)
    leads.update({"form-1": [_lead()], "form-2": [_lead("lead-2")]})
    sync(source, administrator)
    assert sync(webinar, administrator)["created"] == 1
    assert CRMLead.objects.filter(email="ada@example.com").count() == 2


def test_a_duplicate_is_logged_rather_than_raised(source, leads, administrator):
    leads["form-1"] = [_lead()]
    sync(source, administrator)
    sync(source, administrator)
    log = FailedLeadSyncLog.objects.get()
    assert (log.type, log.traceback, log.source_id) == ("Duplicate", "", "acme")
    assert json.loads(log.lead_data)["id"] == "lead-1"


def test_a_lead_missing_an_optional_answer_does_not_crash(source, leads, administrator):
    leads["form-1"] = [
        {"id": "lead-2", "field_data": [{"name": "email", "values": ["solo@example.com"]}]}
    ]
    assert sync(source, administrator)["created"] == 1
    assert CRMLead.objects.filter(email="solo@example.com").exists()


def test_a_lead_the_database_already_holds_is_a_duplicate(source, leads, administrator):
    """PE-73: the same Facebook lead with a changed answer; then two workers at once, each past
    the check, where the database's own rule answers."""
    leads["form-1"] = [_lead(), _lead(email="new@example.com")]
    assert sync(source, administrator) == {"fetched": 2, "created": 1, "duplicate": 1, "failed": 0}
    assert FailedLeadSyncLog.objects.get().type == "Duplicate"


def test_two_workers_past_the_check(source, leads, administrator, monkeypatch):
    leads["form-1"] = [_lead()]
    sync(source, administrator)
    monkeypatch.setattr(facebook, "_in_crm", lambda values, answered: False)
    monkeypatch.setattr(facebook.CRMLeadSerializer, "get_validators", lambda self: [])
    leads["form-1"] = [_lead(email="new@example.com")]
    assert sync(source, administrator)["duplicate"] == 1
    assert FailedLeadSyncLog.objects.get().type == "Duplicate"
    assert CRMLead.objects.count() == 1


def test_the_constraint_behind_it(alice):
    """`test_the_database_refuses_a_duplicate_facebook_lead`,
    `test_the_same_lead_id_on_another_form_is_allowed` and
    `test_manually_created_leads_are_unaffected`."""

    def save(**fields):
        with transaction.atomic():
            CRMLead(first_name="Ada", lead_owner=alice, **fields).save(user=alice)

    save(facebook_form_id="form-1", facebook_lead_id="lead-1")
    with pytest.raises(IntegrityError):
        save(facebook_form_id="form-1", facebook_lead_id="lead-1")
    save(facebook_form_id="form-2", facebook_lead_id="lead-1")
    for _ in range(3):
        save()
    assert CRMLead.objects.count() == 5


# --- ported: where a sync starts from -----------------------------------------------------------


def test_the_first_sync_asks_for_everything(source, leads, administrator):
    leads["form-1"] = []
    sync(source, administrator)
    url, params, headers = leads.sent[0]
    assert url == f"{ROOT}/form-1/leads"
    assert params == {"limit": 500, "fields": "id,created_time,field_data"}
    assert headers == {"Authorization": "Bearer acme-token"}


def test_a_later_sync_asks_only_for_new_leads(source, leads, administrator):
    since = datetime(2026, 12, 1, 9, 0, tzinfo=UTC)
    LeadSyncSource.objects.update(last_synced_at=since)
    leads["form-1"] = []
    sync(source, administrator)
    assert json.loads(leads.sent[0][1]["filtering"]) == [
        {"field": "time_created", "operator": "GREATER_THAN", "value": int(since.timestamp())}
    ]


def test_the_timestamp_is_the_time_before_the_request(source, leads, administrator, monkeypatch):
    """`test_the_timestamp_is_recorded_after_a_sync`; PE-97: a lead sent while the sync runs is
    the next one's."""
    clock = {"now": datetime(2026, 12, 1, 9, 0, tzinfo=UTC)}
    monkeypatch.setattr(facebook.timezone, "now", lambda: clock["now"])
    leads.during = lambda: clock.update(now=clock["now"] + timedelta(minutes=5))
    leads["form-1"] = [_lead()]
    sync(source, administrator)
    source.refresh_from_db()
    assert source.last_synced_at == datetime(2026, 12, 1, 9, 0, tzinfo=UTC)


def test_recording_the_timestamp_does_not_restamp_modified_by(source, leads, alice):
    before = LeadSyncSource.objects.values_list("modified_by", "modified").get()
    leads["form-1"] = [_lead()]
    sync(source, alice)
    assert LeadSyncSource.objects.values_list("modified_by", "modified").get() == before


@pytest.mark.parametrize(
    "second", [{"error": {"message": "limit"}}, requests.ConnectionError("cut off")]
)
def test_a_later_page_that_fails_fails_the_source(source, leads, administrator, second):
    """PE-96: nothing of the run is written, and the next one asks again."""
    leads["form-1"] = {"data": [_lead()], "paging": {"next": f"{ROOT}/form-1/leads?after=1"}}
    leads["form-1?after=1"] = second
    with pytest.raises((graph.FacebookApiError, requests.ConnectionError)):
        sync(source, administrator)
    source.refresh_from_db()
    assert source.last_synced_at is None
    assert not CRMLead.objects.exists() and not FailedLeadSyncLog.objects.exists()

    leads["form-1?after=1"] = [_lead("lead-2", "bea@example.com")]
    assert sync(source, administrator)["created"] == 2


def test_at_the_page_limit_the_starting_point_stays(source, leads, administrator, monkeypatch, caplog):
    """PE-96: what was read is written, and the log names the source."""
    monkeypatch.setattr(graph, "MAX_PAGES", 1)
    leads["form-1"] = {"data": [_lead()], "paging": {"next": f"{ROOT}/form-1/leads?after=1"}}
    assert sync(source, administrator)["created"] == 1
    source.refresh_from_db()
    assert source.last_synced_at is None
    assert "source acme has more than 1 pages of leads" in caplog.text


# --- ported: the owner --------------------------------------------------------------------------


def test_every_synced_lead_has_an_owner(source, leads, administrator, api_as, alice, make_user):
    """And `test_a_synced_lead_is_visible_to_a_manager`."""
    leads["form-1"] = [_lead()]
    sync(source, administrator)
    assert CRMLead.objects.get().lead_owner_id == "Administrator"

    def listed(user):
        return len(api_as(user).get("/api/v1/leads/").json()["message"])

    assert listed(make_user("sys@example.com", roles=["System Manager"])) == 1
    assert listed(alice) == 0


def test_an_answer_mapped_to_a_link_names_its_record(leads, administrator, alice):
    """PE-84: the owner a question names wins; a record that does not exist fails that lead;
    `source` is Facebook whatever was answered."""
    form = _form(
        administrator, "form-1",
        {"email": "email", "full_name": "first_name", "rep": "lead_owner", "field": "industry",
         "from": "source"},
    )
    source = _source(administrator, "acme", form)
    leads["form-1"] = [
        _lead(rep=alice.name, field="Banking", **{"from": "Email"}),
        _lead("lead-2", "bea@example.com", "Bea", field="No Such Industry"),
        _lead("lead-3", "cat@example.com", "Cat", rep=""),
    ]
    assert sync(source, administrator) == {"fetched": 3, "created": 2, "duplicate": 0, "failed": 1}
    lead = CRMLead.objects.get(facebook_lead_id="lead-1")
    assert (lead.lead_owner_id, lead.industry_id, lead.source_id) == (alice.name, "Banking", "Facebook")
    assert CRMLead.objects.get(facebook_lead_id="lead-3").lead_owner_id == "Administrator"
    log = FailedLeadSyncLog.objects.get()
    assert (log.type, json.loads(log.lead_data)["id"]) == ("Failure", "lead-2")
    assert "No Such Industry" in log.traceback


# --- ported: what fails -------------------------------------------------------------------------


def test_one_bad_lead_does_not_stop_the_batch(source, leads, administrator):
    leads["form-1"] = [
        _lead("lead-1", "one@example.com", "One"),
        {"id": "bad", "field_data": "not-a-list"},
        _lead("lead-2", "two@example.com", "Two"),
    ]
    assert sync(source, administrator) == {"fetched": 3, "created": 2, "duplicate": 0, "failed": 1}


def test_a_failure_is_logged_with_its_traceback(source, leads, administrator):
    leads["form-1"] = [{"id": "bad", "field_data": "not-a-list"}]
    sync(source, administrator)
    log = FailedLeadSyncLog.objects.get()
    assert (log.type, log.source_id) == ("Failure", "acme")
    assert "Traceback" in log.traceback


def test_a_question_mapped_to_no_lead_field_fails_the_lead(leads, administrator):
    form = _form(administrator, "form-1", {"email": "email", "full_name": "no_such_field"})
    leads["form-1"] = [_lead()]
    assert sync(_source(administrator, "acme", form), administrator)["failed"] == 1


def test_an_unmapped_question_is_dropped(source, leads, administrator):
    leads["form-1"] = [_lead()]
    sync(source, administrator)
    row = CRMLead.objects.values().get()
    assert "A friend" not in [value for value in row.values() if isinstance(value, str)]


# --- ported: the schedules ------------------------------------------------------------------------


def test_the_schedules():
    """`test_lead_sync_jobs_use_the_long_queue` and
    `test_the_frequency_map_covers_every_registered_task`, with each one's times."""
    entries = {
        entry["args"][0]: entry
        for entry in celery_app.conf.beat_schedule.values()
        if entry["task"] == "integrations.sync_leads"
    }
    assert set(entries) == set(SYNC_FREQUENCIES)
    assert {entry["options"]["queue"] for entry in entries.values()} == {"long"}
    times = {
        frequency: (entry["schedule"]._orig_minute, entry["schedule"]._orig_hour,
                    entry["schedule"]._orig_day_of_month)
        for frequency, entry in entries.items()
    }
    assert times == {
        "Every 5 Minutes": ("*/5", "*", "*"),
        "Every 10 Minutes": ("*/10", "*", "*"),
        "Every 15 Minutes": ("*/15", "*", "*"),
        "Hourly": (0, "*", "*"),
        "Daily": (30, 0, "*"),
        "Monthly": (45, 0, 1),
    }
    assert "integrations.sync_leads" in celery_app.tasks


@pytest.mark.parametrize("frequency", SYNC_FREQUENCIES)
def test_the_tasks_do_nothing_with_the_switch_off(source, leads, settings, frequency):
    settings.ENABLE_FACEBOOK_LEAD_SYNC = False
    assert tasks.sync_leads(frequency) == {
        "skipped": "ENABLE_FACEBOOK_LEAD_SYNC is off", "frequency": frequency,
    }
    assert leads.sent == []


def test_a_task_syncs_the_enabled_sources_on_its_schedule(source, leads):
    """`test_a_task_syncs_the_sources_on_its_schedule`,
    `test_a_task_ignores_sources_on_another_schedule` and
    `test_a_disabled_source_is_not_synced`; PE-87, the rows are Administrator's."""
    leads["form-1"] = [_lead()]
    assert tasks.sync_leads("Daily") == {"frequency": "Daily", "sources": {}}
    LeadSyncSource.objects.update(enabled=False)
    assert tasks.sync_leads("Every 5 Minutes")["sources"] == {}
    LeadSyncSource.objects.update(enabled=True)
    assert tasks.sync_leads("Every 5 Minutes")["sources"] == {
        "acme": {"fetched": 1, "created": 1, "duplicate": 0, "failed": 0}
    }
    tasks.sync_leads("Every 5 Minutes")
    for row in (CRMLead.objects.get(), FailedLeadSyncLog.objects.get()):
        assert (row.owner_id, row.modified_by_id) == ("Administrator", "Administrator")


def test_one_broken_source_does_not_stop_the_others(source, leads, administrator, caplog):
    _source(administrator, "abroken", _form(administrator, "form-3", {}))
    _source(administrator, "no-form", None)
    leads.update({"form-1": [_lead()], "form-3": {"error": {"message": "Invalid OAuth access token"}}})
    result = tasks.sync_leads("Every 5 Minutes")["sources"]
    assert result["acme"]["created"] == 1
    assert result["abroken"] == {"error": "Invalid OAuth access token"}
    assert result["no-form"] == {"error": "Please select a lead gen form before syncing!"}
    assert not FailedLeadSyncLog.objects.exists()
    assert "source abroken was not synced" in caplog.text
    assert "abroken-token" not in caplog.text


def test_what_facebook_refuses_with_is_logged_and_answered_without_the_token(
    source, leads, caplog
):
    """R-82b 2."""
    leads["form-1"] = {"error": {"message": "Token acme-token is for another app"}}
    assert tasks.sync_leads("Every 5 Minutes")["sources"] == {
        "acme": {"error": "Token [REDACTED] is for another app"}
    }
    assert "[REDACTED] is for another app" in caplog.text
    assert "acme-token" not in caplog.text


def test_a_source_with_no_token_is_skipped(source, leads, administrator):
    LeadSyncSource.objects.update(access_token="")
    assert sync(source, administrator) == {"skipped": "no access token"}
    assert leads.sent == []


# --- new: "Sync Now" (PE-76) ----------------------------------------------------------------------


@pytest.fixture
def manager(make_user):
    return make_user("mgr@example.com", roles=["Sales Manager"])


def refusal(response):
    body = response.json()
    title = json.loads(json.loads(body["_server_messages"])[0])["title"]
    return response.status_code, body["message"], title


SWITCH_OFF = (403, "Facebook lead sync is not enabled for this deployment.", "Not Permitted")
CALLERS = {"norole": [], "sales_user": ["Sales User"], "sales_manager": ["Sales Manager"],
           "system_manager": ["System Manager"], "administrator_by_name": None}


@pytest.fixture
def caller(make_user, administrator):
    def _caller(name):
        if CALLERS[name] is None:
            administrator.groups.clear()
            administrator.clear_roles_cache()
            return administrator
        return make_user(f"{name}@example.com", roles=CALLERS[name])

    return _caller


@pytest.mark.parametrize("name", CALLERS)
def test_who_syncs_and_retries(source, leads, caller, administrator, api_as, api, name):
    """The managers; the rows are the caller's (PE-87)."""
    leads["form-1"] = [_lead()]
    log = FailedLeadSyncLog(lead_data=json.dumps(_lead("lead-9", "z@example.com")), source=source)
    log.save(user=administrator)
    user, allowed = caller(name), name not in ("norole", "sales_user")
    client, retry = api_as(user), f"/api/v1/failed-lead-sync-logs/{log.pk}/retry/"

    synced = client.post(SYNC, {}, format="json")
    assert synced.status_code == (200 if allowed else 403)
    assert client.post(retry, {}, format="json").status_code == (200 if allowed else 403)
    if allowed:
        assert synced.json() == {"message": None}
        assert set(CRMLead.objects.values_list("owner_id", flat=True)) == {user.name}
    assert CRMLead.objects.count() == (2 if allowed else 0)
    for path in (SYNC, retry):
        assert api.post(path, {}, format="json").status_code == 401
        assert client.get(path).status_code == 405


def test_sync_is_queued_on_the_long_queue(source, manager, api_as, monkeypatch):
    queued = []
    monkeypatch.setattr(tasks.sync_lead_source, "delay", lambda *args: queued.append(args))
    assert api_as(manager).post(SYNC, {}, format="json").status_code == 200
    assert queued == [("acme", manager.name)]
    assert tasks.sync_lead_source.queue == "long"


def test_syncs_refusals(source, manager, api_as, settings, leads):
    """A disabled source is synced, as upstream."""
    leads["form-1"] = [_lead()]
    LeadSyncSource.objects.update(enabled=False)
    client = api_as(manager)
    assert client.post(SYNC, {}, format="json").status_code == 200
    assert CRMLead.objects.count() == 1

    LeadSyncSource.objects.update(facebook_lead_form=None)
    assert refusal(client.post(SYNC, {}, format="json"))[:2] == (
        417, "Please select a lead gen form before syncing!",
    )
    settings.ENABLE_FACEBOOK_LEAD_SYNC = False
    assert refusal(client.post(SYNC, {}, format="json")) == SWITCH_OFF


def test_a_sync_facebook_refuses_still_answers(source, manager, api_as, leads, caplog):
    """The request only queues it; the failure is the job's to log."""
    leads["form-1"] = requests.ConnectionError("unreachable")
    assert api_as(manager).post(SYNC, {}, format="json").json() == {"message": None}
    assert "source acme was not synced" in caplog.text


def test_the_job_asks_again(source, manager, settings, leads):
    """PE-6: what changed between the button and the worker."""
    leads["form-1"] = [_lead()]
    assert tasks.sync_lead_source("gone", manager.name) == {"skipped": "the source is gone"}
    manager.enabled = False
    manager.save(user="Administrator")
    for name in (manager.name, "nobody@example.com", None):
        assert tasks.sync_lead_source("acme", name) == {"skipped": "the user may no longer sync"}
    settings.ENABLE_FACEBOOK_LEAD_SYNC = False
    assert "skipped" in tasks.sync_lead_source("acme", "Administrator")
    assert leads.sent == []


# --- new: "Retry Sync" (PE-76) ----------------------------------------------------------------------


@pytest.fixture
def retry(source, manager, api_as):
    def _retry(lead_data, **fields):
        log = FailedLeadSyncLog(
            lead_data=lead_data if isinstance(lead_data, str) else json.dumps(lead_data),
            traceback="why", **{"source": source, **fields},
        )
        log.save(user=manager)
        response = api_as(manager).post(
            f"/api/v1/failed-lead-sync-logs/{log.pk}/retry/", {}, format="json"
        )
        log.refresh_from_db()
        return response, log

    return _retry


def test_a_retry_creates_the_lead_and_answers_it(retry, leads):
    response, log = retry(_lead())
    assert response.status_code == 200, response.content[:300]
    body = response.json()["message"]
    assert (body["doctype"], body["email"], body["facebook_lead_id"]) == (
        "CRM Lead", "ada@example.com", "lead-1",
    )
    assert body["name"] == CRMLead.objects.get().pk
    assert (log.type, log.traceback) == ("Synced", "why")
    assert leads.sent == []


def test_a_retry_that_fails_changes_nothing(retry):
    for unreadable in ("{}", "", "not JSON", "[1]"):
        nothing, log = retry(unreadable)
        assert (nothing.status_code, log.type) == (417, "Failure")
        assert nothing.json()["message"] == (
            "A Lead requires either a person's name or an organization's name"
        )
    assert not CRMLead.objects.exists()

    retry(_lead())
    again, log = retry(_lead())
    body = again.json()
    assert (again.status_code, body["exc_type"], log.type) == (417, "DuplicateLeadError", "Failure")

    assert CRMLead.objects.count() == 1
    # No second log is kept for a try.
    assert FailedLeadSyncLog.objects.count() == 6


def test_retrys_refusals(retry, source, settings):
    response, _ = retry(_lead(), source=None)
    assert refusal(response)[:2] == (417, "Can't retry sync for this without source!")
    LeadSyncSource.objects.update(type="Other")
    assert refusal(retry(_lead())[0])[:2] == (417, "Not implemented yet!")
    # R-82c 1: the form is not asked for; no question is mapped, so the lead refuses itself.
    LeadSyncSource.objects.update(type="Facebook", facebook_lead_form=None)
    assert refusal(retry(_lead())[0])[:2] == (
        417, "A Lead requires either a person's name or an organization's name",
    )
    settings.ENABLE_FACEBOOK_LEAD_SYNC = False
    assert refusal(retry(_lead())[0]) == SWITCH_OFF
    assert not CRMLead.objects.exists()
