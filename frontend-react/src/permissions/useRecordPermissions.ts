import { useQuery } from '@tanstack/react-query'
import { callGet } from '@/api/client'
import { keys } from '@/api/queryKeys'
import { readPermissions, type DocPermissionsAnswer, type RecordPermissions } from './recordPermissions'

/**
 * `<resource>/<name>/permissions/` for one record (`frappe.client.get_doc_permissions` in the
 * route table), as `RecordPermissions`. `enabled` lets a screen wait until the record itself
 * has loaded, as `useDocument` does: a record the user may not open answers its own refusal,
 * and asking the permissions route then would only repeat it.
 */
export function useRecordPermissions(
  doctype: string,
  name: string,
  { enabled = true }: { enabled?: boolean } = {},
): RecordPermissions {
  const query = useQuery({
    queryKey: keys.permissions(doctype, name),
    queryFn: () =>
      callGet<DocPermissionsAnswer>('frappe.client.get_doc_permissions', { doctype, docname: name }),
    enabled: Boolean(doctype && name) && enabled,
  })
  return readPermissions(query.status, query.data, query.error)
}
