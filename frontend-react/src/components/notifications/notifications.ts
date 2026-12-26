import DOMPurify from 'dompurify'
import { LIST_ROUTES } from '@/components/layout/shell'

/**
 * The notification rules of `components/Notifications.vue`, `pages/MobileNotification.vue` and
 * `stores/notifications.js`, as plain functions, so each is tested without a browser.
 */

/** One row of `GET /api/v1/notifications/inbox/` (`notifications/services.py`, `get_notifications`). */
export type BellNotification = {
  creation: string
  from_user: { name: string | null; full_name: string | null }
  type: 'Mention' | 'Task' | 'Assignment' | 'WhatsApp' | string
  to_user: string
  read: boolean
  /** `get_hash`: `#<comment>` for a mention, `#tasks` for a task's assignment, `#whatsapp`, or empty. */
  hash: string
  notification_text: string
  notification_type_doctype: string
  notification_type_doc: string
  /** The backend's word for the record: `deal`, and `lead` for anything else. */
  reference_doctype: string
  reference_name: string
  route_name: 'Deal' | 'Lead' | string
  /** Not in the inbox's answer; Vue reads it first all the same. */
  comment?: string | null
}

export type NotificationLink =
  | { to: '/leads/$leadId'; params: { leadId: string }; hash?: string }
  | { to: '/deals/$dealId'; params: { dealId: string }; hash?: string }
  | { to: string; params?: undefined; hash?: undefined }

/**
 * Where opening a notification goes.
 *
 * The panel (`Notifications.vue`, `getRoute`) takes the backend's `hash`; the narrow page
 * (`MobileNotification.vue`) builds its own, `#<comment or notification_type_doc>`, for every
 * type. A notification with no record (a task with no lead or deal) opens the Tasks list, the
 * panel's rule (UPSTREAM_BUGS.md 60); the page has no such rule, and Vue Router refuses its
 * empty id, so the page follows the panel here.
 */
export function notificationLink(
  notification: BellNotification,
  from: 'panel' | 'page' = 'panel',
): NotificationLink {
  const name = notification.reference_name
  if (!name) return { to: LIST_ROUTES.Tasks }
  const hash =
    from === 'panel'
      ? notification.hash
      : `#${notification.comment || notification.notification_type_doc || ''}`
  // TanStack's `hash` takes the fragment without its `#`.
  const fragment = (hash ?? '').replace(/^#/, '') || undefined
  if (notification.route_name === 'Deal') {
    return { to: '/deals/$dealId', params: { dealId: name }, hash: fragment }
  }
  return { to: '/leads/$leadId', params: { leadId: name }, hash: fragment }
}

/**
 * What a click marks as read: `mark_doc_as_read(n.comment || n.notification_type_doc)`. The
 * backend marks the caller's unread notifications raised by that comment or document; an
 * empty value marks them all, as in Vue.
 */
export function markReadDoc(notification: BellNotification): string | undefined {
  return notification.comment || notification.notification_type_doc || undefined
}

/** `unreadNotificationsCount` before its compact formatting. */
export function unreadCount(notifications: readonly Pick<BellNotification, 'read'>[] | undefined): number {
  return (notifications ?? []).filter((notification) => !notification.read).length
}

/**
 * A notification's text, sanitised for drawing (`sanitizeHTML`: DOMPurify's defaults). The
 * backend writes it as HTML around names users typed (a lead's name, a task's title), so it
 * is sanitised on every render and never stored.
 */
export function sanitizeNotificationHtml(html: unknown): string {
  if (typeof html !== 'string' || !html) return ''
  return DOMPurify.sanitize(html)
}

/**
 * The bell as `mark_as_read` leaves it (`notifications/services.py`): with no `doc` (or an empty
 * one), every row read; with one, the rows raised by that comment or document (`comment = doc` or
 * `notification_type_doc = doc`). The inbox does not carry `comment`, so a row matched only by its
 * comment stays as it was until the list is read again.
 */
export function markedRead(rows: readonly BellNotification[], doc?: string): BellNotification[] {
  return rows.map((row) =>
    row.read || (doc && row.comment !== doc && row.notification_type_doc !== doc)
      ? row
      : { ...row, read: true },
  )
}
