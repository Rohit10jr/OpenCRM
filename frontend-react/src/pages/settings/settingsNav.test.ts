import { describe, expect, it } from 'vitest'
import { SETTINGS_SCREENS, settingsNav, settingsScreen } from './settingsNav'

const labels = (role: string) =>
  settingsNav(role).map((group) => `${group.label}: ${group.items.map((item) => item.label).join(', ')}`)

describe('settingsNav', () => {
  it('shows a System Manager every group and item, Defaults included', () => {
    expect(labels('System Manager')).toEqual([
      'User Configuration: Profile, Preferences',
      'System Configuration: General, Dashboard, Defaults, Brand',
      'User Management: Users, Invite User, Sales Hierarchy',
      'Email: Accounts, Templates',
      'Automation & Rules: Assignment Rules, SLA Policies',
      'Customization: Home Actions',
      'Integrations: Telephony',
    ])
  })

  it('shows a Sales Manager all but Defaults', () => {
    expect(labels('Sales Manager')).toEqual([
      'User Configuration: Profile, Preferences',
      'System Configuration: General, Dashboard, Brand',
      'User Management: Users, Invite User, Sales Hierarchy',
      'Email: Accounts, Templates',
      'Automation & Rules: Assignment Rules, SLA Policies',
      'Customization: Home Actions',
      'Integrations: Telephony',
    ])
  })

  it('shows a Sales User Profile, Preferences, Templates and Telephony', () => {
    expect(labels('Sales User')).toEqual([
      'User Configuration: Profile, Preferences',
      'Email: Templates',
      'Integrations: Telephony',
    ])
  })

  it('never lists ERPNext, WhatsApp or Lead Syncing', () => {
    for (const role of ['System Manager', 'Sales Manager', 'Sales User']) {
      const items = settingsNav(role).flatMap((group) => group.items)
      for (const hidden of ['ERPNext', 'WhatsApp', 'Lead Syncing']) {
        expect(items.map((item) => item.label)).not.toContain(hidden)
      }
      for (const hidden of ['erpnext', 'whatsapp', 'lead-syncing']) {
        expect(items.map((item) => item.screen)).not.toContain(hidden)
      }
    }
  })
})

describe('settingsScreen', () => {
  const ROLES = ['System Manager', 'Sales Manager', 'Sales User']

  it('opens the first screen the user sees for an empty value', () => {
    for (const role of ROLES) {
      expect(settingsScreen('', role)).toBe('profile')
      expect(settingsScreen('/', role)).toBe('profile')
    }
  })

  it('opens that first screen instead of one the user does not see', () => {
    expect(settingsScreen('users', 'Sales User')).toBe('profile')
    expect(settingsScreen('general', 'Sales User')).toBe('profile')
    expect(settingsScreen('defaults', 'Sales Manager')).toBe('profile')
  })

  it('opens a screen the user sees', () => {
    expect(settingsScreen('defaults', 'System Manager')).toBe('defaults')
    expect(settingsScreen('users', 'Sales Manager')).toBe('users')
    expect(settingsScreen('email-templates', 'Sales User')).toBe('email-templates')
    expect(settingsScreen('telephony/', 'Sales User')).toBe('telephony')
  })

  it('opens for each role exactly its list and the unlisted screens it may open', () => {
    const opened = (role: string) => SETTINGS_SCREENS.filter((screen) => settingsScreen(screen, role) === screen)
    expect(opened('System Manager')).toEqual([...SETTINGS_SCREENS])
    expect(opened('Sales Manager')).toEqual(SETTINGS_SCREENS.filter((screen) => screen !== 'defaults'))
    expect(opened('Sales User')).toEqual(['profile', 'profile/email', 'preferences', 'email-templates', 'telephony'])
  })

  it('opens Profile\'s Emails & Signature screen for every user', () => {
    for (const role of ROLES) expect(settingsScreen('profile/email', role)).toBe('profile/email')
  })

  it('opens nothing for a value that names no screen', () => {
    for (const role of ROLES) {
      for (const value of ['erpnext', 'lead-syncing', 'nonsense', 'profile/nonsense', 'constructor', '__proto__']) {
        expect(settingsScreen(value, role)).toBeNull()
      }
    }
  })

  it('opens the unlisted WhatsApp screen for a manager and an administrator, and the first screen for others', () => {
    expect(settingsScreen('whatsapp', 'System Manager')).toBe('whatsapp')
    expect(settingsScreen('whatsapp', 'Sales Manager')).toBe('whatsapp')
    for (const role of ['Sales User', null, undefined]) {
      expect(settingsScreen('whatsapp', role)).toBe('profile')
      expect(settingsScreen('whatsapp/', role)).toBe('profile')
    }
  })
})
