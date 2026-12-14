/**
 * The settings groups' snapshot of `FCRM Settings` and their files.
 *
 * A group snapshots the record as Administrator before it changes anything, and puts every
 * field and every user-menu row back at the end, then reads it again to check. The values pass
 * through this process only: they are never printed, and a difference is reported by field
 * name alone (the record holds the exchange-rate provider's key). What cannot come back is the
 * record's `modified` time and the rows' names, which a save of the rows gives anew.
 *
 * Files the groups upload are named `zz-verify-set-…` and removed by name.
 */

export const SETTINGS_FILE_PREFIX = 'zz-verify-set-'

const CRM_SETTINGS = '/api/v1/crm-settings/'

/** `FCRM_SETTINGS_FIELDS` (`backend_v2/configuration/serializers.py`): every field a PATCH writes. */
const FIELDS = [
  'brand_name',
  'brand_logo',
  'favicon',
  'enable_forecasting',
  'enable_sales_hierarchy',
  'currency',
  'service_provider',
  'access_key',
  'auto_update_expected_deal_value',
  'update_timestamp_on_new_communication',
  'auto_mark_replied_on_response',
  'auto_reopen_on_new_communication',
  'crm_timeline_timestamp_format',
  'crm_timeline_sort_order',
  'persona_captured',
]

/** A user-menu row's own values (`CRM Dropdown Item`), in order. */
const ROW_FIELDS = ['name1', 'label', 'type', 'route', 'icon', 'hidden', 'is_standard', 'open_in_new_window']

/** What a snapshot holds: every field, and the rows by their values in order. */
function content(doc) {
  const out = {}
  for (const field of FIELDS) out[field] = doc[field]
  out.dropdown_items = (doc.dropdown_items ?? []).map((row) => Object.fromEntries(ROW_FIELDS.map((f) => [f, row[f]])))
  return out
}

export async function snapshotCrmSettings(admin) {
  return content(await admin.request('GET', CRM_SETTINGS))
}

/** The fields of the record that differ from the snapshot, by name only. */
export async function crmSettingsDifferences(admin, snapshot) {
  const now = content(await admin.request('GET', CRM_SETTINGS))
  return Object.keys(snapshot).filter((key) => JSON.stringify(now[key]) !== JSON.stringify(snapshot[key]))
}

/** Put the snapshot back, then check it is back. Throws naming the fields that are not. */
export async function restoreCrmSettings(admin, snapshot) {
  const differing = await crmSettingsDifferences(admin, snapshot)
  if (!differing.length) return
  const changes = Object.fromEntries(differing.map((key) => [key, snapshot[key]]))
  await admin.request('PATCH', CRM_SETTINGS, changes)
  const still = await crmSettingsDifferences(admin, snapshot)
  if (still.length) throw new Error(`FCRM Settings differs from the snapshot in ${still.join(', ')}`)
}

/** A 1×1 PNG, to upload as a logo. */
export const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

export const SETTINGS_FILES_SWEEP_SHELL = `
from activities.models import File
for row in File.objects.filter(file_name__startswith="${SETTINGS_FILE_PREFIX}"):
    row.delete()
`
