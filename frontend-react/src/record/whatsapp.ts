import DOMPurify from 'dompurify'
import { safeFileUrl } from './attachments'

/**
 * The WhatsApp tab's rules (`Activities/WhatsAppArea.vue`, `WhatsAppBox.vue`,
 * `Modals/WhatsappTemplateSelectorModal.vue`, `Activities.vue`'s `sendTemplate`) as plain
 * functions, so each is tested without a browser.
 */

/** A row of `<resource>/<name>/whatsapp-messages/` (PE-68: the stored fields and upstream's added keys). */
export type WhatsAppMessage = {
  name: string
  type?: string | null
  from?: string | null
  to?: string | null
  content_type?: string | null
  message_type?: string | null
  attach?: string | null
  template?: string | null
  message?: string | null
  status?: string | null
  is_reply?: boolean | number | null
  reply_to_message_id?: string | null
  creation?: string | null
  reaction?: string | null
  from_name?: string | null
  reply_message?: string | null
  reply_to?: string | null
  reply_to_type?: string | null
  reply_to_from?: string | null
  header?: string | null
  footer?: string | null
}

/** A row of `WhatsApp Templates`, as the picker reads it. */
export type WhatsAppTemplate = { name: string; template?: string | null; footer?: string | null }

/** `IconPicker.vue`'s `reactionEmojis`. */
export const REACTION_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏'] as const

/** `WhatsAppBox.vue`'s `uploadOptions`: the label, the `content_type` it sends, what the picker offers. */
export const UPLOAD_OPTIONS = [
  { label: 'Upload Document', contentType: 'document', accept: undefined },
  { label: 'Upload Image', contentType: 'image', accept: 'image/*' },
  { label: 'Upload Video', contentType: 'video', accept: 'video/*' },
] as const

/**
 * `formatWhatsAppMessage`, replacement for replacement and in Vue's order: WhatsApp's own
 * markup (`_italic_`, `*bold*`, `~strike~`, backticks, `> quote`, new lines, list items) as
 * HTML. What it answers is not safe to draw: it goes through `sanitizeWhatsAppHtml` on every
 * render, as Vue's goes through `sanitizeHTML`.
 */
export function formatWhatsAppMessage(message: unknown): string {
  let text = typeof message === 'string' ? message : ''
  text = text.replace(/_(.*?)_/g, '<i>$1</i>')
  text = text.replace(/\*(.*?)\*/g, '<b>$1</b>')
  text = text.replace(/~(.*?)~/g, '<s>$1</s>')
  text = text.replace(/```(.*?)```/g, '<code>$1</code>')
  text = text.replace(/`(.*?)`/g, '<code>$1</code>')
  text = text.replace(/^> (.*)$/gm, '<blockquote>$1</blockquote>')
  text = text.replace(/\n/g, '<br>')
  text = text.replace(/\* (.*?)(?=\s*\*|$)/g, '<li>$1</li>')
  text = text.replace(/- (.*?)(?=\s*-|$)/g, '<li>$1</li>')
  text = text.replace(/(\d+)\. (.*?)(?=\s*(\d+)\.|$)/g, '<li>$2</li>')
  return text
}

/** What a message's text may become: the formatting above, and links. Nothing else is kept. */
const ALLOWED_TAGS = ['b', 'strong', 'i', 'em', 'u', 's', 'del', 'code', 'pre', 'blockquote', 'br', 'p', 'span', 'ul', 'ol', 'li', 'a']

let purifier: ReturnType<typeof DOMPurify> | null = null

/**
 * A message's text, sanitised for drawing: only the tags above, `href` the only attribute (a
 * safe address only, DOMPurify's own rule), and a link opens in a new tab with no opener. Run on
 * every render, never stored.
 */
export function sanitizeWhatsAppHtml(html: unknown): string {
  if (typeof html !== 'string' || !html) return ''
  if (!purifier) {
    purifier = DOMPurify(window)
    purifier.addHook('afterSanitizeAttributes', (node) => {
      if (node instanceof Element && node.hasAttribute('href')) {
        node.setAttribute('target', '_blank')
        node.setAttribute('rel', 'noopener noreferrer')
      }
    })
  }
  return purifier.sanitize(html, { ALLOWED_TAGS, ALLOWED_ATTR: ['href'] })
}

const lower = (value: unknown) => String(value ?? '').toLowerCase()

/** `sortByCreation`: oldest first, a copy. */
export function sortByCreation(rows: WhatsAppMessage[]): WhatsAppMessage[] {
  const time = (row: WhatsAppMessage) => new Date(String(row.creation ?? '')).getTime() || 0
  return [...rows].sort((a, b) => time(a) - time(b))
}

export type MessageKind = 'template' | 'text' | 'image' | 'document' | 'audio' | 'video' | 'none'
export type Tick = 'sent' | 'delivered' | 'read' | null

export type MessageView = {
  name: string
  outgoing: boolean
  /** The red "failed" badge; a failed message offers no Reply and no reaction. */
  failed: boolean
  kind: MessageKind
  /** The text as HTML, before sanitising: a template's body, or a text message. */
  html: string
  header: string
  footer: string
  /** The file of an image, document, audio or video, when its address may be opened. */
  attach?: string
  /** An image's or a video's caption, before sanitising, when it has one. */
  caption: string | null
  creation: string
  tick: Tick
  reaction: string
  reply: {
    from: string
    incoming: boolean
    header: string
    footer: string
    html: string
    /** The answered message's name, which the quote scrolls to. */
    target: string
  } | null
}

/**
 * How `WhatsAppArea.vue` draws one message.
 *
 * Two readings differ from Vue's, both to fit what backend_v2 stores (VUE_DIVERGENCES 54): a
 * status is compared without case (the model's statuses are "Sent", "Delivered", "Read",
 * "Failed"; Vue compares "sent", "delivered", "read", "failed"), and a caption that is the
 * file's own address is hidden whether the file is public or private (Vue checks `/files/`
 * only, so a private file's address shows as its caption).
 */
export function messageView(row: WhatsAppMessage): MessageView {
  const status = lower(row.status)
  const outgoing = row.type === 'Outgoing'
  const contentType = String(row.content_type ?? '')
  const kind: MessageKind =
    row.message_type === 'Template'
      ? 'template'
      : contentType === 'text' || contentType === 'button'
        ? 'text'
        : (['image', 'document', 'audio', 'video'] as const).find((k) => k === contentType) ?? 'none'
  const message = String(row.message ?? '')
  const attach = String(row.attach ?? '')
  const isFileAddress = message === attach || message.startsWith('/files/') || message.startsWith('/private/files/')
  return {
    name: row.name,
    outgoing,
    failed: status === 'failed',
    kind,
    html: kind === 'template' ? formatWhatsAppMessage(row.template) : kind === 'text' ? formatWhatsAppMessage(message) : '',
    header: String(row.header ?? ''),
    footer: String(row.footer ?? ''),
    attach: ['image', 'document', 'audio', 'video'].includes(kind) ? safeFileUrl(attach) : undefined,
    caption: (kind === 'image' || kind === 'video') && message && !isFileAddress ? formatWhatsAppMessage(message) : null,
    creation: String(row.creation ?? ''),
    tick: !outgoing
      ? null
      : status === 'sent' || status === 'success'
        ? 'sent'
        : status === 'read'
          ? 'read'
          : status === 'delivered'
            ? 'delivered'
            : null,
    reaction: String(row.reaction ?? ''),
    reply: row.is_reply
      ? {
          from: row.reply_to_from || 'You',
          incoming: row.reply_to_type === 'Incoming',
          header: String(row.header ?? ''),
          footer: String(row.footer ?? ''),
          html: formatWhatsAppMessage(row.reply_message),
          target: String(row.reply_to ?? ''),
        }
      : null,
  }
}

/**
 * The quote over the box while replying (`WhatsAppBox.vue`): who wrote it and its text as typed,
 * WhatsApp markup and all (the caller sanitises it). None when the message has no text, as
 * Vue's `v-if="reply?.message"`; the reply is still sent with `reply_to`.
 */
export function replyPreview(row: WhatsAppMessage): { from: string; incoming: boolean; html: string } | null {
  if (!row.message) return null
  return { from: row.from_name || 'You', incoming: row.type === 'Incoming', html: String(row.message) }
}

const pad = (value: number) => String(value).padStart(2, '0')
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** `formatDate(creation, 'hh:mm a')`, in local time. */
export function messageTime(value: unknown): string {
  const date = new Date(String(value ?? ''))
  if (!value || Number.isNaN(date.getTime())) return ''
  const hours = date.getHours()
  return `${pad(hours % 12 || 12)}:${pad(date.getMinutes())} ${hours < 12 ? 'am' : 'pm'}`
}

/** `formatDate(creation, 'ddd, MMM D, YYYY')`, the time's tooltip, in local time. */
export function messageDay(value: unknown): string {
  const date = new Date(String(value ?? ''))
  if (!value || Number.isNaN(date.getTime())) return ''
  return `${WEEKDAYS[date.getDay()]}, ${MONTHS[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()}`
}

type RecordRef = { doctype: string; name: string; mobileNo: unknown }

const toNumber = (mobileNo: unknown) => (mobileNo === undefined ? null : mobileNo)

/**
 * `sendWhatsAppMessage`'s inputs: the record's own type (Vue's `props.doctype`; the old React tab
 * sent "CRM Lead" on deals too), the text, the record's mobile number, the attached file and its
 * kind, and the message replied to.
 */
export function messagePayload(
  record: RecordRef,
  {
    content,
    attach = '',
    contentType = 'text',
    replyTo,
  }: { content: string; attach?: string; contentType?: string; replyTo?: string | null },
) {
  return {
    reference_doctype: record.doctype,
    reference_name: record.name,
    message: content,
    to: toNumber(record.mobileNo),
    attach,
    reply_to: replyTo || '',
    content_type: contentType,
  }
}

/** `sendTemplate`'s inputs: `to` and `template` are required keys (PE-86). */
export function templatePayload(record: RecordRef, template: string) {
  return { reference_doctype: record.doctype, reference_name: record.name, to: toNumber(record.mobileNo), template }
}

/** `reactOnMessage`'s inputs: the message goes into the route, the emoji in the body. */
export function reactionPayload(messageName: string, emoji: string) {
  return { emoji, reply_to_name: messageName }
}

/** `filteredTemplates`: by name, ignoring case. */
export function filterTemplates(templates: WhatsAppTemplate[] | undefined, search: string): WhatsAppTemplate[] {
  const needle = search.toLowerCase()
  return (templates ?? []).filter((template) => template.name.toLowerCase().includes(needle))
}

/** Whether the box sends on this key: Enter without Shift (Shift+Enter is a new line). */
export function sendsOnKey(event: { key: string; shiftKey: boolean; isComposing?: boolean }): boolean {
  return event.key === 'Enter' && !event.shiftKey && !event.isComposing
}
