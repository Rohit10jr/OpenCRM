"""The four Facebook resources, one source per form, and the pages and forms a new source
fetches (specs/INTEGRATIONS.md §3.4, §5; milestone int-5).

Ported from ``backend/tests/test_facebook_lead_sync.py:486-562`` (REBUILD_PLAN S14); the sync
itself is int-6's (`tests/test_facebook_lead_sync.py`). `test_a_disabled_source_may_share_a_form`
is ported with the opposite expectation (PE-72).

New: the callers on every route, PE-69, PE-71, PE-77 and the Graph client's pages. A small
stand-in answers for Facebook; nothing reaches the network.
"""

import json

import pytest
import requests
from django.core.files.uploadedfile import SimpleUploadedFile

from core import http, secrets
from integrations import graph
from integrations.models import (
    FacebookLeadForm,
    FacebookLeadFormQuestion,
    FacebookPage,
    FailedLeadSyncLog,
    LeadSyncSource,
)

pytestmark = pytest.mark.django_db

SOURCES = "/api/v1/lead-sync-sources/"
PAGES = "/api/v1/facebook-pages/"
FORMS = "/api/v1/facebook-lead-forms/"
LOGS = "/api/v1/failed-lead-sync-logs/"
ROOT = "https://graph.facebook.com/v23.0"
CALLERS = {
    "norole": False,
    "sales_user": False,
    "sales_manager": True,
    "system_manager": True,
    "administrator_by_name": True,
}


@pytest.fixture
def caller(make_user, administrator):
    def _caller(name):
        if name == "administrator_by_name":
            administrator.groups.clear()
            administrator.clear_roles_cache()
            return administrator
        roles = {
            "norole": [], "sales_user": ["Sales User"], "sales_manager": ["Sales Manager"],
            "system_manager": ["System Manager"],
        }[name]
        return make_user(f"{name}@example.com", roles=roles)

    return _caller


@pytest.fixture
def client(make_user, api_as):
    client = api_as(make_user("mgr@example.com", roles=["Sales Manager"]))
    # A failure nothing translates is the server's error page, not the test's.
    client.raise_request_exception = False
    return client


@pytest.fixture
def form(administrator):
    page = FacebookPage(id="page-1", page_name="Acme", access_token="page-token")
    page.save(user=administrator)
    row = FacebookLeadForm(id="form-1", form_name="Contact us", page=page)
    row.save(user=administrator)
    FacebookLeadFormQuestion(
        parent_form=row, idx=1, key="email", mapped_to_crm_field="email"
    ).save(user=administrator)
    return row


@pytest.fixture
def source(administrator, form):
    row = LeadSyncSource(
        name="acme", enabled=True, access_token="source-token",
        facebook_page=form.page, facebook_lead_form=form,
    )
    row.save(user=administrator)
    return row


@pytest.fixture
def log(administrator, source):
    row = FailedLeadSyncLog(lead_data='{"id": "lead-1"}', source=source)
    row.save(user=administrator)
    return row


# --- ported: the credentials -------------------------------------------------------------------


def test_both_access_tokens_are_encrypted_at_rest(source):
    for model, token in ((LeadSyncSource, "source-token"), (FacebookPage, "page-token")):
        stored = model.objects.values_list("access_token", flat=True).get()
        assert secrets.is_encrypted(stored) and token not in stored
        assert model.objects.get().get_password("access_token") == token


@pytest.mark.parametrize("path,name", [(SOURCES, "acme"), (PAGES, "page-1")])
def test_neither_token_is_selectable(source, client, path, name):
    """Through every route that reads: never answered, named, filtered or sorted on."""
    assert "access_token" not in client.get(f"{path}{name}/").json()["message"]
    assert "-token" not in client.get(path, {"fields": '["*"]'}).content.decode()
    refused = [
        client.get(path, {"fields": '["access_token"]'}),
        client.get(path, {"filters": '[["access_token", "like", "e%"]]'}),
        client.get(path, {"or_filters": '[["access_token", "like", "e%"]]'}),
        client.get(path, {"order_by": "access_token asc"}),
        client.get(f"{path}value/", {"fieldname": "access_token", "filters": name}),
    ]
    assert all(response.status_code in (400, 403, 417) for response in refused)


# --- ported: who --------------------------------------------------------------------------------


@pytest.mark.parametrize("name", CALLERS)
@pytest.mark.parametrize("path", [SOURCES, PAGES, FORMS, LOGS])
def test_the_resources_are_the_managers(
    caller, log, api_as, settings, tmp_path, path, name
):
    """`test_the_failure_log_is_manager_only` and `test_the_sync_source_is_manager_only`, on the
    four resources and every action."""
    settings.MEDIA_ROOT = tmp_path
    client, allowed = api_as(caller(name)), CALLERS[name]
    expected = 200 if allowed else 403
    row = {SOURCES: "acme", PAGES: "page-1", FORMS: "form-1", LOGS: log.pk}[path]
    record = f"{path}{row}/"

    assert [r["name"] for r in client.get(path).json()["message"]] == ([row] if allowed else [])
    # As JSON text: a log's name is ten hex digits, and one that reads as a number would be
    # taken for one (`test_a_name_that_reads_as_a_number`).
    query = {"fieldname": "name", "filters": json.dumps(row)}
    value = client.get(f"{path}value/", query).json()["message"]
    assert value == ({"name": row} if allowed else {})
    for found in (client.get(f"{path}search/"), client.post(f"{path}search/", {}, format="json")):
        assert bool(found.json()["message"]) is allowed
    for action in ("", "permissions/", "assigned-users/"):
        assert client.get(record + action).status_code == expected, action

    created = {
        SOURCES: {"name": "second"}, PAGES: {"id": "page-2"}, FORMS: {"id": "form-2"}, LOGS: {},
    }[path]
    assert client.post(path, created, format="json").status_code == expected
    changed = {
        SOURCES: {"enabled": False}, PAGES: {"category": "Shop"}, FORMS: {"form_name": "New"},
        LOGS: {"type": "Synced"},
    }[path]
    assert client.patch(record, changed, format="json").status_code == expected
    upload = {"file": SimpleUploadedFile("zz.txt", b"zz"), "docname": row}
    assert client.post(f"{path}upload/", upload, format="multipart").status_code == expected
    assert (
        client.post(f"{record}delete-attachment/", {"file_url": "/x"}, format="json").status_code
        == expected
    )
    renamed = client.post(f"{record}rename/", {"new_name": "renamed"}, format="json")
    if path == PAGES:
        assert renamed.status_code == 405
    else:
        assert renamed.status_code == (200 if allowed else 417)
        record = f"{path}renamed/" if allowed else record
    assert client.delete(record).status_code in ((200, 202) if allowed else (403,))


@pytest.mark.parametrize("name,read_as", [("9104086683", "int"), ("12e4567890", "float")])
def test_a_name_that_reads_as_a_number(client, administrator, name, read_as):
    """`value/` reads `filters` as JSON, so such a name sent bare is a number and no filter, 400,
    as the old `frappe.client.get_value` answers it (`backend/crm_app/api/client.py:237-243`,
    `frappe_core/filters.py:109`). Sent as JSON text, or as a filter, it is the name."""
    FailedLeadSyncLog(name=name).save(user=administrator)

    def value(filters):
        return client.get(f"{LOGS}value/", {"fieldname": "name", "filters": filters})

    for filters in (json.dumps(name), json.dumps({"name": name}), json.dumps([["name", "=", name]])):
        assert value(filters).json() == {"message": {"name": name}}
    bare = value(name)
    assert (bare.status_code, bare.json()["message"]) == (
        400, f"Unsupported filter shape: {read_as}",
    )
    assert client.get(f"{LOGS}{name}/").json()["message"]["name"] == name


def test_signed_out_callers_reach_none(api, log):
    for path in (SOURCES, PAGES, FORMS, LOGS):
        assert api.get(path).status_code == 401


# --- ported: one source per form (PE-72) -------------------------------------------------------


def test_two_enabled_sources_cannot_share_a_form(source, client):
    """On create and on update."""
    second = {"name": "second", "enabled": True, "facebook_lead_form": "form-1"}
    sentence = "A lead sync source is already enabled for this Facebook Lead Form!"
    response = client.post(SOURCES, second, format="json")
    assert (response.status_code, response.json()["message"]) == (417, sentence)

    assert client.post(SOURCES, {"name": "second", "enabled": True}, format="json").status_code == 200
    changed = client.patch(f"{SOURCES}second/", {"facebook_lead_form": "form-1"}, format="json")
    assert (changed.status_code, changed.json()["message"]) == (417, sentence)
    assert client.patch(f"{SOURCES}acme/", {"enabled": True}, format="json").status_code == 200


@pytest.mark.parametrize("first,second", [(True, False), (False, True), (False, False)])
def test_a_disabled_source_may_not_share_a_form_either(source, client, first, second):
    """`test_a_disabled_source_may_share_a_form`, the opposite."""
    LeadSyncSource.objects.update(enabled=first)
    payload = {"name": "second", "enabled": second, "facebook_lead_form": "form-1"}
    response = client.post(SOURCES, payload, format="json")
    assert response.status_code == 417
    body = response.json()
    assert (body["exc_type"], body["message"]) == (
        "UniqueValidationError", "Facebook Lead Form must be unique",
    )
    assert LeadSyncSource.objects.count() == 1


# --- new: the defaults (PE-71) and the token (PE-69) --------------------------------------------


def test_the_defaults(client):
    body = client.post(SOURCES, {"name": "plain"}, format="json").json()["message"]
    assert (body["type"], body["enabled"], body["background_sync_frequency"]) == (
        "Facebook", False, "Hourly",
    )
    assert client.post(LOGS, {}, format="json").json()["message"]["type"] == "Failure"
    blank = {"name": "never", "background_sync_frequency": ""}
    assert client.post(SOURCES, blank, format="json").json()["message"][
        "background_sync_frequency"
    ] == ""


def test_the_token_is_stored_as_sent_and_kept_when_empty(source, client):
    token = "EAAB" + "x" * 400
    for sent, kept in ((token, token), ("", token), (None, token)):
        response = client.patch(f"{SOURCES}acme/", {"access_token": sent}, format="json")
        assert response.status_code == 200, response.content[:300]
        assert "access_token" not in response.json()["message"]
        assert LeadSyncSource.objects.get().get_password("access_token") == kept
    # A page's own token is the fetch's to write.
    client.patch(f"{PAGES}page-1/", {"access_token": "other", "category": "Shop"}, format="json")
    page = FacebookPage.objects.get()
    assert (page.category, page.get_password("access_token")) == ("Shop", "page-token")


def test_a_manager_maps_the_questions(source, client):
    rows = [{"key": "email", "label": "Email", "mapped_to_crm_field": "email"},
            {"key": "full_name", "label": "Name", "mapped_to_crm_field": "first_name"}]
    body = client.patch(f"{FORMS}form-1/", {"questions": rows}, format="json").json()["message"]
    assert [(q["idx"], q["key"], q["mapped_to_crm_field"]) for q in body["questions"]] == [
        (1, "email", "email"), (2, "full_name", "first_name"),
    ]


# --- new: what a new source fetches (PE-77) -----------------------------------------------------


class Facebook:
    """Two pages behind `user-token`, the second one's forms on two pages of results."""

    def __init__(self):
        self.sent, self.answers = [], {
            "me": {"id": "account-1", "name": "Ann"},
            "me/accounts": {"data": [
                {"id": "page-1", "name": "Acme again", "category": "Shop", "access_token": "p1"},
                {"id": "page-2", "name": "Acme Labs", "category": "Lab", "access_token": "p2"},
            ]},
            "page-1/leadgen_forms": {"data": [{"id": "form-1", "name": "Changed", "questions": []}]},
            "page-2/leadgen_forms": {
                "data": [{"id": "form-2", "name": "Webinar", "questions": [
                    {"label": "Your email", "key": "email", "type": "EMAIL", "id": "q1"},
                    {"label": "Why? " * 100, "key": "why_" * 100, "type": "CUSTOM", "id": "q2"},
                ]}],
                "paging": {"next": f"{ROOT}/page-2/leadgen_forms?access_token=p2&after=abc"},
            },
            "page-2/leadgen_forms?after=abc": {"data": [{"id": "form-3", "name": "Empty"}]},
        }

    def request(self, method, url, *, params=None, headers=None, **kwargs):
        self.sent.append((url, params, headers))
        answer = self.answers[url.removeprefix(f"{ROOT}/")]
        if isinstance(answer, Exception):
            raise answer

        class Response:
            status_code = answer.get("status", 200) if isinstance(answer, dict) else 200

            @staticmethod
            def json():
                if answer == "not JSON":
                    raise ValueError
                return answer

        return Response


@pytest.fixture
def facebook(settings, monkeypatch):
    settings.ENABLE_FACEBOOK_LEAD_SYNC = True
    stand_in = Facebook()
    monkeypatch.setattr(http, "request", stand_in.request)
    return stand_in


NEW = {"name": "new", "type": "Facebook", "access_token": "user-token", "enabled": True}


def stored():
    return [
        list(model.objects.order_by("pk").values_list("pk", flat=True))
        for model in (FacebookPage, FacebookLeadForm, LeadSyncSource)
    ]


def test_a_new_source_fetches_its_pages_and_forms(facebook, client, form, administrator):
    """What is stored already stays as it is; a new form's questions are mapped to nothing."""
    response = client.post(SOURCES, NEW, format="json")
    assert response.status_code == 200, response.content[:300]
    assert "user-token" not in response.content.decode()
    assert stored() == [["page-1", "page-2"], ["form-1", "form-2", "form-3"], ["new"]]

    kept, added = FacebookPage.objects.get(pk="page-1"), FacebookPage.objects.get(pk="page-2")
    assert (kept.page_name, kept.get_password("access_token")) == ("Acme", "page-token")
    assert (added.page_name, added.category, added.account_id, added.owner_id) == (
        "Acme Labs", "Lab", "account-1", "mgr@example.com",
    )
    assert added.get_password("access_token") == "p2"
    assert FacebookLeadForm.objects.get(pk="form-1").form_name == "Contact us"
    assert FacebookLeadForm.objects.get(pk="form-2").page_id == "page-2"
    questions = FacebookLeadFormQuestion.objects.filter(parent_form="form-2").order_by("idx")
    assert [(q.idx, q.label, q.key, q.type, q.id, q.mapped_to_crm_field) for q in questions] == [
        (1, "Your email", "email", "EMAIL", "q1", ""),
        (2, "Why? " * 100, "why_" * 100, "CUSTOM", "q2", ""),
    ]


def test_each_token_goes_in_the_header_of_its_own_requests(facebook, client):
    client.post(SOURCES, NEW, format="json")
    used = [(url.removeprefix(f"{ROOT}/"), headers["Authorization"]) for url, _, headers in facebook.sent]
    assert used == [
        ("me", "Bearer user-token"),
        ("me/accounts", "Bearer user-token"),
        ("page-1/leadgen_forms", "Bearer p1"),
        ("page-2/leadgen_forms", "Bearer p2"),
        ("page-2/leadgen_forms?after=abc", "Bearer p2"),
    ]
    assert facebook.sent[3][1] == {"limit": 500, "fields": "id,name,questions"}
    sent = json.dumps([(url, params) for url, params, _ in facebook.sent])
    assert "token" not in sent


@pytest.mark.parametrize(
    "answer,sentence",
    [
        ({"error": {"message": "Invalid OAuth access token"}, "status": 400}, "Please check your access token"),
        (requests.ConnectionError("unreachable"), "Please check your access token"),
        ({"name": "no id"}, "Invalid access token provided for Facebook."),
    ],
)
def test_a_token_facebook_refuses_stores_nothing(facebook, client, answer, sentence):
    facebook.answers["me"] = answer
    response = client.post(SOURCES, NEW, format="json")
    assert (response.status_code, response.json()["message"]) == (417, sentence)
    assert stored() == [[], [], []]


@pytest.mark.parametrize(
    "endpoint,answer",
    [
        ("me/accounts", {"error": {"message": "limit"}, "status": 400}),
        ("page-2/leadgen_forms", requests.ConnectionError("unreachable")),
        ("page-2/leadgen_forms?after=abc", {"error": {"message": "limit"}}),
        ("page-2/leadgen_forms?after=abc", "not JSON"),
        ("page-2/leadgen_forms", {"data": [], "paging": {"next": "https://example.com/next"}}),
        ("page-2/leadgen_forms", {"data": [], "paging": {"next": "http://graph.facebook.com/next"}}),
    ],
)
def test_a_later_request_that_fails_stores_nothing(facebook, client, endpoint, answer):
    """A 500, as upstream leaves it (PE-77); a next page elsewhere is not asked for (PE-89)."""
    facebook.answers[endpoint] = answer
    assert client.post(SOURCES, NEW, format="json").status_code == 500
    assert stored() == [[], [], []]
    assert all(url.startswith(f"{ROOT}/") for url, _, _ in facebook.sent)


def test_a_source_that_is_refused_asks_nothing(facebook, client, source):
    assert client.post(SOURCES, {**NEW, "name": "acme"}, format="json").status_code == 409
    clash = {**NEW, "facebook_lead_form": "form-1"}
    assert client.post(SOURCES, clash, format="json").status_code == 417
    assert client.post(SOURCES, {**NEW, "type": "Other"}, format="json").status_code == 417
    assert facebook.sent == []


def test_when_nothing_is_fetched(facebook, client, settings):
    """No token, an update, the switch off: stored, and nothing is asked."""
    assert client.post(SOURCES, {"name": "no-token"}, format="json").status_code == 200
    changed = client.patch(f"{SOURCES}no-token/", {"access_token": "user-token"}, format="json")
    assert changed.status_code == 200
    settings.ENABLE_FACEBOOK_LEAD_SYNC = False
    assert client.post(SOURCES, NEW, format="json").status_code == 200
    assert facebook.sent == []
    assert stored() == [[], [], ["new", "no-token"]]


def test_a_next_address_goes_without_its_token(facebook):
    """R-82b 1: whatever the parameter's case, and each copy of it."""
    facebook.answers["x"] = {
        "data": [1],
        "paging": {"next": f"{ROOT}/x?Access_Token=t1&after=1&ACCESS_TOKEN=t2&access_token=t3"},
    }
    facebook.answers["x?after=1"] = {"data": [2]}
    assert graph.get_all("x", "t") == ([1, 2], True)


@pytest.mark.parametrize(
    "said,kept",
    [
        ("Invalid OAuth access token", "Invalid OAuth access token"),
        ("Token user-token has expired", "Token [REDACTED] has expired"),
        (
            "Failed: https://graph.facebook.com/me?fields=id&Access_Token=abc&x=1",
            "Failed: https://graph.facebook.com/me?fields=id&Access_Token=[REDACTED]&x=1",
        ),
        ("See https://ann:secret@example.com/a?b=1", "See https://[REDACTED]@example.com/a?b=1"),
        ({"message": "nested"}, "{'message': 'nested'}"),
    ],
)
def test_what_facebook_says_is_cleaned(facebook, said, kept):
    """R-82b 2."""
    facebook.answers["x"] = {"error": {"message": said}, "status": 400}
    with pytest.raises(graph.FacebookApiError) as raised:
        graph.get("x", "user-token")
    assert str(raised.value) == kept


def test_the_page_limit(facebook, monkeypatch):
    """`get_all` says whether it read everything."""
    monkeypatch.setattr(graph, "MAX_PAGES", 2)
    facebook.answers["x"] = {"data": [1], "paging": {"next": f"{ROOT}/x?after=1"}}
    facebook.answers["x?after=1"] = {"data": [2], "paging": {"next": f"{ROOT}/x?after=2"}}
    assert graph.get_all("x", "t") == ([1, 2], False)
    facebook.answers["x?after=1"] = {"data": [2]}
    assert graph.get_all("x", "t") == ([1, 2], True)
