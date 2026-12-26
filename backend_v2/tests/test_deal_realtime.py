"""Subscribing to a deal's realtime events runs the deal's rules (specs/NOTIFICATIONS.md §7,
"what waits for SALES"; specs/SALES.md §4, milestone 6). As `test_lead_realtime.py`, for CRM Deal.

Ported from `backend/tests/test_phase6_realtime.py`'s subscribe cases, which made a CRM Lead
(NOTIFICATIONS ported them on a CRM Notification until SALES): a lead the caller may read is
subscribed, someone else's is refused with the same answer as a missing one. Parametrised over
the same callers as `test_deal_protection.py` (Codex R-43). Conventions as
`tests/test_realtime_socket.py`; a transactional test flushes `sales/0002`'s rows, so the
default status is written here.
"""

from __future__ import annotations

import json

import pytest
from channels.db import database_sync_to_async
from channels.routing import URLRouter
from channels.testing import WebsocketCommunicator

pytestmark = pytest.mark.django_db(transaction=True)

RECEIVE_TIMEOUT = 15

#: As `test_lead_protection.CALLERS`, with the hierarchy on.
CALLERS = {
    "owner": True, "manager_above": True, "assigned_open": True, "assigned_closed": True,
    "sales_manager_outside_tree": True, "sysmgr": True, "administrator": True,
    "sibling_peer": False, "outside_peer": False, "assigned_cancelled": False, "norole": False,
}


def _application():
    from config.routing import websocket_urlpatterns

    return URLRouter(websocket_urlpatterns)


async def _connect(user):
    from accounts.services import issue_tokens

    token = (await database_sync_to_async(issue_tokens)(user))["access"]
    communicator = WebsocketCommunicator(_application(), f"/ws/realtime?token={token}")
    await communicator.connect()
    return communicator


async def _subscribe(communicator, name):
    await communicator.send_to(text_data=json.dumps({"event": "doc_subscribe", "args": ["CRM Deal", name]}))
    return json.loads(await communicator.receive_from(timeout=RECEIVE_TIMEOUT))


@database_sync_to_async
def _setup(caller, administrator, make_user):
    """The lead owned by `rep` under boss -> manager -> rep (+ sibling), the hierarchy on,
    and the caller."""
    from accounts.models import CRMSalesHierarchy
    from activities.models import ToDo
    from configuration.models import FCRMSettings
    from sales.models import CRMDeal, CRMDealStatus

    if not CRMDealStatus.objects.filter(pk="Qualification").exists():
        CRMDealStatus(deal_status="Qualification", type="Open").save(user=administrator)
    settings = FCRMSettings.load_or_create(user=administrator)
    settings.enable_sales_hierarchy = True
    settings.save(user=administrator)

    users = {
        "boss": make_user("boss@example.com", roles=["Sales Manager"]),
        "manager": make_user("manager@example.com", roles=["Sales Manager"]),
        "rep": make_user("rep@example.com", roles=["Sales User"]),
        "sibling": make_user("sibling@example.com", roles=["Sales User"]),
        "outsider": make_user("outsider@example.com", roles=["Sales User"]),
        "outside_manager": make_user("outsidemgr@example.com", roles=["Sales Manager"]),
        "sysmgr": make_user("sysmgr@example.com", roles=["System Manager"]),
        "norole": make_user("norole@example.com"),
    }
    boss = CRMSalesHierarchy(user=users["boss"], full_name="Boss")
    boss.save(user=administrator)
    manager = CRMSalesHierarchy(user=users["manager"], full_name="Manager", reports_to=boss)
    manager.save(user=administrator)
    for key in ("rep", "sibling"):
        CRMSalesHierarchy(user=users[key], full_name=key.title(), reports_to=manager).save(user=administrator)

    deal = CRMDeal(organization_name="Realtime", deal_owner=users["rep"])
    deal.save(user=users["rep"])

    simple = {
        "owner": "rep", "manager_above": "manager", "sibling_peer": "sibling",
        "outside_peer": "outsider", "sales_manager_outside_tree": "outside_manager",
        "sysmgr": "sysmgr", "norole": "norole",
    }
    if caller in simple:
        return deal.name, users[simple[caller]]
    if caller == "administrator":
        return deal.name, administrator
    status = caller.split("_", 1)[1].title()
    assignee = make_user(f"{caller}@example.com", roles=["Sales User"])
    todo = ToDo(reference_type="CRM Deal", reference_name=deal.name, allocated_to=assignee,
                status="Cancelled" if status == "Cancelled" else "Open")
    todo.save(user=assignee)
    if status == "Closed":
        todo.status = "Closed"
        todo.save(user=assignee)
    CRMDeal.objects.filter(pk=deal.pk).update(deal_owner=users["rep"])
    return deal.name, assignee


@pytest.mark.asyncio
@pytest.mark.parametrize("caller", list(CALLERS))
async def test_subscribing_to_a_deal_for_each_caller(administrator, make_user, caller):
    name, user = await _setup(caller, administrator, make_user)
    communicator = await _connect(user)
    frame = await _subscribe(communicator, name)
    refused = {"event": "error", "message": "No permission to subscribe to CRM Deal"}
    if CALLERS[caller]:
        assert frame == {"event": "doc_subscribed", "message": {"doctype": "CRM Deal", "name": name}}
    else:
        # The same answer as a lead that does not exist.
        assert frame == refused
        assert await _subscribe(communicator, "CRM-DEAL-NONE") == refused
    await communicator.disconnect()
