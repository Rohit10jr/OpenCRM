/**
 * The `settings-account` group's snapshots: a user's own `User` row (the fields the Profile,
 * Emails & Signature and Preferences screens change) and `System Settings`, each read as
 * Administrator before anything changes and put back at the end, then read again to check.
 * A difference is reported by field name alone.
 *
 * The group's send-from account is an `Email Account` named `ZZ verify Settings account …`,
 * made through the resource's create (`POST /api/v1/email-accounts/`), which saves the row
 * without reaching a mail server (`configuration/views.py`, `EmailAccountViewSet`); its
 * address is no user's, so no user is linked to it on save. Deleting it removes the rows
 * that name it.
 */

export const ACCOUNT_PREFIX = 'ZZ verify Settings account'

const userRoute = (name) => `/api/v1/users/${encodeURIComponent(name)}/`
const SYSTEM_SETTINGS = '/api/v1/system-settings/'

/** The `User` fields the screens change. */
const USER_FIELDS = ['first_name', 'last_name', 'full_name', 'user_image', 'email_signature', 'language', 'time_zone']

/** `SystemSettingsSerializer`'s own fields (`backend_v2/configuration/serializers.py`). */
const SYSTEM_FIELDS = ['date_format', 'time_format', 'number_format', 'float_precision', 'currency_precision', 'currency', 'rounding_method']

/** A send-from row by what it says, not its generated name. */
const row = (r) => ({ email_account: r.email_account, email_id: r.email_id })

function userContent(doc) {
  const out = Object.fromEntries(USER_FIELDS.map((field) => [field, doc[field] ?? '']))
  out.user_emails = (doc.user_emails ?? []).map(row)
  return out
}

export async function snapshotUser(admin, name) {
  return userContent(await admin.request('GET', userRoute(name)))
}

export async function userDifferences(admin, name, snapshot) {
  const now = userContent(await admin.request('GET', userRoute(name)))
  return Object.keys(snapshot).filter((key) => JSON.stringify(now[key]) !== JSON.stringify(snapshot[key]))
}

/** Put the user's row back as Administrator (who may write any row and its send-from rows). */
export async function restoreUser(admin, name, snapshot) {
  const differing = await userDifferences(admin, name, snapshot)
  if (!differing.length) return
  await admin.request('PATCH', userRoute(name), Object.fromEntries(differing.map((key) => [key, snapshot[key]])))
  const still = await userDifferences(admin, name, snapshot)
  if (still.length) throw new Error(`${name}'s row differs from the snapshot in ${still.join(', ')}`)
}

const systemContent = (doc) => Object.fromEntries(SYSTEM_FIELDS.map((field) => [field, doc[field] ?? '']))

export async function snapshotSystemSettings(admin) {
  return systemContent(await admin.request('GET', SYSTEM_SETTINGS))
}

export async function systemSettingsDifferences(admin, snapshot) {
  const now = systemContent(await admin.request('GET', SYSTEM_SETTINGS))
  return Object.keys(snapshot).filter((key) => JSON.stringify(now[key]) !== JSON.stringify(snapshot[key]))
}

export async function restoreSystemSettings(admin, snapshot) {
  const differing = await systemSettingsDifferences(admin, snapshot)
  if (!differing.length) return
  await admin.request('PATCH', SYSTEM_SETTINGS, Object.fromEntries(differing.map((key) => [key, snapshot[key]])))
  const still = await systemSettingsDifferences(admin, snapshot)
  if (still.length) throw new Error(`System Settings differs from the snapshot in ${still.join(', ')}`)
}

const like = (prefix) =>
  `filters=${encodeURIComponent(JSON.stringify({ name: ['like', `${prefix}%`] }))}` +
  `&fields=${encodeURIComponent('["name"]')}&limit_page_length=0`

/** Every `ZZ verify Settings account …` Email Account, removed as Administrator. Answers how many. */
export async function removeTestAccounts(admin) {
  const rows = (await admin.request('GET', `/api/v1/email-accounts/?${like(ACCOUNT_PREFIX)}`)) ?? []
  for (const account of rows) {
    await admin.request('DELETE', `/api/v1/email-accounts/${encodeURIComponent(account.name)}/`)
  }
  return rows.length
}

export const ACCOUNTS_SWEEP_SHELL = `
from configuration.models import EmailAccount
EmailAccount.objects.filter(name__startswith="${ACCOUNT_PREFIX}").delete()
`
