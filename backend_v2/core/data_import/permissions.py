"""Who may use Data Import and its log (specs/DATA_IMPORT.md §3.1).

System Manager, or Administrator by name, for every operation on both doctypes; everyone
else lists nothing and reaches no record (old `backend/crm_app/permissions/data_import.py`,
`platform_docs.py:71-72`). The role decides, not the target doctype's upstream `import`
right, which no CRM role holds (UPSTREAM_BUGS.md 68). Version-15's role tables give System
Manager every operation on both.
"""

from django.db.models import Q

from accounts.roles import ADMINISTRATOR, ROLE_SYSTEM_MANAGER


def is_importer(user) -> bool:
    return user.name == ADMINISTRATOR or ROLE_SYSTEM_MANAGER in user.get_roles()


class DataImportRules:
    """`DataImportViewSet` calls these two; the import services call `is_importer`."""

    @staticmethod
    def list_rule(user):
        return None if is_importer(user) else Q(pk__in=[])

    @staticmethod
    def has_object_rule(user, document, ptype):
        return is_importer(user)
