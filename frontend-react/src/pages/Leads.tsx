import { useMemo, useState } from 'react'
import { useNavigate, useParams, useSearch } from '@tanstack/react-router'
import { Plus, UserRound } from 'lucide-react'
import { useSessionUser } from '@/components/layout/useShellData'
import { Button } from '@/components/ui/button'
import { leadNameCell, mobileCell, userCell } from '@/list/Cell'
import { ListView } from '@/list/ListView'
import { useActivityCardActions } from '@/list/kanbanCards'
import { useStatuses, useUsers } from '@/list/useLookups'
import { CreateModal, type CreateBehaviour } from '@/record/CreateModal'
import { initialLead, prepareLead, validateLead } from '@/record/leadModal'

/**
 * Leads (`pages/Leads.vue`, `LeadsListView.vue`, `LeadModal.vue`).
 *
 * Everything structural — filters, sort, columns, kanban, selection, load-more, saved
 * views — comes from `ListView`. What is left is the lead's own cells, the `converted: 0`
 * filter the page imposes (`Leads.vue:26`), which is a *page* filter rather than a user one
 * and so cannot be cleared from the toolbar, and the Create Lead modal.
 */
export function LeadsPage() {
  const { viewType } = useParams({ strict: false })
  const { view } = useSearch({ strict: false })
  const { getUser } = useUsers()
  const { name: sessionUser } = useSessionUser()
  const { statuses } = useStatuses('CRM Lead Status')
  const navigate = useNavigate()
  const [creating, setCreating] = useState(false)
  /** What a kanban column's "+" starts the lead with: its value of the column field. */
  const [createDefaults, setCreateDefaults] = useState<Record<string, unknown>>({})
  const cards = useActivityCardActions('CRM Lead')

  const cellOverrides = useMemo(
    () => ({ lead_name: leadNameCell, lead_owner: userCell(getUser), mobile_no: mobileCell }),
    [getUser],
  )

  // `LeadModal.vue`: the status is a Select of the lead statuses, the owner the signed-in
  // user, and the checks and messages are Vue's (`record/leadModal.ts`).
  const behaviour: CreateBehaviour = {
    heading: 'Create Lead',
    initial: () => ({
      ...initialLead(getUser(sessionUser).name || sessionUser, statuses[0]?.name),
      ...createDefaults,
    }),
    validate: validateLead,
    prepare: prepareLead,
    mapField: (field) =>
      field.fieldname === 'status'
        ? {
            ...field,
            fieldtype: 'Select',
            options: statuses.map((status) => ({ label: status.name, value: status.name })),
          }
        : field,
    inlineErrors: true,
  }

  return (
    <>
      <ListView
        doctype="CRM Lead"
        title="Leads"
        basePath="/leads/view"
        statusDoctype="CRM Lead Status"
        viewType={viewType}
        savedViewName={view}
        allowedViews={['list', 'group_by', 'kanban']}
        kanbanTitleField="lead_name"
        defaultFilters={{ converted: 0 }}
        onRowClick={(row) => navigate({ to: '/leads/$leadId', params: { leadId: row.name } })}
        cellOverrides={cellOverrides}
        emptyIcon={UserRound}
        kanbanActions={cards.actions}
        onKanbanNew={(column, columnField) => {
          setCreateDefaults({ [columnField]: column })
          setCreating(true)
        }}
        headerActions={
          <Button
            variant="solid"
            size="md"
            onClick={() => {
              setCreateDefaults({})
              setCreating(true)
            }}
          >
            <Plus className="h-4 w-4" />
            Create
          </Button>
        }
      />
      <CreateModal
        doctype="CRM Lead"
        title="Lead"
        open={creating}
        onOpenChange={setCreating}
        behaviour={behaviour}
        // `LeadModal.vue` opens the new lead (`router.push({ name: 'Lead' })`).
        onCreated={(leadId) => navigate({ to: '/leads/$leadId', params: { leadId } })}
      />
      {cards.modals}
    </>
  )
}
