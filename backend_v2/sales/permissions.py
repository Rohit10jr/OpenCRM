"""Who may see and change a Lead or a Deal (specs/SALES.md §3-§4).

The old `crm_app/permissions/org_hierarchy.py:45-231`, with one exception before it: a caller
with no CRM role lists nothing and is refused everything (PE-50). Then, in order:

1. Administrator and System Manager see everything.
2. (Object rule only) a create, or an unsaved document, passes.
3. A Sales Manager outside the sales hierarchy sees everything.
4. A user in the hierarchy (FCRM Settings `enable_sales_hierarchy` and a CRM Sales Hierarchy
   row) sees records owned by, or assigned to, anyone in their subtree, themselves included.
5. Anyone else sees records they own or are assigned.

Assignment is read from ToDo, excluding only Cancelled: a Closed ToDo still grants access.
Never from `_assign`, a display cache. The object rule re-runs the list rule on the one row,
so the two cannot disagree; it does not tell read, write and delete apart.
"""

from django.db.models import Q

from accounts.roles import ADMINISTRATOR, ROLE_SALES_MANAGER, ROLE_SYSTEM_MANAGER
from sla.permissions import has_crm_role

OWNER_FIELD = {"CRM Lead": "lead_owner", "CRM Deal": "deal_owner"}


def _hierarchy_enabled() -> bool:
    from configuration.models import FCRMSettings

    return bool(
        FCRMSettings._default_manager.values_list("enable_sales_hierarchy", flat=True).first()
    )


def _hierarchy_bounds(user_name: str) -> list[tuple[int, int]]:
    from accounts.models import CRMSalesHierarchy

    return list(
        CRMSalesHierarchy._default_manager.filter(user_id=user_name)
        .exclude(lft__isnull=True)
        .exclude(rgt__isnull=True)
        .values_list("lft", "rgt")
    )


def _team_members(bounds):
    """The users in the subtrees whose bounds are given, inclusive of their roots."""
    from accounts.models import CRMSalesHierarchy

    range_q = Q()
    for lft, rgt in bounds:
        range_q |= Q(lft__gte=lft, lft__lte=rgt)
    return CRMSalesHierarchy._default_manager.filter(range_q).values_list("user_id", flat=True)


def _assigned(doctype: str, users) -> Q:
    """`name IN (SELECT reference_name FROM ToDo ...)`, Cancelled excluded (old `:123-143`)."""
    from activities.assignment import INACTIVE_FOR_PERMISSION
    from activities.models import ToDo

    todos = ToDo._default_manager.filter(reference_type=doctype).exclude(
        status__in=INACTIVE_FOR_PERMISSION
    )
    todos = todos.filter(allocated_to_id=users) if isinstance(users, str) else todos.filter(
        allocated_to_id__in=users
    )
    return Q(name__in=todos.values_list("reference_name", flat=True))


def _unrestricted(user) -> bool:
    return user.name == ADMINISTRATOR or ROLE_SYSTEM_MANAGER in user.get_roles()


def list_rule(user, doctype: str):
    """`None` is everything; a `Q` limits the list (old `_permission_query_conditions`)."""
    if not has_crm_role(user):
        return Q(pk__in=[])
    if _unrestricted(user):
        return None
    roles = user.get_roles()
    bounds = _hierarchy_bounds(user.name) if _hierarchy_enabled() else []
    in_tree = bool(bounds) or (_hierarchy_enabled() and _in_hierarchy(user.name))
    if ROLE_SALES_MANAGER in roles and not in_tree:
        return None

    owner_field = OWNER_FIELD[doctype]
    if in_tree:
        owned = Q(**{owner_field: user.name})
        assigned = _assigned(doctype, user.name)
        if bounds:
            members = _team_members(bounds)
            owned |= Q(**{f"{owner_field}__in": members})
            assigned |= _assigned(doctype, members)
        return owned | assigned
    return Q(**{owner_field: user.name}) | _assigned(doctype, user.name)


def _in_hierarchy(user_name: str) -> bool:
    from accounts.models import CRMSalesHierarchy

    return CRMSalesHierarchy._default_manager.filter(user_id=user_name).exists()


def has_object_rule(user, document, ptype: str, doctype: str) -> bool:
    """Old `_has_permission` (`:199-231`): the create / unsaved pass comes before the tree is
    looked at; otherwise the list rule, re-run on this one row."""
    if not has_crm_role(user):
        return False
    if _unrestricted(user):
        return True
    if ptype == "create" or not getattr(document, "pk", None):
        return True
    conditions = list_rule(user, doctype)
    if conditions is None:
        return True
    return type(document)._default_manager.filter(pk=document.pk).filter(conditions).exists()


class LeadRules:
    """`ROW_RULES` for CRM Lead (the link scan, and the routes of milestone 4)."""

    @staticmethod
    def list_rule(user):
        return list_rule(user, "CRM Lead")

    @staticmethod
    def has_object_rule(user, document, ptype):
        return has_object_rule(user, document, ptype, "CRM Lead")


class DealRules:
    """`ROW_RULES` for CRM Deal (milestone 5)."""

    @staticmethod
    def list_rule(user):
        return list_rule(user, "CRM Deal")

    @staticmethod
    def has_object_rule(user, document, ptype):
        return has_object_rule(user, document, ptype, "CRM Deal")
