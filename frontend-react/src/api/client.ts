import axios, {
  type AxiosError,
  type AxiosInstance,
  type InternalAxiosRequestConfig,
} from 'axios'
import { loginHref } from '@/auth/loginRedirect'
import { SESSION_UNAVAILABLE, clearTokens, getAccessToken, getRefreshToken, refreshAccessToken } from '@/auth/tokens'
import { resolveRoute, type Inputs, type RoutePath } from './routes'

/**
 * The single HTTP client. This is the React equivalent of `frontend/src/auth/jwtRequest.js`,
 * which patched `frappe-ui`'s request layer; here the same three responsibilities live in
 * axios interceptors:
 *
 *   1. attach `Authorization: Bearer <access>`
 *   2. on 401, refresh once and replay the original request
 *   3. on a refused refresh, clear tokens and bounce to login (one that could not be asked,
 *      for the network or a 5xx, keeps them: VUE_DIVERGENCES 82)
 *
 * CSRF handling is deliberately absent: it existed to protect cookie auth, and there are
 * no cookies any more.
 */
export const client: AxiosInstance = axios.create({ baseURL: '/' })

/**
 * `_retried` marks a config that has already been replayed, so a second 401 gives up;
 * `_anonymous` one that carries no token and is never refreshed (the login call).
 */
type RetriableConfig = InternalAxiosRequestConfig & { _retried?: boolean; _anonymous?: boolean }

client.interceptors.request.use((config: RetriableConfig) => {
  const token = getAccessToken()
  if (token && !config._anonymous) config.headers.Authorization = `Bearer ${token}`
  return config
})

client.interceptors.response.use(
  (response) => response,
  async (error: AxiosError<FrappeErrorBody>) => {
    const config = error.config as RetriableConfig | undefined

    if (!isAuthError(error) || !config || config._retried || config._anonymous) throw error

    config._retried = true
    const outcome = await refreshAccessToken()
    // Not asked, so not refused: this request fails, and a later one refreshes again. Its own
    // sentence is about the token, which is not what went wrong (VUE_DIVERGENCES 97).
    if (outcome === 'unavailable') {
      if (error.response) error.response.data = { exc_type: 'AuthenticationError', message: SESSION_UNAVAILABLE }
      throw error
    }
    if (outcome === 'refused') {
      clearTokens()
      // A full reload rather than a router navigation: this runs outside React, and the
      // query cache holds data belonging to a session that no longer exists.
      if (!window.location.pathname.startsWith('/login')) {
        window.location.href = loginHref(window.location)
      }
      throw error
    }
    return client(config)
  },
)

/**
 * Whether a refused request means the token is no longer good, so a refresh may help.
 *
 * backend_v2 emits Frappe's own error envelope (`backend_v2/core/exceptions.py`), so an
 * expired or refused token arrives as exc_type `AuthenticationError` with HTTP 401. Another
 * exc_type on a 401 is the answer to the request itself: `update_password` with a wrong
 * current password is `WrongPassword` (`accounts/front_door.py`), and refreshing and sending it
 * again would count one wrong attempt twice toward the lockout. A 401 with no exc_type (a body
 * that is not the envelope) still refreshes.
 */
export function isAuthError(error: AxiosError<FrappeErrorBody>): boolean {
  const body = error.response?.data
  const excType = body && typeof body === 'object' ? body.exc_type : undefined
  if (excType === 'AuthenticationError') return true
  return error.response?.status === 401 && excType === undefined
}

export type FrappeErrorBody = {
  exc_type?: string
  exception?: string
  /** A JSON string whose items are themselves JSON strings. Frappe's shape, not ours. */
  _server_messages?: string
  message?: string
}

/**
 * The human-readable message behind a failed request.
 *
 * `_server_messages` is the load-bearing field — `frappe-ui` derives `error.messages`
 * from it and so does this — and its double-encoding is Frappe's, reproduced by backend_v2
 * (`backend_v2/core/exceptions.py`, `build_server_messages`; API_CONTRACT §5). Hence the
 * nested parse.
 */
export function errorMessage(error: unknown, fallback = 'Something went wrong'): string {
  if (!axios.isAxiosError(error)) return fallback
  const body = error.response?.data as FrappeErrorBody | undefined
  if (!body) return error.message || fallback

  if (body._server_messages) {
    try {
      const outer = JSON.parse(body._server_messages) as string[]
      const first = JSON.parse(outer[0]) as { message?: string }
      if (first?.message) return first.message
    } catch {
      // Malformed envelope — fall through to the plainer fields below.
    }
  }
  return body.message || body.exception || fallback
}

/**
 * Every message behind a failed request, as frappe-ui's `error.messages`: each item of
 * `_server_messages`, else the plain `message`. Empty when there is none.
 */
export function errorMessages(error: unknown): string[] {
  if (!axios.isAxiosError(error)) return []
  const body = error.response?.data as FrappeErrorBody | undefined
  if (!body) return []
  if (body._server_messages) {
    try {
      const outer = JSON.parse(body._server_messages) as string[]
      const messages = outer
        .map((item) => (JSON.parse(item) as { message?: string })?.message)
        .filter((message): message is string => Boolean(message))
      if (messages.length) return messages
    } catch {
      // Malformed envelope — fall through to the plain message.
    }
  }
  return body.message ? [body.message] : []
}

/**
 * The guest routes the auth screens call, sent without a token and never refreshed on a 401.
 * backend_v2 authenticates before it reads any input, guest routes included (API_CONTRACT
 * §5), so a stale token left in storage would turn a reset or invitation link into a 401,
 * a failed refresh and a jump to the login page with the link's key gone. `update_password`
 * is a guest call only with a reset key; with the current password it acts for the token's
 * user and keeps it. The Vue client sends the token on these (VUE_DIVERGENCES.md 14).
 */
const GUEST_CALLS: ReadonlySet<RoutePath> = new Set<RoutePath>([
  'login',
  'frappe.core.doctype.user.user.reset_password',
  'crm.api.accept_invitation',
])

export function isGuestCall(path: RoutePath, args: Inputs = {}): boolean {
  if (GUEST_CALLS.has(path)) return true
  return (
    path === 'frappe.core.doctype.user.user.update_password' &&
    !(args instanceof FormData) &&
    Boolean(args.key)
  )
}

/** `signal`: a query's, so a read the cache no longer wants is aborted, not left to finish. */
export type CallOptions = { signal?: AbortSignal }

/**
 * Call an old dotted path, the React answer to `frappe-ui`'s `call`, which the Vue app uses
 * at 32 sites. The route table (`routes.ts`) gives the method and the `backend_v2` route,
 * and moves the record type and the document name into the address; an address the table
 * marks unserved, or a call it cannot carry, is refused before anything is sent.
 *
 * The `{ message: ... }` envelope is unwrapped here so that no caller has to know about
 * it (PORT_PLAN.md section 3).
 */
export async function call<T = unknown>(
  path: RoutePath,
  args: Inputs = {},
  { signal }: CallOptions = {},
): Promise<T> {
  const { method, url, params, data } = resolveRoute(path, args)
  const response = await client.request<{ message: T }>({
    method,
    url,
    params,
    data,
    signal,
    // The login call carries no token and is not retried on a 401: a 401 there is the
    // answer to the credentials, and a stale token on it would be refused before the
    // credentials were read (API_CONTRACT §5). `interceptor.js` skips it the same way.
    // The other guest calls go the same way, for the same reason (`GUEST_CALLS`).
    ...(isGuestCall(path, args) ? { _anonymous: true } : {}),
  } as RetriableConfig)
  return response.data?.message as T
}

/**
 * `call` for a multipart upload, reporting the bytes sent as they go (`FilesUploadHandler`'s
 * XHR `progress` events; axios's browser adapter is the same XHR).
 */
export async function callUpload<T = unknown>(
  path: RoutePath,
  form: FormData,
  onProgress?: (uploaded: number, total: number) => void,
): Promise<T> {
  const { method, url, data } = resolveRoute(path, form)
  const response = await client.request<{ message: T }>({
    method,
    url,
    data,
    onUploadProgress: onProgress
      ? (event) => {
          if (event.total) onProgress(event.loaded, event.total)
        }
      : undefined,
  })
  return response.data?.message as T
}

/**
 * `call` without the unwrapping, for the one answer that keeps its data beside `message`:
 * `getdoctype`'s `docs` (Frappe's `frappe.response.docs`).
 */
export async function callEnvelope<T = unknown>(path: RoutePath, args: Inputs = {}): Promise<T> {
  const { method, url, params, data } = resolveRoute(path, args)
  const response = await client.request<T>({ method, url, params, data })
  return response.data
}

/**
 * A call that answers a file (the export): its bytes, and the name from its
 * `Content-Disposition`. A refusal still arrives as the JSON error body, read into the error
 * so `errorMessage` gives its sentence.
 */
export async function downloadFile(
  path: RoutePath,
  args: Inputs = {},
): Promise<{ blob: Blob; filename: string | null }> {
  const { method, url, params, data } = resolveRoute(path, args)
  try {
    const response = await client.request<Blob>({ method, url, params, data, responseType: 'blob' })
    const disposition = String(response.headers['content-disposition'] ?? '')
    return { blob: response.data, filename: filenameFrom(disposition) }
  } catch (error) {
    if (axios.isAxiosError(error) && error.response?.data instanceof Blob) {
      try {
        error.response.data = JSON.parse(await error.response.data.text())
      } catch {
        error.response.data = undefined
      }
    }
    throw error
  }
}

/** The file name in a `Content-Disposition` header, as `ViewControls.vue` reads it. */
export function filenameFrom(disposition: string): string | null {
  const match = disposition.match(/filename="?([^";]+)"?/)
  return match ? match[1] : null
}

/**
 * The same as `call`. The method comes from the route table either way; the name is kept
 * so the read-only call sites still say they are reads.
 */
export function callGet<T = unknown>(
  path: RoutePath,
  params: Inputs = {},
  options: CallOptions = {},
): Promise<T> {
  return call<T>(path, params, options)
}

/**
 * Sign-out's call: `logout` with the refresh token, so the backend blacklists it
 * (`stores/session.js`; `docs/FINDINGS.md` 35).
 *
 * The body is written each time the request goes out, not once when it is made. With an
 * expired or refused access token the call answers 401, the interceptor refreshes (which
 * blacklists the old refresh token and stores a new one) and replays it; a body built
 * beforehand would replay the old token and leave the new one valid after sign-out. axios
 * runs `transformRequest` again on the replay, so it reads the token stored by then. Vue
 * sends the body built beforehand (VUE_DIVERGENCES.md 23).
 */
export async function callLogout(): Promise<void> {
  const { method, url } = resolveRoute('logout')
  await client.request({
    method,
    url,
    headers: { 'Content-Type': 'application/json' },
    transformRequest: [() => JSON.stringify({ refresh: getRefreshToken() || '' })],
  })
}
