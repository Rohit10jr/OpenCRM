import json
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import quote, quote_plus

import requests

from scripts.http_parser import parse_http
from scripts.run_http import HttpRunner


def response(status, body):
    result = requests.Response()
    result.status_code = status
    result._content = body.encode()
    result.headers["Content-Type"] = "application/json"
    return result


def test_status_expectations_and_body_expectations_are_checked():
    blocks = parse_http("""\
### accepted -> 200|404
# @expect $.message.items count 2
# @expect $.message.label contains right
GET http://example.test/items
### wrong -> 201
GET http://example.test/wrong
""").blocks
    replies = iter((response(200, '{"message":{"items":[1,2],"label":"all right"}}'), response(200, "{}")))
    runner = HttpRunner(request=lambda *args, **kwargs: next(replies), output=lambda line: None)

    assert runner.run_block(blocks[1]).outcome == "pass"
    failed = runner.run_block(blocks[2])
    assert failed.outcome == "fail"
    assert "expected 201, got 200" in failed.detail


def test_captured_response_resolves_in_later_request():
    blocks = parse_http("""\
### login -> 200
# @name login
POST http://example.test/login
### use token -> 200
GET http://example.test/me
Authorization: Bearer {{login.response.body.$.message.access}}
""").blocks
    seen = []

    def request(method, url, **kwargs):
        seen.append(kwargs.get("headers", {}))
        return response(200, '{"message":{"access":"side-token"}}')

    runner = HttpRunner(request=request, output=lambda line: None)
    assert runner.run_block(blocks[1]).outcome == "pass"
    assert runner.run_block(blocks[2]).outcome == "pass"
    assert seen[1]["Authorization"] == "Bearer side-token"


def test_waiting_is_skipped_but_negative_405_is_run():
    blocks = parse_http("""\
### later -> 200
# @waiting SALES
GET http://example.test/later
### refused -> 405
# @negative
# @expect $.exc_type == MethodNotAllowed
POST http://example.test/read-only
""").blocks
    calls = []

    def request(*args, **kwargs):
        calls.append(args)
        return response(405, '{"exc_type":"MethodNotAllowed"}')

    runner = HttpRunner(request=request, output=lambda line: None)
    assert runner.run_block(blocks[1]).outcome == "skipped"
    assert runner.run_block(blocks[2]).outcome == "pass"
    assert len(calls) == 1


def test_unreachable_server_is_a_failure_without_a_traceback():
    block = parse_http("### request -> 200\nGET http://example.test/path\n").blocks[1]

    def unavailable(*args, **kwargs):
        raise requests.ConnectionError("connection refused")

    result = HttpRunner(base_url="http://localhost:8001", request=unavailable).run_block(block)
    assert result.outcome == "fail"
    assert "server " in result.detail and " is not reachable" in result.detail
    assert "Traceback" not in result.detail


def test_dotenv_values_are_redacted_from_all_file_output():
    with TemporaryDirectory(dir=Path(__file__).parents[1] / "scripts") as directory:
        temporary = Path(directory)
        secret = "do-not-print-this-password"
        env = temporary / ".env"
        env.write_text(f"ADMIN_PWD={secret}\n", encoding="utf-8")
        http = temporary / "secret.http"
        http.write_text(
            "### login -> 200\nPOST http://example.test/login\n\n"
            '{"pwd":"{{$dotenv ADMIN_PWD}}"}\n', encoding="utf-8",
        )
        lines = []

        def echo(*args, **kwargs):
            return response(500, f'{{"echo":"{secret}"}}')

        okay = HttpRunner(request=echo, dotenv_path=env, output=lines.append).run_file(http)
        assert not okay
        assert secret not in "\n".join(lines)
        assert "<redacted>" in "\n".join(lines)


def test_dotenv_values_are_redacted_in_escaped_and_url_encoded_forms():
    with TemporaryDirectory(dir=Path(__file__).parents[1] / "scripts") as directory:
        temporary = Path(directory)
        secret = 'pa"ss\\word% value'
        env = temporary / ".env"
        env.write_text(f"ADMIN_PWD={secret}\n", encoding="utf-8")
        runner = HttpRunner(dotenv_path=env)
        forms = (secret, json.dumps(secret)[1:-1], quote(secret, safe=""), quote_plus(secret))

        output = runner.redact(" | ".join(forms))

        assert all(form not in output for form in forms)
        assert "<redacted>" in output


def test_replay_error_is_skipped_only_for_marked_cleanup_block():
    blocks = parse_http("""\
### marked -> 200|404
# @cleanup
DELETE http://example.test/{{missing}}
### unmarked -> 200|404
DELETE http://example.test/{{missing}}
""").blocks
    runner = HttpRunner(output=lambda line: None)

    assert runner.run_block(blocks[1]).outcome == "skipped"
    assert runner.run_block(blocks[2]).outcome == "fail"


def test_statusless_block_accepts_any_2xx():
    block = parse_http("### request\nPOST http://example.test/path\n").blocks[1]
    runner = HttpRunner(request=lambda *args, **kwargs: response(204, ""))
    assert runner.run_block(block).outcome == "pass"


def test_a_purge_marker_deletes_the_records_notifications_first_as_the_blocks_caller():
    """A-183: before a teardown delete, the notifications naming the record by either field
    pair are listed and deleted with the block's own Authorization; the purge is reported on
    its own line and does not change the block's outcome."""
    blocks = parse_http("""\
### 7.1 delete the lead -> 200
# @purge-notifications CRM Lead | {{lead}}
DELETE http://example.test/api/v1/leads/{{lead}}/
Authorization: Bearer admin-token
""").blocks
    calls = []

    def request(method, url, **kwargs):
        calls.append((method, url, kwargs.get("params", {}).get("filters"), kwargs.get("headers", {})))
        if method == "GET":
            field = json.loads(kwargs["params"]["filters"])[1][0]
            names = ["n1", "n2"] if field == "reference_name" else ["n2", "n3"]
            return response(200, json.dumps({"message": [{"name": n} for n in names]}))
        return response(200, '{"message": null}')

    lines = []
    runner = HttpRunner(request=request, output=lines.append)
    runner.variables["lead"] = "CRM-LEAD-1"
    result = runner.run_block(blocks[1])

    assert result.outcome == "pass"
    assert result.purged == "3 notification(s) deleted"
    gets = [call for call in calls if call[0] == "GET"]
    assert [json.loads(call[2]) for call in gets] == [
        [["reference_doctype", "=", "CRM Lead"], ["reference_name", "=", "CRM-LEAD-1"]],
        [["notification_type_doctype", "=", "CRM Lead"], ["notification_type_doc", "=", "CRM-LEAD-1"]],
    ]
    assert [call[1] for call in calls if call[0] == "DELETE"] == [
        "http://example.test/api/v1/notifications/n1/",
        "http://example.test/api/v1/notifications/n2/",
        "http://example.test/api/v1/notifications/n3/",
        "http://example.test/api/v1/leads/CRM-LEAD-1/",
    ]
    assert all(call[3] == {"Authorization": "Bearer admin-token"} for call in calls)
