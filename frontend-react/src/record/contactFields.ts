import type { PanelField } from './types'

/**
 * `Contact.vue`'s side panel and `useContactFields.ts`: what the contact screen changes about the
 * layout's fields, and the words of each email and phone action.
 */

/** `Contact.vue`'s `fieldLabelMap` and `fieldPlaceholderMap`. */
const LABELS: Record<string, string> = { mobile_no: 'Mobile Number', company_name: 'Organization' }
const PLACEHOLDERS: Record<string, string> = {
  mobile_no: 'Add Mobile Number...',
  company_name: 'Add Organization...',
}

/**
 * A contact's side-panel field as `Contact.vue` draws it: Mobile Number and Organization relabelled;
 * the email and the mobile number turned into the `Dropdown` of the contact's rows (writable
 * whatever the layout says), the email's new row showing `john@doe.com`.
 */
export function contactPanelField(field: PanelField): PanelField & { itemPlaceholder?: string } {
  const out: PanelField & { itemPlaceholder?: string } = {
    ...field,
    label: LABELS[field.fieldname] ?? field.label,
    placeholder: PLACEHOLDERS[field.fieldname] ?? field.placeholder,
  }
  if (field.fieldname === 'email_id') return { ...out, read_only: false, fieldtype: 'Dropdown', itemPlaceholder: 'john@doe.com' }
  if (field.fieldname === 'mobile_no') return { ...out, read_only: false, fieldtype: 'Dropdown' }
  return out
}

/** `utils/index.js`' `validateEmail`. */
export function validateEmail(email: string): boolean {
  return /^(([^<>()[\]\\.,;:\s@"]+(\.[^<>()[\]\\.,;:\s@"]+)*)|(".+"))@((\[[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}])|(([a-zA-Z\-0-9]+\.)+[a-zA-Z]{2,}))$/.test(
    email,
  )
}

/** `utils/index.js`' `validatePhone`: digits, spaces, brackets and dashes, a leading +, one digit at least. */
export function validatePhone(phone: string): boolean {
  const value = String(phone).trim()
  return /^\+?[\d\s()-]+$/.test(value) && /\d/.test(value)
}

export type ContactRowKind = 'email' | 'phone'

/** What each kind of row is called on the wire and in the messages (`useContactFields.ts`). */
export const CONTACT_ROWS = {
  email: {
    table: 'email_ids',
    column: 'email_id',
    /** `create_new`'s `field`. */
    createField: 'email',
    /** `set_as_primary`'s `field`. */
    primaryField: 'email',
    /** The contact's field holding the primary value. */
    primaryValue: 'email_id',
    invalid: 'Please enter a valid email address',
    added: 'Email address added',
    updated: 'Email address updated',
    removed: 'Email address removed',
    primary: 'Primary email address updated',
  },
  phone: {
    table: 'phone_nos',
    column: 'phone',
    createField: 'phone',
    primaryField: 'mobile_no',
    primaryValue: 'mobile_no',
    invalid: 'Please enter a valid phone number',
    added: 'Mobile number added',
    updated: 'Mobile number updated',
    removed: 'Mobile number removed',
    primary: 'Primary mobile number updated',
  },
} as const

/** One option of the dropdown: a row, and whether it holds the contact's primary value. */
export type ContactRowOption = { name: string; value: string; selected: boolean }

/** `emailOptions` / `phoneOptions`: the contact's rows, the one equal to its primary value selected. */
export function contactRowOptions(doc: Record<string, unknown>, kind: ContactRowKind): ContactRowOption[] {
  const spec = CONTACT_ROWS[kind]
  const rows = Array.isArray(doc[spec.table]) ? (doc[spec.table] as Record<string, unknown>[]) : []
  return rows.map((row) => ({
    name: String(row.name),
    value: String(row[spec.column] ?? ''),
    selected: row[spec.column] === doc[spec.primaryValue],
  }))
}

/** `validateEmailOption` / `validatePhoneOption`: the message under a row, or '' when it is valid. */
export function contactRowError(kind: ContactRowKind, value: string): string {
  const valid = kind === 'email' ? validateEmail(value) : validatePhone(value)
  return valid ? '' : CONTACT_ROWS[kind].invalid
}
