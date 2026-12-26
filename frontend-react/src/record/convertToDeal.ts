import axios from 'axios'
import { errorMessages, type FrappeErrorBody } from '@/api/client'
import type { PanelField } from './types'

/** `ConvertToDealModal.vue`: a deal field filled from a differently named lead field. */
const LEAD_DEAL_FIELD_MAP: Record<string, string> = { deal_owner: 'lead_owner' }
/** The fields the modal never fills from the lead. */
const SKIP_PREFILL = ['organization', 'status']

const hasValue = (value: unknown) => value != null && value !== ''

/**
 * `prefillFields`: a Table field starts empty; any other field of the deal's form takes the
 * lead's value of the same name (`deal_owner` takes `lead_owner`), except organization and
 * status. Vue also matches a custom field by label and type; this port has no custom fields.
 */
export function prefillDeal(fields: PanelField[], lead: Record<string, unknown>): Record<string, unknown> {
  const deal: Record<string, unknown> = {}
  for (const field of fields) {
    if (field.fieldtype === 'Table') {
      deal[field.fieldname] = []
      continue
    }
    if (SKIP_PREFILL.includes(field.fieldname)) continue
    const leadField = LEAD_DEAL_FIELD_MAP[field.fieldname] ?? field.fieldname
    if (!Object.hasOwn(lead, leadField)) continue
    const value = lead[leadField]
    if (hasValue(value)) deal[field.fieldname] = value
  }
  return deal
}

/**
 * The words a refused conversion is shown in (`convertToDeal`'s `catch`): a `MandatoryError`
 * names the fields (each message's text after its last ": "), as it is when it already says
 * "required", else "<fields> is required"; anything else is "Error converting to deal: <first
 * message>".
 */
export function convertErrorText(error: unknown): string {
  const body = axios.isAxiosError(error) ? (error.response?.data as FrappeErrorBody | undefined) : undefined
  const messages = errorMessages(error)
  if (body?.exc_type === 'MandatoryError') {
    const fields = messages.map((message) => message.split(': ').pop()!.trim()).join(', ')
    return fields.toLowerCase().includes('required') ? fields : `${fields} is required`
  }
  return `Error converting to deal: ${messages[0] ?? ''}`
}
