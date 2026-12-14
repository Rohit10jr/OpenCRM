import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { call, callGet } from '@/api/client'
import { useSocketEvent } from '@/realtime/useSocket'
import type { BellNotification } from './notifications'

export const NOTIFICATIONS_KEY = ['notifications'] as const

/**
 * `stores/notifications.js`'s `notifications`: the caller's bell, newest first, every row (Vue
 * shows them all, with no paging). One query feeds the sidebar's count, the panel and the
 * narrow page, so marking from either updates the count.
 *
 * `crm_notification` is published per user when one of theirs is written; the list refetches
 * then, as Vue reloads it.
 */
export function useNotifications() {
  const queryClient = useQueryClient()
  useSocketEvent('crm_notification', () => {
    void queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_KEY })
  })
  return useQuery({
    queryKey: NOTIFICATIONS_KEY,
    queryFn: () => callGet<BellNotification[]>('crm.api.notifications.get_notifications'),
  })
}

/**
 * `mark_as_read`: with a `doc`, the caller's unread notifications raised by that comment or
 * document; without one, all of them. The list reloads after either.
 */
export function useMarkAsRead() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (doc?: string) =>
      call('crm.api.notifications.mark_as_read', doc === undefined ? {} : { doc }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_KEY }),
  })
}
