/**
 * Dates and times by the system's Date Format and Time Format and in the signed-in user's
 * time zone (`getFormat` and `formatDate` in Vue's `utils/index.js`, `dayjsLocal` and
 * `dayjsSystem` in frappe-ui): the pure half of every date the app shows or reads.
 *
 * - A Datetime is an instant. backend_v2 answers it in UTC with a `Z`; it is shown, and what
 *   is typed is read, as a wall clock in `zone`.
 * - A Date has no zone: `2026-12-21` is that day for everyone and is never shifted.
 * - A datetime with no zone in it (a filter's value) is a wall clock in `systemZone`, as the
 *   backend reads it.
 */

export type DateSettings = {
  /** The Date Format as a pattern: `DD/MM/YYYY`. */
  dateFormat: string
  /** The Time Format as a pattern: `HH:mm` or `HH:mm:ss`. */
  timeFormat: string
  /** The zone datetimes are shown and entered in. */
  zone: string
  /** The server's zone (`TIME_ZONE`). */
  systemZone: string
}

type BootDates = {
  sysdefaults?: Record<string, unknown>
  timezone?: { system?: string; user?: string }
}

export type Wall = {
  year: number
  /** 1 to 12. */
  month: number
  day: number
  hour: number
  minute: number
  second: number
}

export type Clock = { hour: number; minute: number; second: number }

const pad = (value: number, width = 2) => String(value).padStart(width, '0')

// ---------------------------------------------------------------------------------------------
// The settings

const formatters = new Map<string, Intl.DateTimeFormat | null>()

/** One zone's formatter, kept: making one is slow and a list asks for hundreds. Null for an unknown zone. */
function formatterFor(zone: string): Intl.DateTimeFormat | null {
  let formatter = formatters.get(zone)
  if (formatter === undefined) {
    try {
      formatter = new Intl.DateTimeFormat('en-US', {
        timeZone: zone,
        hourCycle: 'h23',
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
        hour: 'numeric',
        minute: 'numeric',
        second: 'numeric',
      })
    } catch {
      formatter = null
    }
    formatters.set(zone, formatter)
  }
  return formatter
}

const knownZone = (zone: unknown): zone is string => typeof zone === 'string' && zone !== '' && formatterFor(zone) !== null

const browserZoneName = () => Intl.DateTimeFormat().resolvedOptions().timeZone

/** `getFormat`'s token names: the stored `dd/mm/yyyy` as the pattern `DD/MM/YYYY`. */
export function datePattern(stored: unknown): string {
  if (typeof stored !== 'string' || !stored) return 'YYYY-MM-DD'
  return stored.replace('mm', 'MM').replace('yyyy', 'YYYY').replace('dd', 'DD')
}

/** The boot answer's formats and zones; the shown zone is the user's, else the system's, else the browser's. */
export function dateSettings(boot: BootDates | undefined, browserZone: string = browserZoneName()): DateSettings {
  const { system, user } = boot?.timezone ?? {}
  const timeFormat = boot?.sysdefaults?.time_format
  return {
    dateFormat: datePattern(boot?.sysdefaults?.date_format),
    timeFormat: typeof timeFormat === 'string' && timeFormat ? timeFormat : 'HH:mm:ss',
    zone: [user, system, browserZone].find(knownZone) ?? 'UTC',
    systemZone: knownZone(system) ? system : 'UTC',
  }
}

// ---------------------------------------------------------------------------------------------
// Wall clocks and instants

/** The wall clock of an instant in a zone. */
export function wallOf(instant: number, zone: string): Wall {
  const wall = { year: 0, month: 0, day: 0, hour: 0, minute: 0, second: 0 }
  const formatter = formatterFor(zone) ?? formatterFor('UTC')
  for (const part of formatter?.formatToParts(instant) ?? []) {
    if (part.type in wall) wall[part.type as keyof Wall] = Number(part.value)
  }
  return wall
}

const utcOf = (wall: Wall) =>
  Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second)

const offsetAt = (instant: number, zone: string) => utcOf(wallOf(instant, zone)) - Math.floor(instant / 1000) * 1000

const DAY = 86_400_000

/**
 * The instant a wall clock in a zone names. An hour that happens twice (the clocks go back) is
 * the first; one that does not happen (they go forward) is the same length of time after the
 * change, as clocks not yet moved would show.
 */
export function instantOf(wall: Wall, zone: string): number {
  const asUtc = utcOf(wall)
  const before = asUtc - offsetAt(asUtc - DAY, zone)
  const after = asUtc - offsetAt(asUtc + DAY, zone)
  const real = [before, after].filter((instant) => utcOf(wallOf(instant, zone)) === asUtc)
  return real.length ? Math.min(...real) : before
}

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/
const NAIVE = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/

const ZONED = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(Z|[+-]\d{2}:?\d{2})$/i

const isDay = (year: number, month: number, day: number) => {
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

/** A stored day, or '' for text that names none: a value made by hand can hold a month 13. */
export function storedDay(value: unknown): string {
  const text = String(value ?? '').slice(0, 10)
  const date = DATE_ONLY.exec(text)
  return date && isDay(+date[1], +date[2], +date[3]) ? text : ''
}

/** A stored datetime's instant; null for none or for text that is not one. */
export function readInstant(value: unknown, settings: Pick<DateSettings, 'systemZone'>): number | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.getTime()
  if (!value) return null
  const text = String(value).trim()
  const naive = NAIVE.exec(DATE_ONLY.test(text) ? `${text} 00:00:00` : text)
  if (naive) {
    const [year, month, day, hour, minute, second] = naive.slice(1).map((part) => Number(part ?? 0))
    if (!isDay(year, month, day) || hour > 23 || minute > 59 || second > 59) return null
    return instantOf({ year, month, day, hour, minute, second }, settings.systemZone)
  }
  // Only what is written in full: the browser's own reading finds a date in "Deal 12".
  const zoned = ZONED.exec(text)
  if (!zoned || !isDay(+zoned[1], +zoned[2], +zoned[3])) return null
  const instant = new Date(text.replace(' ', 'T')).getTime()
  return Number.isNaN(instant) ? null : instant
}

/** The day a value names: a Date as it is, a Datetime in the shown zone. */
function readWall(value: unknown, settings: DateSettings): Wall | null {
  const date = typeof value === 'string' && storedDay(value) === value ? DATE_ONLY.exec(value) : null
  if (date) return { year: +date[1], month: +date[2], day: +date[3], hour: 0, minute: 0, second: 0 }
  const instant = readInstant(value, settings)
  return instant === null ? null : wallOf(instant, settings.zone)
}

// ---------------------------------------------------------------------------------------------
// Showing

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December',
]

const TOKENS = /YYYY|MMMM|MMM|MM|M|DD|D|dddd|ddd|HH|H|hh|h|mm|ss|A|a/g

/** dayjs's `format` for the tokens Vue's formats use, with its English names. */
export function formatWall(wall: Wall, pattern: string): string {
  const weekday = WEEKDAYS[new Date(Date.UTC(wall.year, wall.month - 1, wall.day)).getUTCDay()]
  const hour12 = wall.hour % 12 || 12
  const parts: Record<string, string> = {
    YYYY: pad(wall.year, 4),
    MMMM: MONTHS[wall.month - 1],
    MMM: MONTHS[wall.month - 1].slice(0, 3),
    MM: pad(wall.month),
    M: String(wall.month),
    DD: pad(wall.day),
    D: String(wall.day),
    dddd: weekday,
    ddd: weekday.slice(0, 3),
    HH: pad(wall.hour),
    H: String(wall.hour),
    hh: pad(hour12),
    h: String(hour12),
    mm: pad(wall.minute),
    ss: pad(wall.second),
    A: wall.hour < 12 ? 'AM' : 'PM',
    a: wall.hour < 12 ? 'am' : 'pm',
  }
  return pattern.replace(TOKENS, (token) => parts[token])
}

/** `formatDate`'s own format, which Vue uses for exact times in tooltips. */
export const EXACT_FORMAT = 'ddd, MMM D, YYYY h:mm a'

/** `formatDate(value, format)`: a value as text; text that is not a date is shown as it is. */
export function formatDate(value: unknown, settings: DateSettings, pattern: string = EXACT_FORMAT): string {
  if (!value) return ''
  const wall = readWall(value, settings)
  return wall ? formatWall(wall, pattern) : String(value)
}

/** The system's formats joined, as `getFormat` joins them for a Datetime. */
export const datetimePattern = (settings: DateSettings) => `${settings.dateFormat} ${settings.timeFormat}`

/** A Date, Datetime or Time field's value in the system's formats. */
export function formatField(fieldtype: string, value: unknown, settings: DateSettings): string {
  if (value === null || value === undefined || value === '') return ''
  if (fieldtype === 'Time') {
    const clock = parseTime(String(value))
    return clock ? formatWall({ year: 2000, month: 1, day: 1, ...clock }, settings.timeFormat) : String(value)
  }
  if (fieldtype !== 'Datetime') return formatDate(value, settings, settings.dateFormat)
  // A day alone is its midnight in the system's zone, here as in the calendar and the time beside it.
  const instant = readInstant(value, settings)
  return instant === null ? String(value) : formatWall(wallOf(instant, settings.zone), datetimePattern(settings))
}

export const isDateField = (fieldtype: unknown): boolean =>
  fieldtype === 'Date' || fieldtype === 'Datetime' || fieldtype === 'Time'

/** `prettyDate(date)`: "in 3 hours", "just now", "2 days ago", from whole seconds. */
export function prettyDate(value: unknown, now: Date = new Date()): string {
  if (!value) return ''
  const date = value instanceof Date ? value : new Date(String(value))
  // dayjs's `diff(…, 'seconds')` drops the fraction toward zero.
  const diff = Math.trunc((now.getTime() - date.getTime()) / 1000)
  let dayDiff = diff / 86400
  if (Number.isNaN(dayDiff)) return ''

  if (dayDiff < 0) {
    const ahead = Math.abs(diff)
    if (Math.abs(dayDiff) < 1) {
      if (ahead < 60) return 'just now'
      if (ahead < 120) return 'in 1 minute'
      if (ahead < 3600) return `in ${Math.floor(ahead / 60)} minutes`
      if (ahead < 7200) return 'in 1 hour'
      if (ahead < 86400) return `in ${Math.floor(ahead / 3600)} hours`
    }
    const days = Math.abs(dayDiff)
    if (days >= 1 && days < 1.5) return 'tomorrow'
    if (days < 7) return `in ${Math.floor(days)} days`
    if (days < 31) return `in ${Math.floor(days / 7)} weeks`
    if (days < 365) return `in ${Math.floor(days / 30)} months`
    if (days < 730) return 'in 1 year'
    return `in ${Math.floor(days / 365)} years`
  }
  if (dayDiff < 1) {
    if (diff < 60) return 'just now'
    if (diff < 120) return '1 minute ago'
    if (diff < 3600) return `${Math.floor(diff / 60)} minutes ago`
    if (diff < 7200) return '1 hour ago'
    return `${Math.floor(diff / 3600)} hours ago`
  }
  dayDiff = Math.floor(dayDiff)
  if (dayDiff === 1) return 'yesterday'
  if (dayDiff < 7) return `${dayDiff} days ago`
  if (dayDiff < 14) return '1 week ago'
  if (dayDiff < 31) return `${Math.floor(dayDiff / 7)} weeks ago`
  if (dayDiff < 62) return '1 month ago'
  if (dayDiff < 365) return `${Math.floor(dayDiff / 30)} months ago`
  if (dayDiff < 730) return '1 year ago'
  return `${Math.floor(dayDiff / 365)} years ago`
}

// ---------------------------------------------------------------------------------------------
// Reading what is typed

const isoOf = (year: number, month: number, day: number) =>
  isDay(year, month, day) ? `${pad(year, 4)}-${pad(month)}-${pad(day)}` : null

/** The date at the start of a text, as `YYYY-MM-DD`, and what follows it. */
function leadingDate(text: string, dateFormat: string): { iso: string; rest: string } | null {
  const found = (match: RegExpExecArray, iso: string | null) => (iso ? { iso, rest: text.slice(match[0].length) } : null)

  const isoDate = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/.exec(text)
  if (isoDate) return found(isoDate, isoOf(+isoDate[1], +isoDate[2], +isoDate[3]))

  const numbers = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?!\d)/.exec(text)
  if (numbers) {
    // In the system's own order. With `yyyy-mm-dd` nothing says which of the two is the month.
    if (dateFormat.startsWith('YYYY')) return null
    const monthFirst = dateFormat.startsWith('M')
    const [first, second, year] = [+numbers[1], +numbers[2], +numbers[3]]
    return found(numbers, monthFirst ? isoOf(year, first, second) : isoOf(year, second, first))
  }

  const named =
    /^(?<day>\d{1,2}) (?<month>[a-z]{3,9})\.?,? (?<year>\d{4})(?!\d)/i.exec(text) ??
    /^(?<month>[a-z]{3,9})\.? (?<day>\d{1,2}),? (?<year>\d{4})(?!\d)/i.exec(text)
  if (named?.groups) {
    const { day, month, year } = named.groups
    const index = MONTHS.findIndex((name) => name.toLowerCase().startsWith(month.toLowerCase()))
    return index < 0 ? null : found(named, isoOf(+year, index + 1, +day))
  }
  return null
}

/** A typed date as `YYYY-MM-DD`: in the system's format, as ISO, or with the month's name. */
export function parseDate(text: string, settings: Pick<DateSettings, 'dateFormat'>): string | null {
  const date = leadingDate(text.trim(), settings.dateFormat)
  return date && !date.rest.trim() ? date.iso : null
}

/** A typed time, as frappe-ui's TimePicker reads it: `15:00`, `1500`, `930`, `3pm`, `3.30 pm`. */
export function parseTime(text: string): Clock | null {
  const match = /^(\d{1,2})(?:[:.]?(\d{2})(?:[:.]?(\d{2})(?:\.\d+)?)?)?\s*(am|pm|a|p)?\.?$/i.exec(text.trim())
  // Five figures in a row do not say where the hour ends.
  if (!match || /^\d{5}(?!\d)/.test(text.trim())) return null
  let hour = Number(match[1])
  const minute = Number(match[2] ?? 0)
  const second = Number(match[3] ?? 0)
  const half = match[4]?.[0].toLowerCase()
  if (half) {
    if (hour < 1 || hour > 12) return null
    hour = (hour % 12) + (half === 'p' ? 12 : 0)
  }
  return hour < 24 && minute < 60 && second < 60 ? { hour, minute, second } : null
}

/** A typed date and time as a wall clock; a date alone is its midnight. */
export function parseDateTime(text: string, settings: Pick<DateSettings, 'dateFormat'>): Wall | null {
  const date = leadingDate(text.trim(), settings.dateFormat)
  if (!date) return null
  const rest = date.rest.replace(/^[\sT,]+/, '')
  if (rest && rest === date.rest) return null
  const clock = rest ? parseTime(rest) : { hour: 0, minute: 0, second: 0 }
  return clock ? wallAt(date.iso, clock) : null
}

/** A typed range, `from to to` (frappe-ui also reads `a - b` and `a,b`), in order. */
export function parseRange(text: string, settings: Pick<DateSettings, 'dateFormat'>): [string, string] | null {
  for (const separator of [/\s+to\s+/i, /\s+-\s+/, /\s*,\s*/]) {
    const parts = text.trim().split(separator)
    if (parts.length !== 2) continue
    const [from, to] = parts.map((part) => parseDate(part, settings))
    if (from && to) return from <= to ? [from, to] : [to, from]
  }
  return null
}

// ---------------------------------------------------------------------------------------------
// Days, for the calendar

export function wallAt(iso: string, clock: Clock): Wall {
  const [year, month, day] = iso.split('-').map(Number)
  return { year, month, day, ...clock }
}

export const isoDay = (wall: Wall) => `${pad(wall.year, 4)}-${pad(wall.month)}-${pad(wall.day)}`

/** Today in the shown zone. */
export const today = (settings: DateSettings, now: number = Date.now()) => isoDay(wallOf(now, settings.zone))

const isoOfUtc = (time: number) => new Date(time).toISOString().slice(0, 10)

export function addDays(iso: string, days: number): string {
  const { year, month, day } = wallAt(iso, { hour: 0, minute: 0, second: 0 })
  return isoOfUtc(Date.UTC(year, month - 1, day + days))
}

/** The same day some months on, or that month's last. */
export function addMonths(iso: string, months: number): string {
  const { year, month, day } = wallAt(iso, { hour: 0, minute: 0, second: 0 })
  const last = new Date(Date.UTC(year, month + months, 0)).getUTCDate()
  return isoOfUtc(Date.UTC(year, month - 1 + months, Math.min(day, last)))
}

/** 0 for Sunday. */
export const weekdayOf = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay()

/** The six weeks, Sunday first, that a month's page of the calendar shows. */
export function monthDays(iso: string): string[] {
  const first = `${iso.slice(0, 7)}-01`
  const start = addDays(first, -weekdayOf(first))
  return Array.from({ length: 42 }, (_, index) => addDays(start, index))
}

/** The day a key moves to from another in the calendar; null for a key that does not move. */
export function dayForKey(iso: string, key: string, shift: boolean): string | null {
  switch (key) {
    case 'ArrowLeft':
      return addDays(iso, -1)
    case 'ArrowRight':
      return addDays(iso, 1)
    case 'ArrowUp':
      return addDays(iso, -7)
    case 'ArrowDown':
      return addDays(iso, 7)
    case 'Home':
      return addDays(iso, -weekdayOf(iso))
    case 'End':
      return addDays(iso, 6 - weekdayOf(iso))
    case 'PageUp':
      return addMonths(iso, shift ? -12 : -1)
    case 'PageDown':
      return addMonths(iso, shift ? 12 : 1)
    default:
      return null
  }
}

/** The time list's rows: every quarter of an hour, as `HH:mm`. */
export const TIME_OPTIONS = Array.from({ length: 96 }, (_, index) => `${pad(Math.floor(index / 4))}:${pad((index % 4) * 15)}`)

/** The last row of the list at or before a time: where the list opens. */
export const timeOptionAt = (clock: Clock) => clock.hour * 4 + Math.floor(clock.minute / 15)

// ---------------------------------------------------------------------------------------------
// What a control commits

/** A document's Datetime is sent in UTC; a filter's as the wall clock in the server's zone, as Vue's picker sends it. */
export type DatetimeWire = 'utc' | 'system'

export function writeInstant(instant: number, wire: DatetimeWire, settings: DateSettings): string {
  return wire === 'utc'
    ? new Date(instant).toISOString()
    : formatWall(wallOf(instant, settings.systemZone), 'YYYY-MM-DD HH:mm:ss')
}

/**
 * What a text box commits: `undefined` for nothing (the text is still the value's own, or
 * cannot be read), `null` for cleared, else the value to store.
 */
export function commitDate(text: string, value: unknown, settings: DateSettings): string | null | undefined {
  if (!text.trim()) return value ? null : undefined
  const next = parseDate(text, settings)
  return next === null || next === value ? undefined : next
}

export function commitTime(text: string, value: unknown, settings: DateSettings): string | null | undefined {
  if (!text.trim()) return value ? null : undefined
  if (text.trim() === formatField('Time', value, settings)) return undefined
  const clock = parseTime(text)
  return clock ? `${pad(clock.hour)}:${pad(clock.minute)}:${pad(clock.second)}` : undefined
}

/** A range's text; nothing until both ends are set. */
export const formatRangeText = (range: readonly [string, string], settings: DateSettings) =>
  range[0] && range[1]
    ? `${formatField('Date', range[0], settings)} to ${formatField('Date', range[1], settings)}`
    : ''

export function commitRange(
  text: string,
  value: readonly [string, string],
  settings: DateSettings,
): [string, string] | null | undefined {
  if (!text.trim()) return value[0] || value[1] ? null : undefined
  const next = parseRange(text, settings)
  return !next || (next[0] === value[0] && next[1] === value[1]) ? undefined : next
}

export function commitDateTime(
  text: string,
  value: unknown,
  settings: DateSettings,
  wire: DatetimeWire = 'utc',
): string | null | undefined {
  if (!text.trim()) return value ? null : undefined
  const wall = parseDateTime(text, settings)
  return wall ? commitWall(wall, value, settings, wire) : undefined
}

/**
 * A wall clock picked or typed. The one already shown changes nothing: seconds the format
 * hides, and which of an autumn hour's two passes was stored, stay as they are.
 */
export function commitWall(
  wall: Wall,
  value: unknown,
  settings: DateSettings,
  wire: DatetimeWire = 'utc',
): string | undefined {
  if (value && formatWall(wall, datetimePattern(settings)) === formatField('Datetime', value, settings)) return undefined
  return writeInstant(instantOf(wall, settings.zone), wire, settings)
}

/** A day picked in the calendar: with the value's own time of day, or midnight. */
export function pickDay(
  iso: string,
  value: unknown,
  settings: DateSettings,
  wire: DatetimeWire = 'utc',
): string | undefined {
  const instant = readInstant(value, settings)
  const clock = instant === null ? { hour: 0, minute: 0, second: 0 } : wallOf(instant, settings.zone)
  return commitWall(wallAt(iso, { hour: clock.hour, minute: clock.minute, second: clock.second }), value, settings, wire)
}

/** A time picked beside the calendar: on the value's own day. Nothing without one. */
export function pickTime(
  clock: Clock,
  value: unknown,
  settings: DateSettings,
  wire: DatetimeWire = 'utc',
): string | undefined {
  const instant = readInstant(value, settings)
  if (instant === null) return undefined
  return commitWall(wallAt(isoDay(wallOf(instant, settings.zone)), clock), value, settings, wire)
}
