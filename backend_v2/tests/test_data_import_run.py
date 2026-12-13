"""Running CSV Data Imports through the routes and the worker (specs/DATA_IMPORT.md §3.6, §5;
di-3).

Ported from ``backend/tests/test_data_import_run.py`` (S14): the 15 old tests with their
expected answers. ``form_start_import`` is ``POST /api/v1/data-imports/<name>/start/`` and
``get_import_logs`` is ``GET /api/v1/data-imports/<name>/logs/``; the test settings run tasks
eagerly, so a start runs the job inside the request, as in the old tests. The old task
``start_data_import_task(data_import, user)`` is ``core.tasks.start_data_import(data_import,
user_name, claimed_at)``: it owns the claim ``start/`` took (A-199). The old patch points
``run.client_insert`` and ``run.publish`` are ``services.write_row`` and
``core.realtime.publish``. The "New" lead status is ``sales/0002``'s, where the old tests made it.

Then the new cases: the worker's six states, each called directly (A-201); a claim whose
microseconds are not zero; each of the six doctypes imported with one row its own create
refuses; a failed row leaving no document and no success log; the routes' verbs.
"""

from __future__ import annotations

import json
from datetime import timedelta
from unittest.mock import patch

import pytest
from billiard.exceptions import SoftTimeLimitExceeded
from django.contrib.auth.models import Group
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import OperationalError, connection
from django.utils import timezone

from activities.files import path_for_url
from activities.models import (
    ASSIGNMENT_DAYS,
    AssignmentRule,
    AssignmentRuleDay,
    AssignmentRuleUser,
    CRMCallLog,
    CRMTask,
    ToDo,
)
from configuration.models import FCRMSettings
from contacts.models import Contact, CRMOrganization
from core.data_import import services
from core.models import DataImport, DataImportLog
from core.resources import routed_rule_map
from core.tasks import start_data_import
from sales.models import CRMDeal, CRMLead

pytestmark = pytest.mark.django_db

IMPORTS = "/api/v1/data-imports/"
UPLOAD = "/api/v1/files/upload/"


@pytest.fixture
def media(settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path
    return tmp_path


@pytest.fixture
def system_manager(make_user):
    return make_user("sysmgr-run@example.com", first_name="System", roles=["System Manager"])


@pytest.fixture
def sales_manager(make_user):
    return make_user("salesmgr-run@example.com", roles=["Sales Manager"])


def _upload(client, content: bytes, name="import.csv"):
    response = client.post(
        UPLOAD,
        {"file": SimpleUploadedFile(name, content, content_type="text/csv"), "is_private": 1},
        format="multipart",
    )
    assert response.status_code == 200, response.content[:500]
    return response.json()["message"]["file_url"]


def _import(client, content: bytes, doctype="Contact"):
    file_url = _upload(client, content)
    response = client.post(
        IMPORTS,
        {
            "reference_doctype": doctype,
            "import_type": "Insert New Records",
            "mute_emails": True,
            "status": "Pending",
            "google_sheets_url": "",
            "import_file": file_url,
        },
        format="json",
    )
    assert response.status_code == 200, response.content[:500]
    return response.json()["message"]["name"]


def _record(name):
    return f"{IMPORTS}{name}/"


def _start(client, name):
    return client.post(f"{_record(name)}start/", {}, format="json")


def _logs(client, name):
    return client.get(f"{_record(name)}logs/")


def _assignment_rule(name, user, administrator):
    rule = AssignmentRule(
        name=name,
        document_type="CRM Lead",
        rule="Round Robin",
        priority=0,
        assign_condition="editor condition",
        assign_condition_json=json.dumps([["first_name", "equals", "Assigned"]]),
    )
    rule.save(user=administrator)
    for idx, day in enumerate(ASSIGNMENT_DAYS, 1):
        AssignmentRuleDay(
            parent=rule.pk, parenttype="Assignment Rule", parentfield="assignment_days", idx=idx, day=day,
        ).save(user=administrator)
    AssignmentRuleUser(
        parent=rule.pk, parenttype="Assignment Rule", parentfield="users", idx=1, user=user, weight=1,
    ).save(user=administrator)
    return rule


def test_clean_contact_import_and_log_wire_shape(api_as, system_manager, media):
    client = api_as(system_manager)
    name = _import(
        client,
        b"First Name,email_ids.email_id,phone_nos.phone\n"
        b"Ada,ada-import@example.com,+1 555 0100\n",
    )

    response = _start(client, name)
    assert response.status_code == 200, response.content[:500]
    assert response.json()["message"] is True
    assert DataImport.objects.get(pk=name).status == "Success", DataImportLog.objects.get(
        data_import=name
    ).exception
    contact = Contact.objects.get(first_name="Ada")
    assert contact.email_id == "ada-import@example.com"
    assert contact.phone == "+1 555 0100"

    response = _logs(client, name)
    assert response.status_code == 200
    assert response.json()["message"] == [
        {
            "success": True,
            "docname": contact.name,
            "messages": None,
            "exception": "",
            "row_indexes": "[2]",
        }
    ]


@pytest.mark.parametrize(
    ("doctype", "content", "model"),
    [
        ("Contact", b"First Name\nManager Contact\n", Contact),
        ("CRM Lead", b"First Name\nManager Lead\n", CRMLead),
    ],
)
def test_system_manager_alone_can_import_target_doctypes(
    api_as, system_manager, media, doctype, content, model
):
    name = _import(api_as(system_manager), content, doctype)
    assert _start(api_as(system_manager), name).status_code == 200
    assert DataImport.objects.get(pk=name).status == "Success"
    assert model.objects.count() == 1


def test_blank_lead_owner_stays_blank(api_as, system_manager, media):
    client = api_as(system_manager)
    name = _import(client, b"First Name\nUnassigned\n", "CRM Lead")
    _start(client, name)
    assert CRMLead.objects.get(first_name="Unassigned").lead_owner_id is None


def test_matching_assignment_rule_still_assigns_imported_lead(
    api_as, system_manager, make_user, administrator, media
):
    assignee = make_user("import-assignee@example.com", roles=["Sales User"])
    _assignment_rule("Imported leads", assignee, administrator)

    client = api_as(system_manager)
    name = _import(client, b"First Name\nAssigned\n", "CRM Lead")
    _start(client, name)

    lead = CRMLead.objects.get(first_name="Assigned")
    assert lead.lead_owner_id == assignee.pk
    assert ToDo.objects.get(
        reference_type="CRM Lead", reference_name=lead.pk, status="Open"
    ).allocated_to_id == assignee.pk


def test_one_bad_row_retries_only_the_failure(api_as, system_manager, media):
    client = api_as(system_manager)
    name = _import(
        client,
        b"First Name,email_ids.email_id\nGood,good@example.com\nBad,not-an-email\n",
    )
    _start(client, name)
    document = DataImport.objects.get(pk=name)
    assert document.status == "Partial Success"
    failed = DataImportLog.objects.get(data_import=name, success=False)
    assert "valid email" in json.loads(failed.messages)[0]["message"].lower()

    path = path_for_url(document.import_file)
    path.write_bytes(
        b"First Name,email_ids.email_id\n"
        b"Good,good@example.com\nFixed,fixed@example.com\n"
    )
    _start(client, name)
    document.refresh_from_db()
    assert document.status == "Success"
    assert Contact.objects.filter(first_name="Good").count() == 1
    assert Contact.objects.filter(first_name="Fixed").count() == 1
    assert DataImportLog.objects.filter(data_import=name, success=False).count() == 0


def test_all_failures_and_child_only_payload_are_logged(api_as, system_manager, media):
    client = api_as(system_manager)
    name = _import(client, b"First Name,email_ids.email_id\nBad,not-an-email\n")
    _start(client, name)
    assert DataImport.objects.get(pk=name).status == "Error"

    child_only = _import(client, b"email_ids.email_id\nchild-only@example.com\n")
    _start(client, child_only)
    assert DataImport.objects.get(pk=child_only).status == "Error"
    log = DataImportLog.objects.get(data_import=child_only)
    assert not log.success
    assert log.row_indexes == "[2]"


def test_blocking_warnings_stop_without_changing_status(api_as, system_manager, media):
    client = api_as(system_manager)
    name = _import(client, b"First Name,Last Name\nShort\n")
    _start(client, name)
    document = DataImport.objects.get(pk=name)
    assert document.status == "Pending"
    assert json.loads(document.template_warnings)
    assert not DataImportLog.objects.filter(data_import=name).exists()
    assert not Contact.objects.exists()


def test_claim_lifecycle_stale_claim_and_queue_failure(api_as, system_manager, media):
    client = api_as(system_manager)
    name = _import(client, b"First Name\nQueued\n")
    with patch("core.tasks.start_data_import.delay") as delay:
        assert _start(client, name).json()["message"] is True
        assert _start(client, name).json()["message"] is False
        DataImport.objects.filter(pk=name).update(job_claimed_at=timezone.now() - timedelta(hours=4))
        assert _start(client, name).json()["message"] is True
        delay.side_effect = RuntimeError("queue down")
        DataImport.objects.filter(pk=name).update(job_claimed_at=None)
        with pytest.raises(RuntimeError, match="queue down"):
            _start(client, name)
    assert DataImport.objects.get(pk=name).job_claimed_at is None

    assert _start(client, name).json()["message"] is True
    assert DataImport.objects.get(pk=name).status == "Success"


def test_redelivery_and_busy_lock_do_nothing(api_as, system_manager, media):
    client = api_as(system_manager)
    name = _import(client, b"First Name\nOnce\n")
    _start(client, name)
    start_data_import.run(name, system_manager.name, timezone.now().isoformat())
    assert Contact.objects.filter(first_name="Once").count() == 1

    claimed_at = timezone.now()
    DataImport.objects.filter(pk=name).update(job_claimed_at=claimed_at)
    other_connection = connection.copy()
    try:
        with other_connection.cursor() as cursor:
            cursor.execute("SELECT pg_advisory_lock(hashtext(%s))", [name])
        start_data_import.run(name, system_manager.name, claimed_at.isoformat())
    finally:
        with other_connection.cursor() as cursor:
            cursor.execute("SELECT pg_advisory_unlock(hashtext(%s))", [name])
        other_connection.close()
    assert DataImport.objects.get(pk=name).job_claimed_at is not None
    assert Contact.objects.filter(first_name="Once").count() == 1


def test_crash_between_rows_resumes_without_duplicates(api_as, system_manager, media):
    client = api_as(system_manager)
    name = _import(client, b"First Name\nFirst\nSecond\nThird\n")
    claimed_at = timezone.now()
    DataImport.objects.filter(pk=name).update(job_claimed_at=claimed_at)

    real_write = services.write_row
    calls = 0

    def crash_on_second(*args, **kwargs):
        nonlocal calls
        calls += 1
        if calls == 2:
            raise KeyboardInterrupt("worker stopped")
        return real_write(*args, **kwargs)

    with patch("core.data_import.services.write_row", side_effect=crash_on_second):
        with pytest.raises(KeyboardInterrupt, match="worker stopped"):
            start_data_import.run(name, system_manager.name, claimed_at.isoformat())

    assert Contact.objects.filter(first_name="First").count() == 1
    assert DataImport.objects.get(pk=name).status == "Partial Success"

    assert _start(client, name).json()["message"] is True
    assert DataImport.objects.get(pk=name).status == "Success"
    for first_name in ("First", "Second", "Third"):
        assert Contact.objects.filter(first_name=first_name).count() == 1


def test_timeout_during_row_is_terminal_and_later_run_resumes(api_as, system_manager, media):
    client = api_as(system_manager)
    name = _import(client, b"First Name\nBefore Timeout\nTimed Out Row\n")

    real_write = services.write_row
    calls = 0

    def timeout_on_second(*args, **kwargs):
        nonlocal calls
        calls += 1
        if calls == 2:
            raise SoftTimeLimitExceeded()
        return real_write(*args, **kwargs)

    with (
        patch("core.data_import.services.write_row", side_effect=timeout_on_second),
        patch("core.realtime.publish") as publish,
    ):
        assert _start(client, name).json()["message"] is True

    document = DataImport.objects.get(pk=name)
    assert document.status == "Timed Out"
    assert document.job_claimed_at is None
    assert Contact.objects.filter(first_name="Before Timeout").count() == 1
    assert not Contact.objects.filter(first_name="Timed Out Row").exists()
    assert list(
        DataImportLog.objects.filter(data_import=name).values_list("success", "row_indexes")
    ) == [(True, "[2]")]
    publish.assert_called_once_with("data_import_refresh", {"data_import": name})

    assert _start(client, name).json()["message"] is True
    document.refresh_from_db()
    assert document.status == "Success"
    for first_name in ("Before Timeout", "Timed Out Row"):
        assert Contact.objects.filter(first_name=first_name).count() == 1


def test_run_status_write_advances_stored_modified(api_as, system_manager, media):
    client = api_as(system_manager)
    name = _import(client, b"First Name\nNewer Import\n")
    old_modified = timezone.now() - timedelta(days=1)
    DataImport.objects.filter(pk=name).update(modified=old_modified)

    assert _start(client, name).json()["message"] is True

    document = DataImport.objects.get(pk=name)
    assert document.status == "Success"
    assert document.modified > old_modified
    assert document.modified_by_id == system_manager.pk


def test_sales_manager_is_refused_both_methods(api_as, system_manager, sales_manager, media):
    name = _import(api_as(system_manager), b"First Name\nPrivate\n")
    sales = api_as(sales_manager)
    assert _start(sales, name).status_code == 403
    assert _logs(sales, name).status_code == 403


def test_worker_rechecks_roles_and_publishes_failure(api_as, system_manager, media):
    client = api_as(system_manager)
    name = _import(client, b"First Name\nForbidden Later\n")
    with patch("core.tasks.start_data_import.delay") as delay:
        assert _start(client, name).json()["message"] is True
    claimed_at = delay.call_args.args[2]
    system_manager.groups.remove(Group.objects.get(name="System Manager"))

    with patch("core.realtime.publish") as publish:
        start_data_import.run(name, system_manager.name, claimed_at)
    document = DataImport.objects.get(pk=name)
    assert document.status == "Error"
    assert document.job_claimed_at is None
    assert not Contact.objects.filter(first_name="Forbidden Later").exists()
    publish.assert_called_once_with("data_import_refresh", {"data_import": name})


def test_success_publishes_refresh(api_as, system_manager, media):
    client = api_as(system_manager)
    name = _import(client, b"First Name\nRefresh\n")
    with patch("core.realtime.publish") as publish:
        assert _start(client, name).json()["message"] is True
    publish.assert_called_once_with("data_import_refresh", {"data_import": name})


# --- New: the routes ------------------------------------------------------------------------


def test_start_queues_the_owned_claim_and_the_requesting_user(api_as, system_manager, media):
    client = api_as(system_manager)
    name = _import(client, b"First Name\nQueued\n")
    with patch("core.tasks.start_data_import.delay") as delay:
        assert _start(client, name).json() == {"message": True}
    stored = DataImport.objects.get(pk=name).job_claimed_at
    delay.assert_called_once_with(name, system_manager.name, stored.isoformat())


def test_the_routes_answer_their_verbs_only(api_as, system_manager, media):
    client = api_as(system_manager)
    name = _import(client, b"First Name\nVerbs\n")
    assert client.get(f"{_record(name)}start/").status_code == 405
    assert client.post(f"{_record(name)}logs/", {}, format="json").status_code == 405
    for route in ("start/", "logs/"):
        missing = (client.post if route == "start/" else client.get)(f"{IMPORTS}Contact Import on nothing/{route}")
        assert missing.status_code == 404
        assert missing.json()["message"] == "Data Import Contact Import on nothing not found"


def test_refusals_name_the_verb(api_as, system_manager, sales_manager, media):
    name = _import(api_as(system_manager), b"First Name\nPrivate\n")
    sales = api_as(sales_manager)
    started = _start(sales, name)
    assert started.json()["message"] == f"Not permitted to write Data Import {name}"
    assert _logs(sales, name).json()["message"] == f"Not permitted to read Data Import {name}"
    assert DataImport.objects.get(pk=name).job_claimed_at is None


# --- New: the worker's six states, called directly (A-201) -----------------------------------


def _claimed(name, *, microsecond=123456):
    claimed_at = timezone.now().replace(microsecond=microsecond)
    DataImport.objects.filter(pk=name).update(job_claimed_at=claimed_at)
    return claimed_at


def test_state_2_a_deleted_import_does_nothing(api_as, system_manager, media):
    name = _import(api_as(system_manager), b"First Name\nGone\n")
    claimed_at = _claimed(name)
    DataImport.objects.filter(pk=name).delete()
    with patch("core.realtime.publish") as publish:
        start_data_import.run(name, system_manager.name, claimed_at.isoformat())
    publish.assert_not_called()
    assert not Contact.objects.exists()


def test_state_3_a_stale_delivery_leaves_the_newer_claim(api_as, system_manager, media):
    name = _import(api_as(system_manager), b"First Name\nStale\n")
    stale = timezone.now() - timedelta(hours=4)
    current = _claimed(name)
    with patch("core.realtime.publish") as publish:
        start_data_import.run(name, system_manager.name, stale.isoformat())
    publish.assert_not_called()
    document = DataImport.objects.get(pk=name)
    assert (document.job_claimed_at, document.status) == (current, "Pending")
    assert not Contact.objects.exists()


@pytest.mark.parametrize("requester", ["disabled", "gone"])
def test_state_4_a_disabled_or_gone_requester_ends_the_import_as_error(
    api_as, system_manager, make_user, media, requester
):
    name = _import(api_as(system_manager), b"First Name\nNobody\n")
    claimed_at = _claimed(name)
    user_name = "gone-importer@example.com"
    if requester == "disabled":
        disabled = make_user("disabled-importer@example.com", roles=["System Manager"])
        disabled.enabled = False
        disabled.save(update_fields=["enabled"])
        user_name = disabled.name
    with patch("core.realtime.publish") as publish:
        start_data_import.run(name, user_name, claimed_at.isoformat())
    document = DataImport.objects.get(pk=name)
    assert (document.status, document.job_claimed_at) == ("Error", None)
    assert not Contact.objects.exists()
    assert not DataImportLog.objects.filter(data_import=name).exists()
    publish.assert_called_once_with("data_import_refresh", {"data_import": name})


def test_state_6_runs_under_a_claim_with_microseconds(api_as, system_manager, media):
    name = _import(api_as(system_manager), b"First Name\nMicro\n")
    claimed_at = _claimed(name, microsecond=987654)
    with patch("core.realtime.publish") as publish:
        start_data_import.run(name, system_manager.name, claimed_at.isoformat())
    document = DataImport.objects.get(pk=name)
    assert (document.status, document.job_claimed_at, document.modified_by_id) == (
        "Success", None, system_manager.pk,
    )
    assert Contact.objects.filter(first_name="Micro").count() == 1
    publish.assert_called_once_with("data_import_refresh", {"data_import": name})


def test_release_clears_only_the_owned_claim(api_as, system_manager, media):
    name = _import(api_as(system_manager), b"First Name\nOwned\n")
    current = _claimed(name)
    services.release(name, current - timedelta(seconds=1))
    assert DataImport.objects.get(pk=name).job_claimed_at == current
    services.release(name, current)
    assert DataImport.objects.get(pk=name).job_claimed_at is None


# --- New: the six doctypes through their own create path ---------------------------------------


SIX = {
    "CRM Lead": (
        b"First Name,Website\nImported Lead,\n,imported.example.com\n",
        CRMLead,
        ["A Lead requires either a person's name or an organization's name"],
    ),
    "CRM Deal": (
        b"Expected Deal Value,Expected Closure Date\n100,2026-12-31\n,2026-12-31\n",
        CRMDeal,
        ["Expected deal value is required."],
    ),
    "Contact": (
        b"First Name,Designation\nImported Contact,\n,Engineer\n",
        Contact,
        ["No Name Specified for Contact"],
    ),
    "CRM Organization": (
        b"Organization Name,Website\nImported Org,\n,org.example.com\n",
        CRMOrganization,
        ["Organization Name is required"],
    ),
    "CRM Task": (
        b"Title,Description\nImported Task,\n,only a description\n",
        CRMTask,
        ["title: This field is required."],
    ),
    "CRM Call Log": (
        b"Status,Type,From Number,To Number\nCompleted,Incoming,+111,+222\n,,,+333\n",
        CRMCallLog,
        ["from: This field is required.", "status: This field is required.", "type: This field is required."],
    ),
}


@pytest.mark.parametrize("doctype", list(SIX))
def test_each_doctype_imports_through_its_own_create_path(api_as, system_manager, administrator, media, doctype):
    content, model, refused_messages = SIX[doctype]
    if doctype == "CRM Deal":
        settings = FCRMSettings.load_or_create(user=administrator)
        settings.enable_forecasting = True
        settings.save(user=administrator)
    before = model.objects.count()
    client = api_as(system_manager)
    name = _import(client, content, doctype)
    assert _start(client, name).json() == {"message": True}

    logs = list(DataImportLog.objects.filter(data_import=name).order_by("log_index"))
    assert [log.success for log in logs] == [True, False], [log.exception[-300:] for log in logs]
    assert DataImport.objects.get(pk=name).status == "Partial Success"
    created = model.objects.get(pk=logs[0].docname)
    assert created.owner_id == system_manager.pk
    assert model.objects.count() == before + 1
    assert [item["message"] for item in json.loads(logs[1].messages)] == refused_messages, logs[1].exception[-300:]


def test_a_refused_row_leaves_no_document_and_no_success_log(api_as, system_manager, media):
    client = api_as(system_manager)
    name = _import(client, b"First Name\nKept\nLost\n")
    real_write = services.write_row

    def write_then_fail(doctype, values, *, user):
        created = real_write(doctype, values, user=user)
        if values.get("first_name") == "Lost":
            raise RuntimeError("after the save")
        return created

    with patch("core.data_import.services.write_row", side_effect=write_then_fail):
        _start(client, name)
    assert list(Contact.objects.values_list("first_name", flat=True)) == ["Kept"]
    # An exception that is neither the API's nor the serializer's has no message for the log,
    # only its traceback (old `run.py:79-86`).
    assert list(
        DataImportLog.objects.filter(data_import=name).order_by("log_index").values_list("success", "messages")
    ) == [(True, None), (False, "[]")]
    failed = DataImportLog.objects.get(data_import=name, success=False)
    assert "RuntimeError: after the save" in failed.exception


# --- New: what the review added (R-78) -----------------------------------------------------------


@pytest.mark.parametrize("failing", ["after the success log", "during the first status write"])
def test_the_document_its_success_log_and_the_first_status_roll_back_together(
    api_as, system_manager, media, failing
):
    client = api_as(system_manager)
    name = _import(client, b"First Name\nLost\nKept\n")
    real_log, real_save = services._create_log, services._save_job_field
    seen = []
    failed = False

    def stored():
        return (
            DataImport.objects.get(pk=name).status,
            list(Contact.objects.values_list("first_name", flat=True)),
            list(DataImportLog.objects.filter(data_import=name).values_list("success", "row_indexes")),
        )

    def log(*args, **details):
        nonlocal failed
        if not details["success"]:
            # What is stored when the failure is logged: nothing of the refused row.
            seen.append(stored())
        row = real_log(*args, **details)
        if details["success"] and failing == "after the success log" and not failed:
            failed = True
            raise RuntimeError("after the success log")
        return row

    def save(document, field, value, *, user):
        nonlocal failed
        real_save(document, field, value, user=user)
        if value == "Partial Success" and failing == "during the first status write" and not failed:
            failed = True
            raise RuntimeError("during the first status write")

    with (
        patch("core.data_import.services._create_log", side_effect=log),
        patch("core.data_import.services._save_job_field", side_effect=save),
    ):
        assert _start(client, name).json() == {"message": True}

    assert failed
    assert seen == [("Pending", [], [])]
    assert stored() == ("Partial Success", ["Kept"], [(False, "[2]"), (True, "[3]")])


def test_a_target_whose_create_rule_refuses_the_importer_logs_its_sentence(api_as, system_manager, media):
    viewset = routed_rule_map()[Contact]
    real_rule = viewset.has_object_rule
    client = api_as(system_manager)
    name = _import(client, b"First Name\nRefused\n")

    def refuse_create(user, document, ptype):
        return False if ptype == "create" else real_rule(user, document, ptype)

    with patch.object(viewset, "has_object_rule", staticmethod(refuse_create)):
        assert _start(client, name).json() == {"message": True}

    assert not Contact.objects.exists()
    assert DataImport.objects.get(pk=name).status == "Error"
    log = DataImportLog.objects.get(data_import=name)
    assert (log.success, log.docname, log.row_indexes) == (False, "", "[2]")
    assert json.loads(log.messages) == [{"message": "Not permitted to create Contact"}]


def test_a_warning_of_type_warning_stops_the_import_and_an_info_one_is_not_stored(api_as, system_manager, media):
    client = api_as(system_manager)
    name = _import(client, b"First Name\nWarned\n")
    blocking = {"col": 1, "message": "Blocking", "type": "warning"}
    warnings = [{"col": 1, "message": "Advisory", "type": "info"}, blocking]
    with patch("core.data_import.importer.ImportFile.get_warnings", return_value=warnings):
        assert _start(client, name).json() == {"message": True}
    document = DataImport.objects.get(pk=name)
    assert (document.status, json.loads(document.template_warnings)) == ("Pending", [blocking])
    assert not Contact.objects.exists()
    assert not DataImportLog.objects.filter(data_import=name).exists()


def test_fewer_successes_than_documents_with_no_failure_ends_pending(api_as, system_manager, media):
    # One logged success covers both rows of a file that now holds two documents: both are
    # skipped, so there is one success, no failure and two documents (old `run.py:179-188`).
    client = api_as(system_manager)
    name = _import(client, b"First Name\nOne\nTwo\n")
    DataImportLog(data_import=name, log_index=0, success=True, row_indexes="[2, 3]").save(user=system_manager)
    DataImport.objects.filter(pk=name).update(status="Partial Success")
    assert _start(client, name).json() == {"message": True}
    assert DataImport.objects.get(pk=name).status == "Pending"
    assert not Contact.objects.exists()
    assert DataImportLog.objects.filter(data_import=name).count() == 1


def _another_session_can_lock(name) -> bool:
    other_connection = connection.copy()
    try:
        with other_connection.cursor() as cursor:
            cursor.execute("SELECT pg_try_advisory_lock(hashtext(%s))", [name])
            return bool(cursor.fetchone()[0])
    finally:
        # Closing the session releases whatever it took.
        other_connection.close()


def test_an_exception_right_after_the_lock_query_leaves_no_lock(api_as, system_manager, media):
    name = _import(api_as(system_manager), b"First Name\nLocked\n")
    claimed_at = _claimed(name)
    real_try = services._try_lock

    def take_then_raise(locked):
        assert real_try(locked) is True
        assert not _another_session_can_lock(locked)
        raise SoftTimeLimitExceeded()

    with patch("core.data_import.services._try_lock", side_effect=take_then_raise):
        with pytest.raises(SoftTimeLimitExceeded):
            start_data_import.run(name, system_manager.name, claimed_at.isoformat())
    assert _another_session_can_lock(name)
    assert not Contact.objects.exists()


def test_a_failed_unlock_closes_the_session_that_holds_the_lock():
    with patch("core.data_import.services.connection") as session:
        session.cursor.side_effect = OperationalError("the query was cut off")
        services._unlock("Contact Import on anything")
    session.close.assert_called_once_with()
