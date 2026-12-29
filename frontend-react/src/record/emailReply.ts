/**
 * The composer's pure rules (`CommunicationArea.vue`, `EmailEditor.vue`, `EmailArea.vue`,
 * `MultiSelectEmailInput.vue`, `utils/index.js`), apart from the components so they are tested.
 */

/** One email of the thread, as `<resource>/<name>/activities/` gives its `data`. */
export type EmailData = {
  subject?: string | null
  content?: string | null
  sender?: string | null
  sender_full_name?: string | null
  recipients?: string | null
  cc?: string | null
  bcc?: string | null
  attachments?: { name?: string; file_name?: string; file_url?: string }[]
  delivery_status?: string | null
}

/** `validateEmail` in `utils/index.js`, the same expression. */
export function validateEmail(email: string): boolean {
  return /^(([^<>()[\]\\.,;:\s@"]+(\.[^<>()[\]\\.,;:\s@"]+)*)|(".+"))@((\[[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}])|(([a-zA-Z\-0-9]+\.)+[a-zA-Z]{2,}))$/.test(
    email,
  )
}

/**
 * A stored address list as entries. Vue splits on commas and keeps an empty entry, so a reply-all
 * to an email with no Cc showed an empty chip; the empty ones are left out here.
 */
export function splitAddresses(value: string | null | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
}

/** `CommunicationArea.vue`'s `subject`: the lead's name, else the organization, and the record's name. */
export function defaultSubject(doc: Record<string, unknown>, name: string): string {
  const prefix = doc.lead_name ? String(doc.lead_name) : doc.organization ? String(doc.organization) : ''
  return `${prefix} (#${name})`
}

/** `setSignature`: the saved signature, its line breaks as `<br>`, before what the editor holds. */
export function withSignature(signature: string, content: string): string {
  const html = content.startsWith('<p></p>') ? content.slice(7) : content
  return signature.replace(/\n/g, '<br>') + html
}

export type ReplyDraft = {
  to: string[]
  cc: string[]
  bcc: string[]
  showCc: boolean
  showBcc: boolean
  subject: string
  /** The quote, after an empty line to write in and the marker the thread folds at. */
  content: string
}

/**
 * `EmailArea.vue`'s `reply`: To the sender; `Re: ` before the subject unless it is there; on
 * reply-all, Cc the original Cc and its other recipients, and Bcc the original Bcc; the message
 * quoted. `quote` is the message already through
 * `sanitizeRichText`.
 */
export function replyDraft(email: EmailData, replyAll: boolean, quote: string): ReplyDraft {
  const subject = String(email.subject ?? '')
  const draft: ReplyDraft = {
    to: email.sender ? [email.sender] : [],
    cc: [],
    bcc: [],
    showCc: false,
    showBcc: false,
    subject: subject.startsWith('Re:') ? subject : `Re: ${subject}`,
    content: `<p></p><p class="reply-to-content"></p><blockquote>${quote}</blockquote>`,
  }
  if (replyAll) {
    const recipients = splitAddresses(email.recipients)
    const cc = splitAddresses(email.cc)
    draft.cc = cc.length ? [...cc, ...recipients.filter((entry) => !cc.includes(entry))] : recipients
    draft.bcc = splitAddresses(email.bcc)
    draft.showCc = true
    draft.showBcc = Boolean(email.bcc)
  }
  return draft
}

/** `EmailArea.vue`'s `status`: the delivery status's badge colour. */
export function deliveryStatus(status: string | null | undefined): { label: string; color: string } | null {
  if (!status) return null
  let color = 'red'
  if (['Sent', 'Clicked'].includes(status)) color = 'green'
  else if (['Sending', 'Scheduled'].includes(status)) color = 'amber'
  else if (['Opened', 'Read'].includes(status)) color = 'blue'
  return { label: status, color }
}

/**
 * `MultiSelectEmailInput.vue`'s `addValue`: each comma-separated entry added when it is new and
 * valid. The first invalid one stops there and stays in the field, with its message; one already
 * there says so.
 */
export function addAddresses(
  current: string[],
  typed: string,
): { values: string[]; error: string | null; info: string | null; query: string } {
  const values = [...current]
  let error: string | null = null
  let info: string | null = null
  let query = ''
  for (const raw of typed.split(',')) {
    const value = raw.trim()
    if (!value) continue
    if (values.includes(value)) {
      info = 'email already exists'
      continue
    }
    if (!validateEmail(value)) {
      error = `${value} is an invalid email address`
      query = value
      continue
    }
    values.push(value)
  }
  return { values, error, info, query: error ? query : '' }
}

/** `search_emails` answers rows `[full_name, email, name]`; the option shows the name, else the email. */
export function recipientOptions(rows: unknown, query: string): { label: string; value: string }[] {
  const options = (Array.isArray(rows) ? rows : [])
    .filter((row): row is unknown[] => Array.isArray(row))
    .map(([fullName, email, name]) => ({
      label: String(fullName || name || email || ''),
      value: String(email ?? ''),
    }))
    .filter((option) => option.value)
  if (!options.length && query) return [{ label: query, value: query }]
  return options
}

/**
 * `isContentEmpty` in `utils/index.js`: media, a table or a rule is content without text;
 * otherwise the text, with its non-breaking spaces, must be more than whitespace.
 */
export function isContentEmpty(html: string | null | undefined): boolean {
  if (!html) return true
  if (/<(img|video|iframe|table|hr)\b/i.test(html)) return false
  const text = html
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .trim()
  return text === ''
}

/**
 * `EmailEditor.vue`'s `from`: the user's own email accounts as the FROM choices, or none when
 * the only one is the user's own address (the row would offer no choice).
 */
export function fromOptions(
  userEmails: { email_account?: string; email_id?: string }[] | null | undefined,
  sessionUser: string | null | undefined,
): { label: string; value: string }[] {
  if (!userEmails?.length) return []
  const emails = userEmails.map((row) => ({
    label: `${row.email_account} <${row.email_id}>`,
    value: String(row.email_id ?? ''),
  }))
  if (emails.length === 1 && emails[0].value === sessionUser) return []
  return emails
}
