import { describe, expect, it } from 'vitest'
import { settingsNav, settingsRedirect } from './settingsNav'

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
      for (const hidden of ['/settings/erpnext', '/settings/whatsapp', '/settings/lead-syncing']) {
        expect(items.map((item) => item.to)).not.toContain(hidden)
      }
    }
  })
})

describe('settingsRedirect', () => {
  it('sends /settings to the first page the user sees', () => {
    expect(settingsRedirect('/settings', 'Sales User')).toBe('/settings/profile')
    expect(settingsRedirect('/settings/', 'System Manager')).toBe('/settings/profile')
  })

  it('sends a page the user does not see to that first page', () => {
    expect(settingsRedirect('/settings/users', 'Sales User')).toBe('/settings/profile')
    expect(settingsRedirect('/settings/general', 'Sales User')).toBe('/settings/profile')
    expect(settingsRedirect('/settings/defaults', 'Sales Manager')).toBe('/settings/profile')
  })

  it('leaves a page the user sees where it is', () => {
    expect(settingsRedirect('/settings/defaults', 'System Manager')).toBeNull()
    expect(settingsRedirect('/settings/users', 'Sales Manager')).toBeNull()
    expect(settingsRedirect('/settings/email-templates', 'Sales User')).toBeNull()
    expect(settingsRedirect('/settings/telephony/', 'Sales User')).toBeNull()
  })

  it('leaves Profile\'s Emails & Signature page to every user', () => {
    for (const role of ['Sales User', 'Sales Manager', 'System Manager']) {
      expect(settingsRedirect('/settings/profile/email', role)).toBeNull()
    }
  })

  it('leaves an address the list never names to the router', () => {
    expect(settingsRedirect('/settings/erpnext', 'System Manager')).toBeNull()
    expect(settingsRedirect('/settings/lead-syncing', 'Sales User')).toBeNull()
  })

  it('leaves the unlisted WhatsApp page to a manager and an administrator, and sends others on', () => {
    expect(settingsRedirect('/settings/whatsapp', 'System Manager')).toBeNull()
    expect(settingsRedirect('/settings/whatsapp', 'Sales Manager')).toBeNull()
    for (const role of ['Sales User', null, undefined]) {
      expect(settingsRedirect('/settings/whatsapp', role)).toBe('/settings/profile')
      expect(settingsRedirect('/settings/whatsapp/', role)).toBe('/settings/profile')
    }
  })
})
