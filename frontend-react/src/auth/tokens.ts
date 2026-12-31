/**
 * JWT storage. A direct port of `frontend/src/auth/tokens.js`.
 *
 * Frappe authenticates with an `sid` cookie; this port uses bearer tokens
 * (PORT_PLAN.md section 10). That is the ONE sanctioned deviation from the Frappe wire
 * protocol, so this file and the interceptor in `client.ts` are the whole of it.
 *
 * The single-flight guard in `refreshAccessToken` is load-bearing and was not
 * reimplemented from memory — see the comment on it.
 *
 * `fetch` rather than the axios instance, deliberately: the instance's response
 * interceptor is what calls this, and routing the refresh back through it would let a
 * 401 on the refresh endpoint recurse.
 *
 * Of the two cookies `tokens.js` writes, only the private-file one is ported. The Vue file's
 * `user_id` cookie exists for frappe-ui's own session helper (`docs/FINDINGS.md` 38); this
 * app has no frappe-ui and nothing in it reads that cookie, and backend_v2 ignores it.
 */
import { routeUrl } from '@/api/routes'

const ACCESS_KEY = 'crm:access_token'
const REFRESH_KEY = 'crm:refresh_token'
/** `POST /api/v1/auth/token/refresh/`: the refresh token rotates (API_CONTRACT §2). */
const REFRESH_URL = routeUrl('token/refresh')

/**
 * The one request the interceptor cannot reach: a private file. A note's `<img>` and an
 * attachment's link are plain browser fetches of `/private/files/<name>`, with no way to
 * carry a header, so the access token also travels as a cookie scoped to that path alone
 * (`docs/FINDINGS.md` 49). backend_v2 reads it only there and only on a GET
 * (`backend_v2/activities/file_views.py`, `ACCESS_COOKIE`), so it grants nothing on
 * `/api/`, and `SameSite=Lax` keeps it off a request another site makes for the URL. It is
 * rewritten on every refresh, with the token it copies. Written exactly as `tokens.js` does.
 */
const FILE_COOKIE = 'access_token'
const FILE_COOKIE_PATH = '/private/files'

// Cleared with a past `expires` as well as `Max-Age=0`, as `tokens.js` does: browsers drop
// the cookie on either, and some test DOMs keep a `Max-Age=0` cookie for a read in the same
// millisecond.
const EXPIRED = 'expires=Thu, 01 Jan 1970 00:00:00 GMT'

function writeFileCookie(access: string | null) {
  const secure = window.location.protocol === 'https:' ? '; Secure' : ''
  document.cookie = access
    ? `${FILE_COOKIE}=${access}; path=${FILE_COOKIE_PATH}; SameSite=Lax${secure}`
    : `${FILE_COOKIE}=; path=${FILE_COOKIE_PATH}; Max-Age=0; ${EXPIRED}; SameSite=Lax`
}

export type TokenPair = { access?: string; refresh?: string }

export function getAccessToken(): string | null {
  return localStorage.getItem(ACCESS_KEY)
}

export function getRefreshToken(): string | null {
  return localStorage.getItem(REFRESH_KEY)
}

export function setTokens({ access, refresh }: TokenPair) {
  if (access) localStorage.setItem(ACCESS_KEY, access)
  if (refresh) localStorage.setItem(REFRESH_KEY, refresh)
  if (access) {
    writeFileCookie(access)
    sessionUser = userFromToken()
  }
}

export function clearTokens() {
  localStorage.removeItem(ACCESS_KEY)
  localStorage.removeItem(REFRESH_KEY)
  writeFileCookie(null)
  sessionUser = null
}

/**
 * What came of a refresh. `refreshed`: the caller may send its request again with the stored
 * token. `refused`: the backend said no, so the session is over. `unavailable`: there was no
 * answer about the token (the network, a 5xx, a 429), which is still good for a later request.
 */
export type RefreshOutcome = 'refreshed' | 'refused' | 'unavailable'

/** What the user is told when a refresh was `unavailable`: at a page load, and for the request that needed it. */
export const SESSION_UNAVAILABLE =
  'The server could not be reached or is busy. You have not been signed out: try again in a moment.'

let refreshInFlight: Promise<RefreshOutcome> | null = null

/** The Web Lock every tab of this origin takes around a refresh. */
const REFRESH_LOCK = 'crm:refresh'

/**
 * Exchange the refresh token for a new pair. Never rejects. No stored refresh token counts as
 * refused.
 *
 * Concurrent callers collapse into one request: a list screen can fire a dozen requests
 * at once and each must not spend a refresh token, and with `ROTATE_REFRESH_TOKENS` the
 * loser of that race would be redeeming a token the winner has already blacklisted.
 *
 * Other tabs share the stored pair but not `refreshInFlight`, so the same race exists between
 * them. A lock lets one tab refresh at a time, and the ones that waited find the new pair
 * stored and send nothing. `navigator.locks` exists only on https and localhost, and a browser
 * may show one tab's write to another a few milliseconds after the lock passes on; in both cases
 * `exchange` still recognises, on being refused, a pair another tab has stored.
 */
export function refreshAccessToken(): Promise<RefreshOutcome> {
  const refresh = getRefreshToken()
  if (!refresh) return Promise.resolve('refused')

  if (!refreshInFlight) {
    refreshInFlight = refreshOneTabAtATime(refresh).finally(() => {
      refreshInFlight = null
    })
  }

  return refreshInFlight
}

async function refreshOneTabAtATime(refresh: string): Promise<RefreshOutcome> {
  const locks = globalThis.navigator?.locks as LockManager | undefined
  if (!locks) return exchange(refresh)
  try {
    return await locks.request(REFRESH_LOCK, () => {
      const stored = getRefreshToken()
      // Changed while waiting: another tab refreshed, or signed out and left none.
      if (stored === refresh) return exchange(refresh)
      return stored ? 'refreshed' : 'refused'
    })
  } catch {
    // `exchange` never rejects, so this is the lock itself being refused.
    return exchange(refresh)
  }
}

async function exchange(refresh: string): Promise<RefreshOutcome> {
  try {
    const response = await fetch(REFRESH_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh }),
    })
    if (!response.ok) {
      if (response.status >= 500 || response.status === 429) return 'unavailable'
      // Refused because another tab has already spent this token: its new pair is stored.
      const stored = getRefreshToken()
      return stored && stored !== refresh ? 'refreshed' : 'refused'
    }
    const body = await response.json()
    if (!body?.message?.access) return 'unavailable'
    setTokens(body.message)
    return 'refreshed'
  } catch {
    return 'unavailable'
  }
}

/**
 * The user id (an email) carried in the access token's `user_id` claim.
 *
 * Decode only — never trust this for anything the server must enforce; the server
 * re-validates the signature on every request.
 */
export function getTokenUser(): string | null {
  const claims = accessClaims()
  if (!claims || (claims.exp && claims.exp * 1000 < Date.now())) return null
  return claims.user_id || null
}

function accessClaims(): { exp?: number; user_id?: string } | null {
  const token = getAccessToken()
  if (!token) return null
  try {
    return JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
  } catch {
    return null
  }
}

/** How long a page load waits for a refresh before it says the server cannot be reached. */
const RESUME_TIMEOUT = 20_000

/** Whether a page load finds a session to renew: a refresh token, and no access token still good. */
export function sessionNeedsRefresh(): boolean {
  return Boolean(getRefreshToken()) && !getTokenUser()
}

/**
 * Renew the session a page load found, before anything asks who is signed in (`SessionGate`).
 * `ready`: the question is settled, by a new pair or, when the backend refused, by no session at
 * all, and the route guard sends the user to the login page. `unavailable`: it could not be asked
 * in time, and the stored pair is kept. A refresh still running then is not given up: its answer
 * is stored when it comes, and asking again joins it.
 */
export async function resumeSession(): Promise<'ready' | 'unavailable'> {
  if (!sessionNeedsRefresh()) return 'ready'
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<RefreshOutcome>((resolve) => {
    timer = setTimeout(() => resolve('unavailable'), RESUME_TIMEOUT)
  })
  const outcome = await Promise.race([refreshAccessToken(), late])
  clearTimeout(timer)
  if (outcome === 'unavailable') return 'unavailable'
  if (outcome === 'refused') clearTokens()
  return 'ready'
}

/** The token's user, with `Guest` read as nobody, as `stores/session.js` `sessionUser()` does. */
function userFromToken(): string | null {
  const user = getTokenUser()
  return user === 'Guest' ? null : user
}

/**
 * Who this tab is signed in as. `undefined` until first asked.
 *
 * Decided as Vue's session store decides `user` (`frontend/src/stores/session.js:10-19`):
 * from the access token once, when first asked (the store is created by the first
 * navigation's guard); then only when
 * tokens arrive (`acceptTokens`, here `setTokens`) or are dropped (sign-out, a failed
 * refresh, here `clearTokens`). An access token that expires while the tab is open does not
 * sign the user out: the next request answers 401 and the interceptor refreshes it. One already
 * expired at page load means nobody in Vue; here `resumeSession` has renewed it before this is
 * first asked (VUE_DIVERGENCES 94).
 */
let sessionUser: string | null | undefined

export function getSessionUser(): string | null {
  if (sessionUser === undefined) sessionUser = userFromToken()
  return sessionUser
}

/**
 * Whether this tab has a session.
 *
 * **The route guard uses this rather than React state, and that is the point of it.**
 * `setTokens` is synchronous; a `useState` update is not. A guard reading React state
 * runs on the *pre-login* value when a page navigates in the same tick as signing in,
 * bounces the user back to the login screen, and looks exactly like a failed login.
 *
 * That is the bug phase 8 shipped in the Vue app (`stores/session.js:20-38`), and it
 * reappeared here in a React shape until the guard was pointed at this module instead.
 * `setTokens` and `clearTokens` update the answer in the same call, so the guard sees a
 * sign-in or a sign-out at once.
 */
export function isAuthenticated(): boolean {
  return Boolean(getSessionUser())
}

/** How many sign-ins this tab is waiting for, and whether another tab signed in meanwhile. */
let signingIn = 0
let signedInMeanwhile = false

/** Told of a session another tab stored, or ended (`onSessionReplaced`). */
let sessionReplaced: (() => void) | null = null

/**
 * Calls `onChange` when another tab has put someone else's session in the shared storage, or ended
 * it: from then on this tab's requests go out as that user, or as nobody, whatever it shows. A
 * `storage` event is sent only to the other tabs, so this tab's own sign-in or sign-out does not
 * come here.
 *
 * A new pair for the same user, which every refresh stores, is not a change. The stored token is
 * compared whether or not it has expired: a tab in the background may be told late.
 *
 * A tab that shows no user has something to put right only on the sign-in page, once another tab
 * has signed in. The other guest pages hold a password being typed, and are left alone.
 */
export function onSessionReplaced(onChange: () => void): () => void {
  const listener = (event: StorageEvent) => {
    // A null key is the whole storage cleared.
    if (event.key !== ACCESS_KEY && event.key !== null) return
    const shown = getSessionUser()
    if (shown) {
      if ((accessClaims()?.user_id ?? null) !== shown) onChange()
    } else if (signInPageOutdated()) {
      if (signingIn) signedInMeanwhile = true
      else onChange()
    }
  }
  sessionReplaced = onChange
  window.addEventListener('storage', listener)
  return () => {
    window.removeEventListener('storage', listener)
    if (sessionReplaced === onChange) sessionReplaced = null
  }
}

/** Whether this tab shows the sign-in page while a session is stored. */
function signInPageOutdated(): boolean {
  const user = accessClaims()?.user_id
  return !getSessionUser() && Boolean(user) && user !== 'Guest' && /^\/login\/?$/.test(window.location.pathname)
}

/**
 * Run this tab's own sign-in request. Another tab's sign-in does not reload the page under it: the
 * answer here replaces that session, or, when it is a refusal, the page follows the other tab then.
 */
export async function whileSigningIn<T>(signIn: () => Promise<T>): Promise<T> {
  signingIn += 1
  try {
    return await signIn()
  } finally {
    signingIn -= 1
    if (!signingIn && signedInMeanwhile) {
      signedInMeanwhile = false
      if (signInPageOutdated()) sessionReplaced?.()
    }
  }
}
