import re
from pathlib import Path

import pytest
from celery.schedules import crontab
from django.conf import settings
from django.urls import get_resolver

from config import celery as celery_config
from config.settings import base


APP_NAMES = [
    "core",
    "accounts",
    "configuration",
    "contacts",
    "sla",
    "sales",
    "activities",
    "notifications",
    "dashboard",
    "integrations",
]


def test_all_ten_apps_are_installed_in_the_decided_order():
    installed = [name for name in settings.INSTALLED_APPS if name in APP_NAMES]
    assert installed == APP_NAMES


def test_each_app_urlconf_is_explicitly_included_under_api_v1():
    production_resolver = get_resolver("config.urls")
    includes = [
        (
            str(pattern.pattern),
            getattr(pattern.urlconf_module, "__name__", pattern.urlconf_module),
        )
        for pattern in production_resolver.url_patterns
        if hasattr(pattern, "urlconf_module")
    ]
    # The app order, except that `sales` comes before `contacts`: its explicit path
    # `contacts/<name>/linked-deals/` must be tried before the contacts record route, which
    # takes names with slashes (SALES milestone 9; AS_BUILT, S25 (8)). `integrations` comes
    # before `sales` for the same reason: its `whatsapp-messages/` and `whatsapp-template/` under
    # `leads/<name>/` and `deals/<name>/` must be tried before the lead and deal record routes
    # (INTEGRATIONS int-7).
    include_order = [name for name in APP_NAMES if name not in ("sales", "integrations")]
    include_order.insert(include_order.index("contacts"), "sales")
    include_order.insert(include_order.index("sales"), "integrations")
    assert [("api/v1/", f"{name}.urls") for name in include_order] == [
        item for item in includes if item[0] == "api/v1/"
    ]
    assert any(
        str(pattern.pattern) == ""
        and getattr(pattern.urlconf_module, "__name__", pattern.urlconf_module)
        == "config.urls"
        for pattern in get_resolver("config.test_urls").url_patterns
        if hasattr(pattern, "urlconf_module")
    )


def test_beat_schedule_refuses_a_duplicate_key():
    with pytest.raises(
        ValueError, match=r"Duplicate Celery beat schedule key\(s\): same-task"
    ):
        celery_config.merge_beat_schedules(
            [{"same-task": {"task": "one"}}, {"same-task": {"task": "two"}}]
        )


def test_change_history_cleanup_runs_daily_at_0010():
    entry = celery_config.app.conf.beat_schedule[
        "clear-old-view-setting-versions"
    ]
    assert entry == {
        "task": "core.clear_old_versions",
        "schedule": crontab(hour=0, minute=10),
    }


def test_settings_read_backend_v2_env_only():
    backend_v2_dir = Path(__file__).resolve().parents[1]
    assert base.ENV_FILE == backend_v2_dir / ".env"
    assert base.ENV_FILE != backend_v2_dir.parent / ".env"


def test_drf_uses_json_renderer_only():
    assert settings.REST_FRAMEWORK["DEFAULT_RENDERER_CLASSES"] == (
        "core.renderers.EnvelopeRenderer",
    )


def test_test_database_has_its_own_explicit_name():
    assert re.fullmatch(
        r"test_opencrm_v2(?:_gw\d+)?", settings.DATABASES["default"]["TEST"]["NAME"]
    )
