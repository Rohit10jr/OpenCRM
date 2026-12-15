/**
 * The `settings-rules` group's records and snapshots.
 *
 * An enabled assignment rule or SLA policy changes how every new lead and deal is assigned and
 * timed, so the group works only on its own: an assignment rule named `ZZ verify rule …`, SLA
 * policies named `ZZ verify sla …` and a holiday list named `ZZ verify holidays …`, all made
 * through the API as Administrator (React offers no New), every rule and policy disabled and
 * never default, with conditions that match nothing. Each is removed by name.
 *
 * Every other rule and policy is snapshotted before the group starts and compared after it:
 * `assignment-rules/summary/` and the SLA list, by their answered fields.
 */

export const RULE_PREFIX = 'ZZ verify rule'
export const SLA_PREFIX = 'ZZ verify sla'
export const HOLIDAYS_PREFIX = 'ZZ verify holidays'

const RULES = '/api/v1/assignment-rules/'
const SLAS = '/api/v1/service-level-agreements/'
const HOLIDAYS = '/api/v1/holiday-lists/'
const q = (value) => encodeURIComponent(typeof value === 'string' ? value : JSON.stringify(value))
const named = (route, prefix) => `${route}?filters=${q({ name: ['like', `${prefix}%`] })}&fields=${q(['name'])}&limit_page_length=0`
const SLA_FIELDS = ['name', 'sla_name', 'enabled', 'default', 'apply_on', 'condition', 'condition_json', 'start_date', 'end_date', 'holiday_list', 'rolling_responses', 'modified']

/** Conditions that match no lead: stored text and the builder's JSON, as Vue writes both. */
export const NEVER = 'ZZ verify never'
export const RULE_CONDITIONS = {
  assign_condition: `status == "${NEVER}"`,
  assign_condition_json: JSON.stringify([['status', 'equals', NEVER]]),
  unassign_condition: `status == "${NEVER} either"`,
  unassign_condition_json: JSON.stringify([['status', 'equals', `${NEVER} either`]]),
}
export const SLA_CONDITIONS = {
  condition: `doc.status == "${NEVER}"`,
  condition_json: JSON.stringify([['status', 'equals', NEVER]]),
}

export async function createRule(api, name) {
  return api.request('POST', RULES, {
    name,
    document_type: 'CRM Lead',
    rule: 'Round Robin',
    priority: 1,
    disabled: 1,
    description: 'Made by the browser check; matches no lead.',
    ...RULE_CONDITIONS,
    assignment_days: [{ day: 'Monday' }],
    users: [],
  })
}

export async function createSla(api, name) {
  return api.request('POST', SLAS, {
    sla_name: name,
    apply_on: 'CRM Lead',
    enabled: 0,
    default: 0,
    rolling_responses: 0,
    ...SLA_CONDITIONS,
    priorities: [{ priority: 'Open', first_response_time: 3600, default_priority: 1 }],
    working_hours: [{ workday: 'Monday', start_time: '09:00:00', end_time: '17:00:00' }],
  })
}

export async function createHolidayList(api, name) {
  return api.request('POST', HOLIDAYS, { holiday_list_name: name, from_date: '2026-01-01', to_date: '2026-12-31' })
}

export const ruleRoute = (name) => `${RULES}${encodeURIComponent(name)}/`
export const slaRoute = (name) => `${SLAS}${encodeURIComponent(name)}/`

/** Every rule, policy and holiday list of `prefix`es, removed. Answers how many of each. */
export async function removeTestRules(api, { rule = RULE_PREFIX, sla = SLA_PREFIX, holidays = HOLIDAYS_PREFIX } = {}) {
  const removed = { rules: 0, policies: 0, holidayLists: 0 }
  for (const row of (await api.request('GET', named(RULES, rule))) ?? []) {
    await api.request('DELETE', ruleRoute(row.name))
    removed.rules++
  }
  for (const row of (await api.request('GET', named(SLAS, sla))) ?? []) {
    await api.request('DELETE', slaRoute(row.name))
    removed.policies++
  }
  for (const row of (await api.request('GET', named(HOLIDAYS, holidays))) ?? []) {
    await api.request('DELETE', `${HOLIDAYS}${encodeURIComponent(row.name)}/`)
    removed.holidayLists++
  }
  return removed
}

const isOurs = (name) => name.startsWith(RULE_PREFIX) || name.startsWith(SLA_PREFIX)

/** Every rule (from `summary/`) and policy that is not the group's, by their answered fields. */
export async function snapshotOthers(api) {
  const rules = ((await api.request('GET', `${RULES}summary/`)) ?? []).filter((row) => !isOurs(row.name))
  const policies = ((await api.request('GET', `${SLAS}?fields=${q(SLA_FIELDS)}&limit_page_length=0`)) ?? []).filter(
    (row) => !isOurs(row.name),
  )
  const byName = (rows) => Object.fromEntries(rows.map((row) => [row.name, JSON.stringify(row)]))
  return { rules: byName(rules), policies: byName(policies) }
}

/** The names of other rules and policies that differ from the snapshot, or are new or gone. */
export async function othersChanged(api, snapshot) {
  const now = await snapshotOthers(api)
  const out = []
  for (const kind of ['rules', 'policies']) {
    const names = new Set([...Object.keys(snapshot[kind]), ...Object.keys(now[kind])])
    for (const name of names) if (snapshot[kind][name] !== now[kind][name]) out.push(`${kind}: ${name}`)
  }
  return out
}

export const RULES_SWEEP_SHELL = `
from activities.models import AssignmentRule, AssignmentRuleDay, AssignmentRuleUser
rules = list(AssignmentRule.objects.filter(name__startswith="${RULE_PREFIX}").values_list("name", flat=True))
AssignmentRuleDay.objects.filter(parenttype="Assignment Rule", parent__in=rules).delete()
AssignmentRuleUser.objects.filter(parenttype="Assignment Rule", parent__in=rules).delete()
AssignmentRule.objects.filter(name__in=rules).delete()
from sla.models import CRMHolidayList, CRMServiceLevelAgreement
CRMServiceLevelAgreement.objects.filter(name__startswith="${SLA_PREFIX}").delete()
CRMHolidayList.objects.filter(name__startswith="${HOLIDAYS_PREFIX}").delete()
`
