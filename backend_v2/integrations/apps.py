from django.apps import AppConfig


class IntegrationsConfig(AppConfig):
    name = "integrations"

    def ready(self):
        from .request_log import redact_webhook_key

        redact_webhook_key()
