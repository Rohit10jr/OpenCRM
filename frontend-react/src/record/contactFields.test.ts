import { describe, expect, it } from 'vitest'
import { contactPanelField, contactRowError, contactRowOptions, validateEmail, validatePhone } from './contactFields'

describe('contactPanelField', () => {
  it('relabels Mobile Number and Organization, as Contact.vue does', () => {
    const mobile = contactPanelField({ fieldname: 'mobile_no', fieldtype: 'Data', label: 'Mobile No', placeholder: 'Add Mobile No...' })
    expect(mobile).toMatchObject({ label: 'Mobile Number', placeholder: 'Add Mobile Number...', fieldtype: 'Dropdown' })
    const company = contactPanelField({ fieldname: 'company_name', fieldtype: 'Data', label: 'Company Name' })
    expect(company).toMatchObject({ label: 'Organization', placeholder: 'Add Organization...', fieldtype: 'Data' })
  })

  it('makes the email and the mobile number writable dropdowns of the contact’s rows', () => {
    const email = contactPanelField({ fieldname: 'email_id', fieldtype: 'Data', label: 'Email Address', read_only: 1 })
    expect(email).toMatchObject({ fieldtype: 'Dropdown', read_only: false, itemPlaceholder: 'john@doe.com', label: 'Email Address' })
  })

  it('leaves the other fields alone', () => {
    const field = { fieldname: 'designation', fieldtype: 'Data', label: 'Designation', placeholder: 'Add Designation...' }
    expect(contactPanelField(field)).toEqual(field)
  })
})

describe('contactRowOptions', () => {
  const doc = {
    email_id: 'b@x.io',
    mobile_no: '+1 555',
    email_ids: [
      { name: 'r1', email_id: 'a@x.io', is_primary: false },
      { name: 'r2', email_id: 'b@x.io', is_primary: true },
    ],
    phone_nos: [{ name: 'p1', phone: '+1 555', is_primary_mobile_no: true }],
  }

  it('lists the rows, the one equal to the contact’s primary value selected', () => {
    expect(contactRowOptions(doc, 'email')).toEqual([
      { name: 'r1', value: 'a@x.io', selected: false },
      { name: 'r2', value: 'b@x.io', selected: true },
    ])
    expect(contactRowOptions(doc, 'phone')).toEqual([{ name: 'p1', value: '+1 555', selected: true }])
  })

  it('is empty without rows', () => {
    expect(contactRowOptions({}, 'email')).toEqual([])
  })
})

describe('the row checks', () => {
  it('takes Vue’s email and phone rules and messages', () => {
    expect(validateEmail('ann@example.com')).toBe(true)
    expect(validateEmail('ann@example')).toBe(false)
    expect(validatePhone('+1 (555) 010-0100')).toBe(true)
    expect(validatePhone('+-()')).toBe(false)
    expect(validatePhone('555 abc')).toBe(false)
    expect(contactRowError('email', 'nope')).toBe('Please enter a valid email address')
    expect(contactRowError('phone', 'nope')).toBe('Please enter a valid phone number')
    expect(contactRowError('email', 'ann@example.com')).toBe('')
  })
})
