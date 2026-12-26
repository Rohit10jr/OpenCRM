import { describe, expect, it } from 'vitest'
import { linkSearchTarget } from './FieldInput'

describe('linkSearchTarget', () => {
  it('searches the record types backend_v2 serves a search for, Address and Salutation among them', () => {
    expect(linkSearchTarget({ options: 'Address' })).toBe('Address')
    expect(linkSearchTarget({ options: 'Salutation' })).toBe('Salutation')
    expect(linkSearchTarget({ options: 'Gender' })).toBe('Gender')
    expect(linkSearchTarget({ options: 'CRM Organization' })).toBe('CRM Organization')
  })

  it('falls back to text for a target with no search route or no target', () => {
    expect(linkSearchTarget({ options: 'No Such Type' })).toBeNull()
    expect(linkSearchTarget({ options: '' })).toBeNull()
    expect(linkSearchTarget({ options: [{ label: 'a', value: 'a' }] })).toBeNull()
  })
})
