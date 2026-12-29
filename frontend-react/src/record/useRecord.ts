import { useEffect } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { call, callEnvelope, callGet } from '@/api/client'
import { useDoc } from '@/api/hooks'
import { keys } from '@/api/queryKeys'
import { useCrmSettings } from '@/components/layout/useShellData'
import { useRecordPermissions } from '@/permissions/useRecordPermissions'
import { recordEditable } from './recordAccess'
import { loadFailure, missingMandatory, restoreRefusedFields, saveErrorToasts, type MetaField } from './recordState'
import type { ActivitiesPayload, PanelSection } from './types'

/**
 * Everything one record screen reads and writes: `data/document.js`'s `useDocument` (the
 * document, its assignees and permissions, the save with its checks and messages) and the
 * page's side-panel layout and timeline. TanStack Query is the cache, keyed by doctype and
 * name.
 */
/** The two record types that have a timeline (`<resource>/<name>/activities/`). */
const DOCTYPES_WITH_ACTIVITIES = new Set(['CRM Deal', 'CRM Lead'])

type DoctypeMeta = {
  docs?: { name: string; title_field?: string; editable_grid?: number; fields?: MetaField[] }[]
}

/**
 * `getMeta(doctype)` (`stores/meta.js`): `getdoctype` with its child tables' metas
 * (`with_parent`), read once.
 */
export function useDoctypeMeta(doctype: string) {
  return useQuery({
    queryKey: ['doctype_meta', doctype],
    queryFn: () =>
      callEnvelope<DoctypeMeta>('frappe.desk.form.load.getdoctype', { doctype, with_parent: 1 }),
    staleTime: Infinity,
  })
}

export const activitiesKey = keys.record.activities

export function useRecord(doctype: string, name: string) {
  const queryClient = useQueryClient()
  const docKey = keys.doc.one(doctype, name)

  const doc = useDoc(doctype, name, { retry: false })

  // `useDocument`'s `onError`: a missing or refused record is also said in a toast, and so is a
  // failed reload of a record already on the screen, which stays (`loadFailure`).
  useEffect(() => {
    const message = loadFailure(doc.error, doc.data !== undefined).toast
    if (message) toast.error(message)
    // Once per failure: the document changing is not another one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.error])

  /** The doctype's fields (`stores/meta.js`): the title field and the mandatory check. */
  const meta = useDoctypeMeta(doctype)
  const doctypeMeta = meta.data?.docs?.find((row) => row.name === doctype)

  /** The side panel's layout: site-wide configuration, the same for every record of a type. */
  const sections = useQuery({
    queryKey: ['sidepanel', doctype],
    queryFn: () =>
      callGet<PanelSection[]>(
        'crm.fcrm.doctype.crm_fields_layout.crm_fields_layout.get_sidepanel_sections',
        { doctype },
      ),
    staleTime: Infinity,
  })

  const assignees = useQuery({
    queryKey: keys.record.assignees(doctype, name),
    queryFn: () => callGet<string[]>('crm.api.doc.get_assigned_users', { doctype, name }),
    enabled: Boolean(name) && doc.isSuccess,
  })

  /**
   * `frappe.client.get_doc_permissions`: Delete follows `delete`, and every change on the
   * screen follows `write` (`recordAccess.ts`), drawn allowed until the answer says no. Asked
   * with the record, not after it, so a "no" arrives as early as it can. For a record the
   * user may not open it answers the record's own 403 or 404, which only leaves `can` false:
   * the record's refusal is the one shown.
   */
  const permissions = useRecordPermissions(doctype, name)

  const settings = useCrmSettings()
  const newestFirst = settings.data?.crm_timeline_sort_order === 'Newest First'

  const activities = useQuery({
    queryKey: activitiesKey(doctype, name),
    queryFn: () =>
      callGet<ActivitiesPayload>('crm.api.activities.get_activities', { doctype, name }),
    enabled: Boolean(name) && DOCTYPES_WITH_ACTIVITIES.has(doctype) && doc.isSuccess,
  })

  /**
   * `document.save.submit`: the changed fields in one `set_value`, after the mandatory check.
   * The screen shows the new values at once and puts the old ones back if the server refuses,
   * as `createDocumentResource` does: only the refused save's own fields, so a second save
   * already sent keeps its value; the toasts are `useDocument`'s.
   */
  const save = useMutation({
    mutationFn: async (changes: Record<string, unknown>) => {
      const current = (queryClient.getQueryData(docKey) ?? {}) as Record<string, unknown>
      const missing = missingMandatory(doctypeMeta?.fields ?? [], { ...current, ...changes })
      if (missing.length) {
        throw new MandatoryCheck(`Mandatory fields required: ${missing.join(', ')}`)
      }
      return call('frappe.client.set_value', { doctype, name, fieldname: changes })
    },
    onMutate: async (changes) => {
      await queryClient.cancelQueries({ queryKey: docKey })
      const previous = queryClient.getQueryData(docKey)
      queryClient.setQueryData(docKey, (old: Record<string, unknown> | undefined) =>
        old ? { ...old, ...changes } : old,
      )
      return { previous }
    },
    onSuccess: (saved) => {
      if (saved && typeof saved === 'object') queryClient.setQueryData(docKey, saved)
      toast.success('Document updated successfully')
    },
    onError: (error, changes, context) => {
      queryClient.setQueryData(docKey, (current: Record<string, unknown> | undefined) =>
        restoreRefusedFields(current, context?.previous as Record<string, unknown> | undefined, changes),
      )
      if (error instanceof MandatoryCheck) toast.error(error.message)
      else saveErrorToasts(error).forEach((message) => toast.error(message))
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: docKey })
      queryClient.invalidateQueries({ queryKey: keys.list.doctype(doctype) })
      queryClient.invalidateQueries({ queryKey: activitiesKey(doctype, name) })
    },
  })

  const [activityEntries = [], calls = [], notes = [], tasks = [], attachments = []] =
    activities.data ?? []

  return {
    doc: doc.data as Record<string, unknown> | undefined,
    isPending: doc.isPending,
    error: doc.error,
    reload: () => doc.refetch(),
    titleField: doctypeMeta?.title_field,
    sections: sections.data ?? [],
    reloadSections: () => sections.refetch(),
    /** Undefined until read. */
    assignees: assignees.data,
    permissions: permissions.permissions,
    /** Whether the user may change this record: true while the permissions answer is awaited. */
    editable: recordEditable(permissions),
    activities: activityEntries,
    calls,
    notes,
    tasks,
    attachments,
    activitiesPending: activities.isPending && activities.fetchStatus !== 'idle',
    reloadActivities: () => activities.refetch(),
    newestFirst,
    /** Whether this doctype has a timeline at all. */
    hasActivities: DOCTYPES_WITH_ACTIVITIES.has(doctype),
    save,
  }
}

/** `useDocument`'s `checkMandatory` refusing a save before anything is sent. */
class MandatoryCheck extends Error {}
