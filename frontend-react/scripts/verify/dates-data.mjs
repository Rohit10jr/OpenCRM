/**
 * Dates as a group expects them, worked out here and not by the app's own module: the instant
 * a wall clock names in a time zone, and the signed-in user's zone as the boot route gives it.
 */

/** `text` is `YYYY-MM-DD HH:mm`. For wall clocks away from a clock change. */
export function instantIn(zone, text) {
  const asUtc = Date.parse(`${text.replace(' ', 'T')}:00Z`)
  const shown = new Intl.DateTimeFormat('sv-SE', { timeZone: zone, dateStyle: 'short', timeStyle: 'medium' }).format(asUtc)
  return asUtc - (Date.parse(`${shown.replace(' ', 'T')}Z`) - asUtc)
}

export async function bootDates(session) {
  const boot = await session.request('POST', '/api/v1/boot/', {})
  return { ...boot.timezone, dateFormat: boot.sysdefaults.date_format, timeFormat: boot.sysdefaults.time_format }
}
