import { errorMessage, errorMessages } from '@/api/client'
import type { PanelField } from './types'
import type { CreateBehaviour } from './CreateModal'

/**
 * The create modals of the lists other than leads and deals, as Vue's do them. Each rule is
 * the Vue modal's, its messages verbatim.
 */

/**
 * `DoctypeModal.vue`, which Tasks, Notes and Call Logs open (`useDoctypeModal`): the Quick
 * Entry layout, `Create <title>`, no client check, the record type's own create route; the
 * refusal under the form, a missing mandatory field as "Mandatory field error: <fields>".
 */
export function doctypeModal(title: string, defaults: Record<string, unknown> = {}): CreateBehaviour {
  return {
    heading: `Create ${title}`,
    initial: () => ({ ...defaults }),
    inlineErrors: true,
    errorText: doctypeModalError,
  }
}

/** `DoctypeModal.vue`'s `onError`. */
export function doctypeModalError(error: unknown): string {
  const body = (error as { response?: { data?: { exc_type?: string } } })?.response?.data
  const messages = errorMessages(error)
  if (body?.exc_type === 'MandatoryError') {
    const fields = messages.map((message) => message.split(': ').pop()?.trim()).join(', ')
    return `Mandatory field error: ${fields}`
  }
  return messages[0] || 'Could not create document'
}

/** `DoctypeModal.vue`'s `update` `onError`: the first message, or its own sentence. */
export function doctypeModalUpdateError(error: unknown): string {
  return errorMessages(error)[0] || 'Could not update document'
}

/**
 * The fields an edit changed, compared with the document as it was read. Vue's `save` sends
 * the whole document; the record's route takes the changed fields alone (`PATCH`).
 */
export function changedFields(
  loaded: Record<string, unknown>,
  draft: Record<string, unknown>,
): Record<string, unknown> {
  const changes: Record<string, unknown> = {}
  for (const [field, value] of Object.entries(draft)) {
    if (JSON.stringify(value ?? null) !== JSON.stringify(loaded[field] ?? null)) changes[field] = value
  }
  return changes
}

/** `Tasks.vue` `createTask`: a new task starts in Backlog, at Low priority. */
export const TASK_DEFAULTS = { status: 'Backlog', priority: 'Low' }

/**
 * `ContactModal.vue`: `New Contact`; First Name is mandatory; the email and the mobile number
 * typed in the form become the contact's primary rows.
 */
export const contactModal: CreateBehaviour = {
  heading: 'New Contact',
  initial: () => ({}),
  mapField: (field) => {
    const out: PanelField & { reqd?: number } = { ...field }
    if (field.fieldname === 'email_id' || field.fieldname === 'mobile_no') out.read_only = false
    if (field.fieldname === 'first_name') out.reqd = 1
    return out
  },
  validate: validateContact,
  prepare: prepareContact,
  inlineErrors: true,
  // `insertContact`'s `onError`: the first message.
  errorText: (error) => errorMessages(error)[0] ?? errorMessage(error),
  addressActions: true,
}

/** `validateRequiredFields`: the mandatory fields left empty, then the email and the mobile. */
export function validateContact(doc: Record<string, unknown>, fields: PanelField[]): string | null {
  const missing = fields
    .filter((field) => (field as PanelField & { reqd?: number }).reqd && !doc[field.fieldname])
    .map((field) => field.label)
  if (missing.length) return `${missing.join(', ')} is required`
  if (doc.email_id && !String(doc.email_id).includes('@')) return 'Invalid Email Address'
  if (doc.mobile_no && Number.isNaN(Number(String(doc.mobile_no).replace(/[-+() ]/g, '')))) {
    return 'Mobile number should be a number'
  }
  return null
}

/** `createContact`: `email_id` and `mobile_no` go as the primary email and mobile rows. */
export function prepareContact(doc: Record<string, unknown>): Record<string, unknown> {
  const out = { ...doc }
  if (out.email_id) {
    out.email_ids = [{ email_id: out.email_id, is_primary: 1 }]
    delete out.email_id
  }
  if (out.mobile_no) {
    out.phone_nos = [{ phone: out.mobile_no, is_primary_mobile_no: 1 }]
    delete out.mobile_no
  }
  return out
}

/** `OrganizationModal.vue`: `New Organization`, 1-10 employees to start with. */
export const organizationModal: CreateBehaviour = {
  heading: 'New Organization',
  initial: () => ({ no_of_employees: '1-10' }),
  inlineErrors: true,
  errorText: (error) => errorMessages(error)[0] ?? errorMessage(error),
  addressActions: true,
}

/**
 * `CreateDocumentModal.vue`, which a Link's Create New opens through `createDocument` (the Lost
 * Reason dialog's): `New <type>` without its CRM prefix, the Quick Entry layout, the typed text
 * in `initial`, the backend's first message under the form.
 */
export function createDocumentModal(doctype: string, initial: Record<string, unknown>): CreateBehaviour {
  return {
    heading: `New ${doctype.replace(/^(CRM |FCRM )/, '')}`,
    initial: () => ({ ...initial }),
    inlineErrors: true,
    errorText: (error) => errorMessages(error)[0] ?? errorMessage(error),
  }
}
