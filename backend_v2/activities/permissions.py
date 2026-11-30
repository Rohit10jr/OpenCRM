"""Row rules for models this app holds without a route yet (AS_BUILT §2 "Writing a row rule").

Assignment Rule (old `backend/crm_app/permissions/assignment_rule.py`): v15
`assignment_rule.json` grants every operation, reading included, only to System Manager,
and the old backend adds Administrator. Declared as `ROW_RULES` until ACTIVITIES routes the
doctype, whose ViewSet then carries the same two rules; the linked-documents scan reads
them meanwhile (a rule names a user through `last_user` and its user tables).
"""

from django.db.models import Q

from accounts.roles import ADMINISTRATOR, ROLE_SYSTEM_MANAGER


def _is_admin(user) -> bool:
    return user is not None and (user.name == ADMINISTRATOR or user.has_role(ROLE_SYSTEM_MANAGER))


class AssignmentRuleRules:
    @staticmethod
    def list_rule(user):
        return None if _is_admin(user) else Q(pk__in=[])

    @staticmethod
    def has_object_rule(user, document, ptype):
        return _is_admin(user)
