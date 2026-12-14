/**
 * The shell's decisions, as pure functions: which sidebar entries a user sees, which user-menu
 * entries, which saved views, and where `/` lands. Everything here is read from the Vue app
 * (`components/Layouts/AppSidebar.vue`, `components/UserDropdown.vue`, `router.js`,
 * `stores/users.js`, `stores/views.js`) and covered by `shell.test.ts`.
 */
import type { SavedView } from '@/api/types'

// ---------------------------------------------------------------- roles

/** A user's `role` from the users directory (`users/directory/`, `role`). */
export type Role = string | null | undefined

/** `stores/users.js`, `isAdmin`. */
export function isAdmin(role: Role): boolean {
  return role === 'System Manager'
}

/** `stores/users.js`, `isManager`: a Sales Manager, or an admin. */
export function isManager(role: Role): boolean {
  return role === 'Sales Manager' || isAdmin(role)
}

// ---------------------------------------------------------------- the guard

export type ShellGate = 'loading' | 'denied' | 'shell'

/**
 * `router.js`'s guard: it waits for the users directory before deciding, then sends a user it
 * does not list as a CRM user to Not Permitted. Until the directory answers there is nothing
 * to decide by, so nothing of the shell is drawn. A failed read decides as Vue's does: its
 * store then has no CRM users, so `isCrmUser()` is false.
 */
export function shellGate(
  directory: 'pending' | 'error' | 'success',
  isCrmUser: boolean,
): ShellGate {
  if (directory === 'pending') return 'loading'
  return directory === 'success' && isCrmUser ? 'shell' : 'denied'
}

// ---------------------------------------------------------------- the sidebar

/** The Vue route name of each list screen and the path it has here. */
export const LIST_ROUTES = {
  Leads: '/leads/view',
  Deals: '/deals/view',
  Contacts: '/contacts/view',
  Organizations: '/organizations/view',
  Notes: '/notes/view',
  Tasks: '/tasks/view',
  'Call Logs': '/call-logs/view',
} as const

export type ListRouteName = keyof typeof LIST_ROUTES

export type SidebarLink = {
  /** Vue's key: the route name. */
  key: 'Dashboard' | ListRouteName
  label: string
  to: string
}

/**
 * `AppSidebar.vue`'s `links`, in its order. No entry depends on the role; Dashboard is
 * left out of the narrow (mobile) sidebar, its one condition.
 */
export function sidebarLinks({ mobile }: { mobile: boolean }): SidebarLink[] {
  const links: (SidebarLink & { desktopOnly?: boolean })[] = [
    { key: 'Dashboard', label: 'Dashboard', to: '/dashboard', desktopOnly: true },
    { key: 'Leads', label: 'Leads', to: LIST_ROUTES.Leads },
    { key: 'Deals', label: 'Deals', to: LIST_ROUTES.Deals },
    { key: 'Contacts', label: 'Contacts', to: LIST_ROUTES.Contacts },
    { key: 'Organizations', label: 'Organizations', to: LIST_ROUTES.Organizations },
    { key: 'Notes', label: 'Notes', to: LIST_ROUTES.Notes },
    { key: 'Tasks', label: 'Tasks', to: LIST_ROUTES.Tasks },
    { key: 'Call Logs', label: 'Call Logs', to: LIST_ROUTES['Call Logs'] },
  ]
  return links
    .filter((link) => !(mobile && link.desktopOnly))
    .map(({ key, label, to }) => ({ key, label, to }))
}

export type FooterEntry = 'getting-started' | 'clear-demo-data' | 'help' | 'collapse'

/**
 * The entries under the views, in `AppSidebar.vue`'s order. None in the narrow sidebar
 * (`v-if="!mobile"`). The getting-started banner while the onboarding steps are open, Help
 * once they are done; Clear Demo Data for a manager while demo data exists (`isManager() &&
 * isDemoDataCreated`); Collapse always. The sign-up and trial banners are Frappe Cloud's and
 * show only on its demo and trial sites, which this port never is (`boot/`: `is_demo_site`,
 * `is_fc_site` false), so they are not built.
 */
export function sidebarFooter({
  mobile,
  role,
  demoDataCreated,
  onboardingCompleted,
}: {
  mobile: boolean
  role: Role
  demoDataCreated: boolean
  onboardingCompleted: boolean
}): FooterEntry[] {
  if (mobile) return []
  const entries: FooterEntry[] = []
  if (!onboardingCompleted) entries.push('getting-started')
  if (isManager(role) && demoDataCreated) entries.push('clear-demo-data')
  if (onboardingCompleted) entries.push('help')
  entries.push('collapse')
  return entries
}

// ---------------------------------------------------------------- onboarding

/** The steps `AppSidebar.vue` sets up, with the one that is for managers only. */
const ONBOARDING_STEPS = [
  'setup_your_password',
  'create_first_lead',
  'invite_your_team',
  'convert_lead_to_deal',
  'create_first_task',
  'create_first_note',
  'add_first_comment',
  'send_first_email',
  'change_deal_status',
] as const

type StoredStep = { name?: string; completed?: boolean; skipped?: boolean }

/**
 * Whether the user's onboarding steps are all done, from `onboarding/status/`: the steps are
 * stored under `frappecrm_onboarding_status`, each `{name, completed, skipped}`
 * (`backend_v2/tests/test_onboarding_status.py`). A step counts as done when completed or
 * skipped; an unset status (`{}`) is not done.
 *
 * frappe-ui's `useOnboarding`, which decides this in the Vue app, is the framework's and is
 * not in this repository; this reading of it is the one stated here.
 */
export function onboardingCompleted(status: unknown, role: Role): boolean {
  if (!status || typeof status !== 'object') return false
  const stored = (status as Record<string, unknown>).frappecrm_onboarding_status
  if (!Array.isArray(stored)) return false
  const done = new Set(
    (stored as StoredStep[])
      .filter((step) => step && (step.completed || step.skipped))
      .map((step) => step.name),
  )
  return ONBOARDING_STEPS.filter((name) => name !== 'invite_your_team' || isManager(role)).every(
    (name) => done.has(name),
  )
}

// ---------------------------------------------------------------- saved views

export type ViewLink = {
  key: string
  label: string
  routeName: ListRouteName
  to: string
  view: string
  /** The view's own icon when it is an emoji; otherwise the route's icon is drawn. */
  emoji?: string
}

export type ViewSection = { name: 'Public Views' | 'Pinned Views'; views: ViewLink[] }

/**
 * `AppSidebar.vue`'s `allViews` after its first section: Public Views, then Pinned Views, each
 * only when it has a view. A view that is both is in both, as in Vue. A view saved for a route
 * this app does not have is left out rather than linked to nowhere.
 */
export function viewSections(views: SavedView[]): ViewSection[] {
  const sections: ViewSection[] = []
  const publicViews = toLinks(views.filter((view) => view.public))
  if (publicViews.length) sections.push({ name: 'Public Views', views: publicViews })
  const pinned = toLinks(views.filter((view) => view.pinned))
  if (pinned.length) sections.push({ name: 'Pinned Views', views: pinned })
  return sections
}

function toLinks(views: SavedView[]): ViewLink[] {
  return views.flatMap((view) => {
    const routeName = view.route_name as ListRouteName | undefined
    if (!routeName || !(routeName in LIST_ROUTES)) return []
    const link: ViewLink = {
      key: String(view.name),
      label: view.label ?? '',
      routeName,
      to: `${LIST_ROUTES[routeName]}/${view.type || 'list'}`,
      view: String(view.name),
    }
    if (view.icon && isEmoji(view.icon)) link.emoji = view.icon
    return [link]
  })
}

/** One pictographic character (with its modifiers), as the view icon picker stores it. */
export function isEmoji(value: string): boolean {
  return /^\p{Extended_Pictographic}[\p{Extended_Pictographic}‍️\p{Emoji_Modifier}]*$/u.test(
    value,
  )
}

// ---------------------------------------------------------------- where `/` lands

export type Landing = { to: string; search?: { view: string } }

/**
 * `router.js`'s `Home` branch: the default view (the last one marked `is_default`, as the
 * views store's loop leaves it), or the leads list. A saved view opens with `?view=`; a
 * standard one by its type alone. Leads without a type opens as a list (the list screens'
 * branch of the same guard).
 */
export function homeLanding(views: SavedView[]): Landing {
  let defaultView: SavedView | undefined
  for (const view of views) if (view.is_default) defaultView = view
  if (!defaultView) return { to: `${LIST_ROUTES.Leads}/list` }

  const routeName = (defaultView.route_name || 'Leads') as ListRouteName
  const base = LIST_ROUTES[routeName] ?? LIST_ROUTES.Leads
  const to = `${base}/${defaultView.type || 'list'}`
  if (defaultView.name && !defaultView.is_standard) {
    return { to, search: { view: String(defaultView.name) } }
  }
  return { to }
}

// ---------------------------------------------------------------- the user menu

/** A row of `FCRM Settings.dropdown_items` (`CRM Dropdown Item`). */
export type DropdownItem = {
  name1?: string
  label?: string
  type?: string
  route?: string
  icon?: string
  hidden?: boolean
  is_standard?: boolean
  open_in_new_window?: boolean
}

export type MenuEntry =
  | { kind: 'apps' | 'settings' | 'login_to_fc' | 'about' | 'logout'; label: string; icon?: string }
  | { kind: 'link'; label: string; icon?: string; route: string; newWindow: boolean }

/**
 * `UserDropdown.vue`'s `dropdownItems`: the settings rows in order, hidden ones skipped, a
 * separator starting a new group. The standard rows keep their conditions: Settings not below
 * 768px (`isMobileView`), Login to Frappe Cloud only on a Frappe Cloud site and not below
 * 768px. A standard row Vue does not know, and an empty group, draw nothing.
 */
export function userMenuGroups(
  items: DropdownItem[] | undefined,
  { narrow, isFcSite }: { narrow: boolean; isFcSite: boolean },
): MenuEntry[][] {
  if (!items) return []
  const groups: MenuEntry[][] = [[]]
  for (const item of items) {
    if (item.hidden) continue
    if (item.type === 'Separator') {
      groups.push([])
      continue
    }
    const label = item.label ?? ''
    const icon = item.icon || undefined
    let entry: MenuEntry | null = null
    if (!item.is_standard) {
      entry = {
        kind: 'link',
        label,
        icon: icon ?? 'external-link',
        route: item.route ?? '',
        newWindow: Boolean(item.open_in_new_window),
      }
    } else if (item.name1 === 'app_selector') {
      entry = { kind: 'apps', label }
    } else if (item.name1 === 'settings') {
      entry = narrow ? null : { kind: 'settings', label, icon }
    } else if (item.name1 === 'login_to_fc') {
      entry = !narrow && isFcSite ? { kind: 'login_to_fc', label } : null
    } else if (item.name1 === 'about') {
      entry = { kind: 'about', label, icon }
    } else if (item.name1 === 'logout') {
      entry = { kind: 'logout', label, icon }
    }
    if (entry) groups[groups.length - 1].push(entry)
  }
  return groups.filter((group) => group.length)
}

/**
 * Whether a menu row's route may be opened: an `http:` or `https:` address, or one relative to
 * this app. The routes come from `FCRM Settings.dropdown_items` and `desk/apps/`, data an
 * administrator can edit, so any other scheme (`javascript:`, `data:`, ...) is ignored. Vue opens
 * them as given (VUE_DIVERGENCES.md 25).
 */
export function isOpenableRoute(route: string | undefined | null): boolean {
  if (!route || !route.trim()) return false
  try {
    const { protocol } = new URL(route, 'http://this-app.invalid/')
    return protocol === 'http:' || protocol === 'https:'
  } catch {
    return false
  }
}

export type AppEntry = { name: string; title: string; route: string; logo?: string }

/** The Apps submenu: the Desk entry, then every app `desk/apps/` lists but this one. */
export function appMenuEntries(apps: AppEntry[] | undefined): AppEntry[] {
  const desk: AppEntry = {
    name: 'frappe',
    logo: '/assets/frappe/images/framework.png',
    title: 'Desk',
    route: '/desk',
  }
  return [desk, ...(apps ?? []).filter((app) => app.name !== 'crm')]
}

// ---------------------------------------------------------------- the unread count

/** `formatCompactNumber`: `1.2K` for 1,234. Zero shows nothing. */
export function unreadLabel(count: number): string {
  if (!count) return ''
  return new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(
    count,
  )
}
