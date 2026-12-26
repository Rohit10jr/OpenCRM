import { SettingsPage } from './SettingsLayout'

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
