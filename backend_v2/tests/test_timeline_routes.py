"""The timeline, comment and like routes for every caller (specs/ACTIVITIES.md §6 matrix, the act-8
row; act-8).

`activities/` and `comments/` follow the Lead and Deal rules (a CRM role first, PE-50, then the
hierarchy rule); `toggle-like/` follows each resource's own rule for read. The callers are the
SALES matrix's, over the rep's lead and deal with the hierarchy on (`world`, `_caller` and
`CALLERS` from `test_file_protection.py`, as `test_upload_resources.py` takes them): (a) no CRM
role, (e) a Cancelled assignment and (g) a sibling peer may not read the parent; the others may
read and write it (the Lead and Deal rules do not split read from write). Asserted: the status,
the body, and the rows after it: a comment created or not, `_liked_by` changed or not.

- `activities/`: a reader gets the five lists; a refused caller 403 "Not permitted" (the old
  `_require_readable`), a missing record 404 "Document not found".
- `comments/`: a writer gets the comment's data and the row; a refused caller 403 "No permission
  for {doctype} {name}", no row; a missing record 404 "{doctype} {name} not found".
- `toggle-like/`: a reader gets the new list and the column; a refused caller 403 "No permission
  for {doctype} {name}", the column unchanged. Also on a contact, an organization, a task and a
  call log, for five callers (PE-29, PE-55: each needs a CRM role).

New tests: the old suite tests these paths with one caller each (`test_timeline.py`).
"""

from urllib.parse import quote

import pytest

from activities.models import Comment, CRMCallLog, CRMTask
from contacts.models import Contact, CRMOrganization
from sales.models import CRMDeal, CRMLead
# The File matrix's `world` fixture (the hierarchy, the rep's lead and deal).
from tests.test_file_protection import CALLERS, _caller, world  # noqa: F401

pytestmark = pytest.mark.django_db

RESOURCE = {"lead": ("leads", CRMLead, "CRM Lead"), "deal": ("deals", CRMDeal, "CRM Deal")}
ROUTES = ("activities", "comments", "toggle-like")
CONTENT = "<p>ZZ matrix comment</p>"


def at(prefix, name, action):
    return f"/api/v1/{prefix}/{quote(str(name))}/{action}/"


def _call(client, route, prefix, name):
    url = at(prefix, name, route)
    if route == "activities":
        return client.get(url)
    if route == "comments":
        return client.post(url, {"content": CONTENT}, format="json")
    return client.post(url, {"add": "Yes"}, format="json")


def _check_allowed(route, response, user, kind, record, comments, liked):
    assert response.status_code == 200, (route, response.content[:300])
    message = response.json()["message"]
    if route == "activities":
        assert len(message) == 5, route
        created = [a["data"] for a in message[0] if a["activity_type"] == "creation"]
        assert created == [f"created this {kind}"], route
    elif route == "comments":
        assert (message["reference_name"], message["content"], message["owner"]) == (record.name, CONTENT, user.name)
        assert [(c.owner_id, c.comment_email) for c in comments] == [(user.name, user.name)]
    else:
        assert message == [user.name]
        assert liked == [user.name]


def _check_refused(route, response, doctype, record, comments, liked):
    assert response.status_code == 403, (route, response.content[:300])
    body = response.json()
    assert body["exc_type"] == "PermissionError", route
    expected = "Not permitted" if route == "activities" else f"No permission for {doctype} {record.name}"
    assert body["message"] == expected, route
    assert not comments, route
    assert liked == [], route


@pytest.mark.parametrize("kind", ["lead", "deal"])
@pytest.mark.parametrize("caller", list(CALLERS))
def test_every_timeline_route_for_each_caller(world, administrator, make_user, api_as, caller, kind):  # noqa: F811
    user = _caller(caller, world, administrator, make_user)
    client = api_as(user)
    prefix, model, doctype = RESOURCE[kind]
    record = world[kind]
    for route in ROUTES:
        response = _call(client, route, prefix, record.name)
        comments = list(
            Comment.objects.filter(
                reference_doctype=doctype, reference_name=record.name, comment_type="Comment", content=CONTENT
            )
        )
        liked = model.objects.get(pk=record.pk)._liked_by
        if CALLERS[caller]:
            _check_allowed(route, response, user, kind, record, comments, liked)
        else:
            _check_refused(route, response, doctype, record, comments, liked)


@pytest.mark.parametrize("kind", ["lead", "deal"])
def test_a_missing_record_on_each_route(world, api_as, kind):  # noqa: F811
    """`activities/` keeps the old "Document not found"; `comments/` and `toggle-like/` the
    record route's "{doctype} {name} not found" (old `comment.py:141-142`, `client.py:99-101`)."""
    prefix, _model, doctype = RESOURCE[kind]
    client = api_as(world["users"]["rep"])
    missing = f"ZZ-{kind.upper()}-MISSING"
    for route in ROUTES:
        response = _call(client, route, prefix, missing)
        assert response.status_code == 404, (route, response.content[:300])
        expected = "Document not found" if route == "activities" else f"{doctype} {missing} not found"
        assert response.json()["message"] == expected, route
    assert not Comment.objects.filter(reference_name=missing).exists()


@pytest.mark.parametrize("kind", ["lead", "deal"])
def test_each_route_serves_its_one_method(world, api_as, kind):  # noqa: F811
    """`activities/` is GET only (a read, API_CONTRACT §5; the old path also took POST);
    `comments/` and `toggle-like/` POST only, as the old paths."""
    prefix, model, _doctype = RESOURCE[kind]
    record = world[kind]
    client = api_as(world["users"]["rep"])
    assert client.post(at(prefix, record.name, "activities"), {}, format="json").status_code == 405
    for route in ("comments", "toggle-like"):
        assert client.get(at(prefix, record.name, route)).status_code == 405, route
    assert not Comment.objects.filter(reference_name=record.name, comment_type="Comment").exists()
    assert model.objects.get(pk=record.pk)._liked_by == []


@pytest.mark.parametrize("kind", ["lead", "deal"])
def test_signed_out_is_401_on_each_route(world, api, kind):  # noqa: F811
    prefix, model, _doctype = RESOURCE[kind]
    record = world[kind]
    for route in ROUTES:
        assert _call(api, route, prefix, record.name).status_code == 401, route
    assert not Comment.objects.filter(reference_name=record.name, comment_type="Comment").exists()
    assert model.objects.get(pk=record.pk)._liked_by == []


def _other_targets(administrator):
    """A record on each of the other four resources with a like."""
    contact = Contact.objects.create_for_user(user=administrator, first_name="ZZ Like")
    organization = CRMOrganization(organization_name="ZZ Like Org")
    organization.save(user=administrator)
    task = CRMTask(title="ZZ Like task")
    task.save(user=administrator)
    call = CRMCallLog(status="Completed", type="Outgoing", **{"from": "1", "to": "2"})
    call.save(user=administrator)
    return {
        "contacts": (contact, "Contact"),
        "organizations": (organization, "CRM Organization"),
        "tasks": (task, "CRM Task"),
        "call-logs": (call, "CRM Call Log"),
    }


#: Each of the four resources asks a CRM role for read (PE-29, PE-55): the caller with none is
#: refused; a Sales User, a Sales Manager outside the hierarchy, a System Manager and the
#: Administrator like (Codex R-63).
OTHER_FOUR_CALLERS = {
    "norole": False, "owner": True, "sales_manager_outside_tree": True, "sysmgr": True, "administrator": True,
}


@pytest.mark.parametrize("caller", list(OTHER_FOUR_CALLERS))
def test_toggle_like_on_the_other_four_resources(world, administrator, make_user, api_as, caller):  # noqa: F811
    """The answer and the stored `_liked_by`: the new list for a caller with a CRM role; 403 and
    the column unchanged for the caller with none."""
    user = _caller(caller, world, administrator, make_user)
    client = api_as(user)
    for prefix, (record, doctype) in _other_targets(administrator).items():
        response = client.post(at(prefix, record.pk, "toggle-like"), {"add": "Yes"}, format="json")
        liked = type(record).objects.get(pk=record.pk)._liked_by
        if OTHER_FOUR_CALLERS[caller]:
            assert response.status_code == 200, (prefix, response.content[:300])
            assert response.json()["message"] == [user.name], prefix
            assert liked == [user.name], prefix
        else:
            assert response.status_code == 403, (prefix, response.content[:300])
            assert response.json()["message"] == f"No permission for {doctype} {record.pk}", prefix
            assert liked == [], prefix


def test_toggle_like_on_a_missing_record_of_the_other_four(world, api_as):  # noqa: F811
    client = api_as(world["users"]["rep"])
    for prefix, doctype in (
        ("contacts", "Contact"), ("organizations", "CRM Organization"), ("tasks", "CRM Task"),
        ("call-logs", "CRM Call Log"),
    ):
        missing = "999999" if prefix == "tasks" else "zz-missing"
        response = client.post(at(prefix, missing, "toggle-like"), {"add": "Yes"}, format="json")
        assert response.status_code == 404, (prefix, response.content[:300])
        assert response.json()["message"] == f"{doctype} {missing} not found", prefix
