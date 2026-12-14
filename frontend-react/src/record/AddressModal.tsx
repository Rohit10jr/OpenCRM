import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { callGet, errorMessages } from '@/api/client'
import { useDoc, useDocMutations } from '@/api/hooks'
import { Button } from '@/components/ui/button'
import { ErrorMessage } from '@/components/ui/input'
import { Dialog, DialogContent } from '@/components/ui/primitives'
import { FieldLayoutForm } from './FieldLayoutForm'
import { doctypeModalError } from './quickModals'
import type { PanelSection } from './types'

type LayoutTab = { name: string; sections: PanelSection[] }

/**
 * `DoctypeModal.vue` opened on an Address (`showAddressModal` in `Contact.vue`,
 * `Organization.vue`, `ContactModal.vue` and `OrganizationModal.vue`): the Address Quick Entry
 * layout; with a name, `Edit Address` on that address and Update, which saves what changed;
 * without, `Create Address` and Create, which answers the new address's name. A refusal is shown
 * under the form as `DoctypeModal.vue` words it.
 */
export function AddressModal({
  open,
  onOpenChange,
  name,
  onCreated,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The address to edit; null to create one. */
  name: string | null
  onCreated?: (name: string) => void
}) {
  const [draft, setDraft] = useState<Record<string, unknown>>({})
  const [changed, setChanged] = useState<Record<string, unknown>>({})
  const [error, setError] = useState<string | null>(null)
  const [seededFor, setSeededFor] = useState<string | null | undefined>(undefined)
  const { create, update } = useDocMutations('Address')
  const address = useDoc('Address', name ?? '', { enabled: open && Boolean(name), retry: false })
  const editing = Boolean(name)

  const layout = useQuery({
    queryKey: ['quick-entry', 'Address'],
    queryFn: () =>
      callGet<LayoutTab[]>('crm.fcrm.doctype.crm_fields_layout.crm_fields_layout.get_fields_layout', {
        doctype: 'Address',
        type: 'Quick Entry',
      }),
    enabled: open,
    staleTime: Infinity,
  })

  // Seeded once per opening: from the address being edited once it has loaded, else empty.
  const seedKey = open ? (name ?? '') : undefined
  const ready = !editing || Boolean(address.data)
  if (seedKey !== seededFor && (seedKey === undefined || ready)) {
    setSeededFor(seedKey)
    setDraft(editing && address.data ? { ...(address.data as Record<string, unknown>) } : {})
    setChanged({})
    setError(null)
  }

  const sections = (layout.data ?? [])
    .flatMap((tab) => tab.sections ?? [])
    .filter((section) => !(section as { hidden?: boolean }).hidden)
    .map((section) => ({ ...section, columns: section.columns ?? [] }))

  function submit(event: React.FormEvent) {
    event.preventDefault()
    setError(null)
    if (editing && name) {
      if (!Object.keys(changed).length) return onOpenChange(false)
      update.mutate(
        { name, changes: changed },
        {
          onSuccess: () => {
            toast.success('Document updated successfully')
            onOpenChange(false)
          },
          onError: (failure) => {
            const messages = errorMessages(failure)
            messages.forEach((message) => toast.error(message))
            setError(messages[0] || 'Could not update document')
          },
        },
      )
      return
    }
    create.mutate(draft, {
      onSuccess: (created) => {
        onOpenChange(false)
        const createdName = (created as { name?: string })?.name
        if (createdName) onCreated?.(createdName)
      },
      onError: (failure) => setError(doctypeModalError(failure)),
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={editing ? 'Edit Address' : 'Create Address'} className="max-w-3xl" data-testid="address-modal">
        <form className="flex flex-col gap-4" onSubmit={submit}>
          <div className="max-h-[60vh] overflow-y-auto pr-1">
            {layout.isPending || !ready ? (
              <p className="text-base text-ink-gray-4">Loading…</p>
            ) : (
              <FieldLayoutForm
                sections={sections}
                doc={draft}
                onChange={(fieldname, value) => {
                  setDraft((current) => ({ ...current, [fieldname]: value }))
                  setChanged((current) => ({ ...current, [fieldname]: value }))
                }}
              />
            )}
          </div>
          <ErrorMessage message={error} />
          <div className="flex flex-row-reverse gap-2">
            <Button type="submit" variant="solid" loading={create.isPending || update.isPending}>
              {editing ? 'Update' : 'Create'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
