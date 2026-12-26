import { useSyncExternalStore } from 'react'
import { call } from '@/api/client'

/**
 * The per-name user lookup: `stores/users.js`'s `queueResolve` and `flush`.
 *
 * The users directory lists every user only for a System Manager (`include_all`,
 * `backend_v2/accounts/directory.py`); for anyone else it lists the CRM users, so an owner or a
 * comment's author outside them would stay a stub. Vue asks `crm.api.session.get_user_info`
 * for those names, and so does this: the names asked for in one tick go out together, at most
 * 200 a call (the route's limit), and each name is asked for once. A failed call leaves the
 * stub, as in Vue.
 *
 * Kept outside React Query: the answers only ever add to what is known, and invalidating the
 * users directory must not drop them. A sign-out reloads the page, which clears them.
 */

export type UserInfo = {
  name: string
  email?: string
  full_name?: string
  user_image?: string
  user_type?: string
}

const BATCH_LIMIT = 200

export function createUserInfoResolver(
  fetchBatch: (names: string[]) => Promise<UserInfo[] | null | undefined>,
) {
  const known = new Map<string, UserInfo>()
  const asked = new Set<string>()
  const listeners = new Set<() => void>()
  let pending: string[] = []
  let scheduled = false
  let version = 0

  async function flush() {
    scheduled = false
    const names = pending
    pending = []
    for (let start = 0; start < names.length; start += BATCH_LIMIT) {
      try {
        for (const row of (await fetchBatch(names.slice(start, start + BATCH_LIMIT))) ?? []) {
          if (row?.name) known.set(row.name, row)
        }
      } catch {
        // Best effort, as in Vue: the stub stays.
      }
    }
    version++
    listeners.forEach((listener) => listener())
  }

  return {
    /** Ask for a name, once; the names asked in one tick go out in one call. */
    request(name: string) {
      if (!name || asked.has(name)) return
      asked.add(name)
      pending.push(name)
      if (scheduled) return
      scheduled = true
      queueMicrotask(() => void flush())
    },
    get: (name: string) => known.get(name),
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    version: () => version,
  }
}

const resolver = createUserInfoResolver((names) =>
  call<UserInfo[]>('crm.api.session.get_user_info', { users: names }),
)

/** The lookup, re-rendering its caller when an answer arrives. */
export function useUserInfo() {
  useSyncExternalStore(resolver.subscribe, resolver.version)
  return resolver
}
