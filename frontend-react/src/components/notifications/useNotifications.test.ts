import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BellNotification } from './notifications'

const reads: { resolve: (rows: BellNotification[]) => void; signal?: AbortSignal }[] = []
vi.mock('@/api/client', () => ({
  call: vi.fn(() => Promise.resolve(null)),
  callGet: vi.fn(
    (_path: string, _params: unknown, options?: { signal?: AbortSignal }) =>
      new Promise<BellNotification[]>((resolve) => reads.push({ resolve, signal: options?.signal })),
  ),
}))
vi.mock('@/realtime/useSocket', () => ({ useSocketEvent: vi.fn() }))

const { NOTIFICATIONS_KEY, afterMarkAsRead, notificationReloader, notificationsQuery } = await import(
  './useNotifications'
)

const row = (doc: string, read = false): BellNotification => ({
  creation: '2026-12-14T10:00:00Z',
  from_user: { name: 'grace@example.com', full_name: 'Grace Hopper' },
  type: 'Mention',
  to_user: 'ada@example.com',
  read,
  hash: '',
  notification_text: '',
  notification_type_doctype: '',
  notification_type_doc: doc,
  reference_doctype: 'lead',
  reference_name: 'CRM-LEAD-1',
  route_name: 'Lead',
})
const unread = (queryClient: QueryClient) =>
  (queryClient.getQueryData<BellNotification[]>(NOTIFICATIONS_KEY) ?? []).filter((n) => !n.read).length

/** A client whose bell query is watched, as it is while the shell is mounted. */
function watched(rows: BellNotification[]) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  queryClient.setQueryData(NOTIFICATIONS_KEY, rows)
  const observer = new QueryObserver(queryClient, { ...notificationsQuery, staleTime: Infinity })
  const stop = observer.subscribe(() => {})
  return { queryClient, stop }
}

beforeEach(() => {
  reads.length = 0
})
afterEach(() => vi.useRealTimers())

describe('the bell read', () => {
  it('passes the query its abort signal', async () => {
    const queryClient = new QueryClient()
    const fetched = queryClient.fetchQuery(notificationsQuery)
    await vi.waitFor(() => expect(reads).toHaveLength(1))
    expect(reads[0].signal).toBeInstanceOf(AbortSignal)
    reads[0].resolve([])
    await fetched
  })
})

describe('crm_notification reloads (notificationReloader)', () => {
  it('reads the list once for a burst of frames, after the burst', async () => {
    vi.useFakeTimers()
    const { queryClient, stop } = watched([row('a')])
    const frame = notificationReloader(queryClient, 250, 2000)
    for (let i = 0; i < 150; i++) {
      frame()
      await vi.advanceTimersByTimeAsync(5)
    }
    expect(reads).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(250)
    expect(reads).toHaveLength(1)
    stop()
  })

  it('reads at least every maxWait while frames keep coming', async () => {
    vi.useFakeTimers()
    const { queryClient, stop } = watched([row('a')])
    const frame = notificationReloader(queryClient, 250, 1000)
    for (let i = 0; i < 25; i++) {
      frame()
      await vi.advanceTimersByTimeAsync(100)
      reads.forEach((read) => read.resolve([row('a')]))
    }
    expect(reads.length).toBeGreaterThanOrEqual(2)
    expect(reads.length).toBeLessThanOrEqual(3)
    stop()
  })

  it('keeps a read already under way instead of starting another', async () => {
    vi.useFakeTimers()
    const { queryClient, stop } = watched([row('a')])
    const frame = notificationReloader(queryClient, 0, 0)
    frame()
    await vi.advanceTimersByTimeAsync(1)
    frame()
    await vi.advanceTimersByTimeAsync(1)
    expect(reads).toHaveLength(1)
    expect(reads[0].signal?.aborted).toBe(false)
    stop()
  })
})

describe('after mark_as_read answers (afterMarkAsRead)', () => {
  it('shows every row read at once, and a read started before the answer cannot undo it', async () => {
    const { queryClient, stop } = watched([row('a'), row('b'), row('c', true)])
    // A read started by a frame during the POST, which will answer with rows still unread.
    void queryClient.refetchQueries({ queryKey: NOTIFICATIONS_KEY })
    await vi.waitFor(() => expect(reads).toHaveLength(1))

    const done = afterMarkAsRead(queryClient)
    expect(unread(queryClient)).toBe(0)
    expect(reads[0].signal?.aborted).toBe(true)
    reads[0].resolve([row('a'), row('b'), row('c', true)])
    await vi.waitFor(() => expect(reads).toHaveLength(2))
    expect(unread(queryClient)).toBe(0)
    reads[1].resolve([row('a', true), row('b', true), row('c', true)])
    await done
    expect(unread(queryClient)).toBe(0)
    stop()
  })

  it('with a document, shows only its rows read', async () => {
    const { queryClient, stop } = watched([row('a'), row('b')])
    const done = afterMarkAsRead(queryClient, 'b')
    const rows = queryClient.getQueryData<BellNotification[]>(NOTIFICATIONS_KEY) ?? []
    expect(rows.map((n) => n.read)).toEqual([false, true])
    await vi.waitFor(() => expect(reads).toHaveLength(1))
    reads[0].resolve([row('a'), row('b', true)])
    await done
    stop()
  })
})
