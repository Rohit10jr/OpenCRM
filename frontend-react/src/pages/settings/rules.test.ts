import { describe, expect, it } from 'vitest'
import {
  assigneeChoices,
  planRuleUpdate,
  priorityLabel,
  ruleDirty,
  ruleErrorToast,
  ruleFormFrom,
  ruleToggleRefusal,
  toggleDay,
  validateRule,
  type AssignmentRuleDoc,
} from './assignmentRules'
import {
  addPriority,
  addWorkDay,
  duplicateSla,
  formatClock,
  planSlaUpdate,
  priorityModalProblem,
  savePriority,
  setDefaultPriority,
  slaDirty,
  slaFormFrom,
  toHHMMSS,
  validateSla,
  validateSlaField,
  validateWorkDay,
  workDayChoices,
  workDayFieldError,
  workDayRangeErrors,
  NO_WORKDAY_ERRORS,
  type SlaDoc,
} from './slaPolicies'

const CONDITION = 'status == "ZZ"'
const CONDITION_JSON = '[["status","equals","ZZ"]]'

const rule = (over: Partial<AssignmentRuleDoc> = {}): AssignmentRuleDoc => ({
  name: 'Rule A',
  document_type: 'CRM Lead',
  priority: 1,
  disabled: true,
  description: 'Leads from the web',
  assign_condition: CONDITION,
  assign_condition_json: CONDITION_JSON,
  unassign_condition: '',
  unassign_condition_json: '',
  rule: 'Round Robin',
  last_user: null,
  assignment_days: [{ day: 'Wednesday' }, { day: 'Monday' }],
  users: [{ user: 'ada@example.com' }],
  ...over,
})

describe('assignment rule form', () => {
  it('reads a rule, days in the week order', () => {
    expect(ruleFormFrom(rule())).toEqual({
      name: 'Rule A',
      description: 'Leads from the web',
      priority: '1',
      document_type: 'CRM Lead',
      disabled: true,
      rule: 'Round Robin',
      days: ['Monday', 'Wednesday'],
      users: ['ada@example.com'],
    })
  })

  it('is dirty only when something changed', () => {
    const doc = rule()
    expect(ruleDirty(doc, ruleFormFrom(doc))).toBe(false)
    expect(ruleDirty(doc, { ...ruleFormFrom(doc), description: 'x' })).toBe(true)
  })

  it('toggles a day and keeps the week order', () => {
    expect(toggleDay(['Wednesday'], 'Monday', true)).toEqual(['Monday', 'Wednesday'])
    expect(toggleDay(['Monday', 'Wednesday'], 'Monday', false)).toEqual(['Wednesday'])
  })

  it("asks for Vue's fields and never for a condition", () => {
    const empty = { ...ruleFormFrom(rule()), name: '', description: '', users: [], days: [] }
    const errors = validateRule(empty)
    expect(errors).toEqual({
      assignmentRuleName: 'Name is required',
      description: 'Description is required',
      users: 'Users are required',
      assignmentDays: 'Assignment Days are required',
    })
    expect(ruleErrorToast(errors)).toBe('Missing mandatory fields: Name, Description, Users, Assignment Days')
    expect(ruleErrorToast(validateRule(ruleFormFrom(rule({ assign_condition: '', assign_condition_json: '' }))))).toBe('')
  })

  it('validates one field on its change', () => {
    const form = { ...ruleFormFrom(rule()), description: '' }
    const errors = validateRule(form, { assignmentRuleName: 'Name is required', description: '', users: '', assignmentDays: '' }, 'description')
    expect(errors).toEqual({ assignmentRuleName: 'Name is required', description: 'Description is required', users: '', assignmentDays: '' })
  })

  it('sends only the changed ordinary fields, never the conditions', () => {
    const doc = rule()
    const form = { ...ruleFormFrom(doc), description: 'New words', days: ['Monday'], users: ['ada@example.com', 'alan@example.com'] }
    const plan = planRuleUpdate(doc, form)
    expect(plan).toEqual({
      values: {
        description: 'New words',
        assignment_days: [{ day: 'Monday' }],
        users: [{ user: 'ada@example.com' }, { user: 'alan@example.com' }],
      },
      rename: null,
    })
    const every = planRuleUpdate(doc, { ...form, priority: '4', document_type: 'CRM Deal', disabled: false, rule: 'Load Balancing' })
    for (const key of ['assign_condition', 'assign_condition_json', 'unassign_condition', 'unassign_condition_json']) {
      expect(every.values).not.toHaveProperty(key)
    }
    expect(every.values).toMatchObject({ priority: 4, document_type: 'CRM Deal', disabled: 0, rule: 'Load Balancing' })
  })

  it('renames when the name changed, with nothing else to send', () => {
    const doc = rule()
    expect(planRuleUpdate(doc, { ...ruleFormFrom(doc), name: 'Rule B' })).toEqual({ values: null, rename: 'Rule B' })
  })

  it("refuses to enable a rule with no users, in Vue's words", () => {
    expect(ruleToggleRefusal({ name: 'a', disabled: true, priority: 1, users_exists: false })).toBe(
      'Cannot enable rule without adding users in it',
    )
    expect(ruleToggleRefusal({ name: 'a', disabled: false, priority: 1, users_exists: false })).toBe('')
    expect(ruleToggleRefusal({ name: 'a', disabled: true, priority: 1, users_exists: true })).toBe('')
  })

  it('offers CRM users but Administrator and the assignees, matching as typed', () => {
    const users = [
      { name: 'Administrator', email: 'admin@example.com', full_name: 'Administrator' },
      { name: 'ada@example.com', email: 'ada@example.com', full_name: 'Ada Lovelace' },
      { name: 'alan@example.com', email: 'alan@example.com', full_name: 'Alan Turing' },
    ]
    expect(assigneeChoices(users, '', ['ada@example.com']).map((u) => u.name)).toEqual(['alan@example.com'])
    expect(assigneeChoices(users, 'Ada', []).map((u) => u.name)).toEqual(['ada@example.com'])
    expect(assigneeChoices(users, 'ada L', [])).toEqual([])
  })
})

const sla = (over: Partial<SlaDoc> = {}): SlaDoc => ({
  name: 'Policy A',
  sla_name: 'Policy A',
  apply_on: 'CRM Lead',
  enabled: false,
  default: false,
  rolling_responses: false,
  start_date: null,
  end_date: null,
  holiday_list: null,
  condition: `doc.${CONDITION}`,
  condition_json: CONDITION_JSON,
  priorities: [{ priority: 'Open', first_response_time: 3600, default_priority: 1 }],
  working_hours: [{ workday: 'Monday', start_time: '09:00:00', end_time: '17:00:00' }],
  ...over,
})

describe('SLA policy form', () => {
  it('reads a policy with empty dates and no holiday list as blanks', () => {
    const form = slaFormFrom(sla())
    expect(form).toMatchObject({ sla_name: 'Policy A', start_date: '', end_date: '', holiday_list: '', enabled: false })
    expect(form.priorities).toEqual([{ priority: 'Open', first_response_time: 3600, default_priority: true }])
    expect(slaDirty(sla(), form)).toBe(false)
  })

  it('sends only what changed, never the condition, and renames for the name', () => {
    const doc = sla()
    const form = { ...slaFormFrom(doc), rolling_responses: true, start_date: '2026-12-01', sla_name: 'Policy B' }
    expect(planSlaUpdate(doc, form)).toEqual({ values: { rolling_responses: 1, start_date: '2026-12-01' }, rename: 'Policy B' })
    const tables = planSlaUpdate(doc, {
      ...slaFormFrom(doc),
      priorities: [...slaFormFrom(doc).priorities, { priority: 'Replied', first_response_time: 7200, default_priority: false }],
      working_hours: addWorkDay(slaFormFrom(doc).working_hours),
      holiday_list: 'Holidays',
      end_date: '',
    })
    expect(tables.values).toEqual({
      priorities: [
        { priority: 'Open', first_response_time: 3600, default_priority: 1 },
        { priority: 'Replied', first_response_time: 7200, default_priority: 0 },
      ],
      working_hours: [
        { workday: 'Monday', start_time: '09:00:00', end_time: '17:00:00' },
        { workday: 'Tuesday', start_time: '09:00:00', end_time: '17:00:00' },
      ],
      holiday_list: 'Holidays',
    })
    expect(tables.values).not.toHaveProperty('condition')
    expect(tables.values).not.toHaveProperty('condition_json')
    expect(planSlaUpdate(doc, { ...slaFormFrom(doc), start_date: '2026-12-01' }).values).toEqual({ start_date: '2026-12-01' })
    expect(planSlaUpdate({ ...doc, start_date: '2026-12-01' }, slaFormFrom(doc)).values).toEqual({ start_date: null })
  })

  it("duplicates with the conditions as stored, never as default", () => {
    const copy = duplicateSla(sla({ default: true, enabled: true }), 'Policy A (Copy)')
    expect(copy).toMatchObject({
      sla_name: 'Policy A (Copy)',
      default: 0,
      enabled: 1,
      condition: `doc.${CONDITION}`,
      condition_json: CONDITION_JSON,
      priorities: [{ priority: 'Open', first_response_time: 3600, default_priority: 1 }],
    })
    expect(copy).not.toHaveProperty('name')
  })

  it("validates in Vue's sentences", () => {
    const base = slaFormFrom(sla())
    expect(validateSla(base)).toEqual({ sla_name: '', priorities: '', start_date: '', end_date: '', working_hours: '' })
    expect(validateSla({ ...base, sla_name: ' ' }).sla_name).toBe('SLA policy name is required')
    expect(validateSla({ ...base, priorities: [] }).priorities).toBe('At least one priority is required')
    expect(
      validateSla({
        ...base,
        priorities: [
          { priority: 'Open', first_response_time: null, default_priority: true },
          { priority: 'open', first_response_time: 60, default_priority: false },
        ],
      }).priorities,
    ).toBe('Priority 1: response time is required, Priorities must be unique')
    const dates = { ...base, start_date: '2026-12-10', end_date: '2026-12-01' }
    expect(validateSlaField(dates, 'start_date')).toBe('Start date cannot be after end date')
    expect(validateSlaField(dates, 'end_date')).toBe('End date cannot be before start date')
    expect(validateSla({ ...base, working_hours: [] }).working_hours).toBe(
      'At least one valid workday with a day, start time, and end time is required',
    )
    expect(validateSla({ ...base, working_hours: [...base.working_hours, ...base.working_hours] }).working_hours).toBe(
      'Duplicate Workday found: Monday. Each Workday should be unique.',
    )
    expect(
      validateSla({ ...base, working_hours: [{ workday: 'Monday', start_time: '17:00:00', end_time: '09:00:00' }] }).working_hours,
    ).toBe('End time must be after start time for: Monday (17:00:00 - 09:00:00)')
  })

  it('adds the next priority as Vue does, and says when none is left', () => {
    const one = addPriority([], ['Open', 'Replied'])
    expect(one).toEqual({ rows: [{ priority: 'Open', first_response_time: 3600, default_priority: true }], problem: '' })
    const two = addPriority(one.rows, ['Open', 'Replied'])
    expect(two.rows[1]).toEqual({ priority: 'Replied', first_response_time: 3600, default_priority: false })
    expect(addPriority(two.rows, ['Open', 'Replied']).problem).toBe('All available priorities have already been added')
  })

  it('keeps one default priority', () => {
    const rows = [
      { priority: 'Open', first_response_time: 60, default_priority: true },
      { priority: 'Replied', first_response_time: 60, default_priority: false },
    ]
    expect(setDefaultPriority(rows, 1, true).map((r) => r.default_priority)).toEqual([false, true])
    expect(savePriority(rows, 1, { ...rows[1], default_priority: true }).map((r) => r.default_priority)).toEqual([false, true])
    expect(savePriority(rows, 1, { ...rows[1], first_response_time: 120 })[0].default_priority).toBe(true)
  })

  it("checks the priority modal in Vue's words", () => {
    expect(priorityModalProblem({ priority: '', first_response_time: 60, default_priority: false })).toBe('Please select a priority')
    expect(priorityModalProblem({ priority: 'Open', first_response_time: null, default_priority: false })).toBe('Response time is required')
    expect(priorityModalProblem({ priority: 'Open', first_response_time: 0, default_priority: false })).toBe('Response time is required')
    expect(priorityModalProblem({ priority: 'Open', first_response_time: 60, default_priority: false })).toBe('')
  })

  it("checks the workday modal in Vue's words and order", () => {
    expect(workDayFieldError({ workday: 'Monday', start_time: '', end_time: '' }, 'start_time')).toBe('This field is required')
    expect(workDayRangeErrors({ workday: 'Monday', start_time: '', end_time: '10:00' }, NO_WORKDAY_ERRORS).errors.start_time).toBe(
      'Start time is required',
    )
    expect(workDayRangeErrors({ workday: 'Monday', start_time: '09:00', end_time: '' }, NO_WORKDAY_ERRORS).errors.end_time).toBe(
      'End time is required',
    )
    expect(workDayRangeErrors({ workday: 'Monday', start_time: '10:00', end_time: '09:00' }, NO_WORKDAY_ERRORS).errors.end_time).toBe(
      'End time must be after start time',
    )
    expect(validateWorkDay({ workday: 'Monday', start_time: '', end_time: '10:00' })).toEqual({
      errors: { workday: '', start_time: 'Start time is required', end_time: '' },
      ok: false,
    })
    expect(validateWorkDay({ workday: 'Monday', start_time: '09:00', end_time: '10:00' }).ok).toBe(true)
  })

  it('offers the unused days and the row\'s own, adds the next free day', () => {
    const rows = [
      { workday: 'Monday', start_time: '09:00:00', end_time: '17:00:00' },
      { workday: 'Tuesday', start_time: '09:00:00', end_time: '17:00:00' },
    ]
    expect(workDayChoices(rows, 'Tuesday')).toEqual(['Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'])
    expect(addWorkDay(rows)[2].workday).toBe('Wednesday')
  })

  it('formats and reads times as Vue does', () => {
    expect(toHHMMSS('9:30')).toBe('09:30:00')
    expect(toHHMMSS('09:30:15')).toBe('09:30:15')
    expect(toHHMMSS('')).toBe('')
    expect(formatClock('09:00:00')).toBe('09:00 AM')
    expect(formatClock('17:30:00')).toBe('05:30 PM')
    expect(formatClock('00:15:00')).toBe('12:15 AM')
    expect(formatClock('')).toBe('00:00')
  })
})

describe('priorityLabel', () => {
  it('names a priority as the select does, for the read-only row', () => {
    expect(priorityLabel(0)).toBe('Low')
    expect(priorityLabel(2)).toBe('Medium')
    expect(priorityLabel('4')).toBe('High')
    expect(priorityLabel(9)).toBe('9')
  })
})
