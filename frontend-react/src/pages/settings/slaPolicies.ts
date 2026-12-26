/**
 * The SLA policy screens' rules, from `Sla/*.vue` (`utils.js`, `SlaPriorityList.vue`,
 * `EditResponseResolutionModal.vue`, `SlaHolidays.vue`, `WorkDayModal.vue`): the form a policy is
 * edited through, Vue's validation sentences, and what a save or a duplicate sends.
 *
 * The condition builder is not built (PLAN §5): `condition` and `condition_json` are shown and
 * never sent on a save. A duplicate copies them as stored, as Vue's get + insert does.
 */

export const SLA_DOCTYPE = 'CRM Service Level Agreement'

/** `SlaConfig.vue`'s list resource. */
export const SLA_LIST_FIELDS = ['name', 'default', 'enabled', 'apply_on']
export const SLA_PAGE_LENGTH = 999
/** `SlaPolicyList.vue` shows the search box from ten policies on, or while one is searched. */
export const SLA_SEARCH_THRESHOLD = 9

export const WORKDAY_OPTIONS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const

export type SlaRow = { name: string; default: boolean | number; enabled: boolean | number; apply_on: string }

export type Priority = { priority: string; first_response_time: number | null; default_priority: boolean }
export type WorkDay = { workday: string; start_time: string; end_time: string }

export type SlaDoc = {
  name: string
  sla_name: string
  apply_on: string
  enabled: boolean | number
  default: boolean | number
  rolling_responses: boolean | number
  start_date: string | null
  end_date: string | null
  holiday_list: string | null
  condition: string
  condition_json: string
  priorities: { priority: string; first_response_time: number | null; default_priority: boolean | number }[]
  working_hours: WorkDay[]
}

export type SlaForm = {
  sla_name: string
  apply_on: string
  enabled: boolean
  default: boolean
  rolling_responses: boolean
  start_date: string
  end_date: string
  holiday_list: string
  priorities: Priority[]
  working_hours: WorkDay[]
}

export type SlaErrors = {
  sla_name: string
  priorities: string
  start_date: string
  end_date: string
  working_hours: string
}

export const NO_SLA_ERRORS: SlaErrors = { sla_name: '', priorities: '', start_date: '', end_date: '', working_hours: '' }

export function slaFormFrom(doc: SlaDoc): SlaForm {
  return {
    sla_name: doc.sla_name ?? doc.name,
    apply_on: doc.apply_on,
    enabled: Boolean(doc.enabled),
    default: Boolean(doc.default),
    rolling_responses: Boolean(doc.rolling_responses),
    start_date: doc.start_date ?? '',
    end_date: doc.end_date ?? '',
    holiday_list: doc.holiday_list ?? '',
    priorities: (doc.priorities ?? []).map((row) => ({
      priority: row.priority,
      first_response_time: row.first_response_time,
      default_priority: Boolean(row.default_priority),
    })),
    working_hours: (doc.working_hours ?? []).map((row) => ({
      workday: row.workday,
      start_time: row.start_time,
      end_time: row.end_time,
    })),
  }
}

export const slaDirty = (doc: SlaDoc, form: SlaForm) => JSON.stringify(slaFormFrom(doc)) !== JSON.stringify(form)

/** Whether the stored `condition_json` reads; Vue toasts when it does not (`getSlaResource`). */
export function conditionJsonReads(text: string | null | undefined): boolean {
  try {
    JSON.parse(text || '[]')
    return true
  } catch {
    return false
  }
}

const parseClock = (text: string) => {
  const [hours, minutes] = text.split(':').map(Number)
  return hours * 60 + (minutes || 0)
}

/** `validateSlaData()` without its condition case (React cannot edit conditions). */
export function validateSla(form: SlaForm): SlaErrors {
  const errors = { ...NO_SLA_ERRORS }
  if (!form.sla_name.trim()) errors.sla_name = 'SLA policy name is required'

  if (!form.priorities.length) {
    errors.priorities = 'At least one priority is required'
  } else {
    const problems: string[] = []
    form.priorities.forEach((row, index) => {
      if (!row.priority?.trim()) problems.push(`Priority ${index + 1}: priority name is required`)
      if (!row.first_response_time) problems.push(`Priority ${index + 1}: response time is required`)
    })
    const names = form.priorities.map((row) => row.priority?.trim().toLowerCase()).filter(Boolean)
    if (names.length !== new Set(names).size) problems.push('Priorities must be unique')
    errors.priorities = problems.join(', ')
  }

  if (form.start_date && form.end_date && new Date(form.end_date) < new Date(form.start_date)) {
    errors.start_date = 'Start date cannot be after end date'
    errors.end_date = 'End date cannot be before start date'
  }

  const valid = form.working_hours.filter((day) => day.workday?.trim() && day.start_time?.trim() && day.end_time?.trim())
  if (!valid.length) {
    errors.working_hours = 'At least one valid workday with a day, start time, and end time is required'
  } else {
    const seen = new Set<string>()
    const repeated: string[] = []
    for (const day of valid) {
      if (seen.has(day.workday)) repeated.push(day.workday)
      else seen.add(day.workday)
    }
    if (repeated.length) {
      errors.working_hours = `Duplicate Workday found: ${repeated.join(', ')}. Each Workday should be unique.`
    } else {
      const backwards = valid
        .filter((day) => parseClock(day.start_time.trim()) >= parseClock(day.end_time.trim()))
        .map((day) => `${day.workday} (${day.start_time.trim()} - ${day.end_time.trim()})`)
      if (backwards.length) errors.working_hours = `End time must be after start time for: ${backwards.join(', ')}`
    }
  }
  return errors
}

/** One field's sentence, as Vue's `validateSlaData(key)` on a field's change. */
export function validateSlaField(form: SlaForm, field: keyof SlaErrors): string {
  const all = validateSla(form)
  if (field === 'start_date') return form.end_date && new Date(form.end_date) < new Date(form.start_date) ? all.start_date : ''
  if (field === 'end_date') return form.start_date && new Date(form.end_date) < new Date(form.start_date) ? all.end_date : ''
  return all[field]
}

export const SLA_INVALID_TOAST = 'Invalid fields, check if all are filled in and values are correct.'

/**
 * What a save sends: the changed fields as one PATCH (`values`, null when none) and the new
 * name when it changed (`rename`; the rename sets `sla_name`). `condition` and `condition_json`
 * are never in it.
 */
export function planSlaUpdate(doc: SlaDoc, form: SlaForm): { values: Record<string, unknown> | null; rename: string | null } {
  const before = slaFormFrom(doc)
  const values: Record<string, unknown> = {}
  if (form.apply_on !== before.apply_on) values.apply_on = form.apply_on
  if (form.enabled !== before.enabled) values.enabled = form.enabled ? 1 : 0
  if (form.default !== before.default) values.default = form.default ? 1 : 0
  if (form.rolling_responses !== before.rolling_responses) values.rolling_responses = form.rolling_responses ? 1 : 0
  if (form.start_date !== before.start_date) values.start_date = form.start_date || null
  if (form.end_date !== before.end_date) values.end_date = form.end_date || null
  if (form.holiday_list !== before.holiday_list) values.holiday_list = form.holiday_list || null
  if (JSON.stringify(form.priorities) !== JSON.stringify(before.priorities)) {
    values.priorities = form.priorities.map((row) => ({ ...row, default_priority: row.default_priority ? 1 : 0 }))
  }
  if (JSON.stringify(form.working_hours) !== JSON.stringify(before.working_hours)) values.working_hours = form.working_hours
  return {
    values: Object.keys(values).length ? values : null,
    rename: form.sla_name !== doc.name ? form.sla_name : null,
  }
}

/** `duplicate()` in `SlaPolicyList.vue`: the stored policy as a new one, never default, named anew. */
export function duplicateSla(doc: SlaDoc, newName: string): Record<string, unknown> {
  return {
    sla_name: newName,
    apply_on: doc.apply_on,
    enabled: doc.enabled ? 1 : 0,
    default: 0,
    rolling_responses: doc.rolling_responses ? 1 : 0,
    start_date: doc.start_date,
    end_date: doc.end_date,
    holiday_list: doc.holiday_list,
    condition: doc.condition,
    condition_json: doc.condition_json,
    priorities: (doc.priorities ?? []).map((row) => ({
      priority: row.priority,
      first_response_time: row.first_response_time,
      default_priority: row.default_priority ? 1 : 0,
    })),
    working_hours: (doc.working_hours ?? []).map((row) => ({ workday: row.workday, start_time: row.start_time, end_time: row.end_time })),
  }
}

/** `addRow()` in `SlaPriorityList.vue`: the first priority not yet used, an hour, default if first. */
export function addPriority(rows: Priority[], options: string[]): { rows: Priority[]; problem: string } {
  const next = options.find((option) => !rows.some((row) => row.priority === option))
  if (!next) return { rows, problem: 'All available priorities have already been added' }
  return { rows: [...rows, { priority: next, first_response_time: 60 * 60, default_priority: rows.length === 0 }], problem: '' }
}

/** `onDefaultPriorityChange`: one default at most. */
export function setDefaultPriority(rows: Priority[], index: number, value: boolean): Priority[] {
  return rows.map((row, i) => ({ ...row, default_priority: i === index ? value : false }))
}

/** `EditResponseResolutionModal.vue`'s `validateForm()`: the toast, or ''. */
export function priorityModalProblem(row: Priority): string {
  if (!row.priority) return 'Please select a priority'
  const seconds = Number.parseInt(String(row.first_response_time), 10)
  if (Number.isNaN(seconds) || seconds <= 0) return 'Response time is required'
  return ''
}

/** The modal's Save: the edited row replaces row `index`; a new default clears the others. */
export function savePriority(rows: Priority[], index: number, edited: Priority): Priority[] {
  return rows.map((row, i) => (i === index ? edited : edited.default_priority ? { ...row, default_priority: false } : row))
}

/** `addWorkDay()` in `SlaHolidays.vue`: the first day not used (else Monday), nine to five. */
export function addWorkDay(rows: WorkDay[]): WorkDay[] {
  const used = new Set(rows.map((row) => row.workday))
  const day = WORKDAY_OPTIONS.find((option) => !used.has(option)) ?? WORKDAY_OPTIONS[0]
  return [...rows, { workday: day, start_time: '09:00:00', end_time: '17:00:00' }]
}

export type WorkDayErrors = { workday: string; start_time: string; end_time: string }
export const NO_WORKDAY_ERRORS: WorkDayErrors = { workday: '', start_time: '', end_time: '' }

/** `validateField(field)` on leaving the workday or start time. */
export function workDayFieldError(form: WorkDay, field: keyof WorkDay): string {
  return form[field] ? '' : 'This field is required'
}

/** `validateTimeRange()` on leaving the end time: the errors it sets, merged into `errors`. */
export function workDayRangeErrors(form: WorkDay, errors: WorkDayErrors): { errors: WorkDayErrors; ok: boolean } {
  const next = { ...errors }
  if (!form.start_time) next.start_time = 'Start time is required'
  if (!form.end_time) next.end_time = 'End time is required'
  if (!form.start_time || !form.end_time) return { errors: next, ok: false }
  if (parseClock(form.end_time) <= parseClock(form.start_time)) {
    next.end_time = 'End time must be after start time'
    return { errors: next, ok: false }
  }
  next.end_time = ''
  return { errors: next, ok: true }
}

/** `validateForm()` on Save, in Vue's order. */
export function validateWorkDay(form: WorkDay): { errors: WorkDayErrors; ok: boolean } {
  let errors: WorkDayErrors = {
    workday: workDayFieldError(form, 'workday'),
    start_time: workDayFieldError(form, 'start_time'),
    end_time: workDayFieldError(form, 'end_time'),
  }
  let endOk = !errors.end_time
  if (endOk) {
    const range = workDayRangeErrors(form, errors)
    errors = range.errors
    endOk = range.ok
  }
  return { errors, ok: !errors.workday && !errors.start_time && endOk }
}

/** `formatTimeToHHMMSS`: `9:5` stays invalid (''), `09:00` becomes `09:00:00`. */
export function toHHMMSS(text: string): string {
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(text ?? '')
  if (!match) return ''
  const [, hours, minutes, seconds = '00'] = match
  return `${hours.padStart(2, '0')}:${minutes.padStart(2, '0')}:${seconds.padStart(2, '0')}`
}

/** `WorkDayModal.vue`'s day choices: the days not used, and the row's own day. */
export function workDayChoices(rows: WorkDay[], own: string): string[] {
  return WORKDAY_OPTIONS.filter((day) => day === own || !rows.some((row) => row.workday === day))
}

/** `formatTime` in `SlaHolidays.vue`: `09:00:00` as `09:00 AM`. */
export function formatClock(time: string | null | undefined): string {
  if (!time) return '00:00'
  const [hours, minutes] = time.split(':')
  const h = Number.parseInt(hours, 10) || 0
  const m = Number.parseInt(minutes, 10) || 0
  const suffix = h < 12 ? 'AM' : 'PM'
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${suffix}`
}
