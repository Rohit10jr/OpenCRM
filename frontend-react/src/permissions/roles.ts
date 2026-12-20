/**
 * What a user's roles allow, in one place for Unit 8's "hide what the role can never do"
 * (docs/react/PERMISSIONS.md). The Vue app's two checks stay where they are
 * (`components/layout/shell.ts`, `isAdmin` and `isManager`, from `stores/users.js`) and are
 * used here; this adds the user's own role list for the few backend rules that ask for one
 * role by name rather than for the user's main role.
 *
 * `users/directory/` gives each CRM user a main `role` (System Manager, Sales Manager or
 * Sales User, the highest they hold) and the `roles` they hold; Administrator is listed as a
 * System Manager whatever its role rows say (`backend_v2/accounts/directory.py`).
 */
import { isAdmin, isManager, type Role } from '@/components/layout/shell'

export const ADMINISTRATOR = 'Administrator'

export const CRM_ROLES = ['System Manager', 'Sales Manager', 'Sales User'] as const

export type CrmRole = (typeof CRM_ROLES)[number]

/** The parts of a `users/directory/` row the checks read. */
export type RoleHolder = { name?: string | null; role?: Role; roles?: readonly string[] | null }

export type Roles = {
  /** The literal Administrator account. */
  isAdministrator: boolean
  /** Vue's `isAdmin()`: main role System Manager (Administrator included). */
  isAdmin: boolean
  /** Vue's `isManager()`: main role Sales Manager, or an admin. */
  isManager: boolean
  /** Main role Sales User: neither manager nor admin. */
  isSalesUser: boolean
  /** Any of the three CRM roles. A user with none is sent to Not Permitted by the shell. */
  hasCrmRole: boolean
  /** Whether the user holds `role` itself, or is Administrator (who passes every role check). */
  holds: (role: CrmRole) => boolean
}

export function rolesOf(user: RoleHolder | null | undefined): Roles {
  const role = user?.role ?? null
  const held = new Set(user?.roles ?? [])
  const isAdministrator = user?.name === ADMINISTRATOR
  return {
    isAdministrator,
    isAdmin: isAdmin(role),
    isManager: isManager(role),
    isSalesUser: role === 'Sales User',
    hasCrmRole: CRM_ROLES.includes(role as CrmRole),
    holds: (wanted) => isAdministrator || held.has(wanted),
  }
}

/**
 * Whether the user may create, change or delete an email template: a System Manager or
 * Administrator (`backend_v2`, Email Template; a Sales Manager or Sales User is refused, 403
 * "Not permitted to create Email Template"). Every CRM role may read and apply one.
 */
export function canManageEmailTemplates(roles: Pick<Roles, 'isAdmin'>): boolean {
  return roles.isAdmin
}

/**
 * Whether the user may add or change an email account: a System Manager or Administrator
 * (`backend_v2`, Email Account; a Sales Manager is refused, 403 "Not permitted", and lists none:
 * PE-27).
 */
export function canManageEmailAccounts(roles: Pick<Roles, 'isAdmin'>): boolean {
  return roles.isAdmin
}

/**
 * Whether the user may change an assignment rule: a System Manager or Administrator
 * (`backend_v2`, Assignment Rule; a Sales Manager reads the list and is refused the rest, 403
 * "Not permitted to create Assignment Rule").
 */
export function canManageAssignmentRules(roles: Pick<Roles, 'isAdmin'>): boolean {
  return roles.isAdmin
}
