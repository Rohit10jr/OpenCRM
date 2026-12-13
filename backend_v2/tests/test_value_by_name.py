"""`GET <resource>/value/` with a document's bare name in `filters` (PE-99).

`filters` is read as JSON, so a name that reads as a number is kept as the text it was sent as,
as upstream's `get_safe_filters` (version-15 `frappe/utils/__init__.py:944-954`, its cases at
`frappe/tests/test_utils.py:377-391`). CRM Task is named by a number and Tag by any text.
"""

import json

import pytest

from activities.models import CRMTask, Tag
from integrations.models import FailedLeadSyncLog
from sales.models import CRMLead

pytestmark = pytest.mark.django_db

TASKS = "/api/v1/tasks/value/"
TAGS = "/api/v1/tags/value/"
LEADS = "/api/v1/leads/value/"
LOGS = "/api/v1/failed-lead-sync-logs/value/"


@pytest.fixture
def client(api_as, administrator):
    return api_as(administrator)


@pytest.fixture
def task(administrator):
    for title in ("ZZ First", "ZZ Second"):
        row = CRMTask(title=title, status="Todo")
        row.save(user=administrator)
    return CRMTask.objects.get(title="ZZ First")


def value(client, path, filters, **more):
    response = client.get(path, {"fieldname": "name", "filters": filters, **more})
    assert response.status_code == 200, response.json()
    return response.json()["message"]


@pytest.mark.parametrize("name", ["3E002", "1E5", "2e10", "1.5", "Infinity", "NaN", "0", "0.0", "-7", "042"])
def test_a_bare_name_that_reads_as_a_number(client, administrator, name):
    for row in (name, "ZZ other"):
        Tag(name=row).save(user=administrator)
    assert value(client, TAGS, name) == {"name": name}
    Tag.objects.filter(pk=name).delete()
    assert value(client, TAGS, name) == {}
    assert value(client, TAGS, name, as_dict="false") is None


def test_a_task_by_its_number(client, task):
    assert value(client, TASKS, str(task.pk)) == {"name": task.pk}
    assert value(client, TASKS, json.dumps(str(task.pk))) == {"name": task.pk}


@pytest.mark.parametrize("written", [" {} ", "0{}", "+{}", "{}.0", "{}e0", "{}e3"])
def test_another_spelling_of_a_number_is_another_name(client, administrator, task, written):
    """R-85: only the number as it is written names the task; a tag may have any of them."""
    name = written.format(task.pk)
    assert value(client, TASKS, name) == value(client, TASKS, json.dumps(name)) == {}
    Tag.objects.bulk_create([Tag(name=name)])
    assert value(client, TAGS, name) == {"name": name}


def test_a_name_with_no_number_in_it(client, administrator, task):
    Tag(name="abc").save(user=administrator)
    for path, found in ((TASKS, {}), (TAGS, {"name": "abc"})):
        assert value(client, path, "abc") == value(client, path, '"abc"') == found


def test_a_filter_of_no_names(client, administrator, task):
    Tag(name="abc").save(user=administrator)
    for path in (TASKS, TAGS):
        assert value(client, path, json.dumps({"name": ["in", []]})) == {}


@pytest.mark.parametrize("name", ["0", "0.0", "1.5", "1e1", "NaN", "Infinity", "ZZ none", "9" * 30, '""'])
def test_no_task_has_that_name(client, task, name):
    assert value(client, TASKS, name) == {}


def test_a_refused_field_is_refused_whatever_the_name(client, task):
    answers = [
        client.get(TASKS, {"fieldname": "zz_no_such_field", "filters": name})
        for name in (json.dumps({"name": task.pk}), str(task.pk), "1.5")
    ]
    assert [answer.status_code for answer in answers] == [417, 417, 417]
    assert len({answer.json()["message"] for answer in answers}) == 1


def test_what_is_not_a_number_is_read_as_before(client, task):
    """A boolean is no name, null and an empty text are no filter, and a filter is a filter."""
    response = client.get(TASKS, {"fieldname": "name", "filters": "true"})
    assert (response.status_code, response.json()["message"]) == (
        400, "Unsupported filter shape: bool",
    )
    everything = value(client, TASKS, "")
    assert everything
    assert value(client, TASKS, "null") == value(client, TASKS, "false") == everything
    assert value(client, TASKS, json.dumps({"title": "ZZ First"})) == {"name": task.pk}
    assert value(client, TASKS, json.dumps([["title", "=", "ZZ First"]])) == {"name": task.pk}


def test_a_name_the_caller_may_not_read(api_as, make_user, alice, administrator, task):
    """The row rule comes first: a task for a caller with no CRM role, and a lead of another's
    that is named by a number, are answered as a name nobody has."""
    outsider = api_as(make_user("outsider@example.com"))
    assert value(outsider, TASKS, str(task.pk)) == value(outsider, TASKS, "ZZ none") == {}

    stranger = make_user("stranger@example.com", roles=["Sales User"])
    CRMLead(name="9104086683", first_name="ZZ Hidden", lead_owner=stranger).save(user=stranger)
    assert value(api_as(administrator), LEADS, "9104086683") == {"name": "9104086683"}
    assert value(api_as(alice), LEADS, "9104086683") == {}


@pytest.mark.parametrize("roles,seen", [
    ([], False), (["Sales User"], False), (["Sales Manager"], True), (["System Manager"], True),
    (None, True),
])
def test_a_failure_log_named_by_digits_is_the_managers(api_as, make_user, administrator, roles, seen):
    FailedLeadSyncLog(name="9104086683").save(user=administrator)
    user = administrator if roles is None else make_user("caller@example.com", roles=roles)
    assert value(api_as(user), LOGS, "9104086683") == ({"name": "9104086683"} if seen else {})
