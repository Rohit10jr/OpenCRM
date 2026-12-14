import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams, useSearch } from '@tanstack/react-router'
import { Plus, UserRound } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { leadNameCell, mobileCell, userCell } from '@/list/Cell'
import { ListView } from '@/list/ListView'
import { useActivityCardActions } from '@/list/kanbanCards'
import { useUsers } from '@/list/useLookups'
import { onboardingUi, useOnboardingUi } from '@/onboarding/store'
import { LeadCreateModal } from '@/record/LeadCreateModal'

/**
 * Leads (`pages/Leads.vue`, `LeadsListView.vue`, `LeadModal.vue`).
 *
 * Everything structural — filters, sort, columns, kanban, selection, load-more, saved
 * views — comes from `ListView`. What is left is the lead's own cells, the `converted: 0`
 * filter the page imposes (`Leads.vue:26`), which is a *page* filter rather than a user one
 * and so cannot be cleared from the toolbar, and the Create Lead modal (`LeadCreateModal`).
 */
export function LeadsPage() {
  const { viewType } = useParams({ strict: false })
  const { view } = useSearch({ strict: false })
  const { getUser } = useUsers()
  const navigate = useNavigate()
  const [creating, setCreating] = useState(false)
  /** What a kanban column's "+" starts the lead with: its value of the column field. */
  const [createDefaults, setCreateDefaults] = useState<Record<string, unknown>>({})
  const cards = useActivityCardActions('CRM Lead')

  const cellOverrides = useMemo(
    () => ({ lead_name: leadNameCell, lead_owner: userCell(getUser), mobile_no: mobileCell }),
    [getUser],
  )

  // `on('trigger_lead_create')`: the checklist's first-lead step opens Create Lead here.
  const { pending } = useOnboardingUi()
  useEffect(() => {
    if (pending === 'lead-create' && onboardingUi.take('lead-create')) {
      setCreateDefaults({})
      setCreating(true)
    }
  }, [pending])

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
      <LeadCreateModal open={creating} onOpenChange={setCreating} defaults={createDefaults} />
      {cards.modals}
    </>
  )
}
