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
