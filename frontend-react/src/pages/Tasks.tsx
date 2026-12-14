import { useMemo, useState } from 'react'
import { useParams, useSearch } from '@tanstack/react-router'
import { Mail, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { taskDueDateCell, taskPriorityCell, taskStatusCell, userCell } from '@/list/Cell'
import { ListView } from '@/list/ListView'
import { TaskCardActions } from '@/list/kanbanCards'
import { useUsers } from '@/list/useLookups'
import { CreateModal } from '@/record/CreateModal'
import { TASK_DEFAULTS, doctypeModal } from '@/record/quickModals'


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
  /**
   * `createTask`: `DoctypeModal` with Backlog and Low to start with, and from a kanban
   * column's "+" that column's value of the column field.
   */
  const [createDefaults, setCreateDefaults] = useState<Record<string, unknown>>(TASK_DEFAULTS)
  const startCreate = (defaults: Record<string, unknown> = {}) => {
    setCreateDefaults({ ...TASK_DEFAULTS, ...defaults })
    setCreating(true)
  }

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
        kanbanNeedsCards
        kanbanActions={(row, reload) => <TaskCardActions row={row} reload={reload} />}
        onKanbanNew={(column, columnField) => startCreate({ [columnField]: column })}
        headerActions={
          <Button variant="solid" size="md" onClick={() => startCreate()}>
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
        behaviour={doctypeModal('Task', createDefaults)}
      />
    </>
  )
}
