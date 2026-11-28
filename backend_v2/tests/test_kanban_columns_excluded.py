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
