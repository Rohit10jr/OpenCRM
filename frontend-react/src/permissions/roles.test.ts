import { describe, expect, it } from 'vitest'
import { canManageAssignmentRules, canManageEmailAccounts, canManageEmailTemplates, rolesOf } from './roles'

// `users/directory/` rows as backend_v2 gives them (`accounts/directory.py`), the role groups
// as `update_user_role` sets them (`accounts/user_roles.py`).
const ADMINISTRATOR = { name: 'Administrator', role: 'System Manager', roles: ['System Manager', 'All'] }
const SYSTEM_MANAGER = {
  name: 'sm@example.com',
  role: 'System Manager',
  roles: ['System Manager', 'Sales Manager', 'Sales User', 'All', 'Guest'],
}
// An account given System Manager outside the CRM's role routes, which set all three.
const SYSTEM_MANAGER_ONLY = { name: 'smonly@example.com', role: 'System Manager', roles: ['System Manager', 'All', 'Guest'] }
const MANAGER = { name: 'grace@example.com', role: 'Sales Manager', roles: ['Sales Manager', 'Sales User', 'All', 'Guest'] }
const SALES = { name: 'ada@example.com', role: 'Sales User', roles: ['Sales User', 'All', 'Guest'] }

describe('rolesOf', () => {
  it.each([
    ['Administrator', ADMINISTRATOR, { isAdministrator: true, isAdmin: true, isManager: true, isSalesUser: false, hasCrmRole: true }],
    ['a System Manager', SYSTEM_MANAGER, { isAdministrator: false, isAdmin: true, isManager: true, isSalesUser: false, hasCrmRole: true }],
    ['a Sales Manager', MANAGER, { isAdministrator: false, isAdmin: false, isManager: true, isSalesUser: false, hasCrmRole: true }],
    ['a Sales User', SALES, { isAdministrator: false, isAdmin: false, isManager: false, isSalesUser: true, hasCrmRole: true }],
  ])('%s', (_label, user, expected) => {
    const roles = rolesOf(user)
    expect({
      isAdministrator: roles.isAdministrator,
      isAdmin: roles.isAdmin,
      isManager: roles.isManager,
      isSalesUser: roles.isSalesUser,
      hasCrmRole: roles.hasCrmRole,
    }).toEqual(expected)
  })

  it('reads a user the directory does not list, or no user, as no role at all', () => {
    for (const user of [undefined, null, { name: 'x@example.com' }, { name: 'x@example.com', role: null, roles: [] }]) {
      const roles = rolesOf(user)
      expect(roles.hasCrmRole).toBe(false)
      expect(roles.isManager).toBe(false)
      expect(roles.isSalesUser).toBe(false)
      expect(roles.holds('Sales User')).toBe(false)
    }
  })

  it('tells whether the user holds one role by name, beside the main role', () => {
    // backend_v2 publishes a view for Administrator or a holder of Sales Manager
    // (`configuration/view_settings.py`, `set_public`): Vue's isManager() says yes to both
    // System Managers, the role list tells them apart.
    expect(rolesOf(SYSTEM_MANAGER).holds('Sales Manager')).toBe(true)
    expect(rolesOf(SYSTEM_MANAGER_ONLY).holds('Sales Manager')).toBe(false)
    expect(rolesOf(SYSTEM_MANAGER_ONLY).isManager).toBe(true)
    expect(rolesOf(MANAGER).holds('Sales Manager')).toBe(true)
    expect(rolesOf(SALES).holds('Sales Manager')).toBe(false)
  })

  it('lets Administrator pass every role check, as the backend does', () => {
    expect(rolesOf(ADMINISTRATOR).holds('Sales Manager')).toBe(true)
    expect(rolesOf(ADMINISTRATOR).holds('Sales User')).toBe(true)
  })
})

describe('canManageEmailTemplates', () => {
  it('is offered to a System Manager and Administrator, not to a Sales Manager or Sales User', () => {
    expect(canManageEmailTemplates(rolesOf(ADMINISTRATOR))).toBe(true)
    expect(canManageEmailTemplates(rolesOf(SYSTEM_MANAGER))).toBe(true)
    expect(canManageEmailTemplates(rolesOf(SYSTEM_MANAGER_ONLY))).toBe(true)
    expect(canManageEmailTemplates(rolesOf(MANAGER))).toBe(false)
    expect(canManageEmailTemplates(rolesOf(SALES))).toBe(false)
  })
})

describe('canManageEmailAccounts and canManageAssignmentRules', () => {
  it('are a System Manager\'s and Administrator\'s, not a Sales Manager\'s or Sales User\'s', () => {
    for (const check of [canManageEmailAccounts, canManageAssignmentRules]) {
      expect(check(rolesOf(ADMINISTRATOR))).toBe(true)
      expect(check(rolesOf(SYSTEM_MANAGER))).toBe(true)
      expect(check(rolesOf(SYSTEM_MANAGER_ONLY))).toBe(true)
      expect(check(rolesOf(MANAGER))).toBe(false)
      expect(check(rolesOf(SALES))).toBe(false)
    }
  })
})
