/**
 * The records the `lists-pages` group runs on: organizations, contacts, deals, tasks, notes
 * and call logs, made and removed through the API as Administrator (never through the
 * database). Each is recognisably test data: its name or title starts `ZZ verify`, or, for a
 * call log (which has no name to choose), its numbers start `+1555099`. The start-of-run
 * sweep (`cleanup.mjs`) removes any an interrupted run left.
 *
 * Who owns what follows the security model (`backend_v2/sales/permissions.py`): deals are
 * row-ruled as leads are (a Sales User lists the deals they own or are assigned; a Sales
 * Manager outside the hierarchy and Administrator every deal). Contacts, organizations,
 * tasks, notes and call logs are listed to every CRM user (`crm_role_list_rule`).
 */
import { LEAD_PREFIX } from './leads-data.mjs'

export const PREFIX = LEAD_PREFIX
/** A call log's numbers start with this; it has no name of its own to mark. */
export const CALL_PREFIX = '+1555099'

// Not Lost: a lost deal needs a lost reason.
const DEAL_STATUSES = ['Qualification', 'Demo/Making', 'Proposal/Quotation', 'Negotiation', 'Won']
const TASK_STATUSES = ['Backlog', 'Todo', 'In Progress', 'Done', 'Canceled']
const PRIORITIES = ['Low', 'Medium', 'High']
const INDUSTRIES = ['Accounting', 'Advertising', 'Aerospace']

const query = (params) =>
  Object.entries(params)
    .map(([key, value]) => `${key}=${encodeURIComponent(typeof value === 'string' ? value : JSON.stringify(value))}`)
    .join('&')

const listOf = (api, resource, filters, fields = ['name']) =>
  api.request('GET', `/api/v1/${resource}/?${query({ filters, fields, limit_page_length: 0 })}`)

/** What each list holds of the group's data, by the filter that finds it. */
export const OURS = {
  organizations: { organization_name: ['like', `${PREFIX}%`] },
  contacts: { first_name: ['like', `${PREFIX}%`] },
  deals: { organization: ['like', `${PREFIX}%`] },
  tasks: { title: ['like', `${PREFIX}%`] },
  notes: { title: ['like', `${PREFIX}%`] },
  'call-logs': { from: ['like', `${CALL_PREFIX}%`] },
}

/** The test records the caller may list, per resource. */
export function listTestRecords(api, resource, fields) {
  return listOf(api, resource, OURS[resource], fields)
}

/**
 * Make everything; answers what was made, by resource. `owners` are the Sales User's and the
 * Sales Manager's ids.
 */
export async function createTestRecords(api, owners) {
  const people = [owners.salesUser, owners.salesManager, 'Administrator']
  const made = { organizations: [], contacts: [], deals: [], tasks: [], notes: [], 'call-logs': [] }

  for (let n = 0; n < 6; n++) {
    made.organizations.push(
      await api.request('POST', '/api/v1/organizations/', {
        organization_name: `${PREFIX} Org ${n}`,
        website: `https://zz-verify-${n}.example.com`,
        industry: INDUSTRIES[n % INDUSTRIES.length],
        annual_revenue: 1000 * (n + 1),
        no_of_employees: '11-50',
      }),
    )
  }
  for (let n = 0; n < 6; n++) {
    made.contacts.push(
      await api.request('POST', '/api/v1/contacts/', {
        first_name: `${PREFIX} Contact ${n}`,
        last_name: 'Person',
        company_name: `${PREFIX} Org ${n}`,
        email_ids: [{ email_id: `zz-verify-contact-${n}@example.com`, is_primary: 1 }],
        phone_nos: [{ phone: `+1 555 02${n}0`, is_primary_mobile_no: 1 }],
      }),
    )
  }
  // Three deals per owner, on the organizations and contacts above, through the route the
  // Create Deal modal uses.
  for (let n = 0; n < 9; n++) {
    const owner = people[Math.floor(n / 3)]
    const name = await api.request('POST', '/api/v1/deals/create-with-contact/', {
      doc: {
        organization: `${PREFIX} Org ${n % 6}`,
        contact: made.contacts[n % 6].name,
        status: DEAL_STATUSES[n % DEAL_STATUSES.length],
        deal_owner: owner,
        annual_revenue: 500 * (n + 1),
        email: `zz-verify-deal-${n}@example.com`,
        mobile_no: `+1 555 03${n}0`,
      },
    })
    made.deals.push({ name, deal_owner: owner, organization: `${PREFIX} Org ${n % 6}` })
  }
  for (let n = 0; n < 6; n++) {
    made.tasks.push(
      await api.request('POST', '/api/v1/tasks/', {
        title: `${PREFIX} Task ${n}`,
        status: TASK_STATUSES[n % TASK_STATUSES.length],
        priority: PRIORITIES[n % PRIORITIES.length],
        due_date: `2027-01-${String(10 + n).padStart(2, '0')} 10:30:00`,
        assigned_to: people[n % 3],
      }),
    )
  }
  for (let n = 0; n < 4; n++) {
    made.notes.push(
      await api.request('POST', '/api/v1/notes/', {
        title: `${PREFIX} Note ${n}`,
        content: `<p>Note body ${n}: the list shows it as text.</p>`,
      }),
    )
  }
  for (let n = 0; n < 4; n++) {
    const incoming = n % 2 === 0
    made['call-logs'].push(
      await api.request('POST', '/api/v1/call-logs/', {
        type: incoming ? 'Incoming' : 'Outgoing',
        from: `${CALL_PREFIX}${n}01`,
        to: `${CALL_PREFIX}${n}02`,
        status: ['Completed', 'No Answer', 'Busy', 'Completed'][n],
        duration: 60 * n + 15,
        ...(incoming ? { receiver: people[n % 3] } : { caller: people[n % 3] }),
      }),
    )
  }
  return made
}

/**
 * A task's assignment notification names the task in `notification_type_doc`, and the bulk
 * delete's `delete_linked` does not find it there (`tasks/<name>/linked-documents/` answers
 * none; reported in the `react/lists-2` report), so the task stays refused. Administrator, who
 * sees every notification, deletes them first.
 */
async function removeTaskNotifications(api, names) {
  if (!names.length) return
  const notifications =
    (await listOf(
      api,
      'notifications',
      { notification_type_doctype: 'CRM Task', notification_type_doc: ['in', names.map(String)] },
    )) ?? []
  for (const { name } of notifications) {
    await api.request('DELETE', `/api/v1/notifications/${encodeURIComponent(name)}/`)
  }
}

/**
 * Remove every test record of the six kinds (Administrator lists them all), deals first since
 * they name the contacts and organizations. Assigning a deal or a task notifies the assignee,
 * and a `CRM Notification` naming it blocks a plain delete; the bulk delete with
 * `delete_linked` removes both for a deal (a task's notifications go first, above), ten at a
 * time (more is queued to the worker). Notes have no
 * bulk delete and nothing links to these. Answers how many of each were removed.
 */
export async function removeTestRecords(api) {
  const removed = {}
  for (const resource of ['deals', 'tasks', 'call-logs', 'contacts', 'organizations']) {
    const names = ((await listTestRecords(api, resource)) ?? []).map((row) => row.name)
    if (resource === 'tasks') await removeTaskNotifications(api, names)
    for (let start = 0; start < names.length; start += 10) {
      const result = await api.request('POST', `/api/v1/${resource}/bulk-delete/`, {
        items: names.slice(start, start + 10),
        delete_linked: true,
      })
      if (result?.failed?.length) {
        throw new Error(`${resource} not deleted: ${result.failed.map((f) => `${f.name} (${f.message})`).join(', ')}`)
      }
    }
    removed[resource] = names.length
  }
  const notes = ((await listTestRecords(api, 'notes')) ?? []).map((row) => row.name)
  for (const name of notes) await api.request('DELETE', `/api/v1/notes/${encodeURIComponent(name)}/`)
  removed.notes = notes.length
  return removed
}

/** How many test records of each kind are left. */
export async function countTestRecords(api) {
  const counts = {}
  for (const resource of Object.keys(OURS)) counts[resource] = ((await listTestRecords(api, resource)) ?? []).length
  return counts
}

/**
 * Leads made from a test call by Create Lead (`pages-work`): backend_v2 names them "Lead from
 * call <number>" and gives them the call's number, which starts `CALL_PREFIX`. Removed after
 * the call logs, which link to them. Answers how many.
 */
export async function removeCallLeads(api) {
  const names = ((await listOf(api, 'leads', { mobile_no: ['like', `${CALL_PREFIX}%`] })) ?? []).map((row) => row.name)
  for (let start = 0; start < names.length; start += 10) {
    const result = await api.request('POST', '/api/v1/leads/bulk-delete/', { items: names.slice(start, start + 10), delete_linked: true })
    if (result?.failed?.length) throw new Error(`leads not deleted: ${result.failed.map((f) => `${f.name} (${f.message})`).join(', ')}`)
  }
  return names.length
}
