import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { call, callLogout } from '@/api/client'
import { clearTokens, getSessionUser, onSessionReplaced, setTokens, whileSigningIn, type TokenPair } from './tokens'

/**
 * Who is signed in. The React answer to `stores/session.js`.
 *
 * A Pinia store in the Vue app; here it is context, because that is what React
 * developers reach for and there is exactly one value in it. No state library.
 *
 * **This is for rendering, not for routing.** The route guard reads the tokens module
 * directly (`isAuthenticated`), because React state updates on the next render and a
 * navigation in the same tick as signing in would run the guard on the pre-login value.
 * That is the bug phase 8 shipped in Vue and it reappeared here until the guard moved.
 *
 * Pages that receive a token pair still call `acceptTokens` rather than `setTokens`, so
 * the chrome updates too.
 */

/** The login answer's `message` (API_CONTRACT §2). */
type LoginAnswer = TokenPair & {
  user?: string
  full_name?: string
  home_page?: string
  message?: string
}

type Session = {
  user: string | null
  isLoggedIn: boolean
  acceptTokens: (tokens: TokenPair) => boolean
  login: (usr: string, pwd: string) => Promise<void>
  logout: () => Promise<void>
}

const SessionContext = createContext<Session | null>(null)

/** The same decision the route guard reads (`getSessionUser`), so the two never disagree. */
function currentUser(): string | null {
  return getSessionUser()
}

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<string | null>(currentUser)

  // A reload, not a state change: the query cache and the socket are the previous user's. It opens
  // this address as the new user, or goes to the login page when there is none; the login page goes
  // to its `redirect` or home (`router.tsx`).
  useEffect(() => onSessionReplaced(() => window.location.reload()), [])

  const acceptTokens = useCallback((tokens: TokenPair) => {
    setTokens(tokens)
    const next = currentUser()
    setUser(next)
    return Boolean(next)
  }, [])

  const login = useCallback(
    async (usr: string, pwd: string) => {
      // JWT PATCH: `POST /api/v1/auth/login/` answers a token pair instead of setting `sid`,
      // under `message` with the user's name and full name (API_CONTRACT §2), which `call`
      // unwraps.
      await whileSigningIn(async () => {
        acceptTokens(await call<LoginAnswer>('login', { usr, pwd }))
      })
    },
    [acceptTokens],
  )

  const logout = useCallback(async () => {
    try {
      // JWT PATCH: hand the backend the refresh token so it can blacklist it, as
      // `stores/session.js` does (`docs/FINDINGS.md` 35); the access token lives until it
      // expires. The token current when the request goes out (`callLogout`).
      await callLogout()
    } finally {
      // Drop the tokens locally even if the call failed, or a server hiccup would leave the
      // user stuck signed in.
      clearTokens()
      setUser(null)
      // A real page load to the login page, as `stores/session.js` does: it discards the
      // query cache, so the next person to sign in on this tab does not inherit the
      // previous user's lists and records (`docs/FINDINGS.md` 34).
      window.location.assign('/login')
    }
  }, [])

  const value = useMemo<Session>(
    () => ({ user, isLoggedIn: Boolean(user), acceptTokens, login, logout }),
    [user, acceptTokens, login, logout],
  )

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

export function useSession(): Session {
  const session = useContext(SessionContext)
  if (!session) throw new Error('useSession must be used inside <SessionProvider>')
  return session
}
