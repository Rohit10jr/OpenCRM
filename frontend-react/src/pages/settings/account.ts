/**
 * The user's own `User` document and `System Settings` as their Vue screens read and write
 * them (`ProfileSettings.vue`, `UserEmailSettings.vue`, `PreferencesSettings.vue`,
 * `DefaultsSettings.vue`). Values in, values out.
 */

export type UserEmailRow = {
  name?: string
  email_account?: string
  email_id?: string
  [key: string]: unknown
}

export type UserDoc = {
  name?: string
  email?: string
  first_name?: string
  last_name?: string
  full_name?: string
  user_image?: string
  language?: string
  time_zone?: string
  email_signature?: string
  user_emails?: UserEmailRow[]
  [key: string]: unknown
}

/** `fullName`'s getter: the first and last names, the empty ones left out. */
export function fullNameOf(doc: Pick<UserDoc, 'first_name' | 'last_name'> | null | undefined): string {
  return [doc?.first_name, doc?.last_name].filter(Boolean).join(' ')
}

/**
 * `fullName`'s setter: the first word is the first name, everything after the first space
 * the last name, exactly as `val.split(' ')` splits it (so two spaces keep one in the last
 * name, and a leading space makes the first name empty).
 */
export function splitFullName(value: string): { first_name: string; last_name: string } {
  const [first, ...rest] = value.split(' ')
  return { first_name: first, last_name: rest.join(' ') }
}

/** An `Email Account` row as `UserEmailSettings.vue` lists them (`name`, `email_id`). */
export type OutgoingAccount = { name: string; email_id?: string }

export type AccountOption = { label: string; value: string; email: string }

/**
 * `filteredEmails`: the outgoing accounts the user has no row for yet, matched by address,
 * as the Add Email picker offers them.
 */
export function addableAccounts(
  accounts: OutgoingAccount[] | undefined,
  rows: UserEmailRow[] | undefined,
): AccountOption[] {
  if (!accounts) return []
  const linked = (rows ?? []).map((row) => row.email_id)
  return accounts
    .map((account) => ({ label: account.name, value: account.name, email: account.email_id ?? '' }))
    .filter((option) => !linked.includes(option.email))
}

/** `addEmail`: a row for the account, at the end. */
export function withAccount(rows: UserEmailRow[] | undefined, option: AccountOption): UserEmailRow[] {
  return [...(rows ?? []), { email_account: option.label, email_id: option.email }]
}

/** `removeEmail`: every row with that address goes. */
export function withoutAddress(rows: UserEmailRow[] | undefined, emailId: string | undefined): UserEmailRow[] {
  return (rows ?? []).filter((row) => row.email_id !== emailId)
}

/**
 * The fields a save of the Emails & Signature page sends: those that changed, the signature
 * exactly as the editor wrote it. Nothing is added around it; the wrapped signature the
 * composer reads (`users/signature/`) is never the source.
 */
export function emailSettingsChanges(
  draft: UserDoc | null | undefined,
  saved: UserDoc | null | undefined,
): Partial<UserDoc> {
  if (!draft || !saved) return {}
  const changes: Partial<UserDoc> = {}
  if ((draft.email_signature ?? '') !== (saved.email_signature ?? '')) changes.email_signature = draft.email_signature
  if (JSON.stringify(draft.user_emails ?? []) !== JSON.stringify(saved.user_emails ?? [])) {
    changes.user_emails = draft.user_emails
  }
  return changes
}

/** `refreshRequired`: the page reloads after a save that changed the language or time zone. */
export function preferencesNeedReload(draft: UserDoc | null | undefined, saved: UserDoc | null | undefined): boolean {
  return (draft?.language ?? '') !== (saved?.language ?? '') || (draft?.time_zone ?? '') !== (saved?.time_zone ?? '')
}

export type MetaField = { fieldname?: string; fieldtype?: string; options?: unknown; reqd?: number | boolean }
export type SelectOption = { label: string; value: string }

/**
 * `getOptions(fieldname)` on `getMeta('System Settings').getFields()`: a Select's
 * newline-separated options as `{label, value}`, with an empty first option unless the
 * field is mandatory or already starts with one (`stores/meta.js`). None for a field the
 * meta does not have or that is not a Select.
 */
export function metaSelectOptions(fields: MetaField[] | undefined, fieldname: string): SelectOption[] {
  const field = fields?.find((f) => f.fieldname === fieldname)
  if (!field || field.fieldtype !== 'Select' || typeof field.options !== 'string') return []
  const options = field.options.split('\n').map((option) => ({ label: option, value: option }))
  if (options[0]?.value !== '' && !field.reqd) options.unshift({ label: '', value: '' })
  return options
}

/** The six fields `DefaultsSettings.vue` draws, in its order. */
export const DEFAULTS_FIELDS = [
  'currency',
  'currency_precision',
  'number_format',
  'float_precision',
  'date_format',
  'time_format',
] as const
