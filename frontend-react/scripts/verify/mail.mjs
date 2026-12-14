/**
 * Reading the links backend_v2 emails out of a mail log. Pure, so `mail.test.mjs` covers it.
 *
 * A mail log is text in which each email is written whole and followed by a line of 79
 * dashes: what Django's console mail backend prints (`django/core/mail/backends/console.py`),
 * so the backend_v2 or Celery log when backend_v2 sends through it, and what the script's own
 * mail catcher writes (`mail-catcher.mjs`). Other lines between emails (the server's request
 * log) are ignored.
 */

export const MAIL_SEPARATOR = '-'.repeat(79)

/** The two pages the emails link to (`accounts/password_reset.py`, `accounts/tasks.py`). */
const LINK = /(?:https?:\/\/[^\s/"'<>]+)?\/crm\/(update-password|accept-invitation)\?key=[A-Za-z0-9_-]+/g

/** The emails in `text`, oldest first, each with its `To` header and its body text. */
export function splitEmails(text) {
  return text
    .split(/\r?\n-{79}\r?\n?/)
    .map((chunk) => {
      const to = /^To: *(.*)$/im.exec(chunk)
      return to ? { to: to[1].trim(), text: chunk } : null
    })
    .filter(Boolean)
}

/**
 * The newest link to `page` (`update-password` or `accept-invitation`) in an email to
 * `recipient`, or null. Addresses compare without case, as backend_v2 stores them lowercased.
 */
export function newestEmailedLink(text, { recipient, page }) {
  const wanted = recipient.toLowerCase()
  let found = null
  for (const email of splitEmails(text)) {
    const addresses = email.to.toLowerCase().split(',').map((a) => a.replace(/.*</, '').replace(/>.*/, '').trim())
    if (!addresses.includes(wanted)) continue
    for (const match of email.text.matchAll(LINK)) {
      if (match[1] === page) found = match[0]
    }
  }
  return found
}

/**
 * The emailed link moved onto the app under test: the same path and query on `base`, since
 * backend_v2's `FRONTEND_ORIGIN` need not be the address the script drives.
 */
export function onBase(link, base) {
  const url = new URL(link, base)
  return new URL(`${url.pathname}${url.search}`, base).href
}

/** The envelope's recipients, which the catcher writes before each message (Bcc is only there). */
export const ENVELOPE_HEADER = 'X-Verify-Envelope-To'

/**
 * One email of a mail log, read as MIME: its headers (lower-cased names, folded lines joined),
 * and its leaf parts with their type, file name and decoded text. Enough for the messages
 * backend_v2 builds (`activities/mail.py`): multipart/alternative inside an optional
 * multipart/mixed, each part 7bit, 8bit, quoted-printable or base64.
 */
export function parseEmail(raw) {
  const { headers, body } = splitHead(raw)
  return { headers, parts: leaves(headers, body) }
}

/** The emails of a mail log, parsed, oldest first. */
export function emailsInLog(text) {
  return text
    .split(/\r?\n-{79}\r?\n?/)
    .filter((chunk) => /^To: /im.test(chunk) || new RegExp(`^${ENVELOPE_HEADER}: `, 'im').test(chunk))
    .map((chunk) => parseEmail(chunk.replace(/^\s*\n/, '')))
}

/** The addresses of a header (`Name <a@x>, b@y`), bare and lower-cased. */
export function addressesOf(value) {
  return String(value ?? '')
    .split(',')
    .map((entry) => entry.replace(/.*</, '').replace(/>.*/, '').trim().toLowerCase())
    .filter(Boolean)
}

function splitHead(raw) {
  const text = raw.replace(/\r\n/g, '\n')
  const end = text.indexOf('\n\n')
  const head = end === -1 ? text : text.slice(0, end)
  const body = end === -1 ? '' : text.slice(end + 2)
  const headers = {}
  for (const line of head.replace(/\n[ \t]+/g, ' ').split('\n')) {
    const match = /^([A-Za-z0-9-]+):\s*(.*)$/.exec(line)
    if (match) headers[match[1].toLowerCase()] = match[2].trim()
  }
  return { headers, body }
}

function param(value, name) {
  const match = new RegExp(`${name}="?([^";]+)"?`, 'i').exec(value ?? '')
  return match ? match[1] : null
}

function leaves(headers, body) {
  const type = headers['content-type'] ?? 'text/plain'
  const boundary = param(type, 'boundary')
  if (/^multipart\//i.test(type) && boundary) {
    const sections = body.split(`--${boundary}`).slice(1)
    const parts = []
    for (const section of sections) {
      if (section.startsWith('--')) break
      const inner = splitHead(section.replace(/^\n/, ''))
      parts.push(...leaves(inner.headers, inner.body))
    }
    return parts
  }
  const encoding = (headers['content-transfer-encoding'] ?? '').toLowerCase()
  let text = body.replace(/\n$/, '')
  if (encoding === 'base64') text = Buffer.from(text.replace(/\s+/g, ''), 'base64').toString('utf8')
  else if (encoding === 'quoted-printable') {
    text = Buffer.from(
      text.replace(/=\n/g, '').replace(/=([0-9A-F]{2})/gi, (_m, hex) => String.fromCharCode(parseInt(hex, 16))),
      'latin1',
    ).toString('utf8')
  }
  return [
    {
      type: type.split(';')[0].trim().toLowerCase(),
      filename: param(headers['content-disposition'], 'filename'),
      text,
    },
  ]
}
