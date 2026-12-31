import { useQuery } from '@tanstack/react-query'
import { ChevronDown } from 'lucide-react'
import { toast } from 'sonner'
import { callGet } from '@/api/client'
import { useSession } from '@/auth/session'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/primitives'
import { FieldPicker } from '@/list/FieldPicker'
import { LinkCombobox } from '@/record/LinkCombobox'
import { showRefusal } from '@/permissions/showRefusal'
import { preferencesNeedReload, type UserDoc } from './account'
import { SettingsPage } from './SettingsLayout'
import { useDocForm } from './useDocForm'
import { useSaveShortcut } from './useSaveShortcut'

/**
 * `PreferencesSettings.vue` without its Appearance section (React has no dark theme,
 * VUE_DIVERGENCES.md): "Language & Time", the user's own `language` (a Language link) and
 * `time_zone` (`get_timezones`' list). Save, shown with "Not Saved" while something changed,
 * sends what changed and reloads the page when the language or time zone did, as Vue does.
 * The language is stored; no text changes with it (translations are not built, PLAN.md §5).
 */
export function PreferencesSettingsPage() {
  const { user } = useSession()
  const form = useDocForm<UserDoc>('User', user ?? undefined)
  const doc = form.draft
  const timeZones = useQuery({
    queryKey: ['timezones'],
    queryFn: () => callGet<{ timezones: string[] }>('frappe.core.doctype.user.user.get_timezones'),
    staleTime: Infinity,
  })
  const zoneOptions = (timeZones.data?.timezones ?? []).map((zone) => ({ label: zone, value: zone }))

  function save() {
    if (form.save.isPending) return
    const reload = preferencesNeedReload(form.draft, form.saved)
    form.save.mutate(form.changes, {
      onSuccess: () => {
        toast.success('Preferences updated successfully')
        if (reload) window.location.reload()
      },
      onError: (error) => showRefusal(error, 'Could not save'),
    })
  }

  useSaveShortcut(form.isDirty, save)

  return (
    <SettingsPage
      className="px-4 md:px-8"
      title="Preferences"
      description="Choose how you want to use the application by setting your preferences."
    >
      {!doc ? (
        <p className="text-sm text-ink-gray-4">{form.loadError || 'Loading…'}</p>
      ) : (
        <div data-testid="preferences-settings">
          <div className="flex items-center justify-between gap-2">
            <div className="flex h-7 items-center gap-2">
              <div className="text-sm font-semibold text-ink-gray-9">Language & Time</div>
              {form.isDirty ? <Badge theme="amber" label="Not Saved" /> : null}
            </div>
            {form.isDirty ? (
              <Button loading={form.save.isPending} onClick={save}>
                Save
              </Button>
            ) : null}
          </div>
          <div className="mt-6 flex items-center justify-between gap-4" data-testid="preference-language">
            <div className="flex min-w-0 flex-col gap-1">
              <span className="text-sm font-medium text-ink-gray-8">Language</span>
              <span className="text-[13px] text-ink-gray-6">Change language of the application.</span>
            </div>
            <div className="w-40 shrink-0 rounded border border-outline-gray-2">
              <LinkCombobox
                doctype="Language"
                value={doc.language ?? ''}
                onChange={(value) => form.change({ language: value ?? '' })}
              />
            </div>
          </div>
          <div className="mt-6 flex items-center justify-between gap-4" data-testid="preference-time_zone">
            <div className="flex min-w-0 flex-col gap-1">
              <span className="text-sm font-medium text-ink-gray-8">Timezone</span>
              <span className="text-[13px] text-ink-gray-6">Change timezone of the application.</span>
            </div>
            <FieldPicker
              align="end"
              options={zoneOptions}
              emptyText="No results"
              onSelect={(option) => form.change({ time_zone: option.value })}
              trigger={
                <button
                  type="button"
                  aria-label="Timezone"
                  className="flex h-8 w-40 shrink-0 items-center gap-1 rounded border border-outline-gray-2 bg-surface-white px-2 text-left text-sm text-ink-gray-8 hover:border-outline-gray-3"
                >
                  <span className="flex-1 truncate">{doc.time_zone || ''}</span>
                  <ChevronDown className="size-3.5 shrink-0 text-ink-gray-4" />
                </button>
              }
            />
          </div>
        </div>
      )}
    </SettingsPage>
  )
}
