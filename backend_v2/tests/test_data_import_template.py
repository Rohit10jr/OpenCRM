"""Data Import template downloads (specs/DATA_IMPORT.md §3.5; di-4).

Ported from ``backend/tests/test_data_import_template.py`` (S14): the 9 old tests with their
expected answers. ``download_template`` is ``GET /api/v1/data-imports/template/``, its inputs as
query parameters; ``upload_file``, ``frappe.client.insert``, ``get_preview_from_template`` and
``form_start_import`` are ``files/upload/``, ``POST data-imports/``, ``<name>/preview/`` and
``<name>/start/``. Records are saved through their models as the System Manager, where the old
tests used ``session_user``; the "Qualification" deal status is ``sales/0002``'s.

Then the new cases: every caller, Administrator by name with no role group included; the
refusals in the old order with their sentences and titles; the content types; GET only.
"""

from __future__ import annotations

import csv
import io
import json

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile

from activities.models import CRMTask
from contacts.models import Contact, ContactEmail
from core.models import DataImport
from sales.models import CRMDeal, CRMDealStatus, CRMProducts

pytestmark = pytest.mark.django_db

PATH = "/api/v1/data-imports/template/"
IMPORTS = "/api/v1/data-imports/"
UPLOAD = "/api/v1/files/upload/"


@pytest.fixture
def system_manager(make_user):
    return make_user("template-manager@example.com", roles=["System Manager"])


@pytest.fixture
def sales_manager(make_user):
    return make_user(
        "template-sales@example.com", roles=["Sales Manager", "Sales User"]
    )


def download(client, doctype, fields, **changes):
    params = {
        "doctype": doctype,
        "export_fields": json.dumps(fields),
        "export_records": "blank_template",
        "file_type": "CSV",
        **changes,
    }
    return client.get(PATH, params)


def rows_of(response):
    return list(csv.reader(io.StringIO(response.content.decode("utf-8"))))


def test_blank_csv_has_header_and_two_empty_rows(api_as, system_manager):
    response = download(
        api_as(system_manager), "Contact", {"Contact": ["first_name", "last_name"]}
    )

    assert response.status_code == 200, response.content[:500]
    assert response["Content-Disposition"] == 'attachment; filename="Contact.csv"'
    assert rows_of(response) == [["First Name", "Last Name"], [], []]


def test_child_headers_and_label_clash_fallbacks(api_as, system_manager, monkeypatch):
    client = api_as(system_manager)
    contact = rows_of(
        download(
            client,
            "Contact",
            {
                "Contact": ["email_id"],
                "email_ids": ["email_id", "is_primary"],
                "phone_nos": ["phone", "is_primary_phone"],
            },
        )
    )[0]
    assert contact[1:] == [
        "Email ID (Email IDs)",
        "Is Primary (Email IDs)",
        "Number (Contact Numbers)",
        "Is Primary Phone (Contact Numbers)",
    ]

    # Force the child descriptor's label to match the selected parent label.  The
    # route must then use upstream's child ``tablefield.fieldname`` fallback.
    monkeypatch.setattr(
        ContactEmail._meta.get_field("email_id"), "verbose_name", "Email Address"
    )
    monkeypatch.setattr(
        Contact._meta.get_field("email_id"),
        "verbose_name",
        "Email Address (Email IDs)",
    )
    clashing = rows_of(
        download(
            client,
            "Contact",
            {"Contact": ["email_id"], "email_ids": ["email_id"]},
        )
    )[0]
    assert clashing == ["Email Address (Email IDs)", "email_ids.email_id"]

    deal = rows_of(
        download(
            client,
            "CRM Deal",
            {"CRM Deal": ["products"], "products": ["product_name", "rate"]},
        )
    )[0]
    assert deal == ["Product Name (Products)", "Rate (Products)"]


def test_unknown_fields_and_keys_drop_and_name_adds_id(api_as, system_manager):
    response = download(
        api_as(system_manager),
        "CRM Task",
        {"CRM Task": ["name", "title", "not_a_field"], "not_a_table": ["title"]},
    )
    assert rows_of(response)[0] == ["ID", "Title"]


def test_round_trip_blank_contact_template_previews_without_blocking_warnings(
    api_as, system_manager, settings, tmp_path
):
    settings.MEDIA_ROOT = tmp_path
    client = api_as(system_manager)
    response = download(
        client,
        "Contact",
        {
            "Contact": ["first_name", "last_name"],
            "email_ids": ["email_id"],
            "phone_nos": ["phone"],
        },
    )
    rows = rows_of(response)
    rows[1] = ["Ada", "Lovelace", "ada@example.test", "+1 555 0100"]
    output = io.StringIO()
    csv.writer(output, quoting=csv.QUOTE_NONNUMERIC).writerows(rows)

    uploaded = client.post(
        UPLOAD,
        {
            "file": SimpleUploadedFile("Contact.csv", output.getvalue().encode()),
            "is_private": 1,
        },
        format="multipart",
    ).json()["message"]
    inserted = client.post(
        IMPORTS,
        {
            "reference_doctype": "Contact",
            "import_type": "Insert New Records",
            "mute_emails": True,
            "google_sheets_url": "",
            "import_file": uploaded["file_url"],
        },
        format="json",
    )
    assert inserted.status_code == 200, inserted.content[:500]
    name = inserted.json()["message"]["name"]
    preview = client.get(f"{IMPORTS}{name}/preview/")
    assert preview.status_code == 200, preview.content[:500]
    assert not [
        warning
        for warning in preview.json()["message"]["warnings"]
        if warning.get("type") != "info"
    ]

    started = client.post(f"{IMPORTS}{name}/start/", {}, format="json")
    assert started.status_code == 200, started.content[:500]
    assert DataImport.objects.get(pk=name).status == "Success"
    contact = Contact.objects.get(first_name="Ada", last_name="Lovelace")
    assert contact.email_id == "ada@example.test"
    assert contact.phone == "+1 555 0100"


def test_record_limits_and_children_use_continuation_rows(api_as, system_manager):
    status = CRMDealStatus.objects.get(pk="Qualification")
    deals = []
    for i in range(7):
        deal = CRMDeal(status=status, lead_name=f"Deal {i}")
        deal.save(user=system_manager)
        deals.append(deal)
    for idx, (product_name, rate) in enumerate((("One", 10), ("Two", 20)), 1):
        CRMProducts(
            parenttype="CRM Deal",
            parent=str(deals[-1].pk),
            parentfield="products",
            idx=idx,
            product_name=product_name,
            rate=rate,
        ).save(user=system_manager)
    fields = {"CRM Deal": ["lead_name"], "products": ["product_name", "rate"]}
    client = api_as(system_manager)

    five = rows_of(download(client, "CRM Deal", fields, export_records="5_records"))
    all_rows = rows_of(download(client, "CRM Deal", fields, export_records="all"))
    assert len([row for row in five[1:] if row and row[0]]) == 5
    assert len([row for row in all_rows[1:] if row and row[0]]) == 7
    assert all_rows[1][1:] == ["One", "10.0"]
    assert all_rows[2] == ["", "Two", "20.0"]


def test_contact_child_records_export_booleans_on_continuation_rows(
    api_as, system_manager
):
    contact = Contact.objects.create_for_user(user=system_manager, first_name="Ada")
    ContactEmail(
        parent_contact=contact, idx=1, email_id="ada@example.test", is_primary=True,
    ).save(user=system_manager)
    ContactEmail(
        parent_contact=contact, idx=2, email_id="ada.alt@example.test", is_primary=False,
    ).save(user=system_manager)

    response = download(
        api_as(system_manager),
        "Contact",
        {"Contact": ["first_name"], "email_ids": ["email_id", "is_primary"]},
        export_records="all",
    )

    assert response.status_code == 200, response.content[:500]
    assert rows_of(response)[1:] == [
        ["Ada", "ada@example.test", "1"],
        ["", "ada.alt@example.test", "0"],
    ]


def test_excel_opens_and_csv_preserves_html(api_as, system_manager):
    CRMTask(title="HTML", description="<p>Hello <b>there</b></p>").save(user=system_manager)
    client = api_as(system_manager)
    csv_response = download(
        client, "CRM Task", {"CRM Task": ["description"]}, export_records="all"
    )
    assert rows_of(csv_response)[1] == ["<p>Hello <b>there</b></p>"]

    excel = download(
        client,
        "CRM Task",
        {"CRM Task": ["title"]},
        export_records="all",
        file_type="Excel",
    )
    assert excel.content.startswith(b"PK")
    try:
        import openpyxl
    except ImportError:
        return
    workbook = openpyxl.load_workbook(io.BytesIO(excel.content), read_only=True)
    assert workbook.active["A1"].value == "Title"


def test_bad_type_non_importable_and_sales_manager_are_refused(
    api_as, system_manager, sales_manager
):
    fields = {"CRM Task": ["title"]}
    assert (
        download(
            api_as(system_manager), "CRM Task", fields, file_type="PDF"
        ).status_code
        == 417
    )
    assert (
        download(api_as(system_manager), "User", {"User": ["name"]}).status_code == 403
    )
    assert download(api_as(sales_manager), "CRM Task", fields).status_code == 403


def test_list_hidden_field_is_refused_for_system_manager(
    api_as, system_manager, monkeypatch
):
    monkeypatch.setattr(CRMTask, "SENSITIVE_FIELDS", ("description",), raising=False)
    CRMTask(title="Secret", description="never-export-this").save(user=system_manager)
    response = download(
        api_as(system_manager),
        "CRM Task",
        {"CRM Task": ["title", "description"]},
        export_records="all",
    )
    assert response.status_code == 417
    assert b"never-export-this" not in response.content


# --- New: every caller, the refusals in order, the answer's shape -------------------------------

CALLERS = {
    "norole": (),
    "sales_user": ("Sales User",),
    "sales_manager": ("Sales Manager", "Sales User"),
    "sysmgr": ("System Manager",),
    "administrator": None,
}


@pytest.fixture
def callers(make_user, administrator):
    made = {
        key: make_user(f"tpl-{key}@example.com", roles=roles)
        for key, roles in CALLERS.items()
        if roles is not None
    }
    administrator.groups.clear()
    administrator.clear_roles_cache()
    made["administrator"] = administrator
    return made


def server_messages(response):
    return [json.loads(item) for item in json.loads(response.json()["_server_messages"])]


@pytest.mark.parametrize("caller", list(CALLERS))
def test_every_caller(api_as, callers, caller):
    response = download(api_as(callers[caller]), "CRM Task", {"CRM Task": ["title"]})
    if caller in ("sysmgr", "administrator"):
        assert response.status_code == 200, response.content[:300]
        assert response["Content-Type"] == "text/csv"
        assert rows_of(response) == [["Title"], [], []]
    else:
        assert response.status_code == 403
        assert response.json()["exc_type"] == "PermissionError"
        assert server_messages(response) == [{"message": "Not permitted", "title": "Not Permitted"}]


def test_the_refusals_come_in_the_old_order(api_as, callers):
    # A caller who is not an importer is refused first, whatever else is wrong.
    first = download(api_as(callers["sales_user"]), "User", {"User": ["name"]}, file_type="PDF")
    assert (first.status_code, first.json()["message"]) == (403, "Not permitted")
    # Then the doctype, before the file type.
    second = download(api_as(callers["sysmgr"]), "User", {"User": ["name"]}, file_type="PDF")
    assert second.status_code == 403
    assert server_messages(second) == [
        {"message": "User is not available for data import", "title": "Not Permitted"}
    ]
    # Then the file type.
    third = download(api_as(callers["sysmgr"]), "CRM Task", {"CRM Task": ["title"]}, file_type="PDF")
    assert third.status_code == 417
    assert server_messages(third) == [{"message": "File type must be CSV or Excel", "title": "Message"}]


def test_excel_answers_its_content_type_and_file_name(api_as, callers):
    response = download(api_as(callers["sysmgr"]), "CRM Task", {"CRM Task": ["title"]}, file_type="Excel")
    assert response.status_code == 200
    assert response["Content-Type"] == "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    assert response["Content-Disposition"] == 'attachment; filename="CRM Task.xlsx"'


def test_the_template_answers_get_only(api_as, callers):
    response = api_as(callers["sysmgr"]).post(PATH, {"doctype": "CRM Task"}, format="json")
    assert response.status_code == 405


def test_an_unknown_input_is_ignored(api_as, callers):
    plain = download(api_as(callers["sysmgr"]), "CRM Task", {"CRM Task": ["title"]})
    extra = download(
        api_as(callers["sysmgr"]), "CRM Task", {"CRM Task": ["title"]}, export_page_length="5", junk="x",
    )
    assert (extra.status_code, extra.content) == (plain.status_code, plain.content)


def test_an_input_named_user_is_not_the_caller(api_as, callers):
    refused = download(api_as(callers["sales_user"]), "CRM Task", {"CRM Task": ["title"]}, user="Administrator")
    assert (refused.status_code, refused.json()["message"]) == (403, "Not permitted")
    allowed = download(api_as(callers["sysmgr"]), "CRM Task", {"CRM Task": ["title"]}, user="Guest")
    assert allowed.status_code == 200


# --- New: what the review added (R-78) -----------------------------------------------------------


def test_json_string_inputs_are_decoded_as_the_old_dispatcher_decoded_them(api_as, system_manager):
    CRMTask(title="Stored").save(user=system_manager)
    client = api_as(system_manager)
    blank = client.get(
        PATH,
        {
            "doctype": '"CRM Task"',
            "export_fields": json.dumps({"CRM Task": ["title"]}),
            "export_records": '"blank_template"',
            "file_type": '"CSV"',
        },
    )
    assert blank.status_code == 200, blank.content[:300]
    assert rows_of(blank) == [["Title"], [], []]
    excel = download(client, '"CRM Task"', {"CRM Task": ["title"]}, file_type='"Excel"')
    assert excel["Content-Disposition"] == 'attachment; filename="CRM Task.xlsx"'
    limited = download(client, "CRM Task", {"CRM Task": ["title"]}, export_records='"5_records"')
    assert rows_of(limited) == [["Title"], ["Stored"]]


def test_the_file_type_defaults_only_when_it_is_not_sent(api_as, system_manager):
    client = api_as(system_manager)
    absent = client.get(
        PATH,
        {
            "doctype": "CRM Task",
            "export_fields": json.dumps({"CRM Task": ["title"]}),
            "export_records": "blank_template",
        },
    )
    assert absent.status_code == 200
    assert absent["Content-Type"] == "text/csv"
    for sent in ("", "null", '""', '["CSV"]'):
        refused = download(client, "CRM Task", {"CRM Task": ["title"]}, file_type=sent)
        assert refused.status_code == 417, sent
        assert server_messages(refused) == [{"message": "File type must be CSV or Excel", "title": "Message"}]


@pytest.mark.parametrize(
    ("sent", "shown"),
    [
        (None, "None"),
        ("null", "None"),
        ("", ""),
        ('["CRM Task"]', "['CRM Task']"),
        ('{"name": "CRM Task"}', "{'name': 'CRM Task'}"),
    ],
)
def test_a_missing_or_unusable_doctype_is_refused_pe_81(api_as, callers, sent, shown):
    params = {} if sent is None else {"doctype": sent}
    response = api_as(callers["sysmgr"]).get(PATH, params)
    sentence = f"{shown} is not available for data import"
    assert response.status_code == 403
    body = response.json()
    assert (body["exc_type"], body["message"], body["messages"]) == ("PermissionError", sentence, [sentence])
    assert server_messages(response) == [{"message": sentence, "title": "Not Permitted"}]
    # Who may call comes first, whatever the inputs.
    refused = api_as(callers["sales_manager"]).get(PATH, params)
    assert (refused.status_code, refused.json()["message"]) == (403, "Not permitted")


def test_the_csv_quotes_text_and_not_numbers(api_as, system_manager):
    deal = CRMDeal(status=CRMDealStatus.objects.get(pk="Qualification"), lead_name="100")
    deal.save(user=system_manager)
    CRMProducts(
        parenttype="CRM Deal", parent=str(deal.pk), parentfield="products", idx=1, product_name="One", rate=10,
    ).save(user=system_manager)
    response = download(
        api_as(system_manager),
        "CRM Deal",
        {"CRM Deal": ["lead_name"], "products": ["product_name", "rate"]},
        export_records="all",
    )
    label = response.content.split(b"\r\n")[0].split(b",")[0]
    assert response.content == label + b',"Product Name (Products)","Rate (Products)"\r\n"100","One",10.0\r\n'
    assert label.startswith(b'"') and label.endswith(b'"')


@pytest.mark.parametrize("trigger", ["=", "+", "-", "@", "\t", "\r"])
def test_the_csv_guards_text_that_starts_like_a_formula(api_as, system_manager, trigger):
    CRMTask(title=f"{trigger}1+1").save(user=system_manager)
    CRMTask(title=f"a{trigger}b").save(user=system_manager)
    response = download(api_as(system_manager), "CRM Task", {"CRM Task": ["title"]}, export_records="all")
    # Newest first; only the leading character is guarded.
    expected = f'"Title"\r\n"a{trigger}b"\r\n"\'{trigger}1+1"\r\n'
    assert response.content == expected.encode()
