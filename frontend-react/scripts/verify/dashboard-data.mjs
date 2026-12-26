/**
 * The records the `pages-dashboard` group counts, made and removed through the API as
 * Administrator. Leads are named `ZZ verify Dash …` and deals sit on the organization
 * `ZZ verify Dash Org`, so the start-of-run sweep (`cleanup.mjs`: leads by first name, deals
 * by organization) removes what an interrupted run left.
 *
 * Owners are split between the Sales User and the Sales Manager, so the user filter has
 * something to separate: the Sales User owns three leads and three deals (an open one, a won
 * one, a lost one), the Sales Manager two leads and two deals (open and won). Every record is
 * made now, so it is inside a period that ends today and outside one that ends yesterday.
 */

export const DASH_PREFIX = 'ZZ verify Dash'
export const DASH_ORG = `${DASH_PREFIX} Org`

const today = () => {
  const d = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** The leads and deals per owner key (`salesUser`, `salesManager`). */
export function dashboardSpecs(owners) {
  const leads = [
    { first_name: `${DASH_PREFIX} Lead 1`, lead_owner: owners.salesUser, source: 'Advertisement', status: 'New' },
    { first_name: `${DASH_PREFIX} Lead 2`, lead_owner: owners.salesUser, source: 'Campaign', status: 'New' },
    { first_name: `${DASH_PREFIX} Lead 3`, lead_owner: owners.salesUser, source: '', status: 'Contacted' },
    { first_name: `${DASH_PREFIX} Lead 4`, lead_owner: owners.salesManager, source: 'Advertisement', status: 'New' },
    { first_name: `${DASH_PREFIX} Lead 5`, lead_owner: owners.salesManager, source: '', status: 'New' },
  ]
  const deals = [
    { deal_owner: owners.salesUser, status: 'Qualification', deal_value: 1000, expected_deal_value: 1000, source: 'Advertisement' },
    { deal_owner: owners.salesUser, status: 'Won', deal_value: 3000, expected_deal_value: 3000, closed_date: today(), source: 'Campaign' },
    { deal_owner: owners.salesUser, status: 'Lost', deal_value: 500, expected_deal_value: 500, lost_reason: 'Competition' },
    { deal_owner: owners.salesManager, status: 'Negotiation', deal_value: 2000, expected_deal_value: 2000 },
    { deal_owner: owners.salesManager, status: 'Won', deal_value: 5000, expected_deal_value: 5000, closed_date: today() },
  ].map((deal) => ({ ...deal, organization: DASH_ORG, expected_closure_date: today() }))
  return { leads, deals }
}

const q = (value) => encodeURIComponent(typeof value === 'string' ? value : JSON.stringify(value))

const names = async (api, resource, filters) =>
  ((await api.request('GET', `/api/v1/${resource}/?filters=${q(filters)}&fields=${q(['name'])}&limit_page_length=0`)) ?? []).map((row) => row.name)

/** Make the organization, leads and deals; answers their names. */
export async function createDashboardRecords(api, owners) {
  const { leads, deals } = dashboardSpecs(owners)
  const made = { organization: null, leads: [], deals: [] }
  if (!(await names(api, 'organizations', { organization_name: DASH_ORG })).length) {
    made.organization = (await api.request('POST', '/api/v1/organizations/', { organization_name: DASH_ORG })).name
  }
  for (const lead of leads) made.leads.push((await api.request('POST', '/api/v1/leads/', lead)).name)
  for (const deal of deals) made.deals.push((await api.request('POST', '/api/v1/deals/', deal)).name)
  return made
}

/** Remove every `ZZ verify Dash` lead and every deal on its organization, then the organization. */
export async function removeDashboardRecords(api) {
  const bulk = async (resource, items) => {
    for (let start = 0; start < items.length; start += 10) {
      const result = await api.request('POST', `/api/v1/${resource}/bulk-delete/`, { items: items.slice(start, start + 10), delete_linked: true })
      if (result?.failed?.length) throw new Error(`${resource} not deleted: ${result.failed.map((f) => `${f.name} (${f.message})`).join(', ')}`)
    }
    return items.length
  }
  const deals = await bulk('deals', await names(api, 'deals', { organization: DASH_ORG }))
  const leads = await bulk('leads', await names(api, 'leads', { first_name: ['like', `${DASH_PREFIX}%`] }))
  const orgs = await names(api, 'organizations', { organization_name: DASH_ORG })
  for (const org of orgs) await api.request('DELETE', `/api/v1/organizations/${encodeURIComponent(org)}/`)
  return { deals, leads, organizations: orgs.length }
}
