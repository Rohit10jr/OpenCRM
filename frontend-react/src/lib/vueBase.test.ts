import { describe, expect, it } from 'vitest'
import { withoutVueBase } from './vueBase'

describe('withoutVueBase', () => {
  it('drops the prefix from an emailed link and keeps its query', () => {
    expect(withoutVueBase('/crm/update-password?key=a-b_c')).toBe('/update-password?key=a-b_c')
    expect(withoutVueBase('/crm/accept-invitation?key=0f1e')).toBe('/accept-invitation?key=0f1e')
  })

  it('keeps a hash and deeper paths', () => {
    expect(withoutVueBase('/crm/leads/CRM-LEAD-1#activity')).toBe('/leads/CRM-LEAD-1#activity')
  })

  it('turns the bare prefix into the root', () => {
    expect(withoutVueBase('/crm')).toBe('/')
    expect(withoutVueBase('/crm/')).toBe('/')
    expect(withoutVueBase('/crm?x=1')).toBe('/?x=1')
  })

  it('leaves a path that only starts with the same letters alone', () => {
    expect(withoutVueBase('/crmish/page')).toBe('/crmish/page')
    expect(withoutVueBase('/update-password?key=k')).toBe('/update-password?key=k')
  })
})
