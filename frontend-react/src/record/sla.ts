/**
 * What `SLASection.vue` shows, as functions of the record and the time: the row's label, the
 * badge's text, colour and tooltip. The words and the rounding are Vue's own helpers
 * (`utils/index.js`: `prettyDate` in its long form, `formatTime`, and `formatDate`'s default
 * format `ddd, MMM D, YYYY h:mm a`), so the badge reads as Vue's does.
 */

export type SlaBadge = {
  label: 'First Response' | 'Rolling Response'
  text: string
  tooltip: string
  theme: 'red' | 'green' | 'amber'
}

const toDate = (value: unknown) => (value instanceof Date ? value : new Date(String(value)))

/** `prettyDate(date)`: "in 3 hours", "just now", "2 days ago", from whole seconds. */
export function prettyDate(value: unknown, now: Date = new Date()): string {
  if (!value) return ''
  const date = toDate(value)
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

/** `formatTime(seconds)`: "2d 3h 4m 5s", the larger units only once they are reached. */
export function formatTime(seconds: number): string {
  const days = Math.floor(seconds / (3600 * 24))
  const hours = Math.floor((seconds % (3600 * 24)) / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const rest = Math.floor(seconds % 60)
  let out = ''
  if (days > 0) out += `${days}d `
  if (hours > 0 || days > 0) out += `${hours}h `
  if (minutes > 0 || hours > 0 || days > 0) out += `${minutes}m `
  out += `${rest}s`
  return out.trim()
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** `formatDate(date)` with its default format, `ddd, MMM D, YYYY h:mm a`, in local time. */
export function formatSlaDate(value: unknown): string {
  if (!value) return ''
  const date = toDate(value)
  if (Number.isNaN(date.getTime())) return ''
  const hours = date.getHours()
  const minutes = String(date.getMinutes()).padStart(2, '0')
  return `${WEEKDAYS[date.getDay()]}, ${MONTHS[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()} ${hours % 12 || 12}:${minutes} ${hours < 12 ? 'am' : 'pm'}`
}

/** `SLASection.vue`'s `slaSection`: the first row, branch for branch. */
export function describeSla(doc: Record<string, unknown>, now: Date = new Date()): SlaBadge {
  const slaStatus = String(doc.sla_status ?? '')
  let text = slaStatus
  let tooltip = slaStatus
  let theme: SlaBadge['theme'] = slaStatus === 'Failed' ? 'red' : slaStatus === 'Fulfilled' ? 'green' : 'amber'
  const respondedOn = doc.last_responded_on || doc.first_responded_on
  const responseTime = Number(doc.last_response_time || doc.first_response_time || 0)

  if (slaStatus === 'First Response Due' || slaStatus === 'Rolling Response Due') {
    text = prettyDate(doc.response_by, now)
    if (text === 'just now') text = 'In less than a minute'
    tooltip = formatSlaDate(doc.response_by)
    if (toDate(doc.response_by) < now) {
      theme = 'red'
      if (text === 'In less than a minute') text = 'less than a minute ago'
    }
  } else if (slaStatus === 'Fulfilled' || slaStatus === 'Failed') {
    text = `${slaStatus} in ${formatTime(responseTime)}`
    tooltip = formatSlaDate(respondedOn)
  }

  const rolling =
    Boolean(doc.first_responded_on) &&
    Boolean(doc.last_responded_on) &&
    (slaStatus !== 'Fulfilled' || doc.first_responded_on !== doc.last_responded_on)

  return { label: rolling ? 'Rolling Response' : 'First Response', text, tooltip, theme }
}
