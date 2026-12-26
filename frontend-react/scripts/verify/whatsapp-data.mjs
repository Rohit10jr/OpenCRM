/**
 * The `activities-whatsapp` group's data: a lead and a deal named `ZZ verify WA …`, files named
 * `zz-verify-wa-…`, and WhatsApp messages to or from numbers starting `+15550998` (every message
 * the group stores has one, a reaction included). Removed through the API as Administrator; the
 * leads, deals and organization also go with the `ZZ verify` sweeps.
 */

export const WA_PREFIX = 'ZZ verify WA'
export const WA_FILE_PREFIX = 'zz-verify-wa-'
export const WA_NUMBER_PREFIX = '+15550998'

const q = (value) => encodeURIComponent(typeof value === 'string' ? value : JSON.stringify(value))

/** The stored messages to or from the group's numbers, as `{name, reference_doctype, reference_name}`. */
export async function listTestMessages(api, number = WA_NUMBER_PREFIX) {
  const fields = q(['name', 'reference_doctype', 'reference_name'])
  const found = new Map()
  for (const field of ['to', 'from']) {
    const rows = (await api.request('GET', `/api/v1/whatsapp-messages/?filters=${q({ [field]: ['like', `${number}%`] })}&fields=${fields}&limit_page_length=0`)) ?? []
    for (const row of rows) found.set(row.name, row)
  }
  return [...found.values()]
}

/** Deletes them; answers how many. */
export async function removeTestMessages(api, number = WA_NUMBER_PREFIX) {
  const rows = await listTestMessages(api, number)
  for (const row of rows) await api.request('DELETE', `/api/v1/whatsapp-messages/${encodeURIComponent(row.name)}/`)
  return rows.length
}

export const WHATSAPP_SWEEP_SHELL = `
from django.db.models import Q
from activities.models import File
from integrations.models import WhatsAppMessage
WhatsAppMessage.objects.filter(Q(to__startswith="${WA_NUMBER_PREFIX}") | Q(**{"from__startswith": "${WA_NUMBER_PREFIX}"})).delete()
for row in File.objects.filter(file_name__startswith="${WA_FILE_PREFIX}"):
    row.delete()
`
