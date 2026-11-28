"""A caller the resource's list rule excludes gets no kanban columns (DECISIONS 74; A-90
item 6; Codex R-21). New: no old test covers it; the old backend and upstream answer the
column names to anyone.
"""

import pytest

from contacts.models import Contact

pytestmark = pytest.mark.django_db
URL = "/api/v1/contacts/list-view/"


def kanban(client, column_field):
    response = client.post(
        URL,
        {"filters": {}, "view": {"view_type": "kanban"}, "column_field": column_field, "order_by": "modified desc"},
        format="json",
    )
    assert response.status_code == 200, response.content[:300]
    return [entry["column"]["name"] for entry in response.json()["message"]["data"]]


@pytest.fixture
def contacts(alice):
    contact = Contact(first_name="ZZ Board", user=alice)
    contact.save(user=alice)
    return contact


@pytest.mark.parametrize("column_field", ["user", "status"])
def test_an_outsider_gets_no_columns(api_as, make_user, contacts, column_field):
    """A link-target column (`user`) and a choice column (`status`) alike."""
    assert kanban(api_as(make_user("outsider@example.com")), column_field) == []


@pytest.mark.parametrize("column_field", ["user", "status"])
def test_a_crm_user_gets_the_columns(auth_api, contacts, column_field):
    assert kanban(auth_api, column_field) != []


@pytest.mark.parametrize("column_field", ["user", "status"])
def test_an_outsider_gets_no_columns_on_an_empty_table_too(api_as, make_user, column_field):
    """A-91 F4: excluded is a property of the rule (PE-29's none-rule), not of the data."""
    assert not Contact.objects.exists()
    assert kanban(api_as(make_user("outsider@example.com")), column_field) == []


def test_a_caller_whose_rule_matches_nothing_today_keeps_the_columns(api_as, alice, bob):
    """The Widget's list rule is own-or-ownerless: Bob sees none of Alice's widgets now,
    but his rule is not the none-rule, so the link-target columns (its `widget_owner`,
    the users Bob may list) stay."""
    from tests_support.models import Widget

    Widget(widget_name="Hers", status="Open", widget_owner=alice).save(user=alice)
    response = api_as(bob).post(
        "/api/v1/test-widgets/list-view/",
        {"filters": {}, "view": {"view_type": "kanban"}, "column_field": "widget_owner", "order_by": "modified desc"},
        format="json",
    )
    assert response.status_code == 200, response.content[:300]
    assert [entry["column"]["name"] for entry in response.json()["message"]["data"]] != []
