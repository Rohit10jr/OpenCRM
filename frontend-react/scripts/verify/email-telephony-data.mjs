/**
 * The `settings-email-telephony` group's records and snapshots.
 *
 * Its email templates are named `ZZ verify template …` and removed by name. Its Email Account is
 * a `ZZ verify Settings account et …` row (`account-data.mjs`' prefix, so the same sweep removes
 * it), made through the resource's create, which stores the row without reaching a mail server
 * (`backend_v2/configuration/views.py`, `EmailAccountViewSet`); it has no password and both
 * directions off, so nothing ever reads its server.
 *
 * The Twilio and Exotel settings records and the signed-in user's own telephony agent row are
 * snapshotted as Administrator before anything changes and put back at the end, then read again
 * to check. The snapshot holds only fields the backend answers; the write-only secrets (Twilio's
 * auth token and API secret, Exotel's API token) are never read, never sent and never compared.
 * Values pass through this process only and are never printed: a difference is reported by
 * field name alone.
 */

export const TEMPLATE_PREFIX = 'ZZ verify template'

const TWILIO = '/api/v1/twilio-settings/'
const EXOTEL = '/api/v1/exotel-settings/'
const agentRoute = (user) => `/api/v1/telephony-agents/${encodeURIComponent(user)}/`

/** `CRMTwilioSettingsSerializer` and `CRMExotelSettingsSerializer`'s answered fields. */
const TWILIO_FIELDS = ['enabled', 'account_sid', 'api_key', 'twiml_sid', 'app_name', 'twilio_apps', 'record_calls']
const EXOTEL_FIELDS = ['enabled', 'account_sid', 'api_key', 'subdomain', 'webhook_verify_token', 'record_call']
const AGENT_FIELDS = ['default_medium', 'twilio_number', 'exotel_number', 'mobile_no', 'call_receiving_device']

const pick = (doc, fields) => Object.fromEntries(fields.map((field) => [field, doc?.[field] ?? null]))
const differing = (now, snapshot) => Object.keys(snapshot).filter((key) => JSON.stringify(now[key]) !== JSON.stringify(snapshot[key]))

/** Administrator's API session's raw status for a GET, so a missing agent row reads as null. */
async function agentRow(admin, user) {
  try {
    return await admin.request('GET', agentRoute(user))
  } catch (error) {
    if (/answered 404/.test(error.message)) return null
    throw error
  }
}

export async function snapshotTelephony(admin, user) {
  const agent = await agentRow(admin, user)
  return {
    twilio: pick(await admin.request('GET', TWILIO), TWILIO_FIELDS),
    exotel: pick(await admin.request('GET', EXOTEL), EXOTEL_FIELDS),
    agent: agent ? pick(agent, AGENT_FIELDS) : null,
  }
}

/** What differs from the snapshot, by name only (`twilio.enabled`, `agent`, …). */
export async function telephonyDifferences(admin, user, snapshot) {
  const out = []
  const twilio = pick(await admin.request('GET', TWILIO), TWILIO_FIELDS)
  out.push(...differing(twilio, snapshot.twilio).map((key) => `twilio.${key}`))
  const exotel = pick(await admin.request('GET', EXOTEL), EXOTEL_FIELDS)
  out.push(...differing(exotel, snapshot.exotel).map((key) => `exotel.${key}`))
  const agent = await agentRow(admin, user)
  if (!snapshot.agent) {
    if (agent) out.push('agent (made by the run)')
  } else if (!agent) {
    out.push('agent (gone)')
  } else {
    out.push(...differing(pick(agent, AGENT_FIELDS), snapshot.agent).map((key) => `agent.${key}`))
  }
  return out
}

/** Put the snapshot back as Administrator, then check. Throws naming what is not back. */
export async function restoreTelephony(admin, user, snapshot) {
  const twilio = pick(await admin.request('GET', TWILIO), TWILIO_FIELDS)
  const twilioKeys = differing(twilio, snapshot.twilio)
  if (twilioKeys.length) {
    await admin.request('PATCH', TWILIO, Object.fromEntries(twilioKeys.map((key) => [key, snapshot.twilio[key] ?? ''])))
  }
  const exotel = pick(await admin.request('GET', EXOTEL), EXOTEL_FIELDS)
  const exotelKeys = differing(exotel, snapshot.exotel)
  if (exotelKeys.length) {
    await admin.request('PATCH', EXOTEL, Object.fromEntries(exotelKeys.map((key) => [key, snapshot.exotel[key] ?? ''])))
  }
  const agent = await agentRow(admin, user)
  if (!snapshot.agent && agent) {
    await admin.request('DELETE', agentRoute(user))
  } else if (snapshot.agent && agent) {
    const keys = differing(pick(agent, AGENT_FIELDS), snapshot.agent)
    if (keys.length) await admin.request('PATCH', agentRoute(user), Object.fromEntries(keys.map((key) => [key, snapshot.agent[key]])))
  } else if (snapshot.agent && !agent) {
    await admin.request('POST', '/api/v1/telephony-agents/', { user, ...snapshot.agent })
  }
  const still = await telephonyDifferences(admin, user, snapshot)
  if (still.length) throw new Error(`telephony differs from the snapshot in ${still.join(', ')}`)
}

const like = (field, prefix) =>
  `filters=${encodeURIComponent(JSON.stringify({ [field]: ['like', `${prefix}%`] }))}` +
  `&fields=${encodeURIComponent('["name"]')}&limit_page_length=0`

/** Every `ZZ verify template …` (or narrower `prefix`) Email Template, removed. Answers how many. */
export async function removeTestTemplates(api, prefix = TEMPLATE_PREFIX) {
  const rows = (await api.request('GET', `/api/v1/email-templates/?${like('name', prefix)}`)) ?? []
  for (const row of rows) await api.request('DELETE', `/api/v1/email-templates/${encodeURIComponent(row.name)}/`)
  return rows.length
}

export const TEMPLATES_SWEEP_SHELL = `
from activities.models import EmailTemplate
EmailTemplate.objects.filter(name__startswith="${TEMPLATE_PREFIX}").delete()
`
