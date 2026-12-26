/**
 * How the dashboard's charts write numbers, names and dates: frappe-ui's v1 chart helpers
 * (`frappe-ui/experimental/Charts/helpers.ts`, 1.0.0-rc.2), which `Dashboard.vue`'s
 * `AxisChart`, `DonutChart` and `NumberChart` use. These are not the system number format
 * (`lib/numberFormat.ts`): the charts always write `en-US`, shortened ("1.2K").
 */

/** `formatValue`: `en-US`; `shorten` is compact notation ("12.5K") with `precision` digits at most. */
export function formatValue(value: unknown, precision = 0, shorten = false): string {
  const number = value as number
  // `isNaN` coerces, as helpers.ts's does: `''` counts as 0, `undefined` as not a number.
  if (Number.isNaN(Number(number))) return String(value)
  if (shorten) {
    return new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: precision }).format(number)
  }
  const digits = precision || guessPrecision(Number(number))
  return new Intl.NumberFormat('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(number)
}

function guessPrecision(number: number): number {
  if (!number || Number.isNaN(number)) return 0
  const text = number.toString()
  const decimal = text.indexOf('.')
  if (decimal === -1) return 0
  return Math.min(text.length - decimal - 1, 2)
}

/** `formatLabel`: a series name as its legend and tooltip write it (`won_deals` → `Won Deals`). */
export function formatLabel(name: string): string {
  return String(name)
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** A `YYYY-MM-DD` (or ISO) string as a local date; null when it is not one. */
export function parseDay(value: unknown): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value ?? ''))
  if (!match) return null
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
}

/**
 * `formatDate(date, undefined, grain)` for the two grains the backend's time charts use:
 * `day` is "MMMM D, YYYY", `month` "MMMM, YYYY" (the tooltip's first line).
 */
export function formatDate(value: unknown, grain: 'day' | 'month' | string = 'day'): string {
  const date = parseDay(value)
  if (!date) return String(value ?? '')
  const month = MONTHS[date.getMonth()]
  if (grain === 'month') return `${month}, ${date.getFullYear()}`
  if (grain === 'year') return String(date.getFullYear())
  return `${month} ${date.getDate()}, ${date.getFullYear()}`
}

/** The short month ECharts' time axis writes at a month's first tick (`{MMM}`). */
export function shortMonth(date: Date): string {
  return MONTHS[date.getMonth()].slice(0, 3)
}
