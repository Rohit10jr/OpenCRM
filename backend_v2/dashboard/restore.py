"""DASHBOARD's restore writer for `restore_defaults` (specs/DASHBOARD.md §3.1; CONFIGURATION
§10.3).

The Manager Dashboard, as the old `create_default_manager_dashboard(force)` writes it
(`backend/crm_app/api/dashboard.py`): created with the default layout when missing; with
`force`, an existing row's `layout` is set back to the default and saved in place.
"""

from __future__ import annotations

from dashboard.layout import DEFAULT_DASHBOARD_LAYOUT_JSON, MANAGER_DASHBOARD


def manager_dashboard(user, force: bool = False) -> int:
    from dashboard.models import CRMDashboard

    existing = CRMDashboard._default_manager.filter(pk=MANAGER_DASHBOARD).first()
    if existing is None:
        CRMDashboard(title=MANAGER_DASHBOARD, layout=DEFAULT_DASHBOARD_LAYOUT_JSON).save(user=user)
        return 1
    if not force:
        return 0
    existing.layout = DEFAULT_DASHBOARD_LAYOUT_JSON
    existing.save(user=user)
    return 1
