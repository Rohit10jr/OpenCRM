/**
 * `FCRM Settings` as its four Vue screens read it (`GeneralSettings.vue`,
 * `DashboardSettings.vue`, `BrandSettings.vue`, `HomeActions.vue`): the values each select
 * accepts, which fields a save sends, and the Dashboard's checks before it saves.
 */
import type { DropdownItem } from '@/components/layout/shell'

export type CrmSettingsDoc = {
  name?: string
  modified?: string
  brand_name?: string
  brand_logo?: string
  favicon?: string
  enable_forecasting?: boolean
  auto_update_expected_deal_value?: boolean
  currency?: string
  service_provider?: string
  access_key?: string
  update_timestamp_on_new_communication?: boolean
  auto_mark_replied_on_response?: boolean
  auto_reopen_on_new_communication?: boolean
  crm_timeline_timestamp_format?: string
  crm_timeline_sort_order?: string
  dropdown_items?: (DropdownItem & { name: string; [key: string]: unknown })[]
  [key: string]: unknown
}

/** `GeneralSettings.vue`'s options; the values are `configuration/models.py`'s choices. */
export const TIMESTAMP_FORMAT_OPTIONS = [
  { label: 'Relative', value: 'Relative' },
  { label: 'Exact', value: 'Exact' },
] as const

export const SORT_ORDER_OPTIONS = [
  { label: 'Oldest First', value: 'Oldest First' },
  { label: 'Newest First', value: 'Newest First' },
] as const

/** `DashboardSettings.vue`'s providers; the values are `SERVICE_PROVIDERS`. */
export const PROVIDER_OPTIONS = [
  { label: 'Frankfurter', value: 'frankfurter.app' },
  { label: 'Fawaz Ahmed Exchange API', value: 'fawazahmed-exchange-api' },
  { label: 'Exchangerate Host', value: 'exchangerate.host' },
  { label: 'Exchangerate API', value: 'exchangerate-api' },
] as const

const PROVIDER_META: Record<string, { label: string; docsUrl: string; docsLabel: string }> = {
  'exchangerate.host': {
    label: 'Exchangerate Host',
    docsUrl: 'https://exchangerate.host/#/docs/access_key',
    docsLabel: 'exchangerate.host',
  },
  'exchangerate-api': {
    label: 'Exchangerate API',
    docsUrl: 'https://www.exchangerate-api.com',
    docsLabel: 'exchangerate-api.com',
  },
}

/** The provider's label and where its key is got, when the provider needs a key. */
export function accessKeyProvider(provider: string | undefined) {
  return provider ? PROVIDER_META[provider] : undefined
}

/**
 * `updateSettings`' `validate`: a currency first, then the chosen provider's key. '' when the
 * save may go.
 */
export function dashboardError(doc: CrmSettingsDoc): string {
  if (!doc.currency) return 'Please select a currency before saving.'
  const provider = accessKeyProvider(doc.service_provider)
  if (provider && !doc.access_key) return `Please enter the ${provider.label} access key.`
  return ''
}

/**
 * frappe-ui's `getChangedFields`: each field whose value differs from the saved document, as a
 * save sends them (`set_value` with an object of fields, one PATCH). A child table is compared
 * whole and sent whole.
 */
export function changedFields(
  draft: CrmSettingsDoc | null | undefined,
  saved: CrmSettingsDoc | null | undefined,
): Partial<CrmSettingsDoc> {
  if (!draft || !saved) return {}
  const changes: Partial<CrmSettingsDoc> = {}
  for (const key of Object.keys(draft)) {
    if (JSON.stringify(draft[key]) !== JSON.stringify(saved[key])) changes[key] = draft[key]
  }
  return changes
}
