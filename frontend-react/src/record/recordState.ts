import axios from 'axios'
import { errorMessages, type FrappeErrorBody } from '@/api/client'
import { isPermissionRefusal, refusalMessage } from '@/permissions/refusal'
import { evaluateDependsOn } from './dependsOn'
import type { ActivityEntry, PanelField, SelectChoice } from './types'

/**
 * The pure rules behind the record screen, kept out of the components so they can be tested:
 * how a refused load and a refused save are shown (`data/document.js`, `pages/Lead.vue`), which
 * side-panel fields are drawn and how (`SidePanelLayout.vue`), and the timeline's order and
 * sentences (`Activities/Activities.vue`).
 */

function excType(error: unknown): string | undefined {
  if (!axios.isAxiosError(error)) return undefined
  const body = error.response?.data as FrappeErrorBody | undefined
  return body && typeof body === 'object' ? body.exc_type : undefined
}

/**
 * `Lead.vue`'s error page for a record that does not load: "Document not found" for a
 * `DoesNotExistError`, "Error occurred" for anything else (a `PermissionError` included), with
 * the backend's first message.
 */
export function loadErrorPage(error: unknown): { title: string; message: string } {
  return {
    title: excType(error) === 'DoesNotExistError' ? 'Document not found' : 'Error occurred',
    message: errorMessages(error)[0] || 'An error occurred',
  }
}

/**
 * The toast `useDocument` raises as the load fails: the first message for a missing record or a
 * refused one, nothing for any other error.
 */
export function loadErrorToast(error: unknown): string | null {
  const type = excType(error)
  if (type === 'DoesNotExistError') return errorMessages(error)[0] || 'Document does not exist'
  if (type === 'PermissionError') {
    return errorMessages(error)[0] || 'You do not have permission to access this document'
  }
  return null
}

/**
 * What a failed read of the document does to its screen. With nothing loaded the error page is
 * all there is to draw; once a document is on the screen it stays, with whatever is being typed
 * on it, and the failure is said in a toast.
 */
export function loadFailure(error: unknown, loaded: boolean): { page: { title: string; message: string } | null; toast: string | null } {
  if (!error) return { page: null, toast: null }
  return loaded
    ? { page: null, toast: refusalMessage(error, 'Could not reload the document') }
    : { page: loadErrorPage(error), toast: loadErrorToast(error) }
}

const SAVE_FAILED = 'An error occurred while updating the document'

/**
 * The toasts `useDocument`'s `setValue.onError` raises for a refused save: a `MandatoryError`
 * as one "Mandatory field error: …" naming the fields (the text after each message's last
 * ": "), otherwise one toast per message, or a general sentence when there is none. A refusal
 * (403) is Unit 8's one sentence, as `showRefusal` shows it: the backend's, as plain text.
 */
export function saveErrorToasts(error: unknown): string[] {
  const messages = errorMessages(error)
  if (excType(error) === 'MandatoryError') {
    const fields = messages.map((message) => message.split(': ').pop()!.trim()).join(', ')
    return [`Mandatory field error: ${fields}`]
  }
  if (isPermissionRefusal(error)) return [refusalMessage(error, SAVE_FAILED)]
  if (messages.length) return messages
  return [SAVE_FAILED]
}

/** A field of the doctype's meta, as `findMissingMandatory` reads it. */
export type MetaField = {
  fieldname: string
  label?: string
  fieldtype?: string
  reqd?: number | boolean
  hidden?: number | boolean
  mandatory_depends_on?: string
  read_only?: number | boolean
}

/**
 * `utils/fieldTransforms.js` `findMissingMandatory`: the labels of the doctype's mandatory
 * fields (not hidden; `reqd`, or a `mandatory_depends_on` that holds) that the document leaves
 * empty. `useDocument` checks this before every save and sends nothing when one is missing.
 */
export function missingMandatory(fields: MetaField[], doc: Record<string, unknown>): string[] {
  const missing: string[] = []
  for (const field of fields) {
    if (field.hidden) continue
    const required = field.reqd
      ? true
      : field.mandatory_depends_on
        ? evaluateDependsOn(field.mandatory_depends_on, doc)
        : false
    if (!required) continue
    const value = doc[field.fieldname]
    if (
      value === undefined ||
      value === null ||
      (typeof value === 'string' && value.trim() === '') ||
      (Array.isArray(value) && value.length === 0)
    ) {
      missing.push(field.label || field.fieldname)
    }
  }
  return missing
}

/** `isNull` in `utils/index.js`: what a read-only field counts as empty. */
function isNull(value: unknown) {
  return value === undefined || value === null || value === '' || (Array.isArray(value) && !value.length)
}

/** A side-panel field once `SidePanelLayout.vue`'s `parsedField` has read it. */
export type ParsedPanelField = PanelField & {
  /** `Link` to `User` becomes `User`: the user's name and avatar, not the address. */
  fieldtype: string
  choices?: SelectChoice[]
  readOnly: boolean
  required: boolean
  visible: boolean
}

type LayoutField = PanelField & {
  reqd?: number | boolean
  hidden?: number | boolean
  depends_on?: string
  mandatory_depends_on?: string
  read_only_depends_on?: string
}

/**
 * `parsedField` and `isFieldVisible` (`SidePanelLayout.vue`): a Select's newline-joined choices
 * as `{label, value}`, with an empty first choice unless the field is mandatory; a Link to User
 * shown as a user; read-only through `read_only` or a holding `read_only_depends_on`; drawn when
 * its `depends_on` holds and it is not hidden, a read-only field (other than a Check) only when
 * it has a value (`hide_empty_read_only_fields`, on by default).
 */
export function parsePanelField(field: LayoutField, doc: Record<string, unknown>): ParsedPanelField {
  let fieldtype = field.fieldtype
  let choices: SelectChoice[] | undefined
  if (fieldtype === 'Select') {
    if (typeof field.options === 'string') {
      choices = field.options.split('\n').map((option) => ({ label: option, value: option }))
      if (choices[0]?.value !== '' && !field.reqd) choices.unshift({ label: '', value: '' })
    } else if (Array.isArray(field.options)) {
      choices = field.options
    }
  }
  if (fieldtype === 'Link' && field.options === 'User') fieldtype = 'User'

  const readOnly = Boolean(
    field.read_only || (field.read_only_depends_on && evaluateDependsOn(field.read_only_depends_on, doc)),
  )
  const required = Boolean(
    field.reqd || (field.mandatory_depends_on && evaluateDependsOn(field.mandatory_depends_on, doc)),
  )
  const readOnlyField = readOnly || fieldtype === 'Read Only'
  const showReadOnly = readOnlyField && !isNull(doc[field.fieldname])
  const visible =
    (fieldtype === 'Check' || fieldtype === 'Button' || showReadOnly || !readOnlyField) &&
    (!field.depends_on || evaluateDependsOn(field.depends_on, doc)) &&
    !field.hidden

  return {
    ...field,
    fieldtype,
    choices,
    placeholder: field.placeholder || field.label,
    readOnly,
    required,
    visible,
  }
}

/**
 * The field types `SidePanelLayout.vue` draws as plain text when read-only; the others keep
 * their control, disabled.
 */
const READ_ONLY_KEEPS_CONTROL = new Set([
  'Int', 'Float', 'Currency', 'Percent', 'Check', 'Dropdown', 'Duration', 'Rating', 'Button',
  'Attach', 'Attach Image', 'HTML', 'Geolocation', 'Text Editor',
])

export function readOnlyAsText(field: ParsedPanelField): boolean {
  return field.readOnly && !READ_ONLY_KEEPS_CONTROL.has(field.fieldtype)
}

// ---------------------------------------------------------------------------------------------
// The timeline

/** A timeline entry once `Activities.vue` has added its sentence parts. */
export type TimelineEntry = ActivityEntry & {
  type: string
  value: string
  to: string
}

/** `update_activities_details`: the words around a version entry. */
export function entryWords(entry: ActivityEntry): { type: string; value: string; to: string } {
  switch (entry.activity_type) {
    case 'creation':
      return { type: typeof entry.data === 'string' ? entry.data : '', value: '', to: '' }
    case 'added':
      return { type: 'added', value: 'as', to: '' }
    case 'removed':
      return { type: 'removed', value: 'value', to: '' }
    case 'changed':
      return { type: 'changed', value: 'from', to: 'to' }
    default:
      return { type: '', value: '', to: '' }
  }
}

const byCreation = (newestFirst: boolean) => (a: { creation?: unknown }, b: { creation?: unknown }) => {
  const left = new Date(String(a.creation)).getTime()
  const right = new Date(String(b.creation)).getTime()
  return newestFirst ? right - left : left - right
}

/** `sortByCreation`: oldest first unless the setting says newest first. */
export function sortByCreation<T extends { creation?: unknown }>(rows: T[], newestFirst = false): T[] {
  return [...rows].sort(byCreation(newestFirst))
}

/**
 * The entries one tab of `Activities.vue` shows: Activity is the versions and the calls, Emails
 * the `communication` entries, Comments the `comment` ones; each in creation order (FCRM
 * Settings `crm_timeline_sort_order`, "Oldest First" by default).
 */
export function tabEntries(
  tab: 'activity' | 'emails' | 'comments',
  versions: ActivityEntry[],
  calls: ActivityEntry[],
  newestFirst: boolean,
): TimelineEntry[] {
  const rows =
    tab === 'activity'
      ? [...versions, ...calls]
      : versions.filter((entry) => entry.activity_type === (tab === 'emails' ? 'communication' : 'comment'))
  // `Activities.vue` returns before `update_activities_details` for a call or an email, so their
  // own `type` (Incoming or Outgoing) and `to` stay as the backend sent them.
  const detailed = rows.map((entry) => {
    const isCallOrEmail = ['incoming_call', 'outgoing_call', 'communication'].includes(String(entry.activity_type))
    return (isCallOrEmail ? { ...entry } : { ...entry, ...entryWords(entry) }) as TimelineEntry
  })
  return sortByCreation(detailed, newestFirst)
}

/** `startCase` in `utils/index.js`: the first letter upper-cased, as a grouped change's verb. */
export function startCase(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/**
 * `getSafeWebsiteUrl` (`utils/index.js`): the address Go to Website opens, `https://` added
 * when it names no scheme, and only an `http:` or `https:` one; `null` for anything else.
 */
export function safeWebsiteUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  const candidate = /^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(trimmed) ? trimmed : `https://${trimmed}`
  try {
    const url = new URL(candidate)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null
  } catch {
    return null
  }
}

/**
 * `Field.vue`'s field parsing (`FieldLayout`: the Data tab, the create modals, Convert to Deal):
 * a Link to User is drawn as a user, by full name with an avatar, among the CRM users, as the
 * side panel draws it (`parsePanelField`).
 */
export function layoutControlField(field: PanelField): PanelField {
  return field.fieldtype === 'Link' && field.options === 'User' ? { ...field, fieldtype: 'User' } : field
}

/**
 * A refused save's rollback (`createDocumentResource`'s `onError`): the fields that save tried to
 * change go back to what they were before it; every other field stays as it is now, so another
 * save sent meanwhile keeps its value on screen.
 */
export function restoreRefusedFields(
  current: Record<string, unknown> | undefined,
  previous: Record<string, unknown> | undefined,
  changes: Record<string, unknown>,
): Record<string, unknown> | undefined {
  if (!current || !previous) return previous ?? current
  const restored = { ...current }
  for (const key of Object.keys(changes)) {
    if (Object.hasOwn(previous, key)) restored[key] = previous[key]
    else delete restored[key]
  }
  return restored
}

/** `validateIsImageFile` (`utils/index.js`, `isImage`): the message for a file that is not an image, else ''. */
export function imageFileError(fileName: string): string {
  const extension = fileName.split('.').pop()?.toLowerCase() ?? ''
  return ['png', 'jpg', 'jpeg', 'gif', 'svg', 'bmp', 'webp'].includes(extension) ? '' : 'Only image files are allowed'
}
