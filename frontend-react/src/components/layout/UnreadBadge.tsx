import { unreadCount } from '@/components/notifications/notifications'
import { useNotifications } from '@/components/notifications/useNotifications'
import { unreadLabel } from './shell'

/**
 * `unreadNotificationsCount` (`stores/notifications.js`): the caller's unread notifications,
 * from the same query as the panel and the page, so marking from either updates it.
 */
export function useUnreadCount(): number {
  return unreadCount(useNotifications().data)
}

/** The count beside the Notifications row, compact as Vue formats it (`1.2K`). */
export function UnreadBadge({ count }: { count: number }) {
  if (!count) return null
  return (
    <span
      data-testid="unread-count"
      className="mr-2 rounded bg-surface-gray-3 px-1.5 text-sm font-medium text-ink-gray-7"
    >
      {unreadLabel(count)}
    </span>
  )
}

/** The dot on the bell when the sidebar is collapsed and the count cannot show. */
export function UnreadDot() {
  return (
    <span className="absolute -right-1 -top-1 size-1.5 rounded-full bg-ink-gray-9 ring-1 ring-surface-gray-1" />
  )
}
