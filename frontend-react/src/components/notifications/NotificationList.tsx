import { Link } from '@tanstack/react-router'
import { MessageCircle } from 'lucide-react'
import { sanitizeNotificationHtml } from '@/components/messageHtml'
import { Avatar } from '@/components/ui/primitives'
import { cn } from '@/lib/utils'
import { useUsers } from '@/list/useLookups'
import { prettyDate } from '@/lib/dates'
import {
  markReadDoc,
  notificationLink,
  type BellNotification,
} from './notifications'

/**
 * The rows of `Notifications.vue` (the panel) and `MobileNotification.vue` (the narrow page):
 * the unread dot, the sender's avatar (WhatsApp's icon for a WhatsApp message), the text the
 * backend wrote, sanitised on every render, and how long ago. A row is a link to its record;
 * clicking it marks the notification read (`onOpen`) as the link is followed.
 */
export function NotificationList({
  notifications,
  from,
  onOpen,
}: {
  notifications: BellNotification[]
  from: 'panel' | 'page'
  onOpen: (doc: string | undefined) => void
}) {
  const { getUser } = useUsers()
  return (
    <div
      className={cn(
        'divide-y overflow-auto text-base',
        from === 'panel' ? 'divide-outline-gray-2' : 'divide-outline-gray-1 overflow-y-auto',
      )}
      data-testid="notification-list"
    >
      {notifications.map((notification, index) => {
        const link = notificationLink(notification, from)
        const sender = getUser(notification.from_user?.name ?? '')
        return (
          <Link
            key={`${notification.creation}-${notification.notification_type_doc}-${index}`}
            to={link.to}
            params={link.params as never}
            hash={link.hash}
            data-testid="notification"
            data-notification-doc={notification.notification_type_doc}
            data-read={notification.read ? 'true' : 'false'}
            data-type={notification.type}
            className={cn(
              'flex cursor-pointer items-start hover:bg-surface-gray-2',
              from === 'panel' ? 'gap-2.5 px-4 py-2.5' : 'gap-3 px-2.5 py-3',
            )}
            onClick={() => onOpen(markReadDoc(notification))}
          >
            <div className="mt-1 flex items-center gap-2.5">
              <div
                data-testid="unread-dot"
                className={cn(
                  'size-[5px] rounded-full',
                  notification.read ? 'bg-transparent' : 'bg-ink-gray-9',
                )}
              />
              {notification.type === 'WhatsApp' ? (
                <MessageCircle className="size-7 text-green-600" aria-label="WhatsApp" />
              ) : (
                <Avatar
                  image={sender.user_image}
                  label={sender.full_name}
                  className="h-7 w-7 rounded-full text-base"
                />
              )}
            </div>
            <div>
              {notification.notification_text ? (
                <div
                  data-testid="notification-text"
                  dangerouslySetInnerHTML={{
                    __html: sanitizeNotificationHtml(notification.notification_text),
                  }}
                />
              ) : (
                <div className="mb-2 space-x-1 leading-5 text-ink-gray-5" data-testid="notification-text">
                  <span className="font-medium text-ink-gray-9">
                    {notification.from_user?.full_name}
                  </span>
                  <span>mentioned you in {notification.reference_doctype}</span>
                  <span className="font-medium text-ink-gray-9">{notification.reference_name}</span>
                </div>
              )}
              <div className="text-sm text-ink-gray-5">{prettyDate(notification.creation)}</div>
            </div>
          </Link>
        )
      })}
    </div>
  )
}
