import { MissingEndpoint } from '@/components/MissingEndpoint'
import { SettingsField } from './SettingsField'
import { SettingsPage } from './SettingsLayout'
import { useSettingsDoc } from './useSettingsDoc'

export function BrandSettingsPage() {
  const { doc, setField, isPending } = useSettingsDoc<Record<string, unknown>>('FCRM Settings')

  return (
    <SettingsPage title="Brand" description="What this workspace is called and how it looks.">
      {isPending ? null : (
        <>
          <SettingsField
            label="Workspace name"
            placeholder="Frappe CRM"
            value={doc?.brand_name}
            onCommit={(value) => setField('brand_name', value)}
          />
          <MissingEndpoint
            className="mt-4"
            what="Uploading a logo or favicon"
            path="upload_file"
          />
          <SettingsField
            label="Logo URL"
            hint="Paste a URL until uploads are served."
            type="url"
            value={doc?.brand_logo}
            onCommit={(value) => setField('brand_logo', value)}
          />
          <SettingsField
            label="Favicon URL"
            type="url"
            value={doc?.favicon}
            onCommit={(value) => setField('favicon', value)}
          />
        </>
      )}
    </SettingsPage>
  )
}

/**
 * `DefaultsSettings.vue` (System Settings) and `PreferencesSettings.vue` (the user's own
 * language and time zone): their content is the next milestone's (`react/settings-2`). Until
 * then each shows Vue's title and description only; the FCRM Settings fields these pages used
 * to hold are on General and Dashboard, where Vue has them.
 */
export function DefaultsSettingsPage() {
  return (
    <SettingsPage
      title="System Defaults"
      description="Configure default settings for your CRM system, including default currency, date formats, and other system-wide preferences to ensure consistency across your system."
    >
      {null}
    </SettingsPage>
  )
}

export function PreferencesSettingsPage() {
  return (
    <SettingsPage
      title="Preferences"
      description="Choose how you want to use the application by setting your preferences."
    >
      {null}
    </SettingsPage>
  )
}
