"""Phone numbers: parsing, "who is this number?", and the call-log row parser
(specs/ACTIVITIES.md §3.4, §3.7; act-3).

Ported from `backend/crm_app/integrations/phone.py` (upstream `crm/utils/__init__.py:14-68`,
`crm/integrations/api.py:140-165`, `:302-381`) and `backend/crm_app/models/telephony.py:201-258`
(`seconds_to_duration`, `parse_call_log`). Provider-neutral on purpose: the manual "Log a
call" flow and the call-log list resolve numbers with no Twilio or Exotel configured.

**The two-stage match.** A normalised substring `LIKE` narrows the candidates in SQL
(spaces, dashes, brackets and `+` stripped on both sides), then `are_same_phone_number`
compares the survivors in E.164 and drops the over-matches. Contacts are searched through
their `phone_nos` rows, not `mobile_no`, so a secondary number resolves (`api.py:307-309`).

**The order is load-bearing** (`:130-181`): a contact that is a deal's primary contact, then
an unconverted lead, then a plain contact, each the most recently modified first.
"""

from __future__ import annotations

import phonenumbers
from django.db.models import F, Func, Value
from phonenumbers import NumberParseException
from phonenumbers import PhoneNumberFormat as PNF

#: Upstream's default region for a number with no country code (`crm/utils/__init__.py:14`).
DEFAULT_REGION = "IN"

#: Stripped from both sides before the SQL `LIKE` (`api.py:306-313`).
_PUNCTUATION = (" ", "-", "(", ")", "+")


def parse_phone_number(phone_number: str, default_country: str = DEFAULT_REGION) -> dict:
    """`crm/utils/__init__.py:14-37`. Never raises: a parse failure is a return value."""
    try:
        number = phonenumbers.parse(phone_number, default_country)
    except NumberParseException as exc:
        return {"success": False, "error": str(exc)}

    return {
        "success": True,
        "is_valid": phonenumbers.is_valid_number(number),
        "country_code": number.country_code,
        "national_number": str(number.national_number),
        "formats": {
            "international": phonenumbers.format_number(number, PNF.INTERNATIONAL),
            "national": phonenumbers.format_number(number, PNF.NATIONAL),
            "E164": phonenumbers.format_number(number, PNF.E164),
            "RFC3966": phonenumbers.format_number(number, PNF.RFC3966),
        },
        "type": phonenumbers.number_type(number),
        "country": phonenumbers.region_code_for_number(number),
        "is_possible": phonenumbers.is_possible_number(number),
    }


def are_same_phone_number(
    number1: str, number2: str, default_region: str = DEFAULT_REGION, validate: bool = True
) -> bool:
    """`crm/utils/__init__.py:40-68`: compare in E.164. `validate=False` is upstream's
    `exact_match` path, for a caller's number that did not parse."""
    try:
        parsed1 = phonenumbers.parse(number1, default_region)
        parsed2 = phonenumbers.parse(number2, default_region)
    except NumberParseException:
        return False

    if validate and not (
        phonenumbers.is_valid_number(parsed1) and phonenumbers.is_valid_number(parsed2)
    ):
        return False

    return phonenumbers.format_number(parsed1, PNF.E164) == phonenumbers.format_number(
        parsed2, PNF.E164
    )


def _strip(value: str) -> str:
    for char in _PUNCTUATION:
        value = value.replace(char, "")
    return value


def _normalised(field: str):
    expression = F(field)
    for char in _PUNCTUATION:
        expression = Func(expression, Value(char), Value(""), function="REPLACE")
    return expression


def get_contact(phone_number: str, country: str = DEFAULT_REGION, exact_match: bool = False) -> dict:
    """`crm/integrations/api.py:302-381`: the matched Contact (with `deal` when it is a
    deal's primary contact), else the matched Lead, else `{"mobile_no": phone_number}`;
    never `None`. Callers branch on `.get("name")`. A server-side lookup: the callers are
    the CRM-role routes (PE-55) and the call-log parser, as `backend/`."""
    from contacts.models import ContactPhone
    from sales.models import CRMContacts, CRMLead

    if not phone_number:
        return {"mobile_no": phone_number}

    cleaned = _strip(phone_number.strip())

    rows = (
        ContactPhone._default_manager.filter(parenttype="Contact")
        .annotate(_norm=_normalised("phone"))
        .filter(_norm__contains=cleaned)
        .select_related("parent_contact")
        .order_by("-parent_contact__modified")
    )
    contacts = [
        {
            "name": row.parent_contact.pk,
            "full_name": row.parent_contact.full_name,
            "image": row.parent_contact.image,
            "mobile_no": row.parent_contact.mobile_no,
            "matched_phone": row.phone,
        }
        for row in rows
    ]

    for contact in contacts:
        deal = (
            CRMContacts._default_manager.filter(contact=contact["name"], is_primary=True)
            .values_list("parent_deal", flat=True)
            .first()
        )
        if deal and are_same_phone_number(
            contact["matched_phone"], phone_number, country, validate=not exact_match
        ):
            contact["deal"] = deal
            return contact

    leads = (
        CRMLead._default_manager.filter(converted=False)
        .annotate(_norm=_normalised("mobile_no"))
        .filter(_norm__contains=cleaned)
        .order_by("-modified")
        .values("name", "lead_name", "image", "mobile_no")
    )
    for lead in leads:
        if are_same_phone_number(lead["mobile_no"], phone_number, country, validate=not exact_match):
            return {**lead, "lead": lead["name"], "full_name": lead["lead_name"]}

    if contacts and are_same_phone_number(
        contacts[0]["matched_phone"], phone_number, country, validate=not exact_match
    ):
        return contacts[0]

    return {"mobile_no": phone_number}


def get_contact_by_phone_number(phone_number: str) -> dict:
    """`crm/integrations/api.py:157-165`: a number that parses is searched by its national
    part; one that does not is searched verbatim, with `exact_match`."""
    number = parse_phone_number(phone_number)
    if number.get("is_valid"):
        return get_contact(number.get("national_number"), number.get("country"))
    return get_contact(phone_number, number.get("country") or DEFAULT_REGION, exact_match=True)


def get_contact_lead_or_deal_from_number(number: str):
    """`crm/integrations/api.py:140-154`: `(docname, doctype)`, upstream's order."""
    contact = get_contact_by_phone_number(number)
    if not contact.get("name"):
        return None, None
    if contact.get("lead"):
        return contact["lead"], "CRM Lead"
    if contact.get("deal"):
        return contact["deal"], "CRM Deal"
    return contact["name"], "Contact"


# -- the call-log row (old `models/telephony.py:201-258`) ------------------------------------


def seconds_to_duration(seconds) -> str:
    """`crm/utils/__init__.py:seconds_to_duration`, verbatim: `1h 1m 1s` with every zero
    part left out, and `0s` for nothing."""
    if not seconds:
        return "0s"
    seconds = int(seconds)
    hours = seconds // 3600
    minutes = (seconds % 3600) // 60
    seconds = (seconds % 3600) % 60
    if hours and minutes and seconds:
        return f"{hours}h {minutes}m {seconds}s"
    if hours and minutes:
        return f"{hours}h {minutes}m"
    if hours and seconds:
        return f"{hours}h {seconds}s"
    if minutes and seconds:
        return f"{minutes}m {seconds}s"
    if hours:
        return f"{hours}h"
    if minutes:
        return f"{minutes}m"
    return f"{seconds}s"


def _user_label(name) -> dict:
    """`frappe.db.get_values("User", name, ["full_name", "user_image"])`."""
    from accounts.models import User

    row = None
    if name:
        row = User._default_manager.filter(pk=name).values_list("full_name", "user_image").first()
    full_name, image = row if row else (None, None)
    return {"label": full_name, "image": image}


def _contact_label(number) -> dict:
    contact = get_contact_by_phone_number(number) if number else {}
    return {"label": contact.get("full_name", "Unknown"), "image": contact.get("image")}


def parse_call_log(call: dict) -> dict:
    """`crm_call_log.py:parse_call_log`, verbatim: the timeline and the call-log list read
    `_duration`, `_caller`, `_receiver` and `activity_type` off each row. The caller of an
    incoming call is the contact behind `from`; of an outgoing one, the user in `caller`.
    `show_recording` starts False."""
    call["show_recording"] = False
    call["_duration"] = seconds_to_duration(call.get("duration"))
    if call.get("type") == "Incoming":
        call["activity_type"] = "incoming_call"
        call["_caller"] = _contact_label(call.get("from"))
        call["_receiver"] = _user_label(call.get("receiver"))
    elif call.get("type") == "Outgoing":
        call["activity_type"] = "outgoing_call"
        call["_caller"] = _user_label(call.get("caller"))
        call["_receiver"] = _contact_label(call.get("to"))
    return call
