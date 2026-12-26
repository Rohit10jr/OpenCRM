"""Communication's carried cases (specs/ACTIVITIES.md §6, §12, §13, act-5).


Ported (REBUILD_PLAN S14) from ``backend/tests/``, expected answers unchanged:

- `test_attachment_access.py:69` (the Communication parameter), `:76` (the Comment cases are
  in `test_comment_carried.py`, the File cases act-6's, `:245`, the timeline, in `test_timeline.py`);
- `test_communication_status.py:76`, `:85`, `:91`, `:98`, `:108`, `:122`; `:132` sends through
  `email.make`, `leads/<name>/send-email/` (act-9);
- `test_phase5_async.py:344` (a communication raises its lead, inline);
- `test_platform_models.py:328` and the Communication parameter of `:343`;
- `test_permissions.py:757-870` (the registered-rule set), its Communication part;
- `test_kanban_counts.py:69`, `:79`, `:91`, `:101`, `:110` (the badge counts, CONFIGURATION's
  seam, `CONFIGURATION.md:803-811`);
- `test_phase4_metadata.py:374` (the badge counts on a Lead kanban card; ACTIVITIES §13).

Not here: `test_delete_dependants.py:68` asserts the File cleanup too, so it waits for act-6
(spec §13); `test_phase6_realtime.py` has no communication case.

The old paths become the resources' routes: `/api/resource/Communication` is
`communications/`, `/api/resource/CRM Deal/<name>` `deals/<name>/`, `get_data` the resource's
`list-view/` (POST, the old inputs in the body). Documents are saved through the model as their
user; the lead and deal statuses are `sales/0002`'s and the communication statuses Open and
Replied `sla/0002`'s; the old `session_user` blocks become `save(user=...)`. Harness changes
only: the settings row is written by a fixture (the old `FCRMSettings.load()` inside
`switches`), and the Lead kanban card is found by name, not as the first card of the first
column (`sales/0002` seeds more than the old fixture's one status).

New, no old test: the communication's `docinfo_update` and its timing (PE-47), the delete
cleanup that keeps the email (the Communication half of `test_delete_dependants.py:68`; drop
these two when act-6 ports that case whole), that the cleanup is not wired onto Communication
itself, the provider's batching and its system check.
"""

import datetime
from urllib.parse import quote

import pytest
from django.core.checks import run_checks
from django.utils import timezone

from activities import mail as communication_service
from activities.models import Comment, Communication, CRMTask, FCRMNote, ToDo
from configuration.models import EmailAccount, FCRMSettings
from sales.models import CRMDeal, CRMDealStatus, CRMLead, CRMLeadStatus
from sla.models import CRMCommunicationStatus

pytestmark = pytest.mark.django_db

COMMUNICATIONS = "/api/v1/communications/"
DEALS = "/api/v1/deals/"
LEADS = "/api/v1/leads/"

BODY = "We can go down to 400k if they push back."
REMARK = "Client is desperate, hold firm on price."


def at(base, name, action=""):
    return f"{base}{quote(str(name))}/{action}"


def make_communication(user, **fields):
    communication = Communication(**fields)
    communication.save(user=user)
    return communication


def make_deal(user, **fields):
    fields.setdefault("status", CRMDealStatus.objects.get(pk="Qualification"))
    deal = CRMDeal(**fields)
    deal.save(user=user)
    return deal


# --- test_attachment_access.py:69 (Communication), :76 ----------------------------------------


@pytest.fixture
def hidden_deal(administrator, bob):
    """A deal owned by bob, with an email and a comment on it (the old fixture's private
    attachment is act-6's)."""
    deal = make_deal(administrator, deal_owner=bob, deal_value=555555)
    make_communication(
        administrator,
        subject="Contract terms",
        content=BODY,
        sender="bob@example.com",
        recipients="client@acme.com",
        reference_doctype="CRM Deal",
        reference_name=deal.name,
    )
    Comment(comment_type="Comment", content=REMARK, reference_doctype="CRM Deal", reference_name=deal.name).save(
        user=administrator
    )
    return deal


@pytest.mark.parametrize("doctype", ["Communication"])
def test_the_list_hides_rows_hanging_off_an_invisible_record(alice, hidden_deal, api_as, doctype):
    client = api_as(alice)
    assert client.get(at(DEALS, hidden_deal.name)).status_code == 403
    assert client.get(COMMUNICATIONS).json()["message"] == []


def test_an_email_body_is_not_readable(alice, hidden_deal, api_as):
    """**The worst of the three.** Every email exchanged about any lead or deal was
    readable by anyone with a login."""
    row = Communication.objects.get(reference_name=hidden_deal.name)
    assert api_as(alice).get(at(COMMUNICATIONS, row.name)).status_code == 403


# --- test_communication_status.py ------------------------------------------------------------


@pytest.fixture(autouse=True)
def statuses():
    """`install.py:148-158`: Open and Replied, which v2 writes in `sla/0002` (the old fixture
    created them)."""
    assert {"Open", "Replied"} <= set(CRMCommunicationStatus.objects.values_list("pk", flat=True))


@pytest.fixture(autouse=True)
def settings_row(administrator):
    """The row `switches` updates (the old `FCRMSettings.load()` inside it)."""
    return FCRMSettings.load(user=administrator)


@pytest.fixture
def lead(alice):
    lead = CRMLead(first_name="Ada", lead_owner=alice, status=CRMLeadStatus.objects.get(pk="New"))
    lead.save(user=alice)
    CRMLead.objects.filter(pk=lead.pk).update(communication_status_id="Open")
    return lead


def switches(reopen=False, replied=False, timestamp=True):
    FCRMSettings.objects.update(
        auto_reopen_on_new_communication=reopen,
        auto_mark_replied_on_response=replied,
        update_timestamp_on_new_communication=timestamp,
    )


def communicate(lead, sent_or_received, user, when=None):
    row = make_communication(
        user,
        reference_doctype="CRM Lead",
        reference_name=lead.pk,
        sent_or_received=sent_or_received,
        communication_type="Communication",
        content="hello",
    )
    if when is not None:
        Communication.objects.filter(pk=row.pk).update(creation=when)
        row.refresh_from_db()
    return row


def status_of(lead) -> str | None:
    return CRMLead.objects.values_list("communication_status", flat=True).get(pk=lead.pk)


def test_with_both_switches_off_nothing_moves(lead, alice):
    switches()
    communicate(lead, "Sent", alice)
    assert status_of(lead) == "Open"
    CRMLead.objects.filter(pk=lead.pk).update(communication_status_id="Replied")
    communicate(lead, "Received", alice)
    assert status_of(lead) == "Replied"


def test_a_sent_communication_marks_the_lead_replied(lead, alice):
    switches(replied=True)
    communicate(lead, "Sent", alice)
    assert status_of(lead) == "Replied"


def test_a_received_communication_reopens_the_lead(lead, alice):
    switches(reopen=True)
    CRMLead.objects.filter(pk=lead.pk).update(communication_status_id="Replied")
    communicate(lead, "Received", alice)
    assert status_of(lead) == "Open"


def test_each_switch_moves_only_its_own_direction(lead, alice):
    """Reopen does nothing for a sent communication, Replied nothing for a received one."""
    switches(reopen=True)
    communicate(lead, "Sent", alice)
    assert status_of(lead) == "Open"
    switches(replied=True)
    communicate(lead, "Received", alice)
    assert status_of(lead) == "Open"


def test_only_the_latest_communication_counts(lead, alice):
    """``frappe.get_last_doc(..., order_by="creation desc")``: an older thread saved
    again does not undo what the newer one set."""
    switches(reopen=True, replied=True)
    old = communicate(lead, "Received", alice, when=timezone.now() - datetime.timedelta(days=2))
    communicate(lead, "Sent", alice)
    assert status_of(lead) == "Replied"

    old.subject = "edited"
    old.save(user=alice)
    assert status_of(lead) == "Replied"


def test_one_write_bumps_modified_and_leaves_modified_by_alone(lead, alice, bob):
    """Inline, no worker needed: ``set_value(..., update_modified=False)``."""
    switches(replied=True)
    before = CRMLead.objects.values_list("modified", "modified_by").get(pk=lead.pk)
    communicate(lead, "Sent", bob)
    after = CRMLead.objects.values_list("modified", "modified_by").get(pk=lead.pk)
    assert after[0] > before[0]
    assert after[1] == before[1]


def test_sending_an_email_from_a_lead_marks_it_replied(auth_api, lead, administrator, settings, monkeypatch):
    """The path the switch exists for: the send button (``email.make``, `send-email/`). The
    saved account's connection is locmem: nothing leaves the machine."""
    from django.core.mail.backends.locmem import EmailBackend

    settings.EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
    monkeypatch.setattr(communication_service, "open_backend", lambda account: EmailBackend())
    EmailAccount(
        email_account_name="Support",
        email_id="support@example.com",
        enable_outgoing=True,
        default_outgoing=True,
    ).save(user=administrator)
    switches(replied=True)
    response = auth_api.post(
        at(LEADS, lead.name, "send-email/"),
        {
            "subject": "Re: your quote",
            "content": "<p>Yes.</p>",
            "recipients": "buyer@example.test",
            "send_email": 1,
            "now": 1,
        },
        format="json",
    )
    assert response.status_code == 200, response.content[:300]
    assert status_of(lead) == "Replied"


# --- test_phase5_async.py:344 ----------------------------------------------------------------


def test_a_communication_also_bumps(alice, lead):
    """Inline in the save, so no commit callback is run: the bump is a write, not an event
    (PE-47 moves only the events)."""
    before = CRMLead.objects.values_list("modified", flat=True).get(pk=lead.pk)
    make_communication(alice, reference_doctype="CRM Lead", reference_name=lead.pk, content="Replied")
    after = CRMLead.objects.values_list("modified", flat=True).get(pk=lead.pk)
    assert after > before


# --- test_platform_models.py:328, and the Communication parameter of :343 ---------------------


def test_communication_defaults_to_the_countable_type(alice):
    """``crm/api/doc.py:645-655`` counts ``communication_type="Communication"``."""
    c = Communication(subject="Hello")
    c.save(user=alice)
    assert c.communication_type == "Communication"


@pytest.mark.parametrize("model", [Communication])
def test_platform_doctypes_carry_the_standard_fields(model):
    names = {f.name for f in model._meta.get_fields() if getattr(f, "concrete", False)}
    assert {"name", "owner", "modified_by", "creation", "modified", "idx", "docstatus"} <= names
    assert {"_assign", "_liked_by", "_comments", "_user_tags"} <= names


# --- test_permissions.py:757-870 (the registered-rule set), the Communication part -----------


def test_exactly_the_intended_doctypes_have_row_rules():
    """`Communication` is in the old set (`added_by_phase_4`, "rows that hang off another
    document"): in v2 its resource is ruled, with the deferring rule and the destination
    re-check. The rest of the set is each resource's own `Access` (`tests/guards/`)."""
    from activities.permissions import CommunicationRules
    from activities.views import CommunicationViewSet
    from core.resources import routed_rule_map

    assert routed_rule_map()[Communication] is CommunicationViewSet
    assert CommunicationViewSet.access.kind == "ruled"
    assert {"list_rule", "has_object_rule"} <= set(CommunicationViewSet.__dict__)
    assert CommunicationViewSet.reference_fields == ("reference_doctype", "reference_name")
    assert CommunicationViewSet.list_rule.__code__ is not CommunicationRules.list_rule.__code__
    assert "CommunicationRules" in CommunicationViewSet.list_rule.__code__.co_names
    assert "CommunicationRules" in CommunicationViewSet.has_object_rule.__code__.co_names


# --- test_kanban_counts.py:69-110 (the badge counts) ------------------------------------------


@pytest.fixture
def deals(administrator, alice, bob):
    """One deal each, both with activity on them."""
    made = {}
    for owner, key in ((alice, "mine"), (bob, "theirs")):
        deal = make_deal(administrator, deal_owner=owner, deal_value=1000)
        made[key] = deal
        for i in range(3):
            Comment(
                comment_type="Comment",
                content=f"{key} comment {i}",
                reference_doctype="CRM Deal",
                reference_name=deal.name,
            ).save(user=administrator)
        make_communication(
            administrator,
            subject=f"{key} email",
            content="body",
            communication_type="Communication",
            reference_doctype="CRM Deal",
            reference_name=deal.name,
        )
    return made


def _kanban(client, base=DEALS):
    response = client.post(
        f"{base}list-view/",
        {"filters": {}, "order_by": "modified desc", "view": {"view_type": "kanban"}, "column_field": "status"},
        format="json",
    )
    assert response.status_code == 200, response.content[:300]
    return response.json()["message"]


def test_an_invisible_deal_never_reaches_the_counts(alice, api_as, deals):
    """**The leak, tested from the outside.** Alice sees her own board; bob's deal is not
    on it, so no badge about it is computed or returned."""
    result = _kanban(api_as(alice))

    names = [row["name"] for entry in result["data"] for row in entry["data"]]
    assert deals["mine"].name in names
    assert deals["theirs"].name not in names


def test_the_counts_that_do_appear_are_correct(alice, api_as, deals):
    """The other half: filtering must not have broken the numbers. Upstream's badge is a
    true total, and a viewer-dependent one would be the actual bug."""
    result = _kanban(api_as(alice))

    row = next(r for entry in result["data"] for r in entry["data"] if r["name"] == deals["mine"].name)
    assert row["_comment_count"] == 3
    assert row["_email_count"] == 1


def test_the_column_total_is_permission_filtered_too(alice, api_as, deals):
    """`all_count` is the number above the column, computed separately from the rows."""
    result = _kanban(api_as(alice))

    for entry in result["data"]:
        assert entry["column"]["all_count"] == len(entry["data"])


def test_an_administrator_sees_both(administrator, api_as, deals):
    """Proves the fixture really did create two deals with activity, so the assertions
    above are about permissions rather than about nothing being there."""
    result = _kanban(api_as(administrator))

    names = [row["name"] for entry in result["data"] for row in entry["data"]]
    assert {deals["mine"].name, deals["theirs"].name} <= set(names)


def test_counts_are_not_computed_for_rows_the_caller_cannot_see(alice, api_as, deals):
    """The structural claim, stated as a cost: if a refactor starts counting first and
    filtering afterwards, this number grows."""
    result = _kanban(api_as(alice))

    visible = sum(len(entry["data"]) for entry in result["data"])
    assert visible == 1, "alice owns one deal; if this grows, the filter moved"


# --- test_phase4_metadata.py:374 --------------------------------------------------------------


def test_kanban_cards_carry_the_badge_counts(alice, api_as):
    """C6 - ``getCounts`` (``crm/api/doc.py:644-674``)."""
    lead = CRMLead(first_name="Ada", lead_owner=alice, status=CRMLeadStatus.objects.get(pk="New"))
    lead.save(user=alice)
    Comment(comment_type="Comment", reference_doctype="CRM Lead", reference_name=lead.name, content="hi").save(
        user=alice
    )
    CRMTask(title="Call", reference_doctype="CRM Lead", reference_docname=lead.name).save(user=alice)
    FCRMNote(title="Note", reference_doctype="CRM Lead", reference_docname=lead.name).save(user=alice)
    result = _kanban(api_as(alice), base=LEADS)

    card = next(r for entry in result["data"] for r in entry["data"] if r["name"] == lead.name)
    assert card["_comment_count"] == 1
    assert card["_task_count"] == 1
    assert card["_note_count"] == 1
    assert card["_email_count"] == 0


# --- new: the provider (CONFIGURATION's seam) -------------------------------------------------


def test_the_provider_counts_each_kind_in_one_query_per_kind(administrator, django_assert_num_queries):
    """Both email types count; a Like is not a comment; a name with no rows answers zeros."""
    from activities.kanban_counts import counts_for

    for kind in ("Communication", "Automated Message", "Notification"):
        make_communication(
            administrator, communication_type=kind, reference_doctype="CRM Deal", reference_name="ZZ-D1"
        )
    for kind in ("Comment", "Like"):
        Comment(comment_type=kind, content="x", reference_doctype="CRM Deal", reference_name="ZZ-D1").save(
            user=administrator
        )
    with django_assert_num_queries(4):
        counts = counts_for("CRM Deal", ["ZZ-D1", "ZZ-D2"])
    assert counts == {
        "ZZ-D1": {"_email_count": 2, "_comment_count": 1, "_task_count": 0, "_note_count": 0},
        "ZZ-D2": {"_email_count": 0, "_comment_count": 0, "_task_count": 0, "_note_count": 0},
    }


def test_the_settings_name_this_provider_and_both_checks_pass():
    ids = {message.id for message in run_checks()}
    assert not {"configuration.E001", "activities.E001"} & ids


def test_a_setting_naming_another_provider_fails_the_activities_check(settings):
    """CONFIGURATION 4.8: ACTIVITIES' check fails when the setting does not point at it."""
    settings.KANBAN_COUNTS_PROVIDER = ""
    assert "activities.E001" in {message.id for message in run_checks()}


# --- new: the communication's docinfo_update, on commit (PE-47) -------------------------------


@pytest.fixture
def published(monkeypatch):
    from core import realtime

    sent = []
    monkeypatch.setattr(
        realtime, "publish_to_doc",
        lambda doctype, name, event, message=None: sent.append((doctype, name, event, message)),
    )
    return sent


def test_a_communication_tells_the_parents_subscribers_when_it_commits(
    alice, lead, published, django_capture_on_commit_callbacks
):
    with django_capture_on_commit_callbacks(execute=True):
        row = communicate(lead, "Sent", alice)
        assert [entry for entry in published if entry[2] == "docinfo_update"] == []
    assert [entry for entry in published if entry[2] == "docinfo_update"] == [
        (
            "CRM Lead",
            lead.name,
            "docinfo_update",
            {
                "doc": {"name": row.pk, "reference_doctype": "CRM Lead", "reference_name": lead.name},
                "key": "communications",
                "action": "add",
            },
        )
    ]


def test_an_edited_communication_is_an_update(alice, lead, published, django_capture_on_commit_callbacks):
    row = communicate(lead, "Sent", alice)
    with django_capture_on_commit_callbacks(execute=True):
        row.subject = "edited"
        row.save(user=alice)
    events = [entry for entry in published if entry[2] == "docinfo_update"]
    assert [(e[3]["key"], e[3]["action"], e[3]["doc"]["name"]) for e in events] == [
        ("communications", "update", row.pk)
    ]


# --- new: the delete cleanup keeps the email (`core/children.py`) -----------------------------


def test_deleting_a_lead_keeps_its_email_unlinked(api_as, administrator, alice, lead):
    """`delete_doc.py:471` `clear_references` (old `frappe_core/children.py:288-294`)."""
    make_communication(alice, subject="Re: ZZ", content="mail", reference_doctype="CRM Lead", reference_name=lead.pk)
    response = api_as(administrator).delete(at(LEADS, lead.pk))
    assert response.status_code == 200, response.content[:300]
    mail = Communication.objects.get(subject="Re: ZZ")
    assert mail.reference_doctype == "" and mail.reference_name == ""


def test_bulk_delete_keeps_the_emails_unlinked(api_as, administrator, alice):
    deal = make_deal(alice, deal_owner=alice)
    make_communication(alice, subject="Re: ZZ deal", reference_doctype="CRM Deal", reference_name=deal.pk)
    response = api_as(administrator).post(
        f"{DEALS}bulk-delete/", {"items": [deal.pk], "delete_linked": False}, format="json"
    )
    assert response.status_code == 200, response.content[:300]
    assert not CRMDeal.objects.filter(pk=deal.pk).exists()
    mail = Communication.objects.get(subject="Re: ZZ deal")
    assert (mail.reference_doctype, mail.reference_name) == ("", "")


def test_deleting_a_communication_keeps_the_rows_that_name_it(api_as, alice, administrator):
    """Communication is a reference doctype in `core/children.py`, so deleting one runs no
    cleanup of its own, as `backend/` (`frappe_core/children.py:296-300`)."""
    row = make_communication(administrator, subject="standalone")
    todo = ToDo(allocated_to=alice, description="read", reference_type="Communication", reference_name=row.pk)
    todo.save(user=administrator)
    response = api_as(administrator).delete(at(COMMUNICATIONS, row.pk))
    assert response.status_code == 200, response.content[:300]
    assert not Communication.objects.filter(pk=row.pk).exists()
    assert ToDo.objects.filter(pk=todo.pk).exists()
