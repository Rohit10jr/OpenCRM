import { useState } from 'react'
import { Calendar, MoreHorizontal, Trash2 } from 'lucide-react'
import { call } from '@/api/client'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Avatar, Dialog, DialogContent, Tooltip } from '@/components/ui/primitives'
import { pressesRow } from '@/lib/keyboard'
import { useDateSettings } from '@/lib/useDateSettings'
import { taskDueDate } from '@/list/cellValues'
import { TaskPriorityIcon, TaskStatusIcon } from '@/list/taskIcons'
import { useUsers } from '@/list/useLookups'
import { taskStatuses } from './activityTabs'
import { useDoctypeMeta } from './useRecord'
import { showRefusal } from '@/permissions/showRefusal'

type Row = Record<string, unknown>

/**
 * `TaskArea.vue`: each task a row (title; its assignee, due date and priority), opened in the
 * task dialog by a click; the status mark is a menu of the statuses (`taskStatusOptions`,
 * `updateTaskStatus`), and "…" offers Delete, asked first ("Delete Task"). A refused change or
 * delete shows the backend's sentence: a task an assignment notification names cannot be deleted
 * (UPSTREAM_BUGS 62).
 */
export function TaskArea({
  tasks,
  onOpen,
  onChanged,
}: {
  tasks: Row[]
  onOpen: (task: Row) => void
  onChanged: () => void
}) {
  const dates = useDateSettings()
  const { getUser } = useUsers()
  const meta = useDoctypeMeta('CRM Task')
  const statuses = taskStatuses(meta.data?.docs?.find((doc) => doc.name === 'CRM Task')?.fields)
  const [deleting, setDeleting] = useState<Row | null>(null)

  const setStatus = (task: Row, status: string) =>
    call('frappe.client.set_value', { doctype: 'CRM Task', name: String(task.name), fieldname: 'status', value: status })
      .then(onChanged)
      .catch((error) => showRefusal(error))

  const remove = (task: Row) =>
    call('frappe.client.delete', { doctype: 'CRM Task', name: String(task.name) })
      .then(onChanged)
      .catch((error) => showRefusal(error))

  return (
    <div data-testid="task-area">
      {tasks.map((task, index) => {
        const assignee = task.assigned_to ? getUser(String(task.assigned_to)) : null
        const due = taskDueDate(task.due_date, dates)
        const priority = String(task.priority ?? '')
        return (
          <div key={String(task.name)} data-task={String(task.name)}>
            <div
              role="button"
              tabIndex={0}
              className="activity flex cursor-pointer gap-6 rounded p-2.5 duration-300 ease-in-out hover:bg-surface-gray-1"
              onClick={() => onOpen(task)}
              onKeyDown={(event) => {
                if (!pressesRow(event, ['Enter'])) return
                // Else the same key goes on to the dialog's first button, and closes it.
                event.preventDefault()
                onOpen(task)
              }}
            >
              <div className="flex flex-1 flex-col gap-1.5 truncate text-base">
                <div className="truncate font-medium text-ink-gray-9" data-task-title>
                  {String(task.title ?? '')}
                </div>
                <div className="flex gap-1.5 text-ink-gray-8">
                  <div className="flex items-center gap-1.5" data-task-assignee>
                    {assignee ? (
                      <>
                        <Avatar image={assignee.user_image} label={assignee.full_name} size="xs" />
                        {assignee.full_name}
                      </>
                    ) : null}
                  </div>
                  {due.shown ? (
                    <>
                      <Dot />
                      <Tooltip text={due.tooltip}>
                        <div className="flex gap-2" data-task-due>
                          <Calendar className="h-4 w-4" />
                          <div>{due.shown}</div>
                        </div>
                      </Tooltip>
                    </>
                  ) : null}
                  <Dot />
                  <div className="flex items-center gap-2" data-task-priority>
                    <TaskPriorityIcon priority={priority} className="h-2 w-2" />
                    {priority}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1" onClick={(event) => event.stopPropagation()}>
                <DropdownMenu>
                  <Tooltip text="Change Status">
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" className="hover:bg-surface-gray-4" aria-label="Change Status" data-task-status-button>
                        <TaskStatusIcon status={String(task.status ?? '')} />
                      </Button>
                    </DropdownMenuTrigger>
                  </Tooltip>
                  <DropdownMenuContent align="end">
                    {statuses.map((status) => (
                      <DropdownMenuItem key={status} onSelect={() => void setStatus(task, status)}>
                        <TaskStatusIcon status={status} />
                        {status}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" className="text-ink-gray-9 hover:bg-surface-gray-4" aria-label="Task actions">
                      <MoreHorizontal className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => setDeleting(task)}>
                      <Trash2 className="h-4 w-4" />
                      Delete
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>
            {index < tasks.length - 1 ? <div className="mx-2 h-px border-t border-outline-gray-2" /> : null}
          </div>
        )
      })}

      <Dialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <DialogContent title="Delete Task" aria-describedby={undefined}>
          <p className="text-base text-ink-gray-6">Are you sure you want to delete this task?</p>
          <div className="mt-5 flex justify-end">
            <Button
              variant="solid"
              className="bg-red-600 hover:bg-red-700"
              data-testid="confirm-delete-task"
              onClick={() => {
                // Vue closes the dialog as the delete is sent (`modalRef.deleteTask`, `close()`).
                if (deleting) void remove(deleting)
                setDeleting(null)
              }}
            >
              Delete
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function Dot() {
  return (
    <div className="flex items-center justify-center">
      <span className="h-1 w-1 rounded-full bg-ink-gray-5" />
    </div>
  )
}
