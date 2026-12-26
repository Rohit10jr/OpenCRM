import { useEffect, useRef } from 'react'
import { Bell, CheckCheck, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip } from '@/components/ui/primitives'
import { NotificationList } from './NotificationList'
import { useMarkAsRead, useNotifications } from './useNotifications'

/** The sidebar entry that toggles the panel; a click on it is not a click outside. */
export const NOTIFICATIONS_BUTTON_ID = 'notifications-btn'

/**
 * `components/Notifications.vue`: the panel beside the sidebar on a wide screen. It opens from
 * the sidebar's Notifications entry and closes from it again, from its own Close, on a click
 * anywhere outside it (`onClickOutside`, the entry excepted), on Escape, and when a
 * notification is opened. The list is read again each time the panel opens.
 */
export function NotificationsPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const notifications = useNotifications()
  const markAsRead = useMarkAsRead()
  const target = useRef<HTMLDivElement>(null)
  const refetch = notifications.refetch

  useEffect(() => {
    if (open) void refetch()
  }, [open, refetch])

  useEffect(() => {
    if (!open) return
    const onPointer = (event: MouseEvent) => {
      const node = event.target as Node | null
      if (!node || target.current?.contains(node)) return
      if (node instanceof Element && node.closest(`#${NOTIFICATIONS_BUTTON_ID}`)) return
      onClose()
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    // Capture, as `onClickOutside`: a control that stops the click still closes the panel.
    window.addEventListener('click', onPointer, true)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('click', onPointer, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [open, onClose])

  if (!open) return null
  const rows = notifications.data ?? []

  return (
    <div
      ref={target}
      role="region"
      aria-label="Notifications"
      data-testid="notifications-panel"
      className="absolute z-20 h-screen min-w-[350px] max-w-[350px] bg-surface-white"
      style={{ boxShadow: '8px 0px 8px rgba(0, 0, 0, 0.1)', left: 'calc(100% + 1px)' }}
    >
      <div className="flex h-screen flex-col text-ink-gray-9">
        <div className="z-20 flex items-center justify-between border-b border-outline-gray-1 px-4 py-2.5">
          <div className="text-lg font-medium text-ink-gray-8">Notifications</div>
          <div className="flex gap-1">
            <Tooltip text="Mark all as read">
              <Button
                variant="ghost"
                size="icon"
                aria-label="Mark all as read"
                data-testid="mark-all-read"
                onClick={() => markAsRead.mutate(undefined)}
              >
                <CheckCheck className="h-4 w-4" />
              </Button>
            </Tooltip>
            <Tooltip text="Close">
              <Button variant="ghost" size="icon" aria-label="Close" onClick={onClose}>
                <X className="h-4 w-4" />
              </Button>
            </Tooltip>
          </div>
        </div>
        {rows.length ? (
          <NotificationList
            notifications={rows}
            from="panel"
            onOpen={(doc) => {
              markAsRead.mutate(doc)
              onClose()
            }}
          />
        ) : notifications.isPending ? null : (
          <div className="relative flex h-full w-full justify-center" data-testid="notifications-empty">
            <div className="absolute left-1/2 top-[35%] flex w-8/12 -translate-x-1/2 flex-col items-center gap-3">
              <Bell className="size-7 text-ink-gray-5" />
              <div className="flex flex-col items-center gap-1">
                <span className="text-lg font-medium text-ink-gray-8">No New Notifications</span>
                <span className="text-center text-base text-ink-gray-6">
                  You have no new notifications
                </span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
