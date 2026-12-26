"""The email routes for every caller (specs/ACTIVITIES.md §6 matrix, the act-9 row; act-9).

The callers are the SALES matrix's, over the rep's lead and deal with the hierarchy on (`world`,
`_caller` and `CALLERS` from `test_file_protection.py`, as `test_upload_resources.py` takes them):
(a) no CRM role, (e) a Cancelled assignment and (g) a sibling peer may not read the parent; the
others may read it.

- `send-email/` on a lead and a deal follows the record's rule for read (a CRM role first, PE-50,
  then the hierarchy rule): a reader gets `{"name", "emails_not_sent_to": ""}`, the row (saved as
  the caller, referencing the record, stamped as sent) and one message in the outbox; a refused
  caller 403 "No permission for {doctype} {name}", no row and no message; a missing record 404
  "{doctype} {name} not found".
- `communications/send-email/`, the send naming no record, asks for a CRM role first (PE-63),
  then nothing else, as `backend/`: the caller with no CRM role is 403 "Not permitted", no row
  and no message; every other caller records and sends.
- Email Template (PE-55): a CRM role reads (list, `search/`, `value/`, the record,
  `permissions/`, `list-view/`, `render/` by GET and POST); System Manager and Administrator
  also create, change, rename and delete; a caller with no CRM role lists nothing and is refused
  every record route and `render/`.

Asserted: the status, the body, and the rows after it (a Communication written or not, a
message sent or not; a template created, changed, renamed or deleted or not).

**No message leaves the machine.** Every send goes through the settings account, whose
connection is `get_connection()` under `EMAIL_BACKEND` = locmem (the settings fixture below);
a saved account's connection is patched to locmem as well.

New tests: the old suite tests these paths with one or two callers each (`test_email_make.py`,
`test_email_template*.py`).
"""

import json
from urllib.parse import quote

import pytest
from django.core import mail

from activities import mail as communication_service
from activities.models import Communication, EmailTemplate
# The File matrix's `world` fixture (the hierarchy, the rep's lead and deal).
from tests.test_file_protection import CALLERS, _caller, world  # noqa: F401

pytestmark = pytest.mark.django_db

RESOURCE = {"lead": ("leads", "CRM Lead"), "deal": ("deals", "CRM Deal")}
NO_RECORD = "/api/v1/communications/send-email/"
TEMPLATES = "/api/v1/email-templates/"
SUBJECT = "ZZ matrix mail"
TEMPLATE = "ZZ Matrix"
#: Email Template's writers (old `platform_docs.py:189-212`): System Manager and Administrator.
TEMPLATE_WRITERS = {"sysmgr", "administrator"}
#: Every permission the `permissions/` route answers.
PTYPES = ("read", "write", "delete", "create", "share", "print", "email")


@pytest.fixture(autouse=True)
def outgoing(settings, monkeypatch):
    """The settings account carries every send, through Django's locmem backend."""
    from django.core.mail.backends.locmem import EmailBackend

    settings.EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
    settings.EMAIL_HOST = "smtp.example.test"
    settings.DEFAULT_FROM_EMAIL = "notifications@example.test"
    settings.EMAIL_SENDER_NAME = "Frappe"
    settings.EMAIL_ALWAYS_USE_ACCOUNT_EMAIL_ID_AS_SENDER = False
    real = communication_service.open_backend
    monkeypatch.setattr(
        communication_service,
        "open_backend",
        lambda account: real(account) if getattr(account, "from_site_config", False) else EmailBackend(),
    )


def _payload():
    return {
        "subject": SUBJECT, "content": "<p>ZZ</p>", "recipients": "buyer@example.test",
        "send_email": 1, "now": 1,
    }


def _sent():
    return [message for message in mail.outbox if message.subject == SUBJECT]


def at(prefix, name, action):
    return f"/api/v1/{prefix}/{quote(str(name))}/{action}/"


# --- send-email/ on the rep's lead and deal -------------------------------------------------


@pytest.mark.parametrize("kind", ["lead", "deal"])
@pytest.mark.parametrize("caller", list(CALLERS))
def test_send_email_for_each_caller(world, administrator, make_user, api_as, caller, kind):  # noqa: F811
    user = _caller(caller, world, administrator, make_user)
    prefix, doctype = RESOURCE[kind]
    record = world[kind]
    response = api_as(user).post(at(prefix, record.name, "send-email"), _payload(), format="json")
    rows = list(Communication.objects.filter(reference_doctype=doctype, reference_name=record.name, subject=SUBJECT))
    if CALLERS[caller]:
        assert response.status_code == 200, (caller, response.content[:300])
        assert response.json()["message"] == {"name": rows[0].pk, "emails_not_sent_to": ""}
        assert [(row.owner_id, row.sent_or_received) for row in rows] == [(user.name, "Sent")]
        assert rows[0].communication_date is not None
        assert [message.to for message in _sent()] == [["buyer@example.test"]]
    else:
        assert response.status_code == 403, (caller, response.content[:300])
        body = response.json()
        assert body["exc_type"] == "PermissionError"
        assert body["message"] == f"No permission for {doctype} {record.name}"
        assert rows == []
        assert _sent() == []


@pytest.mark.parametrize("kind", ["lead", "deal"])
def test_send_email_on_a_missing_record(world, api_as, kind):  # noqa: F811
    prefix, doctype = RESOURCE[kind]
    missing = f"ZZ-{kind.upper()}-MISSING"
    response = api_as(world["users"]["rep"]).post(at(prefix, missing, "send-email"), _payload(), format="json")
    assert response.status_code == 404, response.content[:300]
    assert response.json()["message"] == f"{doctype} {missing} not found"
    assert not Communication.objects.filter(subject=SUBJECT).exists()
    assert _sent() == []


@pytest.mark.parametrize("kind", ["lead", "deal"])
def test_the_send_routes_serve_post_only(world, api_as, kind):  # noqa: F811
    """POST only, as the old path; a GET is 405 (PE-1)."""
    prefix, _doctype = RESOURCE[kind]
    client = api_as(world["users"]["rep"])
    assert client.get(at(prefix, world[kind].name, "send-email")).status_code == 405
    assert client.get(NO_RECORD).status_code == 405
    assert not Communication.objects.filter(subject=SUBJECT).exists()
    assert _sent() == []


@pytest.mark.parametrize("kind", ["lead", "deal"])
def test_signed_out_is_401_on_the_send_routes(world, api, kind):  # noqa: F811
    prefix, _doctype = RESOURCE[kind]
    assert api.post(at(prefix, world[kind].name, "send-email"), _payload(), format="json").status_code == 401
    assert api.post(NO_RECORD, _payload(), format="json").status_code == 401
    assert not Communication.objects.filter(subject=SUBJECT).exists()
    assert _sent() == []


def test_a_body_doctype_and_name_do_not_move_the_send(world, api_as):  # noqa: F811
    """The record is the URL's; `doctype` and `name` in the body are ignored on both routes."""
    rep = world["users"]["rep"]
    client = api_as(rep)
    other = {"doctype": "CRM Deal", "name": world["deal"].name}
    response = client.post(at("leads", world["lead"].name, "send-email"), {**_payload(), **other}, format="json")
    assert response.status_code == 200, response.content[:300]
    row = Communication.objects.get(pk=response.json()["message"]["name"])
    assert (row.reference_doctype, row.reference_name) == ("CRM Lead", world["lead"].name)
    response = client.post(NO_RECORD, {**_payload(), **other}, format="json")
    assert response.status_code == 200, response.content[:300]
    row = Communication.objects.get(pk=response.json()["message"]["name"])
    assert (row.reference_doctype, row.reference_name) == ("", "")


# --- communications/send-email/ (the send naming no record) ---------------------------------


@pytest.mark.parametrize("caller", list(CALLERS))
def test_the_send_naming_no_record_for_each_caller(world, administrator, make_user, api_as, caller):  # noqa: F811
    """PE-63: a send that names no record asks for a CRM role first; with one, nothing else is
    asked, as `backend/` (`api/communication.py:121-123`). The caller with no CRM role is 403
    "Not permitted", with no row written and nothing sent."""
    user = _caller(caller, world, administrator, make_user)
    response = api_as(user).post(NO_RECORD, _payload(), format="json")
    if caller == "norole":
        assert response.status_code == 403, response.content[:300]
        assert (response.json()["exc_type"], response.json()["message"]) == ("PermissionError", "Not permitted")
        assert not Communication.objects.filter(owner_id=user.name).exists()
        assert _sent() == []
        return
    assert response.status_code == 200, (caller, response.content[:300])
    row = Communication.objects.get(pk=response.json()["message"]["name"])
    assert (row.reference_doctype, row.reference_name, row.owner_id) == ("", "", user.name)
    assert row.communication_date is not None
    assert len(_sent()) == 1


# --- Email Template records (PE-55) ---------------------------------------------------------

TEMPLATE_ROUTES = (
    "list", "search_get", "search_post", "value", "read", "permissions", "list_view",
    "render_get", "render_post", "create", "patch", "rename", "delete",
)
WRITES = ("create", "patch", "rename", "delete")


def _template(administrator):
    EmailTemplate.objects.all().delete()
    row = EmailTemplate(name=TEMPLATE, subject="Hi {{ first_name }}", response="<p>{{ first_name }}</p>")
    row.save(user=administrator)
    return row


def _template_call(client, route):
    record = f"{TEMPLATES}{quote(TEMPLATE)}/"
    if route == "list":
        return client.get(TEMPLATES, {"fields": json.dumps(["name", "subject"])})
    if route == "search_get":
        return client.get(f"{TEMPLATES}search/", {"txt": TEMPLATE})
    if route == "search_post":
        return client.post(f"{TEMPLATES}search/", {"txt": TEMPLATE}, format="json")
    if route == "value":
        return client.get(f"{TEMPLATES}value/", {"fieldname": "subject", "filters": json.dumps({"name": TEMPLATE})})
    if route == "read":
        return client.get(record)
    if route == "permissions":
        return client.get(f"{record}permissions/")
    if route == "list_view":
        view = {"filters": {}, "order_by": "modified desc", "view": {"view_type": "list"}}
        return client.post(f"{TEMPLATES}list-view/", view, format="json")
    if route == "render_get":
        return client.get(f"{record}render/", {"doc": json.dumps({"first_name": "Ada"})})
    if route == "render_post":
        return client.post(f"{record}render/", {"doc": {"first_name": "Ada"}}, format="json")
    if route == "create":
        return client.post(TEMPLATES, {"name": "ZZ Created", "subject": "s", "response": "r"}, format="json")
    if route == "patch":
        return client.patch(record, {"subject": "Changed"}, format="json")
    if route == "rename":
        return client.post(f"{record}rename/", {"new_name": f"{TEMPLATE}-2"}, format="json")
    return client.delete(record)


def _check_template_allowed(route, response, writer):
    text = response.content.decode()
    assert response.status_code == 200, (route, text[:300])
    body = response.json()
    stored = EmailTemplate.objects.filter(pk=TEMPLATE).first()
    if route == "list":
        assert {"name": TEMPLATE, "subject": "Hi {{ first_name }}"} in body["message"]
    elif route.startswith("search"):
        assert TEMPLATE in [row["value"] for row in body["message"]], route
    elif route == "value":
        assert body["message"] == {"subject": "Hi {{ first_name }}"}
    elif route == "read":
        assert body["message"]["name"] == TEMPLATE
    elif route == "permissions":
        expected = {ptype: writer or ptype == "read" for ptype in PTYPES}
        assert body["message"]["permissions"] == expected
    elif route == "list_view":
        assert TEMPLATE in text
    elif route.startswith("render"):
        assert body["message"] == {"subject": "Hi Ada", "message": "<p>Ada</p>"}, route
    elif route == "create":
        assert body["message"]["name"] == "ZZ Created"
        assert EmailTemplate.objects.filter(pk="ZZ Created").exists()
    elif route == "patch":
        assert stored.subject == "Changed"
    elif route == "rename":
        assert body["message"] == f"{TEMPLATE}-2"
        assert stored is None and EmailTemplate.objects.filter(pk=f"{TEMPLATE}-2").exists()
    elif route == "delete":
        assert stored is None
    if route not in ("patch", "rename", "delete"):
        assert stored is not None and stored.subject == "Hi {{ first_name }}", route


def _check_template_refused(route, response):
    text = response.content.decode()
    body = response.json()
    stored = EmailTemplate.objects.get(pk=TEMPLATE)
    assert stored.subject == "Hi {{ first_name }}", route
    assert not EmailTemplate.objects.filter(pk="ZZ Created").exists(), route
    if route in ("list", "search_get", "search_post"):
        assert response.status_code == 200 and body["message"] == [], route
    elif route == "value":
        assert response.status_code == 200 and body["message"] == {}, route
    elif route == "list_view":
        assert response.status_code == 200, (route, text[:300])
        assert TEMPLATE not in text, route
    elif route == "rename":
        assert response.status_code == 417, text[:300]
        assert body["message"] == f"You need write permission on Email Template {TEMPLATE} to rename"
    elif route == "create":
        assert response.status_code == 403 and body["message"] == "Not permitted to create Email Template"
    else:
        assert response.status_code == 403, (route, text[:300])
        assert body["message"] == f"No permission for Email Template {TEMPLATE}", route


@pytest.mark.parametrize("caller", list(CALLERS))
def test_every_email_template_route_for_each_caller(world, administrator, make_user, api_as, caller):  # noqa: F811
    """A CRM role reads; System Manager and Administrator write; no CRM role, nothing."""
    client = api_as(_caller(caller, world, administrator, make_user))
    reader = caller != "norole"
    writer = caller in TEMPLATE_WRITERS
    for route in TEMPLATE_ROUTES:
        _template(administrator)
        response = _template_call(client, route)
        allowed = writer if route in WRITES else reader
        if allowed:
            _check_template_allowed(route, response, writer)
        else:
            _check_template_refused(route, response)


def test_render_on_a_missing_template(world, api_as):  # noqa: F811
    for method in ("get", "post"):
        response = getattr(api_as(world["users"]["rep"]), method)(f"{TEMPLATES}{quote('ZZ Nope')}/render/")
        assert response.status_code == 404, (method, response.content[:300])
        assert response.json()["message"] == "Email Template ZZ Nope not found", method


def test_render_needs_authentication(api, administrator):
    _template(administrator)
    assert api.get(f"{TEMPLATES}{quote(TEMPLATE)}/render/").status_code == 401
    assert api.post(f"{TEMPLATES}{quote(TEMPLATE)}/render/", {}, format="json").status_code == 401
