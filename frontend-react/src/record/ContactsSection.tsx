import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { ArrowUpRight, ChevronRight, CircleCheck, Loader2, Mail, MoreHorizontal, Phone, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { call, callGet } from '@/api/client'
import { keys } from '@/api/queryKeys'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Avatar, Badge, Tooltip } from '@/components/ui/primitives'
import { cn } from '@/lib/utils'
import { showRefusal } from '@/permissions/showRefusal'
import { CreateModal } from './CreateModal'
import { LinkCombobox } from './LinkCombobox'
import { contactModal } from './quickModals'

/**
 * The Deal side panel's `contacts_section`, as `Deal.vue` fills it: the deal's contacts
 * (`deals/<name>/contacts/`), each a collapsible row with its email and mobile, the Primary
 * badge, Remove and Set as Primary Contact, and a link to the contact; the + beside the label
 * adds an existing contact by search, or a new one through New Contact. Every change goes
 * through the deal's own routes and reloads the list.
 */

export type DealContact = {
  name: string
  full_name?: string
  image?: string
  email?: string
  mobile_no?: string
  is_primary?: boolean | number
}

export const dealContactsKey = (dealId: string) => ['deal-contacts', dealId] as const

export function useDealContacts(dealId: string) {
  return useQuery({
    queryKey: dealContactsKey(dealId),
    queryFn: () => callGet<DealContact[]>('crm.fcrm.doctype.crm_deal.api.get_deal_contacts', { name: dealId }),
    enabled: Boolean(dealId),
  })
}

type Change = 'add_contact' | 'remove_contact' | 'set_primary_contact'
const ROUTE = {
  add_contact: 'crm.fcrm.doctype.crm_deal.crm_deal.add_contact',
  remove_contact: 'crm.fcrm.doctype.crm_deal.crm_deal.remove_contact',
  set_primary_contact: 'crm.fcrm.doctype.crm_deal.crm_deal.set_primary_contact',
} as const
const SUCCESS: Record<Change, string> = {
  add_contact: 'Contact Added',
  remove_contact: 'Contact Removed',
  set_primary_contact: 'Primary Contact Set',
}

function useContactChange(dealId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ change, contact }: { change: Change; contact: string }) =>
      call(ROUTE[change], { deal: dealId, contact }),
    onSuccess: (answer, { change, contact }) => {
      if (!answer) return
      toast.success(SUCCESS[change])
      void queryClient.invalidateQueries({ queryKey: dealContactsKey(dealId) })
      void queryClient.invalidateQueries({ queryKey: keys.contactDeals.of(contact) })
      // The deal's email and mobile follow its primary contact (`set_primary_email_mobile_no`).
      void queryClient.invalidateQueries({ queryKey: keys.doc.one('CRM Deal', dealId) })
    },
    onError: (error) => showRefusal(error),
  })
}

/** The + beside the section's label: `Link` to Contact, with Create New opening New Contact. */
export function DealContactsAdd({ dealId, organization }: { dealId: string; organization?: string | null }) {
  const contacts = useDealContacts(dealId)
  const change = useContactChange(dealId)
  const [creating, setCreating] = useState<Record<string, unknown> | null>(null)

  function addContact(contact: string | null) {
    if (!contact) return
    if (contacts.data?.some((row) => row.name === contact)) {
      toast.error('Contact Already Added')
      return
    }
    change.mutate({ change: 'add_contact', contact })
  }

  return (
    <div className="pr-2">
      <LinkCombobox
        doctype="Contact"
        value=""
        onChange={addContact}
        onCreate={(text, close) => {
          setCreating({ first_name: text, company_name: organization ?? undefined })
          close()
        }}
      >
        <Button variant="ghost" className="h-7 px-3" aria-label="Add contact" data-testid="add-deal-contact">
          <Plus className="h-4 w-4" />
        </Button>
      </LinkCombobox>
      <CreateModal
        doctype="Contact"
        title="Contact"
        open={creating !== null}
        onOpenChange={(open) => !open && setCreating(null)}
        behaviour={{ ...contactModal, initial: () => ({ ...(creating ?? {}) }) }}
        onCreated={(name) => addContact(name)}
      />
    </div>
  )
}

/** `editable`: the deal may be changed (`recordAccess.ts`); otherwise no Remove or Set as Primary Contact. */
export function DealContactsList({ dealId, editable = true }: { dealId: string; editable?: boolean }) {
  const contacts = useDealContacts(dealId)
  const rows = contacts.data ?? []

  if (contacts.isPending) {
    return (
      <div className="flex min-h-20 flex-1 items-center justify-center gap-3 text-base text-ink-gray-4">
        <Loader2 className="h-4 w-4 animate-spin" />
        <span>Loading...</span>
      </div>
    )
  }
  if (!rows.length) {
    return (
      <div className="flex h-20 items-center justify-center text-base text-ink-gray-5" data-testid="deal-contacts-empty">
        No Contacts Added
      </div>
    )
  }
  return (
    <div data-testid="deal-contacts">
      {rows.map((contact, index) => (
        <div key={contact.name}>
          <div className={cn('px-2 pb-2.5', index === 0 ? 'pt-5' : 'pt-2.5')}>
            <ContactRow dealId={dealId} contact={contact} editable={editable} />
          </div>
          {index !== rows.length - 1 ? <div className="mx-2 h-px border-t border-outline-gray-2" /> : null}
        </div>
      ))}
    </div>
  )
}

function ContactRow({ dealId, contact, editable }: { dealId: string; contact: DealContact; editable: boolean }) {
  const [opened, setOpened] = useState(false)
  const navigate = useNavigate()
  const change = useContactChange(dealId)
  const label = contact.full_name || contact.name

  return (
    <div data-deal-contact={contact.name}>
      <div className="flex cursor-pointer items-center justify-between gap-2 pr-1 text-base leading-5 text-ink-gray-7">
        <div className="flex h-7 items-center gap-2 truncate" onClick={() => setOpened((open) => !open)}>
          <Avatar label={label} image={contact.image} size="md" />
          <div className="truncate">{label}</div>
          {contact.is_primary ? (
            <Badge className="ml-2 border border-green-300 bg-transparent" label="Primary" theme="green" />
          ) : null}
        </div>
        <div className="flex items-center">
          {editable ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="text-ink-gray-5" aria-label="Contact options">
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => change.mutate({ change: 'remove_contact', contact: contact.name })}>
                  <Trash2 className="h-4 w-4" />
                  Remove
                </DropdownMenuItem>
                {contact.is_primary ? null : (
                  <DropdownMenuItem
                    onSelect={() => change.mutate({ change: 'set_primary_contact', contact: contact.name })}
                  >
                    <CircleCheck className="h-4 w-4" />
                    Set as Primary Contact
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
          <Tooltip text="View Contact">
            <Button
              variant="ghost"
              size="icon"
              aria-label="View Contact"
              onClick={() => void navigate({ to: '/contacts/$contactId', params: { contactId: contact.name } })}
            >
              <ArrowUpRight className="h-4 w-4" />
            </Button>
          </Tooltip>
          <Button
            variant="ghost"
            size="icon"
            aria-label={opened ? 'Collapse' : 'Expand'}
            aria-expanded={opened}
            onClick={() => setOpened((open) => !open)}
          >
            <ChevronRight className={cn('h-4 w-4 transition-transform', opened && 'rotate-90')} />
          </Button>
        </div>
      </div>
      {opened ? (
        <div className="flex flex-col gap-1.5 text-base">
          {contact.email ? (
            <div className="flex items-center gap-3 pb-1.5 pl-1 pt-4 text-ink-gray-8">
              <Mail className="h-4 w-4" />
              {contact.email}
            </div>
          ) : null}
          {contact.mobile_no ? (
            <div className="flex items-center gap-3 p-1 py-1.5 text-ink-gray-8">
              <Phone className="h-4 w-4" />
              {contact.mobile_no}
            </div>
          ) : null}
          {!contact.email && !contact.mobile_no ? (
            <div className="flex items-center justify-center py-4 text-sm text-ink-gray-4">No Details Added</div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
