"""Who may use SLA's resources (specs/SLA.md §4).

- CRM Service Level Agreement: Administrator, System Manager and Sales Manager, for every
  action, reads included (old `crm_app/permissions/metadata_docs.py:135-158`). The engine
  reads agreements through the model, so this rule never limits it.
- CRM Holiday List and CRM Communication Status: a CRM role for every action (PE-49).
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
    """Every agreement for a manager; an empty list for anyone else."""
    return None if is_manager(user) else Q(pk__in=[])


def crm_role_list_rule(user):
    """PE-49: a caller with no CRM role lists nothing."""
    return None if has_crm_role(user) else Q(pk__in=[])
