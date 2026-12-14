/**
 * The leads the `lists-leads` group runs on, made and removed through the API as
 * Administrator (never through the database). Every one is named `ZZ verify …` so it is
 * recognisably test data, and the start-of-run sweep (`cleanup.mjs`) removes any an
 * interrupted run left.
 *
 * Who owns what is chosen for the security model (`backend_v2/sales/permissions.py`): a
 * Sales User sees the leads they own or are assigned; a Sales Manager outside the sales
 * hierarchy and Administrator see every lead. Setting `lead_owner` also assigns the lead to
 * that user (`_assign`), as upstream does. The Sales User owns more than a page of them, so
 * paging is exercised as every user.
 */

export const LEAD_PREFIX = 'ZZ verify'

// Not Unqualified or Junk: a lost status needs a lost reason.
const STATUSES = ['New', 'Contacted', 'Nurture', 'Qualified']
const EMPLOYEES = ['1-10', '11-50', '51-200', '201-500']
const SOURCES = ['Advertisement', 'Campaign', '']

/** The leads to make: 22 owned by the Sales User, 9 by the Sales Manager, 9 by Administrator. */
export function leadSpecs(owners) {
  const specs = []
  const plan = [
    [owners.salesUser, 22],
    [owners.salesManager, 9],
    ['Administrator', 9],
  ]
  let n = 0
  for (const [owner, count] of plan) {
    for (let i = 0; i < count; i++, n++) {
      const tag = String(n).padStart(2, '0')
      specs.push({
        first_name: `${LEAD_PREFIX} Lead ${tag}`,
        last_name: owner.split('@')[0],
        email: `zz-verify-${tag}@example.com`,
        mobile_no: `+1 555 01${tag}`,
        organization: `${LEAD_PREFIX} Org ${n % 4}`,
        status: STATUSES[n % STATUSES.length],
        no_of_employees: EMPLOYEES[n % EMPLOYEES.length],
        source: SOURCES[n % SOURCES.length],
        lead_owner: owner,
      })
    }
  }
  return specs
}

/** Sign in through the API; answers a caller and a sign-out. Values are never printed. */
export async function apiSession(base, { username, password }) {
  const login = await fetch(`${base}/api/v1/auth/login/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ usr: username, pwd: password }),
  })
  if (!login.ok) throw new Error(`signing in as ${username} answered ${login.status}`)
  const { access, refresh } = (await login.json()).message
  const request = async (method, route, body) => {
    const response = await fetch(`${base}${route}`, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${access}` },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const json = await response.json().catch(() => null)
    if (!response.ok) {
      throw new Error(`${method} ${route} answered ${response.status}: ${json?.message ?? ''}`)
    }
    return json?.message
  }
  /** A multipart POST (an upload): `form` is a FormData. */
  const upload = async (route, form) => {
    const response = await fetch(`${base}${route}`, { method: 'POST', headers: { Authorization: `Bearer ${access}` }, body: form })
    const json = await response.json().catch(() => null)
    if (!response.ok) throw new Error(`POST ${route} answered ${response.status}: ${json?.message ?? ''}`)
    return json?.message
  }
  const close = () =>
    fetch(`${base}/api/v1/auth/logout/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${access}` },
      body: JSON.stringify({ refresh }),
    }).catch(() => {})
  return { request, upload, close }
}

const query = (params) =>
  Object.entries(params)
    .map(([key, value]) => `${key}=${encodeURIComponent(typeof value === 'string' ? value : JSON.stringify(value))}`)
    .join('&')

/** The `ZZ verify` leads the caller may list, as `{name, lead_name, lead_owner, …}`. */
export function listTestLeads(api) {
  return api.request(
    'GET',
    `/api/v1/leads/?${query({
      filters: { first_name: ['like', `${LEAD_PREFIX}%`] },
      fields: ['name', 'lead_name', 'lead_owner', 'status', 'no_of_employees', 'email'],
      limit_page_length: 0,
    })}`,
  )
}

/**
 * Remove every `ZZ verify` lead (Administrator lists them all), with what links to them:
 * assigning a lead notifies the assignee, and a `CRM Notification` naming the lead blocks a
 * plain delete. The bulk delete with `delete_linked` removes both, as Vue's delete dialog
 * does; ten at a time, because more is queued to the worker and answered before it is done.
 * Answers how many.
 */
export async function removeTestLeads(api) {
  const rows = (await listTestLeads(api)) ?? []
  const names = rows.map((row) => row.name)
  for (let start = 0; start < names.length; start += 10) {
    const result = await api.request('POST', '/api/v1/leads/bulk-delete/', {
      items: names.slice(start, start + 10),
      delete_linked: true,
    })
    if (result?.failed?.length) {
      throw new Error(`leads not deleted: ${result.failed.map((f) => `${f.name} (${f.message})`).join(', ')}`)
    }
  }
  return rows.length
}

/** Make the leads; answers them as created. */
export async function createTestLeads(api, owners) {
  const created = []
  for (const spec of leadSpecs(owners)) {
    created.push(await api.request('POST', '/api/v1/leads/', spec))
  }
  return created
}
