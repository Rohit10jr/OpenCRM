import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { errorMessage } from '@/api/client'
import { keys } from '@/api/queryKeys'
import { getDoc, updateDoc } from '@/api/resource'
import { showRefusal } from '@/permissions/showRefusal'
import { changedFields, type CrmSettingsDoc } from './crmSettings'
import { useUnsavedEdits } from './unsavedEdits'

const DOCTYPE = 'FCRM Settings'

/**
 * `stores/settings.js`' `FCRM Settings` document as the settings screens edit it: a copy the
 * screen changes (`draft`), dirty while it differs from the saved one, and a save that sends
 * the changed fields in one PATCH.
 *
 * The same query as the shell's (`useCrmSettings`), so a save shows at once in the sidebar's
 * brand and the user menu, as Vue's `setupBrand` and shared document do. Read again whenever a
 * screen opens, where the shell keeps it for the session.
 */
export function useCrmSettingsForm() {
  const queryClient = useQueryClient()
  const queryKey = keys.doc.one(DOCTYPE, DOCTYPE)
  const query = useQuery({
    queryKey,
    queryFn: () => getDoc<CrmSettingsDoc>(DOCTYPE, DOCTYPE),
    staleTime: 0,
  })
  const [draft, setDraft] = useState<CrmSettingsDoc | null>(null)

  // A new saved document (the first read, a save's answer, a read that found a change)
  // replaces the copy, as Vue's resource replaces its `doc`.
  useEffect(() => {
    if (query.data) setDraft(structuredClone(query.data))
  }, [query.data])

  const changes = useMemo(() => changedFields(draft, query.data), [draft, query.data])
  const isDirty = Object.keys(changes).length > 0
  useUnsavedEdits(isDirty)

  const save = useMutation({
    mutationFn: (fields: Partial<CrmSettingsDoc>) => updateDoc<CrmSettingsDoc>(DOCTYPE, DOCTYPE, fields),
    onSuccess: (saved) => queryClient.setQueryData(queryKey, saved),
    // Vue's save fails without a word; here the backend's own sentence is shown.
    onError: (error) => showRefusal(error, 'Could not save the settings'),
  })

  return {
    saved: query.data,
    draft,
    isPending: query.isPending,
    loadError: query.isError ? errorMessage(query.error, 'Could not load the settings') : '',
    /** Change fields of the copy, unsaved. */
    change: (fields: Partial<CrmSettingsDoc>) =>
      setDraft((current) => (current ? { ...current, ...fields } : current)),
    /** Put the copy back to the saved document. */
    reset: () => setDraft(query.data ? structuredClone(query.data) : null),
    changes,
    isDirty,
    save,
  }
}
