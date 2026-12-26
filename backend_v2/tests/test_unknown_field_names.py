"""A name that is not a field of the model answers the old sentence on every list input
(Codex R-52 F3, F4; `temp` A-149).

The old order (`backend/frappe_core/filters.py:462-470`, `backend/frappe_core/query.py:106-111`,
`:156-160`, `:171-174`): a hidden field first, then a name the model does not have, then
(in backend_v2) the resource's opt-in list. `02_resource_grammar.http` 6.9 and 8.5 found
v2 answering the opt-in list's sentence first. One resource of each earlier unit.
"""

import json

import pytest

pytestmark = pytest.mark.django_db

RESOURCES = ["users", "currencies", "organizations", "holiday-lists", "leads"]
UNKNOWN = "no_such_field"
CASES = {
    "filters": ({"filters": json.dumps([[UNKNOWN, "=", "x"]])}, f"Unknown field '{UNKNOWN}' for this document type", 400),
    "or_filters": (
        {"or_filters": json.dumps([[UNKNOWN, "=", "x"], ["name", "=", "y"]])},
        f"Unknown field '{UNKNOWN}' for this document type",
        400,
    ),
    "fields": ({"fields": json.dumps(["name", UNKNOWN])}, f"Unknown field '{UNKNOWN}' for this document type", 417),
    "order_by": ({"order_by": f"{UNKNOWN} desc"}, f"Cannot order by unknown field '{UNKNOWN}'", 417),
    "group_by": ({"group_by": UNKNOWN}, f"Cannot group by unknown field '{UNKNOWN}'", 417),
}


@pytest.mark.parametrize("case", list(CASES))
@pytest.mark.parametrize("resource", RESOURCES)
def test_an_unknown_name_answers_the_old_sentence(api_as, administrator, resource, case):
    """A filter refusal is the FilterError, 400 (02 6.9); the others are 417 (02 8.5)."""
    params, message, status = CASES[case]
    response = api_as(administrator).get(f"/api/v1/{resource}/", params)
    assert response.status_code == status, (resource, case, response.content[:300])
    assert response.json()["message"] == message, (resource, case)


def test_a_hidden_field_still_answers_the_hidden_sentence(api_as, administrator, make_user):
    """The hidden check stays first: a Sales User asking about a User's `password` hears it
    may not filter on it, not that it does not exist."""
    rep = make_user("rep@example.com", roles=["Sales User"])
    response = api_as(rep).get("/api/v1/users/", {"filters": json.dumps([["password", "=", "x"]])})
    assert response.status_code == 400, response.content[:300]
    assert response.json()["message"] == "Cannot filter on 'password'"
