"""The onboarding walk (scripts/walk_auth_flow.py) under pytest, so CI walks it too.

A transactional test: the invitation email is queued after commit, and only a real
commit fires it, as in production.
"""

import pytest

from scripts.walk_auth_flow import walk


@pytest.mark.django_db(transaction=True)
def test_the_onboarding_flow_walks_end_to_end(administrator):
    steps = walk()

    failed = [(label, detail) for label, ok, detail in steps if not ok]
    assert not failed, failed
    assert len(steps) >= 24


@pytest.mark.django_db(transaction=True)
def test_the_walk_prints_no_set_password_key(administrator, capsys):
    """Codex R-24 finding 4: the redeemed invitation's set-password link is printed with
    its key redacted, so a live key never reaches a terminal or CI log."""
    import re

    steps = walk()
    printed = capsys.readouterr().out

    assert "/crm/update-password?key=<redacted>" in printed
    assert set(re.findall(r"key=(\S+)", printed)) == {"<redacted>"}
    detail = next(detail for label, _, detail in steps if label == "link is a frontend route")
    assert detail.endswith("key=<redacted>")
