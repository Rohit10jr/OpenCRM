"""`core.templates.render_template` (specs/ASSIGNMENTS.md section 4).

New as a function: the old tests reach it through Email Template's route
(`backend/tests/test_email_template.py`), which ports with ACTIVITIES; their sandbox case
(`:104-118`) is restated here. Expected answers are the old ones.
"""

import pytest

from core.exceptions import ValidationError
from core.templates import render_template


def test_the_context_fills_the_template():
    assert render_template("Hello {{ first_name }}", {"first_name": "Ada"}) == "Hello Ada"


def test_an_empty_template_renders_empty():
    assert render_template("", {"x": 1}) == ""
    assert render_template(None, {"x": 1}) == ""


def test_an_unknown_name_renders_as_its_own_placeholder():
    """`DebugUndefined`: a template written for a Deal survives a Lead."""
    assert render_template("Hi {{ deal_owner }}", {}) == "Hi {{ deal_owner }}"


def test_nothing_is_escaped():
    assert render_template("{{ body }}", {"body": "<b>bold</b>"}) == "<b>bold</b>"


def test_dunder_access_is_refused_before_compiling():
    with pytest.raises(ValidationError) as refused:
        render_template("{{ ''.__class__.__mro__ }}", {})
    assert refused.value.message == "Illegal template"


def test_a_template_error_answers_the_template_under_the_jinja_title():
    with pytest.raises(ValidationError) as refused:
        render_template("{% if %}", {})
    assert refused.value.message == "<pre>{% if %}</pre>"
    assert refused.value.title == "Jinja Template Error"


def test_the_environment_is_sandboxed():
    """A private attribute is not reachable even without `.__`: the sandbox makes it
    undefined, and calling it raises, answered as the Jinja error."""
    from types import SimpleNamespace

    target = SimpleNamespace(_hidden=lambda: "leaked")
    with pytest.raises(ValidationError) as refused:
        render_template("{{ obj._hidden() }}", {"obj": target})
    assert refused.value.title == "Jinja Template Error"
