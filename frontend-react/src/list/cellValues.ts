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

/**
 * `utils/index.js` `formatDuration`, the short form: seconds as `1h 2m 3s`, each part only
 * when set; `0s` for nothing; blank for no value. A Duration column's cell (`getLabel`).
 */
export function formatDuration(totalSeconds: unknown): string {
  if (totalSeconds === null || totalSeconds === undefined || totalSeconds === '') return ''
  const seconds = parseInt(String(totalSeconds), 10)
  if (Number.isNaN(seconds)) return ''
  if (seconds === 0) return '0s'
  const parts = []
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = seconds % 60
  if (h) parts.push(`${h}h`)
  if (m) parts.push(`${m}m`)
  if (s) parts.push(`${s}s`)
  return parts.join(' ')
}

/** `utils/callLog.js` `statusLabelMap`: the words a call's status is shown in. */
const CALL_STATUS_LABELS: Record<string, string> = {
  Completed: 'Completed',
  Initiated: 'Initiated',
  Busy: 'Declined',
  Failed: 'Failed',
  Queued: 'Queued',
  Canceled: 'Canceled',
  Ringing: 'Ringing',
  'No Answer': 'No Answer',
  'In Progress': 'In Progress',
}

/** `utils/callLog.js` `statusColorMap`. */
const CALL_STATUS_THEMES: Record<string, string> = {
  Completed: 'green',
  Busy: 'amber',
  Failed: 'red',
  Initiated: 'gray',
  Queued: 'gray',
  Canceled: 'gray',
  Ringing: 'gray',
  'No Answer': 'red',
  'In Progress': 'blue',
}

/**
 * A call log's status badge (`getCallLogDetail`, `getCallStatusLabel`): Busy reads
 * "Declined", and an unanswered incoming call "Missed Call" (an unanswered outgoing call was
 * not missed by the user who placed it). An unknown status has no label, as in Vue.
 */
export function callStatus(status: unknown, type: unknown): { label: string; theme?: string } {
  const value = status ? String(status) : ''
  const label = value === 'No Answer' && type === 'Incoming' ? 'Missed Call' : (CALL_STATUS_LABELS[value] ?? '')
  return { label, theme: CALL_STATUS_THEMES[value] }
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/**
 * A task's due date (`TasksListView.vue`): `D MMM, hh:mm a` in the cell and
 * `ddd, MMM D, YYYY | hh:mm a` as the tooltip, dayjs's English names, local time.
 */
export function taskDueDate(value: unknown): { shown: string; tooltip: string } {
  if (!value) return { shown: '', tooltip: '' }
  const date = new Date(String(value))
  if (Number.isNaN(date.getTime())) return { shown: String(value), tooltip: String(value) }
  const hours = date.getHours()
  const pad = (n: number) => String(n).padStart(2, '0')
  const time = `${pad(hours % 12 || 12)}:${pad(date.getMinutes())} ${hours < 12 ? 'am' : 'pm'}`
  const month = MONTHS[date.getMonth()]
  return {
    shown: `${date.getDate()} ${month}, ${time}`,
    tooltip: `${WEEKDAYS[date.getDay()]}, ${month} ${date.getDate()}, ${date.getFullYear()} | ${time}`,
  }
}
