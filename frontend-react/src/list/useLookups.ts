import { useQuery } from '@tanstack/react-query'
import { callGet } from '@/api/client'
import { keys } from '@/api/queryKeys'
import { getList } from '@/api/resource'
import { useUserInfo } from './userInfo'

/**
 * The reference data a list row needs to render: who a user id belongs to, what colour a
 * status is, which logo an organization has.
 *
 * These are the Pinia stores `users`, `statuses` and `organizations` (~790 lines across
 * ten stores in the Vue app). In React they are query keys, not a state library — a
 * cached fetch plus a lookup function is all any of them was.
 *
 * `staleTime: Infinity`: none of this changes while a list is open, and every row asks
 * for it.
 */

export type CrmUser = {
  name: string
  email?: string
  full_name?: string
  user_image?: string
  /** The user's CRM role, as `users/directory/` gives it: `System Manager`, `Sales Manager`, ... */
  role?: string | null
  roles?: string[]
}

export type CrmStatus = {
  name: string
  color?: string
  position?: number
  type?: string
}

/**
 * `crm.api.session.get_users` returns a **tuple** `(users, crm_users)`
 * (`session.py:62`), which arrives as a two-element array.
 *
 * Run 1 read it as `{ crmUsers }`. That is not an error in JavaScript — it is `undefined`
 * — so the map was always empty and `getUser` always fell back to the raw id. The
 * fallback renders an email address, which looks like a plausible answer, so nothing
 * looked broken: every avatar showed one letter of an email and every owner cell showed
 * the address instead of the name. Two endpoints in this API return tuples and both of
 * them have now cost a bug.
 */
type UsersPayload = [users: CrmUser[], crmUsers: CrmUser[]]

export function useUsers() {
  const query = useQuery({
    queryKey: keys.users,
    queryFn: () => callGet<UsersPayload>('crm.api.session.get_users'),
    staleTime: Infinity,
  })

  // `stores/users.js`, `usersFull`: once the first list is in, the whole list again with
  // `include_all`, when the browser is idle. Only a System Manager gets more users from it;
  // the users it adds are the ones a comment, an owner or an email names.
  const full = useQuery({
    queryKey: [...keys.users, 'full'],
    queryFn: async () => {
      await whenIdle()
      return callGet<UsersPayload>('crm.api.session.get_users', { include_all: 1 })
    },
    enabled: query.isSuccess,
    staleTime: Infinity,
  })

  // `get_user_info` for a name neither list has (`queueResolve`): every name, for a role the
  // full list does not cover. Vue stops asking once the full list is in, which leaves a name
  // first shown after that a stub for anyone but a System Manager (VUE_DIVERGENCES.md 22).
  const info = useUserInfo()

  const [allUsers = [], crmUsers = []] = query.data ?? []
  const byName = new Map<string, CrmUser>()
  for (const user of [...allUsers, ...(full.data?.[0] ?? [])]) {
    const named = normalizeUser(user)
    byName.set(named.name, { ...byName.get(named.name), ...named })
    // `usersByName[user.email]` for Administrator, whose name is not an address.
    if (named.name === 'Administrator' && named.email) byName.set(named.email, byName.get(named.name)!)
  }
  // What `getUser` returns before the user is known: the address's local part as the name,
  // as `stores/users.js` does.
  const getUser = (name?: string | null): CrmUser => {
    if (!name) return stub('')
    const listed = byName.get(name)
    if (listed) return listed
    const looked = info.get(name)
    if (looked) return { ...stub(name), ...normalizeUser(looked) }
    // Once the directory has answered: before that, most names are in it.
    if (query.isSuccess) info.request(name)
    return stub(name)
  }

  // The list itself, for anything that offers a choice of user rather than resolving one.
  return {
    users: crmUsers,
    getUser,
    isPending: query.isPending,
    isSuccess: query.isSuccess,
    /** The directory read's state: `pending`, `error` or `success`. */
    status: query.status,
    /** `isCrmUser`: whether the directory's CRM users include this one. */
    isCrmUser: (name: string) => crmUsers.some((user) => user.name === name),
  }
}

function normalizeUser(user: CrmUser): CrmUser {
  const name = user.name || user.email || ''
  const email = user.email || name
  return { ...user, name, email, full_name: user.full_name?.trim() || name || email }
}

function stub(name: string): CrmUser {
  const local = name.split('@')[0]
  return { name, email: name, full_name: local, user_image: undefined, role: null }
}

function whenIdle(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(() => resolve(), { timeout: 5000 })
    } else {
      setTimeout(resolve, 2000)
    }
  })
}

/**
 * Status rows for one doctype, e.g. `CRM Deal Status`. Colour is the only thing the list
 * needs from them, and it drives the dot beside a status label.
 *
 * `statusDoctype` is optional because not every list has one — a Task's status is a
 * Select field on the model, not rows in a doctype. Passing nothing must not fetch:
 * without the `enabled` guard this requested a list with an empty record type and
 * failed once per screen.
 */
export function useStatuses(statusDoctype?: string) {
  const query = useQuery({
    queryKey: keys.statuses(statusDoctype ?? ''),
    queryFn: () =>
      getList<CrmStatus>(statusDoctype as string, {
        fields: ['name', 'color', 'position', 'type'],
        order_by: 'position asc',
        limit_page_length: 0,
      }),
    enabled: Boolean(statusDoctype),
    staleTime: Infinity,
  })

  const byName = new Map((query.data ?? []).map((s) => [s.name, s]))
  const getStatus = (name?: string | null) => (name ? byName.get(name) : undefined)

  return { statuses: query.data ?? [], getStatus }
}

export type CrmOrganization = { name: string; organization_logo?: string | null }

/**
 * Every organization, for its logo (`stores/organizations.js`, `crm.api.session.get_organizations`):
 * a deal's organization and a contact's company show it beside the name.
 */
export function useOrganizations() {
  const query = useQuery({
    queryKey: ['organizations', 'directory'],
    queryFn: () => callGet<CrmOrganization[]>('crm.api.session.get_organizations'),
    staleTime: Infinity,
  })
  const byName = new Map((query.data ?? []).map((organization) => [organization.name, organization]))
  return { getOrganization: (name?: string | null) => (name ? byName.get(name) : undefined) }
}
