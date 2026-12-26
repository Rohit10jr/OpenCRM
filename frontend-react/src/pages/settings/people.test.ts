import { describe, expect, it } from 'vitest'
import {
  addTyped,
  alreadyInvitedMessage,
  alreadyMemberMessage,
  existingEmails,
  listedUsers,
  offersRemove,
  offersTyped,
  parseInvitees,
  roleLabel,
  roleMenu,
  roleOptions,
  showsUserFilters,
} from './people'

const crm = [
  { name: 'Administrator', email: 'admin@example.com', full_name: 'Administrator', role: 'System Manager' },
  { name: 'grace@example.com', full_name: 'Grace Hopper', role: 'Sales Manager' },
  { name: 'ada@example.com', full_name: 'Ada Lovelace', role: 'Sales User' },
  { name: 'alan@example.com', full_name: '', role: 'Sales User' },
]

describe('the Users list (Users.vue usersList)', () => {
  it('leaves Administrator out and keeps the directory order', () => {
    expect(listedUsers(crm, '', 'All').map((u) => u.name)).toEqual([
      'grace@example.com',
      'ada@example.com',
      'alan@example.com',
    ])
  })

  it('searches the address and the full name with case, as Vue', () => {
    expect(listedUsers(crm, 'Ada', 'All').map((u) => u.name)).toEqual(['ada@example.com'])
    expect(listedUsers(crm, 'ada', 'All').map((u) => u.name)).toEqual(['ada@example.com'])
    expect(listedUsers(crm, 'ADA', 'All')).toEqual([])
  })

  it('filters by role, and gives a blank full name the address', () => {
    expect(listedUsers(crm, '', 'Sales User').map((u) => u.full_name)).toEqual(['Ada Lovelace', 'alan@example.com'])
  })

  it('shows the search and role filter above ten users only', () => {
    expect(showsUserFilters(crm)).toBe(false)
    expect(showsUserFilters(Array.from({ length: 11 }, (_, i) => ({ name: `u${i}` })))).toBe(true)
    expect(showsUserFilters(Array.from({ length: 10 }, (_, i) => ({ name: `u${i}` })))).toBe(false)
  })
})

describe('the roles', () => {
  it('labels them Admin, Manager and Sales User', () => {
    expect(roleLabel('System Manager')).toBe('Admin')
    expect(roleLabel('Sales Manager')).toBe('Manager')
    expect(roleLabel('Sales User')).toBe('Sales User')
    expect(roleLabel(null)).toBe('')
  })

  it('offers Manager and Admin to an admin only (Role, Invite As)', () => {
    expect(roleOptions(true).map((o) => o.label)).toEqual(['Sales User', 'Manager', 'Admin'])
    expect(roleOptions(false).map((o) => o.label)).toEqual(['Sales User'])
  })

  it("draws a row's role menu as frappe-ui does: its conditions applied", () => {
    expect(roleMenu(true, 'Sales User')).toEqual([
      { role: 'System Manager', label: 'Admin', selected: false },
      { role: 'Sales Manager', label: 'Manager', selected: false },
      { role: 'Sales User', label: 'Sales User', selected: true },
    ])
    expect(roleMenu(false, 'Sales Manager')).toEqual([{ role: 'Sales User', label: 'Sales User', selected: false }])
  })
})

describe('the invite box (InviteUserPage.vue)', () => {
  it('keeps only valid addresses, trimmed', () => {
    expect(parseInvitees(' a@example.com, not-an-email,b@example.com ,')).toEqual(['a@example.com', 'b@example.com'])
    expect(parseInvitees('')).toEqual([])
  })

  it('names the invitees who are CRM users already', () => {
    expect(alreadyMemberMessage(['ada@example.com', 'new@example.com'], crm)).toBe(
      'User with email ada@example.com already exists',
    )
    expect(alreadyMemberMessage(['new@example.com'], crm)).toBeNull()
    expect(alreadyMemberMessage([], crm)).toBeNull()
  })

  it('names the invitees with a pending invitation', () => {
    const pending = [{ email: 'p@example.com' }, { email: 'q@example.com' }]
    expect(alreadyInvitedMessage(['q@example.com', 'p@example.com', 'p@example.com'], pending)).toBe(
      'User with email q@example.com, p@example.com already invited',
    )
    expect(alreadyInvitedMessage(['x@example.com'], pending)).toBeNull()
    expect(alreadyInvitedMessage(['x@example.com'], [])).toBeNull()
  })
})

describe('the Add Existing User box (MultiSelectUserInput.vue addValue)', () => {
  const existing = existingEmails(crm)

  it("counts Vue's fixed admin address among the existing ones", () => {
    expect(existing).toContain('admin@example.com')
    expect(existing).toContain('ada@example.com')
  })

  it('offers what was typed, but not a CRM user’s address', () => {
    expect(offersTyped('new@example.com', existing)).toBe(true)
    expect(offersTyped(' ada@example.com ', existing)).toBe(false)
    expect(offersTyped('  ', existing)).toBe(false)
  })

  it('adds valid addresses, keeps an invalid one typed with its sentence', () => {
    expect(addTyped([], 'new@example.com', existing)).toEqual({
      values: ['new@example.com'],
      error: null,
      info: null,
      query: '',
    })
    expect(addTyped(['a@example.com'], 'nope, b@example.com', existing)).toEqual({
      values: ['a@example.com', 'b@example.com'],
      error: 'nope is an invalid email address',
      info: null,
      query: 'nope',
    })
  })

  it('says "email already exists" for one chosen already or a CRM user', () => {
    expect(addTyped(['a@example.com'], 'a@example.com', existing)).toMatchObject({
      values: ['a@example.com'],
      info: 'email already exists',
    })
    expect(addTyped([], 'ada@example.com', existing)).toMatchObject({ values: [], info: 'email already exists' })
  })
})

describe('offersRemove (Unit 8, S3)', () => {
  const sm = { name: 'root@example.com', role: 'System Manager' }
  const manager = { name: 'grace@example.com', role: 'Sales Manager' }
  const salesUser = { name: 'ada@example.com', role: 'Sales User' }

  it('is never offered on one\'s own row or on Administrator', () => {
    expect(offersRemove({ name: 'grace@example.com', admin: false }, manager)).toBe(false)
    expect(offersRemove({ name: 'root@example.com', admin: true }, sm)).toBe(false)
    expect(offersRemove({ name: 'root@example.com', admin: true }, { name: 'Administrator', role: 'System Manager' })).toBe(false)
  })

  it('is offered to a Sales Manager on a manager or sales user, not on a System Manager', () => {
    const me = { name: 'grace@example.com', admin: false }
    expect(offersRemove(me, salesUser)).toBe(true)
    expect(offersRemove(me, { name: 'bob@example.com', role: 'Sales Manager' })).toBe(true)
    expect(offersRemove(me, sm)).toBe(false)
  })

  it('is offered to an admin on every other row, a System Manager\'s included', () => {
    const me = { name: 'Administrator', admin: true }
    expect(offersRemove(me, sm)).toBe(true)
    expect(offersRemove(me, manager)).toBe(true)
    expect(offersRemove(me, salesUser)).toBe(true)
  })
})
