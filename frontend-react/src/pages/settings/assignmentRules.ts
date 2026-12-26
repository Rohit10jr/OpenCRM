/**
 * The assignment rule screens' rules, from `AssignmentRules/*.vue`: the form a rule is edited
 * through, Vue's validation sentences and aggregate toast, and what a save sends.
 *
 * The condition builder is not built (PLAN §5), so a rule's conditions are shown and never
 * sent: a save carries only the ordinary fields that changed, and `assign_condition`,
 * `unassign_condition` and their JSON stay as stored.
 */

export const RULE_DOCTYPE = 'Assignment Rule'

/** `AssignmentRuleListItem.vue` and `AssignmentRuleView.vue`'s `priorityOptions`. */
export const PRIORITY_OPTIONS = [
  { label: 'Low', value: '0' },
  { label: 'Low-Medium', value: '1' },
  { label: 'Medium', value: '2' },
  { label: 'Medium-High', value: '3' },
  { label: 'High', value: '4' },
] as const

/** A rule's priority as the list's select names it, for the read-only row. */
export const priorityLabel = (priority: number | string | null | undefined): string =>
  PRIORITY_OPTIONS.find((option) => option.value === String(priority ?? ''))?.label ?? String(priority ?? '')

export const APPLY_ON_OPTIONS = [
  { label: 'Lead', value: 'CRM Lead' },
  { label: 'Deal', value: 'CRM Deal' },
] as const

/** `AssigneeRules.vue`'s `documentRoutingOptions`. */
export const ROUTING_OPTIONS = [
  { label: 'Auto-rotate', value: 'Round Robin' },
  { label: 'Assign by workload', value: 'Load Balancing' },
] as const

export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const

/** A row of `assignment-rules/summary/`. */
export type RuleSummary = {
  name: string
  description?: string
  disabled: boolean | number
  priority: number | string
  users_exists: boolean
}

/** The fields of an `assignment-rules/<name>/` answer the screen reads. */
export type AssignmentRuleDoc = {
  name: string
  document_type: string
  priority: number
  disabled: boolean | number
  description: string
  assign_condition: string
  assign_condition_json: string
  unassign_condition: string
  unassign_condition_json: string
  rule: string
  last_user: string | null
  assignment_days: { day: string }[]
  users: { user: string }[]
}

export type RuleForm = {
  /** `assignmentRuleName`: a change is a rename. */
  name: string
  description: string
  priority: string
  document_type: string
  disabled: boolean
  rule: string
  /** In the week's order. */
  days: string[]
  users: string[]
}

export type RuleErrors = {
  assignmentRuleName: string
  description: string
  users: string
  assignmentDays: string
}

export const NO_RULE_ERRORS: RuleErrors = { assignmentRuleName: '', description: '', users: '', assignmentDays: '' }

const inWeekOrder = (days: string[]) => WEEKDAYS.filter((day) => days.includes(day))

export function ruleFormFrom(doc: AssignmentRuleDoc): RuleForm {
  return {
    name: doc.name,
    description: doc.description ?? '',
    priority: String(doc.priority ?? 0),
    document_type: doc.document_type,
    disabled: Boolean(doc.disabled),
    rule: doc.rule,
    days: inWeekOrder((doc.assignment_days ?? []).map((row) => row.day)),
    users: (doc.users ?? []).map((row) => row.user),
  }
}

export const ruleDirty = (doc: AssignmentRuleDoc, form: RuleForm) =>
  JSON.stringify(ruleFormFrom(doc)) !== JSON.stringify(form)

export function toggleDay(days: string[], day: string, active: boolean): string[] {
  return inWeekOrder(active ? [...days.filter((d) => d !== day), day] : days.filter((d) => d !== day))
}

/**
 * `validateAssignmentRule()` without its two condition cases: React cannot edit conditions,
 * so it never asks for one (VUE_DIVERGENCES). `field` validates one, as Vue's `@change` does.
 */
export function validateRule(form: RuleForm, errors: RuleErrors = NO_RULE_ERRORS, field?: keyof RuleErrors): RuleErrors {
  const all: RuleErrors = {
    assignmentRuleName: form.name.length === 0 ? 'Name is required' : '',
    description: form.description.length > 0 ? '' : 'Description is required',
    users: form.users.length > 0 ? '' : 'Users are required',
    assignmentDays: form.days.length > 0 ? '' : 'Assignment Days are required',
  }
  return field ? { ...errors, [field]: all[field] } : all
}

const FIELD_LABELS: Record<keyof RuleErrors, string> = {
  assignmentRuleName: 'Name',
  description: 'Description',
  users: 'Users',
  assignmentDays: 'Assignment Days',
}

/** `saveAssignmentRule()`'s toast: missing fields first, else invalid ones; '' when none. */
export function ruleErrorToast(errors: RuleErrors): string {
  const failed = (Object.keys(errors) as (keyof RuleErrors)[]).filter((key) => errors[key])
  const missing = failed.filter((key) => errors[key].toLowerCase().includes('required')).map((key) => FIELD_LABELS[key])
  const invalid = failed.filter((key) => !errors[key].toLowerCase().includes('required')).map((key) => FIELD_LABELS[key])
  if (missing.length) return `Missing mandatory fields: ${missing.join(', ')}`
  if (invalid.length) return `Invalid fields: ${invalid.join(', ')}`
  return ''
}

/**
 * What a save sends: the changed ordinary fields as one PATCH (`values`, null when none), and
 * the new name when it changed (`rename`). Conditions are never in it.
 */
export function planRuleUpdate(doc: AssignmentRuleDoc, form: RuleForm): {
  values: Record<string, unknown> | null
  rename: string | null
} {
  const before = ruleFormFrom(doc)
  const values: Record<string, unknown> = {}
  if (form.description !== before.description) values.description = form.description
  if (form.priority !== before.priority) values.priority = Number(form.priority)
  if (form.document_type !== before.document_type) values.document_type = form.document_type
  if (form.disabled !== before.disabled) values.disabled = form.disabled ? 1 : 0
  if (form.rule !== before.rule) values.rule = form.rule
  if (JSON.stringify(form.days) !== JSON.stringify(before.days)) values.assignment_days = form.days.map((day) => ({ day }))
  if (JSON.stringify(form.users) !== JSON.stringify(before.users)) values.users = form.users.map((user) => ({ user }))
  return {
    values: Object.keys(values).length ? values : null,
    rename: form.name !== doc.name ? form.name : null,
  }
}

/** `onToggle` in `AssignmentRuleListItem.vue`: a disabled rule with no users is not enabled. */
export function ruleToggleRefusal(row: RuleSummary): string {
  return !row.users_exists && row.disabled ? 'Cannot enable rule without adding users in it' : ''
}

/** "leads" or "deals", as `documentType` in the view. */
export const documentWord = (documentType: string) => (documentType === 'CRM Lead' ? 'leads' : 'deals')

/**
 * `AssigneeSearch.vue`'s `usersList`: CRM users but Administrator, whose name or full name
 * contains the query (as typed: Vue's `includes`), not already assignees.
 */
export function assigneeChoices<T extends { name: string; email?: string; full_name?: string }>(
  users: T[],
  query: string,
  assigned: string[],
): T[] {
  return users
    .filter((user) => user.name !== 'Administrator')
    .filter((user) => user.name?.includes(query) || user.full_name?.includes(query))
    .filter((user) => !assigned.includes(user.email || user.name))
}
