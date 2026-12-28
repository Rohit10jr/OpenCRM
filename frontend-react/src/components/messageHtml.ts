import DOMPurify from 'dompurify'

/**
 * The backend's own short texts as HTML: a refusal's sentence and a notification's line.
 *
 * Both are written by `backend_v2` around words users typed (a record's name, a task's title), so
 * what is kept is only the markup the backend itself writes: emphasis and line breaks, and in a
 * notification its two wrappers with the classes it gives them (`activities/comments.py`,
 * `activities/todo_notifications.py`, `integrations/whatsapp.py`). No link, image, style, id or
 * other class of the app's.
 */

const EMPHASIS = ['b', 'strong', 'i', 'em', 'u', 'code', 'br']

export const MESSAGE_CONFIG = {
  ALLOWED_TAGS: [...EMPHASIS, 'p', 'ul', 'ol', 'li'],
  ALLOWED_ATTR: [] as string[],
  ALLOW_DATA_ATTR: false,
  ALLOW_ARIA_ATTR: false,
}

export const NOTIFICATION_CONFIG = {
  ALLOWED_TAGS: [...EMPHASIS, 'div', 'span'],
  ALLOWED_ATTR: ['class'],
  ALLOW_DATA_ATTR: false,
  ALLOW_ARIA_ATTR: false,
}

const NOTIFICATION_CLASSES = new Set(['mb-2', 'leading-5', 'text-ink-gray-5', 'font-medium', 'text-ink-gray-9'])

/** The classes of a notification's element that the backend writes, or null when it has none. */
export function keptClasses(value: string): string | null {
  return value.split(/\s+/).filter((name) => NOTIFICATION_CLASSES.has(name)).join(' ') || null
}

let notificationPurifier: ReturnType<typeof DOMPurify> | null = null

/** A notification's text as it may be drawn. Run on every render, never stored. */
export function sanitizeNotificationHtml(html: unknown): string {
  if (typeof html !== 'string' || !html) return ''
  if (!notificationPurifier) {
    // An instance of its own, so that its hook touches no other text.
    notificationPurifier = DOMPurify(window)
    notificationPurifier.addHook('uponSanitizeAttribute', (_node, data) => {
      if (data.attrName !== 'class') return
      const kept = keptClasses(data.attrValue)
      if (kept === null) data.keepAttr = false
      else data.attrValue = kept
    })
  }
  return notificationPurifier.sanitize(html, NOTIFICATION_CONFIG)
}

/** A refusal's sentence as it may be drawn. */
export function sanitizeMessageHtml(html: unknown): string {
  if (typeof html !== 'string' || !html) return ''
  return DOMPurify.sanitize(html, MESSAGE_CONFIG)
}
