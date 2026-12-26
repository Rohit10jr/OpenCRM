import type { Filters } from '@/api/types'
import { pickDay, type DateSettings } from '@/lib/dates'
import { plainText, refusalMessage } from '@/permissions/refusal'

/**
 * The pure half of the bulk actions (`ListBulkActions.vue`) and the export
 * (`ViewControls.vue`, `exportRows`): which actions a list offers, what is sent, and how an
 * answer reads.
 */

export type BulkAction = 'edit' | 'delete' | 'assign' | 'clear' | 'convert'

/** Each list's `ListBulkActions` options (`hideEdit`, `hideDelete`, `hideAssign`), from its list view. */
const HIDDEN: Record<string, { edit?: boolean; delete?: boolean; assign?: boolean }> = {
  'CRM Lead': {},
  'CRM Deal': {},
  Contact: { assign: true },
  'CRM Organization': { assign: true },
  'CRM Task': { assign: true },
  'CRM Call Log': { edit: true, assign: true },
}

/**
 * `bulkActions()`: Edit, Delete, Assign To and Clear Assignment unless the list hides them,
 * then Convert to Deal on leads. The same for every user; the server decides each item.
 */
export function bulkActionsFor(doctype: string): BulkAction[] {
  const hidden = HIDDEN[doctype]
  if (!hidden) return []
  const actions: BulkAction[] = []
  if (!hidden.edit) actions.push('edit')
  if (!hidden.delete) actions.push('delete')
  if (!hidden.assign) actions.push('assign', 'clear')
  if (doctype === 'CRM Lead') actions.push('convert')
  return actions
}

export const BULK_ACTION_LABELS: Record<BulkAction, string> = {
  edit: 'Edit',
  delete: 'Delete',
  assign: 'Assign To',
  clear: 'Clear Assignment',
  convert: 'Convert to Deal',
}

/** frappe-ui's `ListView` `selectionText`. */
export function selectionText(count: number): string {
  return count === 1 ? '1 row selected' : `${count} rows selected`
}

/** `PE-40`: the inline bulk delete's answer. A queued one answers `"success"`. */
export type BulkDeleteResult = {
  deleted: string[]
  failed: { name: string; message: string }[]
}

export function isQueuedAnswer(answer: unknown): boolean {
  return answer === 'success'
}

/** The items the server did not delete, each with its own refusal, one per line. */
export function failedDeleteMessage(answer: unknown): string | null {
  if (!answer || typeof answer !== 'object') return null
  const failed = (answer as Partial<BulkDeleteResult>).failed ?? []
  if (!failed.length) return null
  return failed.map((item) => (item.message ? plainText(item.message) : '') || item.name).join('\n')
}

/**
 * The inline bulk update's answer is the names it did not update (null when queued). Worded as
 * the bulk delete's outcome is ("Failed to delete {n} documents: {names}").
 */
/**
 * The toasts of a bulk Convert to Deal, one per lead in the order sent: "Converted
 * Successfully", or the backend's refusal of that lead (`ListBulkActions.vue`, `convertToDeal`).
 */
export function convertOutcomes(results: PromiseSettledResult<unknown>[]): { ok: boolean; text: string }[] {
  return results.map((result) =>
    result.status === 'fulfilled'
      ? { ok: true, text: 'Converted Successfully' }
      : { ok: false, text: refusalMessage(result.reason) },
  )
}

/**
 * The closing `msgprint` of a queued bulk delete (PE-40), when it is one: its title, and its
 * message as text.
 */
export function queuedDeleteOutcome(payload: unknown): { failed: boolean; title: string; text: string } | null {
  const { message, title } = (payload ?? {}) as { message?: string; title?: string }
  if (title !== 'Bulk Operation Failed' && title !== 'Bulk Operation Successful') return null
  return { failed: title === 'Bulk Operation Failed', title, text: plainText(message ?? '') || title }
}

export function failedUpdateMessage(answer: unknown): string | null {
  if (!Array.isArray(answer) || !answer.length) return null
  return `Failed to update ${answer.length} documents: ${answer.join(', ')}`
}

/**
 * `EditValueModal.vue`, `updateValues`: a Check's Yes/No as 1/0, any other empty value as null.
 * Vue's `fieldVal || null` also turns a Check's 0 into null, which backend_v2 refuses for a
 * Check on every record; here "No" is sent as 0 (VUE_DIVERGENCES 39). A Datetime is picked as a
 * day, as in Vue, and is that day's midnight in the user's zone.
 */
export function bulkEditValue(fieldtype: string, value: unknown, dates: DateSettings): unknown {
  if (fieldtype === 'Datetime' && value) return pickDay(String(value), null, dates)
  if (fieldtype === 'Check') return value === 'Yes' ? 1 : 0
  return value || null
}

/** The fields Bulk Edit offers: `get_fields` less the hidden and read-only ones. */
export function editableFields<T extends { hidden?: number | boolean; read_only?: number | boolean }>(
  fields: T[],
): T[] {
  return fields.filter((field) => !field.hidden && !field.read_only)
}

export type ExportType = 'Excel' | 'CSV'

/**
 * `exportRows`'s inputs: the list's columns, the page's filters under the list's, its sort and
 * page length (all records with "Export all"), and the selected rows unless all are exported.
 */
export function exportInputs({
  doctype,
  type,
  columns,
  defaultFilters,
  filters,
  orderBy,
  pageLength,
  totalCount,
  exportAll,
  selected,
}: {
  doctype: string
  type: ExportType
  columns: { key: string }[]
  defaultFilters?: Filters
  filters: Filters
  orderBy: string
  pageLength: number
  totalCount: number
  exportAll: boolean
  selected: string[]
}): Record<string, unknown> {
  const inputs: Record<string, unknown> = {
    file_format_type: type,
    title: doctype,
    doctype,
    fields: JSON.stringify(columns.map((column) => column.key)),
    filters: JSON.stringify({ ...(defaultFilters ?? {}), ...filters }),
    order_by: orderBy,
    page_length: exportAll ? totalCount : pageLength,
    start: 0,
    view: 'Report',
    with_comment_count: 1,
  }
  if (selected.length && !exportAll) inputs.selected_items = JSON.stringify(selected)
  return inputs
}

/** The download's name when the answer names none: `<doctype>.<csv|xlsx>`. */
export function exportFallbackName(doctype: string, type: ExportType): string {
  return `${doctype}.${type === 'CSV' ? 'csv' : 'xlsx'}`
}

/** `LinkedDocsListView.vue`, `getDoctypeName`: the Master column. */
export function linkedDoctypeLabel(doctype: string): string {
  return doctype.replace(/^(CRM|FCRM)\s*/, '')
}

/**
 * `LinkedDocsListView.vue`, `viewLinkedDoc`: where a linked document opens, in a new tab. A
 * notification opens in Frappe's desk there, which this app does not have, so it has none.
 */
export function linkedDocPath(doctype: string, name: string): string | null {
  const id = encodeURIComponent(name)
  switch (doctype) {
    case 'CRM Lead':
      return `/leads/${id}`
    case 'CRM Deal':
      return `/deals/${id}`
    case 'Contact':
      return `/contacts/${id}`
    case 'CRM Organization':
      return `/organizations/${id}`
    case 'CRM Call Log':
      return `/call-logs/view?open=${id}`
    case 'CRM Task':
      return `/tasks/view?open=${id}`
    case 'FCRM Note':
      return `/notes/view?open=${id}`
    default:
      return null
  }
}

/**
 * `DeleteLinkedDocModal.vue`'s `unlinkLinkedDoc`: what `remove_linked_doc_reference` is sent.
 * The record the documents link to goes in the route (`doctype`, `docname`); the documents to
 * unlink or delete go in `items`; a contact's links also drop it from its deals.
 */
export function unlinkInputs(
  doctype: string,
  docname: string,
  linked: { reference_doctype: string; reference_docname: string }[],
  remove: boolean,
) {
  return {
    doctype,
    docname,
    items: linked.map((doc) => ({ doctype: doc.reference_doctype, docname: doc.reference_docname })),
    remove_contact: doctype === 'Contact',
    delete: remove,
  }
}
