"""Field layouts: what a stored layout may hold (specs/CONFIGURATION.md section 4.6).

A layout is JSON text: a list of tabs or sections, each with columns whose `fields`
lists hold fieldnames. These helpers are shared by the CRM Fields Layout resource and
the layout calls, so both doors keep the same rule: a layout must be valid JSON
(PE-12c), and its field lists hold fieldnames only (PE-18), refused on save and left out
on read.
"""

from __future__ import annotations

import json

from core.exceptions import ValidationError

INVALID_JSON = "Layout must be valid JSON"
FIELDNAMES_ONLY = "A layout's field lists hold fieldnames only"


def parse_layout(text):
    """The layout as Python data; 417 when it is not valid JSON (PE-12c). A list or a
    dict passes through, as the old save JSON-dumps a list input."""
    if isinstance(text, (list, dict)):
        return text
    if text in (None, ""):
        return []
    try:
        return json.loads(text)
    except (TypeError, ValueError, RecursionError):
        raise ValidationError(INVALID_JSON) from None


def _all_field_lists(layout) -> list[tuple[list, bool]]:
    """Every `fields` list with whether it sits in a column; a layout nested too deep to
    walk is 417 like invalid JSON (PE-12c), not a 500."""
    try:
        return list(_field_lists(layout, in_column=False))
    except RecursionError:
        raise ValidationError(INVALID_JSON) from None


def _field_lists(node, *, in_column):
    """Every `fields` list anywhere in the layout. A column is an item of a `columns`
    list; the editors place fields there only."""
    if isinstance(node, dict):
        for key, value in node.items():
            if key == "fields" and isinstance(value, list):
                yield value, in_column
            elif key == "columns" and isinstance(value, list):
                for item in value:
                    yield from _field_lists(item, in_column=True)
            else:
                yield from _field_lists(value, in_column=False)
    elif isinstance(node, list):
        for item in node:
            yield from _field_lists(item, in_column=False)


def check_fieldnames_only(layout, fieldnames=None) -> None:
    """PE-18 on save: every `fields` list sits in a column and holds strings only, and,
    when the doctype's `fieldnames` are given, each is one of them (A-90 item 1); else
    417."""
    for fields, in_column in _all_field_lists(layout):
        if not in_column or any(not isinstance(entry, str) for entry in fields):
            raise ValidationError(FIELDNAMES_ONLY)
        if fieldnames is not None and any(entry not in fieldnames for entry in fields):
            raise ValidationError(FIELDNAMES_ONLY)


def keep_fieldnames_only(layout, readable=None):
    """PE-18 on read: each `fields` list keeps its string entries only, and, when the
    caller's `readable` fieldnames are given, only those (in place on a parsed copy).
    This covers a list outside a column that an older save let through."""
    for fields, _in_column in _all_field_lists(layout):
        fields[:] = [
            entry
            for entry in fields
            if isinstance(entry, str) and (readable is None or entry in readable)
        ]
    return layout


def readable_layout_text(text, readable):
    """A stored layout as the CRM Fields Layout resource answers it: every `fields` list
    holds only the caller's `readable` fieldnames (A-90 item 1). Text that is not valid
    JSON is answered as stored; unchanged text keeps its own spelling."""
    if not isinstance(text, str) or not text:
        return text
    try:
        layout = json.loads(text)
    except (TypeError, ValueError, RecursionError):
        return text
    before = json.dumps(layout)
    try:
        keep_fieldnames_only(layout, readable)
    except ValidationError:
        return text
    after = json.dumps(layout)
    return text if after == before else after


def validated_layout_text(value, fieldnames=None) -> str:
    """The text to store: valid JSON whose field lists sit in columns and hold the
    doctype's fieldnames only."""
    layout = parse_layout(value)
    check_fieldnames_only(layout, fieldnames)
    return value if isinstance(value, str) else json.dumps(layout)
