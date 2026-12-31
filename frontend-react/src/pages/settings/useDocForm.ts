import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { errorMessage } from '@/api/client'
import { keys } from '@/api/queryKeys'
import { getDoc, updateDoc } from '@/api/resource'
import { changedFields } from './crmSettings'
import { useUnsavedEdits } from './unsavedEdits'

/**
 * frappe-ui's `createDocumentResource` as the account and System Settings screens use it: a
 * copy the screen changes (`draft`), dirty while it differs from the saved document (Vue
 * compares `doc` with `originalDoc`), and a save that sends only the changed fields in one
 * PATCH (`getChangedFields`). A save's answer replaces both.
 *
 * Read again whenever a screen opens. Shares the cache key of `useDoc`, so the composer's
 * send-from list and the like see a save at once.
 */
export function useDocForm<T extends Record<string, unknown>>(doctype: string, name: string | undefined) {
  const queryClient = useQueryClient()
  const queryKey = keys.doc.one(doctype, name ?? '')
  const query = useQuery({
    queryKey,
    queryFn: () => getDoc<T>(doctype, name as string),
    enabled: Boolean(name),
    staleTime: 0,
  })
  const [draft, setDraft] = useState<T | null>(null)

  useEffect(() => {
    if (query.data) setDraft(structuredClone(query.data))
  }, [query.data])

  const changes = useMemo(() => changedFields<T>(draft, query.data), [draft, query.data])
  const isDirty = Object.keys(changes).length > 0
  useUnsavedEdits(isDirty)

  const save = useMutation({
    mutationFn: (fields: Partial<T>) => updateDoc<T>(doctype, name as string, fields),
    onSuccess: (saved) => queryClient.setQueryData(queryKey, saved),
  })

  return {
    saved: query.data,
    draft,
    loadError: query.isError ? errorMessage(query.error, `Could not load ${doctype}`) : '',
    change: (fields: Partial<T>) => setDraft((current) => (current ? { ...current, ...fields } : current)),
    reset: () => setDraft(query.data ? structuredClone(query.data) : null),
    changes,
    isDirty,
    save,
  }
}
