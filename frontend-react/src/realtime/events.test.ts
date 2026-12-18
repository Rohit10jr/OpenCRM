import { describe, expect, it, vi } from 'vitest'
import { docinfoRefreshes, listen, socketForUser, subscribeDoc, whatsappMessageIsFor } from './events'
import type { CrmSocket, SocketHandler } from './socket'

/** A socket that records what is asked of it and lets a test deliver events. */
function fakeSocket() {
  const handlers = new Map<string, SocketHandler[]>()
  const emitted: unknown[][] = []
  const calls = { on: 0, close: 0 }
  const socket: CrmSocket = {
    on(event, handler) {
      calls.on += 1
      handlers.set(event, [...(handlers.get(event) ?? []), handler])
      return socket
    },
    off(event, handler) {
      handlers.set(event, (handlers.get(event) ?? []).filter((h) => h !== handler))
      return socket
    },
    emit(...args) {
      emitted.push(args)
      return socket
    },
    close() {
      calls.close += 1
    },
    connected: true,
  }
  const deliver = (event: string, payload: unknown) => (handlers.get(event) ?? []).forEach((h) => h(payload))
  const count = (event: string) => (handlers.get(event) ?? []).length
  return { socket, emitted, deliver, count, calls }
}

describe('listen (useSocketEvent)', () => {
  it('registers once and calls the latest handler', () => {
    const { socket, deliver, calls } = fakeSocket()
    const seen: string[] = []
    let current: SocketHandler = () => seen.push('first')
    listen(socket, 'crm_notification', () => current)
    current = () => seen.push('second')
    deliver('crm_notification', {})
    expect(calls.on).toBe(1)
    expect(seen).toEqual(['second'])
  })

  it('the clean-up takes off only its own handler', () => {
    const { socket, deliver, count } = fakeSocket()
    const seen: string[] = []
    const stop = listen(socket, 'progress', () => () => seen.push('mine'))
    listen(socket, 'progress', () => () => seen.push('other'))
    stop()
    deliver('progress', {})
    expect(count('progress')).toBe(1)
    expect(seen).toEqual(['other'])
  })
})

describe('subscribeDoc (the open record)', () => {
  it('subscribes on mount and unsubscribes on unmount', () => {
    const { socket, emitted } = fakeSocket()
    const stop = subscribeDoc(socket, 'CRM Lead', 'CRM-LEAD-2026-00001')
    expect(emitted).toEqual([['doc_subscribe', 'CRM Lead', 'CRM-LEAD-2026-00001']])
    stop()
    expect(emitted[1]).toEqual(['doc_unsubscribe', 'CRM Lead', 'CRM-LEAD-2026-00001'])
  })
})

describe('docinfoRefreshes', () => {
  const lead = 'CRM-LEAD-2026-00001'
  const update = (key: string, reference_name = lead, reference_doctype = 'CRM Lead') => ({
    doc: { name: 'c1', reference_doctype, reference_name },
    key,
    action: 'add',
  })
  const doc = ['doc', 'CRM Lead', lead]
  const timeline = ['activities', lead, 'CRM Lead']
  const assignees = ['assignees', 'CRM Lead', lead]

  it('comments: the timeline and the document, as Vue', () => {
    expect(docinfoRefreshes(update('comments'), 'CRM Lead', lead)).toEqual([timeline, doc])
  })

  it('every other key the backend publishes refreshes what it changes', () => {
    expect(docinfoRefreshes(update('attachments'), 'CRM Lead', lead)).toEqual([timeline])
    expect(docinfoRefreshes(update('communications'), 'CRM Lead', lead)).toEqual([timeline, doc])
    expect(docinfoRefreshes(update('assignments'), 'CRM Lead', lead)).toEqual([assignees, timeline, doc])
    expect(docinfoRefreshes(update('like_logs'), 'CRM Lead', lead)).toEqual([doc])
    expect(docinfoRefreshes(update('something_new'), 'CRM Lead', lead)).toEqual([doc, timeline])
  })

  it('another record, or another type with the same name, changes nothing', () => {
    expect(docinfoRefreshes(update('comments', 'CRM-LEAD-2026-00002'), 'CRM Lead', lead)).toEqual([])
    expect(docinfoRefreshes(update('comments', lead, 'CRM Deal'), 'CRM Lead', lead)).toEqual([])
  })

  it('a payload without its reference changes nothing', () => {
    expect(docinfoRefreshes({ key: 'comments' }, 'CRM Lead', lead)).toEqual([])
    expect(docinfoRefreshes(undefined, 'CRM Lead', lead)).toEqual([])
    expect(docinfoRefreshes({ doc: { reference_doctype: 'CRM Lead' }, key: 'comments' }, 'CRM Lead', 'undefined')).toEqual([])
  })
})

describe('whatsappMessageIsFor', () => {
  it('compares the reference doctype and name, as Activities.vue', () => {
    const payload = { reference_doctype: 'CRM Deal', reference_name: 'CRM-DEAL-2026-00001' }
    expect(whatsappMessageIsFor(payload, 'CRM Deal', 'CRM-DEAL-2026-00001')).toBe(true)
    expect(whatsappMessageIsFor(payload, 'CRM Deal', 'CRM-DEAL-2026-00002')).toBe(false)
    expect(whatsappMessageIsFor(payload, 'CRM Lead', 'CRM-DEAL-2026-00001')).toBe(false)
    expect(whatsappMessageIsFor({}, 'CRM Deal', 'undefined')).toBe(false)
    expect(whatsappMessageIsFor(null, 'CRM Deal', 'x')).toBe(false)
  })
})

describe('socketForUser (the provider)', () => {
  it('no user, no socket', () => {
    const create = vi.fn()
    const publish = vi.fn()
    socketForUser(null, create, publish)
    expect(create).not.toHaveBeenCalled()
    expect(publish).toHaveBeenCalledWith(null)
  })

  it('signing out closes the client; the next user gets a new one', () => {
    const made: ReturnType<typeof fakeSocket>[] = []
    const create = () => {
      const fake = fakeSocket()
      made.push(fake)
      return fake.socket
    }
    const published: (CrmSocket | null)[] = []
    const publish = (socket: CrmSocket | null) => published.push(socket)

    const stopAda = socketForUser('ada@example.com', create, publish)
    expect(published).toEqual([made[0].socket])
    stopAda()
    expect(made[0].calls.close).toBe(1)
    expect(published.at(-1)).toBeNull()

    socketForUser('grace@example.com', create, publish)
    expect(made).toHaveLength(2)
    expect(published.at(-1)).toBe(made[1].socket)
    expect(made[1].socket).not.toBe(made[0].socket)
    expect(made[1].calls.close).toBe(0)
  })
})
