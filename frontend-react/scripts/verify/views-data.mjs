/**
 * Saved views (`CRM View Settings`) for the browser script: what a group changes on a user's
 * views, and how it is put back.
 *
 * A list's filters, sort, group-by field and columns are saved on the user's own standard view
 * of that list, as Vue saves them, so any group that changes one through the screen writes it.
 * A group notes the user's views before it starts (`snapshotViews`) and puts them back at the
 * end (`restoreViews`): a view it made is deleted, a standard view it changed is written back
 * as it was. The views a group makes on purpose are named `ZZ verify …`, and the start-of-run
 * sweep removes any an interrupted run left (`removeTestViews`).
 */
import { LEAD_PREFIX } from './leads-data.mjs'

export const VIEW_PREFIX = LEAD_PREFIX

const STANDARD_ROUTE = '/api/v1/view-settings/standard-view/'
/** What a standard view is written back with: every field `create_or_update_standard_view` reads. */
const STANDARD_FIELDS = [
  'label',
  'icon',
  'filters',
  'order_by',
  'group_by_field',
  'column_field',
  'title_field',
  'kanban_columns',
  'kanban_fields',
  'columns',
  'rows',
  'route_name',
  'load_default_columns',
  'is_default',
]

/** The caller's views, every list (`views/?doctype=`): their own and the public ones. */
export async function listViews(request) {
  return (await request('GET', '/api/v1/views/?doctype=')) ?? []
}

/** The caller's own views, by name, as they are now. */
export async function snapshotViews(request, username) {
  const views = await listViews(request)
  return new Map(views.filter((view) => view.user_id === username).map((view) => [String(view.name), view]))
}

/**
 * Clear `filters` on the caller's own standard views of `doctypes`, every type (VUE_DIVERGENCES
 * 28: a standard view keeps the filters last set through the UI, so one left by an earlier run
 * or a person would narrow the list a group counts). Every other field is written as it is;
 * `restoreViews` puts the filters back from a snapshot taken first. Answers what it cleared.
 */
export async function clearStandardFilters(request, username, doctypes) {
  const done = []
  for (const view of await listViews(request)) {
    if (view.user_id !== username || !view.is_standard || !doctypes.includes(view.dt)) continue
    if (!view.filters || view.filters === '{}') continue
    const kept = Object.fromEntries(STANDARD_FIELDS.map((key) => [key, view[key]]))
    await request('POST', STANDARD_ROUTE, { view: { ...kept, filters: {}, doctype: view.dt, type: view.type } })
    done.push(`${view.dt} ${view.type || 'list'}`)
  }
  return done
}

/**
 * Put the caller's views back as `before` holds them: a view made since is deleted, a standard
 * view changed since is written back. Answers what it did.
 */
export async function restoreViews(request, username, before) {
  const done = []
  for (const view of await listViews(request)) {
    if (view.user_id !== username) continue
    const was = before.get(String(view.name))
    if (!was) {
      await request('DELETE', `/api/v1/view-settings/${view.name}/`)
      done.push(`deleted ${view.label} (${view.dt}, ${view.type})`)
    } else if (was.is_standard && STANDARD_FIELDS.some((key) => was[key] !== view[key])) {
      const restored = Object.fromEntries(STANDARD_FIELDS.map((key) => [key, was[key]]))
      await request('POST', STANDARD_ROUTE, { view: { ...restored, doctype: was.dt, type: was.type } })
      done.push(`restored ${was.label} (${was.dt}, ${was.type})`)
    }
  }
  // Setting a default clears the user's others: a saved view that was the default is made it
  // again (a standard one was written back above with its flag).
  const now = await listViews(request)
  for (const was of before.values()) {
    if (!was.is_default || was.is_standard) continue
    const current = now.find((view) => String(view.name) === String(was.name))
    if (current && !current.is_default) {
      await request('POST', '/api/v1/view-settings/set-as-default/', { name: was.name })
      done.push(`made ${was.label} the default again`)
    }
  }
  return done
}

/**
 * Every `ZZ verify` view (Administrator reads every view through the resource). Answers how
 * many it removed.
 */
export async function removeTestViews(api) {
  const query =
    `filters=${encodeURIComponent(JSON.stringify({ label: ['like', `${VIEW_PREFIX}%`] }))}` +
    `&fields=${encodeURIComponent('["name"]')}&limit_page_length=0`
  const rows = (await api.request('GET', `/api/v1/view-settings/?${query}`)) ?? []
  for (const row of rows) await api.request('DELETE', `/api/v1/view-settings/${row.name}/`)
  return rows.length
}
