import { callGet } from '@/api/client'

/** The status's probability, as the script reads it. */
export async function dealStatusProbability(status: string): Promise<unknown> {
  const row = await callGet<{ probability?: unknown }>('frappe.client.get_value', {
    doctype: 'CRM Deal Status',
    fieldname: 'probability',
    filters: { name: status },
  })
  return row?.probability
}

/**
 * The Data tab's changes that differ from the record: what its Save sends. A probability is sent
 * with a changed status even when it equals the record's: chosen beside the status, it is not to
 * be replaced by the status's own (`withStatusProbability`).
 */
export function changedFields(changes: Record<string, unknown>, doc: Record<string, unknown>): Record<string, unknown> {
  const differs = (key: string) => JSON.stringify(changes[key]) !== JSON.stringify(doc[key])
  const statusChanged = Object.hasOwn(changes, 'status') && differs('status')
  return Object.fromEntries(
    Object.entries(changes).filter(([key]) => differs(key) || (key === 'probability' && statusChanged)),
  )
}

/**
 * The probability that follows a deal's status, built in (PLAN.md section 6: React runs no
 * stored form scripts). It is what the shipped "Forecasting Script"
 * (`backend_v2/configuration/data/default_rows.json`, `forecasting_script`) does on a deal:
 * when the status changes, the status's `probability` is read (`frappe.client.get_value` on
 * `CRM Deal Status`) and set on the deal, and saved with the status. The script does nothing
 * else (no expected closure date, no deal value) and reads no setting; backend_v2 ships it
 * enabled whatever `enable_forecasting` says, so the probability follows the status with
 * forecasting on or off. A lead has no such script. A patch that carries a probability keeps it:
 * the Data tab, whose Save is a step of its own, sets it when the status is picked.
 */
export async function withStatusProbability(
  doctype: string,
  patch: Record<string, unknown>,
  probabilityOf: (status: string) => Promise<unknown>,
): Promise<Record<string, unknown>> {
  if (doctype !== 'CRM Deal' || !Object.hasOwn(patch, 'status') || !patch.status || Object.hasOwn(patch, 'probability'))
    return patch
  const probability = await probabilityOf(String(patch.status))
  // The script sets whatever came back; a status with no probability leaves the field out of
  // the save, as `undefined` drops out of frappe-ui's changed fields.
  return probability === undefined || probability === null ? patch : { ...patch, probability }
}
