/**
 * The realtime client: `frontend/tests/unit/socket.test.js`, ported case by case, and the
 * cases the React port adds (the address, a client closed while a refresh is in flight,
 * handlers and subscriptions across a reconnect).
 *
 * Reconnect and re-subscribe are invisible in normal use and only show up as "realtime
 * quietly stopped working after the backend restarted", so they are tested here against a
 * fake WebSocket rather than left to be discovered in production.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const tokens = vi.hoisted(() => ({
  access: 'header.payload.signature' as string | null,
  refreshed: true,
  refreshCalls: 0,
  /** When set, the refresh waits for the test to call it. */
  hold: null as null | ((release: () => void) => void),
}))

vi.mock('@/auth/tokens', () => ({
  getAccessToken: () => tokens.access,
  refreshAccessToken: async () => {
    tokens.refreshCalls += 1
    if (tokens.hold) await new Promise<void>((resolve) => tokens.hold!(resolve))
    return tokens.refreshed ? 'refreshed' : 'unavailable'
  },
}))

type Frame = { event: string; args?: unknown[] }

let sockets: FakeWebSocket[] = []

/** Just enough WebSocket to drive the client, with the transitions under our control. */
class FakeWebSocket {
  static CONNECTING = 0
  static OPEN = 1
  static CLOSED = 3

  url: string
  readyState = 0
  sent: Frame[] = []
  closeCalls = 0
  onopen?: () => void
  onmessage?: ((event: { data: string }) => void) | null
  onclose?: (event: { code: number }) => unknown
  onerror?: () => void

  constructor(url: string) {
    this.url = url
    sockets.push(this)
  }

  send(data: string) {
    this.sent.push(JSON.parse(data))
  }

  close() {
    this.closeCalls += 1
    this.readyState = FakeWebSocket.CLOSED
  }

  // -- test-side drivers --
  open() {
    this.readyState = FakeWebSocket.OPEN
    this.onopen?.()
  }

  deliver(frame: unknown) {
    this.onmessage?.({ data: JSON.stringify(frame) })
  }

  drop(code = 1006) {
    this.readyState = FakeWebSocket.CLOSED
    return this.onclose?.({ code })
  }
}

let initSocket: typeof import('./socket').initSocket
const last = () => sockets[sockets.length - 1]

beforeEach(async () => {
  sockets = []
  tokens.access = 'header.payload.signature'
  tokens.refreshed = true
  tokens.refreshCalls = 0
  tokens.hold = null
  vi.stubGlobal('WebSocket', FakeWebSocket)
  vi.stubGlobal('window', { location: { protocol: 'http:', host: 'localhost:8080' } })
  vi.useFakeTimers()
  vi.resetModules()
  ;({ initSocket } = await import('./socket'))
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('event surface', () => {
  it('keeps socket.io’s on/off/emit shape so no component changes', () => {
    const socket = initSocket()
    expect(typeof socket.on).toBe('function')
    expect(typeof socket.off).toBe('function')
    expect(typeof socket.emit).toBe('function')
  })

  it('delivers an event to its handler', () => {
    const socket = initSocket()
    const seen: unknown[] = []
    socket.on('crm_notification', (payload) => seen.push(payload))
    sockets[0].open()
    sockets[0].deliver({ event: 'crm_notification', message: null })
    expect(seen).toEqual([null])
  })

  it('off(event) removes every handler for that event', () => {
    const socket = initSocket()
    const seen: number[] = []
    socket.on('crm_notification', () => seen.push(1))
    socket.on('crm_notification', () => seen.push(2))
    socket.off('crm_notification')
    sockets[0].open()
    sockets[0].deliver({ event: 'crm_notification' })
    expect(seen).toEqual([])
  })

  it('off(event, handler) removes only that handler', () => {
    const socket = initSocket()
    const seen: number[] = []
    const first = () => seen.push(1)
    socket.on('docinfo_update', first)
    socket.on('docinfo_update', () => seen.push(2))
    socket.off('docinfo_update', first)
    sockets[0].open()
    sockets[0].deliver({ event: 'docinfo_update' })
    expect(seen).toEqual([2])
  })

  it('a throwing handler does not stop the others', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const socket = initSocket()
    const seen: string[] = []
    socket.on('crm_notification', () => {
      throw new Error('boom')
    })
    socket.on('crm_notification', () => seen.push('ran'))
    sockets[0].open()
    sockets[0].deliver({ event: 'crm_notification' })
    expect(seen).toEqual(['ran'])
  })

  it('treats refetch_resource as an ordinary event, which nothing listens to', () => {
    // Vue reloaded a frappe-ui cached resource here; backend_v2 never publishes the event, so
    // it is dispatched like any other and has no handler.
    const socket = initSocket()
    const seen: unknown[] = []
    socket.on('refetch_resource', (payload) => seen.push(payload))
    sockets[0].open()
    sockets[0].deliver({ event: 'refetch_resource', message: { cache_key: 'some-key' } })
    expect(seen).toEqual([{ cache_key: 'some-key' }])
  })

  it('ignores a malformed frame instead of throwing', () => {
    initSocket()
    sockets[0].open()
    expect(() => sockets[0].onmessage!({ data: '}{' })).not.toThrow()
  })
})

describe('emit', () => {
  it('sends doc_subscribe in the shape the consumer parses', () => {
    const socket = initSocket()
    sockets[0].open()
    socket.emit('doc_subscribe', 'CRM Lead', 'CRM-LEAD-0001')
    expect(sockets[0].sent).toEqual([{ event: 'doc_subscribe', args: ['CRM Lead', 'CRM-LEAD-0001'] }])
  })

  it('drops an emit while the socket is down rather than throwing', () => {
    const socket = initSocket()
    expect(() => socket.emit('doc_subscribe', 'CRM Lead', 'x')).not.toThrow()
    expect(sockets[0].sent).toEqual([])
  })

  it('sends a subscription made before the socket opened once it opens', () => {
    const socket = initSocket()
    socket.emit('doc_subscribe', 'CRM Deal', 'CRM-DEAL-0001')
    sockets[0].open()
    expect(sockets[0].sent).toEqual([{ event: 'doc_subscribe', args: ['CRM Deal', 'CRM-DEAL-0001'] }])
  })
})

describe('reconnect', () => {
  it('reconnects after an unexpected close', () => {
    initSocket()
    sockets[0].open()
    sockets[0].drop()
    vi.runOnlyPendingTimers()
    expect(sockets).toHaveLength(2)
  })

  it('backs off — each successive attempt waits longer', async () => {
    // Full jitter means the delay is random within a growing window, so the property to
    // assert is the *ceiling*, not an exact value. Pin Math.random to its maximum and the
    // window itself becomes observable.
    //
    // The sockets are never opened and the refresh always fails, which is what a backend
    // that is simply down looks like — and the only path where the counter keeps
    // climbing. A successful open resets it, on purpose.
    vi.spyOn(Math, 'random').mockReturnValue(0.999999)
    tokens.refreshed = false
    initSocket()

    const delays: number[] = []
    for (let i = 0; i < 3; i++) {
      await last().drop()
      delays.push(nextDelay())
    }
    expect(delays[1]).toBeGreaterThan(delays[0])
    expect(delays[2]).toBeGreaterThan(delays[1])
  })

  it('starts at one second and doubles', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.999999)
    tokens.refreshed = false
    initSocket()
    const delays: number[] = []
    for (let i = 0; i < 3; i++) {
      await last().drop()
      delays.push(nextDelay())
    }
    // The timer is set to 0.999999 of the window, which fake timers round down by a millisecond.
    expect(delays.map((ms) => Math.round(ms / 1000) * 1000)).toEqual([1000, 2000, 4000])
  })

  it('caps the backoff so it keeps trying', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.999999)
    tokens.refreshed = false
    initSocket()
    for (let i = 0; i < 12; i++) {
      await last().drop()
      vi.runOnlyPendingTimers()
    }
    await last().drop()
    expect(nextDelay()).toBeLessThanOrEqual(30000)
  })

  it('a successful connection resets the backoff', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.999999)
    tokens.refreshed = false
    initSocket()
    for (let i = 0; i < 4; i++) {
      await last().drop()
      vi.runOnlyPendingTimers()
    }
    await last().drop()
    const grown = nextDelay()

    last().open()
    last().drop()
    expect(nextDelay()).toBeLessThan(grown)
  })

  it('re-subscribes to open documents on reconnect', () => {
    // The one that matters. Group membership dies with the connection, so without this
    // a reconnected client looks live and receives nothing.
    //
    // The doctype deliberately contains a space, because every CRM doctype does. An
    // earlier draft keyed the subscription set on `${doctype} ${name}` and split on the
    // space, which turned "CRM Lead" into a doctype of "CRM" on replay.
    const socket = initSocket()
    sockets[0].open()
    socket.emit('doc_subscribe', 'CRM Lead', 'CRM-LEAD-0001')

    sockets[0].drop()
    vi.runOnlyPendingTimers()
    sockets[1].open()

    expect(sockets[1].sent).toEqual([{ event: 'doc_subscribe', args: ['CRM Lead', 'CRM-LEAD-0001'] }])
  })

  it('does not re-subscribe to a document the user has closed', () => {
    const socket = initSocket()
    sockets[0].open()
    socket.emit('doc_subscribe', 'CRM Lead', 'CRM-LEAD-0001')
    socket.emit('doc_unsubscribe', 'CRM Lead', 'CRM-LEAD-0001')

    sockets[0].drop()
    vi.runOnlyPendingTimers()
    sockets[1].open()

    expect(sockets[1].sent).toEqual([])
  })

  it('keeps its handlers across a reconnect', () => {
    const socket = initSocket()
    const seen: unknown[] = []
    socket.on('docinfo_update', (payload) => seen.push(payload))
    sockets[0].open()
    sockets[0].drop()
    vi.runOnlyPendingTimers()
    sockets[1].open()
    sockets[1].deliver({ event: 'docinfo_update', message: { key: 'comments' } })
    expect(seen).toEqual([{ key: 'comments' }])
  })

  it('tells its listeners it connected and disconnected', () => {
    const socket = initSocket()
    const seen: string[] = []
    socket.on('connect', () => seen.push('connect'))
    socket.on('disconnect', () => seen.push('disconnect'))
    expect(socket.connected).toBe(false)
    sockets[0].open()
    expect(socket.connected).toBe(true)
    sockets[0].drop()
    expect(socket.connected).toBe(false)
    expect(seen).toEqual(['connect', 'disconnect'])
  })

  it('does not reconnect after an explicit close', () => {
    const socket = initSocket()
    sockets[0].open()
    socket.close()
    sockets[0].drop()
    vi.runOnlyPendingTimers()
    expect(sockets).toHaveLength(1)
  })

  it('a socket still connecting is closed once it opens, not mid-handshake', () => {
    // The browser logs the address of a socket closed while connecting, token and all.
    const socket = initSocket()
    const seen: string[] = []
    socket.on('connect', () => seen.push('connect'))
    socket.emit('doc_subscribe', 'CRM Lead', 'CRM-LEAD-0001')
    socket.close()
    expect(sockets[0].closeCalls).toBe(0)
    sockets[0].open()
    expect(sockets[0].closeCalls).toBe(1)
    expect(sockets[0].sent).toEqual([])
    expect(seen).toEqual([])
    sockets[0].drop(1000)
    vi.runOnlyPendingTimers()
    expect(sockets).toHaveLength(1)
  })

  it('a close cancels a reconnect already scheduled', async () => {
    tokens.refreshed = false
    const socket = initSocket()
    sockets[0].open()
    await sockets[0].drop()
    socket.close()
    vi.runOnlyPendingTimers()
    expect(sockets).toHaveLength(1)
  })

  it('a close during a refresh still in flight opens no socket when it answers', async () => {
    // Signing out closes the client while the handshake's refresh may still be waiting. The
    // refresh then answers (for the next user to sign in on this tab, say), and a client
    // that connected now would open a socket nobody owns, with that user's token.
    let release: () => void = () => {}
    tokens.hold = (r) => {
      release = r
    }
    const socket = initSocket()
    const closing = sockets[0].drop(1006)
    socket.close()
    release()
    await closing
    vi.runOnlyPendingTimers()
    expect(tokens.refreshCalls).toBe(1)
    expect(sockets).toHaveLength(1)
  })
})

describe('authentication', () => {
  it('does not connect at all without a token', () => {
    tokens.access = null
    initSocket()
    expect(sockets).toHaveLength(0)
  })

  it('puts the token in the query string', () => {
    initSocket()
    expect(sockets[0].url).toContain('token=header.payload.signature')
  })

  it('connects to /ws/realtime on the page’s own host, ws or wss as the page', () => {
    initSocket()
    expect(sockets[0].url).toBe('ws://localhost:8080/ws/realtime?token=header.payload.signature')
    vi.stubGlobal('window', { location: { protocol: 'https:', host: 'crm.example.org' } })
    initSocket()
    expect(sockets[1].url).toBe('wss://crm.example.org/ws/realtime?token=header.payload.signature')
  })

  it('encodes the token for the query string', () => {
    tokens.access = 'a+b/c=d'
    initSocket()
    expect(sockets[0].url).toMatch(/\?token=a%2Bb%2Fc%3Dd$/)
  })

  it('refreshes and retries when the server rejects the token', async () => {
    // Close code 4001 is CLOSE_UNAUTHENTICATED in backend_v2/notifications/consumers.py.
    // Retrying with the same token would spin forever, so the client refreshes first.
    initSocket()
    sockets[0].open()
    await sockets[0].drop(4001)
    expect(tokens.refreshCalls).toBe(1)
    expect(sockets).toHaveLength(2)
  })

  it('treats a handshake that never opened as an auth failure', async () => {
    // The realistic case. The server rejects *before* accepting, so its 4001 never
    // reaches the browser — an expired token arrives here as a plain 1006 on a socket
    // that never opened. Keying only on 4001 would leave the refresh path dead.
    initSocket()
    await sockets[0].drop(1006)
    expect(tokens.refreshCalls).toBe(1)
    expect(sockets).toHaveLength(2)
  })

  it('connects again with the refreshed token, not the expired one', async () => {
    tokens.access = 'expired.token.sig'
    initSocket()
    tokens.hold = (release) => {
      tokens.access = 'fresh.token.sig'
      release()
    }
    await sockets[0].drop(1006)
    expect(sockets[1].url).toContain('token=fresh.token.sig')
  })

  it('backs off instead of tight-looping when the refresh fails', async () => {
    tokens.refreshed = false
    initSocket()
    sockets[0].open()
    await sockets[0].drop(4001)
    // No immediate retry...
    expect(sockets).toHaveLength(1)
    // ...but it does come back, because this also looks like a restarting backend.
    vi.runOnlyPendingTimers()
    expect(sockets).toHaveLength(2)
  })

  it('does not refresh twice for one reconnect attempt', async () => {
    initSocket()
    sockets[0].open()
    await sockets[0].drop(4001)
    await sockets[1].drop(4001)
    expect(tokens.refreshCalls).toBe(1)
    expect(sockets).toHaveLength(2)
  })

  it('refreshes again on a later delayed attempt', async () => {
    // A token that expires during a long outage must still be renewed.
    initSocket()
    sockets[0].open()
    await sockets[0].drop(4001)
    await sockets[1].drop(1006)
    vi.runOnlyPendingTimers()
    await sockets[2].drop(1006)
    expect(tokens.refreshCalls).toBe(2)
  })
})

/** The delay of the single pending reconnect timer. */
function nextDelay() {
  if (!vi.getTimerCount()) return 0
  // vitest exposes no delay introspection, so measure it: advance until the timer fires.
  let elapsed = 0
  while (vi.getTimerCount() > 0 && elapsed < 60000) {
    vi.advanceTimersByTime(1)
    elapsed += 1
  }
  return elapsed
}
