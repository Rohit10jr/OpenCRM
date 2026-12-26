"""Field names in stored layouts and quick filters reach only a caller who may read them
(A-90 items 1 and 2; Codex R-5; PE-16, PE-18).

New: no old test covers these. Email Account is the example: `email_id` is readable to
everyone, `smtp_server` only to System Manager or Administrator (its RESTRICTED_FIELDS).
"""

import json

import pytest

from configuration.models import CRMFieldsLayout, CRMGlobalSettings

pytestmark = pytest.mark.django_db
LAYOUTS = "/api/v1/fields-layouts/"
SETTINGS = "/api/v1/global-settings/"

IN_COLUMN = [{"name": "s", "columns": [{"name": "c", "fields": ["email_id", "smtp_server"]}]}]
ON_A_SECTION = [{"name": "s", "fields": ["smtp_server"], "columns": [{"name": "c", "fields": ["email_id"]}]}]


@pytest.fixture
def manager(make_user):
    return make_user("manager@example.com", roles=["Sales Manager", "Sales User"])


@pytest.fixture
def stored(administrator):
    """A layout an older save let through: a `fields` list on a section."""
    row = CRMFieldsLayout(dt="Email Account", type="Quick Entry", layout=json.dumps(IN_COLUMN))
    row.save(user=administrator)
    CRMFieldsLayout.objects.filter(pk=row.pk).update(layout=json.dumps(ON_A_SECTION))
    return CRMFieldsLayout.objects.get(pk=row.pk)


def save(client, layout, doctype="Email Account"):
    return client.post(
        f"{LAYOUTS}save/", {"doctype": doctype, "type": "Quick Entry", "layout": json.dumps(layout)}, format="json"
    )


def names_in(layout_text):
    found = []

    def walk(node):
        if isinstance(node, dict):
            for key, value in node.items():
                if key == "fields" and isinstance(value, list):
                    found.extend(v for v in value if isinstance(v, str))
                else:
                    walk(value)
        elif isinstance(node, list):
            for item in node:
                walk(item)

    walk(json.loads(layout_text) if isinstance(layout_text, str) else layout_text)
    return found


# --- item 1: on save -------------------------------------------------------------------------


def test_a_fields_list_outside_a_column_is_refused_on_save(api_as, manager):
    response = save(api_as(manager), ON_A_SECTION)
    assert response.status_code == 417
    assert response.json()["message"] == "A layout's field lists hold fieldnames only"


def test_a_column_entry_that_is_not_a_fieldname_of_the_doctype_is_refused(api_as, manager):
    bad = [{"name": "s", "columns": [{"name": "c", "fields": ["email_id", "no_such_field"]}]}]
    response = save(api_as(manager), bad)
    assert response.status_code == 417
    assert response.json()["message"] == "A layout's field lists hold fieldnames only"


def test_the_resource_refuses_the_same(api_as, manager, administrator):
    response = api_as(administrator).post(
        LAYOUTS, {"dt": "Email Account", "type": "Data Fields", "layout": json.dumps(ON_A_SECTION)}, format="json"
    )
    assert response.status_code == 417
    assert response.json()["message"] == "A layout's field lists hold fieldnames only"


def test_a_layout_in_columns_with_real_fieldnames_is_saved(api_as, manager):
    response = save(api_as(manager), IN_COLUMN)
    assert response.status_code == 200, response.content[:300]


# --- item 1: on read ---------------------------------------------------------------------------


def test_the_resource_record_names_only_readable_fields(auth_api, stored):
    layout = auth_api.get(f"{LAYOUTS}{stored.pk}/").json()["message"]["layout"]
    assert names_in(layout) == ["email_id"], "smtp_server is restricted, on the section or in a column"


def test_the_resource_list_and_value_name_only_readable_fields(auth_api, stored):
    listed = auth_api.get(LAYOUTS, {"fields": '["name", "layout"]'}).json()["message"]
    assert [names_in(r["layout"]) for r in listed if r["name"] == stored.pk] == [["email_id"]]
    value = auth_api.get(f"{LAYOUTS}value/", {"fieldname": "layout", "filters": json.dumps({"name": stored.pk})})
    assert names_in(value.json()["message"]["layout"]) == ["email_id"]


@pytest.mark.parametrize(
    "base,column", [("/api/v1/fields-layouts/", "layout"), ("/api/v1/global-settings/", "json")]
)
def test_the_stored_text_cannot_be_filtered_or_sorted(auth_api, base, column):
    """A-91 F3: a filter or a sort on the stored text would tell whether a field the
    caller may not read is in it."""
    filtered = auth_api.get(base, {"filters": json.dumps([[column, "like", "%smtp_server%"]])})
    assert filtered.status_code == 400, filtered.content[:300]
    assert filtered.json()["message"] == f"Cannot filter on '{column}'"
    sorted_ = auth_api.get(base, {"order_by": f"{column} asc"})
    assert sorted_.status_code == 417, sorted_.content[:300]


def test_a_listed_layout_without_its_name_names_nothing(auth_api, stored):
    """A-91 F3: a list row that cannot be placed on its record answers no fieldnames; the
    request's filters place `value/`'s single row only."""
    listed = auth_api.get(
        LAYOUTS, {"fields": '["layout"]', "filters": json.dumps({"dt": "Email Account"})}
    ).json()["message"]
    assert listed and all(names_in(row["layout"]) == [] for row in listed)


def test_a_privileged_caller_still_reads_every_name(api_as, administrator, stored):
    layout = api_as(administrator).get(f"{LAYOUTS}{stored.pk}/").json()["message"]["layout"]
    assert sorted(names_in(layout)) == ["email_id", "smtp_server"]


def test_the_layout_call_leaves_out_a_list_outside_a_column_too(auth_api, stored):
    tabs = auth_api.get(f"{LAYOUTS}layout/", {"doctype": "Email Account", "type": "Quick Entry"}).json()["message"]
    assert "smtp_server" not in json.dumps(tabs)


# --- item 2: quick filters on the CRM Global Settings resource ----------------------------------


@pytest.fixture
def quick_filters(administrator):
    row = CRMGlobalSettings(dt="Email Account", type="Quick Filters", json=json.dumps(["email_id", "smtp_server"]))
    row.save(user=administrator)
    return row


def test_a_quick_filters_row_names_only_readable_fields(auth_api, quick_filters):
    record = auth_api.get(f"{SETTINGS}{quick_filters.pk}/").json()["message"]
    assert json.loads(record["json"]) == ["email_id"]
    listed = auth_api.get(SETTINGS, {"fields": '["name", "json"]'}).json()["message"]
    assert [json.loads(r["json"]) for r in listed if r["name"] == quick_filters.pk] == [["email_id"]]
    value = auth_api.get(f"{SETTINGS}value/", {"fieldname": "json", "filters": json.dumps({"name": quick_filters.pk})})
    assert json.loads(value.json()["message"]["json"]) == ["email_id"]


def test_a_privileged_caller_reads_every_quick_filter(api_as, administrator, quick_filters):
    record = api_as(administrator).get(f"{SETTINGS}{quick_filters.pk}/").json()["message"]
    assert json.loads(record["json"]) == ["email_id", "smtp_server"]
