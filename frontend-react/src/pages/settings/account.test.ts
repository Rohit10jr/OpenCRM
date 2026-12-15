import { describe, expect, it } from 'vitest'
import {
  addableAccounts,
  emailSettingsChanges,
  fullNameOf,
  metaSelectOptions,
  preferencesNeedReload,
  splitFullName,
  withAccount,
  withoutAddress,
} from './account'
import { changedFields } from './crmSettings'

describe('the full name (ProfileSettings.vue fullName)', () => {
  it('joins the first and last names, leaving out the empty one', () => {
    expect(fullNameOf({ first_name: 'Ada', last_name: 'Lovelace' })).toBe('Ada Lovelace')
    expect(fullNameOf({ first_name: 'Ada', last_name: '' })).toBe('Ada')
    expect(fullNameOf(undefined)).toBe('')
  })

  it('splits on the first space: the first word, then the rest', () => {
    expect(splitFullName('ZZ Verify Name')).toEqual({ first_name: 'ZZ', last_name: 'Verify Name' })
    expect(splitFullName('Ada')).toEqual({ first_name: 'Ada', last_name: '' })
    expect(splitFullName('Ada  Lovelace')).toEqual({ first_name: 'Ada', last_name: ' Lovelace' })
    expect(splitFullName(' Ada')).toEqual({ first_name: '', last_name: 'Ada' })
  })
})

describe('the Add Email picker (UserEmailSettings.vue)', () => {
  const accounts = [
    { name: 'Sales', email_id: 'sales@example.com' },
    { name: 'Support', email_id: 'support@example.com' },
  ]

  it('offers the accounts the user has no row for, by address', () => {
    expect(addableAccounts(accounts, [{ email_account: 'Sales', email_id: 'sales@example.com' }])).toEqual([
      { label: 'Support', value: 'Support', email: 'support@example.com' },
    ])
    expect(addableAccounts(undefined, [])).toEqual([])
    expect(addableAccounts([], undefined)).toEqual([])
  })

  it('adds a row at the end and removes every row with the address', () => {
    const rows = withAccount([], { label: 'Sales', value: 'Sales', email: 'sales@example.com' })
    expect(rows).toEqual([{ email_account: 'Sales', email_id: 'sales@example.com' }])
    expect(withoutAddress(rows, 'sales@example.com')).toEqual([])
    expect(withoutAddress(undefined, 'x')).toEqual([])
  })
})

describe('a save of Emails & Signature', () => {
  const saved = { name: 'ada@example.com', email_signature: '<p>Ada</p>', user_emails: [] }

  it('sends the signature exactly as written, nothing wrapped or added', () => {
    const typed = '<p><strong>Ada</strong> Lovelace</p>'
    expect(emailSettingsChanges({ ...saved, email_signature: typed }, saved)).toEqual({ email_signature: typed })
  })

  it('sends nothing when nothing changed, so a second save cannot nest it', () => {
    const once = { ...saved, email_signature: '<p><strong>Ada</strong></p>' }
    expect(emailSettingsChanges(once, once)).toEqual({})
    expect(emailSettingsChanges({ ...saved, email_signature: undefined }, { ...saved, email_signature: '' })).toEqual({})
  })

  it('sends the whole table when a row changed, and not the signature', () => {
    const rows = [{ email_account: 'Sales', email_id: 'sales@example.com' }]
    expect(emailSettingsChanges({ ...saved, user_emails: rows }, saved)).toEqual({ user_emails: rows })
  })

  it('sends nothing without both documents', () => {
    expect(emailSettingsChanges(null, saved)).toEqual({})
  })
})

describe('Preferences', () => {
  it('reloads after a change of language or time zone only', () => {
    const saved = { language: 'en', time_zone: 'Asia/Kolkata', first_name: 'Ada' }
    expect(preferencesNeedReload({ ...saved, time_zone: 'UTC' }, saved)).toBe(true)
    expect(preferencesNeedReload({ ...saved, language: 'sv' }, saved)).toBe(true)
    expect(preferencesNeedReload({ ...saved, first_name: 'X' }, saved)).toBe(false)
    expect(preferencesNeedReload({ ...saved, language: '' }, { ...saved, language: undefined })).toBe(false)
  })
})

describe('the System Settings selects (stores/meta.js getFields)', () => {
  const fields = [
    { fieldname: 'time_format', fieldtype: 'Select', options: 'HH:mm:ss\nHH:mm' },
    { fieldname: 'float_precision', fieldtype: 'Select', options: '\n2\n3' },
    { fieldname: 'date_format', fieldtype: 'Select', options: 'yyyy-mm-dd', reqd: 1 },
    { fieldname: 'currency', fieldtype: 'Link', options: 'Currency' },
  ]

  it('splits the options and puts an empty one first unless there is one or the field is mandatory', () => {
    expect(metaSelectOptions(fields, 'time_format')).toEqual([
      { label: '', value: '' },
      { label: 'HH:mm:ss', value: 'HH:mm:ss' },
      { label: 'HH:mm', value: 'HH:mm' },
    ])
    expect(metaSelectOptions(fields, 'float_precision').map((o) => o.value)).toEqual(['', '2', '3'])
    expect(metaSelectOptions(fields, 'date_format').map((o) => o.value)).toEqual(['yyyy-mm-dd'])
  })

  it('answers none for a field that is missing or not a Select', () => {
    expect(metaSelectOptions(fields, 'currency')).toEqual([])
    expect(metaSelectOptions(fields, 'number_format')).toEqual([])
    expect(metaSelectOptions(undefined, 'time_format')).toEqual([])
  })
})

describe('changedFields on any document', () => {
  it('compares each field of the copy with the saved one', () => {
    expect(changedFields({ a: 1, b: [1] }, { a: 1, b: [2] })).toEqual({ b: [1] })
  })
})
