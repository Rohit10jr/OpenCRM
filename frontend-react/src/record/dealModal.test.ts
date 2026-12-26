import { describe, expect, it } from 'vitest'
import { dealSectionHidden, initialDeal, prepareDeal, validateDeal } from './dealModal'

const NEW = { existingOrganization: false, existingContact: false }
const EXISTING = { existingOrganization: true, existingContact: true }

describe('initialDeal', () => {
  it('starts as DealModal.vue: 1-10 employees, the user as owner, the first status', () => {
    expect(initialDeal('ada@example.com', 'Qualification')).toEqual({
      no_of_employees: '1-10',
      deal_owner: 'ada@example.com',
      status: 'Qualification',
    })
  })

  it('keeps a caller default over the owner and status', () => {
    expect(initialDeal('ada@example.com', 'Qualification', { status: 'Won' }).status).toBe('Won')
  })
})

describe('dealSectionHidden', () => {
  it('shows the details sections while the switches are off', () => {
    expect(dealSectionHidden('organization_section', NEW, true)).toBe(true)
    expect(dealSectionHidden('organization_details_section', NEW)).toBe(false)
    expect(dealSectionHidden('contact_section', NEW, true)).toBe(true)
    expect(dealSectionHidden('contact_details_section', NEW)).toBe(false)
  })

  it('shows the pickers when a switch is on', () => {
    expect(dealSectionHidden('organization_section', EXISTING, true)).toBe(false)
    expect(dealSectionHidden('organization_details_section', EXISTING)).toBe(true)
    expect(dealSectionHidden('contact_section', EXISTING, true)).toBe(false)
    expect(dealSectionHidden('contact_details_section', EXISTING)).toBe(true)
  })

  it('leaves other sections as stored', () => {
    expect(dealSectionHidden('deal_section', EXISTING, undefined)).toBeUndefined()
    expect(dealSectionHidden('deal_section', NEW, true)).toBe(true)
  })
})

describe('validateDeal', () => {
  it('has Vue’s messages, in Vue’s order', () => {
    expect(validateDeal({ status: 'Won', mobile_no: '12ab' })).toBe('Mobile number should be a number')
    expect(validateDeal({ status: 'Won', email: 'nobody' })).toBe('Invalid email address')
    expect(validateDeal({})).toBe('Status is required')
    expect(validateDeal({ status: 'Won', mobile_no: '+1 (555) 01-20', email: 'a@b.c' })).toBeNull()
  })
})

describe('prepareDeal', () => {
  it('drops the picked contact and organization when making new ones', () => {
    const out = prepareDeal({ contact: 'C-1', organization: 'Org', first_name: 'A', website: 'x.com' }, NEW)
    expect(out).toMatchObject({ contact: null, organization: null, first_name: 'A', website: 'https://x.com' })
  })

  it('drops the typed contact when choosing an existing one', () => {
    const out = prepareDeal({ contact: 'C-1', organization: 'Org', first_name: 'A', email: 'a@b.c' }, EXISTING)
    expect(out).toMatchObject({ contact: 'C-1', organization: 'Org', first_name: null, email: null, mobile_no: null })
  })

  it('takes the commas out of a typed revenue', () => {
    expect(prepareDeal({ annual_revenue: '1,000' }, NEW).annual_revenue).toBe('1000')
  })
})
