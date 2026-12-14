import { useCallback, useRef } from 'react'
import { toast } from 'sonner'
import { useSocketEvent } from '@/realtime/useSocket'

type Progress = { progress?: [number, number]; title?: string; description?: string }
type MsgPrint = { message?: string; title?: string }

const OUTCOME_TITLES = ['Bulk Operation Successful', 'Bulk Operation Failed']

/**
 * A bulk delete of more than ten records is queued: the request answers "success" before any
 * is tried, and the worker reports to the requester over the socket (PE-40): a `progress`
 * event per deleted record, then one `msgprint` with the outcome. Vue's list listens to
 * neither (it reloads once, before the worker is done); here the progress shows in a toast
 * and the outcome reloads the list (VUE_DIVERGENCES 39).
 *
 * `follow()` starts following one queued delete and answers a function that stops it (the
 * request was answered inline after all, or refused). Lives with the list, not the
 * selection banner, which is gone by the time the worker reports.
 */
export function useQueuedDelete(onFinished: () => void): () => () => void {
  const pending = useRef(0)
  const toastId = useRef<string | number | undefined>(undefined)
  const finished = useRef(onFinished)
  finished.current = onFinished

  useSocketEvent('progress', (payload) => {
    if (!pending.current) return
    const { progress, title, description } = (payload ?? {}) as Progress
    if (!progress) return
    toastId.current = toast.loading(title ?? 'Deleting', {
      id: toastId.current,
      description: `${progress[0]} / ${progress[1]}${description ? ` · ${description}` : ''}`,
    })
  })

  useSocketEvent('msgprint', (payload) => {
    if (!pending.current) return
    const { message, title } = (payload ?? {}) as MsgPrint
    if (!title || !OUTCOME_TITLES.includes(title)) return
    pending.current -= 1
    if (toastId.current !== undefined) toast.dismiss(toastId.current)
    toastId.current = undefined
    if (title === 'Bulk Operation Failed') toast.error(title, { description: message })
    else toast.success(message ?? title)
    finished.current()
  })

  return useCallback(() => {
    pending.current += 1
    let stopped = false
    return () => {
      if (stopped) return
      stopped = true
      pending.current = Math.max(0, pending.current - 1)
    }
  }, [])
}
