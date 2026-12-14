import { formatDate, timeAgo } from '@/lib/format'

/**
 * What a list cell shows for the columns `LeadsListView.vue` draws specially, from the
 * page's `parseRows` (`pages/Leads.vue`). Pure, so the rules are tested without a browser.
 */

/**
 * The SLA badge: red when failed, green when fulfilled, amber otherwise. While a first or
 * rolling response is due it shows how long until (or since) `response_by`, with the date as
 * the tooltip, and turns red once that time has passed.
 */
export function slaBadge(
  row: Record<string, unknown>,
  now: Date = new Date(),
): { value: string; tooltip: string; theme: 'red' | 'green' | 'amber' } | null {
  const status = row.sla_status ? String(row.sla_status) : ''
  if (!status) return null
  let theme: 'red' | 'green' | 'amber' =
    status === 'Failed' ? 'red' : status === 'Fulfilled' ? 'green' : 'amber'
  let value = status
  let tooltip = status
  if (status === 'First Response Due' || status === 'Rolling Response Due') {
    value = timeAgo(row.response_by)
    tooltip = formatDate(row.response_by, true)
    if (row.response_by && new Date(String(row.response_by)) < now) theme = 'red'
  }
  return { value, tooltip, theme }
}

/**
 * `modified` and `creation` (`timestampCell`): the relative time, with the exact date as the
 * tooltip; swapped when FCRM Settings' `crm_timeline_timestamp_format` is `Exact`.
 */
export function timestampCell(
  value: unknown,
  format?: string | null,
): { shown: string; tooltip: string } {
  if (!value) return { shown: '', tooltip: '' }
  const exact = formatDate(value, true)
  const relative = timeAgo(value)
  return format === 'Exact'
    ? { shown: exact, tooltip: relative }
    : { shown: relative, tooltip: exact }
}

/** The response columns of a lead or deal: `first_response_time` is a duration in seconds. */
export const RESPONSE_COLUMNS = ['first_response_time', 'first_responded_on', 'response_by']

export function responseCell(
  row: Record<string, unknown>,
  key: string,
): { shown: string; tooltip: string } {
  const dateField = key === 'response_by' ? 'response_by' : 'first_responded_on'
  const tooltip = row[dateField] ? formatDate(row[dateField], true) : ''
  const value = row[key]
  if (!value) return { shown: '', tooltip }
  return {
    shown: key === 'first_response_time' ? formatTime(Number(value)) : timeAgo(value),
    tooltip,
  }
}

/** `utils/index.js` `formatTime`: seconds as `1d 2h 3m 4s`, the larger units only when set. */
export function formatTime(seconds: number): string {
  const days = Math.floor(seconds / (3600 * 24))
  const hours = Math.floor((seconds % (3600 * 24)) / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const remaining = Math.floor(seconds % 60)
  let out = ''
  if (days > 0) out += `${days}d `
  if (hours > 0 || days > 0) out += `${hours}h `
  if (minutes > 0 || hours > 0 || days > 0) out += `${minutes}m `
  out += `${remaining}s`
  return out.trim()
}

/** `utils/index.js` `website`: the address without its scheme or `www.`. */
export function website(url: unknown): string {
  return url ? String(url).replace(/^(?:https?:\/\/)?(?:www\.)?/i, '') : ''
}

/**
 * The filter a click on a cell's value adds (`ViewControls.vue`, `applyFilter`): nothing on
 * the first column or a Datetime or Time column, the cell's value as an equality, and for
 * `_assign` the clicked user as `like`. `undefined` when the click is the row's (it opens the
 * record): an empty cell has no value to click in Vue either.
 */
export function cellFilter(
  column: { key: string; type?: string },
  value: unknown,
  index: number,
  firstKey?: string,
): { fieldname: string; operator: string; value: string } | undefined {
  if (['Datetime', 'Time'].includes(column.type ?? '') || index === 0) return undefined
  if (index === 1 && firstKey === '_liked_by') return undefined
  if (value === null || value === undefined || value === '') return undefined
  if (column.key === '_assign') return { fieldname: '_assign', operator: 'like', value: String(value) }
  return { fieldname: column.key, operator: '=', value: String(value) }
}
