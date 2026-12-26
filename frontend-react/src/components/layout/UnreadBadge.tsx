import { useQuery, useQueryClient } from '@tanstack/react-query'
import { callGet } from '@/api/client'
import { useSocketEvent } from '@/realtime/useSocket'
import { unreadLabel } from './shell'

/**
 * The unread notifications (`stores/notifications.js`): `notifications` and
 * `unreadNotificationsCount`.
 *
 * Shares `['notifications']` with the Notifications page on purpose: one fetch feeds both,
 * and marking everything read on the page makes the badge disappear without either of them
 * knowing about the other.
 *
 * `crm_notification` is published per-user by `metadata.py:217`, so the badge updates when
 * a notification arrives rather than when someone happens to navigate.
 */
export function useUnreadCount(): number {
  const queryClient = useQueryClient()

  const notifications = useQuery({
    queryKey: ['notifications'],
    queryFn: () => callGet<{ read?: boolean }[]>('crm.api.notifications.get_notifications'),
  })

  useSocketEvent('crm_notification', () => {
    void queryClient.invalidateQueries({ queryKey: ['notifications'] })
  })

  return (notifications.data ?? []).filter((row) => !row.read).length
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
