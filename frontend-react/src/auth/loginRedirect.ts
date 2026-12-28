/**
 * The login page's `redirect`: where signing in sends the user back to.
 *
 * Only a path inside this app is kept: one slash, then anything but a second slash or a
 * backslash (`//host` and `/\host` are other sites to a browser). Anything else is refused
 * and the user lands where `/` lands. Ported from `stores/session.js:55-58`.
 *
 * A refusal answers `{ redirect: undefined }`, never `{}`: TanStack Router spreads the raw
 * search under what `validateSearch` returns (`router-core/dist/esm/router.js`,
 * `matchRoutesInternal`), so a key left out keeps the raw value and `useSearch` hands it on.
 */
export type LoginSearch = { redirect?: string }

const SAME_APP_PATH = /^\/(?![/\\])/

export function loginSearch(search: Record<string, unknown>): LoginSearch {
  const value = search.redirect
  return { redirect: typeof value === 'string' && SAME_APP_PATH.test(value) ? value : undefined }
}

/** The login page's address for a session that ended at `at`, which signing in comes back to. */
export function loginHref(at: { pathname: string; search?: string; hash?: string }): string {
  return `/login?redirect=${encodeURIComponent(`${at.pathname}${at.search ?? ''}${at.hash ?? ''}`)}`
}
