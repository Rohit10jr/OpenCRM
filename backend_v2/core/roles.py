"""The role checks the resources share (L-9; Codex R-40).

- **A CRM role:** Sales User, Sales Manager, System Manager, or Administrator. A caller
  without one reaches none of the records that rule guards (PE-29, PE-49, PE-50).
- **A manager:** Sales Manager, System Manager, or Administrator.
"""

from django.db.models import Q

from accounts.roles import (
    ADMINISTRATOR,
    ROLE_SALES_MANAGER,
    ROLE_SALES_USER,
    ROLE_SYSTEM_MANAGER,
)

MANAGER_ROLES = frozenset({ROLE_SYSTEM_MANAGER, ROLE_SALES_MANAGER})
CRM_ROLES = frozenset({ROLE_SALES_USER, ROLE_SALES_MANAGER, ROLE_SYSTEM_MANAGER})


def is_manager(user) -> bool:
    return user.name == ADMINISTRATOR or bool(user.get_roles() & MANAGER_ROLES)


def has_crm_role(user) -> bool:
    return user.name == ADMINISTRATOR or bool(user.get_roles() & CRM_ROLES)


def manager_list_rule(user):
    """Every row for a manager; an empty list for anyone else."""
    return None if is_manager(user) else Q(pk__in=[])


def crm_role_list_rule(user):
    """A caller with no CRM role lists nothing."""
    return None if has_crm_role(user) else Q(pk__in=[])
