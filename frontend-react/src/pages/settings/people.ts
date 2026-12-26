/**
 * Settings → Users, Add Existing User and Invite User, as pure functions: Vue's role labels,
 * options and descriptions (`Users.vue`, `AddExistingUserModal.vue`, `InviteUserPage.vue`), the
 * list the Users page draws, the emails the invite box keeps and its two sentences, and how a
 * typed address joins the Add Existing User box (`MultiSelectUserInput.vue`, `addValue`).
 */
import { validateEmail } from '@/record/contactFields'

export type CrmRole = 'System Manager' | 'Sales Manager' | 'Sales User'

export type DirectoryUser = {
  name: string
  email?: string
  full_name?: string
  user_image?: string
  role?: string | null
  enabled?: boolean | number
}

/** `roleMap`: the label each role goes by on these pages. */
export const ROLE_LABEL: Record<CrmRole, string> = {
  'System Manager': 'Admin',
  'Sales Manager': 'Manager',
  'Sales User': 'Sales User',
}

/** The description under the Role and Invite As selects, word for word (not translated in Vue). */
export const ROLE_DESCRIPTION: Record<CrmRole, string> = {
  'System Manager':
    'Can manage all aspects of the CRM, including user management, customizations and settings.',
  'Sales Manager': 'Can manage and invite new users, and create public & private views (reports).',
  'Sales User': 'Can work with leads and deals and create private views (reports).',
}

export const roleLabel = (role: string | null | undefined): string =>
  role && role in ROLE_LABEL ? ROLE_LABEL[role as CrmRole] : ''

/** The Role / Invite As options: Sales User, then Manager and Admin for an admin only. */
export function roleOptions(admin: boolean): { value: CrmRole; label: string }[] {
  return [
    { value: 'Sales User', label: 'Sales User' },
    ...(admin
      ? [
          { value: 'Sales Manager' as const, label: 'Manager' },
          { value: 'System Manager' as const, label: 'Admin' },
        ]
      : []),
  ]
}

/**
 * The role dropdown of a user's row (`getDropdownOptions`). The Admin and Manager options carry
 * `condition: () => isAdmin()`; `Users.vue`'s own filter (`option.condition?.() || true`) keeps
 * every option, but frappe-ui's Dropdown applies `condition` again when it draws the menu
 * (`Menu/utils.ts`, `shouldRenderOption`), so a Sales Manager is offered Sales User alone.
 */
export function roleMenu(admin: boolean, current: string | null | undefined) {
  const all: { role: CrmRole; label: string; adminOnly: boolean }[] = [
    { role: 'System Manager', label: 'Admin', adminOnly: true },
    { role: 'Sales Manager', label: 'Manager', adminOnly: true },
    { role: 'Sales User', label: 'Sales User', adminOnly: false },
  ]
  return all
    .filter((option) => admin || !option.adminOnly)
    .map(({ role, label }) => ({ role, label, selected: current === role }))
}

/** `getUsers`' `normalizeUser`: a name, an email and a full name that is never blank. */
export function normalizeUser<T extends DirectoryUser>(user: T): T {
  const name = user.name || user.email || ''
  const email = user.email || name
  return { ...user, name, email, full_name: user.full_name?.trim() || name || email }
}

/**
 * The rows the Users page lists (`usersList`): the CRM users without Administrator, those
 * whose address or full name contains the search as typed (case counts, as in Vue), and of the
 * chosen role unless it is All.
 */
export function listedUsers(crmUsers: DirectoryUser[], search: string, role: string): DirectoryUser[] {
  return crmUsers
    .map(normalizeUser)
    .filter((user) => user.name !== 'Administrator')
    .filter((user) => user.name.includes(search) || Boolean(user.full_name?.includes(search)))
    .filter((user) => role === 'All' || user.role === role)
}

/**
 * Whether a row's "..." menu offers Remove (`remove_crm_roles_from_user`, Unit 8 S3): a
 * manager may remove any CRM user but themselves and Administrator; only a System Manager may
 * remove a System Manager. The backend answers the others 403 ("You cannot remove yourself.",
 * "Only System Managers can modify other System Managers"), so the control is not offered.
 */
export function offersRemove(me: { name: string; admin: boolean }, user: DirectoryUser): boolean {
  if (user.name === me.name || user.name === 'Administrator') return false
  return me.admin || user.role !== 'System Manager'
}

/** The search box and the role filter show only above ten CRM users. */
export const showsUserFilters = (crmUsers: DirectoryUser[]) => crmUsers.length > 10

/** `updateInvitees`: the textarea split on commas, trimmed, and only valid addresses kept. */
export function parseInvitees(text: string): string[] {
  return text
    .split(',')
    .map((email) => email.trim())
    .filter((email) => validateEmail(email))
}

function overlap(invitees: string[], existing: string[]): string[] {
  const known = new Set(existing)
  return [...new Set(invitees)].filter((email) => known.has(email))
}

/** `userExistMessage`: the invitees who are CRM users already, or null. */
export function alreadyMemberMessage(invitees: string[], crmUsers: DirectoryUser[]): string | null {
  if (!invitees.length || !crmUsers.length) return null
  const found = overlap(
    invitees,
    crmUsers.map((user) => user.name),
  )
  return found.length ? `User with email ${found.join(', ')} already exists` : null
}

/** `inviteeExistMessage`: the invitees with a pending invitation, or null. */
export function alreadyInvitedMessage(invitees: string[], pending: { email: string }[]): string | null {
  if (!invitees.length || !pending.length) return null
  const found = overlap(
    invitees,
    pending.map((row) => row.email),
  )
  return found.length ? `User with email ${found.join(', ')} already invited` : null
}

/** `AddExistingUserModal.vue`'s `existingEmails`: the CRM users and Vue's fixed admin address. */
export const existingEmails = (crmUsers: DirectoryUser[]) => [
  ...crmUsers.map((user) => user.name),
  'admin@example.com',
]

/**
 * Whether the Add Existing User box offers what was typed as a choice: anything typed but an
 * address in `existing`, which `MultiSelectUserInput.vue` leaves out of its options (the list
 * then says "No results found").
 */
export function offersTyped(query: string, existing: string[]): boolean {
  const typed = query.trim()
  return Boolean(typed) && !existing.includes(typed)
}

export type AddResult = { values: string[]; error: string | null; info: string | null; query: string }

/**
 * `addValue`: a choice split on commas; each address not chosen yet and valid joins the
 * chosen ones, an invalid one stops at "{0} is an invalid email address" and stays typed, one
 * chosen already says "email already exists". An address of a CRM user (`existing`) is not
 * added either, with the same sentence: Vue's list never offers one.
 */
export function addTyped(values: string[], typed: string, existing: string[]): AddResult {
  const next = [...values]
  let error: string | null = null
  let info: string | null = null
  let query = ''
  for (const part of typed.split(',')) {
    const value = part.trim()
    if (!value) continue
    if (next.includes(value) || existing.includes(value)) {
      info = 'email already exists'
      continue
    }
    if (!validateEmail(value)) {
      error = `${value} is an invalid email address`
      query = value
      continue
    }
    next.push(value)
  }
  return { values: next, error, info, query: error ? query : '' }
}
