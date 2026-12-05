"""The `.http` generator's fixes for ACTIVITIES (act-12): URL inputs, per-record actions,
withheld doctypes, a rewritten status and the waits-with entries."""

from pathlib import Path

from scripts.build_http_suite import parse_route_map, rewrite_http
from scripts.http_parser import parse_http


ROUTE_MAP_TEXT = """\
## FOUNDATION
### Method paths
| Dotted path | Verbs | Access | Old source | New route | New app | Status |
|---|---|---|---|---|---|---|
| `login` | POST | guest | `auth.py:login` | `POST /api/v1/auth/login/` | accounts | built |
| `crm.api.doc.get_linked_docs_of_document` | GET/POST | auth | `doc.py:x` | each resource's | core | built |
| `frappe.desk.like.toggle_like` | POST | auth | `client.py:x` | `POST /api/v1/<resource>/<name>/toggle-like/` (`doctype`, `name` in the URL; `add` in the body) | activities | built |
| `crm.api.doc.get_assigned_users` | GET/POST | auth | `doc.py:x` | `GET /api/v1/<resource>/<name>/assigned-users/` (`doctype`, `name` in the URL; POST 405) | activities | built |
| `crm.integrations.api.add_note_to_call_log` | GET/POST | auth | `api.py:x` | `POST /api/v1/widgets/<call_sid>/add-note/` (`call_sid` in the URL; `note` in the body; GET 405) | activities | built |
| `crm.fcrm.doctype.crm_call_log.crm_call_log.create_lead_from_call_log` | POST | auth | `call_log.py:x` | `POST /api/v1/widgets/<name>/create-lead/` (`call_log` in the URL; `lead_details` in the body) | activities | built |
| `frappe.desk.form.assign_to.add` | POST | auth | `client.py:x` | `POST /api/v1/widgets/<name>/assign/` (`doctype`, `name` in the URL; `assign_to` in the body) | activities | built |
| `frappe.desk.form.assign_to.add_multiple` | POST | auth | `client.py:x` | `POST /api/v1/widgets/bulk-assign/` (`doctype` in the URL; `name`, `assign_to` in the body) | activities | built |

## SALES
### Doctypes
| DocType | Kind | Naming | Old protection | Declared fields | Old model | New route | New app | Status |
|---|---|---|---|---|---|---|---|---|
| CRM Widget | main | default | open |  | `crm.Widget` | `GET /api/v1/widgets/`, `GET /api/v1/widgets/<name>/`, `POST /api/v1/widgets/<name>/linked-documents/`, `POST /api/v1/widgets/<name>/toggle-like/`, `GET /api/v1/widgets/<name>/assigned-users/` | sales | built |
"""


def _requests(source, route_map_text=ROUTE_MAP_TEXT, filename="fixture.http"):
    result = rewrite_http(source, parse_route_map(route_map_text), filename)
    return [block for block in parse_http(result).blocks if block.request]


def test_a_variable_in_a_record_name_stays_whole():
    """06 6.1 sent `%7B%7Blead_name%7D%7D`, which the runner cannot substitute; the rest of
    a name is still quoted."""
    source = """\
@host = http://localhost:8000
### 6.1 linked -> 200
POST {{host}}/api/method/crm.api.doc.get_linked_docs_of_document
Content-Type: application/json

{"doctype": "CRM Widget", "docname": "{{lead_name}}"}

### 6.2 a name with a space -> 200
POST {{host}}/api/method/crm.api.doc.get_linked_docs_of_document
Content-Type: application/json

{"doctype": "CRM Widget", "docname": "ZZ W {{n}}"}
"""
    first, second = _requests(source)
    assert first.request == ("POST", "{{host}}/api/v1/widgets/{{lead_name}}/linked-documents/")
    assert second.request == ("POST", "{{host}}/api/v1/widgets/ZZ%20W%20{{n}}/linked-documents/")


def test_every_url_input_the_route_map_names_moves_into_the_url():
    """An input named after itself (`<call_sid>`), a record sent whole (06 4.7c), and the
    resource input the route now names (`doctype`), which leaves the body, on a record
    route and on a collection route alike; a wrong verb names the record too (08 6.27)."""
    source = """\
@host = http://localhost:8000
### note -> 200
POST {{host}}/api/method/crm.integrations.api.add_note_to_call_log
Content-Type: application/json

{"call_sid": "{{call1}}", "note": {"title": "x"}}

### lead from the call -> 200
POST {{host}}/api/method/crm.fcrm.doctype.crm_call_log.crm_call_log.create_lead_from_call_log
Content-Type: application/json

{"call_log": {"name": "ZZ-CALL-1"}, "lead_details": {"first_name": "A"}}

### assign -> 200
POST {{host}}/api/method/frappe.desk.form.assign_to.add
Content-Type: application/json

{"doctype": "CRM Widget", "name": "W 1", "assign_to": ["ada"]}

### bulk assign -> 200
POST {{host}}/api/method/frappe.desk.form.assign_to.add_multiple
Content-Type: application/json

{"doctype": "CRM Widget", "name": "[\\"W1\\"]", "assign_to": ["ada"]}

### assign by GET -> 403
GET {{host}}/api/method/frappe.desk.form.assign_to.add?doctype=CRM%20Widget&name=W1
"""
    note, lead, assign, bulk, wrong_verb = _requests(source)
    assert note.request == ("POST", "{{host}}/api/v1/widgets/{{call1}}/add-note/")
    assert note.headers_and_body()[1] == '{"note": {"title": "x"}}'
    assert lead.request == ("POST", "{{host}}/api/v1/widgets/ZZ-CALL-1/create-lead/")
    assert lead.headers_and_body()[1] == '{"lead_details": {"first_name": "A"}}'
    assert assign.request == ("POST", "{{host}}/api/v1/widgets/W%201/assign/")
    assert assign.headers_and_body()[1] == '{"assign_to": ["ada"]}'
    assert bulk.request == ("POST", "{{host}}/api/v1/widgets/bulk-assign/")
    assert bulk.headers_and_body()[1] == '{"name": "[\\"W1\\"]", "assign_to": ["ada"]}'
    assert wrong_verb.request == ("GET", "{{host}}/api/v1/widgets/W1/assign/")
    assert "# @negative" in wrong_verb.lines


def test_a_per_record_action_answers_on_the_doctypes_own_route():
    """The route map writes toggle_like and get_assigned_users as `/api/v1/<resource>/
    <name>/...`; the named doctype's own route answers, and an encoded query input is read
    decoded (13 10.5 sent `doctype=CRM%2520Lead`)."""
    source = """\
@host = http://localhost:8000
### like -> 200
POST {{host}}/api/method/frappe.desk.like.toggle_like
Content-Type: application/json

{"doctype": "CRM Widget", "name": "{{w}}", "add": "Yes"}

### assigned -> 200
GET {{host}}/api/method/crm.api.doc.get_assigned_users?doctype=CRM%20Widget&name={{w}}
"""
    like, assigned = _requests(source)
    assert like.request == ("POST", "{{host}}/api/v1/widgets/{{w}}/toggle-like/")
    assert like.headers_and_body()[1] == '{"add": "Yes"}'
    assert assigned.request == ("GET", "{{host}}/api/v1/widgets/{{w}}/assigned-users/")


def test_a_built_doctype_with_no_route_is_the_generic_404():
    """ToDo is withheld and its row names no route, so 00 2.15 and 11 3.2 expect the
    unknown-doctype 404; they waited for ASSIGNMENTS for good, and 11 3.4 and 3.7 with
    3.2."""
    route_map_text = ROUTE_MAP_TEXT + """
## ASSIGNMENTS
### Doctypes
| DocType | Kind | Naming | Old protection | Declared fields | Old model | New app | Status |
|---|---|---|---|---|---|---|---|
| ToDo | withheld | `Hash(10)` | withheld |  | `frappe_platform.ToDo` | activities | built |
"""
    (block,) = _requests(
        "### 2.15 -> 404\nGET http://localhost:8000/api/resource/ToDo\n", route_map_text
    )
    assert block.request == ("GET", "{{host}}/api/v1/todo/")
    assert "# @negative" in block.lines
    assert not any(line.startswith("# @waiting") for line in block.lines)


def test_an_expect_rewrite_may_replace_the_status(monkeypatch):
    """13 5.7's 417 is the old code's 404."""
    import scripts.build_http_suite as builder

    monkeypatch.setattr(
        builder,
        "EXPECT_REWRITES",
        {("f.http", "5.7"): ("the code", [("$.message == gone", ["$.message == x not found"])], 404)},
    )
    source = """\
### 5.7 refuses -> 417 (port decision)
# @expect $.message == gone
POST http://localhost:8000/api/method/login
"""
    (block,) = _requests(source, filename="f.http")
    assert block.title == "5.7 refuses -> 404 (port decision)"
    assert block.lines[:2] == [
        "# expectation from the old code, not the old file's database: the code",
        "# @expect $.message == x not found",
    ]


def test_an_exceptions_rewrite_is_labelled_as_one(monkeypatch):
    """A source that starts with "PE-" is an approved exception's answer, not the old code's
    (10 1.2, PE-66)."""
    import scripts.build_http_suite as builder

    monkeypatch.setattr(
        builder,
        "EXPECT_REWRITES",
        {("f.http", "1.2"): ("PE-66: upstream's", [("$.message == old", ["$.message == new"])])},
    )
    source = """### 1.2 refused -> 403
# @expect $.message == old
POST http://localhost:8000/api/method/login
"""
    (block,) = _requests(source, filename="f.http")
    assert block.lines[:2] == [
        "# expectation under an approved parity exception: PE-66: upstream's",
        "# @expect $.message == new",
    ]


def test_every_waits_with_entry_names_two_blocks_of_its_old_file():
    """An entry does nothing while the block it names runs, so a wrong number would never
    show; both numbers must be blocks of the old file."""
    from scripts.build_http_suite import WAITS_WITH

    old = Path(__file__).resolve().parents[2] / "docs" / "http"
    for (filename, number), named in WAITS_WITH.items():
        numbers = {
            (block.title or "").split(" ", 1)[0]
            for block in parse_http((old / filename).read_text(encoding="utf-8")).blocks
        }
        assert {number, named} <= numbers, (filename, number, named)
    assert WAITS_WITH[("08_activities_comments_notifications.http", "3.12")] == "2.10"
    assert WAITS_WITH[("13_bulk_and_misc.http", "10.21")] == "10.19"
    # 06 7.3 and 7.5 delete what the call log 6.4 deletes still links (act-12 replay).
    assert WAITS_WITH[("06_tasks_notes_calls.http", "7.3")] == "6.4"
    assert WAITS_WITH[("06_tasks_notes_calls.http", "7.5")] == "6.4"


def test_the_linked_documents_read_is_a_get_whatever_the_old_verb():
    """06 6.1 POSTed `get_linked_docs_of_document`; on a resource that serves both verbs,
    POST `linked-documents/` unlinks and answered "success" (act-12 replay), so the read
    is the GET."""
    route_map_text = ROUTE_MAP_TEXT.replace(
        "`POST /api/v1/widgets/<name>/linked-documents/`",
        "`GET /api/v1/widgets/<name>/linked-documents/`, `POST /api/v1/widgets/<name>/linked-documents/`",
    )
    source = """\
@host = http://localhost:8000
### 6.1 linked -> 200
POST {{host}}/api/method/crm.api.doc.get_linked_docs_of_document
Content-Type: application/json

{"doctype": "CRM Widget", "docname": "{{lead_name}}"}
"""
    (block,) = _requests(source, route_map_text)
    assert block.request == ("GET", "{{host}}/api/v1/widgets/{{lead_name}}/linked-documents/")


def test_a_teardown_sweep_delete_is_cleanup():
    """08 8.6b, 8.12 and 8.14 delete what a list found and take 200 or 404: when the list
    found fewer rows there is nothing to delete, which a cleanup block skips (act-12)."""
    source = """\
### 8.6b -> 200|404
DELETE http://localhost:8000/api/resource/CRM Widget/{{sweep.response.body.$.message[4].name}}

### 8.7 delete the widget -> 200
DELETE http://localhost:8000/api/resource/CRM Widget/W1
"""
    sweep, titled = _requests(source)
    assert "# @cleanup" in sweep.lines
    assert "# @cleanup" not in titled.lines
