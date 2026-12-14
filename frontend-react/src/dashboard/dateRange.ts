/**
 * The dashboard's period: `frontend/src/utils/dashboard.ts` and the presets of
 * `pages/Dashboard.vue`. A period is `"<from>,<to>"` (a preset) or `[from, to]` (a custom
 * range), each `YYYY-MM-DD`; `from_date` and `to_date` are sent as its two ends.
 */
import { parseDay } from './format'

export type DashboardPeriod = string | [string, string] | [] | null

/** The four presets, in `Dashboard.vue`'s order, and the days each goes back. */
export const PRESETS = [
  { label: 'Last 7 Days', days: 7 },
  { label: 'Last 30 Days', days: 30 },
  { label: 'Last 60 Days', days: 60 },
  { label: 'Last 90 Days', days: 90 },
] as const

/** What the page opens with. */
export const DEFAULT_PRESET = 'Last 30 Days'

function isoDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** `getLastXDays`: from `range` days before today to today, in the browser's time zone. */
export function getLastXDays(range = 30, today: Date = new Date()): string {
  const start = new Date(today)
  start.setDate(today.getDate() - range)
  return `${isoDay(start)},${isoDay(today)}`
}

/** `parseDateRange`: the two ends, `''` for a missing one. */
export function parseDateRange(range: DashboardPeriod): [string, string] {
  if (!range) return ['', '']
  const dates = Array.isArray(range) ? range : range.split(',')
  return [dates[0] || '', dates[1] || '']
}

/** `fromDate` / `toDate` as the request sends them: an end that is missing is not sent. */
export function periodParams(range: DashboardPeriod): { from_date?: string; to_date?: string } {
  const [from, to] = parseDateRange(range)
  return { ...(from ? { from_date: from } : {}), ...(to ? { to_date: to } : {}) }
}

/**
 * `formatRange`: "Dec 1", with the year when it is not this year. Vue reads the day with
 * `new Date('YYYY-MM-DD')`, which is midnight UTC and shows the day before west of UTC; this
 * reads it as the local day.
 */
export function formatRange(date: string, today: Date = new Date()): string {
  const day = parseDay(date)
  if (!day) return 'Invalid Date'
  return day.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: day.getFullYear() === today.getFullYear() ? undefined : 'numeric',
  })
}

/** `formatter`: a custom range as the dropdown's label then names it ("Nov 1 to Nov 30"). */
export function formatter(range: DashboardPeriod, today: Date = new Date()): string {
  const [from, to] = parseDateRange(range)
  return `${formatRange(from, today)} to ${formatRange(to, today)}`
}

/** frappe-ui's `orderRange`: the earlier day first. */
export function orderRange(from: string, to: string): [string, string] {
  return from && to && from > to ? [to, from] : [from, to]
}
