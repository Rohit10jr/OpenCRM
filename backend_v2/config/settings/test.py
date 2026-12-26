"""Settings for the backend_v2 test suite."""

import tempfile
from pathlib import Path

from .base import *  # noqa: F401,F403
from .base import INSTALLED_APPS

INSTALLED_APPS = [*INSTALLED_APPS, "tests_support"]
ROOT_URLCONF = "config.test_urls"

DEBUG = False
# Off here whatever the developer's .env says (A-90 item 14, Codex R-14): base.py reads it
# from the environment, so an inherited True turned the dev-data commands on under test.
# The tests that run seed_dev_data or clear_dev_data turn it on for themselves.
DEV_DATA_ALLOWED = False
# The old test key (backend/config/settings/test.py:70): Email Account stores its password
# encrypted, and without a key every test that saves one would pass only where a
# developer's environment happens to supply it. Never a real deployment's key.
FIELD_ENCRYPTION_KEY = "test-only-field-encryption-key-not-for-any-real-deployment"

# No Celery worker and no SMTP server under test: tasks run inline and mail lands in
# django.core.mail.outbox. No config account unless a test sets EMAIL_HOST, whatever the
# developer's .env says (backend/config/settings/test.py).
CELERY_TASK_ALWAYS_EAGER = True
CELERY_TASK_EAGER_PROPAGATES = True
EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
EMAIL_HOST = ""
# No test reaches an exchange-rate provider; the tests that need one turn it on and fake it.
ENABLE_EXCHANGE_RATE_API = False
# Off whatever the developer's .env says; a test turns on the one it is about.
SECURE_PROXY_SSL_HEADER = None
ENABLE_TWILIO = False
ENABLE_EXOTEL = False
ENABLE_FACEBOOK_LEAD_SYNC = False
ENABLE_WHATSAPP = False

CACHES = {
    "default": {
        "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
        "LOCATION": "opencrm-v2-test-cache",
    }
}
CHANNEL_LAYERS = {"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}}
DATABASES["default"]["CONN_MAX_AGE"] = 0
DATABASES["default"]["CONN_HEALTH_CHECKS"] = False

# Uploaded bytes go to a throwaway folder whatever MEDIA_ROOT base.py names; the file tests
# point it at their own tmp_path (the `media` fixture).
MEDIA_ROOT = Path(tempfile.gettempdir()) / "opencrm-v2-test-media"
