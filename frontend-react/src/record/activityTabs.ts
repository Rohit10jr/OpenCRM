/**
 * The Calls, Tasks and Notes tabs' rules from `Activities.vue`, `TaskArea.vue`, `CallArea.vue`
 * and `CallLogDetailModal.vue`, as functions the unit tests cover.
 */
import { sortByCreation } from './recordState'

type Row = Record<string, unknown>

/** `sortByModified`: the most recently changed first (the Tasks, Notes and Attachments tabs). */
export function sortByModified<T extends { modified?: unknown }>(rows: T[]): T[] {
  const time = (row: T) => new Date(String(row.modified ?? '')).getTime() || 0
  return [...rows].sort((a, b) => time(b) - time(a))
}

/** The Calls tab: the calls in creation order, as FCRM Settings orders the timeline. */
export function callTabEntries<T extends { creation?: unknown }>(calls: T[], newestFirst: boolean): T[] {
  return sortByCreation(calls, newestFirst)
}

/** `taskStatusOptions`: the status field's choices from the task's meta, else the five Vue names. */
export function taskStatuses(fields?: { fieldname: string; options?: unknown }[]): string[] {
  return fieldChoices(fields, 'status') ?? ['Backlog', 'Todo', 'In Progress', 'Done', 'Canceled']
}

/** `taskPriorityOptions`: the priority field's choices from the task's meta, else Vue's three. */
export function taskPriorities(fields?: { fieldname: string; options?: unknown }[]): string[] {
  return fieldChoices(fields, 'priority') ?? ['Low', 'Medium', 'High']
}

function fieldChoices(fields: { fieldname: string; options?: unknown }[] | undefined, fieldname: string): string[] | null {
  const options = fields?.find((field) => field.fieldname === fieldname)?.options
  const values = Array.isArray(options)
    ? options.map((option) => String((option as { value?: unknown })?.value ?? option ?? ''))
    : typeof options === 'string'
      ? options.split('\n')
      : null
  const chosen = values?.map((value) => value.trim()).filter(Boolean)
  return chosen?.length ? chosen : null
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/** `formatDate(call.creation, 'MMM D, dddd')`, in local time: the date badge of a call. */
export function callDateBadge(value: unknown): string {
  if (!value) return ''
  const date = new Date(String(value))
  if (Number.isNaN(date.getTime())) return ''
  return `${MONTHS[date.getMonth()]} ${date.getDate()}, ${DAYS[date.getDay()]}`
}

/** `CallArea.vue`'s words for a call: who, what they did, and the card's heading. */
export function callWords(type: unknown) {
  const incoming = type === 'Incoming'
  return {
    did: incoming ? 'has reached out' : 'has made a call',
    heading: incoming ? 'Inbound Call' : 'Outbound Call',
  }
}

/** The mark beside a call in the Calls tab and the Activity feed (`Activities.vue`). */
export function callMark(status: unknown, type: unknown): 'missed' | 'declined' | 'inbound' | 'outbound' {
  if (status === 'No Answer') return 'missed'
  if (status === 'Busy') return 'declined'
  return type === 'Incoming' ? 'inbound' : 'outbound'
}

export type CallDetailRow =
  | { name: 'type'; value: string; incoming: boolean }
  | { name: 'receiver'; caller: Party; receiver: Party }
  | { name: 'reference_doc'; value: 'Lead' | 'Deal'; doctype: 'CRM Lead' | 'CRM Deal'; docname: string }
  | { name: 'creation'; value: unknown }
  | { name: 'duration'; value: string }
  | { name: 'status'; value: string; theme?: string }
  | { name: 'recording_url_path'; value: string }
  | { name: 'note'; value: Row }
  | { name: 'task'; value: Row }

export type Party = { label?: string; image?: string | null }

/**
 * `CallLogDetailModal.vue`'s `detailFields`, in its order, each left out when it has no value:
 * the direction, who called whom, the lead or deal it belongs to (`_lead` before `_deal`), when,
 * how long, the status (its label and colour from `callStatus`), the recording, and the first
 * linked note and task.
 */
export function callDetailRows(
  data: Row,
  status: (status: unknown, type: unknown) => { label: string; theme?: string },
): CallDetailRow[] {
  const rows: (CallDetailRow | null)[] = [
    data.type ? { name: 'type', value: `${String(data.type)} Call`, incoming: data.type === 'Incoming' } : null,
    {
      name: 'receiver',
      caller: (data._caller as Party | undefined) ?? {},
      receiver: (data._receiver as Party | undefined) ?? {},
    },
    data._lead
      ? { name: 'reference_doc', value: 'Lead', doctype: 'CRM Lead', docname: String(data._lead) }
      : data._deal
        ? { name: 'reference_doc', value: 'Deal', doctype: 'CRM Deal', docname: String(data._deal) }
        : null,
    data.creation ? { name: 'creation', value: data.creation } : null,
    data._duration ? { name: 'duration', value: String(data._duration) } : null,
    (() => {
      const shown = status(data.status, data.type)
      return shown.label ? { name: 'status' as const, value: shown.label, theme: shown.theme } : null
    })(),
    data.recording_url_path ? { name: 'recording_url_path', value: String(data.recording_url_path) } : null,
    firstOf(data._notes) ? { name: 'note', value: firstOf(data._notes) as Row } : null,
    firstOf(data._tasks) ? { name: 'task', value: firstOf(data._tasks) as Row } : null,
  ]
  return rows.filter((row): row is CallDetailRow => row !== null)
}

function firstOf(list: unknown): Row | null {
  return Array.isArray(list) && list.length ? (list[0] as Row) : null
}

/** The name of the call's first linked note or task, which "Edit Note" or "Edit Task" opens. */
export function linkedName(list: unknown): string | null {
  const first = firstOf(list)
  return first?.name != null ? String(first.name) : null
}

/**
 * `CallLogDetailModal.vue` offers Create Lead under the details of a call that belongs to no
 * lead and no deal. Only once the call is read: Vue's button also shows while it loads.
 */
export function offersCreateLead(data: Row | undefined): boolean {
  return Boolean(data) && !data?._lead && !data?._deal
}
