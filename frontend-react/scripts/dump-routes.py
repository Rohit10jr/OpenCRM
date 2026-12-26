"""Print every route backend_v2 serves, as JSON: the snapshot `npm run check:api` reads.

Run with backend_v2's own interpreter; `check-api-paths.mjs` does it for you:

    Linux    ../backend_v2/.venv/bin/python scripts/dump-routes.py
    Windows  ..\\backend_v2\\.venv\\Scripts\\python.exe scripts\\dump-routes.py

(`CRM_BACKEND_PYTHON` names another interpreter.) It reads the URL configuration only:
no server, no database connection, no `.env` needed. It changes nothing.

Each route is one entry: its full path pattern (Django's regular expression, anchored) and
the HTTP methods its view answers. The entries are in **resolution order**, the order
Django tries them in, because that is what decides which view a URL reaches: a document
route's name matches any text, slashes included (`core/routers.py`), so a URL can only be
checked by finding the first pattern that matches it, exactly as Django does. The order
comes from `config/urls.py` and the routers, so it is as stable as the code.

Left out: Django admin (not part of the contract, API_CONTRACT §11) and the final
catch-all that answers 404 for everything else.
"""

from __future__ import annotations

import json
import os
import pathlib
import sys

BACKEND = pathlib.Path(__file__).resolve().parents[2] / "backend_v2"
sys.path.insert(0, str(BACKEND))
# The test settings: no developer settings, no running services. Only the URL
# configuration is read, and `config.urls` is named explicitly below, because the test
# settings route to `config.test_urls`, which adds the suite's own fixtures.
os.environ["DJANGO_SETTINGS_MODULE"] = "config.settings.test"

import django  # noqa: E402

django.setup()

from django.urls import URLPattern, URLResolver, get_resolver  # noqa: E402

VERBS = ("GET", "POST", "PATCH", "PUT", "DELETE")


def _regex(pattern) -> str:
    """The pattern's own regular expression, without its anchors."""
    text = pattern.pattern.regex.pattern
    if text.startswith("^"):
        text = text[1:]
    if text.endswith(r"\Z"):
        text = text[:-2]
    elif text.endswith("$"):
        text = text[:-1]
    return text


def _methods(callback) -> list[str] | None:
    """The verbs a view answers; None for a plain function view, which says nothing."""
    cls = getattr(callback, "cls", None)
    if cls is None:
        return None
    allowed = {name.lower() for name in getattr(cls, "http_method_names", ())}
    actions = getattr(callback, "actions", None)
    if actions is not None:
        # A ViewSet route: the router mapped each verb to an action the class has.
        names = {verb for verb in actions if verb in allowed}
    else:
        names = {verb for verb in allowed if hasattr(cls, verb)}
    return [verb for verb in VERBS if verb.lower() in names]


def _walk(patterns, prefix=""):
    for pattern in patterns:
        if isinstance(pattern, URLResolver):
            yield from _walk(pattern.url_patterns, prefix + _regex(pattern))
        elif isinstance(pattern, URLPattern):
            yield prefix + _regex(pattern), pattern.callback


def main() -> None:
    routes = []
    for regex, callback in _walk(get_resolver("config.urls").url_patterns):
        if regex.startswith("admin/") or regex in ("", ".*"):
            continue
        routes.append({"pattern": f"^/{regex}$", "methods": _methods(callback)})
    # One route per line, so a change to the backend reads as a one-line diff.
    lines = ",\n".join(f"    {json.dumps(route)}" for route in routes)
    sys.stdout.write('{\n  "routes": [\n' + lines + "\n  ]\n}\n")


if __name__ == "__main__":
    main()
