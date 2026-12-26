"""Who may read and change a CRM Dashboard (specs/DASHBOARD.md §5, PE-60).

Upstream's role table (`crm_dashboard.json:62-95`): a Sales User reads (and shares, prints,
emails, exports and reports); Sales Manager and
System Manager also create, write, delete and rename; Administrator holds every permission
(`core.roles`: a manager is Sales Manager, System Manager or Administrator by name). A caller
with no CRM role lists nothing and reaches no record. `backend/` registered no rule here.
"""

from core.roles import crm_role_list_rule, has_crm_role, is_manager

#: What a Sales User may do to a dashboard: the Sales User row of `crm_dashboard.json:86-95`
#: (read, share, print, email, export, report), and `select`, which reading implies.
READ_PTYPES = ("read", "select", "share", "print", "email", "export", "report")


class DashboardRules:
    """`CRMDashboardViewSet` calls these two."""

    @staticmethod
    def list_rule(user):
        return crm_role_list_rule(user)

    @staticmethod
    def has_object_rule(user, document, ptype):
        if not has_crm_role(user):
            return False
        if ptype in READ_PTYPES:
            return True
        return is_manager(user)
