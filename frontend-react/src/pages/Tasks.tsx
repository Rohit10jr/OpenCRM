import { useMemo, useState } from 'react'
import { useParams, useSearch } from '@tanstack/react-router'
import { Mail, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { taskDueDateCell, taskPriorityCell, taskStatusCell, userCell } from '@/list/Cell'
import { ListView } from '@/list/ListView'
import { useUsers } from '@/list/useLookups'
import { CreateModal } from '@/record/CreateModal'
import { TASK_DEFAULTS, doctypeModal } from '@/record/quickModals'

/** `Tasks.vue`'s Create: `DoctypeModal` with Backlog and Low to start with. */
const CREATE_TASK = doctypeModal('Task', TASK_DEFAULTS)

/**
 * Tasks (`pages/Tasks.vue`, `TasksListView.vue`). Offers kanban (`Tasks.vue:27`).
 *
 * No `statusDoctype`: a task's status is a Select field on the model rather than rows in a
 * `* Status` doctype; its mark is drawn by `taskStatusCell`. A row does not open yet: Vue
 * opens the task in its edit dialog, which is Unit 5's.
 */
export function TasksPage() {
  const { viewType } = useParams({ strict: false })
  const { view } = useSearch({ strict: false })
  const { getUser } = useUsers()
  const [creating, setCreating] = useState(false)

  const cellOverrides = useMemo(
    () => ({
      status: taskStatusCell,
      priority: taskPriorityCell,
      due_date: taskDueDateCell,
      assigned_to: userCell(getUser),
    }),
    [getUser],
  )

  return (
    <>
      <ListView
        doctype="CRM Task"
        title="Tasks"
        basePath="/tasks/view"
        viewType={viewType}
        savedViewName={view}
        allowedViews={['list', 'kanban']}
        kanbanTitleField="title"
        cellOverrides={cellOverrides}
        // `Tasks.vue` passes `Email2Icon` to its empty state.
        emptyIcon={Mail}
        headerActions={
          <Button variant="solid" size="md" onClick={() => setCreating(true)}>
            <Plus className="h-4 w-4" />
            Create
          </Button>
        }
      />
      {/* `taskCallbacks.afterInsert` reloads the list; creating invalidates it. */}
      <CreateModal
        doctype="CRM Task"
        title="Task"
        open={creating}
        onOpenChange={setCreating}
        behaviour={CREATE_TASK}
      />
    </>
  )
}
