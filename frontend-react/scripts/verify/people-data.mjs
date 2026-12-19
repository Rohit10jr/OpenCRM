/**
 * The `settings-people` group's throwaway accounts and snapshots.
 *
 * The accounts are named `verify-people-…@example.com` and made through backend_v2's shell
 * (no route creates an account with a role), with the CRM roles each step needs and no usable
 * password: they never sign in, except one made with `signIn` (`permissions-lists`), whose
 * password is made here, travels to the shell in the environment and is never printed. They are what the group changes roles of, removes, adds and
 * places in the sales hierarchy, so no seed user's role is ever changed. They are removed
 * through the API as Administrator (their hierarchy nodes first), and by the start-of-run
 * sweep (`cleanup.mjs`) if a run stops early.
 *
 * The snapshot holds the sales hierarchy switch, the hierarchy's nodes, the pending
 * invitations and every other user's role, read as Administrator before anything changes and
 * checked at the end. Values pass through this process only.
 */
import { randomBytes } from 'node:crypto'
import { backendShell } from './backend-shell.mjs'

export const PEOPLE_PREFIX = 'verify-people-'

const q = (value) => encodeURIComponent(typeof value === 'string' ? value : JSON.stringify(value))

/** The roles an account holds for each CRM role, as `update_user_role` sets them. */
const ROLES = {
  'System Manager': ['System Manager', 'Sales Manager', 'Sales User'],
  'Sales Manager': ['Sales Manager', 'Sales User'],
  'Sales User': ['Sales User'],
  // No CRM route gives this alone; Unit 8 checks what such an account is offered.
  'System Manager alone': ['System Manager'],
  none: [],
}

const CREATE = `
import json, os
from django.contrib.auth.models import Group
from accounts.models import User
for spec in json.loads(os.environ["VERIFY_PEOPLE"]):
    User.objects.filter(name=spec["name"]).delete()
    account = User.objects.create_user(spec["name"], spec.get("password"), first_name=spec["first"], last_name=spec["last"], enabled=True)
    for role in spec["roles"]:
        group, _ = Group.objects.get_or_create(name=role)
        account.groups.add(group)
`

export const PEOPLE_SWEEP_SHELL = `
from accounts.models import CRMSalesHierarchy, User
names = list(User.objects.filter(name__startswith="${PEOPLE_PREFIX}").values_list("name", flat=True))
for node in CRMSalesHierarchy.objects.filter(user__in=names).order_by("-lft"):
    node.delete()
User.objects.filter(name__in=names).delete()
`

/**
 * Make throwaway accounts: `specs` maps a key to a CRM role (or `none`). Answers, per key,
 * `{ name, fullName }`; with `signIn`, also a `password` to sign in with, kept in memory.
 */
export function createPeople(runKey, specs, { signIn = false } = {}) {
  const tag = randomBytes(3).toString('hex')
  const people = {}
  const rows = []
  for (const [key, role] of Object.entries(specs)) {
    const name = `${PEOPLE_PREFIX}${runKey}-${tag}-${key}@example.com`
    const last = `People ${key} ${tag}`
    const password = signIn ? randomBytes(18).toString('base64url') : undefined
    people[key] = { name, fullName: `ZZ verify ${last}`, ...(password ? { password } : {}) }
    rows.push({ name, first: 'ZZ verify', last, roles: ROLES[role], ...(password ? { password } : {}) })
  }
  backendShell(CREATE, { VERIFY_PEOPLE: JSON.stringify(rows) })
  return people
}

async function hierarchyRows(admin) {
  return (
    (await admin.request(
      'GET',
      `/api/v1/sales-hierarchies/?fields=${q(['name', 'user', 'reports_to'])}&order_by=${q('lft asc')}&limit_page_length=0`,
    )) ?? []
  )
}

/** Remove every `verify-people-` account, deepest hierarchy node first. Answers how many. */
export async function removePeople(admin) {
  const nodes = await hierarchyRows(admin)
  for (const node of [...nodes].reverse()) {
    if (String(node.user).startsWith(PEOPLE_PREFIX)) {
      await admin.request('DELETE', `/api/v1/sales-hierarchies/${encodeURIComponent(node.name)}/`)
    }
  }
  const users =
    (await admin.request(
      'GET',
      `/api/v1/users/?filters=${q({ name: ['like', `${PEOPLE_PREFIX}%`] })}&fields=${q(['name'])}&limit_page_length=0`,
    )) ?? []
  for (const row of users) await admin.request('DELETE', `/api/v1/users/${encodeURIComponent(row.name)}/`)
  return users.length
}

async function roles(admin) {
  const [all] = (await admin.request('GET', `/api/v1/users/directory/?include_all=1`)) ?? [[]]
  return Object.fromEntries(
    all
      .filter((row) => !String(row.name).startsWith(PEOPLE_PREFIX) && !String(row.name).startsWith('verify-'))
      .map((row) => [row.name, row.role ?? '']),
  )
}

async function pendingInvitations(admin) {
  const rows =
    (await admin.request(
      'GET',
      `/api/v1/invitations/?filters=${q({ status: 'Pending' })}&fields=${q(['name', 'email', 'role'])}&limit_page_length=0`,
    )) ?? []
  return rows.map((row) => ({ name: row.name, email: row.email, role: row.role })).sort((a, b) => (a.name < b.name ? -1 : 1))
}

export async function snapshotPeople(admin) {
  const settings = await admin.request('GET', '/api/v1/crm-settings/')
  return {
    enable_sales_hierarchy: Boolean(settings.enable_sales_hierarchy),
    nodes: (await hierarchyRows(admin)).map((n) => ({ name: n.name, user: n.user, reports_to: n.reports_to ?? null })),
    invitations: await pendingInvitations(admin),
    roles: await roles(admin),
  }
}

/** What differs from the snapshot, by part (and user name for roles); values are not shown. */
export async function peopleDifferences(admin, snapshot) {
  const now = await snapshotPeople(admin)
  const out = []
  if (now.enable_sales_hierarchy !== snapshot.enable_sales_hierarchy) out.push('enable_sales_hierarchy')
  if (JSON.stringify(now.nodes) !== JSON.stringify(snapshot.nodes)) out.push('the hierarchy nodes')
  if (JSON.stringify(now.invitations) !== JSON.stringify(snapshot.invitations)) out.push('the pending invitations')
  const names = new Set([...Object.keys(now.roles), ...Object.keys(snapshot.roles)])
  for (const name of names) if (now.roles[name] !== snapshot.roles[name]) out.push(`${name}'s role`)
  return out
}

/**
 * Put the switch back, remove the run's accounts (and with them their nodes) and the run's
 * invitations (`invitees`), then check everything is as in the snapshot.
 */
export async function restorePeople(admin, snapshot, invitees = []) {
  const settings = await admin.request('GET', '/api/v1/crm-settings/')
  if (Boolean(settings.enable_sales_hierarchy) !== snapshot.enable_sales_hierarchy) {
    await admin.request('PATCH', '/api/v1/crm-settings/', { enable_sales_hierarchy: snapshot.enable_sales_hierarchy ? 1 : 0 })
  }
  await removePeople(admin)
  for (const email of invitees) {
    const rows = (await admin.request('GET', `/api/v1/invitations/?filters=${q({ email })}&fields=${q(['name'])}`)) ?? []
    for (const row of rows) await admin.request('DELETE', `/api/v1/invitations/${encodeURIComponent(row.name)}/`)
  }
  const differing = await peopleDifferences(admin, snapshot)
  if (differing.length) throw new Error(`not as before the group: ${differing.join(', ')}`)
}
