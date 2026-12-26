import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { callGet, errorMessage } from '@/api/client'
import { getDoc } from '@/api/resource'
import { useDocMutations } from '@/api/hooks'
import { Button } from '@/components/ui/button'
import { ErrorMessage } from '@/components/ui/input'
import { keys } from '@/api/queryKeys'
import { Dialog, DialogContent } from '@/components/ui/primitives'
import { AddressModal } from './AddressModal'
import { evaluateDependsOn } from './dependsOn'
import { FieldLayoutForm } from './FieldLayoutForm'
import { changedFields, doctypeModalUpdateError } from './quickModals'
import type { PanelField, PanelSection } from './types'

/**
 * Create a record, from the doctype's Quick Entry layout.
 *
 * The same shape as the side panel and driven by the same metadata endpoint —
 * `get_fields_layout(doctype, 'Quick Entry')` returns tabs → sections → columns → expanded
 * field objects (`fields_layout.py:112`), and falls back to a sensible default when no
 * layout is stored. So this knows nothing about deals or leads either, and `FieldInput`
 * does the per-fieldtype work it already does for the panel.
 *
 * What each record type's Vue modal adds around the form (its checks, messages, defaults,
 * the route it posts to) comes in as a `CreateBehaviour` (`leadModal.ts`, `dealModal.ts`,
 * `quickModals.ts`). A Deal is created through `deals/create-with-contact/`, as
 * `DealModal.vue` posts to `create_deal`.
 */

type LayoutTab = { name: string; sections: PanelSection[] }

/**
 * What one record type's Vue modal does around the shared form (`LeadModal.vue` for leads).
 * Without it the form behaves as before: no checks, errors as a toast, Cancel and Create.
 */
export type CreateBehaviour = {
  /** The dialog's title, e.g. `Create Lead`. */
  heading?: string
  /** The draft a new record starts with, computed when the dialog opens. */
  initial?: () => Record<string, unknown>
  /**
   * The first problem with the draft, shown before anything is sent; `null` sends it. `fields`
   * are the form's fields as drawn (after `mapField`), for a check on the mandatory ones.
   */
  validate?: (doc: Record<string, unknown>, fields: PanelField[]) => string | null
  /** The record as sent. */
  prepare?: (doc: Record<string, unknown>) => Record<string, unknown>
  /** A field as the form draws it (the lead's status becomes a Select of the statuses). */
  mapField?: (field: PanelField) => PanelField
  /** A section as the form draws it: the Deal's switches show and hide sections. */
  mapSection?: (section: PanelSection) => PanelSection
  /** What the form shows above its fields (the Deal's "Choose Existing" switches). */
  top?: React.ReactNode
  /** Sends the record and answers its name; by default the record type's own create route. */
  submit?: (doc: Record<string, unknown>) => Promise<string>
  /** The words a refusal is shown in; by default the backend's first message. */
  errorText?: (error: unknown) => string
  /** Errors under the form, as Vue's `ErrorMessage`, rather than as a toast; no Cancel. */
  inlineErrors?: boolean
  /**
   * The Address field's Create New and Edit open the Address form (`ContactModal.vue`'s and
   * `OrganizationModal.vue`'s `showAddressModal`); a new address becomes the field's value.
   */
  addressActions?: boolean
}

export function CreateModal({
  doctype,
  title,
  open,
  onOpenChange,
  onCreated,
  onInserted,
  onUpdated,
  defaults,
  editName,
  behaviour,
}: {
  doctype: string
  title: string
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreated?: (name: string) => void
  /** `afterInsert`: the record as the backend answered it. */
  onInserted?: (doc: Record<string, unknown>) => void
  /** `afterUpdate`: the edited record as the backend answered it. */
  onUpdated?: (doc: Record<string, unknown>) => void
  /**
   * Fields the form starts with. Used to link a new task or note to the record it is being
   * created from — `reference_doctype` and `reference_docname` are not on the Quick Entry
   * layout, and should not be: they are context, not something to type.
   */
  defaults?: Record<string, unknown>
  /**
   * When set, the form edits that document instead of creating one (`DoctypeModal.vue` with a
   * `docname`): the document is read when the dialog opens, `Edit <title>` and Update, the
   * changed fields saved, a refusal under the form.
   */
  editName?: string
  behaviour?: CreateBehaviour
}) {
  const [draft, setDraft] = useState<Record<string, unknown>>(defaults ?? {})
  const [error, setError] = useState<string | null>(null)
  /** The Address form: closed (undefined), creating (null) or editing an address. */
  const [address, setAddress] = useState<string | null | undefined>(undefined)
  const { create, update } = useDocMutations(doctype)
  const queryClient = useQueryClient()
  const custom = useMutation({
    mutationFn: (doc: Record<string, unknown>) => (behaviour?.submit as (doc: Record<string, unknown>) => Promise<string>)(doc),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: keys.list.doctype(doctype) })
      queryClient.invalidateQueries({ queryKey: keys.doc.all })
    },
  })
  const editing = Boolean(editName)

  /** The document an edit starts from, read afresh each time the dialog opens. */
  const loaded = useQuery({
    queryKey: ['doctype-modal', doctype, editName ?? ''],
    queryFn: () => getDoc<Record<string, unknown>>(doctype, editName as string),
    enabled: open && editing,
    gcTime: 0,
    retry: false,
  })

  // Re-seed whenever the dialog opens, not on mount: the same modal instance is reused for
  // "new" and for each row you edit, so a draft left over from last time would show up as
  // someone else's task. An edit is seeded once its document has been read.
  const [seeded, setSeeded] = useState(false)
  if (open && !seeded && (!editing || (loaded.data && !loaded.isFetching))) {
    setSeeded(true)
    setDraft(editing ? { ...(loaded.data as Record<string, unknown>) } : behaviour?.initial ? behaviour.initial() : (defaults ?? {}))
    setError(null)
  }
  if (!open && seeded) setSeeded(false)

  const layout = useQuery({
    queryKey: ['quick-entry', doctype],
    queryFn: () =>
      callGet<LayoutTab[]>(
        'crm.fcrm.doctype.crm_fields_layout.crm_fields_layout.get_fields_layout',
        { doctype, type: 'Quick Entry' },
      ),
    enabled: open,
    staleTime: Infinity,
  })

  // A hidden section in the Quick Entry layout is one the Vue modal reveals through a
  // link-picker it has and this does not; showing its raw fields would be worse than the
  // gap, so they stay hidden here too.
  const sections = (layout.data ?? [])
    .flatMap((tab) => tab.sections ?? [])
    .map((section) => behaviour?.mapSection?.(section) ?? section)
    .filter((section) => !(section as { hidden?: boolean }).hidden)
    .map((section) => ({
      ...section,
      columns: (section.columns ?? []).map((column) => ({
        ...column,
        // `Field.vue`: a field whose `depends_on` is false is not drawn (`dependsOn.ts`).
        fields: column.fields
          .map((field: PanelField) => behaviour?.mapField?.(field) ?? field)
          .filter((field) => evaluateDependsOn((field as PanelField & { depends_on?: string }).depends_on, draft)),
      })),
    }))
  const shownFields = sections.flatMap((section) => section.columns.flatMap((column) => column.fields))

  function submit(event: React.FormEvent) {
    event.preventDefault()

    if (editName) {
      if (!seeded) return
      setError(null)
      update.mutate(
        { name: editName, changes: changedFields(loaded.data ?? {}, draft) },
        {
          onSuccess: (saved) => {
            onOpenChange(false)
            onUpdated?.((saved as Record<string, unknown> | undefined) ?? { ...draft })
          },
          onError: (failure) => setError(doctypeModalUpdateError(failure)),
        },
      )
      return
    }

    setError(null)
    const problem = behaviour?.validate?.(draft, shownFields) ?? null
    if (problem) {
      setError(problem)
      return
    }
    const doc = behaviour?.prepare ? behaviour.prepare(draft) : draft
    const callbacks = {
      onSuccess: (name: string, created?: Record<string, unknown>) => {
        if (!behaviour?.inlineErrors) toast.success(`${title} created`)
        setDraft({})
        onOpenChange(false)
        if (name) onCreated?.(name)
        if (name) onInserted?.(created ?? { ...doc, name })
      },
      onError: (failure: unknown) =>
        behaviour?.inlineErrors
          ? setError(behaviour.errorText ? behaviour.errorText(failure) : errorMessage(failure))
          : toast.error(errorMessage(failure, `Could not create the ${title}`)),
    }
    if (behaviour?.submit) {
      custom.mutate(doc, { onSuccess: (name) => callbacks.onSuccess(String(name ?? '')), onError: callbacks.onError })
      return
    }
    create.mutate(doc, {
      onSuccess: (created) =>
        callbacks.onSuccess(String((created as { name?: string })?.name ?? ''), created as Record<string, unknown>),
      onError: callbacks.onError,
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={editing ? `Edit ${title}` : (behaviour?.heading ?? `New ${title}`)}
        className="max-w-3xl"
      >
        <form className="flex flex-col gap-4" onSubmit={submit}>
          {behaviour?.top}
          <div className="max-h-[60vh] overflow-y-auto pr-1">
            {editing && loaded.error ? (
              <ErrorMessage message={errorMessage(loaded.error)} />
            ) : layout.isPending || (editing && !seeded) ? (
              <p className="text-base text-ink-gray-4">Loading…</p>
            ) : (
              <FieldLayoutForm
                sections={sections}
                linkActions={
                  behaviour?.addressActions
                    ? {
                        address: {
                          create: (_text, close) => {
                            setAddress(null)
                            close()
                          },
                          edit: (value) => setAddress(value),
                        },
                      }
                    : undefined
                }
                doc={draft}
                onChange={(fieldname, value) =>
                  setDraft((current) => ({ ...current, [fieldname]: value }))
                }
              />
            )}
          </div>

          <ErrorMessage message={error} />

          <div className="flex justify-end gap-2">
            {behaviour?.inlineErrors || editing ? null : (
              <Button type="button" variant="subtle" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
            )}
            <Button
              type="submit"
              variant="solid"
              loading={create.isPending || update.isPending || custom.isPending}
              // An edit saves only a document that was read: one that could not be is not offered.
              disabled={editing && !seeded}
            >
              {editing ? 'Update' : 'Create'}
            </Button>
          </div>
        </form>
        {/* Inside the dialog, so it stacks over it, and outside the form, so its submit is its own. */}
        {behaviour?.addressActions ? (
          <AddressModal
            open={address !== undefined}
            onOpenChange={(next) => !next && setAddress(undefined)}
            name={address ?? null}
            onCreated={(created) => setDraft((current) => ({ ...current, address: created }))}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
