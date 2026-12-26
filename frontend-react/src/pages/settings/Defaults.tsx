import { toast } from 'sonner'
import { errorMessages } from '@/api/client'
import { Button } from '@/components/ui/button'
import { useDoctypeFields } from '@/list/useFieldOptions'
import { LinkCombobox } from '@/record/LinkCombobox'
import { metaSelectOptions } from './account'
import { SettingRow, SettingSelect } from './SettingRow'
import { SettingsPage } from './SettingsLayout'
import { useDocForm } from './useDocForm'

const DOCTYPE = 'System Settings'

type SystemSettingsDoc = {
  currency?: string
  currency_precision?: string
  number_format?: string
  float_precision?: string
  date_format?: string
  time_format?: string
  [key: string]: unknown
}

/** `DefaultsSettings.vue`'s selects: field, label, what it does, width. */
const SELECTS = [
  ['currency_precision', 'Currency Precision', 'Number of decimal places used for all currency values', 'w-16'],
  ['number_format', 'Number Format', 'Controls how numbers are displayed (e.g., commas, decimal separators)', 'w-36'],
  ['float_precision', 'Float Precision', 'Number of decimal places for non-currency numeric fields', 'w-16'],
  ['date_format', 'Date Format', 'Display format for dates across the system', 'w-36'],
  ['time_format', 'Time Format', 'Select whether to display time with or without seconds', 'w-32'],
] as const

/**
 * `DefaultsSettings.vue`: `System Settings`, which only a System Manager's list shows (and
 * only a System Manager or Administrator may read or write). The currency, and five selects
 * whose options are the doctype meta's (`getMeta('System Settings')`). Update sends what
 * changed. As in Vue, nothing else reloads: the app's number and date formats come from the
 * boot values, read when the page loads, so a change shows from the next load.
 */
export function DefaultsSettingsPage() {
  const form = useDocForm<SystemSettingsDoc>(DOCTYPE, DOCTYPE)
  const fields = useDoctypeFields(DOCTYPE)
  const doc = form.draft

  function update() {
    form.save.mutate(form.changes, {
      onSuccess: () => toast.success('Settings updated successfully'),
      onError: (error) => toast.error(errorMessages(error)[0] || 'Failed to save settings'),
    })
  }

  const select = ([fieldname, label, description, width]: (typeof SELECTS)[number]) => (
    <SettingRow key={fieldname} label={label} description={description} className="border-b-0" testId={`setting-${fieldname}`}>
      <SettingSelect
        label={label}
        className={width}
        value={doc?.[fieldname] ?? ''}
        options={metaSelectOptions(fields, fieldname)}
        onChange={(value) => form.change({ [fieldname]: value })}
      />
    </SettingRow>
  )
  const divider = (key: string) => <div key={key} className="mx-2 h-px border-t border-outline-gray-1" />

  return (
    <SettingsPage
      title="System Defaults"
      description="Configure default settings for your CRM system, including default currency, date formats, and other system-wide preferences to ensure consistency across your system."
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
        <div className="flex flex-col" data-testid="defaults-settings">
          <SettingRow
            label="Currency"
            description="Defines the default currency for all records, can be overridden at the field level"
            className="border-b-0"
            testId="setting-currency"
          >
            <div className="w-24 rounded border border-outline-gray-2">
              <LinkCombobox
                doctype="Currency"
                value={doc.currency ?? ''}
                onChange={(value) => form.change({ currency: value ?? '' })}
              />
            </div>
          </SettingRow>
          {select(SELECTS[0])}
          {divider('after-currency')}
          {select(SELECTS[1])}
          {select(SELECTS[2])}
          {divider('after-numbers')}
          {select(SELECTS[3])}
          {select(SELECTS[4])}
        </div>
      )}
    </SettingsPage>
  )
}
