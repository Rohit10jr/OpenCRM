import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import {
  ArrowUpRight,
  AtSign,
  CheckSquare,
  MessageSquare,
  MoreHorizontal,
  Phone,
  Plus,
  StickyNote,
  Trash2,
} from 'lucide-react'
import { toast } from 'sonner'
import { call, callGet, errorMessage } from '@/api/client'
import type { DocRow } from '@/api/types'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { CreateModal } from '@/record/CreateModal'
import { doctypeModal } from '@/record/quickModals'

/** Keeps a click inside a card's footer from opening the card. */
const stop = (event: React.SyntheticEvent) => {
  event.stopPropagation()
}

/**
 * The footer of a lead's or a deal's kanban card (`Leads.vue`, `Deals.vue`, `#actions`): the
 * record's email, note, task and comment counts, and a "+" menu with Make a Call (when the
 * record has a mobile number and a call integration is enabled), New Note and New Task, which
 * open the note or task dialog linked to the record (`showNote`, `showTask`).
 */
export function useActivityCardActions(doctype: 'CRM Lead' | 'CRM Deal') {
  const [noteFor, setNoteFor] = useState<string | null>(null)
  const [taskFor, setTaskFor] = useState<string | null>(null)
  const callEnabled = useQuery({
    queryKey: ['call-integration-enabled'],
    queryFn: () => callGet<unknown>('crm.integrations.api.is_call_integration_enabled'),
    staleTime: Infinity,
    retry: false,
  })
  const dial = useMutation({
    mutationFn: (number: string) => call('crm.integrations.exotel.handler.make_a_call', { to_number: number }),
    onSuccess: (_answer, number) => toast.success(`Calling ${number}…`),
    onError: (error) => toast.error(errorMessage(error, 'Could not place the call')),
  })
  const reference = (name: string) => ({ reference_doctype: doctype, reference_docname: name })

  const actions = (row: DocRow) => {
    const mobile = typeof row.mobile_no === 'string' ? row.mobile_no : ''
    return (
      <div className="flex items-center justify-between gap-2" data-kanban-actions="">
        <div className="flex items-center gap-1.5 text-ink-gray-5">
          <AtSign className="h-4 w-4" />
          {row._email_count ? <span data-count="email">{String(row._email_count)}</span> : null}
          <span className="text-4xl leading-[0]"> &middot; </span>
          <StickyNote className="h-4 w-4" />
          {row._note_count ? <span data-count="note">{String(row._note_count)}</span> : null}
          <span className="text-4xl leading-[0]"> &middot; </span>
          <CheckSquare className="h-4 w-4" />
          {row._task_count ? <span data-count="task">{String(row._task_count)}</span> : null}
          <span className="text-4xl leading-[0]"> &middot; </span>
          <MessageSquare className="h-4 w-4" />
          {row._comment_count ? <span data-count="comment">{String(row._comment_count)}</span> : null}
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="Add activity" onClick={stop} onKeyDown={stop}>
              <Plus className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" onClick={stop}>
            {mobile && callEnabled.data ? (
              <DropdownMenuItem onSelect={() => dial.mutate(mobile)}>
                <Phone className="h-4 w-4" />
                Make a Call
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem onSelect={() => setNoteFor(row.name)}>
              <StickyNote className="h-4 w-4" />
              New Note
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setTaskFor(row.name)}>
              <CheckSquare className="h-4 w-4" />
              New Task
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    )
  }

  const modals = (
    <>
      <CreateModal
        doctype="FCRM Note"
        title="Note"
        open={noteFor !== null}
        onOpenChange={(open) => !open && setNoteFor(null)}
        behaviour={doctypeModal('Note', reference(noteFor ?? ''))}
      />
      <CreateModal
        doctype="CRM Task"
        title="Task"
        open={taskFor !== null}
        onOpenChange={(open) => !open && setTaskFor(null)}
        behaviour={doctypeModal('Task', reference(taskFor ?? ''))}
      />
    </>
  )

  return { actions, modals }
}

/**
 * The footer of a task's kanban card (`Tasks.vue`, `#actions`): a button to the lead or deal
 * the task belongs to, and a menu with Delete, which deletes the task and reloads the board.
 */
export function TaskCardActions({ row, reload }: { row: DocRow; reload: () => void }) {
  const navigate = useNavigate()
  const referenceName = row.reference_docname ? String(row.reference_docname) : ''
  const isDeal = row.reference_doctype === 'CRM Deal'
  const remove = useMutation({
    mutationFn: () => call('frappe.client.delete', { doctype: 'CRM Task', name: row.name }),
    onError: (error) => toast.error(errorMessage(error)),
    onSettled: reload,
  })

  return (
    <div className="flex items-center justify-between gap-2" data-kanban-actions="">
      <div>
        {referenceName ? (
          <Button
            variant="ghost"
            size="sm"
            className="-ml-2"
            onClick={(event) => {
              event.stopPropagation()
              if (isDeal) void navigate({ to: '/deals/$dealId', params: { dealId: referenceName } })
              else void navigate({ to: '/leads/$leadId', params: { leadId: referenceName } })
            }}
          >
            {isDeal ? 'Deal' : 'Lead'}
            <ArrowUpRight className="h-4 w-4" />
          </Button>
        ) : null}
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label="Task options" onClick={stop} onKeyDown={stop}>
            <MoreHorizontal className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" onClick={stop}>
          <DropdownMenuItem onSelect={() => remove.mutate()}>
            <Trash2 className="h-4 w-4" />
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
