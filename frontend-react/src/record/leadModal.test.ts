import { describe, expect, it } from 'vitest'
import { initialLead, prepareLead, validateLead } from './leadModal'

/** `LeadModal.vue`: the starting draft, the checks (Vue's messages) and what is sent. */
describe('initialLead', () => {
  it('starts with 1-10 employees, the user as owner and the first status', () => {
    expect(initialLead('ada@example.com', 'New')).toEqual({
      no_of_employees: '1-10',
      lead_owner: 'ada@example.com',
      status: 'New',
    })
  })

  it('keeps an owner and status the caller gave', () => {
    expect(initialLead('ada@example.com', 'New', { status: 'Qualified' }).status).toBe('Qualified')
  })
})

describe('validateLead', () => {
  const valid = { first_name: 'Ada', status: 'New' }

  it('passes a lead with a first name and a status', () => {
    expect(validateLead(valid)).toBeNull()
  })

  it('names the first problem in Vue’s words', () => {
    expect(validateLead({ status: 'New' })).toBe('First Name is mandatory')
    expect(validateLead({ ...valid, mobile_no: 'call me' })).toBe('Mobile number should be a number')
    expect(validateLead({ ...valid, mobile_no: '+1 (555) 010-0' })).toBeNull()
    expect(validateLead({ ...valid, email: 'ada' })).toBe('Invalid email address')
    expect(validateLead({ first_name: 'Ada' })).toBe('Status is required')
  })

  // Vue checks only for an `@`; the backend's own address check speaks for the rest.
  it('leaves an address with an @ to the backend', () => {
    expect(validateLead({ ...valid, email: 'x@' })).toBeNull()
  })
})

describe('prepareLead', () => {
  it('adds https:// to a website without a scheme and drops commas from a typed revenue', () => {
    expect(prepareLead({ website: 'example.com', annual_revenue: '1,000' })).toEqual({
      website: 'https://example.com',
      annual_revenue: '1000',
    })
    expect(prepareLead({ website: 'http://example.com' }).website).toBe('http://example.com')
  })
})
