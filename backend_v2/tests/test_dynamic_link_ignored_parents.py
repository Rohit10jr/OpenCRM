"""A Dynamic Link row whose parent doctype upstream ignores on delete never blocks one
(A-90 item 10; Codex R-10; v15 `frappe/model/delete_doc.py:404-417`). New: no old test.
"""

import json
from urllib.parse import quote

import pytest

from configuration.models import Country
from contacts.models import Address, Contact, DynamicLink

pytestmark = pytest.mark.django_db
CONTACTS = "/api/v1/contacts/"


@pytest.fixture
def jane(alice):
    contact = Contact(first_name="ZZ Linked")
    contact.save(user=alice)
    return contact


def link(user, name, parenttype, parent, target, idx=1):
    DynamicLink(
        name=name, parent=parent, parenttype=parenttype, parentfield="links",
        link_doctype="Contact", link_name=target.pk, idx=idx,
    ).save(user=user)


def test_a_communications_link_row_does_not_block_the_delete(auth_api, alice, jane):
    link(alice, "aa-comm", "Communication", "COMM-1", jane)
    response = auth_api.delete(f"{CONTACTS}{quote(jane.pk)}/")
    assert response.status_code == 200, response.content[:300]
    assert not Contact.objects.filter(pk=jane.pk).exists()


def test_the_blocking_row_is_picked_after_the_ignored_ones(auth_api, alice, jane):
    """The ignored row sorts first by name; the refusal still names the Address."""
    address = Address(
        address_title="ZZ Site", address_type="Office", address_line1="1 St",
        city="Pune", country=Country.objects.get(pk="India"),
    )
    address.save(user=alice)
    link(alice, "aa-todo", "ToDo", "TODO-1", jane)
    link(alice, "zz-addr", "Address", address.pk, jane)
    response = auth_api.delete(f"{CONTACTS}{quote(jane.pk)}/")
    assert response.status_code == 417
    assert response.json()["message"] == (
        f"Cannot delete or cancel because Contact {jane.pk} is linked with Address {address.pk} at Row: 1"
    )


def test_the_batch_check_skips_them_too(auth_api, alice, jane):
    link(alice, "aa-comm", "Communication", "COMM-1", jane)
    response = auth_api.post(f"{CONTACTS}bulk-delete/", {"items": json.dumps([jane.pk])}, format="json")
    assert response.status_code == 200, response.content[:300]
    assert not Contact.objects.filter(pk=jane.pk).exists()
