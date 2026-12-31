import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearTokens, getRefreshToken, refreshAccessToken, setTokens } from './tokens'

/**
 * Token storage, the refresh call, and the private-file cookie, which must be written and
 * cleared exactly as `frontend/src/auth/tokens.js` does. `document.cookie` is a setter in a
 * browser; here every write is recorded as the string the browser would receive.
 */

let store: Map<string, string>
let cookieWrites: string[]
let location: { protocol: string }

beforeEach(() => {
  store = new Map()
  cookieWrites = []
  location = { protocol: 'http:' }
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  })
  vi.stubGlobal('window', { location })
  vi.stubGlobal('document', {
    set cookie(value: string) {
      cookieWrites.push(value)
    },
    get cookie() {
      return ''
    },
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('the private-file cookie', () => {
  it('is written with the access token, scoped to /private/files', () => {
    setTokens({ access: 'a.b.c', refresh: 'r1' })
    expect(cookieWrites).toEqual(['access_token=a.b.c; path=/private/files; SameSite=Lax'])
  })

  it('is Secure on https', () => {
    location.protocol = 'https:'
    setTokens({ access: 'a.b.c' })
    expect(cookieWrites).toEqual(['access_token=a.b.c; path=/private/files; SameSite=Lax; Secure'])
  })

  it('is not touched when no access token comes', () => {
    setTokens({ refresh: 'r1' })
    expect(cookieWrites).toEqual([])
  })

  it('is cleared with the tokens', () => {
    store.set('crm:access_token', 'a.b.c')
    store.set('crm:refresh_token', 'r1')
    clearTokens()
    expect(store.size).toBe(0)
    expect(cookieWrites).toEqual([
      'access_token=; path=/private/files; Max-Age=0; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax',
    ])
  })

  it('is rewritten on a refresh, with the new token', async () => {
    store.set('crm:refresh_token', 'r1')
    const fetchMock = vi.fn(() =>
      Promise.resolve(
        new Response(JSON.stringify({ message: { access: 'new.access.t', refresh: 'r2' } }), {
          status: 200,
        }),
      ),
    )
    vi.stubGlobal('fetch', fetchMock)

    expect(await refreshAccessToken()).toBe('refreshed')

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/auth/token/refresh/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh: 'r1' }),
    })
    // The refresh token rotates (API_CONTRACT §2).
    expect(getRefreshToken()).toBe('r2')
    expect(cookieWrites).toEqual(['access_token=new.access.t; path=/private/files; SameSite=Lax'])
  })

  it('is left alone when the refresh is refused', async () => {
    store.set('crm:refresh_token', 'r1')
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('{}', { status: 401 })))
    expect(await refreshAccessToken()).toBe('refused')
    expect(getRefreshToken()).toBe('r1')
    expect(cookieWrites).toEqual([])
  })
})

describe('what a failed refresh says', () => {
  const outcome = async (answer: () => Promise<Response>) => {
    store.set('crm:refresh_token', 'r1')
    vi.stubGlobal('fetch', answer)
    return refreshAccessToken()
  }

  it('is a refusal for a 4xx other than 429', async () => {
    for (const status of [400, 401, 403, 417])
      expect(await outcome(async () => new Response('{}', { status })), String(status)).toBe('refused')
  })

  it('is no answer for a 5xx, a 429, a lost connection or an answer that is not the backend’s', async () => {
    for (const status of [429, 500, 502, 503])
      expect(await outcome(async () => new Response('{}', { status })), String(status)).toBe('unavailable')
    expect(await outcome(() => Promise.reject(new TypeError('Failed to fetch')))).toBe('unavailable')
    expect(await outcome(async () => new Response('<html></html>', { status: 200 }))).toBe('unavailable')
    expect(getRefreshToken()).toBe('r1')
  })

  it('is a refusal with no refresh token to send', async () => {
    expect(await refreshAccessToken()).toBe('refused')
  })
})

/**
 * Two tabs share the stored pair, and backend_v2 blacklists a refresh token once it is spent
 * (`ROTATE_REFRESH_TOKENS`, `BLACKLIST_AFTER_ROTATION`). "The other tab" here is a write to the
 * same storage.
 */
describe('a refresh while another tab refreshes', () => {
  const otherTabRefreshes = () => {
    store.set('crm:access_token', 'other.access.t')
    store.set('crm:refresh_token', 'r2')
  }
  const answer = (status: number, message?: object) =>
    new Response(JSON.stringify(message ? { message } : {}), { status })

  /** `navigator.locks` with the lock held by the other tab until `release`. */
  function heldLock() {
    let release!: () => void
    const held = new Promise<void>((resolve) => (release = resolve))
    const request = vi.fn(async (_name: string, work: () => unknown) => {
      await held
      return work()
    })
    vi.stubGlobal('navigator', { locks: { request } })
    return { release, request }
  }

  beforeEach(() => {
    store.set('crm:access_token', 'old.access.t')
    store.set('crm:refresh_token', 'r1')
    vi.stubGlobal('navigator', {})
  })

  it('counts as refreshed when refused because the other tab has stored a new pair', async () => {
    vi.stubGlobal('fetch', async () => {
      otherTabRefreshes()
      return answer(401)
    })
    expect(await refreshAccessToken()).toBe('refreshed')
    expect(store.get('crm:access_token')).toBe('other.access.t')
    expect(getRefreshToken()).toBe('r2')
  })

  it('is still a failure when refused with the same token stored, or none', async () => {
    vi.stubGlobal('fetch', async () => answer(401))
    expect(await refreshAccessToken()).toBe('refused')

    vi.stubGlobal('fetch', async () => {
      store.clear()
      return answer(401)
    })
    expect(await refreshAccessToken()).toBe('refused')
  })

  it('says a server error and a network failure were no answer, not a refusal', async () => {
    vi.stubGlobal('fetch', async () => {
      otherTabRefreshes()
      return answer(502)
    })
    expect(await refreshAccessToken()).toBe('unavailable')

    store.set('crm:refresh_token', 'r1')
    vi.stubGlobal('fetch', async () => {
      otherTabRefreshes()
      throw new TypeError('Failed to fetch')
    })
    expect(await refreshAccessToken()).toBe('unavailable')
  })

  it('sends nothing when the token changed while it waited for the lock', async () => {
    const lock = heldLock()
    const fetchMock = vi.fn(async () => answer(401))
    vi.stubGlobal('fetch', fetchMock)

    const refreshing = refreshAccessToken()
    otherTabRefreshes()
    lock.release()

    expect(await refreshing).toBe('refreshed')
    expect(lock.request).toHaveBeenCalledWith('crm:refresh', expect.any(Function))
    expect(fetchMock).not.toHaveBeenCalled()
    expect(getRefreshToken()).toBe('r2')
  })

  it('sends nothing and fails when the other tab signed out while it waited', async () => {
    const lock = heldLock()
    const fetchMock = vi.fn(async () => answer(401))
    vi.stubGlobal('fetch', fetchMock)

    const refreshing = refreshAccessToken()
    store.clear()
    lock.release()

    expect(await refreshing).toBe('refused')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('refreshes under the lock when nothing changed, once for concurrent callers', async () => {
    const lock = heldLock()
    const fetchMock = vi.fn(async () => answer(200, { access: 'new.access.t', refresh: 'r2' }))
    vi.stubGlobal('fetch', fetchMock)

    const both = Promise.all([refreshAccessToken(), refreshAccessToken()])
    lock.release()

    expect(await both).toEqual(['refreshed', 'refreshed'])
    expect(lock.request).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(getRefreshToken()).toBe('r2')
  })

  it('refreshes without the lock when there is none, or the browser refuses it', async () => {
    const fetchMock = vi.fn(async () => answer(200, { access: 'new.access.t', refresh: 'r2' }))
    vi.stubGlobal('fetch', fetchMock)
    expect(await refreshAccessToken()).toBe('refreshed')

    vi.stubGlobal('navigator', { locks: { request: async () => Promise.reject(new Error('refused')) } })
    expect(await refreshAccessToken()).toBe('refreshed')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})

/**
 * Who the route guard sees, decided as `frontend/src/stores/session.js` decides `user`: from
 * the access token when first asked, then only on sign-in and sign-out. Each test loads the
 * module afresh, as a page load does.
 */
describe('the session decision', () => {
  const NOW = Date.UTC(2026, 11, 14, 12, 0, 0)

  function jwt(claims: Record<string, unknown>): string {
    const part = (value: object) => btoa(JSON.stringify(value)).replace(/=+$/, '')
    return `${part({ alg: 'HS256', typ: 'JWT' })}.${part(claims)}.signature`
  }

  /** An access token for `user` that expires `seconds` from now (negative: already expired). */
  function access(user: string, seconds: number): string {
    return jwt({ user_id: user, exp: Math.floor(NOW / 1000) + seconds })
  }

  async function freshModule() {
    vi.resetModules()
    return import('./tokens')
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('is signed in at load with a valid access token', async () => {
    store.set('crm:access_token', access('ada@example.com', 300))
    const tokens = await freshModule()
    expect(tokens.isAuthenticated()).toBe(true)
    expect(tokens.getSessionUser()).toBe('ada@example.com')
  })

  it('stays signed in when the access token expires in an open tab', async () => {
    store.set('crm:access_token', access('ada@example.com', 300))
    store.set('crm:refresh_token', 'r1')
    const tokens = await freshModule()
    expect(tokens.isAuthenticated()).toBe(true)

    vi.setSystemTime(NOW + 10 * 60 * 1000)
    // The guard lets the navigation through; the screen's first request refreshes.
    expect(tokens.isAuthenticated()).toBe(true)
    expect(tokens.getSessionUser()).toBe('ada@example.com')
  })

  it('is nobody while the access token is expired and not yet renewed', async () => {
    store.set('crm:access_token', access('ada@example.com', -1))
    store.set('crm:refresh_token', 'r1')
    const tokens = await freshModule()
    expect(tokens.isAuthenticated()).toBe(false)
  })

  describe('a page load with an expired access token and a refresh token', () => {
    const load = async () => {
      store.set('crm:access_token', access('ada@example.com', -1))
      store.set('crm:refresh_token', 'r1')
      return freshModule()
    }

    it('is renewed, and is then signed in', async () => {
      const tokens = await load()
      const fetchMock = vi.fn(async () =>
        new Response(JSON.stringify({ message: { access: access('ada@example.com', 300), refresh: 'r2' } }), { status: 200 }),
      )
      vi.stubGlobal('fetch', fetchMock)
      expect(tokens.sessionNeedsRefresh()).toBe(true)
      expect(await tokens.resumeSession()).toBe('ready')
      expect(fetchMock).toHaveBeenCalledTimes(1)
      expect(tokens.getSessionUser()).toBe('ada@example.com')
      expect(tokens.getRefreshToken()).toBe('r2')
    })

    it('is signed in with the pair another tab stored meanwhile', async () => {
      const tokens = await load()
      vi.stubGlobal('fetch', async () => {
        store.set('crm:access_token', access('ada@example.com', 300))
        store.set('crm:refresh_token', 'r2')
        return new Response('{}', { status: 401 })
      })
      expect(await tokens.resumeSession()).toBe('ready')
      expect(tokens.getSessionUser()).toBe('ada@example.com')
    })

    it('is nobody, with nothing stored, when the refresh is refused', async () => {
      const tokens = await load()
      vi.stubGlobal('fetch', async () => new Response('{}', { status: 401 }))
      expect(await tokens.resumeSession()).toBe('ready')
      expect(tokens.isAuthenticated()).toBe(false)
      expect(store.size).toBe(0)
    })

    it('keeps the pair when the refresh could not be asked, and can ask again', async () => {
      const tokens = await load()
      for (const status of [429, 502]) {
        vi.stubGlobal('fetch', async () => new Response('{}', { status }))
        expect(await tokens.resumeSession()).toBe('unavailable')
        expect(tokens.getRefreshToken()).toBe('r1')
      }
      vi.stubGlobal('fetch', async () =>
        new Response(JSON.stringify({ message: { access: access('ada@example.com', 300), refresh: 'r2' } }), { status: 200 }),
      )
      expect(await tokens.resumeSession()).toBe('ready')
      expect(tokens.isAuthenticated()).toBe(true)
    })

    it('does not wait for ever for an answer, and takes one that comes late', async () => {
      const tokens = await load()
      vi.useFakeTimers({ now: NOW })
      let answer!: (response: Response) => void
      const fetchMock = vi.fn(() => new Promise<Response>((resolve) => (answer = resolve)))
      vi.stubGlobal('fetch', fetchMock)
      const first = tokens.resumeSession()
      await vi.advanceTimersByTimeAsync(20_000)
      expect(await first).toBe('unavailable')

      const again = tokens.resumeSession()
      answer(new Response(JSON.stringify({ message: { access: access('ada@example.com', 300), refresh: 'r2' } }), { status: 200 }))
      expect(await again).toBe('ready')
      expect(fetchMock).toHaveBeenCalledTimes(1)
      expect(tokens.isAuthenticated()).toBe(true)
    })
  })

  it('asks nothing at load with a good access token, or with no refresh token', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    store.set('crm:access_token', access('ada@example.com', 300))
    store.set('crm:refresh_token', 'r1')
    expect(await (await freshModule()).resumeSession()).toBe('ready')
    store.clear()
    store.set('crm:access_token', access('ada@example.com', -1))
    expect(await (await freshModule()).resumeSession()).toBe('ready')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('is nobody at load with a Guest token or no token', async () => {
    store.set('crm:access_token', access('Guest', 300))
    expect((await freshModule()).isAuthenticated()).toBe(false)
    store.clear()
    expect((await freshModule()).isAuthenticated()).toBe(false)
  })

  it('sees the user in the same call that stores the tokens at sign-in', async () => {
    const tokens = await freshModule()
    expect(tokens.isAuthenticated()).toBe(false)
    tokens.setTokens({ access: access('grace@example.com', 300), refresh: 'r1' })
    expect(tokens.isAuthenticated()).toBe(true)
    expect(tokens.getSessionUser()).toBe('grace@example.com')
  })

  it('sees nobody once the tokens are cleared (sign-out, or a failed refresh)', async () => {
    store.set('crm:access_token', access('ada@example.com', 300))
    store.set('crm:refresh_token', 'r1')
    const tokens = await freshModule()
    expect(tokens.isAuthenticated()).toBe(true)
    tokens.clearTokens()
    expect(tokens.isAuthenticated()).toBe(false)
  })

  it('stays signed in after an expired token is refreshed', async () => {
    store.set('crm:access_token', access('ada@example.com', 300))
    store.set('crm:refresh_token', 'r1')
    const tokens = await freshModule()
    tokens.getSessionUser()
    vi.setSystemTime(NOW + 10 * 60 * 1000)
    const renewed = jwt({ user_id: 'ada@example.com', exp: Math.floor(NOW / 1000) + 900 })
    vi.stubGlobal('fetch', () =>
      Promise.resolve(
        new Response(JSON.stringify({ message: { access: renewed, refresh: 'r2' } }), {
          status: 200,
        }),
      ),
    )
    expect(await tokens.refreshAccessToken()).toBe('refreshed')
    expect(tokens.getSessionUser()).toBe('ada@example.com')
  })

  describe('when another tab writes to the shared storage', () => {
    let listeners: Set<(event: { key: string | null }) => void>

    beforeEach(() => {
      listeners = new Set()
      vi.stubGlobal('window', {
        location,
        addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
        removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
      })
      store.set('crm:access_token', access('ada@example.com', 300))
      store.set('crm:refresh_token', 'r1')
    })

    /** The other tab's write, then the event the browser sends this one. */
    const otherTab = (write: () => void, key: string | null = 'crm:access_token') => {
      write()
      for (const listener of listeners) listener({ key })
    }

    async function watched() {
      const tokens = await freshModule()
      expect(tokens.getSessionUser()).toBe('ada@example.com')
      const onChange = vi.fn()
      const stop = tokens.onSessionReplaced(onChange)
      return { tokens, onChange, stop }
    }

    it('says so for another user, a sign-out and a cleared storage', async () => {
      for (const [write, key] of [
        [() => store.set('crm:access_token', access('grace@example.com', 300)), 'crm:access_token'],
        [() => store.delete('crm:access_token'), 'crm:access_token'],
        [() => store.clear(), null],
      ] as const) {
        store.set('crm:access_token', access('ada@example.com', 300))
        const { onChange, stop } = await watched()
        otherTab(write, key)
        expect(onChange).toHaveBeenCalledTimes(1)
        stop()
        expect(listeners.size).toBe(0)
      }
    })

    it('says nothing for a new pair of the same user, though it is read after it expired', async () => {
      const { onChange } = await watched()
      otherTab(() => store.set('crm:access_token', access('ada@example.com', 900)))
      otherTab(() => store.set('crm:refresh_token', 'r2'), 'crm:refresh_token')
      vi.setSystemTime(NOW + 60 * 60 * 1000)
      otherTab(() => {})
      otherTab(() => {}, 'crm:theme')
      expect(onChange).not.toHaveBeenCalled()
    })

    describe('in a tab that shows no user', () => {
      /** Another tab's sign-in, as this tab hears of it. */
      const signIn = (user = 'grace@example.com') => otherTab(() => store.set('crm:access_token', access(user, 300)))

      async function guestAt(pathname: string) {
        store.clear()
        Object.assign(location, { pathname })
        const tokens = await freshModule()
        expect(tokens.getSessionUser()).toBeNull()
        const onChange = vi.fn()
        tokens.onSessionReplaced(onChange)
        return { tokens, onChange }
      }

      it('says so on the sign-in page once another tab signs in, though told after the token expired', async () => {
        for (const seconds of [300, -60]) {
          const { onChange } = await guestAt('/login')
          otherTab(() => store.set('crm:access_token', access('grace@example.com', seconds)))
          expect(onChange).toHaveBeenCalledTimes(1)
        }
      })

      it('says nothing on the sign-in page for a sign-out, a Guest token or another key', async () => {
        const { onChange } = await guestAt('/login')
        otherTab(() => {})
        otherTab(() => store.clear(), null)
        signIn('Guest')
        store.set('crm:access_token', access('grace@example.com', 300))
        otherTab(() => {}, 'crm:theme')
        expect(onChange).not.toHaveBeenCalled()
      })

      it('says nothing on the pages where a password is being chosen', async () => {
        for (const page of ['/update-password', '/accept-invitation', '/forgot-password']) {
          const { onChange } = await guestAt(page)
          signIn()
          expect(onChange, page).not.toHaveBeenCalled()
        }
      })

      it('waits for this tab’s own sign-in, whose session then stands', async () => {
        const { tokens, onChange } = await guestAt('/login')
        await tokens.whileSigningIn(async () => {
          signIn()
          expect(onChange).not.toHaveBeenCalled()
          tokens.setTokens({ access: access('ada@example.com', 300), refresh: 'r9' })
        })
        expect(onChange).not.toHaveBeenCalled()
        expect(tokens.getSessionUser()).toBe('ada@example.com')
      })

      it('says so once this tab’s own sign-in is refused, and hands on the refusal', async () => {
        const { tokens, onChange } = await guestAt('/login')
        const refused = tokens.whileSigningIn(async () => {
          signIn()
          throw new Error('refused')
        })
        await expect(refused).rejects.toThrow('refused')
        expect(onChange).toHaveBeenCalledTimes(1)
        await expect(tokens.whileSigningIn(() => Promise.reject(new Error('again')))).rejects.toThrow('again')
        expect(onChange).toHaveBeenCalledTimes(1)
      })
    })
  })
})
