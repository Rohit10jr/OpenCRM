import { describe, expect, it } from 'vitest'
import type { SavedView } from '@/api/types'
import {
  appMenuEntries,
  homeLanding,
  isEmoji,
  isOpenableRoute,
  isManager,
  onboardingCompleted,
  shellGate,
  sidebarFooter,
  sidebarLinks,
  unreadLabel,
  userMenuGroups,
  viewSections,
  type DropdownItem,
} from './shell'

// The roles `users/directory/` gives the seed users, and a user with none.
const ADMIN = 'System Manager'
const MANAGER = 'Sales Manager'
const SALES = 'Sales User'

const LIST_LINKS = ['Leads', 'Deals', 'Contacts', 'Organizations', 'Notes', 'Tasks', 'Call Logs']

describe('sidebar entries by role (AppSidebar.vue)', () => {
  // Every role sees the same links: `links` has no role condition, only Dashboard's
  // `!props.mobile`.
  it.each([
    [ADMIN, false, ['Dashboard', ...LIST_LINKS]],
    [MANAGER, false, ['Dashboard', ...LIST_LINKS]],
    [SALES, false, ['Dashboard', ...LIST_LINKS]],
    [ADMIN, true, LIST_LINKS],
    [MANAGER, true, LIST_LINKS],
    [SALES, true, LIST_LINKS],
  ])('%s, narrow %s', (_role, mobile, expected) => {
    expect(sidebarLinks({ mobile }).map((link) => link.label)).toEqual(expected)
  })

  it('links each list to its screen', () => {
    expect(sidebarLinks({ mobile: false }).map((link) => link.to)).toEqual([
      '/dashboard',
      '/leads/view',
      '/deals/view',
      '/contacts/view',
      '/organizations/view',
      '/notes/view',
      '/tasks/view',
      '/call-logs/view',
    ])
  })

  // `isManager() && isDemoDataCreated` for Clear Demo Data; the banner or Help by the
  // onboarding steps; Collapse always; nothing in the narrow sidebar.
  it.each([
    [ADMIN, false, true, false, ['getting-started', 'clear-demo-data', 'collapse']],
    [MANAGER, false, true, false, ['getting-started', 'clear-demo-data', 'collapse']],
    [SALES, false, true, false, ['getting-started', 'collapse']],
    [null, false, true, false, ['getting-started', 'collapse']],
    [ADMIN, false, false, false, ['getting-started', 'collapse']],
    [ADMIN, false, true, true, ['clear-demo-data', 'help', 'collapse']],
    [SALES, false, false, true, ['help', 'collapse']],
    [ADMIN, true, true, false, []],
    [SALES, true, false, true, []],
  ] as const)(
    'footer: %s, narrow %s, demo data %s, onboarding done %s',
    (role, mobile, demoDataCreated, done, expected) => {
      expect(
        sidebarFooter({ mobile, role, demoDataCreated, onboardingCompleted: done }),
      ).toEqual(expected)
    },
  )

  it.each([
    [ADMIN, true],
    [MANAGER, true],
    [SALES, false],
    [null, false],
    ['', false],
  ])('isManager(%s) is %s', (role, expected) => {
    expect(isManager(role)).toBe(expected)
  })
})

describe('onboardingCompleted', () => {
  const ALL = [
    'setup_your_password',
    'create_first_lead',
    'invite_your_team',
    'convert_lead_to_deal',
    'create_first_task',
    'create_first_note',
    'add_first_comment',
    'send_first_email',
    'change_deal_status',
  ]
  const stored = (names: string[], flag: 'completed' | 'skipped' = 'completed') => ({
    frappecrm_onboarding_status: names.map((name) => ({ name, [flag]: true })),
  })

  it('is not done with no status', () => {
    expect(onboardingCompleted({}, ADMIN)).toBe(false)
    expect(onboardingCompleted(undefined, SALES)).toBe(false)
  })

  it('is done when every step is completed or skipped', () => {
    expect(onboardingCompleted(stored(ALL), ADMIN)).toBe(true)
    expect(onboardingCompleted(stored(ALL, 'skipped'), SALES)).toBe(true)
  })

  it('does not wait on inviting the team for a Sales User, but does for a manager', () => {
    const withoutInvite = stored(ALL.filter((name) => name !== 'invite_your_team'))
    expect(onboardingCompleted(withoutInvite, SALES)).toBe(true)
    expect(onboardingCompleted(withoutInvite, MANAGER)).toBe(false)
  })

  it('is not done while a step is open', () => {
    expect(onboardingCompleted(stored(ALL.slice(1)), SALES)).toBe(false)
  })
})

const view = (fields: Partial<SavedView> & { name: string }): SavedView => ({ ...fields })

describe('viewSections', () => {
  it('lists Public Views before Pinned Views, a view that is both in both', () => {
    const sections = viewSections([
      view({ name: '1', label: 'Hot', route_name: 'Leads', pinned: true }),
      view({ name: '2', label: 'Team', route_name: 'Deals', public: true, type: 'kanban' }),
      view({ name: '3', label: 'Both', route_name: 'Contacts', public: true, pinned: true }),
      view({ name: '4', label: 'Mine', route_name: 'Notes' }),
    ])
    expect(sections.map((s) => [s.name, s.views.map((v) => v.label)])).toEqual([
      ['Public Views', ['Team', 'Both']],
      ['Pinned Views', ['Hot', 'Both']],
    ])
    expect(sections[0].views[0]).toMatchObject({ to: '/deals/view/kanban', view: '2' })
    expect(sections[1].views[0]).toMatchObject({ to: '/leads/view/list', view: '1' })
  })

  it('has no section without views, and skips a route this app does not have', () => {
    expect(viewSections([])).toEqual([])
    expect(viewSections([view({ name: '9', route_name: 'Elsewhere', pinned: true })])).toEqual([])
  })

  it('keeps an emoji icon and leaves any other icon to the route', () => {
    const [section] = viewSections([
      view({ name: '1', route_name: 'Leads', pinned: true, icon: '🔥' }),
      view({ name: '2', route_name: 'Leads', pinned: true, icon: 'star' }),
    ])
    expect(section.views.map((v) => v.emoji)).toEqual(['🔥', undefined])
    expect(isEmoji('👍🏽')).toBe(true)
    expect(isEmoji('a')).toBe(false)
  })
})

describe('homeLanding (router.js, Home)', () => {
  it('opens the leads list when no view is default', () => {
    expect(homeLanding([])).toEqual({ to: '/leads/view/list' })
    expect(homeLanding([view({ name: '1', route_name: 'Deals' })])).toEqual({
      to: '/leads/view/list',
    })
  })

  it('opens a saved default view by name, at its type', () => {
    expect(
      homeLanding([view({ name: '7', route_name: 'Deals', type: 'kanban', is_default: true })]),
    ).toEqual({ to: '/deals/view/kanban', search: { view: '7' } })
  })

  it('opens a standard default view by its type alone', () => {
    expect(
      homeLanding([
        view({ name: '3', route_name: 'Contacts', is_default: true, is_standard: true }),
      ]),
    ).toEqual({ to: '/contacts/view/list' })
  })

  it('takes the last default view, and Leads when it names no route', () => {
    expect(
      homeLanding([
        view({ name: '1', route_name: 'Deals', is_default: true }),
        view({ name: '2', is_default: true }),
      ]),
    ).toEqual({ to: '/leads/view/list', search: { view: '2' } })
  })
})

// The rows `FCRM Settings` holds by default (`backend_v2` `crm-settings/`).
const DEFAULT_ITEMS: DropdownItem[] = [
  { name1: 'app_selector', label: 'Apps', type: 'Route', is_standard: true },
  { name1: 'settings', label: 'Settings', type: 'Route', icon: 'settings', is_standard: true },
  { name1: 'login_to_fc', label: 'Login to Frappe Cloud', type: 'Route', is_standard: true },
  { name1: 'about', label: 'About', type: 'Route', icon: 'info', is_standard: true },
  { name1: 'separator', label: '', type: 'Separator', is_standard: true },
  { name1: 'logout', label: 'Log out', type: 'Route', icon: 'log-out', is_standard: true },
]

const labels = (groups: ReturnType<typeof userMenuGroups>) =>
  groups.map((group) => group.map((entry) => entry.label))

describe('userMenuGroups (UserDropdown.vue)', () => {
  it('shows the default rows the same to every role, Frappe Cloud only on its sites', () => {
    expect(labels(userMenuGroups(DEFAULT_ITEMS, { narrow: false, isFcSite: false }))).toEqual([
      ['Apps', 'Settings', 'About'],
      ['Log out'],
    ])
    expect(labels(userMenuGroups(DEFAULT_ITEMS, { narrow: false, isFcSite: true }))).toEqual([
      ['Apps', 'Settings', 'Login to Frappe Cloud', 'About'],
      ['Log out'],
    ])
  })

  it('drops Settings and Frappe Cloud below 768px', () => {
    expect(labels(userMenuGroups(DEFAULT_ITEMS, { narrow: true, isFcSite: true }))).toEqual([
      ['Apps', 'About'],
      ['Log out'],
    ])
  })

  it('skips hidden rows, opens custom ones as links, and draws no empty group', () => {
    const groups = userMenuGroups(
      [
        { name1: 'about', label: 'About', is_standard: true, hidden: true },
        { label: 'Wiki', route: 'https://wiki.example', open_in_new_window: true },
        { type: 'Separator' },
        { type: 'Separator' },
        { name1: 'logout', label: 'Log out', is_standard: true },
      ],
      { narrow: false, isFcSite: false },
    )
    expect(groups).toEqual([
      [{ kind: 'link', label: 'Wiki', icon: 'external-link', route: 'https://wiki.example', newWindow: true }],
      [{ kind: 'logout', label: 'Log out' }],
    ])
  })

  it('has no rows before the settings arrive', () => {
    expect(userMenuGroups(undefined, { narrow: false, isFcSite: false })).toEqual([])
  })

  it('lists Desk first in Apps, and not this app', () => {
    expect(
      appMenuEntries([{ name: 'crm', title: 'CRM', route: '/crm' }, { name: 'hd', title: 'Helpdesk', route: '/helpdesk' }]).map(
        (app) => app.title,
      ),
    ).toEqual(['Desk', 'Helpdesk'])
  })
})

describe('unreadLabel', () => {
  it.each([
    [0, ''],
    [3, '3'],
    [999, '999'],
    [1234, '1.2K'],
    [20000, '20K'],
  ])('%i is "%s"', (count, expected) => {
    expect(unreadLabel(count)).toBe(expected)
  })
})

describe('isOpenableRoute (user-menu links and apps)', () => {
  it.each(['https://frappe.io/crm', 'http://example.com/x', '/desk', '/app/todo?x=1', 'help'])(
    'opens %j',
    (route) => expect(isOpenableRoute(route)).toBe(true),
  )

  it.each([
    'javascript:alert(1)',
    ' JavaScript:alert(1)',
    'java\tscript:alert(1)',
    'data:text/html,<b>x</b>',
    'vbscript:x',
    'file:///etc/passwd',
    'mailto:a@example.com',
    '',
    '   ',
    undefined,
    null,
  ])('ignores %j', (route) => expect(isOpenableRoute(route)).toBe(false))
})

describe('shellGate (router.js guard)', () => {
  it('draws nothing of the shell until the directory answers, whoever it turns out to be', () => {
    expect(shellGate('pending', false)).toBe('loading')
    expect(shellGate('pending', true)).toBe('loading')
  })

  it('then the shell for a CRM user and Not Permitted for anyone else', () => {
    expect(shellGate('success', true)).toBe('shell')
    expect(shellGate('success', false)).toBe('denied')
  })

  it('decides a failed read as Vue does: no CRM users, so Not Permitted', () => {
    expect(shellGate('error', true)).toBe('denied')
    expect(shellGate('error', false)).toBe('denied')
  })
})
