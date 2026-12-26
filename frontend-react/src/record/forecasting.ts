/**
 * The probability that follows a deal's status, built in (PLAN.md section 6: React runs no
 * stored form scripts). It is what the shipped "Forecasting Script"
 * (`backend_v2/configuration/data/default_rows.json`, `forecasting_script`) does on a deal:
 * when the status changes, the status's `probability` is read (`frappe.client.get_value` on
 * `CRM Deal Status`) and set on the deal, and saved with the status. The script does nothing
 * else (no expected closure date, no deal value) and reads no setting; backend_v2 ships it
 * enabled whatever `enable_forecasting` says, so the probability follows the status with
 * forecasting on or off. A lead has no such script.
 */
export async function withStatusProbability(
  doctype: string,
  patch: Record<string, unknown>,
  probabilityOf: (status: string) => Promise<unknown>,
): Promise<Record<string, unknown>> {
  if (doctype !== 'CRM Deal' || !Object.hasOwn(patch, 'status') || !patch.status) return patch
  const probability = await probabilityOf(String(patch.status))
  // The script sets whatever came back; a status with no probability leaves the field out of
  // the save, as `undefined` drops out of frappe-ui's changed fields.
  return probability === undefined || probability === null ? patch : { ...patch, probability }
}
