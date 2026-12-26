import { useMemo } from 'react'
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { call, callGet } from '@/api/client'
import { useSocketEvent } from '@/realtime/useSocket'
import { markedRead, type BellNotification } from './notifications'

export const NOTIFICATIONS_KEY = ['notifications'] as const

/**
 * `stores/notifications.js`'s `notifications`: the caller's bell, newest first, every row (Vue
 * shows them all, with no paging). One query feeds the sidebar's count, the panel and the
 * narrow page, so marking from either updates the count. The read is aborted when the cache
 * gives it up.
 */
export const notificationsQuery = {
  queryKey: NOTIFICATIONS_KEY,
  queryFn: ({ signal }: { signal: AbortSignal }) =>
    callGet<BellNotification[]>('crm.api.notifications.get_notifications', {}, { signal }),
}

export function useNotifications() {
  return useQuery(notificationsQuery)
}

/**
 * How long the list waits after a `crm_notification` frame before it is read again, and the
 * longest a steady stream of frames can put the read off.
 */
export const RELOAD_WAIT_MS = 250
export const RELOAD_MAX_WAIT_MS = 2000

/**
 * A reload for `crm_notification`, as Vue reloads the list on it, once per burst. Mark all as
 * read saves each notification singly on the backend and each save is published, so one click
 * sends a frame per unread notification while the POST runs. A read already under way is
 * kept, not cancelled and started again (`cancelRefetch: false`).
 */
export function notificationReloader(
  queryClient: QueryClient,
  wait = RELOAD_WAIT_MS,
  maxWait = RELOAD_MAX_WAIT_MS,
) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let first: number | undefined
  const reload = () => {
    timer = undefined
    first = undefined
    void queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_KEY }, { cancelRefetch: false })
  }
  return () => {
    const now = Date.now()
    first ??= now
    if (timer !== undefined) clearTimeout(timer)
    timer = setTimeout(reload, Math.max(0, Math.min(wait, first + maxWait - now)))
  }
}

/** The app's one `crm_notification` subscription; the shell mounts it. */
export function useNotificationsLive() {
  const queryClient = useQueryClient()
  const reload = useMemo(() => notificationReloader(queryClient), [queryClient])
  useSocketEvent('crm_notification', reload)
}

/**
 * After `mark_as_read` answers: the cached rows it marked are shown read at once, then the
 * list is read again. Reading again cancels a read started before the answer, which could
 * still hold them unread.
 */
export async function afterMarkAsRead(queryClient: QueryClient, doc?: string) {
  queryClient.setQueryData<BellNotification[]>(NOTIFICATIONS_KEY, (rows) => rows && markedRead(rows, doc))
  await queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_KEY })
}

/**
 * `mark_as_read`: with a `doc`, the caller's unread notifications raised by that comment or
 * document; without one, all of them.
 */
export function useMarkAsRead() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (doc?: string) =>
      call('crm.api.notifications.mark_as_read', doc === undefined ? {} : { doc }),
    onSuccess: (_answer, doc) => afterMarkAsRead(queryClient, doc),
  })
}
