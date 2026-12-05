"""The steps every dashboard read shares (specs/DASHBOARD.md §3.2, §3.3; old
`backend/crm_app/api/dashboard.py`): the role check, the dates, the scope, the comparison
period, the currency symbol, and the Lead and Deal querysets every chart starts from.

The caller is passed in (S16). Every chart reads through the caller's Lead or Deal list rule
(`sales.permissions.list_rule`), as `backend/`'s `base_queryset`, so a caller's figures never
count a record they may not list.
"""

from __future__ import annotations

import datetime

from dateutil import parser as date_parser
from dateutil.parser import ParserError

from accounts.roles import ADMINISTRATOR, ROLE_SALES_MANAGER, ROLE_SALES_USER, ROLE_SYSTEM_MANAGER
from core.exceptions import PermissionError as APIPermissionError
from core.exceptions import ValidationError
from core.roles import has_crm_role
from core.translate import _


def require_dashboard_role(user) -> None:
    """`sales_user_only` (`:96-100`): System Manager, Sales Manager or Sales User, and
    Administrator by name (PE-60); anyone else 403 with upstream's sentence and title
    (`crm/utils/__init__.py:127-141`, PE-66)."""
    if not has_crm_role(user):
        raise APIPermissionError(_("You are not permitted to access this resource."), title=_("Not Allowed"))



def reset_to_default(user) -> str:
    """`reset_to_default` (`:819-826`): only its own check, a System Manager or Administrator by
    name (PE-60), else 403 with upstream `only_for`'s sentence and title (version-15
    `frappe/__init__.py:947-969`, PE-66); the Manager Dashboard's `layout` set back to the
    default (created when missing). Answers the layout string (upstream answers nothing)."""
    from dashboard.layout import MANAGER_DASHBOARD
    from dashboard.models import CRMDashboard
    from dashboard.restore import manager_dashboard

    if user.name != ADMINISTRATOR and ROLE_SYSTEM_MANAGER not in user.get_roles():
        raise APIPermissionError(
            _("This action is only allowed for {0}").format(f"<strong>{_(ROLE_SYSTEM_MANAGER)}</strong>"),
            title=_("Not Permitted"),
        )
    manager_dashboard(user, force=True)
    return CRMDashboard._default_manager.get(pk=MANAGER_DASHBOARD).layout

def _today() -> datetime.date:
    """The process's date, as `backend/`'s `datetime.date.today()` (its `_today`)."""
    return datetime.date.today()


def _first_day(value: datetime.date) -> datetime.date:
    return value.replace(day=1)


def _last_day(value: datetime.date) -> datetime.date:
    if value.month == 12:
        return value.replace(day=31)
    return value.replace(month=value.month + 1, day=1) - datetime.timedelta(days=1)


def parse_date(value) -> datetime.date | None:
    """`frappe.utils.getdate` (`data.py:87-107`), as `backend/`'s `_parse_date`: dateutil's
    parser; a string it cannot read is 417 "<strong>{value}</strong> is not a valid date
    string.", title "Invalid Date" (FINDINGS 21)."""
    if not value:
        return None
    if isinstance(value, datetime.datetime):
        return value.date()
    if isinstance(value, datetime.date):
        return value
    try:
        return date_parser.parse(str(value)).date()
    except (ParserError, ValueError, OverflowError):
        raise ValidationError(
            _("{0} is not a valid date string.").format(f"<strong>{value}</strong>"), title=_("Invalid Date")
        ) from None


def resolve_range(from_date, to_date) -> tuple[datetime.date, datetime.date]:
    """`:132-140`: when either date is missing, the first day of the month of `from_date`
    (or today) to the last day of the month of `to_date` (or today)."""
    parsed_from = parse_date(from_date)
    parsed_to = parse_date(to_date)
    if not parsed_from or not parsed_to:
        today = _today()
        parsed_from = _first_day(parsed_from or today)
        parsed_to = _last_day(parsed_to or today)
    return parsed_from, parsed_to


def resolve_scope(caller, requested: str | None) -> str | None:
    """`:143-150`: a Sales User who is neither Sales Manager nor System Manager always gets
    their own figures; anyone else the `user` asked for, or everyone's."""
    roles = caller.get_roles()
    is_manager = ROLE_SALES_MANAGER in roles or ROLE_SYSTEM_MANAGER in roles
    if ROLE_SALES_USER in roles and not is_manager:
        return caller.name
    return requested or None


def period_before(from_date, to_date) -> tuple[datetime.date, datetime.date]:
    """`:160-205`: the window before, of the same length as the chosen one (UPSTREAM_BUGS 13,
    fixed in `backend/`: upstream's is one day short), half-open: the callers count
    `>= prev_from` and `< from_date`. A single day still gets a one-day baseline."""
    length = (to_date - from_date).days + 1 or 1
    return from_date - datetime.timedelta(days=length), from_date


def delta(current: float, previous: float) -> float:
    """`:121-123`: the percentage change, 0 with no earlier figure."""
    if not previous:
        return 0
    return (current - previous) / previous * 100


def base_currency_symbol() -> str:
    """`:363-379`: the symbol of FCRM Settings' currency, USD's when none is set, `""` for a
    currency with no symbol."""
    from configuration.models import Currency, FCRMSettings

    base_currency = FCRMSettings._default_manager.values_list("currency", flat=True).first() or "USD"
    return Currency._default_manager.filter(pk=base_currency).values_list("symbol", flat=True).first() or ""


def lead_queryset(user, scope: str | None):
    """The caller's Lead list, narrowed to `scope`'s leads (`lead_owner`) when one is set."""
    from sales.models import CRMLead
    from sales.permissions import list_rule

    return _scoped(CRMLead, list_rule(user, "CRM Lead"), "lead_owner", scope)


def deal_queryset(user, scope: str | None):
    """The caller's Deal list, narrowed to `scope`'s deals (`deal_owner`) when one is set."""
    from sales.models import CRMDeal
    from sales.permissions import list_rule

    return _scoped(CRMDeal, list_rule(user, "CRM Deal"), "deal_owner", scope)


def _scoped(model, rule, owner_field: str, scope: str | None):
    queryset = model._default_manager.all()
    if rule is not None:
        queryset = queryset.filter(rule)
    if scope:
        queryset = queryset.filter(**{f"{owner_field}_id": scope})
    return queryset
