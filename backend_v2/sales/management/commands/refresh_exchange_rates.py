"""`python manage.py refresh_exchange_rates`: give saved deals and organizations their rate.

Ported from the old `crm_app/management/commands/refresh_exchange_rates.py` (FINDINGS 63).
Upstream sets `exchange_rate` on every deal and organization save (`crm_deal.py:102,273-280`,
`crm_organization.py:31-41`); rows written before that rule (imported data) may hold 1 in any
currency, or nothing. This writes the rate upstream would have written: 1 in the dashboard
currency (FCRM Settings, USD when none is set) or with no currency, else the provider's rate
today, one call per currency. It writes the column alone, as upstream's `db_set`. Run it once
after an import; with `ENABLE_EXCHANGE_RATE_API` off every rate is 1, as on save. A migration
does not do this because it would call the internet during `migrate`.
"""

from django.core.management.base import BaseCommand

from accounts.roles import ADMINISTRATOR
from configuration.exchange_rate import get_exchange_rate
from configuration.models import FCRMSettings
from contacts.models import CRMOrganization
from core.exceptions import APIError
from sales.models import CRMDeal


class Command(BaseCommand):
    help = (
        "Set exchange_rate on every deal and organization from its currency and the "
        "dashboard currency, as upstream sets it on save."
    )

    def handle(self, *args, **options):
        system_currency = FCRMSettings._default_manager.values_list("currency", flat=True).first() or "USD"
        rates: dict[str, float] = {}
        failed: set[str] = set()
        for model in (CRMDeal, CRMOrganization):
            manager = model._default_manager
            currencies = set(manager.exclude(currency="").values_list("currency", flat=True).distinct())
            written = manager.filter(currency="").exclude(exchange_rate=1).update(exchange_rate=1)
            for currency in sorted(currencies):
                if currency == system_currency:
                    rate = 1
                elif currency in rates:
                    rate = rates[currency]
                elif currency in failed:
                    continue
                else:
                    try:
                        rate = rates[currency] = get_exchange_rate(currency, system_currency, user=ADMINISTRATOR)
                    except APIError as error:
                        failed.add(currency)
                        self.stderr.write(f"{currency} -> {system_currency}: {error}")
                        continue
                written += manager.filter(currency=currency).update(exchange_rate=rate)
            self.stdout.write(f"{model.DOCTYPE}: {written} row(s) written")
        if failed:
            self.stderr.write(self.style.WARNING(f"no rate for {', '.join(sorted(failed))}; those rows are unchanged"))
        self.stdout.write(self.style.SUCCESS(f"dashboard currency {system_currency}"))
