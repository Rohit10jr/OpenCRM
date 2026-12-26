"""SALES' shared child tables: CRM Products and CRM Status Change Log (specs/SALES.md §4,
milestone 2).

Ported from `backend/tests/test_phase3_endpoints.py:790-885` (REBUILD_PLAN S14); expected
answers unchanged. **One fixture change**, as SLA's stand-in (SLA §8 Q2): CRM Deal does not
exist until milestone 5, so the parent is the `tests_support` stand-in `Foundation Product
Holder`, which carries `total` and `net_total` and declares both tables as a Deal does.
`objects.create` becomes `save(user=...)`. Milestone 5 points these at CRM Deal.
"""

import pytest

from core.children import child_table_specs
from sales.models import CRMProducts, CRMStatusChangeLog
from tests_support.models import ProductHolder

pytestmark = pytest.mark.django_db

HOLDER = ProductHolder.DOCTYPE


@pytest.fixture
def deal_fixture(alice):
    holder = ProductHolder()
    holder.save(user=alice)
    return holder


def _row(parent, user, **values):
    row = CRMProducts(parenttype=HOLDER, parent=str(parent.pk), parentfield="products", **values)
    row.save(user=user)
    return row


def test_product_row_amount_is_qty_times_rate(deal_fixture, alice):
    row = _row(deal_fixture, alice, product_name="Widget", qty=3, rate=10, idx=1)
    assert float(row.amount) == 30
    assert float(row.net_amount) == 30
    assert float(row.discount_amount) == 0


def test_product_row_applies_the_discount(deal_fixture, alice):
    row = _row(deal_fixture, alice, product_name="Widget", qty=2, rate=100, discount_percentage=10, idx=1)
    assert float(row.amount) == 200
    assert float(row.discount_amount) == 20
    assert float(row.net_amount) == 180


def test_parent_totals_sum_the_rows(deal_fixture, alice):
    _row(deal_fixture, alice, product_name="A", qty=1, rate=100, idx=1)
    _row(deal_fixture, alice, product_name="B", qty=2, rate=50, discount_percentage=50, idx=2)
    deal_fixture.refresh_from_db()
    assert float(deal_fixture.total) == 200
    assert float(deal_fixture.net_total) == 150


def test_a_fully_discounted_deal_reports_zero_not_the_gross(deal_fixture, alice):
    """The subtle half of `update_total` (`crm_products.py:133-138`).

    `net_total = net_total || total` would report the gross for a 100% discount; the
    second branch exists precisely to stop that, and it is easy to drop when porting.
    """
    _row(deal_fixture, alice, product_name="Freebie", qty=1, rate=500, discount_percentage=100, idx=1)
    deal_fixture.refresh_from_db()
    assert float(deal_fixture.total) == 500
    assert float(deal_fixture.net_total) == 0


def test_removing_a_row_recomputes_the_totals(deal_fixture, alice):
    row = _row(deal_fixture, alice, product_name="A", qty=1, rate=100, idx=1)
    row.delete()
    deal_fixture.refresh_from_db()
    assert float(deal_fixture.total) == 0


def test_totals_do_not_bump_modified(deal_fixture, alice):
    """A totals refresh must not re-order every list view sorted by modified."""
    before = ProductHolder.objects.get(pk=deal_fixture.pk).modified
    _row(deal_fixture, alice, product_name="A", qty=1, rate=100, idx=1)
    assert ProductHolder.objects.get(pk=deal_fixture.pk).modified == before


# --- new: the declarations SALES' parents rely on -------------------------------------------


def test_both_tables_resolve_as_polymorphic_children():
    specs = child_table_specs(ProductHolder)
    assert specs["products"]["model"] is CRMProducts
    assert specs["status_change_log"]["model"] is CRMStatusChangeLog
    assert specs["products"]["polymorphic"] and specs["status_change_log"]["polymorphic"]


def test_the_status_log_keeps_from_and_to_under_their_real_names(deal_fixture, alice):
    row = CRMStatusChangeLog(
        parenttype=HOLDER, parent=str(deal_fixture.pk), parentfield="status_change_log",
        **{"from": "New", "to": "Contacted"},
    )
    row.save(user=alice)
    stored = CRMStatusChangeLog.objects.filter(**{"from": "New"}).get()
    assert (getattr(stored, "from"), getattr(stored, "to")) == ("New", "Contacted")
    assert {"from", "to"} <= set(CRMStatusChangeLog.CHILD_FIELDS)


def test_deleting_the_parent_removes_its_rows(deal_fixture, alice):
    """The generic cascade removes polymorphic children (`core/children.py`)."""
    _row(deal_fixture, alice, product_name="A", qty=1, rate=100, idx=1)
    CRMStatusChangeLog(
        parenttype=HOLDER, parent=str(deal_fixture.pk), parentfield="status_change_log"
    ).save(user=alice)
    deal_fixture.delete()
    assert not CRMProducts.objects.exists()
    assert not CRMStatusChangeLog.objects.exists()
