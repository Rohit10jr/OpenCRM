"""WhatsApp: who reads and writes a conversation, its rows, and what a new message does
(specs/INTEGRATIONS.md §3.5, §5; milestone int-7).

Ported from ``backend/tests/test_whatsapp.py``, ``test_phase7_review_fixes.py:201-260`` and
``test_delete_link_check.py:97``, ``:104`` (REBUILD_PLAN S14). The old tests called the functions;
here each goes through its route: `leads/<name>/whatsapp-messages/`, `deals/...`,
`.../whatsapp-template/`, `whatsapp-messages/<name>/react/`. Three old tests have nothing to port
to, because v2 has no provider stand-in: `test_sending_refuses_loudly_rather_than_lying`,
`test_templates_are_not_rendered_rather_than_faked` and
`test_template_parameter_substitution_is_ported`.

Changed expectations: a reply's original is under `reply_message` (PE-68), and the notification
names the message and opens the lead (PE-70).

New: the hierarchy's callers at both doors, PE-74, PE-85, PE-86, PE-88 and the destination check.
"""

from datetime import UTC, datetime

import pytest

from accounts.models import User
from activities.assignment import assign_to_user
from activities.models import ToDo
from contacts.models import Contact, ContactPhone
from integrations import whatsapp
from integrations.models import WhatsAppMessage
from notifications.models import CRMNotification
from sales.models import CRMContacts, CRMDeal, CRMDealStatus, CRMLead
from tests.test_file_protection import CALLERS, _caller, world  # noqa: F401

pytestmark = pytest.mark.django_db

MESSAGES = "/api/v1/whatsapp-messages/"


@pytest.fixture(autouse=True)
def whatsapp_on(settings):
    settings.ENABLE_WHATSAPP = True


def _lead(user, **fields):
    row = CRMLead(lead_owner=user, **fields)
    row.save(user=user)
    return row


@pytest.fixture
def lead(alice):
    return _lead(alice, first_name="Ada", last_name="Lovelace", mobile_no="+919876543210")


@pytest.fixture
def bob_lead(bob):
    return _lead(bob, first_name="Bruno", mobile_no="+911111111111")


@pytest.fixture
def deal(alice, lead):
    """Saved by its owner, so nobody is told of an assignment."""
    row = CRMDeal(
        deal_owner=alice, lead=lead, lead_name="Ada L.",
        status=CRMDealStatus.objects.get(pk="Qualification"),
    )
    row.save(user=alice)
    return row


def _message(record, user, **overrides):
    fields = {
        "reference_doctype": record.DOCTYPE, "reference_name": record.pk, "message": "Hello",
        "to": "+919876543210", **overrides,
    }
    row = WhatsAppMessage(**fields)
    row.save(user=user)
    return row


def thread(record):
    base = "leads" if record.DOCTYPE == "CRM Lead" else "deals"
    return f"/api/v1/{base}/{record.pk}/whatsapp-messages/"


def template(record):
    return thread(record).replace("whatsapp-messages", "whatsapp-template")


def refusal(response):
    return response.status_code, response.json()["message"]


NO_ROLE = (403, "Only sales users can access WhatsApp features.")


def no_access(record):
    return 403, f"Not permitted to access reference document {record.DOCTYPE} {record.pk}."


# --- ported: the switch -------------------------------------------------------------------------


@pytest.mark.parametrize("path", ["/api/v1/whatsapp/enabled/", "/api/v1/whatsapp/installed/"])
def test_the_switch_is_what_both_answer(api, api_as, make_user, settings, path):
    """Any signed-in account."""
    client = api_as(make_user("norole@example.com"))
    assert client.get(path).json() == {"message": True}
    settings.ENABLE_WHATSAPP = False
    assert client.get(path).json() == {"message": False}
    assert api.get(path).status_code == 401
    assert client.post(path, {}, format="json").status_code == 405


def test_switched_off_nothing_is_written_and_the_history_stays(auth_api, alice, lead, settings):
    """`test_whatsapp_refuses_to_create_a_message_when_switched_off`, its two neighbours and
    `test_reading_history_still_works_when_switched_off`."""
    message = _message(lead, alice)
    settings.ENABLE_WHATSAPP = False
    off = (403, "WhatsApp is not enabled for this deployment.")
    assert refusal(auth_api.post(thread(lead), {"message": "Hi"}, format="json")) == off
    assert refusal(auth_api.post(template(lead), {"template": "w", "to": "+9"}, format="json")) == off
    assert refusal(auth_api.post(f"{MESSAGES}{message.pk}/react/", {"emoji": "x"}, format="json")) == off
    assert WhatsAppMessage.objects.count() == 1
    assert len(auth_api.get(thread(lead)).json()["message"]) == 1


# --- ported: who, at the conversation ---------------------------------------------------------------


def test_a_user_without_a_sales_role_is_refused(api_as, make_user, alice, lead):
    """And `test_reacting_checks_the_role_before_looking_the_message_up`."""
    message = _message(lead, alice)
    client = api_as(make_user("nobody@example.com"))
    assert refusal(client.get(thread(lead))) == NO_ROLE
    assert refusal(client.post(thread(lead), {"message": "Hi"}, format="json")) == NO_ROLE
    assert refusal(client.get("/api/v1/leads/no-such-lead/whatsapp-messages/")) == NO_ROLE
    for name in (message.pk, "no-such-message"):
        response = client.post(f"{MESSAGES}{name}/react/", {"emoji": "x"}, format="json")
        assert refusal(response) == NO_ROLE


def test_access_to_someone_elses_lead_is_refused(auth_api, bob, bob_lead):
    """And `test_reading_someone_elses_thread_is_refused`,
    `test_creating_a_message_on_someone_elses_lead_is_refused`."""
    theirs = _message(bob_lead, bob)
    assert refusal(auth_api.get(thread(bob_lead))) == no_access(bob_lead)
    assert refusal(auth_api.post(thread(bob_lead), {"message": "Hi"}, format="json")) == no_access(bob_lead)
    sent = {"template": "welcome", "to": "+9"}
    assert refusal(auth_api.post(template(bob_lead), sent, format="json")) == no_access(bob_lead)
    reaction = auth_api.post(f"{MESSAGES}{theirs.pk}/react/", {"emoji": "x"}, format="json")
    assert refusal(reaction) == (403, "Not permitted to access the referenced WhatsApp message.")
    assert WhatsAppMessage.objects.count() == 1


def test_a_missing_reference_document_is_reported_as_such(auth_api):
    for path, doctype in (("leads", "CRM Lead"), ("deals", "CRM Deal")):
        response = auth_api.get(f"/api/v1/{path}/no-such/whatsapp-messages/")
        assert refusal(response) == (404, f"Reference document {doctype} no-such does not exist.")


@pytest.mark.parametrize("name", list(CALLERS))
def test_the_hierarchys_callers_at_both_doors(world, administrator, make_user, api_as, api, name):  # noqa: F811
    """Read on the record at the conversation; the record's rule at the resource. Lead and Deal do
    not split read from write."""
    user = _caller(name, world, administrator, make_user)
    client, allowed = api_as(user), CALLERS[name]
    for key in ("lead", "deal"):
        record = world[key]
        message = _message(record, administrator)
        expected = 200 if allowed else 403
        assert client.get(thread(record)).status_code == expected
        assert client.post(thread(record), {"message": "Hi"}, format="json").status_code == expected
        sent = {"template": "welcome", "to": "+9"}
        assert client.post(template(record), sent, format="json").status_code == expected
        react = f"{MESSAGES}{message.pk}/react/"
        assert client.post(react, {"emoji": "x"}, format="json").status_code == expected

        listed = client.get(MESSAGES, {"filters": f'{{"name": "{message.pk}"}}'}).json()["message"]
        assert len(listed) == int(allowed)
        one = f"{MESSAGES}{message.pk}/"
        assert client.get(one).status_code == expected
        created = {"message": "Hi", "reference_doctype": record.DOCTYPE, "reference_name": record.pk}
        assert client.post(MESSAGES, created, format="json").status_code == expected
        assert client.patch(one, {"message": "New"}, format="json").status_code == expected
        assert client.delete(one).status_code in ((200, 202) if allowed else (403,))
        assert api.get(thread(record)).status_code == 401


def test_administrator_passes_by_name(api_as, administrator, alice, lead):
    """PE-74."""
    administrator.groups.clear()
    administrator.clear_roles_cache()
    assert api_as(administrator).get(thread(lead)).status_code == 200


# --- ported: who, at the resource -------------------------------------------------------------------


def test_a_message_on_an_invisible_lead_is_invisible(auth_api, alice, bob, lead, bob_lead):
    """And `test_a_message_on_your_own_lead_is_visible`,
    `test_the_object_rule_refuses_a_message_on_an_invisible_lead`."""
    hidden, mine = _message(bob_lead, bob), _message(lead, alice)
    names = [row["name"] for row in auth_api.get(MESSAGES).json()["message"]]
    assert names == [mine.pk]
    assert auth_api.get(f"{MESSAGES}{hidden.pk}/").status_code == 403
    assert auth_api.patch(f"{MESSAGES}{hidden.pk}/", {"message": "x"}, format="json").status_code == 403


def test_reading_a_record_is_enough_to_answer_and_not_to_change(auth_api, administrator):
    """The two doors: a Sales User reads a lead source and does not write it (PE-49)."""
    message = _message_on_source(administrator)
    assert auth_api.get(f"{MESSAGES}{message.pk}/").status_code == 200
    assert auth_api.patch(f"{MESSAGES}{message.pk}/", {"message": "x"}, format="json").status_code == 403
    response = auth_api.post(f"{MESSAGES}{message.pk}/react/", {"emoji": "x"}, format="json")
    assert response.status_code == 200, response.content[:300]


def _message_on_source(user):
    row = WhatsAppMessage(
        reference_doctype="CRM Lead Source", reference_name="Email", message="Hi"
    )
    row.save(user=user)
    return row


def test_a_message_that_names_no_record_is_open_and_one_that_is_gone_is_not(
    api_as, make_user, administrator
):
    loose = WhatsAppMessage(message="Hi")
    loose.save(user=administrator)
    lost = WhatsAppMessage(
        message="Hi", reference_doctype="CRM Lead", reference_name="CRM-LEAD-GONE"
    )
    lost.save(user=administrator)
    client = api_as(make_user("norole@example.com"))
    assert client.get(f"{MESSAGES}{loose.pk}/").status_code == 200
    assert client.get(f"{MESSAGES}{lost.pk}/").status_code == 403


def test_a_message_moves_only_where_the_caller_writes(auth_api, alice, lead, bob_lead):
    message = _message(lead, alice)
    moved = auth_api.patch(
        f"{MESSAGES}{message.pk}/", {"reference_name": bob_lead.pk}, format="json"
    )
    assert refusal(moved) == (403, "Not permitted to move WhatsApp Message there")
    message.refresh_from_db()
    assert message.reference_name == lead.pk


# --- ported: the conversation's rows ------------------------------------------------------------------


def rows(client, record):
    response = client.get(thread(record))
    assert response.status_code == 200, response.content[:300]
    return response.json()["message"]


def test_messages_are_returned_for_a_readable_lead(auth_api, alice, lead):
    for text in ("First", "Second"):
        _message(lead, alice, message=text)
    found = rows(auth_api, lead)
    assert [row["message"] for row in found] == ["First", "Second"]
    assert set(found[0]) == {*whatsapp.MESSAGE_FIELDS, "from_name"}


def test_a_deal_also_shows_its_originating_leads_thread(auth_api, alice, lead, deal):
    _message(deal, alice, message="After")
    _message(lead, alice, message="Before conversion")
    assert [row["message"] for row in rows(auth_api, deal)] == ["Before conversion", "After"]


def test_a_deals_lead_is_asked_too(auth_api, alice, bob, lead, deal):
    ToDo.objects.filter(reference_name=lead.pk).delete()
    CRMLead.objects.filter(pk=lead.pk).update(lead_owner=bob)
    assert refusal(auth_api.get(thread(deal))) == no_access(lead)


def test_who_wrote_each_message(auth_api, alice, administrator, lead, deal):
    """PE-68's `from_name`: a lead's two names; a deal's lead name while it has no contacts, then its
    primary contact's name or number."""
    incoming = {"type": "Incoming", "from": "+919876543210"}
    _message(lead, alice)
    _message(lead, alice, **incoming)
    _message(deal, alice, **incoming)
    assert [row["from_name"] for row in rows(auth_api, deal)] == ["You", "Ada Lovelace", "Ada L."]

    contact = CRMContacts(parent_deal=deal, idx=1)
    contact.save(user=administrator)
    for fields, expected in (
        ({}, ""),
        ({"is_primary": True, "mobile_no": "+91777"}, "+91777"),
        ({"full_name": "Ada Byron"}, "Ada Byron"),
    ):
        CRMContacts.objects.filter(pk=contact.pk).update(**fields)
        assert rows(auth_api, deal)[-1]["from_name"] == expected


def test_a_reply_carries_a_preview_of_what_it_replies_to(auth_api, alice, lead):
    """With a provider's id, as the old test."""
    original = _message(
        lead, alice, message="Original", message_id="wamid.1", type="Incoming",
        **{"from": "+919876543210"},
    )
    _message(lead, alice, message="Answer", is_reply=True, reply_to_message_id="wamid.1")
    reply = rows(auth_api, lead)[1]
    assert {key: reply[key] for key in PREVIEW} == {
        "reply_message": "Original", "header": "", "footer": "", "reply_to": original.pk,
        "reply_to_type": "Incoming", "reply_to_from": "Ada Lovelace",
    }
    assert "reply_to_message" not in reply


PREVIEW = ("reply_message", "header", "footer", "reply_to", "reply_to_type", "reply_to_from")


@pytest.mark.parametrize("kind", ["lead", "deal"])
def test_a_reply_and_a_reaction_to_a_message_with_no_provider_id(auth_api, alice, lead, deal, kind):
    """PE-85, written through the routes: each finds its own original, not the first with no id. The
    deal shows its lead's earlier message as well (R-83c 4)."""
    record = {"lead": lead, "deal": deal}[kind]
    _message(lead, alice, message="Earlier")
    first = auth_api.post(thread(record), {"message": "One", "to": "+9"}, format="json").json()["message"]
    sent = auth_api.post(template(record), {"template": "welcome", "to": "+9"}, format="json")
    second = sent.json()["message"]
    reply = {"message": "Answer", "to": "+9", "reply_to": second}
    answer = auth_api.post(thread(record), reply, format="json").json()["message"]
    for emoji in ("\N{THUMBS UP SIGN}", "\N{HEAVY BLACK HEART}"):
        auth_api.post(f"{MESSAGES}{first}/react/", {"emoji": emoji}, format="json")

    found = {row["name"]: row for row in rows(auth_api, record)}
    assert len(found) == 4
    assert found[first]["reaction"] == "\N{HEAVY BLACK HEART}"
    assert [name for name, row in found.items() if "reaction" in row] == [first]
    assert (found[answer]["reply_to"], found[answer]["reply_message"]) == (second, "welcome")
    assert (found[answer]["reply_to_from"], found[answer]["is_reply"]) == ("You", True)
    assert WhatsAppMessage.objects.get(pk=first).message_id == ""


def test_a_deals_reply_to_its_leads_message(auth_api, alice, lead, deal):
    """R-83c 4: the lead's rows are the deal's conversation too, for a reaction as for a reply."""
    original = _message(lead, alice, message="Before", type="Incoming", **{"from": "+919876543210"})
    sent = {"message": "After", "to": "+9", "reply_to": original.pk}
    assert auth_api.post(thread(deal), sent, format="json").status_code == 200
    auth_api.post(f"{MESSAGES}{original.pk}/react/", {"emoji": "x"}, format="json")
    before, after = rows(auth_api, deal)
    assert (before["reaction"], before["from_name"]) == ("x", "Ada Lovelace")
    # `reply_to_from` names the reply's own record, as upstream.
    assert (after["reply_to"], after["reply_message"], after["reply_to_from"]) == (
        original.pk, "Before", "Ada L.",
    )
    assert "reply_to" not in rows(auth_api, lead)[0]


def test_an_original_on_another_record_is_not_shown(auth_api, alice, lead):
    """PE-85: only the rows of this conversation are looked at."""
    other = _lead(alice, first_name="Bea")
    elsewhere = _message(other, alice, message="Elsewhere", message_id="wamid.7")
    for target in ("wamid.7", elsewhere.pk):
        _message(lead, alice, message="Answer", is_reply=True, reply_to_message_id=target)
    for row in rows(auth_api, lead):
        assert "reply_to" not in row and "Elsewhere" not in str(row)


def test_reactions_are_filtered_out_of_the_timeline(auth_api, alice, lead):
    _message(lead, alice, message="Hello")
    _message(lead, alice, message="x", content_type="reaction")
    found = rows(auth_api, lead)
    assert [row["message"] for row in found] == ["Hello"]
    assert "reaction" not in found[0]


# --- ported: writing -----------------------------------------------------------------------------------


def created(response):
    assert response.status_code == 200, response.content[:300]
    return WhatsAppMessage.objects.get(pk=response.json()["message"])


def test_a_message_can_be_created_on_a_readable_lead(auth_api, alice, lead):
    sent = {"message": "Hi", "to": "+919876543210", "reference_name": "another", "type": "Incoming"}
    row = created(auth_api.post(thread(lead), sent, format="json"))
    assert (row.message, row.reference_doctype, row.reference_name, row.type, row.to) == (
        "Hi", "CRM Lead", lead.pk, "Outgoing", "+919876543210",
    )
    assert (row.content_type, row.status, row.owner_id) == ("text", "", alice.name)


def test_an_attachment_becomes_the_message_when_there_is_no_text(auth_api, lead):
    sent = {"message": "", "to": "+91", "attach": "/files/quote.pdf", "content_type": "document"}
    row = created(auth_api.post(thread(lead), sent, format="json"))
    assert (row.message, row.attach, row.content_type) == (
        "/files/quote.pdf", "/files/quote.pdf", "document",
    )


def test_replying_to_a_message_that_is_not_there_or_not_the_callers(auth_api, bob, lead, bob_lead):
    """`test_replying_to_an_invisible_message_is_refused` and
    `test_replying_to_a_missing_message_is_reported`."""
    theirs = _message(bob_lead, bob, message_id="wamid.private")
    for name, expected in (
        (theirs.pk, (403, "Not permitted to access the referenced WhatsApp message.")),
        ("nope", (404, "Referenced WhatsApp message does not exist.")),
    ):
        sent = {"message": "Hi", "to": "+91", "reply_to": name}
        assert refusal(auth_api.post(thread(lead), sent, format="json")) == expected
    assert WhatsAppMessage.objects.count() == 1


def test_a_template_message_is_marked_as_one(auth_api, lead):
    row = created(auth_api.post(template(lead), {"template": "welcome", "to": "+91"}, format="json"))
    assert (row.message_type, row.use_template, row.template, row.message) == (
        "Template", True, "welcome", "Template message",
    )


def test_a_reaction_goes_back_to_the_other_party(auth_api, alice, lead):
    incoming = _message(
        lead, alice, type="Incoming", message_id="wamid.9", to="", **{"from": "+919876543210"}
    )
    outgoing = _message(lead, alice, to="+91555")
    for message, to, link in ((incoming, "+919876543210", "wamid.9"), (outgoing, "+91555", outgoing.pk)):
        row = created(auth_api.post(f"{MESSAGES}{message.pk}/react/", {"emoji": "x"}, format="json"))
        assert (row.to, row.content_type, row.reply_to_message_id, row.reference_name) == (
            to, "reaction", link, lead.pk,
        )


def test_a_missing_input_is_named_before_anything_is_asked(api_as, make_user, lead, settings):
    """PE-86. One sent empty goes on."""
    settings.ENABLE_WHATSAPP = False
    client = api_as(make_user("nobody@example.com"))
    for path, sent, name in (
        (template(lead), {"to": "+9"}, "template"),
        (template(lead), {"template": "welcome"}, "to"),
        (f"{MESSAGES}none/react/", {}, "emoji"),
    ):
        assert refusal(client.post(path, sent, format="json")) == (417, f"{name} is required")
    settings.ENABLE_WHATSAPP = True
    assert refusal(client.post(template(lead), {"template": "", "to": ""}, format="json")) == NO_ROLE


# --- ported: what a new message does ----------------------------------------------------------------------


def test_an_incoming_message_resolves_its_lead_from_the_number(alice, lead):
    row = WhatsAppMessage(type="Incoming", message="Hi", **{"from": "+919876543210"})
    row.save(user=alice)
    row.refresh_from_db()
    assert (row.reference_doctype, row.reference_name) == ("CRM Lead", lead.pk)
    sent = WhatsAppMessage(message="Hi", to="+919876543210")
    sent.save(user=alice)
    assert sent.reference_name == lead.pk


def test_whose_number_it_is_when_several_have_it(alice, administrator, deal):
    """R-83c 1: a deal's primary contact, then the newest lead not converted, then the newest
    contact; each by `modified`."""
    number = "+919812345678"

    def contact(name, year):
        row = Contact.objects.create_for_user(user=administrator, first_name=name)
        ContactPhone(parent_contact=row, phone=number, idx=1).save(user=administrator)
        return dated(row, year)

    def dated(row, year):
        type(row).objects.filter(pk=row.pk).update(modified=datetime(year, 1, 1, tzinfo=UTC))
        return row

    def found():
        row = WhatsAppMessage(type="Incoming", message="Hi", **{"from": number})
        row.save(user=alice)
        return row.reference_doctype, row.reference_name

    older, newer = contact("Older", 2020), contact("Newer", 2021)
    assert found() == ("Contact", newer.pk)

    dated(_lead(alice, first_name="Old lead", mobile_no=number), 2020)
    newest = dated(_lead(alice, first_name="New lead", mobile_no=number), 2021)
    dated(_lead(alice, first_name="Converted", mobile_no=number, converted=True), 2022)
    assert found() == ("CRM Lead", newest.pk)

    CRMContacts(parent_deal=deal, contact=older, is_primary=False, idx=1).save(user=administrator)
    assert found() == ("CRM Lead", newest.pk)
    CRMContacts.objects.update(is_primary=True)
    assert found() == ("CRM Deal", deal.pk)

    other = CRMDeal(deal_owner=alice, status=CRMDealStatus.objects.get(pk="Qualification"))
    other.save(user=alice)
    CRMContacts(parent_deal=other, contact=newer, is_primary=True, idx=1).save(user=administrator)
    dated(older, 2020), dated(newer, 2021)
    assert found() == ("CRM Deal", other.pk)


def test_an_unresolvable_number_still_stores_the_message(alice, monkeypatch, caplog):
    row = WhatsAppMessage(type="Incoming", message="Hi", **{"from": "+919999999999"})
    row.save(user=alice)
    assert WhatsAppMessage.objects.get(pk=row.pk).reference_name == ""

    def broken(number):
        raise RuntimeError("lookup")

    monkeypatch.setattr(whatsapp, "get_contact_lead_or_deal_from_number", broken)
    again = WhatsAppMessage(message="Hi", to="+919999999999")
    again.save(user=alice)
    assert WhatsAppMessage.objects.filter(pk=again.pk).exists()
    assert "could not be looked up" in caplog.text


def test_an_existing_reference_is_not_overwritten(alice, lead, bob_lead):
    row = _message(lead, alice, type="Incoming", **{"from": "+911111111111"})
    row.refresh_from_db()
    assert row.reference_name == lead.pk


def test_the_message_event_is_a_broadcast(alice, lead, monkeypatch, django_capture_on_commit_callbacks):
    """Once the message is stored; a change to it says nothing."""
    published = []
    monkeypatch.setattr(whatsapp.realtime, "publish", lambda *a, **kw: published.append((a, kw)))
    with django_capture_on_commit_callbacks(execute=True):
        row = _message(lead, alice)
        assert published == []
    event = {"reference_doctype": "CRM Lead", "reference_name": lead.pk}
    assert published == [(("whatsapp_message", event), {})]
    with django_capture_on_commit_callbacks(execute=True):
        row.status = "Read"
        row.save(user=alice)
    assert len(published) == 1


def test_an_incoming_message_notifies_the_assigned_agent(auth_api, alice, bob, administrator, lead):
    """PE-70: the bell opens the lead; the owner of the message is not told of it."""
    for user in (alice, bob):
        assign_to_user("CRM Lead", lead.pk, user.name, by=administrator.name)
    incoming = _message(lead, alice, type="Incoming", message="Call me", **{"from": "+919876543210"})
    row = CRMNotification.objects.get(type="WhatsApp")
    assert (row.to_user_id, row.from_user_id, row.message) == (bob.name, alice.name, "Call me")
    assert (row.notification_type_doctype, row.notification_type_doc) == ("WhatsApp Message", incoming.pk)
    assert (row.reference_doctype, row.reference_name) == ("CRM Lead", lead.pk)
    assert row.notification_text == (
        '\n            <div class="mb-2 leading-5 text-ink-gray-5">\n'
        '                <span class="font-medium text-ink-gray-9">You</span>\n'
        "                <span>received a whatsapp message in lead</span>\n"
        f'                <span class="font-medium text-ink-gray-9">{lead.pk}</span>\n'
        "            </div>\n        "
    )
    incoming.status = "Read"
    incoming.save(user=alice)
    assert CRMNotification.objects.filter(type="WhatsApp").count() == 1


def test_the_same_message_is_told_once_and_one_with_no_record_to_nobody(alice, bob, lead):
    """R-83c 3."""
    assign_to_user("CRM Lead", lead.pk, bob.name, by=alice.name)
    incoming = _message(lead, alice, type="Incoming", **{"from": "+919876543210"})
    whatsapp.notify_assignees(incoming, user=alice)
    assert CRMNotification.objects.filter(type="WhatsApp").count() == 1

    unknown = WhatsAppMessage(type="Incoming", message="Hi", **{"from": "+919999999999"})
    unknown.save(user=alice)
    assert unknown.reference_name == ""
    assert CRMNotification.objects.filter(type="WhatsApp").count() == 1


def test_an_outgoing_message_notifies_nobody(alice, bob, lead):
    assign_to_user("CRM Lead", lead.pk, bob.name, by=alice.name)
    _message(lead, alice)
    assert not CRMNotification.objects.filter(type="WhatsApp").exists()


def test_the_notification_text_escapes_the_reference_name():
    text = whatsapp.notification_text("<b>", "<script>alert(1)</script>")
    assert "<script>" not in text and "<b>" not in text
    assert "&lt;script&gt;" in text


# --- ported: deleting a deal that has messages --------------------------------------------------------------


def detail(record):
    return thread(record).removesuffix("whatsapp-messages/")


@pytest.fixture
def talked_to(request, alice):
    """The deal of the old tests, and a lead (R-83c 2), each with a message and no deal of its
    own."""
    if request.param == "deal":
        return request.getfixturevalue("deal")
    return _lead(alice, first_name="Solo")


@pytest.mark.parametrize("talked_to", ["deal", "lead"], indirect=True)
def test_a_whatsapp_message_blocks_the_delete(api_as, administrator, alice, talked_to):
    message = _message(talked_to, alice)
    response = api_as(administrator).delete(detail(talked_to))
    assert refusal(response) == (
        417,
        f"Cannot delete or cancel because {talked_to.DOCTYPE} {talked_to.pk} is linked with "
        f"WhatsApp Message {message.pk}",
    )


def test_deleting_a_message(auth_api, alice, bob, lead):
    """R-83c 2: gone when nothing links to it, kept while a notification does."""
    quiet = _message(lead, alice)
    assert auth_api.delete(f"{MESSAGES}{quiet.pk}/").status_code == 200
    assert not WhatsAppMessage.objects.filter(pk=quiet.pk).exists()

    assign_to_user("CRM Lead", lead.pk, bob.name, by=alice.name)
    CRMLead.objects.filter(pk=lead.pk).update(lead_owner=alice)
    told = _message(lead, alice, type="Incoming", **{"from": "+919876543210"})
    notification = CRMNotification.objects.get(type="WhatsApp")
    assert refusal(auth_api.delete(f"{MESSAGES}{told.pk}/")) == (
        417,
        f"Cannot delete or cancel because WhatsApp Message {told.pk} is linked with "
        f"CRM Notification {notification.pk}",
    )


@pytest.mark.parametrize("talked_to", ["deal", "lead"], indirect=True)
def test_the_dialogs_unlink_clears_a_whatsapp_message_so_the_delete_works(auth_api, alice, talked_to):
    message = _message(talked_to, alice)
    linked = auth_api.get(f"{detail(talked_to)}linked-documents/").json()["message"]
    items = [
        {"doctype": row["reference_doctype"], "docname": row["reference_docname"]} for row in linked
    ]
    assert items == [{"doctype": "WhatsApp Message", "docname": message.pk}]
    unlinked = auth_api.post(
        f"{detail(talked_to)}linked-documents/", {"items": items, "delete": False}, format="json"
    )
    assert unlinked.status_code == 200, unlinked.content[:300]
    deleted = auth_api.delete(detail(talked_to))
    assert deleted.status_code == 200, deleted.content[:300]
    assert WhatsAppMessage.objects.get(pk=message.pk).reference_name == ""
    assert User.objects.filter(pk=alice.pk).exists()
