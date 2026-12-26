import { call } from './client'

/**
 * Reading and writing documents: each record type's own routes in `backend_v2`, reached
 * through the generic entries of the route table (`frappe.client.get_list`, `get`,
 * `insert`, `set_value`, `delete`), which turn the record type into its resource:
 *
 *   list    GET    /api/v1/<resource>/
 *   read    GET    /api/v1/<resource>/<name>/     (a settings record: /api/v1/<resource>/)
 *   create  POST   /api/v1/<resource>/
 *   update  PATCH  /api/v1/<resource>/<name>/     (never PUT, which is not served)
 *   delete  DELETE /api/v1/<resource>/<name>/
 *
 * Every answer is `{ "message": ... }` with 200, create included (API_CONTRACT §4), and
 * `call` unwraps it.
 *
 * These are plain async functions, not hooks. Everything that needs caching wraps them
 * in `useQuery`/`useMutation` in `hooks.ts`; keeping the transport separate means a
 * mutation and a prefetch can share one function.
 */

export type DocName = string

export type ListParams = {
  fields?: string[]
  filters?: unknown
  or_filters?: unknown
  order_by?: string
  limit_page_length?: number
  limit_start?: number
}

export function getDoc<T = Record<string, unknown>>(doctype: string, name: DocName): Promise<T> {
  return call<T>('frappe.client.get', { doctype, name })
}

export function getList<T = Record<string, unknown>>(
  doctype: string,
  params: ListParams = {},
): Promise<T[]> {
  return call<T[]>('frappe.client.get_list', { ...params, doctype })
}

export function createDoc<T = Record<string, unknown>>(
  doctype: string,
  doc: Record<string, unknown>,
): Promise<T> {
  return call<T>('frappe.client.insert', { doctype, doc })
}

export function updateDoc<T = Record<string, unknown>>(
  doctype: string,
  name: DocName,
  changes: Record<string, unknown>,
): Promise<T> {
  // `set_value` with an object of fields, as Frappe allows: one PATCH of `changes`.
  return call<T>('frappe.client.set_value', { doctype, name, fieldname: changes })
}

export async function deleteDoc(doctype: string, name: DocName): Promise<void> {
  await call('frappe.client.delete', { doctype, name })
}
