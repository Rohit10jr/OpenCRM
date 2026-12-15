/**
 * The pure parts of `Settings/Telephony/*` and `composables/telephony.js`.
 */

/** `crm.integrations.api.is_call_integration_enabled`'s answer. */
export type CallIntegrations = {
  integrations?: Record<string, boolean | null | undefined>
  default_calling_medium?: string | null
}

/** The query every call button and the Telephony page share; a settings save invalidates it. */
export const CALL_INTEGRATIONS_KEY = ['call-integration-enabled'] as const

/** `useTelephony().isEnabled`. */
export function isIntegrationEnabled(answer: unknown, name: 'twilio' | 'exotel'): boolean {
  const integrations = (answer as CallIntegrations | null | undefined)?.integrations
  return Boolean(integrations?.[name])
}

/** `TelephonySettings.vue`'s Default Medium options. */
export const MEDIUM_OPTIONS = [
  { label: '', value: '' },
  { label: 'Twilio', value: 'Twilio' },
  { label: 'Exotel', value: 'Exotel' },
] as const

export type TelephonyAgent = {
  name?: string
  user?: string
  default_medium?: string | null
  twilio_number?: string | null
  exotel_number?: string | null
  mobile_no?: string | null
  [key: string]: unknown
}

/** Vue's `isDirty` on its documents: the copy differs from what was read, compared as JSON. */
export function isDocDirty(draft: unknown, saved: unknown): boolean {
  if (!draft || !saved) return false
  return JSON.stringify(draft) !== JSON.stringify(saved)
}

/** frappe-ui's `getChangedFields`: the keys whose value differs, without `doctype` and `name`. */
export function docChanges(draft: Record<string, unknown> | null, saved: Record<string, unknown> | null) {
  const changes: Record<string, unknown> = {}
  if (!draft) return changes
  for (const key of Object.keys(draft)) {
    if (JSON.stringify(draft[key]) !== JSON.stringify(saved?.[key])) changes[key] = draft[key]
  }
  delete changes.doctype
  delete changes.name
  return changes
}

/** `TwilioSettings.vue`'s `twilioApps`: none without an account SID, else the comma list. */
export function twilioApps(doc: { account_sid?: unknown; twilio_apps?: unknown } | null | undefined): string[] {
  if (!doc?.account_sid) return []
  const list = String(doc.twilio_apps ?? '')
  return list ? list.split(',') : []
}
