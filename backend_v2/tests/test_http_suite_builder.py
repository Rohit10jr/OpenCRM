import json
import re
from pathlib import Path
from tempfile import TemporaryDirectory

import pytest

from scripts.build_http_suite import SuiteBuildError, build_suite, parse_route_map, rewrite_http
from scripts.http_parser import parse_http


ROUTE_MAP_TEXT = """\
## FOUNDATION
### Method paths
| Dotted path | Verbs | Access | Old source | New route | New app | Status |
|---|---|---|---|---|---|---|
| `login` | POST | guest | `auth.py:login` | `POST /api/v1/auth/login/` | accounts | built |
| `logout` | POST/GET | auth | `auth.py:logout` | `POST /api/v1/auth/logout/` | accounts | built |
| `frappe.auth.get_logged_user` | GET/POST | auth | `auth.py:me` | `GET /api/v1/auth/me/` | accounts | built |
| `token/refresh` | POST | guest | `auth.py:refresh` | `POST /api/v1/auth/token/refresh/` | accounts | built |
| `frappe.client.set_value` | POST | auth | `client.py:set_value` | each resource's | core | built |
| `frappe.client.get` | GET/POST | auth | `client.py:get` | each resource's | core | built |
| `future.method` | POST | auth | `future.py:method` | future | core | — |

## SALES
### Doctypes
| DocType | Kind | Naming | Old protection | Declared fields | Old model | New route | New app | Status |
|---|---|---|---|---|---|---|---|---|
| CRM Widget | main | default | open |  | `crm.Widget` | `GET /api/v1/widgets/`, `POST /api/v1/widgets/`, `GET /api/v1/widgets/<name>/`, `PATCH /api/v1/widgets/<name>/`, `DELETE /api/v1/widgets/<name>/` | sales | built |
| CRM Future | main | default | open |  | `crm.Future` |  | sales | — |
"""


def test_built_method_path_is_rewritten_and_host_moves_to_8001():
    source = """\
@host = http://localhost:8000
### 1.1 -> 200
POST {{host}}/api/method/login
Content-Type: application/json

{"usr": "Administrator", "pwd": "{{$dotenv ADMIN_PWD}}"}
"""
    result = rewrite_http(source, parse_route_map(ROUTE_MAP_TEXT))
    assert "@host = http://localhost:8001" in result
    assert "POST {{host}}/api/v1/auth/login/" in result
    assert "{{$dotenv ADMIN_PWD}}" in result


def test_doctype_search_rewrites_without_claiming_resource_searches():
    route_map = parse_route_map(
        ROUTE_MAP_TEXT
        + """
## SHARED_ACTIONS
| Dotted path | New route | Status |
|---|---|---|
| `frappe.desk.search.search_link` | `GET /api/v1/doctypes/search/`, `POST /api/v1/doctypes/search/` | built |
"""
    )
    source = """\
### doctypes -> 200
POST http://localhost:8000/api/method/frappe.desk.search.search_link
Content-Type: application/json

{"doctype": "DocType", "txt": "CRM"}
### users -> 200
POST http://localhost:8000/api/method/frappe.desk.search.search_link
Content-Type: application/json

{"doctype": "User", "txt": "Ada"}
"""

    result = rewrite_http(source, route_map)

    assert "POST {{host}}/api/v1/doctypes/search/" in result
    assert '{"txt": "CRM"}' in result
    assert "# @waiting SHARED_ACTIONS" in result


def test_set_value_becomes_patch_with_field_value_body():
    source = """\
@host = http://localhost:8000
### update -> 200
POST {{host}}/api/method/frappe.client.set_value
Content-Type: application/json

{"doctype": "CRM Widget", "name": "W/1", "fieldname": "status", "value": "Won"}
"""
    result = rewrite_http(source, parse_route_map(ROUTE_MAP_TEXT))
    assert "PATCH {{host}}/api/v1/widgets/W/1/" in result
    assert '{"status": "Won"}' in result
    assert '"doctype"' not in result


def test_get_doc_permissions_takes_its_record_from_docname():
    """A-85 finding 2: the call names its record `docname`, so the URL carried "None"; and
    once in the URL, `docname` is not repeated in the query (Codex R-67)."""
    route_map = parse_route_map(
        ROUTE_MAP_TEXT.replace(
            "| `future.method` |",
            "| `frappe.client.get_doc_permissions` | GET/POST | auth | `client.py:x` | each resource's | core | built |\n| `future.method` |",
        ).replace(
            "`DELETE /api/v1/widgets/<name>/` |",
            "`DELETE /api/v1/widgets/<name>/`, `GET /api/v1/widgets/<name>/permissions/` |",
        )
    )
    source = """\
@host = http://localhost:8000
### permissions -> 200
POST {{host}}/api/method/frappe.client.get_doc_permissions
Content-Type: application/json

{"doctype": "CRM Widget", "docname": "W-1"}
"""
    result = rewrite_http(source, route_map)
    (block,) = [block for block in parse_http(result).blocks if block.request]
    assert block.request == ("GET", "{{host}}/api/v1/widgets/W-1/permissions/")
    assert "None" not in result


def test_get_data_goes_to_the_doctypes_own_list_view_or_waits():
    """A-87 finding 3: as `search_link` goes to a resource's `search/`."""
    route_map = parse_route_map(
        ROUTE_MAP_TEXT.replace(
            "| `future.method` |",
            "| `crm.api.doc.get_data` | GET/POST | auth | `doc.py:get_data` | "
            "`GET /api/v1/<resource>/list-view/`, `POST /api/v1/<resource>/list-view/` | configuration | — |\n"
            "| `future.method` |",
        ).replace(
            "`DELETE /api/v1/widgets/<name>/` |",
            "`DELETE /api/v1/widgets/<name>/`, `POST /api/v1/widgets/list-view/` |",
        )
    )
    source = """\
@host = http://localhost:8000
### served -> 200
POST {{host}}/api/method/crm.api.doc.get_data
Content-Type: application/json

{"doctype": "CRM Widget", "filters": {}}
### not yet -> waits
POST {{host}}/api/method/crm.api.doc.get_data
Content-Type: application/json

{"doctype": "CRM Future", "filters": {}}
"""
    result = rewrite_http(source, route_map)
    assert "POST {{host}}/api/v1/widgets/list-view/" in result
    assert '{"filters": {}}' in result
    assert "# @waiting SALES" in result


def test_resource_create_uses_method_envelope_and_status():
    source = """\
@host = http://localhost:8000
### create -> 201
# @name created
# @expect $.data.name exists
POST {{host}}/api/resource/CRM%20Widget
Content-Type: application/json

{"title": "Example"}
"""
    result = rewrite_http(source, parse_route_map(ROUTE_MAP_TEXT))
    assert "### create -> 200" in result
    assert "POST {{host}}/api/v1/widgets/" in result
    assert "# @expect $.message.name exists" in result
    assert '# @resource-envelope {"data"}/201 -> {"message"}/200' in result


def test_unbuilt_method_is_kept_and_marked_with_its_unit():
    source = "### future -> 200\nPOST http://localhost:8000/api/method/future.method\n"
    result = rewrite_http(source, parse_route_map(ROUTE_MAP_TEXT))
    assert "# @waiting FOUNDATION" in result
    assert "/api/method/future.method" in result


def test_cleanup_sections_and_cleanup_titles_are_marked():
    source = """\
# ---- cleanup first ----
### 0.1 find leftovers -> 200
POST http://localhost:8000/api/method/login
### 0.2 remove leftover -> 200|404
POST http://localhost:8000/api/method/logout
### 1.1 normal request -> 200
POST http://localhost:8000/api/method/login
### 2.1 cleanup later -> 200|404
POST http://localhost:8000/api/method/logout
"""
    result = rewrite_http(source, parse_route_map(ROUTE_MAP_TEXT))
    blocks = parse_http(result).blocks

    assert blocks[1].cleanup
    assert blocks[2].cleanup
    assert not blocks[3].cleanup
    assert blocks[4].cleanup


def test_auth_wrong_verbs_and_added_cases_are_negative_405s():
    source = """\
@host = http://localhost:8000
### 1.12 GET login -> 403
# @expect $.exc_type == PermissionError
GET {{host}}/api/method/login
### 1.13 login -> 200
POST {{host}}/api/method/login
### 2.11 GET logout -> 200
GET {{host}}/api/method/logout
### 2.12 login -> 200
POST {{host}}/api/method/login
"""
    result = rewrite_http(source, parse_route_map(ROUTE_MAP_TEXT), "01_auth.http")
    assert result.count("# @negative") == 4
    assert "GET {{host}}/api/v1/auth/login/" in result
    assert "POST {{host}}/api/v1/auth/me/" in result
    assert "GET {{host}}/api/v1/auth/token/refresh/" in result
    assert "GET {{host}}/api/v1/auth/logout/" in result
    assert result.count("-> 405") == 4
    # A-25: the added case on a route that is not guest carries the bearer token, so it
    # reaches the method check (405) instead of failing authentication (401).
    blocks = {(block.title or "").split(" ")[0]: block for block in parse_http(result).blocks}
    assert "Authorization: Bearer {{token}}" in blocks["1.12a"].lines
    assert not any(line.startswith("Authorization") for line in blocks["2.11a"].lines)


def test_pe3_filter_get_blocks_are_comments_not_requests():
    blocks = []
    cases = ((5, '{"doctype": "CRM Widget", "filters": {}}'), (6, '{"doctype": "CRM Widget", "filters": {}}'), (7, '{"doctype": "CRM Widget"}'))
    for number, body in cases:
        blocks.append(
            f"### 2.{number} case\nPOST http://localhost:8000/api/method/frappe.client.get\n"
            f"Content-Type: application/json\n\n{body}\n"
        )
    result = rewrite_http(
        "".join(blocks), parse_route_map(ROUTE_MAP_TEXT), "13_bulk_and_misc.http"
    )
    assert result.count("# @not-served PE-3") == 3
    assert "/api/method/frappe.client.get" not in result


def test_builder_is_idempotent():
    with TemporaryDirectory(dir=Path(__file__).parents[1] / "scripts") as directory:
        temporary = Path(directory)
        source = temporary / "source"
        output = temporary / "output"
        source.mkdir()
        (source / "one.http").write_text(
            "### login -> 200\nPOST http://localhost:8000/api/method/login\n",
            encoding="utf-8",
        )
        route_map = temporary / "PORT_MAP.md"
        route_map.write_text(ROUTE_MAP_TEXT, encoding="utf-8")
        build_suite(source, output, route_map)
        first = (output / "one.http").read_bytes()
        build_suite(source, output, route_map)
        assert (output / "one.http").read_bytes() == first


def test_malformed_route_map_row_names_its_line():
    malformed = """\
## UNIT
| Dotted path | New route | Status |
|---|---|---|
| `login` | `POST /api/v1/auth/login/` |
"""
    with pytest.raises(SuiteBuildError, match="row at line 4"):
        parse_route_map(malformed)


def test_unknown_method_path_names_the_file_and_line():
    source = "### unknown\nPOST http://localhost:8000/api/method/not.in.map\n"
    with pytest.raises(SuiteBuildError, match=r"fixture.http:1:.*not\.in\.map"):
        rewrite_http(source, parse_route_map(ROUTE_MAP_TEXT), "fixture.http")


UPDATE_PASSWORD = "frappe.core.doctype.user.user.update_password"


def test_real_foundation_blocks_are_runnable_and_later_blocks_wait():
    root = Path(__file__).resolve().parents[2]
    routes = parse_route_map(
        (root / "backend_v2/docs/PORT_MAP.md").read_text(encoding="utf-8")
    )
    auth = rewrite_http(
        (root / "docs/http/01_auth.http").read_text(encoding="utf-8"), routes, "01_auth.http"
    )
    lockout = rewrite_http(
        (root / "docs/http/99_lockout.http").read_text(encoding="utf-8"), routes, "99_lockout.http"
    )
    # The route map alone decides (specs/ACCOUNTS.md section 7): a block whose method
    # path is built runs on its new route, and one whose path is not waits on its unit.
    blocks = {
        (block.title or "").split(" ", 1)[0]: block
        for block in parse_http(auth).blocks
        if block.request
    }
    for number, block in blocks.items():
        if number in {f"1.{n}" for n in range(1, 12)} | {"1.13"}:
            assert "# @waiting" not in block.lines
        if not any(line.startswith("# @waiting") for line in block.lines):
            assert "/api/v1/" in block.request[1]
    # 4.8, 4.9 and 4.11 follow update_password's 4.7 in the same story (A-23): they wait
    # exactly while it waits.
    story_waits = "# @waiting ACCOUNTS" in blocks["4.7"].lines
    for number in ("4.8", "4.9", "4.11"):
        assert ("# @waiting ACCOUNTS" in blocks[number].lines) == story_waits
    for block in parse_http(lockout).blocks:
        if block.request and (block.title or "").startswith(("1.", "2.")):
            assert "# @waiting" not in block.lines
            assert "/api/v1/auth/login/" in block.request[1]
        elif block.request:
            # 3.1 is update_password's old-password path: it runs once the route is built.
            waiting = any(line.startswith("# @waiting") for line in block.lines)
            assert waiting == (routes.methods[UPDATE_PASSWORD].status != "built")


ACCOUNTS_ROUTE_MAP = ROUTE_MAP_TEXT + """
## ACCOUNTS
### Method paths
| Dotted path | Verbs | Access | Old source | New route | New app | Status |
|---|---|---|---|---|---|---|
| `crm.api.session.get_users` | GET/POST | auth | `session.py:get_users` | `GET /api/v1/users/directory/` | accounts | built |
| `crm.api.user.update_user_role` | GET/POST | auth | `user.py:update_user_role` | `POST /api/v1/users/<name>/update-role/` (`user` in the URL) | accounts | built |
| `crm.api.accept_invitation` | GET/POST | guest | `auth_pages.py:accept_invitation` | `POST /api/v1/auth/accept-invitation/` | accounts | built |
"""


def test_a_post_body_moves_into_the_query_of_a_get_only_route():
    source = """\
### 1.1 get users -> 200
POST http://localhost:8000/api/method/crm.api.session.get_users
Authorization: Bearer {{token}}
Content-Type: application/json

{"include_all": 1, "label": "{{who}}"}
"""
    result = rewrite_http(source, parse_route_map(ACCOUNTS_ROUTE_MAP))
    request = next(block for block in parse_http(result).blocks if block.request).request
    assert request == ("GET", "{{host}}/api/v1/users/directory/?include_all=1&label={{who}}")
    assert "Authorization: Bearer {{token}}" in result
    assert '"include_all"' not in result
    assert "# @negative" not in result


def test_a_named_body_input_moves_into_the_url():
    source = """\
### 3.2 update role -> 200
POST http://localhost:8000/api/method/crm.api.user.update_user_role
Content-Type: application/json

{"user": "ada@example.com", "new_role": "Sales User"}
"""
    result = rewrite_http(source, parse_route_map(ACCOUNTS_ROUTE_MAP))
    block = next(block for block in parse_http(result).blocks if block.request)
    assert block.request == ("POST", "{{host}}/api/v1/users/ada@example.com/update-role/")
    assert block.headers_and_body()[1] == '{"new_role": "Sales User"}'


def test_a_get_on_a_post_only_route_is_still_a_negative_405():
    source = """\
### 5.3 accept by GET -> 200
GET http://localhost:8000/api/method/crm.api.accept_invitation?key=abc
"""
    result = rewrite_http(source, parse_route_map(ACCOUNTS_ROUTE_MAP))
    assert "# @negative" in result
    assert "GET {{host}}/api/v1/auth/accept-invitation/" in result


def test_a_url_input_missing_from_the_body_is_an_error():
    source = """\
### 3.x -> 200
POST http://localhost:8000/api/method/crm.api.user.update_user_role
Content-Type: application/json

{"new_role": "Sales User"}
"""
    with pytest.raises(SuiteBuildError, match="no input for <name>"):
        rewrite_http(source, parse_route_map(ACCOUNTS_ROUTE_MAP))


def test_a_block_after_a_waiting_block_in_its_section_waits_too():
    source = """\
### 4.7 change by old password -> 200
POST http://localhost:8000/api/method/future.method
Authorization: Bearer {{token}}
Content-Type: application/json

{"usr": "{{sales}}", "new_password": "{{temp_pwd}}"}

### 4.8 log in with the old password -> 401
POST http://localhost:8000/api/method/login
Content-Type: application/json

{"usr": "{{sales}}", "pwd": "old"}

### 4.9 wrong verb -> 405
GET http://localhost:8000/api/method/login

### 4.10 unrelated check sharing only the token -> 200
POST http://localhost:8000/api/method/login
Authorization: Bearer {{token}}
Content-Type: application/json

{"usr": "other", "pwd": "x"}

### 5.1 another section -> 200
POST http://localhost:8000/api/method/login
Content-Type: application/json

{"usr": "ada", "pwd": "x"}
"""
    blocks = {
        (block.title or "").split(" ")[0]: block
        for block in parse_http(rewrite_http(source, parse_route_map(ROUTE_MAP_TEXT))).blocks
    }
    assert "# @waiting FOUNDATION" in blocks["4.7"].lines
    assert "# @waiting FOUNDATION" in blocks["4.8"].lines
    assert "# @waiting FOUNDATION" not in blocks["4.9"].lines
    assert "# @waiting FOUNDATION" not in blocks["4.10"].lines
    assert "# @waiting FOUNDATION" not in blocks["5.1"].lines


def test_a_built_resource_search_runs_on_its_own_search_route():
    route_map = parse_route_map(
        ROUTE_MAP_TEXT
        + """
## SHARED_ACTIONS
| Dotted path | New route | Status |
|---|---|---|
| `frappe.desk.search.search_link` | `GET /api/v1/doctypes/search/`, `POST /api/v1/doctypes/search/` | built |

## ACCOUNTS
| DocType | New route | Status |
|---|---|---|
| User | `GET /api/v1/users/`, `GET /api/v1/users/search/`, `POST /api/v1/users/search/` | built |
"""
    )
    source = """\
### 5.8 user search -> 200
POST http://localhost:8000/api/method/frappe.desk.search.search_link
Content-Type: application/json

{"doctype": "User", "txt": "ada"}
"""
    result = rewrite_http(source, route_map)
    block = next(block for block in parse_http(result).blocks if block.request)
    assert block.request == ("POST", "{{host}}/api/v1/users/search/")
    assert block.headers_and_body()[1] == '{"txt": "ada"}'
    assert "# @waiting" not in result


def test_the_unknown_path_case_expects_404_not_405():
    """PE-1: an unknown URL is 404 DoesNotExistError; only a known route refuses a verb
    with 405 (A-25, 00_walkthrough 1.4)."""
    route_map = parse_route_map(
        ROUTE_MAP_TEXT
        + """
## Routes that are not a dotted path or a doctype
| Route | New app | Unit | Status |
|---|---|---|---|
| `/api/method/crm.api.no_such_thing` → `/api/v1/no-such-thing/` — negative 404 case; neither route is served | config | FOUNDATION | built |
"""
    )
    source = """\
### 1.4 A method that does not exist -> 405, exc_type DoesNotExistError
# @expect $.exc_type == DoesNotExistError
GET http://localhost:8000/api/method/crm.api.no_such_thing
"""
    result = rewrite_http(source, route_map)
    block = next(block for block in parse_http(result).blocks if block.request)
    assert block.request == ("GET", "{{host}}/api/v1/no-such-thing/")
    assert "-> 404" in block.title
    assert "# @expect $.exc_type == DoesNotExistError" in block.lines
    assert "# @expect $.exc_type == MethodNotAllowed" not in block.lines


# --- singleton resources (CONFIGURATION CF3c; PE-11) ------------------------------------

SINGLETON_ROUTE_MAP = ROUTE_MAP_TEXT + """
## CONFIGURATION
### Doctypes
| DocType | Kind | Naming | Old protection | Declared fields | Old model | New route | New app | Status |
|---|---|---|---|---|---|---|---|---|
| FCRM Settings | single | default | ruled |  | `crm.FCRMSettings` | `GET /api/v1/crm-settings/`, `PATCH /api/v1/crm-settings/`, `GET /api/v1/crm-settings/value/` (singleton, S25 (3)) | configuration | built |
"""


def test_a_document_url_on_a_singleton_goes_to_its_root():
    source = """\
@host = http://localhost:8000
### read -> 200
GET {{host}}/api/resource/FCRM%20Settings/FCRM%20Settings
### write -> 200
PUT {{host}}/api/resource/FCRM%20Settings/FCRM%20Settings
Content-Type: application/json

{"brand_name": "Acme"}
"""
    result = rewrite_http(source, parse_route_map(SINGLETON_ROUTE_MAP))
    assert "GET {{host}}/api/v1/crm-settings/\n" in result
    assert "PATCH {{host}}/api/v1/crm-settings/\n" in result
    assert "FCRM%20Settings/" not in result


def test_a_list_read_of_a_singleton_is_retired_naming_its_cover():
    source = """\
@host = http://localhost:8000
### 1.3 nor in a list -> 200
GET {{host}}/api/resource/FCRM%20Settings?fields=["*"]
### 1.5 filtering on it -> 400
GET {{host}}/api/resource/FCRM%20Settings?filters=[["access_key","like","a%25"]]
"""
    result = rewrite_http(
        source, parse_route_map(SINGLETON_ROUTE_MAP), "12_settings_singletons.http"
    )
    assert "# @retired PE-11: a settings record has no list route; covered by 1.2" in result
    assert "no list route; no other block covers it" in result
    assert "/api/v1/crm-settings/?" not in result
    assert all(block.request is None for block in parse_http(result).blocks if block.title)


def test_a_rewritten_body_keeps_the_comments_after_it():
    source = """\
@host = http://localhost:8000
### write -> 200
PUT {{host}}/api/resource/CRM%20Widget/W1
Content-Type: application/json

{"title": "x"}

# ---- the next section ----

### read -> 200
GET {{host}}/api/resource/CRM%20Widget/W1
"""
    result = rewrite_http(source, parse_route_map(ROUTE_MAP_TEXT))
    assert "# ---- the next section ----" in result


def test_a_verb_a_singleton_does_not_serve_is_a_negative_405():
    source = """\
@host = http://localhost:8000
### 1.14 a second row -> 403
# @expect $.exc_type == PermissionError
POST {{host}}/api/resource/FCRM%20Settings
Content-Type: application/json

{"brand_name": "Again"}

### 1.15 delete it -> 403
DELETE {{host}}/api/resource/FCRM%20Settings/FCRM%20Settings
"""
    result = rewrite_http(source, parse_route_map(SINGLETON_ROUTE_MAP))
    blocks = [block for block in parse_http(result).blocks if block.title]
    assert [block.title for block in blocks] == ["1.14 a second row -> 405", "1.15 delete it -> 405"]
    assert "POST {{host}}/api/v1/crm-settings/" in result
    assert "DELETE {{host}}/api/v1/crm-settings/" in result
    assert result.count("# @negative") == 2
    assert "PermissionError" not in result


def test_a_get_rewrite_moves_its_payload_into_the_query():
    route_map = parse_route_map(
        SINGLETON_ROUTE_MAP.replace(
            "| `frappe.client.get` | GET/POST |",
            "| `frappe.client.get_single_value` | GET/POST | auth | `client.py:x` | each resource's | core | built |\n| `frappe.client.get` | GET/POST |",
        )
    )
    source = """\
@host = http://localhost:8000
### 1.11 the key by value -> 403
POST {{host}}/api/method/frappe.client.get_single_value
Content-Type: application/json

{"doctype": "FCRM Settings", "field": "access_key"}

### next -> 200
GET {{host}}/api/resource/FCRM%20Settings/FCRM%20Settings
"""
    result = rewrite_http(source, route_map)
    assert "GET {{host}}/api/v1/crm-settings/value/?field=access_key" in result
    assert '{"field"' not in result
    assert "Content-Type" not in result.split("### next")[0]


def test_every_rewrite_keeps_the_blank_line_before_the_next_block():
    source = """\
@host = http://localhost:8000
### write -> 200
PUT {{host}}/api/resource/FCRM%20Settings/FCRM%20Settings
Content-Type: application/json

{"brand_name": "Acme"}

### 1.3 a list -> 200
GET {{host}}/api/resource/FCRM%20Settings?fields=["*"]

# ---- the next section ----

### read -> 200
GET {{host}}/api/resource/FCRM%20Settings/FCRM%20Settings
"""
    result = rewrite_http(source, parse_route_map(SINGLETON_ROUTE_MAP), "12_settings_singletons.http")
    assert '{"brand_name": "Acme"}\n\n### ' in result
    assert "covered by 1.2\n\n# ---- the next section ----" in result


def test_a_metadata_call_waits_for_an_unbuilt_doctype():
    """CONFIGURATION milestone 5: `meta/...` asked about a doctype whose resource is not
    built waits for its unit; an unknown doctype runs (its 404 is expected)."""
    route_map = parse_route_map(
        ROUTE_MAP_TEXT
        + """
## CONFIGURATION
| Dotted path | Verbs | Access | Old source | New route | New app | Status |
|---|---|---|---|---|---|---|
| `frappe.desk.form.load.getdoctype` | GET/POST | auth | `form_load.py:getdoctype` | `GET /api/v1/meta/doctype/` (`doctype` kept as input) | configuration | built |
"""
    )
    source = """\
@host = http://localhost:8000
### future -> 200
POST {{host}}/api/method/frappe.desk.form.load.getdoctype
Content-Type: application/json

{"doctype": "CRM Future"}

### unknown -> 404
POST {{host}}/api/method/frappe.desk.form.load.getdoctype
Content-Type: application/json

{"doctype": "No Such Doctype"}
"""
    result = rewrite_http(source, route_map)
    future, unknown = result.split("### unknown")
    assert "# @waiting SALES" in future
    assert "GET {{host}}/api/v1/meta/doctype/?doctype=No%20Such%20Doctype" in unknown


def test_a_block_named_in_waits_with_follows_the_block_it_names(monkeypatch):
    """CONFIGURATION 4.6: a read of rows an earlier waiting block writes waits with it,
    across sections too; a block whose named block runs is left alone."""
    import scripts.build_http_suite as builder

    monkeypatch.setattr(
        builder,
        "WAITS_WITH",
        {("f.http", "1.2"): "1.1", ("f.http", "2.1"): "1.2", ("f.http", "3.1"): "2.1"},
    )
    source = """\
@host = http://localhost:8000
### 1.1 writes -> 200
POST {{host}}/api/method/crm.api.unbuilt.thing

### 1.2 reads -> 200
GET {{host}}/api/method/crm.api.other.thing

### 2.1 deletes -> 200
GET {{host}}/api/method/crm.api.other.thing

### 3.1 a later read -> 200
GET {{host}}/api/method/crm.api.other.thing
"""
    blocks = [block for block in parse_http(source).blocks if block.title]
    assert len(blocks) == 4
    builder._annotate(blocks[0], "# @waiting SALES")
    builder._wait_with_named(blocks, "f.http")
    assert all("# @waiting SALES" in block.lines for block in blocks)

    blocks = [block for block in parse_http(source).blocks if block.title]
    builder._wait_with_named(blocks, "f.http")
    assert not any("# @waiting SALES" in block.lines for block in blocks)


def test_07s_deletes_wait_with_the_blocks_whose_rows_they_remove():
    """A-38 fix 1: 0.14 removes 6.5's row each run, so 8.6's delete waits with 6.5; both run
    since ACTIVITIES built CRM Task (act-12)."""
    from scripts.build_http_suite import WAITS_WITH

    assert WAITS_WITH[("07_views_and_metadata.http", "8.6")] == "6.5"
    blocks = _generated_blocks("07_views_and_metadata.http")
    for number in ("6.5", "8.6"):
        assert not any(line.startswith("# @waiting") for line in blocks[number]), number


def test_split_expects_moves_checks_into_an_added_waiting_block(monkeypatch):
    """CONFIGURATION 4.7: the moved checks wait in a block after the variable's block."""
    import scripts.build_http_suite as builder

    monkeypatch.setattr(
        builder,
        "SPLIT_EXPECTS",
        {("f.http", "1.1"): ("1.1a later -> 200", "SALES", "thing", "GET {{host}}/x/{{thing}}/", ("$.a == 1",))},
    )
    source = """\
@host = http://localhost:8000
### 1.1 makes -> 200
# @name thing_req
# @expect $.a == 1
# @expect $.b == 2
GET {{host}}/api/method/crm.api.other.thing

###
@thing = {{thing_req.response.body.$.message}}

### 1.2 next -> 200
GET {{host}}/api/method/crm.api.other.thing
"""
    blocks = parse_http(source).blocks
    builder._split_expects(blocks, "f.http")
    titles = [block.title for block in blocks if block.title]
    assert titles == ["1.1 makes -> 200", "1.1a later -> 200", "1.2 next -> 200"]
    first, added = (block for block in blocks if block.title and block.title.startswith("1.1"))
    assert "# @expect $.a == 1" not in first.lines and "# @expect $.b == 2" in first.lines
    assert added.lines[:3] == ["# @waiting SALES", "# @expect $.a == 1", "GET {{host}}/x/{{thing}}/"]


def test_a_block_in_waits_alone_passes_its_wait_on_to_nobody(monkeypatch):
    import scripts.build_http_suite as builder

    source = """\
@host = http://localhost:8000
### 1.1 reads -> 200
GET {{host}}/api/method/crm.api.other.thing?x={{view}}

### 1.2 writes the same view -> 200
GET {{host}}/api/method/crm.api.other.thing?x={{view}}
"""
    blocks = [block for block in parse_http(source).blocks if block.title]
    builder._annotate(blocks[0], "# @waiting CONFIGURATION")
    monkeypatch.setattr(builder, "WAITS_ALONE", {("f.http", "1.1")})
    builder._wait_after_waiting(blocks, "f.http")
    assert not any(line.startswith("# @waiting") for line in blocks[1].lines)
    monkeypatch.setattr(builder, "WAITS_ALONE", set())
    builder._wait_after_waiting(blocks, "f.http")
    assert "# @waiting CONFIGURATION" in blocks[1].lines


def test_07s_saved_view_blocks_run_now_sales_is_built():
    """CONFIGURATION 4.7's gating, released by SALES milestone 12: CRM Lead's defaults and
    status board waited for SALES; now every view block runs, and 3.1 and 4.4 hold their
    checks of the Lead defaults again (no split block)."""
    generated = (Path(__file__).resolve().parents[1] / "http" / "07_views_and_metadata.http")
    blocks = {
        block.title.split(" ", 1)[0]: block.lines
        for block in parse_http(generated.read_text(encoding="utf-8")).blocks
        if block.title
    }

    def waits(number):
        return any(line.startswith("# @waiting") for line in blocks[number])

    for number in (
        "3.1", "3.2", "3.3", "3.4", "3.5", "3.8", "3.12", "3.18",
        "4.1", "4.3", "4.4", "4.5", "4.6", "4.7", "4.8", "4.9", "8.1", "8.2", "8.3", "8.4",
    ):
        assert not waits(number), number
    assert "3.1a" not in blocks and "4.4a" not in blocks
    assert "# @expect $.message.columns contains lead_name" in blocks["3.1"]
    assert "# @expect $.message[0].columns contains lead_name" in blocks["4.4"]


def test_a_built_child_table_with_no_route_is_the_generic_404():
    """SALES milestone 12: a child table served only inline in its parent has no URL; its
    old resource URL becomes a negative block on the generic 404 (02 10.14)."""
    generated = (Path(__file__).resolve().parents[1] / "http" / "02_resource_grammar.http")
    block = generated.read_text(encoding="utf-8").split("### 10.14", 1)[1].split("###", 1)[0]
    assert "GET {{host}}/api/v1/crm-products/" in block
    assert "# @negative" in block and "# @waiting" not in block


def test_07_5_8_asks_an_unserved_list_view_and_expects_the_generic_404():
    """CONFIGURATION 4.8: no v2 URL names an unknown doctype's list view (PE-22)."""
    generated = (Path(__file__).resolve().parents[1] / "http" / "07_views_and_metadata.http")
    block = generated.read_text(encoding="utf-8").split("### 5.8", 1)[1].split("###", 1)[0]
    assert "POST {{host}}/api/v1/no-such-doctypes/list-view/" in block
    assert "# @negative" in block and "# @expect $.exc_type == DoesNotExistError" in block
    assert "# @waiting" not in block and "{\"doctype\"" not in block


def test_two_splits_in_one_file_each_land_after_their_own_block(monkeypatch):
    """A-43 fix 3: the split loop walks the live list, so the first insertion does not
    shift the second."""
    import scripts.build_http_suite as builder

    monkeypatch.setattr(
        builder,
        "SPLIT_EXPECTS",
        {
            ("f.http", "1.1"): ("1.1a -> 200", "SALES", "one", "GET {{host}}/x/{{one}}/", ("$.a == 1",)),
            ("f.http", "2.1"): (
                "2.1a -> 200", "SALES", "two", "GET {{host}}/y/{{two}}/", (("$.b[0] == 2", "$.b == 2"),)
            ),
        },
    )
    source = """\
@host = http://localhost:8000
### 1.1 makes one -> 200
# @name one_req
# @expect $.a == 1
GET {{host}}/api/method/crm.api.other.thing

###
@one = {{one_req.response.body.$.message}}

### 2.1 makes two -> 200
# @name two_req
# @expect $.b[0] == 2
GET {{host}}/api/method/crm.api.other.thing

###
@two = {{two_req.response.body.$.message}}

### 2.2 next -> 200
GET {{host}}/api/method/crm.api.other.thing
"""
    blocks = parse_http(source).blocks
    builder._split_expects(blocks, "f.http")
    titles = [block.title for block in blocks if block.title]
    assert titles == ["1.1 makes one -> 200", "1.1a -> 200", "2.1 makes two -> 200", "2.1a -> 200", "2.2 next -> 200"]
    added = next(block for block in blocks if block.title == "2.1a -> 200")
    assert added.lines[1] == "# @expect $.b == 2"


def test_a_layout_call_waits_for_an_unbuilt_doctype():
    """CONFIGURATION milestone 6: any route whose row keeps `doctype` as input waits the
    same way, outside meta/ too (the layout save stays a POST)."""
    route_map = parse_route_map(
        ROUTE_MAP_TEXT
        + """
## CONFIGURATION
| Dotted path | Verbs | Access | Old source | New route | New app | Status |
|---|---|---|---|---|---|---|
| `crm.fcrm.doctype.crm_fields_layout.crm_fields_layout.save_fields_layout` | POST | auth | `fields_layout.py:save_fields_layout` | `POST /api/v1/fields-layouts/save/` (`doctype` kept as input) | configuration | built |
"""
    )
    source = """\
@host = http://localhost:8000
### future -> 200
POST {{host}}/api/method/crm.fcrm.doctype.crm_fields_layout.crm_fields_layout.save_fields_layout
Content-Type: application/json

{"doctype": "CRM Future", "type": "Quick Entry", "layout": "[]"}

### served -> 200
POST {{host}}/api/method/crm.fcrm.doctype.crm_fields_layout.crm_fields_layout.save_fields_layout
Content-Type: application/json

{"doctype": "No Such Doctype", "type": "Quick Entry", "layout": "[]"}
"""
    result = rewrite_http(source, route_map)
    future, unknown = result.split("### served")
    assert "# @waiting SALES" in future
    assert "POST {{host}}/api/v1/fields-layouts/save/" in unknown
    assert "@waiting" not in unknown


def _generated_blocks(filename):
    generated = Path(__file__).resolve().parents[1] / "http" / filename
    return {
        block.title.split(" ", 1)[0]: block.lines
        for block in parse_http(generated.read_text(encoding="utf-8")).blocks
        if block.title
    }


def test_blocks_that_read_a_waiting_blocks_state_wait_with_it():
    """SALES milestone 12's replay: 03 7.3 deletes the lead only after 4.4 cancelled its
    assignment, so it waits with 4.4; both run since ACTIVITIES serves remove_assignments
    (act-12). Cancelling leaves the assignment notifications, which still name the lead and
    refuse the delete in both backends (Codex R-67)."""
    from scripts.build_http_suite import WAITS_WITH

    assert WAITS_WITH[("03_leads.http", "7.3")] == "4.4"
    leads = _generated_blocks("03_leads.http")
    assert not any(line.startswith("# @waiting") for line in leads["4.4"] + leads["7.3"])


def test_no_block_waits_for_activities_and_every_url_is_filled():
    """ACTIVITIES act-12: every ACTIVITIES row is built, so nothing waits for it, and no
    runnable request keeps a route map placeholder, a quoted `{{variable}}` or a twice
    encoded input."""
    for path in sorted((Path(__file__).resolve().parents[1] / "http").glob("*.http")):
        for block in parse_http(path.read_text(encoding="utf-8")).blocks:
            assert "# @waiting ACTIVITIES" not in block.lines, (path.name, block.title)
            if block.request and not any(line.startswith("# @waiting") for line in block.lines):
                assert not re.search(r"<\w+>|%7B|%25(?:20|7B)", block.request[1]), (
                    path.name,
                    block.title,
                )


@pytest.mark.parametrize(
    ("filename", "number", "request_line"),
    [
        ("06_tasks_notes_calls.http", "4.4", "POST {{host}}/api/v1/call-logs/{{call1}}/add-note/"),
        ("06_tasks_notes_calls.http", "4.7c", "POST {{host}}/api/v1/call-logs/ZZ-CALL-1/create-lead/"),
        # The read is a GET: POST on `linked-documents/` unlinks (act-12 replay).
        ("06_tasks_notes_calls.http", "6.1", "GET {{host}}/api/v1/leads/{{lead_name}}/linked-documents/"),
        ("08_activities_comments_notifications.http", "4.1", "POST {{host}}/api/v1/leads/{{lead1}}/toggle-like/"),
        ("09_users_and_invitations.http", "7.3", "POST {{host}}/api/v1/leads/{{lead}}/delete-attachment/"),
        ("11_permissions_matrix.http", "3.2", "POST {{host}}/api/v1/todo/"),
        ("13_bulk_and_misc.http", "5.7", "POST {{host}}/api/v1/assignment-rules/x/duplicate/"),
        (
            "13_bulk_and_misc.http",
            "10.5",
            "GET {{host}}/api/v1/leads/{{b1.response.body.$.message.name}}/assigned-users/",
        ),
        ("13_bulk_and_misc.http", "10.14", "POST {{host}}/api/v1/email-templates/ZZ%20Render/render/"),
    ],
)
def test_activities_calls_name_their_record_in_the_url(filename, number, request_line):
    """ACTIVITIES act-12: one block per generator fix, as regenerated."""
    assert request_line in _generated_blocks(filename)[number]


def test_shared_actions_answer_on_the_doctypes_own_route():
    """Codex R-52 F1: the generic rename and bulk delete resolve to the named doctype's own
    route, so 05's renames and the blocks that read them run, and 04 7.14 runs too. Only
    calls with no REST form still wait (remove_linked_doc_reference names no source record;
    a bulk delete with no doctype has no URL)."""
    contacts = _generated_blocks("05_contacts_organizations.http")
    assert "POST {{host}}/api/v1/organizations/ZZ%20Contact%20Org/rename/" in contacts["5.1"]
    assert "POST {{host}}/api/v1/contacts/ZZ%20Jane%20Roe/rename/" in contacts["5.3"]
    for number in ("5.1", "5.2", "5.3", "5.4", "5.5", "5.6", "5.7", "6.3"):
        assert not any(line.startswith("# @waiting") for line in contacts[number]), number
    assert "POST {{host}}/api/v1/deals/bulk-delete/" in _generated_blocks("04_deals.http")["7.14"]
    waiting = [
        (path.name, block.title.split(" ", 1)[0])
        for path in sorted((Path(__file__).resolve().parents[1] / "http").glob("*.http"))
        for block in parse_http(path.read_text(encoding="utf-8")).blocks
        if block.title and "# @waiting SHARED_ACTIONS" in block.lines
    ]
    # 06 6.3, 6.5 and 6.6 read what 6.2 and 6.4 would do, and 7.3 and 7.5 delete what 6.4's
    # call log still links; all wait with them (act-12).
    assert waiting == [
        ("06_tasks_notes_calls.http", "6.2"),
        ("06_tasks_notes_calls.http", "6.3"),
        ("06_tasks_notes_calls.http", "6.4"),
        ("06_tasks_notes_calls.http", "6.5"),
        ("06_tasks_notes_calls.http", "6.6"),
        ("06_tasks_notes_calls.http", "7.3"),
        ("06_tasks_notes_calls.http", "7.5"),
        ("13_bulk_and_misc.http", "1.9"),
    ]


def test_a_trailing_slash_is_not_part_of_the_name():
    """Codex R-52 F5: 02 10.2's old URL ends `ZZ%20Grammar%20Alpha/`; the name is without it."""
    block = _generated_blocks("02_resource_grammar.http")["10.2"]
    assert "GET {{host}}/api/v1/organizations/ZZ%20Grammar%20Alpha/" in block


@pytest.mark.parametrize(
    ("filename", "number", "expected"),
    [
        ("04_deals.http", "2.1", ["$.message.probability == 10"]),
        ("07_views_and_metadata.http", "5.1", ["$.message.kanban_columns count 7"]),
        (
            "07_views_and_metadata.http",
            "7.4",
            [
                "$.message.form_script count 2",
                "$.message.form_script contains class CRMLead",
                "$.message.form_script contains console.log('zz')",
            ],
        ),
        (
            "07_views_and_metadata.http",
            "7.6",
            ["$.message.form_script contains class CRMLead", "$.message.form_script excludes console.log('zz')"],
        ),
        ("07_views_and_metadata.http", "9.5", ["$.docs count 3"]),
        ("12_settings_singletons.http", "1.1", ["$.message.name == FCRM Settings"]),
        ("13_bulk_and_misc.http", "5.6", ["$.message count 0"]),
        (
            "13_bulk_and_misc.http",
            "5.7",
            ["$.exc_type == DoesNotExistError", "$.message == Assignment Rule x not found"],
        ),
    ],
)
def test_stale_expectations_come_from_the_old_code(filename, number, expected):
    """Codex R-52 F6: expectations the old files took from their database are replaced by
    the old code's answer, and the block names the source; ACTIVITIES act-12 adds 13 5.6
    and 5.7, written before backend/ served Assignment Rule."""
    block = _generated_blocks(filename)[number]
    for item in expected:
        assert f"# @expect {item}" in block, item
    assert any(line.startswith("# expectation from the old code") for line in block)


def test_13_5_7_answers_the_old_codes_404():
    """ACTIVITIES act-12: the old code answers a missing rule 404, not the file's 417."""
    generated = Path(__file__).resolve().parents[1] / "http" / "13_bulk_and_misc.http"
    titles = [
        block.title
        for block in parse_http(generated.read_text(encoding="utf-8")).blocks
        if block.title and block.title.startswith("5.7 ")
    ]
    assert titles == ["5.7 duplicate_assignment_rule refuses rather than faking a rule -> 404 (port decision)"]


def test_get_single_value_of_a_non_settings_doctype_is_not_served():
    """12 1.13 asks get_single_value about CRM Lead: the route map serves that call only as a
    settings record's `value/`, and the lead resource's `value/` is get_value."""
    block = _generated_blocks("12_settings_singletons.http")["1.13"]
    assert any(line.startswith("# @not-served PE-54: get_single_value") for line in block)
    assert not any(line.startswith(("GET ", "POST ")) for line in block)


def test_a_row_that_is_not_served_leaves_its_blocks_out():
    """PE-83: the route map says ERPNext is not served, so its blocks have no REST copy; a row
    that is only not built yet still waits."""
    blocks = _generated_blocks("12_settings_singletons.http")
    for number in ("0.8", "0.9", "3.5", "3.6", "3.7", "4.3"):
        assert any(
            line == "# @not-served PE-83: ERPNext CRM Settings is not built" for line in blocks[number]
        ), number
        assert not any(line.startswith(("GET ", "POST ", "DELETE ")) for line in blocks[number])
    generated = Path(__file__).resolve().parents[1] / "http" / "12_settings_singletons.http"
    assert "@waiting" not in generated.read_text(encoding="utf-8")


def test_what_the_old_file_created_and_deleted_is_written_by_patch():
    """INTEGRATIONS int-8: the two telephony settings records have one row each."""
    blocks = _generated_blocks("12_settings_singletons.http")
    for number, route in (
        ("2.2a", "twilio"), ("3.1a", "exotel"), ("4.1a", "twilio"), ("4.2a", "exotel"),
    ):
        assert f"PATCH {{{{host}}}}/api/v1/{route}-settings/" in blocks[number]
    assert "# @expect $.message.api_secret absent" in blocks["2.2a"]
    # R-84c 1: the API cannot clear a secret, so none is written; every other value is blanked.
    written = {}
    for number in ("2.2a", "3.1a", "4.1a", "4.2a"):
        body = json.loads(next(line for line in blocks[number] if line.startswith("{")))
        assert not {"api_secret", "auth_token", "api_token"} & set(body), number
        written[number] = {field for field, value in body.items() if field != "enabled"}
    assert (written["2.2a"], written["3.1a"]) == (written["4.1a"], written["4.2a"])


def test_a_teardown_delete_purges_the_records_notifications_first():
    """A-183: a DELETE of a record as `{{token}}` taking only 200 or 404 gets the runner's
    purge marker; a delete that expects a refusal, or runs as another caller, does not."""
    source = """\
@host = http://localhost:8000
### 7.1 delete the widget -> 200
DELETE {{host}}/api/resource/CRM Widget/W 1
Authorization: Bearer {{token}}

### 7.2 refused while linked -> 417
DELETE {{host}}/api/resource/CRM Widget/W2
Authorization: Bearer {{token}}

### 7.3 not hers -> 200|404
DELETE {{host}}/api/resource/CRM Widget/W3
Authorization: Bearer {{stoken}}
"""
    teardown, refused, other = [
        block for block in parse_http(rewrite_http(source, parse_route_map(ROUTE_MAP_TEXT))).blocks if block.request
    ]
    assert "# @purge-notifications CRM Widget | W 1" in teardown.lines
    assert not any(line.startswith("# @purge-notifications") for line in refused.lines + other.lines)
