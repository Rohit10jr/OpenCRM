/**
 * A Duration field as `Controls/DurationInput.vue` shows and reads it: seconds stored, shown as
 * `1h 30m 45s` (`formatDuration` in `utils/index.js`), typed as units in any order, as
 * `h:m:s`, `m:s` or `:s`, or as a bare number of seconds.
 */

/**
 * `formatDuration(totalSeconds, longForm)`: `''` for nothing, `0s` for zero, else the non-zero
 * units; with `longForm`, `0 seconds` and `1 hour 30 minutes` (the SLA screens' form).
 */
export function formatDuration(totalSeconds: unknown, longForm = false): string {
  if (totalSeconds === null || totalSeconds === undefined || totalSeconds === '') return ''
  const s = Number.parseInt(String(totalSeconds), 10)
  if (Number.isNaN(s)) return ''
  if (s === 0) return longForm ? '0 seconds' : '0s'
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  const parts = []
  if (longForm) {
    if (h) parts.push(h === 1 ? '1 hour' : `${h} hours`)
    if (m) parts.push(m === 1 ? '1 minute' : `${m} minutes`)
    if (sec) parts.push(sec === 1 ? '1 second' : `${sec} seconds`)
    return parts.join(' ')
  }
  if (h) parts.push(`${h}h`)
  if (m) parts.push(`${m}m`)
  if (sec) parts.push(`${sec}s`)
  return parts.join(' ')
}

/** `parseDuration`: the seconds typed, or `null` when the text is not a duration. */
export function parseDuration(text: string): number | null {
  const input = text.trim().toLowerCase()
  if (!input) return null

  const colon = /^(\d+):(\d+):(\d+)$|^(\d+):(\d+)$|^:(\d+)$/.exec(input)
  if (colon) {
    if (colon[1] !== undefined) return Number(colon[1]) * 3600 + Number(colon[2]) * 60 + Number(colon[3])
    if (colon[4] !== undefined) return Number(colon[4]) * 60 + Number(colon[5])
    return Number(colon[6])
  }

  if (/^\d+$/.test(input)) return Number(input)

  const tokenRe = /(\d+)\s*(hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)/g
  const tokens: { value: number; unit: string }[] = []
  let lastEnd = 0
  let match: RegExpExecArray | null
  while ((match = tokenRe.exec(input)) !== null) {
    if (input.slice(lastEnd, match.index).trim() !== '') return null
    tokens.push({ value: Number(match[1]), unit: match[2][0] })
    lastEnd = match.index + match[0].length
  }
  if (input.slice(lastEnd).trim() !== '' || tokens.length === 0) return null
  const seen = new Set<string>()
  for (const token of tokens) {
    if (seen.has(token.unit)) return null
    seen.add(token.unit)
  }
  return tokens.reduce(
    (total, { value, unit }) => total + (unit === 'h' ? value * 3600 : unit === 'm' ? value * 60 : value),
    0,
  )
}

/** The words under the field when the text is not a duration (`DurationInput.vue`, short form). */
export const DURATION_ERROR = 'Invalid format. Try: 1h 30m 45s, 1:30:45, 90s'
/** The same with `longForm`. */
export const DURATION_ERROR_LONG = 'Invalid format. Try: 1 hour 30 minutes, 2 hours, 45 seconds, 1:30:45, 90s'

/**
 * `DurationInput.vue`'s `commit()` on leaving the box: an empty box clears the field (`null`);
 * text that is not a duration shows `DURATION_ERROR` and changes nothing (`seconds` absent);
 * else the seconds. Focusing or typing in the box again clears the message (`handleFocus`,
 * `handleInput`).
 */
export function durationCommit(text: string, longForm = false): { problem: string; seconds?: number | null } {
  if (!text.trim()) return { problem: '', seconds: null }
  const seconds = parseDuration(text)
  return seconds === null ? { problem: longForm ? DURATION_ERROR_LONG : DURATION_ERROR } : { problem: '', seconds }
}
