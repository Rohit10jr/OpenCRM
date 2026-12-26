"""The list view's `fields` block lists only what the resource lets the caller read (A-90
item 3; Codex R-7; PE-12b, PE-16). New: no old test covers it. No served resource leaves
a model field out of its allowlist today, so the Widget's list is narrowed here.
"""

import pytest

from tests_support.views import WidgetViewSet

pytestmark = pytest.mark.django_db
URL = "/api/v1/test-widgets/list-view/"


def fieldnames(client):
    response = client.post(URL, {"filters": {}, "order_by": "modified desc"}, format="json")
    assert response.status_code == 200, response.content[:300]
    return {field["fieldname"] for field in response.json()["message"]["fields"]}


def test_a_field_outside_the_readable_list_is_not_in_the_fields_block(monkeypatch, auth_api):
    assert "priority" in fieldnames(auth_api)
    narrowed = tuple(name for name in WidgetViewSet.readable_fields if name != "priority")
    monkeypatch.setattr(WidgetViewSet, "readable_fields", narrowed)
    names = fieldnames(auth_api)
    assert "priority" not in names
    assert {"name", "modified", "_assign"} <= names, "the engine's standard fields stay"
