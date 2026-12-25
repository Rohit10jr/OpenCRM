// By path: the browser script's `records-deal` group imports this file with node alone.
import { formatDate, prettyDate, type DateSettings } from '../lib/dates.ts'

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

/** `SLASection.vue`'s `slaSection`: the first row, branch for branch. */
export function describeSla(doc: Record<string, unknown>, dates: DateSettings, now: Date = new Date()): SlaBadge {
  const slaStatus = String(doc.sla_status ?? '')
  let text = slaStatus
  let tooltip = slaStatus
  let theme: SlaBadge['theme'] = slaStatus === 'Failed' ? 'red' : slaStatus === 'Fulfilled' ? 'green' : 'amber'
  const respondedOn = doc.last_responded_on || doc.first_responded_on
  const responseTime = Number(doc.last_response_time || doc.first_response_time || 0)

  if (slaStatus === 'First Response Due' || slaStatus === 'Rolling Response Due') {
    text = prettyDate(doc.response_by, now)
    if (text === 'just now') text = 'In less than a minute'
    tooltip = formatDate(doc.response_by, dates)
    if (new Date(String(doc.response_by)) < now) {
      theme = 'red'
      if (text === 'In less than a minute') text = 'less than a minute ago'
    }
  } else if (slaStatus === 'Fulfilled' || slaStatus === 'Failed') {
    text = `${slaStatus} in ${formatTime(responseTime)}`
    tooltip = formatDate(respondedOn, dates)
  }

  const rolling =
    Boolean(doc.first_responded_on) &&
    Boolean(doc.last_responded_on) &&
    (slaStatus !== 'Fulfilled' || doc.first_responded_on !== doc.last_responded_on)

  return { label: rolling ? 'Rolling Response' : 'First Response', text, tooltip, theme }
}
