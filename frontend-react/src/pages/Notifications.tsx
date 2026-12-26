import { Bell, CheckCheck } from 'lucide-react'
import { NotificationList } from '@/components/notifications/NotificationList'
import { useMarkAsRead, useNotifications } from '@/components/notifications/useNotifications'
import { Button } from '@/components/ui/button'

/**
 * `pages/MobileNotification.vue`: the Notifications page, which the narrow sidebar's entry
 * opens (a wide screen opens the panel instead, `NotificationsPanel`). The header's Mark all as
 * read, the list, and the empty state; a row opens its record and marks it read.
 */
export function NotificationsPage() {
  const notifications = useNotifications()
  const markAsRead = useMarkAsRead()
  const rows = notifications.data ?? []

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center justify-between border-b border-outline-gray-1 px-5 py-2.5">
        <h1 className="text-lg font-medium text-ink-gray-8">Notifications</h1>
        <Button
          variant="subtle"
          size="sm"
          title="Mark all as read"
          data-testid="mark-all-read"
          onClick={() => markAsRead.mutate(undefined)}
        >
          <CheckCheck className="h-4 w-4" />
          Mark all as read
        </Button>
      </header>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden text-ink-gray-9">
        {rows.length ? (
          <NotificationList
            notifications={rows}
            from="page"
            onOpen={(doc) => markAsRead.mutate(doc)}
          />
        ) : notifications.isPending ? null : (
          <div
            className="flex flex-1 flex-col items-center justify-center gap-2"
            data-testid="notifications-empty"
          >
            <Bell className="h-20 w-20 text-ink-gray-3" />
            <div className="text-lg font-medium text-ink-gray-4">No New Notifications</div>
          </div>
        )}
      </div>
    </div>
  )
}
