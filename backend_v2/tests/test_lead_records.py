"""A lead's assignment cache, its delete cleanup and its communication status default
(specs/SALES.md §3-§4, milestone 3).

Ported (REBUILD_PLAN S14) from `backend/tests/test_crm_behaviour.py:436-455` (the Lead
`_assign` cases), `backend/tests/test_doc_caches.py:235-275` (the Lead cases; `:277-295` needs
a Deal, milestone 5) and `backend/tests/test_sla_selection.py:89-93` (the Lead half);
expected answers unchanged. Fixture changes only: `sales/0002`'s statuses; `objects.create`
becomes `save(user=...)`.
"""

import pytest

from activities.models import ToDo
from sales.models import CRMLead, CRMLeadStatus, CRMProducts, CRMStatusChangeLog

pytestmark = pytest.mark.django_db


@pytest.fixture
def status():
    return CRMLeadStatus.objects.get(pk="New")


def _lead(user, **values):
    lead = CRMLead(**values)
    lead.save(user=user)
    return lead


def _todo(user, **values):
    todo = ToDo(**values)
    todo.save(user=user)
    return todo


def _product(user, lead):
    row = CRMProducts(parenttype="CRM Lead", parent=str(lead.pk), idx=1, product_name="Widget", rate=10)
    row.save(user=user)
    return row


# --- `_assign` (`test_crm_behaviour.py:436-455`) ---------------------------------------------


def test_assigning_a_lead_updates_its_assign_cache(alice, bob, status):
    lead = _lead(alice, status=status, first_name="Ada")
    _todo(alice, reference_type="CRM Lead", reference_name=lead.name, allocated_to=bob, status="Open")
    lead.refresh_from_db()
    assert lead._assign == [bob.name]


def test_cancelling_the_todo_clears_the_lead_assign_cache(alice, bob, status):
    lead = _lead(alice, status=status, first_name="Ada")
    todo = _todo(alice, reference_type="CRM Lead", reference_name=lead.name, allocated_to=bob, status="Open")
    todo.status = "Cancelled"
    todo.save(user=alice)
    lead.refresh_from_db()
    assert lead._assign == []


# --- delete cleanup (`test_doc_caches.py:235-275`) -------------------------------------------


def test_deleting_a_lead_removes_its_polymorphic_children(alice, status):
    """The three multi-parent child tables have no FK, so Django cascades nothing."""
    lead = _lead(alice, first_name="Ada", lead_owner=alice, status=status)
    _product(alice, lead)
    assert CRMStatusChangeLog.objects.filter(parent=str(lead.pk)).exists()

    pk = lead.pk
    lead.delete()
    assert not CRMProducts.objects.filter(parent=str(pk)).exists()
    assert not CRMStatusChangeLog.objects.filter(parent=str(pk)).exists()


def test_another_leads_children_are_untouched(alice, status):
    """The filter is on `parenttype` *and* `parent` - deleting one lead must not take
    another's rows with it."""
    keep = _lead(alice, first_name="Keep", lead_owner=alice, status=status)
    drop = _lead(alice, first_name="Drop", lead_owner=alice, status=status)
    _product(alice, keep)
    _product(alice, drop)
    drop.delete()
    assert CRMProducts.objects.filter(parent=str(keep.pk)).exists()
    assert not CRMProducts.objects.filter(parent=str(drop.pk)).exists()


# --- the `Open` default (`test_sla_selection.py:89-93`) --------------------------------------


def test_new_sales_documents_default_communication_status_to_open(alice, status):
    assert _lead(alice, status=status, first_name="Lead").communication_status_id == "Open"
