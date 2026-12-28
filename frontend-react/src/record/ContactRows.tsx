import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { call, errorMessage } from '@/api/client'
import { CONTACT_ROWS, contactRowError, contactRowOptions, type ContactRowKind } from './contactFields'
import { PrimaryDropdown } from './PrimaryDropdown'
import { refreshLists } from './recordCache'
import type { PanelField } from './types'

/** Vue's `frappe.client.set_value` and `frappe.client.delete` on a `Contact Email` or `Contact Phone` row. */
const ROW_ROUTES = {
  email: { edit: 'frappe.client.set_value/Contact Email', remove: 'frappe.client.delete/Contact Email' },
  phone: { edit: 'frappe.client.set_value/Contact Phone', remove: 'frappe.client.delete/Contact Phone' },
} as const

/**
 * A contact's emails or phone numbers in the side panel (`useContactFields.ts`): a row made
 * primary through `set-as-primary/`, a new one through `create-new-email-or-phone/`, a row edited
 * or deleted through the contact's `email-ids/<row>/` or `phone-nos/<row>/`; after each the
 * contact is read again and the message shown. A refusal is shown as the backend words it.
 */
export function ContactRows({
  kind,
  field,
  contact,
  doc,
  reload,
}: {
  kind: ContactRowKind
  field: PanelField & { itemPlaceholder?: string }
  contact: string
  doc: Record<string, unknown>
  reload: () => Promise<unknown>
}) {
  const spec = CONTACT_ROWS[kind]
  const rowRoutes = ROW_ROUTES[kind]
  const queryClient = useQueryClient()

  async function reloadWithToast(message: string) {
    // The contacts list shows the primary email and phone.
    refreshLists(queryClient, 'Contact')
    await reload()
    toast.success(message)
  }

  async function attempt<T>(request: () => Promise<T>): Promise<T | undefined> {
    try {
      return await request()
    } catch (error) {
      toast.error(errorMessage(error))
      return undefined
    }
  }

  return (
    <PrimaryDropdown
      testId={`contact-${kind}`}
      value={String(doc[field.fieldname] ?? '')}
      placeholder={field.placeholder}
      itemPlaceholder={field.itemPlaceholder}
      label={field.label}
      options={contactRowOptions(doc, kind)}
      validate={(value) => contactRowError(kind, value)}
      onSelect={async (option) => {
        const updated = await attempt(() =>
          call<boolean>('crm.api.contact.set_as_primary', { contact, field: spec.primaryField, value: option.value }),
        )
        if (updated) await reloadWithToast(spec.primary)
      }}
      onCreate={async (value) => {
        const created = await attempt(() =>
          call<boolean>('crm.api.contact.create_new', { contact, field: spec.createField, value }),
        )
        if (created) await reloadWithToast(spec.added)
        return Boolean(created)
      }}
      onSave={async (option, value) => {
        const updated = await attempt(() =>
          call(rowRoutes.edit, { contact, name: option.name, fieldname: spec.column, value }),
        )
        if (updated) await reloadWithToast(spec.updated)
        return Boolean(updated)
      }}
      onDelete={async (option) => {
        const deleted = await attempt(async () => {
          await call(rowRoutes.remove, { contact, name: option.name })
          return true
        })
        if (deleted) await reloadWithToast(spec.removed)
      }}
    />
  )
}
