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

    expect(await refreshAccessToken()).toBe(true)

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
    expect(await refreshAccessToken()).toBe(false)
    expect(getRefreshToken()).toBe('r1')
    expect(cookieWrites).toEqual([])
  })
})
