"""The shared linked-documents fixes of the Codex follow-up (A-90 items 7-9; Codex R-8,
R-17; PE-25, PE-26; DECISIONS 73). New tests on `tests_support`.
"""

import pytest
from django.db.models import RestrictedError

from core.mixins import linked
from core.mixins.linked import _clear_contact
from tests_support.models import ContactHolder, PolyContactHolder, PolyContactRow, Widget

pytestmark = pytest.mark.django_db


def save(document, user):
    document.save(user=user)
    return document


@pytest.fixture
def target(alice):
    return save(Widget(widget_name="Target", widget_owner=alice), alice)


def unlink(client, target, items, **flags):
    return client.post(
        f"/api/v1/test-widgets/{target.pk}/linked-documents/", {"items": items, **flags}, format="json"
    )


def item(document):
    return {"doctype": document.DOCTYPE, "docname": document.pk}


# --- item 7 ----------------------------------------------------------------------------------


def test_remove_contact_clears_only_the_contacts_table_of_a_polymorphic_model(alice):
    holder = save(PolyContactHolder(), alice)
    for field, value in (("contacts", "a"), ("contacts", "b"), ("other", "kept")):
        save(
            PolyContactRow(parent=holder.pk, parenttype=holder.DOCTYPE, parentfield=field, value=value),
            alice,
        )
    _clear_contact(holder)
    left = PolyContactRow.objects.filter(parent=holder.pk)
    assert [(row.parentfield, row.value) for row in left] == [("other", "kept")]


# --- item 8 ----------------------------------------------------------------------------------


def test_a_restricted_delete_skips_that_item_only(monkeypatch, alice, auth_api, target):
    """RESTRICT refuses like PROTECT: the item is skipped, its link stays cleared, and the
    request still answers success."""
    first = save(ContactHolder(widget=target, contact="Ada"), alice)
    second = save(ContactHolder(widget=target, contact="Bo"), alice)
    real = linked.delete_document

    def refuse_first(instance):
        if instance.pk == first.pk:
            raise RestrictedError("restricted", set())
        return real(instance)

    monkeypatch.setattr(linked, "delete_document", refuse_first)
    response = unlink(auth_api, target, [item(first), item(second)], delete=True)
    assert response.json() == {"message": "success"}
    assert ContactHolder.objects.filter(pk=first.pk).exists()
    assert not ContactHolder.objects.filter(pk=second.pk).exists()
    first.refresh_from_db()
    assert first.widget_id is None, "the refused delete keeps the cleared link (PE-26)"


def test_a_failed_clearing_skips_that_item_only(monkeypatch, alice, auth_api, target):
    """The clearing is inside the item's savepoint, so its failure rolls back that item
    alone and the next item is still cleared."""
    first = save(ContactHolder(widget=target, contact="Ada"), alice)
    second = save(ContactHolder(widget=target, contact="Bo"), alice)
    real = linked._clear_contact

    def fail_first(instance, urlconf=None):
        if instance.pk == first.pk:
            raise RestrictedError("restricted", set())
        return real(instance, urlconf)

    monkeypatch.setattr(linked, "_clear_contact", fail_first)
    response = unlink(auth_api, target, [item(first), item(second)], remove_contact=True)
    assert response.json() == {"message": "success"}
    first.refresh_from_db()
    second.refresh_from_db()
    assert (first.contact, second.contact) == ("Ada", None)


# --- item 9 ----------------------------------------------------------------------------------


def test_the_source_must_exist(auth_api):
    response = unlink(auth_api, Widget(pk="missing"), [])
    assert response.status_code == 404


def test_a_source_the_caller_may_not_write_changes_nothing(alice, auth_api, target):
    """The Widget's write rule refuses a `Locked` widget."""
    holder = save(ContactHolder(widget=target, contact="Ada"), alice)
    Widget.objects.filter(pk=target.pk).update(status="Locked")
    response = unlink(auth_api, target, [item(holder)], remove_contact=True)
    assert response.status_code == 403
    assert response.json()["message"] == f"No permission for Foundation Widget {target.pk}"
    holder.refresh_from_db()
    assert holder.contact == "Ada"
