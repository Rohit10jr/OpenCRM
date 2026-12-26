"""`frappe.render_template`, the string branch (specs/ASSIGNMENTS.md section 4).

Ported from `backend/crm_app/api/email_template.py:23-70`. A plain function: the assignment
engine renders a rule's description with it (ASSIGNMENTS), and Email Template its subject
and body (ACTIVITIES). Template text is user-authored, so the two settings below are the
point:

- **`SandboxedEnvironment`**: an unsandboxed one is a server-side template injection
  (`{{ ''.__class__.__mro__ }}` and on).
- **`undefined=DebugUndefined`**: an unknown name renders back as `{{ name }}` instead of
  raising or vanishing, so a template written for a Deal survives a Lead.

Autoescaping is off, as upstream's string rendering has it: the text is HTML already. None
of Frappe's filters, globals or loader is added; each would widen the sandbox.
"""

from __future__ import annotations

from core.exceptions import throw

_ENVIRONMENT = None


def _jinja_environment():
    global _ENVIRONMENT
    if _ENVIRONMENT is None:
        from jinja2 import DebugUndefined
        from jinja2.sandbox import SandboxedEnvironment

        _ENVIRONMENT = SandboxedEnvironment(undefined=DebugUndefined, autoescape=False)
    return _ENVIRONMENT


def render_template(template: str | None, context: dict) -> str:
    """`frappe/utils/jinja.py:render_template`, the string branch (`jinja.py:110-120`)."""
    from jinja2 import TemplateError

    if not template:
        return ""
    # Upstream refuses this before compiling, with this sentence (`jinja.py:111`); the
    # sandbox would refuse dunder access at render time anyway.
    if ".__" in template:
        throw("Illegal template")
    try:
        return _jinja_environment().from_string(template).render(context)
    except TemplateError:
        # Upstream puts the template and a full traceback in the message
        # (`jinja.py:117-120`); the old backend leaves the traceback out (server paths).
        throw(f"<pre>{template}</pre>", title="Jinja Template Error")
