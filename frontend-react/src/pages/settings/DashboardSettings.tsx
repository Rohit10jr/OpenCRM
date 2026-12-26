import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { ErrorMessage, Input } from '@/components/ui/input'
import { Dialog, DialogContent, Switch } from '@/components/ui/primitives'
import { LinkCombobox } from '@/record/LinkCombobox'
import { accessKeyProvider, dashboardError, PROVIDER_OPTIONS } from './crmSettings'
import { SettingRow, SettingSelect } from './SettingRow'
import { SettingsPage } from './SettingsLayout'
import { useCrmSettingsForm } from './useCrmSettingsForm'

/**
 * `DashboardSettings.vue`: forecasting and the deal value switches, the dashboard currency
 * (set once, after a confirmation, and saved at once), the exchange rate provider and, for the
 * two providers that need one, its access key. Everything but the currency is saved by Update.
 * Nothing here calls a provider: the choice is stored, and the rates are read elsewhere.
 */
export function DashboardSettingsPage() {
  const form = useCrmSettingsForm()
  const doc = form.draft
  const [error, setError] = useState('')
  const [pendingCurrency, setPendingCurrency] = useState<string | null>(null)
  const provider = accessKeyProvider(doc?.service_provider)

  function update() {
    if (!doc) return
    const message = dashboardError(doc)
    setError(message)
    if (message) return
    form.save.mutate(form.changes, {
      onSuccess: () => toast.success('Dashboard settings updated successfully'),
    })
  }

  function setCurrency(value: string) {
    form.save.mutate(
      { ...form.changes, currency: value },
      {
        onSuccess: () => {
          toast.success(`Currency set as ${value} successfully`)
          setPendingCurrency(null)
        },
      },
    )
  }

  return (
    <SettingsPage
      title="Dashboard"
      description="Configure how your dashboard calculates, formats, and displays key metrics, including forecasting, deal values, and currency settings"
      actions={
        form.isDirty ? (
          <Button variant="solid" loading={form.save.isPending} onClick={update}>
            Update
          </Button>
        ) : null
      }
    >
      {!doc ? (
        <p className="px-2 text-base text-ink-gray-4">{form.loadError || 'Loading…'}</p>
      ) : (
        <div className="flex flex-col" data-testid="dashboard-settings">
          <SettingRow
            label="Enable Forecasting"
            description='Makes "Expected Closure Date" and "Expected Deal Value" mandatory for deal value forecasting'
            testId="setting-enable_forecasting"
          >
            <Switch
              aria-label="Enable Forecasting"
              checked={Boolean(doc.enable_forecasting)}
              onCheckedChange={(checked) => form.change({ enable_forecasting: checked })}
            />
          </SettingRow>
          <SettingRow
            label="Auto Update Expected Deal Value"
            description='Automatically update "Expected Deal Value" based on the total value of associated products in a deal'
            testId="setting-auto_update_expected_deal_value"
          >
            <Switch
              aria-label="Auto Update Expected Deal Value"
              checked={Boolean(doc.auto_update_expected_deal_value)}
              onCheckedChange={(checked) => form.change({ auto_update_expected_deal_value: checked })}
            />
          </SettingRow>
          <SettingRow
            label="Dashboard Currency"
            description="Dashboard number cards & charts will show currency in the selected format. Once set, cannot be edited."
            testId="setting-currency"
          >
            {doc.currency ? (
              <div className="text-base text-ink-gray-8" data-testid="dashboard-currency">
                {doc.currency}
              </div>
            ) : (
              <div className="w-40 rounded border border-outline-gray-2" data-testid="dashboard-currency-link">
                <LinkCombobox
                  doctype="Currency"
                  value=""
                  placeholder="Select Currency"
                  onChange={(value) => value && setPendingCurrency(value)}
                />
              </div>
            )}
          </SettingRow>
          <SettingRow
            label="Exchange Rate Provider"
            description="Configure the exchange rate provider for your CRM"
            testId="setting-service_provider"
          >
            <SettingSelect
              label="Exchange Rate Provider"
              className="w-44"
              value={doc.service_provider}
              options={PROVIDER_OPTIONS}
              placeholder="Select Provider"
              disabled={!doc.currency}
              onChange={(value) => form.change({ service_provider: value, access_key: '' })}
            />
          </SettingRow>
          {provider ? (
            <SettingRow
              label="Access Key"
              testId="setting-access_key"
              description={
                <>
                  <div>Access key for {provider.label}. Required for fetching exchange rates.</div>
                  <div>
                    You can get your access key from{' '}
                    <a
                      className="text-ink-gray-7 hover:underline"
                      href={provider.docsUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {provider.docsLabel}
                    </a>
                  </div>
                </>
              }
            >
              {/* A secret: masked, where Vue draws a text box. */}
              <Input
                type="password"
                aria-label="Access Key"
                autoComplete="off"
                className="w-44"
                placeholder="Enter Access Key"
                value={doc.access_key ?? ''}
                disabled={!doc.currency}
                onChange={(event) => form.change({ access_key: event.target.value })}
              />
            </SettingRow>
          ) : null}
          {error ? (
            <div className="px-3 pt-4">
              <ErrorMessage message={error} />
            </div>
          ) : null}
        </div>
      )}

      <Dialog open={pendingCurrency !== null} onOpenChange={(open) => !open && setPendingCurrency(null)}>
        <DialogContent title="Set Currency" data-testid="set-currency-dialog">
          <p className="text-base text-ink-gray-7">
            Are you sure you want to set the currency as {pendingCurrency}? This cannot be changed later.
          </p>
          <div className="mt-5 flex justify-end">
            <Button
              variant="solid"
              loading={form.save.isPending}
              onClick={() => pendingCurrency && setCurrency(pendingCurrency)}
            >
              Save
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </SettingsPage>
  )
}
