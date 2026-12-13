"""Generate the REST API copy of every legacy ``docs/http`` walkthrough file."""

from __future__ import annotations

import argparse
import json
import re
import sys
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import quote, unquote, urlsplit

try:  # Imported by pytest from backend_v2, or executed directly from scripts/.
    from scripts.http_parser import HttpBlock, HttpParseError, parse_http, resolve_variables
except ModuleNotFoundError:  # pragma: no cover - the direct-script import path
    from http_parser import HttpBlock, HttpParseError, parse_http, resolve_variables


ROOT = Path(__file__).resolve().parents[2]
SOURCE_DIR = ROOT / "docs" / "http"
OUTPUT_DIR = ROOT / "backend_v2" / "http"
ROUTE_MAP = ROOT / "backend_v2" / "docs" / "PORT_MAP.md"
TABLE_SEPARATOR_RE = re.compile(r":?-{3,}:?")
NEW_ROUTE_RE = re.compile(r"\b(GET|POST|PATCH|DELETE)\s+(/api/v1/[^\s`,;]+)")
METHOD_URL_RE = re.compile(r"/api/method/([^?]+)")
RESOURCE_URL_RE = re.compile(r"/api/resource/([^/?]+)(?:/([^?]+))?")
GENERIC_CALLS = {
    "frappe.client.get",
    "frappe.client.get_list",
    "frappe.client.insert",
    "frappe.client.set_value",
    "frappe.client.delete",
    "frappe.client.get_value",
    "frappe.client.get_single_value",
    "frappe.client.get_doc_permissions",
}


class SuiteBuildError(ValueError):
    pass


@dataclass(frozen=True)
class RouteEntry:
    key: str
    unit: str
    status: str
    new_route: str = ""
    access: str = ""

    @property
    def built(self) -> bool:
        return self.status == "built"

    @property
    def routes(self) -> list[tuple[str, str]]:
        return NEW_ROUTE_RE.findall(self.new_route)


@dataclass
class RouteMap:
    methods: dict[str, RouteEntry]
    doctypes: dict[str, RouteEntry]
    negative_methods: dict[str, str]


def _cells(line: str) -> list[str] | None:
    stripped = line.strip()
    if not (stripped.startswith("|") and stripped.endswith("|")):
        return None
    return [cell.strip() for cell in stripped[1:-1].split("|")]


def _plain(value: str) -> str:
    return value.strip().strip("`").strip()


def parse_route_map(text: str) -> RouteMap:
    """Read method and doctype tables, rejecting malformed rows with line numbers."""
    lines = text.splitlines()
    methods: dict[str, RouteEntry] = {}
    doctypes: dict[str, RouteEntry] = {}
    negative_methods: dict[str, str] = {}
    unit = ""
    index = 0
    while index < len(lines):
        if match := re.match(r"^## ([A-Z][A-Z_]*)\s*$", lines[index]):
            unit = match.group(1)
        header = _cells(lines[index])
        if not header or index + 1 >= len(lines):
            index += 1
            continue
        separator = _cells(lines[index + 1])
        if not separator or not all(TABLE_SEPARATOR_RE.fullmatch(cell) for cell in separator):
            index += 1
            continue
        if len(separator) != len(header):
            raise SuiteBuildError(f"malformed table separator at line {index + 2}")
        relevant = "Status" in header and ("Dotted path" in header or "DocType" in header)
        negative_table = header == ["Route", "New app", "Unit", "Status"]
        index += 2
        while index < len(lines):
            row = _cells(lines[index])
            if row is None:
                if relevant and lines[index].lstrip().startswith("|"):
                    raise SuiteBuildError(f"malformed route-map row at line {index + 1}")
                break
            if len(row) != len(header):
                if relevant:
                    raise SuiteBuildError(f"malformed route-map row at line {index + 1}")
                index += 1
                continue
            if relevant:
                values = dict(zip(header, row))
                key_column = "Dotted path" if "Dotted path" in header else "DocType"
                key = _plain(values[key_column])
                route = values.get("New route", "")
                status = _plain(values["Status"])
                if status == "built" and "/api/v1/" in route and not NEW_ROUTE_RE.search(route):
                    raise SuiteBuildError(
                        f"malformed built New route at line {index + 1}: {route}"
                    )
                entry = RouteEntry(key, unit, status, route, _plain(values.get("Access", "")))
                target = methods if key_column == "Dotted path" else doctypes
                if key in target:
                    raise SuiteBuildError(f"duplicate route-map row {key!r} at line {index + 1}")
                target[key] = entry
            elif negative_table:
                match = re.search(
                    r"`/api/method/([^`]+)`\s*→\s*`(/api/v1/[^`]+)`\s*—\s*negative",
                    row[0],
                )
                if match:
                    negative_methods[match.group(1)] = match.group(2)
            index += 1
    return RouteMap(methods, doctypes, negative_methods)


def _replace_status(title: str, status: int) -> str:
    if re.search(r"->\s*\d{3}(?:\|\d{3})*", title):
        return re.sub(r"->\s*\d{3}(?:\|\d{3})*", f"-> {status}", title, count=1)
    return f"{title} -> {status}".strip()


def _annotate(block: HttpBlock, marker: str) -> None:
    if marker not in block.lines:
        block.lines.insert(0, marker)


def _mark_cleanup_blocks(blocks: list[HttpBlock]) -> None:
    under_cleanup_heading = False
    for block in blocks:
        if any("cleanup first" in line.lower() for line in block.lines):
            under_cleanup_heading = True
        title = block.title or ""
        numbered_cleanup = under_cleanup_heading and bool(re.match(r"0\.\d", title))
        titled_cleanup = bool(re.match(r"(?:\d+(?:\.\d+)*[a-z]?\s+)?clean[ -]?up\b", title, re.I))
        # A teardown sweep: an untitled DELETE that takes 200 or 404 (08 8.6b, 8.12, 8.14
        # delete what an earlier list found; fewer rows found is nothing to delete, act-12).
        sweep = (
            block.request_index is not None
            and block.lines[block.request_index].startswith("DELETE ")
            and bool(re.fullmatch(r"\d+(?:\.\d+)*[a-z]?\s*->\s*200\|404", title.strip()))
        )
        if block.request and (numbered_cleanup or titled_cleanup or sweep):
            _annotate(block, "# @cleanup")
        if under_cleanup_heading and title and not re.match(r"0\.\d", title):
            under_cleanup_heading = False


def _replace_request(block: HttpBlock, method: str, url: str, body: dict | None = None) -> None:
    index = block.request_index
    assert index is not None
    block.lines[index] = f"{method} {url}"
    if body is None:
        return
    headers, _ = block.headers_and_body()
    end = index + 1
    while end < len(block.lines) and (block.lines[end].strip() or end == index + 1):
        if end > index + 1 and ":" not in block.lines[end]:
            break
        end += 1
    while end < len(block.lines) and not block.lines[end].strip():
        end += 1
    block.lines = block.lines[: index + 1] + headers + ["", json.dumps(body)] + _tail(block)


def _tail(block: HttpBlock) -> list[str]:
    """The block's trailing blank and comment lines: the blank line before the next `###`
    and often the next section's heading. Every rewrite that cuts a block keeps them."""
    index = block.request_index
    assert index is not None
    start = len(block.lines)
    while start > index + 1 and (
        not block.lines[start - 1].strip()
        or block.lines[start - 1].startswith(("#", "//"))
    ):
        start -= 1
    return block.lines[start:]


def _payload(block: HttpBlock, url: str) -> dict:
    _, body = block.headers_and_body()
    data: dict = {}
    if body:
        try:
            decoded = json.loads(body)
        except json.JSONDecodeError as exc:
            raise SuiteBuildError(
                f"line {block.start_line}: invalid JSON body: {exc.msg}"
            ) from exc
        if not isinstance(decoded, dict):
            raise SuiteBuildError(f"line {block.start_line}: request body must be an object")
        data.update(decoded)
    query = urlsplit(url).query
    for item in query.split("&") if query else []:
        key, _, value = item.partition("=")
        # Decoded, as the old server read it: `_query_string` encodes it again (13 10.5's
        # `doctype=CRM%20Lead` became `CRM%2520Lead`).
        data.setdefault(key, unquote(value))
    return data


def _doctype_from_generic(path: str, payload: dict) -> str | None:
    if path == "frappe.client.insert":
        doc = payload.get("doc")
        if isinstance(doc, str):
            try:
                doc = json.loads(doc)
            except json.JSONDecodeError:
                return None
        return doc.get("doctype") if isinstance(doc, dict) else None
    value = payload.get("doctype")
    return value if isinstance(value, str) and "{{" not in value else None


NOT_SERVED_RE = re.compile(r"^not served \((PE-\d+)\)")


def _left_out(block: HttpBlock, entry: RouteEntry) -> bool:
    """A row the route map says is not served, under an approved exception (PE-83, ERPNext):
    its blocks have no REST copy, rather than waiting for one."""
    match = NOT_SERVED_RE.match(entry.new_route)
    if match:
        _comment_not_served(block, f"{match.group(1)}: {entry.key} is not built")
    return bool(match)


def _is_singleton(entry: RouteEntry) -> bool:
    """A settings record served at its resource root (S25 (3)), with no name segment."""
    return "(singleton" in entry.new_route


#: PE-11: a list-shaped read of a settings record is retired, naming the block that
#: covers it (A-30, A-31's follow-up). Absent: no other block covers it.
RETIRED_COVERED_BY = {
    ("12_settings_singletons.http", "1.3"): "1.2",
    ("12_settings_singletons.http", "1.4"): "1.11",
}


def _retire_list_read(block: HttpBlock, filename: str) -> None:
    number = (block.title or "").split(" ", 1)[0]
    covered = RETIRED_COVERED_BY.get((filename, number))
    cover = f"covered by {covered}" if covered else "no other block covers it"
    index = block.request_index
    assert index is not None
    block.lines = (
        block.lines[:index]
        + [f"# @retired PE-11: a settings record has no list route; {cover}"]
        + _tail(block)
    )


def _resource_path(entry: RouteEntry, method: str, has_name: bool) -> str | None:
    if _is_singleton(entry):
        has_name = False
    candidates = entry.routes
    for candidate_method, path in candidates:
        named = "<name>" in path
        if candidate_method == method and named == has_name:
            return path
    bases = re.findall(r"(/api/v1/[^\s`,;]+/)", entry.new_route)
    if bases:
        base = bases[0]
        return f"{base}<name>/" if has_name else base
    return None


def _document_entry(routes: RouteMap, doctype: str | None, fallback: RouteEntry) -> RouteEntry:
    if doctype and doctype in routes.doctypes:
        return routes.doctypes[doctype]
    return fallback


def _rewrite_list_view(
    block: HttpBlock,
    method: str,
    resolved_url: str,
    entry: RouteEntry,
    routes: RouteMap,
) -> None:
    """`crm.api.doc.get_data` answers on the named doctype's own `list-view/` route (S24),
    as `search_link` does on its `search/`; until that resource is built, it waits (A-87)."""
    payload = _payload(block, resolved_url)
    doctype = payload.get("doctype")
    resource = routes.doctypes.get(doctype) if isinstance(doctype, str) else None
    views = [
        (verb, path)
        for verb, path in (resource.routes if resource and resource.built else [])
        if path.rstrip("/").endswith("/list-view")
    ]
    if not views:
        _annotate(block, f"# @waiting {(resource or entry).unit}")
        return
    allowed = {verb for verb, _ in views}
    if method not in allowed:
        _negative(block, method, views[0][1])
        return
    route = next(path for verb, path in views if verb == method)
    body = dict(payload)
    body.pop("doctype", None)
    _replace_request(block, method, "{{host}}" + route, body)


def _rewrite_search_link(
    block: HttpBlock,
    method: str,
    resolved_url: str,
    entry: RouteEntry,
    routes: RouteMap,
) -> None:
    payload = _payload(block, resolved_url)
    doctype = payload.get("doctype")
    if doctype != "DocType":
        resource = routes.doctypes.get(doctype) if isinstance(doctype, str) else None
        searches = [
            (verb, path)
            for verb, path in (resource.routes if resource and resource.built else [])
            if path.rstrip("/").endswith("/search")
        ]
        if not searches:
            _annotate(block, f"# @waiting {(resource or entry).unit}")
            return
        # A built resource that opts in to search answers on its own search/ route.
        entry = RouteEntry(resource.key, resource.unit, resource.status, " ".join(
            f"`{verb} {path}`" for verb, path in searches
        ))
    allowed = {verb for verb, _ in entry.routes}
    route = entry.routes[0][1]
    if method not in allowed:
        _negative(block, method, route)
        return
    route = next(path for verb, path in entry.routes if verb == method)
    body = dict(payload)
    body.pop("doctype", None)
    _replace_request(block, method, "{{host}}" + route, body)


def _rewrite_generic(
    block: HttpBlock, path: str, url: str, entry: RouteEntry, routes: RouteMap
) -> bool:
    payload = _payload(block, url)
    doctype = _doctype_from_generic(path, payload)
    if doctype and doctype not in routes.doctypes:
        slug = re.sub(r"[^a-z0-9]+", "-", doctype.lower()).strip("-")
        name = payload.get("name")
        suffix = f"{name}/" if name else ""
        _replace_request(block, "GET", f"{{{{host}}}}/api/v1/{slug}/{suffix}")
        _annotate(block, "# @negative")
        return True
    resource = _document_entry(routes, doctype, entry)
    if path == "frappe.client.get" and "filters" in payload and "name" not in payload:
        _comment_not_served(block)
        return True
    if doctype and _left_out(block, resource):
        return True
    if not resource.built or not resource.new_route or not doctype:
        _annotate(block, f"# @waiting {resource.unit or entry.unit}")
        return True
    if path == "frappe.client.get_single_value" and not _is_singleton(resource):
        # The route map serves get_single_value only as a settings record's `value/`; a
        # resource's own `value/` is get_value, another call (12 1.13; SALES milestone 12).
        _comment_not_served(block, "PE-54: get_single_value of a doctype that is not a settings record has no REST route")
        return True

    # get_doc_permissions names its record `docname`, not `name` (A-85 finding 2).
    name = payload.get("name") or payload.get("docname")
    method = {
        "frappe.client.get": "GET",
        "frappe.client.get_list": "GET",
        "frappe.client.insert": "POST",
        "frappe.client.set_value": "PATCH",
        "frappe.client.delete": "DELETE",
        "frappe.client.get_value": "GET",
        "frappe.client.get_single_value": "GET",
        "frappe.client.get_doc_permissions": "GET",
    }[path]
    has_name = path in {
        "frappe.client.get",
        "frappe.client.set_value",
        "frappe.client.delete",
        "frappe.client.get_doc_permissions",
    }
    target = _resource_path(resource, method, has_name)
    if target is None:
        raise SuiteBuildError(f"line {block.start_line}: no {method} route for {doctype}")
    if has_name:
        target = target.replace("<name>", str(name))
    if path == "frappe.client.get_doc_permissions":
        target = target.rstrip("/") + "/permissions/"
    elif path == "frappe.client.get_value":
        target = target.rstrip("/") + "/value/"
    elif path == "frappe.client.get_single_value":
        target = target.rstrip("/") + "/value/"

    body = dict(payload)
    body.pop("doctype", None)
    body.pop("name", None)
    if path == "frappe.client.get_doc_permissions":
        # Its record moved into the URL: no `docname` left in the query (Codex R-67).
        body.pop("docname", None)
    if path == "frappe.client.insert":
        doc = body.pop("doc", {})
        if isinstance(doc, str):
            doc = json.loads(doc)
        body = {key: value for key, value in doc.items() if key != "doctype"}
    elif path == "frappe.client.set_value":
        body = {str(body.pop("fieldname")): body.pop("value")}
    if method == "GET":
        # A GET route reads its query, not a body (A-32 finding 1).
        query = _query_string(body)
        _replace_request(block, "GET", "{{host}}" + target + (f"?{query}" if query else ""))
        _drop_body(block)
        return True
    _replace_request(block, method, "{{host}}" + target, body)
    return True


PE3_NOT_SERVED = "PE-3: frappe.client.get by filters has no REST route"


def _comment_not_served(block: HttpBlock, reason: str = PE3_NOT_SERVED) -> None:
    index = block.request_index
    assert index is not None
    block.lines = block.lines[:index] + [f"# @not-served {reason}"] + _tail(block)


def _rewrite_resource(
    block: HttpBlock,
    method: str,
    resolved_url: str,
    routes: RouteMap,
    filename: str = "fixture.http",
) -> str | None:
    match = RESOURCE_URL_RE.search(resolved_url)
    if not match:
        return None
    doctype = unquote(match.group(1))
    name = match.group(2)
    if name and name.endswith("/"):
        # A trailing slash is the URL's, not the name's (02 10.2, Codex R-52 F5); a slash
        # inside a name stays.
        name = name[:-1] or None
    entry = routes.doctypes.get(doctype)
    if entry is None:
        slug = re.sub(r"[^a-z0-9]+", "-", doctype.lower()).strip("-")
        _replace_request(block, method, f"{{{{host}}}}/api/v1/{slug}/")
        _annotate(block, "# @negative")
        return None
    if _left_out(block, entry):
        return None
    if not entry.built:
        _annotate(block, f"# @waiting {entry.unit}")
        return None
    if not entry.routes:
        # A built child table served only inline in its parent (SALES' `products`, say),
        # or a withheld doctype whose row names no route (ToDo, 00 2.15 and 11 3.2), has
        # no URL of its own: the generic 404, as for an unknown doctype (02 10.14).
        slug = re.sub(r"[^a-z0-9]+", "-", doctype.lower()).strip("-")
        _replace_request(block, method, f"{{{{host}}}}/api/v1/{slug}/")
        _annotate(block, "# @negative")
        return None
    new_method = "PATCH" if method == "PUT" else method
    if _is_singleton(entry):
        if name is None and new_method == "GET":
            _retire_list_read(block, filename)
            return None
        root = min((path for _, path in entry.routes), key=len)
        served = {verb for verb, path in entry.routes if path == root}
        if new_method not in served:
            # A verb the settings record does not serve is a wrong-verb 405 (PE-1).
            _negative(block, new_method, root)
            return None
    target = _resource_path(entry, new_method, name is not None)
    if target is None:
        raise SuiteBuildError(f"line {block.start_line}: no {new_method} route for {doctype}")
    if name is not None:
        target = target.replace("<name>", name)
    # A list's own query (`fields`, `limit_page_length`, …) keeps its meaning on the new route.
    if query := urlsplit(block.request[1]).query:
        target = f"{target}?{query}"
    _, body = block.headers_and_body()
    parsed_body = json.loads(body) if body else None
    _replace_request(block, new_method, "{{host}}" + target, parsed_body)
    for index, line in enumerate(block.lines):
        block.lines[index] = line.replace("$.data", "$.message")
    if block.title and 201 in block.expected_statuses:
        block.title = _replace_status(block.title, 200)
        block.separator = "### " + block.title
    _annotate(block, "# @resource-envelope {\"data\"}/201 -> {\"message\"}/200")
    return block.name


def _query_string(payload: dict) -> str:
    """A body as query parameters; `{{variables}}` stay readable for the runner."""
    parts = []
    for key, value in payload.items():
        if not isinstance(value, str):
            value = json.dumps(value, separators=(",", ":"))
        parts.append(f"{quote(str(key), safe='')}={quote(value, safe='{}')}")
    return "&".join(parts)


def _url_keys(entry: RouteEntry) -> list[str]:
    """The inputs a route moves into its URL, as the route map writes them: "(`doctype`,
    `name` in the URL; ...)". The last fills the URL's input; any before it name the
    resource, which the route itself now says."""
    match = re.search(r"((?:`\w+`,\s*)*`\w+`) in the URL", entry.new_route)
    return re.findall(r"`(\w+)`", match.group(1)) if match else []


URL_INPUT_RE = re.compile(r"<(\w+)>")
TEMPLATE_VARIABLE_RE = re.compile(r"(\{\{.*?\}\})")


def _url_name(value: object) -> str:
    """A record name for a URL path: quoted, but each `{{variable}}` is left whole for the
    runner to substitute (06 6.1 sent `%7B%7Blead_name%7D%7D`). `@` stays, as a user's
    name always has."""
    parts = TEMPLATE_VARIABLE_RE.split(str(value))
    return "".join(
        part if TEMPLATE_VARIABLE_RE.fullmatch(part) else quote(part, safe="/@")
        for part in parts
    )


#: Routes answering 404 for a doctype that is not served (configuration/metadata.py).
#: `save/` checks the caller's roles first, so a refused save (07 6.4) would answer its
#: 403 now; it waits anyway, and pytest covers that 403 (A-38).
DOCTYPE_CHECKING_PREFIXES = (
    "/api/v1/meta/",
    "/api/v1/fields-layouts/layout/",
    "/api/v1/fields-layouts/sidepanel-sections/",
    "/api/v1/fields-layouts/save/",
)


def _waits_for_its_doctype(
    block: HttpBlock, url: str, entry: RouteEntry, routes: RouteMap | None
) -> bool:
    """A route that checks the doctype it is asked about (the meta/ and layout calls)
    asked about a doctype whose resource is not built yet waits for that unit: it would
    answer 404 until then. An unknown doctype is left alone, since its 404 is what the
    block expects (CONFIGURATION milestones 5 and 6). user-settings/ takes a doctype too
    but does not check it, so it runs."""
    if routes is None or not any(
        path.startswith(DOCTYPE_CHECKING_PREFIXES) for _, path in entry.routes
    ):
        return False
    doctype = _payload(block, url).get("doctype")
    resource = routes.doctypes.get(unquote(doctype)) if isinstance(doctype, str) else None
    if resource is None or resource.built:
        return False
    _annotate(block, f"# @waiting {resource.unit}")
    return True


def _rewrite_method(
    block: HttpBlock, method: str, url: str, entry: RouteEntry, routes: RouteMap | None = None
) -> None:
    """A built method path. Its route map row may reshape two inputs (S8): an old POST
    body moves into the query of a route served by GET alone, and a named input moves
    into the URL's `<name>`."""
    if _waits_for_its_doctype(block, url, entry, routes):
        return
    allowed = {verb for verb, _ in entry.routes}
    new_method = method
    payload = _payload(block, url)
    if method not in allowed:
        if method == "POST" and allowed == {"GET"}:
            new_method = "GET"
        else:
            # A wrong verb still names its record when the old call did (08 6.27).
            route, _ = _move_url_inputs(block, entry.routes[0][1], entry, payload, strict=False)
            _negative(block, method, route)
            return
    route = next(path for verb, path in entry.routes if verb == new_method)
    route, moved = _move_url_inputs(block, route, entry, payload)
    if new_method == "GET":
        query = _query_string(payload)
        _replace_request(block, "GET", "{{host}}" + route + (f"?{query}" if query else ""))
        _drop_body(block)
    elif moved or "<name>" in entry.new_route:
        _replace_request(block, new_method, "{{host}}" + route, payload)
    else:
        _replace_request(block, new_method, "{{host}}" + route)


def _move_url_inputs(
    block: HttpBlock, route: str, entry: RouteEntry, payload: dict, strict: bool = True
) -> tuple[str, bool]:
    """Take the inputs the route map moves into the URL out of `payload`; returns the route
    with its input filled, and whether any input moved. The URL's input is `<name>` or the
    input's own name (`<call_sid>`, `<docname>`, `<template_name>`); a collection route
    (`leads/bulk-assign/`) names only the resource (13 10.4)."""
    placeholder = URL_INPUT_RE.search(route)
    keys = _url_keys(entry)
    if placeholder is None:
        for key in keys:
            payload.pop(key, None)
        return route, bool(keys)
    if not keys or keys[-1] not in payload:
        if not strict:
            return route, False
        raise SuiteBuildError(
            f"line {block.start_line}: no input for {placeholder.group(0)} in {route}"
        )
    for key in keys[:-1]:
        payload.pop(key, None)
    value = payload.pop(keys[-1])
    if isinstance(value, dict):
        # create_lead_from_call_log takes the call's record or its name (06 4.7c).
        value = value.get("name")
    return route.replace(placeholder.group(0), _url_name(value)), True


def _drop_body(block: HttpBlock) -> None:
    index = block.request_index
    assert index is not None
    headers, _ = block.headers_and_body()
    block.lines = (
        block.lines[: index + 1]
        + [line for line in headers if not line.lower().startswith("content-type")]
        + _tail(block)
    )


def _negative(block: HttpBlock, method: str, route: str) -> None:
    block.lines = [line for line in block.lines if not line.startswith("# @expect ")]
    _replace_request(block, method, "{{host}}" + route)
    _annotate(block, "# @expect $.exc_type == MethodNotAllowed")
    _annotate(block, "# @negative")
    block.title = _replace_status(block.title or "", 405)
    block.separator = "### " + block.title


def _route_is_guest(route_map: RouteMap, route: str) -> bool:
    return any(
        entry.access == "guest" and route in {path for _, path in entry.routes}
        for entry in route_map.methods.values()
    )


def _unknown_path(block: HttpBlock, method: str, route: str) -> None:
    """The route map's unknown-path case: no route serves it, so the answer is 404
    DoesNotExistError (PE-1: an unknown URL is 404), not a wrong-verb 405 (A-25)."""
    block.lines = [line for line in block.lines if not line.startswith("# @expect ")]
    _replace_request(block, method, "{{host}}" + route)
    _annotate(block, "# @expect $.exc_type == DoesNotExistError")
    _annotate(block, "# @negative")
    block.title = _replace_status(block.title or "", 404)
    block.separator = "### " + block.title


def _added_negative(
    title: str, method: str, route: str, route_map: RouteMap, token: str = "{{token}}"
) -> HttpBlock:
    """A wrong-verb case the old file lacks. A route that is not guest gets the file's
    bearer token, so the request passes authentication and reaches the method check
    (DRF authenticates first; without a token the answer is 401, A-25)."""
    lines = [
        "# @negative",
        "# @expect $.exc_type == MethodNotAllowed",
        f"{method} {{{{host}}}}{route}",
    ]
    if not _route_is_guest(route_map, route):
        lines.append(f"Authorization: Bearer {token}")
    return HttpBlock(title=title, separator="### " + title, lines=lines)


def _section(block: HttpBlock) -> str | None:
    match = re.match(r"(\d+)\.", block.title or "")
    return match.group(1) if match else None


VARIABLE_USE_RE = re.compile(r"\{\{\s*([A-Za-z_]\w*)")


def _story_variables(block: HttpBlock) -> set[str]:
    """The variables a request reads, less the host and the bearer tokens every block
    shares."""
    request_lines = [line for line in block.lines if not line.startswith(("#", "@"))]
    names = set(VARIABLE_USE_RE.findall("\n".join(request_lines)))
    return {name for name in names if name != "host" and not name.endswith("token")}


def _number(block: HttpBlock) -> str:
    return (block.title or "").split(" ", 1)[0]


#: A block whose route is built but whose expectations need another unit waits for it
#: (CONFIGURATION section 4.7). Empty since SALES milestone 12: 07 4.7, CRM Lead's status
#: board, waited for SALES' statuses and now runs.
WAITS_FOR_UNIT: dict[tuple[str, str], str] = {}


def _wait_for_unit(blocks: list[HttpBlock], filename: str) -> None:
    for block in blocks:
        unit = WAITS_FOR_UNIT.get((filename, _number(block)))
        if unit and not any(line.startswith("# @waiting ") for line in block.lines):
            _annotate(block, f"# @waiting {unit}")


#: An added block that waits for another unit, holding expectations taken out of a block
#: that runs (CONFIGURATION section 4.7): 07 3.1's and 4.4's checks of CRM Lead's
#: default columns and rows waited for SALES, and 3.1 and 4.4 ran without them; empty
#: since SALES milestone 12, so both run with their checks again. (file,
#: block) -> (title, unit, the variable it reads, the request, the expectations moved;
#: a pair is the expectation as the rewritten block holds it and as the added one reads).
SPLIT_EXPECTS: dict[tuple[str, str], tuple] = {}


def _split_expects(blocks: list[HttpBlock], filename: str) -> None:
    """Each block in `SPLIT_EXPECTS` loses the named expectations; the added block holding
    them goes after the block that defines the variable it reads. The loop walks the live
    list, so an earlier insertion does not shift a later split."""
    index = -1
    while index + 1 < len(blocks):
        index += 1
        block = blocks[index]
        split = SPLIT_EXPECTS.get((filename, _number(block)))
        if split is None:
            continue
        title, unit, variable, request, expects = split
        pairs = [item if isinstance(item, tuple) else (item, item) for item in expects]
        moved = {f"# @expect {old}" for old, _ in pairs}
        if not moved <= set(block.lines):
            raise SuiteBuildError(f"{filename}: block {_number(block)} lacks {sorted(moved)}")
        block.lines = [line for line in block.lines if line not in moved]
        position = next(
            later
            for later in range(index, len(blocks))
            if variable in dict(blocks[later].variables())
        )
        added = HttpBlock(
            title=title,
            separator="### " + title,
            lines=[
                f"# @waiting {unit}",
                *sorted(f"# @expect {new}" for _, new in pairs),
                request,
                "Authorization: Bearer {{token}}",
                "",
            ],
        )
        blocks.insert(position + 1, added)


#: A waiting block that only reads: blocks after it that share its variables do not wait
#: with it (CONFIGURATION section 4.7). 07 3.4 and 4.6 read `get_data` (milestone 8),
#: and 3.1a and 4.4a read the views 3.1 and 4.3 made; the blocks after them use those
#: views.
WAITS_ALONE = {
    ("07_views_and_metadata.http", "3.1a"),
    ("07_views_and_metadata.http", "3.4"),
    ("07_views_and_metadata.http", "4.4a"),
    ("07_views_and_metadata.http", "4.6"),
}


def _wait_after_waiting(blocks: list[HttpBlock], filename: str = "") -> None:
    """A block that reads the state an earlier waiting block of its numbered section was
    to set up waits too, on the same unit: 01_auth 4.8 logs in with the password 4.7 was
    to change (A-23). "Reads the same state" is approximated by sharing a variable other
    than the host or a token, so an unrelated check in the same section (13 5.8) still
    runs. Negative and cleanup blocks always run, and a block in `WAITS_ALONE` passes its
    wait on to nobody."""
    waiting: dict[str, list[tuple[str, set[str]]]] = {}
    for block in blocks:
        section = _section(block)
        if section is None or block.request is None:
            continue
        variables = _story_variables(block)
        marker = next((line for line in block.lines if line.startswith("# @waiting ")), None)
        if marker is None and not {"# @negative", "# @cleanup"} & set(block.lines):
            marker = next(
                (earlier for earlier, used in waiting.get(section, []) if used & variables),
                None,
            )
            if marker:
                _annotate(block, marker)
        if marker and (filename, _number(block)) not in WAITS_ALONE:
            waiting.setdefault(section, []).append((marker, variables))


#: A block that reads rows an earlier block writes, with no variable between them to
#: show it, waits with that block: (file, block) -> the block it waits with
#: (CONFIGURATION section 4.6). 8.5 and 8.6 delete the rows 2.5 reads and 6.5 writes, in
#: another section (0.14 deletes 6.5's row at the start of every run). 4.8 and 8.4 use
#: the kanban view 4.7 makes (section 4.7; 0.9-0.11 clear it each run). 02 10.11 deletes
#: the industry expecting the organization 1.2 makes to protect it (CONTACTS).
WAITS_WITH = {
    ("07_views_and_metadata.http", "2.5"): "2.3",
    ("07_views_and_metadata.http", "6.7"): "6.5",
    ("07_views_and_metadata.http", "8.5"): "2.5",
    ("07_views_and_metadata.http", "8.6"): "6.5",
    ("07_views_and_metadata.http", "4.8"): "4.7",
    ("07_views_and_metadata.http", "8.4"): "4.7",
    ("02_resource_grammar.http", "10.11"): "1.2",
    # 03 7.3 deletes lead 3 after 4.4 cancels the assignment 4.2 made (SALES milestone 12).
    # Cancelling leaves the assignment notification, which refuses the delete in both
    # backends (`backend/frappe_core/delete_doc.py:164-178`); the old file predates that
    # check (ACTIVITIES act-12).
    ("03_leads.http", "7.3"): "4.4",
    # 05 5.2 and 6.3 read the organization 5.1 renames, 5.4 and 5.5 the contact 5.3 renames;
    # the renames wait for SHARED_ACTIONS (SALES milestone 12).
    ("05_contacts_organizations.http", "5.2"): "5.1",
    ("05_contacts_organizations.http", "6.3"): "5.1",
    ("05_contacts_organizations.http", "5.4"): "5.3",
    ("05_contacts_organizations.http", "5.5"): "5.3",
    # Reads of what an ACTIVITIES call writes, which the resource rewrite hides from
    # `_wait_after_waiting`: the reader's URL names `{{lead1_req...}}`, the writer's body
    # `{{lead1}}` (ACTIVITIES act-12). 08 2.2 reads the `_comments` 2.1's comment fills;
    # 3.1-3.4 and 3.7 the mention notification it raises; 3.12 the assignment notification
    # 2.10 raises. 06 4.7d reads the lead 4.7c makes from the call.
    ("08_activities_comments_notifications.http", "2.2"): "2.1",
    ("08_activities_comments_notifications.http", "3.1"): "2.1",
    ("08_activities_comments_notifications.http", "3.2"): "2.1",
    ("08_activities_comments_notifications.http", "3.3"): "2.1",
    ("08_activities_comments_notifications.http", "3.4"): "2.1",
    ("08_activities_comments_notifications.http", "3.7"): "2.1",
    ("08_activities_comments_notifications.http", "3.12"): "2.10",
    ("06_tasks_notes_calls.http", "4.7d"): "4.7c",
    # 06 6.3 reads the reference 6.2 blanks, 6.5 and 6.6 what 6.4 deletes; both wait for
    # SHARED_ACTIONS (remove_linked_doc_reference), and the readers ran once ACTIVITIES
    # built tasks and call logs.
    ("06_tasks_notes_calls.http", "6.3"): "6.2",
    ("06_tasks_notes_calls.http", "6.5"): "6.4",
    ("06_tasks_notes_calls.http", "6.6"): "6.4",
    # 06 7.3 and 7.5 delete the call's task and note, which the call log's link rows hold
    # until 6.4 deletes that call log.
    ("06_tasks_notes_calls.http", "7.3"): "6.4",
    ("06_tasks_notes_calls.http", "7.5"): "6.4",
    # 13 10.10 and 10.11 read 10.9's bulk edit; 10.21 counts the leads 10.19 and 10.20
    # delete, and of the two only 10.19 can wait (it shares `b1` with 10.14's render).
    ("13_bulk_and_misc.http", "10.10"): "10.9",
    ("13_bulk_and_misc.http", "10.11"): "10.9",
    ("13_bulk_and_misc.http", "10.21"): "10.19",
}


def _wait_with_named(blocks: list[HttpBlock], filename: str) -> None:
    """Each block in `WAITS_WITH` takes the waiting marker of the block it names, if
    that block waits; in file order, so a chain follows."""
    markers: dict[str, str] = {}
    for block in blocks:
        number = (block.title or "").split(" ", 1)[0]
        named = WAITS_WITH.get((filename, number))
        if named in markers and not any(line.startswith("# @waiting ") for line in block.lines):
            _annotate(block, markers[named])
        marker = next((line for line in block.lines if line.startswith("# @waiting ")), None)
        if marker:
            markers[number] = marker


#: A block whose old call names something no v2 URL can (CONFIGURATION section 4.8): 07
#: 5.8 asks `get_data` about an unknown doctype; a list view is a resource's own route,
#: so the request goes to a resource no one serves and answers the generic 404 (PE-1,
#: PE-22). (file, block) -> (method, route).
UNKNOWN_PATH_BLOCKS = {
    ("07_views_and_metadata.http", "5.8"): ("POST", "/api/v1/no-such-doctypes/list-view/"),
}


#: Expectations the old files took from the database they were written against, not from
#: the old code; each is replaced by what the old code and its seed answer, with a comment
#: naming the source (Codex R-52 F6, SALES milestone 12): (file, block) -> (source,
#: [(old expectation, new expectations)]).
EXPECT_REWRITES = {
    ("04_deals.http", "2.1"): (
        "Qualification's probability, 10 in both seeds (backend/crm_app/setup.py:78), inherited "
        "by a deal with none (core_sales.py:926-933)",
        [("$.message.probability == 0", ["$.message.probability == 10"])],
    ),
    ("07_views_and_metadata.http", "5.1"): (
        "seven lead statuses in both seeds (backend/crm_app/setup.py:67-75)",
        [("$.message.kanban_columns count 6", ["$.message.kanban_columns count 7"])],
    ),
    ("07_views_and_metadata.http", "7.4"): (
        "the seeded standard Lead form script (backend/crm_app/setup.py:550-553) and the custom one: a list",
        [(
            "$.message.form_script == console.log('zz')",
            [
                "$.message.form_script count 2",
                "$.message.form_script contains class CRMLead",
                "$.message.form_script contains console.log('zz')",
            ],
        )],
    ),
    ("07_views_and_metadata.http", "7.6"): (
        "the custom script disabled leaves the seeded standard one, a bare string "
        "(backend/crm_app/setup.py:550-553)",
        [(
            "$.message.form_script == null",
            ["$.message.form_script contains class CRMLead", "$.message.form_script excludes console.log('zz')"],
        )],
    ),
    ("07_views_and_metadata.http", "9.5"): (
        "Contact with its two child tables, Contact Email and Contact Phone "
        "(backend/crm_app/api/form_load.py:93-106 with frappe_platform/models.py:321-367, :529-563)",
        [("$.docs count 1", ["$.docs count 3"])],
    ),
    ("10_dashboard.http", "1.2"): (
        "PE-66: upstream only_for's sentence for System Manager (version-15 frappe/__init__.py:947-969, "
        "called from crm/api/dashboard.py:21); backend/ answered Not permitted",
        [(
            "$.message == Not permitted",
            ["$.message == This action is only allowed for <strong>System Manager</strong>"],
        )],
    ),
    ("10_dashboard.http", "2.11"): (
        "the territory chart's first series is the deal count, named deals "
        "(backend/crm_app/api/dashboard.py:get_deals_by_territory; FINDINGS 88)",
        [("$.message.series[0].name == count", ["$.message.series[0].name == deals"])],
    ),
    ("10_dashboard.http", "2.12"): (
        "the salesperson chart's first series is the deal count, named deals "
        "(backend/crm_app/api/dashboard.py:get_deals_by_salesperson; FINDINGS 88)",
        [("$.message.series[0].name == count", ["$.message.series[0].name == deals"])],
    ),
    ("12_settings_singletons.http", "1.1"): (
        "the settings row is named after its doctype, FCRM Settings "
        "(backend/crm_app/models/telephony.py:58-63)",
        [("$.message.name == Settings", ["$.message.name == FCRM Settings"])],
    ),
    # The old file predates backend/'s Assignment Rule (it answered "not modelled"); both
    # calls are served now (ACTIVITIES act-12).
    ("13_bulk_and_misc.http", "5.6"): (
        "the CRM Lead and CRM Deal rules (backend/crm_app/api/assignment_rule.py:16-29); "
        "neither seed nor any .http file makes one, so the list is empty",
        [("$.message count 0", ["$.message count 0"])],
    ),
    ("13_bulk_and_misc.http", "5.7"): (
        "no rule named x, so 404 before anything is copied "
        "(backend/crm_app/api/assignment_rule.py:41-43; DoesNotExistError is 404, "
        "backend/frappe_core/exceptions.py:73-74)",
        [(
            "$.message == Assignment Rule is not available in this deployment",
            ["$.exc_type == DoesNotExistError", "$.message == Assignment Rule x not found"],
        )],
        404,
    ),
}


def _rewrite_expectations(blocks: list[HttpBlock], filename: str) -> None:
    """An entry is (source, pairs) or (source, pairs, status): a third item replaces the
    title's status too (13 5.7's 417 is 404 in the old code). A source that starts with
    "PE-" is an approved exception's answer, labelled as such (10 1.2, PE-66)."""
    for block in blocks:
        rewrite = EXPECT_REWRITES.get((filename, _number(block)))
        if rewrite is None:
            continue
        source, pairs, *status = rewrite
        if status:
            block.title = _replace_status(block.title or "", status[0])
            block.separator = "### " + block.title
        for old, new in pairs:
            line = f"# @expect {old}"
            if line not in block.lines:
                raise SuiteBuildError(f"{filename}: block {_number(block)} lacks {line!r}")
            index = block.lines.index(line)
            block.lines[index : index + 1] = [f"# @expect {item}" for item in new]
        first = next(i for i, item in enumerate(block.lines) if item.startswith("# @expect "))
        label = (
            "expectation under an approved parity exception"
            if source.startswith("PE-")
            else "expectation from the old code, not the old file's database"
        )
        block.lines.insert(first, f"# {label}: {source}")


#: A request the old file does not have, added after the block it names: (file, block) ->
#: (title, method, route, body, expectations). A settings record has one row, which the API
#: neither creates nor deletes (PE-1), so what 12 2.2 and 3.1 created is written by PATCH, and
#: what 4.1 and 4.2 deleted is blanked. A body of None is the named block's own, less
#: `WRITE_ONLY`: a secret sent empty is kept (PE-69), so one written here could not be put back.
WRITE_ONLY = ("api_secret", "auth_token", "api_token")
ADDED_AFTER: dict[tuple[str, str], tuple] = {
    ("12_settings_singletons.http", "2.2"): (
        "2.2a its one row exists already: a PATCH writes the values -> 200", "PATCH",
        "/api/v1/twilio-settings/", None,
        ["$.message.account_sid == ZZ-sid", "$.message.api_key == ZZ-key",
         "$.message.api_secret absent", "$.message.auth_token absent"],
    ),
    ("12_settings_singletons.http", "3.1"): (
        "3.1a its one row exists already: a PATCH writes the values -> 200", "PATCH",
        "/api/v1/exotel-settings/", None,
        ["$.message.api_token absent", "$.message.webhook_verify_token == ZZ-verify"],
    ),
    ("12_settings_singletons.http", "4.1"): (
        "4.1a the Twilio values are blanked instead -> 200", "PATCH", "/api/v1/twilio-settings/",
        {"account_sid": "", "api_key": "", "twiml_sid": "", "app_name": ""},
        ["$.message.account_sid excludes ZZ"],
    ),
    ("12_settings_singletons.http", "4.2"): (
        "4.2a the Exotel values are blanked instead -> 200", "PATCH", "/api/v1/exotel-settings/",
        {"account_sid": "", "api_key": "", "subdomain": "", "webhook_verify_token": ""},
        ["$.message.webhook_verify_token excludes ZZ"],
    ),
}


def _add_requests(blocks: list[HttpBlock], filename: str, bodies: dict[str, str | None]) -> None:
    index = -1
    while index + 1 < len(blocks):
        index += 1
        added = ADDED_AFTER.get((filename, _number(blocks[index])))
        if added is None:
            continue
        title, method, route, body, expects = added
        if body is None:
            body = json.loads(bodies[_number(blocks[index])] or "{}")
            body = {field: value for field, value in body.items() if field not in WRITE_ONLY}
        index += 1
        blocks.insert(index, HttpBlock(
            title=title,
            separator="### " + title,
            lines=[
                *(f"# @expect {item}" for item in expects),
                f"{method} {{{{host}}}}{route}",
                "Authorization: Bearer {{token}}",
                "Content-Type: application/json",
                "",
                json.dumps(body),
                "",
            ],
        ))


#: The shared actions the old backend served as generic calls naming a doctype; each
#: resource that opts in serves them at its own route (S24): (route suffix, the input that
#: becomes `<name>`, or None for a collection action). `remove_linked_doc_reference` is
#: not here: its inputs name no source record, which the REST route takes in its URL
#: (DECISIONS 73), so its blocks keep waiting (SALES milestone 12, Codex R-52 F1).
SHARED_ACTION_CALLS = {
    "frappe.client.rename_doc": ("rename", "old_name"),
    "crm.api.doc.delete_bulk_docs": ("bulk-delete", None),
    "frappe.desk.doctype.bulk_update.bulk_update.submit_cancel_or_update_docs": ("bulk-update", None),
    # A read: GET whatever the old call's verb (POST on `linked-documents/` unlinks, act-12).
    "crm.api.doc.get_linked_docs_of_document": ("linked-documents", "docname", "GET"),
    "frappe.desk.reportview.export_query": ("export", None),
    # The per-record actions the route map writes `/api/v1/<resource>/<name>/...`
    # (ACTIVITIES §5): each answers on the named doctype's own route (act-12).
    "crm.api.doc.get_assigned_users": ("assigned-users", "name"),
    "frappe.desk.like.toggle_like": ("toggle-like", "name"),
    "crm.api.delete_attachment": ("delete-attachment", "docname"),
}


def _rewrite_shared_action(
    block: HttpBlock, method: str, url: str, entry: RouteEntry, routes: RouteMap
) -> None:
    """A generic shared action answers on the named doctype's own route once that resource
    is built and opts in; until then it waits for the resource's unit."""
    suffix, name_key, *forced = SHARED_ACTION_CALLS[_method_path(url)]
    payload = _payload(block, url)
    doctype = payload.get("doctype")
    resource = routes.doctypes.get(doctype) if isinstance(doctype, str) else None
    if resource is None or not resource.built:
        _annotate(block, f"# @waiting {(resource.unit if resource else '') or entry.unit}")
        return
    named = name_key is not None
    candidates = [
        (verb, path)
        for verb, path in resource.routes
        if path.rstrip("/").endswith("/" + suffix) and ("<name>" in path) == named
    ]
    if not candidates:
        raise SuiteBuildError(f"line {block.start_line}: {doctype} serves no {suffix}/ route")
    verbs = {verb for verb, _ in candidates}
    if forced and forced[0] in verbs:
        new_method = forced[0]
    else:
        new_method = method if method in verbs else ("GET" if "GET" in verbs else candidates[0][0])
    route = next(path for verb, path in candidates if verb == new_method)
    body = {key: value for key, value in payload.items() if key != "doctype"}
    if named:
        if name_key not in body:
            raise SuiteBuildError(f"line {block.start_line}: no {name_key} for {route}")
        route = route.replace("<name>", _url_name(body.pop(name_key)))
    if new_method == "GET":
        query = _query_string(body)
        _replace_request(block, "GET", "{{host}}" + route + (f"?{query}" if query else ""))
        _drop_body(block)
    else:
        _replace_request(block, new_method, "{{host}}" + route, body)


def _method_path(url: str) -> str:
    match = METHOD_URL_RE.search(url)
    assert match is not None
    return unquote(match.group(1))


#: The marker the runner expands, before the block's own request and as its caller, into a
#: list of the CRM Notification rows naming the record and a delete of each (A-183).
PURGE_MARKER = "# @purge-notifications"
#: The caller every teardown delete runs as: the `{{admin}}` login, which may delete any
#: notification (`notifications/views.py`, Administrator and System Manager see them all).
TEARDOWN_AUTH = "Authorization: Bearer {{token}}"


def _purge_before_teardown(blocks: list[HttpBlock], route_map: RouteMap) -> None:
    """A teardown delete of a record (DELETE on its record route, as `{{token}}`, taking
    only 200 or 404) is preceded by a purge of the notifications naming that record, so a
    replay leaves nothing a later run's cleanup trips over. Never on a block that expects
    a refusal: refusals are what those blocks test (A-183)."""
    record_routes = []
    for doctype, entry in route_map.doctypes.items():
        for verb, path in entry.routes:
            if verb == "DELETE" and path.endswith("/<name>/"):
                pattern = re.escape("{{host}}" + path).replace(re.escape("<name>"), "([^/?]+)")
                record_routes.append((re.compile(pattern + "$"), doctype))
    for block in blocks:
        request = block.request
        if request is None or request[0] != "DELETE" or "# @negative" in block.lines:
            continue
        if TEARDOWN_AUTH not in block.lines or any(line.startswith(PURGE_MARKER) for line in block.lines):
            continue
        statuses = block.expected_statuses
        if statuses and not set(statuses) <= {200, 404}:
            continue
        for pattern, doctype in record_routes:
            if match := pattern.match(request[1]):
                _annotate(block, f"{PURGE_MARKER} {doctype} | {unquote(match.group(1))}")
                break


def rewrite_http(text: str, route_map: RouteMap, filename: str = "fixture.http") -> str:
    document = parse_http(text)
    _mark_cleanup_blocks(document.blocks)
    bodies = {_number(block): block.headers_and_body()[1] for block in document.blocks if block.request}
    variables: dict[str, str] = {}
    resource_names: set[str] = set()
    for block in document.blocks:
        for name, value in block.variables():
            variables[name] = value
        request = block.request
        if request is None:
            continue
        method, raw_url = request
        resolved_url = resolve_variables(raw_url, variables)
        if unknown := UNKNOWN_PATH_BLOCKS.get((filename, _number(block))):
            _unknown_path(block, *unknown)
            _drop_body(block)
            continue
        if match := METHOD_URL_RE.search(resolved_url):
            path = unquote(match.group(1))
            entry = route_map.methods.get(path)
            if entry is None:
                if path in route_map.negative_methods:
                    _unknown_path(block, method, route_map.negative_methods[path])
                    continue
                raise SuiteBuildError(
                    f"{filename}:{block.start_line}: method path {path!r} is not in PORT_MAP.md"
                )
            if path == "frappe.desk.search.search_link":
                _rewrite_search_link(block, method, resolved_url, entry, route_map)
            elif path == "crm.api.doc.get_data":
                _rewrite_list_view(block, method, resolved_url, entry, route_map)
            elif path in SHARED_ACTION_CALLS:
                _rewrite_shared_action(block, method, resolved_url, entry, route_map)
            elif path in GENERIC_CALLS:
                if (
                    filename == "13_bulk_and_misc.http"
                    and block.title
                    and re.match(r"2\.[567]\b", block.title)
                ):
                    _comment_not_served(block)
                else:
                    _rewrite_generic(block, path, resolved_url, entry, route_map)
            elif entry.built and entry.routes:
                _rewrite_method(block, method, resolved_url, entry, route_map)
            elif not _left_out(block, entry):
                _annotate(block, f"# @waiting {entry.unit}")
        elif "/api/resource/" in resolved_url:
            if name := _rewrite_resource(block, method, resolved_url, route_map, filename):
                resource_names.add(name)

    _add_requests(document.blocks, filename, bodies)
    _split_expects(document.blocks, filename)
    _rewrite_expectations(document.blocks, filename)
    _wait_for_unit(document.blocks, filename)
    _wait_after_waiting(document.blocks, filename)
    _wait_with_named(document.blocks, filename)
    _purge_before_teardown(document.blocks, route_map)

    for block in document.blocks:
        block.lines = [
            re.sub(r"^@host\s*=.*$", "@host = http://localhost:8001", line)
            for line in block.lines
        ]
        if resource_names:
            block.lines = [
                re.sub(
                    rf"\{{\{{({'|'.join(map(re.escape, resource_names))})\.response\.body\.\$\.data",
                    r"{{\1.response.body.$.message",
                    line,
                )
                for line in block.lines
            ]

    if filename == "01_auth.http":
        insertion = next(
            index
            for index, block in enumerate(document.blocks)
            if block.title and block.title.startswith("1.13 ")
        )
        document.blocks.insert(
            insertion,
            _added_negative(
                "1.12a POST is refused on who-am-I -> 405",
                "POST",
                "/api/v1/auth/me/",
                route_map,
            ),
        )
        insertion = next(
            index
            for index, block in enumerate(document.blocks)
            if block.title and block.title.startswith("2.12 ")
        )
        document.blocks.insert(
            insertion,
            _added_negative(
                "2.11a GET is refused on token refresh -> 405",
                "GET",
                "/api/v1/auth/token/refresh/",
                route_map,
            ),
        )
    return document.render()


def build_suite(source_dir: Path, output_dir: Path, route_map_path: Path) -> list[Path]:
    routes = parse_route_map(route_map_path.read_text(encoding="utf-8"))
    output_dir.mkdir(parents=True, exist_ok=True)
    written = []
    for source in sorted(source_dir.glob("*.http")):
        result = rewrite_http(source.read_text(encoding="utf-8"), routes, source.name)
        target = output_dir / source.name
        target.write_text(result, encoding="utf-8", newline="\n")
        written.append(target)
    return written


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=SOURCE_DIR)
    parser.add_argument("--output", type=Path, default=OUTPUT_DIR)
    parser.add_argument("--route-map", type=Path, default=ROUTE_MAP)
    args = parser.parse_args(argv)
    try:
        written = build_suite(args.source, args.output, args.route_map)
    except (OSError, SuiteBuildError, HttpParseError) as exc:
        parser.exit(1, f"error: {exc}\n")
    print(f"wrote {len(written)} files to {args.output}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
