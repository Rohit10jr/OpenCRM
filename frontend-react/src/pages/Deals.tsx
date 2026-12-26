import { useMemo, useState } from 'react'
import { useNavigate, useParams, useSearch } from '@tanstack/react-router'
import { Briefcase, Plus } from 'lucide-react'
import { call, errorMessage, errorMessages } from '@/api/client'
import { useSessionUser } from '@/components/layout/useShellData'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/primitives'
import { mobileCell, organizationCell, userCell } from '@/list/Cell'
import { ListView } from '@/list/ListView'
import { useActivityCardActions } from '@/list/kanbanCards'
import { useOrganizations, useStatuses, useUsers } from '@/list/useLookups'
import { CreateModal, type CreateBehaviour } from '@/record/CreateModal'
import {
  dealSectionHidden,
  initialDeal,
  prepareDeal,
  validateDeal,
  type DealChoices,
} from '@/record/dealModal'

/**
 * Deals (`pages/Deals.vue`, `DealsListView.vue`, `DealModal.vue`).
 *
 * The engine (`ListView`) does the list; this page adds the deal's own cells (the
 * organization's logo, the owner as a person, the phone before a mobile number) and Create
 * Deal: an existing or a new organization and contact, sent through
 * `deals/create-with-contact/` as Vue's `create_deal`.
 */
export function DealsPage() {
  const { viewType } = useParams({ strict: false })
  const { view } = useSearch({ strict: false })
  const { getUser } = useUsers()
  const { getOrganization } = useOrganizations()
  const { name: sessionUser } = useSessionUser()
  const { statuses } = useStatuses('CRM Deal Status')
  const navigate = useNavigate()
  const [creating, setCreating] = useState(false)
  const [choices, setChoices] = useState<DealChoices>({ existingOrganization: false, existingContact: false })
  /** What a kanban column's "+" starts the deal with: its value of the column field. */
  const [createDefaults, setCreateDefaults] = useState<Record<string, unknown>>({})
  const cards = useActivityCardActions('CRM Deal')
  const startCreate = (defaults: Record<string, unknown>) => {
    // A fresh `DealModal` each time: both switches off.
    setChoices({ existingOrganization: false, existingContact: false })
    setCreateDefaults(defaults)
    setCreating(true)
  }

  const cellOverrides = useMemo(
    () => ({
      organization: organizationCell(getOrganization),
      deal_owner: userCell(getUser),
      mobile_no: mobileCell,
    }),
    [getOrganization, getUser],
  )

  const behaviour: CreateBehaviour = {
    heading: 'Create Deal',
    initial: () => ({
      ...initialDeal(getUser(sessionUser).name || sessionUser, statuses[0]?.name),
      ...createDefaults,
    }),
    top: (
      <>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <label className="flex items-center gap-3 text-sm text-ink-gray-5">
            Choose Existing Organization
            <Switch
              aria-label="Choose Existing Organization"
              checked={choices.existingOrganization}
              onCheckedChange={(on) => setChoices((current) => ({ ...current, existingOrganization: on }))}
            />
          </label>
          <label className="flex items-center gap-3 text-sm text-ink-gray-5">
            Choose Existing Contact
            <Switch
              aria-label="Choose Existing Contact"
              checked={choices.existingContact}
              onCheckedChange={(on) => setChoices((current) => ({ ...current, existingContact: on }))}
            />
          </label>
        </div>
        <div className="h-px w-full border-t border-outline-gray-1" />
      </>
    ),
    mapSection: (section) => ({
      ...section,
      hidden: dealSectionHidden(section.name, choices, (section as { hidden?: boolean }).hidden),
    }),
    // `tabs.transform`: the status is a Select of the deal statuses.
    mapField: (field) =>
      field.fieldname === 'status'
        ? {
            ...field,
            fieldtype: 'Select',
            options: statuses.map((status) => ({ label: status.name, value: status.name })),
          }
        : field,
    validate: validateDeal,
    prepare: (doc) => prepareDeal(doc, choices),
    submit: (doc) => call<string>('crm.fcrm.doctype.crm_deal.crm_deal.create_deal', { doc }),
    // `onError`: every message, one per line.
    errorText: (error) => errorMessages(error).join('\n') || errorMessage(error),
    inlineErrors: true,
  }

  return (
    <>
      <ListView
        doctype="CRM Deal"
        title="Deals"
        basePath="/deals/view"
        statusDoctype="CRM Deal Status"
        viewType={viewType}
        savedViewName={view}
        allowedViews={['list', 'group_by', 'kanban']}
        kanbanTitleField="organization"
        onRowClick={(row) => navigate({ to: '/deals/$dealId', params: { dealId: row.name } })}
        cellOverrides={cellOverrides}
        emptyIcon={Briefcase}
        kanbanActions={cards.actions}
        onKanbanNew={(column, columnField) => startCreate({ [columnField]: column })}
        headerActions={
          <Button variant="solid" size="md" onClick={() => startCreate({})}>
            <Plus className="h-4 w-4" />
            Create
          </Button>
        }
      />
      <CreateModal
        doctype="CRM Deal"
        title="Deal"
        open={creating}
        onOpenChange={setCreating}
        behaviour={behaviour}
        // `DealModal.vue` opens the new deal.
        onCreated={(dealId) => navigate({ to: '/deals/$dealId', params: { dealId } })}
      />
      {cards.modals}
    </>
  )
}
