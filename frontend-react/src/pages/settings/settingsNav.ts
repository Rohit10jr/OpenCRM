/**
 * `Settings.vue`'s list of settings pages: its groups, their labels and order, each item's
 * label, and who sees each group and item (`isManager()`, `isAdmin()`), exactly as it writes
 * them. Here each item is a page with its own address (VUE_DIVERGENCES.md 18).
 */
import { isAdmin, isManager, type Role } from '@/components/layout/shell'

export type SettingsPath =
  | '/settings/profile'
  | '/settings/preferences'
  | '/settings/general'
  | '/settings/dashboard'
  | '/settings/defaults'
  | '/settings/brand'
  | '/settings/users'
  | '/settings/invite'
  | '/settings/hierarchy'
  | '/settings/email-accounts'
  | '/settings/email-templates'
  | '/settings/assignment-rules'
  | '/settings/sla'
  | '/settings/home-actions'
  | '/settings/telephony'

export type SettingsIcon =
  | 'avatar'
  | 'sliders'
  | 'settings'
  | 'dashboard'
  | 'monitor-cog'
  | 'sparkle'
  | 'user'
  | 'user-plus'
  | 'network'
  | 'email'
  | 'email-template'
  | 'assignment'
  | 'shield-check'
  | 'house'
  | 'phone'

export type SettingsItem = { label: string; to: SettingsPath; icon: SettingsIcon }
export type SettingsGroup = { label: string; items: SettingsItem[] }

type Condition = (role: Role) => boolean
type GroupDef = { label: string; condition?: Condition; items: (SettingsItem & { condition?: Condition })[] }

const GROUPS: GroupDef[] = [
  {
    label: 'User Configuration',
    items: [
      { label: 'Profile', to: '/settings/profile', icon: 'avatar' },
      { label: 'Preferences', to: '/settings/preferences', icon: 'sliders' },
    ],
  },
  {
    label: 'System Configuration',
    condition: isManager,
    items: [
      { label: 'General', to: '/settings/general', icon: 'settings' },
      { label: 'Dashboard', to: '/settings/dashboard', icon: 'dashboard' },
      // Vue's port shows Defaults to a System Manager alone (UPSTREAM_BUGS.md 50).
      { label: 'Defaults', to: '/settings/defaults', icon: 'monitor-cog', condition: isAdmin },
      { label: 'Brand', to: '/settings/brand', icon: 'sparkle' },
    ],
  },
  {
    label: 'User Management',
    condition: isManager,
    items: [
      { label: 'Users', to: '/settings/users', icon: 'user', condition: isManager },
      { label: 'Invite User', to: '/settings/invite', icon: 'user-plus', condition: isManager },
      { label: 'Sales Hierarchy', to: '/settings/hierarchy', icon: 'network', condition: isManager },
    ],
  },
  {
    label: 'Email',
    items: [
      { label: 'Accounts', to: '/settings/email-accounts', icon: 'email', condition: isManager },
      { label: 'Templates', to: '/settings/email-templates', icon: 'email-template' },
    ],
  },
  {
    label: 'Automation & Rules',
    condition: isManager,
    items: [
      { label: 'Assignment Rules', to: '/settings/assignment-rules', icon: 'assignment' },
      { label: 'SLA Policies', to: '/settings/sla', icon: 'shield-check' },
    ],
  },
  {
    label: 'Customization',
    condition: isManager,
    items: [{ label: 'Home Actions', to: '/settings/home-actions', icon: 'house' }],
  },
  {
    // WhatsApp, ERPNext and Lead Syncing are commented out in Vue: "Hidden by the owner's
    // decision on 16 Oct 2026: only Telephony is shown under Integrations for now".
    label: 'Integrations',
    items: [{ label: 'Telephony', to: '/settings/telephony', icon: 'phone' }],
  },
]

/** The groups and items `role` sees, in Vue's order. */
export function settingsNav(role: Role): SettingsGroup[] {
  return GROUPS.filter((group) => !group.condition || group.condition(role)).map((group) => ({
    label: group.label,
    items: group.items
      .filter((item) => !item.condition || item.condition(role))
      .map(({ label, to, icon }) => ({ label, to, icon })),
  }))
}

const LISTED = new Set<string>(GROUPS.flatMap((group) => group.items.map((item) => item.to)))

/**
 * Pages in no one's list that still open by address, and for whom: the condition of the item Vue
 * has commented out (`isManager()` for WhatsApp).
 */
const UNLISTED: Record<string, Condition> = { '/settings/whatsapp': isManager }

/**
 * Where an address under `/settings` goes instead of where it points: `/settings` itself to
 * the first page the user's list shows (Vue opens on its first item), and a page of the list
 * the user's list does not show, or an unlisted page that is not for them, to that same first
 * page. Anything else (a page shown, an address no list names) stays: null.
 */
export function settingsRedirect(pathname: string, role: Role): SettingsPath | null {
  const path = pathname.replace(/\/+$/, '') || '/'
  const visible = settingsNav(role).flatMap((group) => group.items)
  const first = visible[0].to
  if (path === '/settings') return first
  if (LISTED.has(path) && !visible.some((item) => item.to === path)) return first
  if (path in UNLISTED && !UNLISTED[path](role)) return first
  return null
}
