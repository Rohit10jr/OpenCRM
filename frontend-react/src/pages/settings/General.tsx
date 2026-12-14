import { toast } from 'sonner'
import { Switch } from '@/components/ui/primitives'
import { SORT_ORDER_OPTIONS, TIMESTAMP_FORMAT_OPTIONS, type CrmSettingsDoc } from './crmSettings'
import { SettingRow, SettingSelect } from './SettingRow'
import { SettingsPage } from './SettingsLayout'
import { useCrmSettingsForm } from './useCrmSettingsForm'

type SwitchField =
  | 'update_timestamp_on_new_communication'
  | 'auto_mark_replied_on_response'
  | 'auto_reopen_on_new_communication'

const SWITCHES: { field: SwitchField; label: string; description: string }[] = [
  {
    field: 'update_timestamp_on_new_communication',
    label: 'Update timestamp on new communication',
    description:
      'Update the modified timestamp on new email communication & comments for leads & deals',
  },
  {
    field: 'auto_mark_replied_on_response',
    label: 'Mark lead/deal as replied on response',
    description:
      'Automatically sets communication status to “Replied” for the lead or deal when a response is received. Applies only when SLA is enabled',
  },
  {
    field: 'auto_reopen_on_new_communication',
    label: 'Reopen lead/deal on new communication',
    description:
      'Automatically sets communication status to “Open” for the lead or deal when a new communication is created. Applies only when SLA is enabled',
  },
]

/**
 * `GeneralSettings.vue`: three switches and two selects of `FCRM Settings`, each saved the
 * moment it changes, with Vue's toasts.
 */
export function GeneralSettingsPage() {
  const form = useCrmSettingsForm()
  const doc = form.draft

  function saveField(fields: Partial<CrmSettingsDoc>, success: string) {
    form.change(fields)
    form.save.mutate(fields, {
      onSuccess: () => toast.success(success),
      // The switch or select goes back to the saved value; the hook shows the refusal.
      onError: () => form.reset(),
    })
  }

  return (
    <SettingsPage title="General Settings" description="Configure general settings for your application">
      {!doc ? (
        <p className="px-2 text-base text-ink-gray-4">{form.loadError || 'Loading…'}</p>
      ) : (
        <div className="flex flex-col" data-testid="general-settings">
          {SWITCHES.map(({ field, label, description }) => (
            <SettingRow key={field} label={label} description={description} testId={`setting-${field}`}>
              <Switch
                aria-label={label}
                checked={Boolean(doc[field])}
                onCheckedChange={(checked) =>
                  saveField(
                    { [field]: checked },
                    checked ? 'Setting enabled successfully' : 'Setting disabled successfully',
                  )
                }
              />
            </SettingRow>
          ))}
          <SettingRow
            label="Timeline timestamp format"
            description="Show timestamps in the activity timeline as relative time (5 mins ago) or an exact date & time"
            testId="setting-crm_timeline_timestamp_format"
          >
            <SettingSelect
              label="Timeline timestamp format"
              className="w-40"
              value={doc.crm_timeline_timestamp_format}
              options={TIMESTAMP_FORMAT_OPTIONS}
              placeholder="Relative"
              onChange={(value) =>
                saveField({ crm_timeline_timestamp_format: value }, 'Setting updated successfully')
              }
            />
          </SettingRow>
          <SettingRow
            label="Timeline sort order"
            description="Order of activities, emails, comments and calls in the timeline"
            testId="setting-crm_timeline_sort_order"
          >
            <SettingSelect
              label="Timeline sort order"
              className="w-40"
              value={doc.crm_timeline_sort_order}
              options={SORT_ORDER_OPTIONS}
              placeholder="Oldest First"
              onChange={(value) => saveField({ crm_timeline_sort_order: value }, 'Setting updated successfully')}
            />
          </SettingRow>
        </div>
      )}
    </SettingsPage>
  )
}
