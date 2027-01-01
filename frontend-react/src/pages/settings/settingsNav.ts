/**
 * `Settings.vue`'s list of settings pages: its groups, their labels and order, each item's
 * label, and who sees each group and item (`isManager()`, `isAdmin()`), exactly as it writes
 * them. Here the address keeps the open screen (VUE_DIVERGENCES.md 18).
 */
import { isAdmin, isManager, type Role } from '@/components/layout/shell'

/** Every Settings screen: its name in the address (`settingsParam.ts`), `/settings/<name>` before. */
export const SETTINGS_SCREENS = [
  'profile',
  'profile/email',
  'preferences',
  'general',
  'dashboard',
  'defaults',
  'brand',
  'users',
  'invite',
  'hierarchy',
  'email-accounts',
  'email-templates',
  'assignment-rules',
  'sla',
  'home-actions',
  'telephony',
  'whatsapp',
] as const

export type SettingsScreen = (typeof SETTINGS_SCREENS)[number]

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

export type SettingsItem = { label: string; screen: SettingsScreen; icon: SettingsIcon }
export type SettingsGroup = { label: string; items: SettingsItem[] }

type Condition = (role: Role) => boolean
type GroupDef = { label: string; condition?: Condition; items: (SettingsItem & { condition?: Condition })[] }

const GROUPS: GroupDef[] = [
  {
    label: 'User Configuration',
    items: [
      { label: 'Profile', screen: 'profile', icon: 'avatar' },
      { label: 'Preferences', screen: 'preferences', icon: 'sliders' },
    ],
  },
  {
    label: 'System Configuration',
    condition: isManager,
    items: [
      { label: 'General', screen: 'general', icon: 'settings' },
      { label: 'Dashboard', screen: 'dashboard', icon: 'dashboard' },
      // Vue's port shows Defaults to a System Manager alone (UPSTREAM_BUGS.md 50).
      { label: 'Defaults', screen: 'defaults', icon: 'monitor-cog', condition: isAdmin },
      { label: 'Brand', screen: 'brand', icon: 'sparkle' },
    ],
  },
  {
    label: 'User Management',
    condition: isManager,
    items: [
      { label: 'Users', screen: 'users', icon: 'user', condition: isManager },
      { label: 'Invite User', screen: 'invite', icon: 'user-plus', condition: isManager },
      { label: 'Sales Hierarchy', screen: 'hierarchy', icon: 'network', condition: isManager },
    ],
  },
  {
    label: 'Email',
    items: [
      { label: 'Accounts', screen: 'email-accounts', icon: 'email', condition: isManager },
      { label: 'Templates', screen: 'email-templates', icon: 'email-template' },
    ],
  },
  {
    label: 'Automation & Rules',
    condition: isManager,
    items: [
      { label: 'Assignment Rules', screen: 'assignment-rules', icon: 'assignment' },
      { label: 'SLA Policies', screen: 'sla', icon: 'shield-check' },
    ],
  },
  {
    label: 'Customization',
    condition: isManager,
    items: [{ label: 'Home Actions', screen: 'home-actions', icon: 'house' }],
  },
  {
    // WhatsApp, ERPNext and Lead Syncing are commented out in Vue: "Hidden by the owner's
    // decision on 16 Oct 2026: only Telephony is shown under Integrations for now".
    label: 'Integrations',
    items: [{ label: 'Telephony', screen: 'telephony', icon: 'phone' }],
  },
]

/** The groups and items `role` sees, in Vue's order. */
export function settingsNav(role: Role): SettingsGroup[] {
  return GROUPS.filter((group) => !group.condition || group.condition(role)).map((group) => ({
    label: group.label,
    items: group.items
      .filter((item) => !item.condition || item.condition(role))
      .map(({ label, screen, icon }) => ({ label, screen, icon })),
  }))
}

/**
 * Screens in no one's list that still open by address, and for whom: Profile's "Emails &
 * Signature" for everyone, and WhatsApp on the condition of the item Vue has commented out
 * (`isManager()`).
 */
const UNLISTED = new Map<SettingsScreen, Condition>([
  ['profile/email', () => true],
  ['whatsapp', isManager],
])

/**
 * The screen a `settings` value opens for `role`: the one it names when their list shows it or it
 * is an unlisted one for them; the first of their list for an empty value (Vue opens on its first
 * item) and for a screen that is not for them; null when it names no screen.
 */
export function settingsScreen(value: string, role: Role): SettingsScreen | null {
  const name = value.replace(/\/+$/, '')
  const visible = settingsNav(role).flatMap((group) => group.items.map((item) => item.screen))
  if (!name) return visible[0]
  const screen = SETTINGS_SCREENS.find((known) => known === name)
  if (!screen) return null
  return visible.includes(screen) || UNLISTED.get(screen)?.(role) ? screen : visible[0]
}
