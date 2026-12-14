import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { callGet, errorMessage } from '@/api/client'
import { useDocMutations } from '@/api/hooks'
import { Button } from '@/components/ui/button'
import { ErrorMessage } from '@/components/ui/input'
import { Dialog, DialogContent } from '@/components/ui/primitives'
import { FieldInput } from './FieldInput'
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
 * **One divergence from Vue, deliberate and worth knowing.** `DealModal.vue:184` posts to
 * `crm.fcrm.doctype.crm_deal.crm_deal.create_deal`, which **this backend does not serve** —
 * it is in `test_phase3_endpoints.py`'s out-of-scope list, and `conversion.py`'s
 * `create_deal` is the lead-conversion helper, a different thing. So this posts to
 * the record type's own collection route (`createDoc`), which does serve it. What is lost is
 * whatever that controller method did beyond an insert; nothing in the port depends on it
 * today, and it is in the run report.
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
  /** The first problem with the draft, shown before anything is sent; `null` sends it. */
  validate?: (doc: Record<string, unknown>) => string | null
  /** The record as sent. */
  prepare?: (doc: Record<string, unknown>) => Record<string, unknown>
  /** A field as the form draws it (the lead's status becomes a Select of the statuses). */
  mapField?: (field: PanelField) => PanelField
  /** Errors under the form, as Vue's `ErrorMessage`, rather than as a toast; no Cancel. */
  inlineErrors?: boolean
}

export function CreateModal({
  doctype,
  title,
  open,
  onOpenChange,
  onCreated,
  defaults,
  editName,
  behaviour,
}: {
  doctype: string
  title: string
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreated?: (name: string) => void
  /**
   * Fields the form starts with. Used to link a new task or note to the record it is being
   * created from — `reference_doctype` and `reference_docname` are not on the Quick Entry
   * layout, and should not be: they are context, not something to type.
   */
  defaults?: Record<string, unknown>
  /** When set, the form edits that document instead of creating one. */
  editName?: string
  behaviour?: CreateBehaviour
}) {
  const [draft, setDraft] = useState<Record<string, unknown>>(defaults ?? {})
  const [error, setError] = useState<string | null>(null)
  const { create, update } = useDocMutations(doctype)
  const editing = Boolean(editName)

  // Re-seed whenever the dialog opens, not on mount: the same modal instance is reused for
  // "new" and for each row you edit, so a draft left over from last time would show up as
  // someone else's task.
  const [seeded, setSeeded] = useState(false)
  if (open && !seeded) {
    setSeeded(true)
    setDraft(behaviour?.initial ? behaviour.initial() : (defaults ?? {}))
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
    .filter((section) => !(section as { hidden?: boolean }).hidden)

  function submit(event: React.FormEvent) {
    event.preventDefault()

    if (editName) {
      update.mutate(
        { name: editName, changes: draft },
        {
          onSuccess: () => {
            toast.success(`${title} saved`)
            onOpenChange(false)
            onCreated?.(editName)
          },
          onError: (error) => toast.error(errorMessage(error, `Could not save the ${title}`)),
        },
      )
      return
    }

    setError(null)
    const problem = behaviour?.validate?.(draft) ?? null
    if (problem) {
      setError(problem)
      return
    }
    create.mutate(behaviour?.prepare ? behaviour.prepare(draft) : draft, {
      onSuccess: (created) => {
        const name = String((created as { name?: string })?.name ?? '')
        if (!behaviour?.inlineErrors) toast.success(`${title} created`)
        setDraft({})
        onOpenChange(false)
        if (name) onCreated?.(name)
      },
      onError: (failure) =>
        behaviour?.inlineErrors
          ? setError(errorMessage(failure))
          : toast.error(errorMessage(failure, `Could not create the ${title}`)),
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={editing ? `Edit ${title}` : (behaviour?.heading ?? `New ${title}`)}
        className="max-w-3xl"
      >
        <form className="flex flex-col gap-4" onSubmit={submit}>
          <div className="max-h-[60vh] overflow-y-auto pr-1">
            {layout.isPending ? (
              <p className="text-base text-ink-gray-4">Loading…</p>
            ) : (
              sections.map((section) => (
                <fieldset key={section.name} className="mb-4">
                  {section.label ? (
                    <legend className="mb-2 text-sm font-medium text-ink-gray-6">
                      {section.label}
                    </legend>
                  ) : null}
                  {/* `FieldLayout.vue`: a section's columns side by side, each field's
                      label above its input. */}
                  <div
                    className="grid gap-4"
                    style={{
                      gridTemplateColumns: `repeat(${Math.max(1, section.columns?.length ?? 1)}, minmax(0, 1fr))`,
                    }}
                  >
                    {(section.columns ?? []).map((column) => (
                      <div key={column.name} className="flex flex-col gap-4">
                        {column.fields
                          .map((field: PanelField) => behaviour?.mapField?.(field) ?? field)
                          .map((field: PanelField) => (
                            <div key={field.fieldname} className="flex flex-col gap-1.5" data-field={field.fieldname}>
                              <label className="truncate text-sm text-ink-gray-5">
                                {field.label}
                                {/* `FieldLayout`'s mark on a mandatory field. */}
                                {(field as PanelField & { reqd?: number }).reqd ? (
                                  <span className="text-red-500"> *</span>
                                ) : null}
                              </label>
                              <div className="min-w-0 rounded border border-outline-gray-2">
                                <FieldInput
                                  field={field}
                                  value={draft[field.fieldname]}
                                  onCommit={(value) =>
                                    setDraft((current) => ({
                                      ...current,
                                      [field.fieldname]: value,
                                    }))
                                  }
                                />
                              </div>
                            </div>
                          ))}
                      </div>
                    ))}
                  </div>
                </fieldset>
              ))
            )}
          </div>

          <ErrorMessage message={error} />

          <div className="flex justify-end gap-2">
            {behaviour?.inlineErrors ? null : (
              <Button type="button" variant="subtle" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
            )}
            <Button
              type="submit"
              variant="solid"
              loading={create.isPending || update.isPending}
            >
              {editing ? 'Save' : 'Create'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
