"""ACTIVITIES' row rules (AS_BUILT §2 "Writing a row rule").

Assignment Rule (old `backend/crm_app/permissions/assignment_rule.py`): v15
`assignment_rule.json` grants every operation, reading included, only to System Manager,
and the old backend adds Administrator. `AssignmentRuleViewSet` (act-10) calls these two; the
model still names them as `ROW_RULES`, as Lead and Deal keep theirs.

Comment (act-4; Communication and File follow in act-5 and act-6) follows the document it
hangs off (old `backend/crm_app/permissions/attachments.py`): `CommentRules`, the deferring
list and object rules, below.

Email Template (act-9; old `crm_app/permissions/platform_docs.py:189-212`, PE-55):
`EmailTemplateRules`, a CRM role first, then the old static rule.

Tag (act-11; old `crm_app/permissions/metadata_docs.py:166-180`, PE-55): `TagRules`, a CRM role
first, then the old static rule.
"""

from django.db.models import CharField, Q
from django.db.models.functions import Cast

from accounts.roles import ADMINISTRATOR, ROLE_SYSTEM_MANAGER
from core.doctypes import declared_doctypes, is_child_table, model_for_doctype
from core.query import by_name
from core.resources import rules_for
from core.roles import crm_role_list_rule, has_crm_role


def _is_admin(user) -> bool:
    return user is not None and (user.name == ADMINISTRATOR or user.has_role(ROLE_SYSTEM_MANAGER))


class AssignmentRuleRules:
    @staticmethod
    def list_rule(user):
        return None if _is_admin(user) else Q(pk__in=[])

    @staticmethod
    def has_object_rule(user, document, ptype):
        return _is_admin(user)


class EmailTemplateRules:
    """Email Template: a CRM role first (PE-55); then every caller reads every template (the
    composer's picker) and Administrator or System Manager creates, writes and deletes (old
    `platform_docs.py:189-212`, upstream `email_template.json`). `EmailTemplateViewSet` calls
    these two."""

    @staticmethod
    def list_rule(user):
        return crm_role_list_rule(user)

    @staticmethod
    def has_object_rule(user, document, ptype):
        if not has_crm_role(user):
            return False
        if ptype in ("read", "select"):
            return True
        return _is_admin(user)


class TagRules:
    """Tag: a CRM role first (PE-55); then every caller reads, writes and creates a tag (the old
    list hook answers every row) and Administrator or System Manager deletes one (old
    `metadata_docs.py:166-180`; version-15 `tag.json`'s `All` and System Manager rows).
    `TagViewSet` calls these two."""

    @staticmethod
    def list_rule(user):
        return crm_role_list_rule(user)

    @staticmethod
    def has_object_rule(user, document, ptype):
        if not has_crm_role(user):
            return False
        if ptype != "delete":
            return True
        return _is_admin(user)


#: The doctypes this rule governs, left out of each other's checks so nothing recurses.
DEFERRING_DOCTYPES = ("Comment", "Communication", "File", "WhatsApp Message")


def _declares_a_list_rule(rules) -> bool:
    """A routed resource that kept the base `list_rule` declares none; a `ROW_RULES`
    provider always does (`core/resources.py` requires it)."""
    from core.views import DocumentViewSet

    return getattr(rules, "list_rule", None) is not DocumentViewSet.list_rule


def _ruled_targets():
    """Each parent doctype whose resource declares a list rule: its doctype, model and
    rules. A doctype with an integer key (CRM Task) is compared as text: `backend/` left it out
    (Postgres refuses `varchar = bigint`, `attachments.py:83-88`), so a comment on a task was
    listed to a caller its record route refused; v2's list agrees with the record rule (`temp`
    A-162, PE-55)."""
    for doctype, model in declared_doctypes().items():
        if doctype in DEFERRING_DOCTYPES or is_child_table(model):
            continue
        rules = rules_for(model)
        if rules is None or not _declares_a_list_rule(rules):
            continue
        yield doctype, model, rules


def deferring_list_rule(user, dt_field: str, name_field: str):
    """`attachments.py:93-117`: drop the rows whose parent the caller may not list, or
    whose parent of a ruled doctype does not exist."""
    if user.name == ADMINISTRATOR:
        return None
    hidden = Q()
    for doctype, model, rules in _ruled_targets():
        rule = rules.list_rule(user)
        visible = model._default_manager.all()
        if rule is not None:
            visible = visible.filter(rule)
        if isinstance(model._meta.pk, CharField):
            names = visible.values("pk")
        else:
            names = visible.annotate(_name_text=Cast("pk", CharField())).values("_name_text")
        hidden |= Q(**{dt_field: doctype}) & ~Q(**{f"{name_field}__in": names})
    # An empty Q is no filter; negating it would hide everything.
    return ~hidden if hidden else None


def deferring_object_rule(user, document, ptype: str, dt_field: str, name_field: str) -> bool:
    """`attachments.py:120-151`."""
    if user.name == ADMINISTRATOR:
        return True
    ref_doctype = getattr(document, dt_field, "") or ""
    ref_name = getattr(document, name_field, "") or ""
    if not ref_doctype or not ref_name:
        return True
    model = model_for_doctype(ref_doctype)
    if ref_doctype in DEFERRING_DOCTYPES or model is None:
        return True
    parent = by_name(model, ref_name).first()
    if parent is None:
        # A parent that does not exist grants nothing: else it would be the way around.
        return False
    rules = rules_for(model)
    if rules is None:
        return True
    needed = "write" if ptype in ("write", "create", "delete") else "read"
    return rules.has_object_rule(user, parent, needed) is not False


class CommentRules:
    """Comment (`attachments.py:169-174`): `CommentViewSet` calls these two."""

    @staticmethod
    def list_rule(user):
        return deferring_list_rule(user, "reference_doctype", "reference_name")

    @staticmethod
    def has_object_rule(user, document, ptype):
        return deferring_object_rule(user, document, ptype, "reference_doctype", "reference_name")


class CommunicationRules:
    """Communication (`attachments.py:177-182`): `CommunicationViewSet` calls these two."""

    @staticmethod
    def list_rule(user):
        return deferring_list_rule(user, "reference_doctype", "reference_name")

    @staticmethod
    def has_object_rule(user, document, ptype):
        return deferring_object_rule(user, document, ptype, "reference_doctype", "reference_name")


class FileRules:
    """File (`attachments.py:154-166`, `:193-223`): the deferring rule on
    `attached_to_doctype` / `attached_to_name`, behind three short-circuits. A public file is
    readable by anyone; the file's owner passes every operation, wherever it is attached; a
    private file attached to nothing is its owner's alone, for every operation but create
    (FINDINGS 22). `FileViewSet`, the serving route and the upload's library copy call these."""

    @staticmethod
    def list_rule(user):
        """Public, or the caller's own, or attached to a parent the caller may list
        (`attachments.py:193-205`)."""
        if user.name == ADMINISTRATOR:
            return None
        base = deferring_list_rule(user, "attached_to_doctype", "attached_to_name")
        allowed = Q(is_private=False) | Q(owner=user.pk)
        attached = ~Q(attached_to_doctype="") & ~Q(attached_to_name="")
        via_parent = attached if base is None else (attached & base)
        return allowed | via_parent

    @staticmethod
    def has_object_rule(user, document, ptype):
        if user.name == ADMINISTRATOR:
            return True
        if not getattr(document, "is_private", True) and ptype in ("read", "select"):
            return True
        owner = getattr(document, "owner_id", None)
        if owner and str(owner) == str(user.pk):
            return True
        attached = getattr(document, "attached_to_doctype", "") and getattr(document, "attached_to_name", "")
        if ptype != "create" and not attached:
            return False
        return deferring_object_rule(user, document, ptype, "attached_to_doctype", "attached_to_name")
