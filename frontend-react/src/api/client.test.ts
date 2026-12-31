import { AxiosError, type InternalAxiosRequestConfig } from 'axios'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SESSION_UNAVAILABLE } from '@/auth/tokens'
import { call, callGet, callLogout, client, downloadFile, errorMessage, errorMessages, filenameFrom } from './client'

/**
 * The client against a fake axios adapter: what goes on the wire for a table entry, and the
 * interceptor's three duties (the bearer header, one refresh and replay on a 401, sign-out
 * when the refresh is refused). Storage, the page address and `fetch` are stubbed: these tests
 * run in Node, with no DOM.
 */

type Sent = { method?: string; url?: string; params?: unknown; data?: unknown; auth?: unknown }
type Reply = { status: number; data: unknown; headers?: Record<string, string> }

let sent: Sent[]
let replies: ((config: InternalAxiosRequestConfig) => Reply)[]
let store: Map<string, string>
let location: { pathname: string; href: string; protocol: string }

function adapter(config: InternalAxiosRequestConfig) {
  sent.push({
    method: config.method?.toUpperCase(),
    url: config.url,
    params: config.params,
    data: typeof config.data === 'string' ? JSON.parse(config.data) : config.data,
    auth: config.headers.Authorization,
  })
  const reply = (replies.shift() ?? (() => ({ status: 200, data: { message: null } })))(config)
  const response = { statusText: '', headers: {}, ...reply, config }
  if (reply.status >= 400) {
    return Promise.reject(
      new AxiosError(`status ${reply.status}`, 'ERR_BAD_REQUEST', config, null, response),
    )
  }
  return Promise.resolve(response)
}

const AUTH_ERROR = { status: 401, data: { exc_type: 'AuthenticationError', message: 'expired' } }

/** A token whose `user_id` claim the app can read (the signature is never checked here). */
function token(user: string, tag: string) {
  const claims = btoa(JSON.stringify({ user_id: user, exp: Date.now() / 1000 + 300, tag }))
  return `h.${claims}.s`
}

beforeEach(() => {
  sent = []
  replies = []
  store = new Map()
  location = { pathname: '/deals/view', href: 'http://127.0.0.1:5174/deals/view', protocol: 'http:' }
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  })
  vi.stubGlobal('window', { location })
  vi.stubGlobal('document', { cookie: '' })
  client.defaults.adapter = adapter
  store.set('crm:access_token', token('ada@example.com', 'old'))
  store.set('crm:refresh_token', 'refresh-1')
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function stubRefresh(answer: () => Promise<Response>) {
  const fetchMock = vi.fn(answer)
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const refreshed = (access: string, refresh: string) => () =>
  Promise.resolve(
    new Response(JSON.stringify({ message: { access, refresh } }), { status: 200 }),
  )

describe('call', () => {
  it('sends the table’s method and route, with the bearer header, and unwraps `message`', async () => {
    replies.push(() => ({ status: 200, data: { message: { ok: 1 } } }))
    const result = await call('crm.api.user.update_user_role', {
      user: 'ada@example.com',
      new_role: 'Sales Manager',
    })
    expect(result).toEqual({ ok: 1 })
    expect(sent).toEqual([
      {
        method: 'POST',
        url: '/api/v1/users/ada%40example.com/update-role/',
        params: undefined,
        data: { new_role: 'Sales Manager' },
        auth: `Bearer ${store.get('crm:access_token')}`,
      },
    ])
  })

  it('sends a GET route’s inputs as the query string, whichever of the two is called', async () => {
    await call('crm.api.views.get_views', { doctype: 'CRM Lead' })
    await callGet('crm.api.doc.remove_assignments', { doctype: 'CRM Deal', name: 'D-1', assignees: ['x'] })
    expect(sent.map(({ method, url, params, data }) => ({ method, url, params, data }))).toEqual([
      { method: 'GET', url: '/api/v1/views/', params: { doctype: 'CRM Lead' }, data: undefined },
      {
        method: 'POST',
        url: '/api/v1/deals/D-1/remove-assignments/',
        params: undefined,
        data: { assignees: ['x'] },
      },
    ])
  })

  it('refuses an unserved entry without sending anything', async () => {
    await expect(call('frappe.client.get', { doctype: 'WhatsApp Templates', name: 'x' })).rejects.toThrow(
      /not served/,
    )
    expect(sent).toEqual([])
  })

  it('sends the login call without a token, and does not refresh on its 401', async () => {
    const fetchMock = stubRefresh(refreshed('new', 'refresh-2'))
    replies.push(() => ({ status: 401, data: { message: 'Invalid login credentials' } }))
    await expect(call('login', { usr: 'ada@example.com', pwd: 'wrong' })).rejects.toThrow()
    expect(sent).toHaveLength(1)
    expect(sent[0].auth).toBeUndefined()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('sends the guest auth calls without the stored token', async () => {
    await call('frappe.core.doctype.user.user.reset_password', { user: 'ada@example.com' })
    await call('crm.api.accept_invitation', { key: 'invite-key' })
    await call('frappe.core.doctype.user.user.update_password', {
      key: 'reset-key',
      new_password: 'N3w!password',
    })
    expect(sent.map((s) => [s.url, s.auth])).toEqual([
      ['/api/v1/auth/reset-password/', undefined],
      ['/api/v1/auth/accept-invitation/', undefined],
      ['/api/v1/auth/update-password/', undefined],
    ])
  })

  it('keeps a stale token from sending a reset link to the login page', async () => {
    const fetchMock = stubRefresh(() => Promise.resolve(new Response('{}', { status: 401 })))
    replies.push(() => AUTH_ERROR)
    await expect(
      call('frappe.core.doctype.user.user.update_password', {
        key: 'reset-key',
        new_password: 'N3w!password',
      }),
    ).rejects.toThrow()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(location.href).toBe('http://127.0.0.1:5174/deals/view')
  })

  it('sends the token on update_password with the current password, which acts for its user', async () => {
    await call('frappe.core.doctype.user.user.update_password', {
      old_password: 'Old!passw0rd',
      new_password: 'N3w!password',
    })
    expect(sent[0].auth).toMatch(/^Bearer /)
  })
})

describe('a read with a signal', () => {
  it('carries the signal to the request, and sends nothing once it is aborted', async () => {
    let seen: unknown
    replies.push((config) => {
      seen = config.signal
      return { status: 200, data: { message: [] } }
    })
    const live = new AbortController()
    await callGet('crm.api.notifications.get_notifications', {}, { signal: live.signal })
    expect(seen).toBe(live.signal)

    const gone = new AbortController()
    gone.abort()
    await expect(
      callGet('crm.api.notifications.get_notifications', {}, { signal: gone.signal }),
    ).rejects.toThrow()
    expect(sent).toHaveLength(1)
  })
})

describe('the 401 path', () => {
  it('refreshes once, replays the request with the new token, and keeps the rotated pair', async () => {
    const access = token('ada@example.com', 'new')
    const fetchMock = stubRefresh(refreshed(access, 'refresh-2'))
    replies.push(() => AUTH_ERROR)
    replies.push(() => ({ status: 200, data: { message: ['row'] } }))

    const result = await callGet('crm.api.session.get_users')

    expect(result).toEqual(['row'])
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(sent).toHaveLength(2)
    expect(sent[1].url).toBe(sent[0].url)
    expect(sent[1].auth).toBe(`Bearer ${access}`)
    expect(store.get('crm:refresh_token')).toBe('refresh-2')
  })

  it('collapses concurrent 401s into one refresh', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    const fetchMock = stubRefresh(async () => {
      await gate
      return refreshed(token('ada@example.com', 'new'), 'refresh-2')()
    })
    replies.push(() => AUTH_ERROR, () => AUTH_ERROR, () => AUTH_ERROR)

    const calls = [
      callGet('crm.api.session.get_users'),
      callGet('crm.api.views.get_views', { doctype: 'CRM Lead' }),
      callGet('crm.api.notifications.get_notifications'),
    ]
    await vi.waitFor(() => expect(sent).toHaveLength(3))
    release()
    await Promise.all(calls)

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(sent).toHaveLength(6)
  })

  it('gives up after one replay', async () => {
    stubRefresh(refreshed(token('ada@example.com', 'new'), 'refresh-2'))
    replies.push(() => AUTH_ERROR, () => AUTH_ERROR)
    await expect(callGet('crm.api.session.get_users')).rejects.toThrow()
    expect(sent).toHaveLength(2)
  })

  it('does not refresh on a 401 that answers the request itself (WrongPassword)', async () => {
    const fetchMock = stubRefresh(refreshed(token('ada@example.com', 'new'), 'refresh-2'))
    replies.push(() => ({
      status: 401,
      data: { exc_type: 'WrongPassword', message: 'Invalid password' },
    }))
    await expect(
      call('frappe.core.doctype.user.user.update_password', { old_password: 'x', new_password: 'y' }),
    ).rejects.toThrow()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(sent).toHaveLength(1)
    expect(store.get('crm:refresh_token')).toBe('refresh-1')
    expect(location.href).toBe('http://127.0.0.1:5174/deals/view')
  })

  it('still refreshes on a 401 with no exc_type', async () => {
    const fetchMock = stubRefresh(refreshed(token('ada@example.com', 'new'), 'refresh-2'))
    replies.push(() => ({ status: 401, data: '<html>Unauthorized</html>' }))
    replies.push(() => ({ status: 200, data: { message: ['row'] } }))
    await expect(callGet('crm.api.session.get_users')).resolves.toEqual(['row'])
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(sent).toHaveLength(2)
  })

  it('replays with the other tab’s token when the refresh is refused because that tab has refreshed', async () => {
    const access = token('ada@example.com', 'other tab')
    stubRefresh(async () => {
      store.set('crm:access_token', access)
      store.set('crm:refresh_token', 'refresh-2')
      return new Response('{}', { status: 401 })
    })
    replies.push(() => AUTH_ERROR)
    replies.push(() => ({ status: 200, data: { message: ['row'] } }))

    await expect(callGet('crm.api.session.get_users')).resolves.toEqual(['row'])

    expect(sent).toHaveLength(2)
    expect(sent[1].auth).toBe(`Bearer ${access}`)
    expect(store.get('crm:refresh_token')).toBe('refresh-2')
    expect(location.href).toBe('http://127.0.0.1:5174/deals/view')
  })

  it('keeps the session when the refresh could not be asked, says so in place of the token’s sentence, and refreshes on the next request', async () => {
    for (const answer of [
      () => Promise.resolve(new Response('Bad Gateway', { status: 502 })),
      () => Promise.reject(new TypeError('Failed to fetch')),
    ]) {
      stubRefresh(answer)
      sent = []
      // As backend_v2 answers an expired token: the sentence in both places a screen reads.
      const sentence = 'Given token not valid for any token type'
      const _server_messages = JSON.stringify([JSON.stringify({ message: sentence })])
      replies = [() => ({ status: 401, data: { ...AUTH_ERROR.data, message: sentence, _server_messages } })]
      const error = await call('crm.api.session.get_users').catch((e: unknown) => e)
      expect(error).toMatchObject({ response: { status: 401, data: { exc_type: 'AuthenticationError' } } })
      expect(errorMessage(error)).toBe(SESSION_UNAVAILABLE)
      expect(errorMessages(error)).toEqual([SESSION_UNAVAILABLE])
      expect(sent).toHaveLength(1)
      expect(store.get('crm:refresh_token')).toBe('refresh-1')
      expect(location.href).toBe('http://127.0.0.1:5174/deals/view')
    }
    stubRefresh(refreshed(token('ada@example.com', 'new'), 'refresh-2'))
    replies = [() => AUTH_ERROR, () => ({ status: 200, data: { message: 'users' } })]
    expect(await call('crm.api.session.get_users')).toBe('users')
    expect(store.get('crm:refresh_token')).toBe('refresh-2')
  })

  it('clears the tokens and goes to the login page when the refresh is refused', async () => {
    stubRefresh(() => Promise.resolve(new Response('{}', { status: 401 })))
    replies.push(() => AUTH_ERROR)
    await expect(callGet('crm.api.session.get_users')).rejects.toThrow()
    expect(store.has('crm:access_token')).toBe(false)
    expect(store.has('crm:refresh_token')).toBe(false)
    expect(location.href).toBe('/login?redirect=%2Fdeals%2Fview')
    expect(sent).toHaveLength(1)
  })
})

describe('a download whose refresh could not be asked', () => {
  it('says so too, though its answers are read as files', async () => {
    stubRefresh(() => Promise.resolve(new Response('Bad Gateway', { status: 502 })))
    replies.push(() => ({ status: 401, data: new Blob([JSON.stringify(AUTH_ERROR.data)]) }))
    const error = await downloadFile('frappe.desk.reportview.export_query', { doctype: 'CRM Lead' }).catch((e: unknown) => e)
    expect(errorMessage(error)).toBe(SESSION_UNAVAILABLE)
  })
})

describe('callLogout', () => {
  it('sends the stored refresh token', async () => {
    await callLogout()
    expect(sent).toEqual([
      expect.objectContaining({ method: 'POST', url: '/api/v1/auth/logout/', data: { refresh: 'refresh-1' } }),
    ])
  })

  it('with an expired access token, the logout that succeeds carries the newest refresh token', async () => {
    const expired = `h.${btoa(JSON.stringify({ user_id: 'ada@example.com', exp: Date.now() / 1000 - 60 }))}.s`
    store.set('crm:access_token', expired)
    stubRefresh(refreshed(token('ada@example.com', 'new'), 'refresh-2'))
    replies.push(() => AUTH_ERROR)
    replies.push(() => ({ status: 200, data: { message: 'Logged Out' } }))

    await callLogout()

    expect(sent).toHaveLength(2)
    expect(sent[0].data).toEqual({ refresh: 'refresh-1' })
    expect(sent[1].data).toEqual({ refresh: 'refresh-2' })
    expect(store.get('crm:refresh_token')).toBe('refresh-2')
  })
})

describe('downloadFile', () => {
  it('sends the export as a GET with its inputs, and answers the bytes and the file name', async () => {
    replies.push(() => ({
      status: 200,
      data: new Blob(['"Sr","ID"\n']),
      headers: { 'content-disposition': 'attachment; filename="CRM Lead.csv"' },
    }))
    const { blob, filename } = await downloadFile('frappe.desk.reportview.export_query', {
      doctype: 'CRM Lead',
      file_format_type: 'CSV',
      fields: '["name"]',
    })
    expect(filename).toBe('CRM Lead.csv')
    expect(await blob.text()).toBe('"Sr","ID"\n')
    expect(sent[0]).toMatchObject({
      method: 'GET',
      url: '/api/v1/leads/export/',
      params: { file_format_type: 'CSV', fields: '["name"]' },
    })
  })

  it('reads a refusal’s JSON out of the blob, so its sentence can be shown', async () => {
    replies.push(() => ({
      status: 403,
      data: new Blob([JSON.stringify({ message: 'No permission for CRM Lead' })]),
    }))
    const error = await downloadFile('frappe.desk.reportview.export_query', { doctype: 'CRM Lead' }).catch((e) => e)
    expect(errorMessage(error)).toBe('No permission for CRM Lead')
  })
})

describe('filenameFrom', () => {
  it('reads a quoted or bare file name, and answers null without one', () => {
    expect(filenameFrom('attachment; filename="CRM Deal.xlsx"')).toBe('CRM Deal.xlsx')
    expect(filenameFrom('attachment; filename=deals.csv')).toBe('deals.csv')
    expect(filenameFrom('')).toBeNull()
  })
})
