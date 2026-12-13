"""The server's request lines, without the Exotel webhook's key (specs/INTEGRATIONS.md §5)."""

import logging
import re

#: What writes a request line with its query string: daphne's `runserver` and Django's own.
REQUEST_LOGGERS = ("django.channels.server", "django.server")

_KEY = re.compile(r"(/webhooks/exotel/?\?(?:\S*?&)?key=)[^&\s\"]*")


class RedactWebhookKey(logging.Filter):
    """Writes `[REDACTED]` where a line holds the value of that route's `key`."""

    def filter(self, record):
        line = record.getMessage()
        redacted = _KEY.sub(r"\1[REDACTED]", line)
        if redacted != line:
            record.msg, record.args = redacted, None
        return True


def redact_webhook_key() -> None:
    """Once per logger, however often the app starts."""
    for name in REQUEST_LOGGERS:
        logger = logging.getLogger(name)
        if not any(isinstance(found, RedactWebhookKey) for found in logger.filters):
            logger.addFilter(RedactWebhookKey())
