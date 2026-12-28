import { useState } from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import {
  ArrowUpRight,
  Calendar,
  CheckCircle,
  Clock,
  Handshake,
  MoreHorizontal,
  Pencil,
  PhoneIncoming,
  PhoneOutgoing,
  PlayCircle,
  SquareCheck,
  StickyNote,
  Users,
  ArrowRight,
  Contact,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { call, callGet, errorMessage, errorMessages } from '@/api/client'
import { RichTextView } from '@/components/RichText'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Avatar, Dialog, DialogContent, Tooltip } from '@/components/ui/primitives'
import { useCrmSettings } from '@/components/layout/useShellData'
import { formatDate, prettyDate } from '@/lib/dates'
import { useDateSettings } from '@/lib/useDateSettings'
import { callStatus } from '@/list/cellValues'
import { CallLogModal, NoteModal, TaskModal } from './activityModals'
import { callDetailRows, linkedName, offersCreateLead, type CallDetailRow } from './activityTabs'
import { TASK_DEFAULTS } from './quickModals'
import { showRefusal } from '@/permissions/showRefusal'

type Row = Record<string, unknown>

/** `get_call_log`, as `CallArea.vue` reads it (`cache: ['call_log', name]`). */
export function useCallLogDetails(name: string, enabled: boolean) {
  return useQuery({
    queryKey: ['call-log-details', name],
    queryFn: () => callGet<Row>('crm.fcrm.doctype.crm_call_log.crm_call_log.get_call_log', { name }),
    enabled: enabled && Boolean(name),
  })
}

const STATUS_TEXT: Record<string, string> = {
  green: 'text-green-600',
  amber: 'text-amber-600',
  red: 'text-red-600',
  gray: 'text-gray-600',
  blue: 'text-blue-600',
}

/**
 * `CallLogDetailModal.vue`: "Call Details", each detail beside its mark (the direction, who
 * called whom, the lead or deal with a link to it, when, how long, the status, the recording,
 * the linked note and task); the "…" menu adds or edits the note and the task, which are then
 * linked to the call through its own routes (`add_note_to_call_log`, `add_task_to_call_log`);
 * the pencil edits the call log. A note's and a task's text is sanitised. The recording loads
 * only when played (the backend fetches it from the provider). A call that belongs to no lead
 * and no deal offers Create Lead (`createLead`): the backend makes the lead from the call (its
 * mobile number the call's `from`) and links the call to it, and the new lead opens. Vue first
 * runs a form script's `onCreateLead`, which may fill `lead_details`; React runs none
 * (rule 22), so they are sent empty.
 */
export function CallLogDetailModal({
  name,
  open,
  onOpenChange,
}: {
  name: string
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const details = useCallLogDetails(name, open)
  const data = details.data
  const rows = data ? callDetailRows(data, callStatus) : []
  const note = linkedName(data?._notes)
  const task = linkedName(data?._tasks)
  const [noteModal, setNoteModal] = useState<{ name: string | null } | null>(null)
  const [taskModal, setTaskModal] = useState<{ name: string | null } | null>(null)
  const [editCall, setEditCall] = useState(false)

  const createLead = useMutation({
    mutationFn: () =>
      call<string>('crm.fcrm.doctype.crm_call_log.crm_call_log.create_lead_from_call_log', {
        call_log: name,
        lead_details: {},
      }),
    onSuccess: (lead) => {
      if (lead) void navigate({ to: '/leads/$leadId', params: { leadId: String(lead) } })
    },
    onError: (error) => toast.error(`Error creating lead: ${errorMessages(error)[0] || errorMessage(error)}`),
  })

  const reload = () => {
    void queryClient.invalidateQueries({ queryKey: ['call-log-details', name] })
    void queryClient.invalidateQueries({ queryKey: ['activities'] })
  }

  /** `addNoteToCallLog` and `addTaskToCallLog`: a new one is linked to the call; an edit only reloads. */
  const link = (kind: 'note' | 'task', doc: Row) =>
    call(kind === 'note' ? 'crm.integrations.api.add_note_to_call_log' : 'crm.integrations.api.add_task_to_call_log', {
      call_sid: String(data?.id ?? data?.name ?? name),
      [kind]: doc,
    })
      .catch((error) => showRefusal(error))
      .finally(reload)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg p-0" aria-describedby={undefined} data-testid="call-detail">
        <div className="px-4 pb-6 pt-5 sm:px-6">
          <div className="mb-5 flex items-center justify-between">
            <DialogPrimitive.Title asChild>
              <h3 className="text-2xl font-semibold leading-6 text-ink-gray-9">Call Details</h3>
            </DialogPrimitive.Title>
            <div className="flex items-center gap-1">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" className="w-7 p-0" aria-label="Call options" data-testid="call-options">
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => setNoteModal({ name: note })}>
                    <StickyNote className="h-4 w-4" />
                    {note ? 'Edit Note' : 'Add Note'}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setTaskModal({ name: task })}>
                    <SquareCheck className="h-4 w-4" />
                    {task ? 'Edit Task' : 'Add Task'}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <Tooltip text="Edit Call Log">
                <Button variant="ghost" className="w-7 p-0" aria-label="Edit Call Log" onClick={() => setEditCall(true)}>
                  <Pencil className="h-4 w-4" />
                </Button>
              </Tooltip>
              <DialogPrimitive.Close asChild>
                <Button variant="ghost" className="w-7 p-0" aria-label="Close">
                  <X className="h-4 w-4" />
                </Button>
              </DialogPrimitive.Close>
            </div>
          </div>
          {details.isPending ? (
            <p className="text-base text-ink-gray-4">Loading…</p>
          ) : details.error ? (
            <p className="text-base text-red-600">{errorMessage(details.error)}</p>
          ) : (
            <div className="flex flex-col gap-3.5">
              {rows.map((row) => (
                <div key={row.name} className="flex gap-2 text-base text-ink-gray-8" data-detail={row.name}>
                  <div className="grid size-7 shrink-0 place-content-center">
                    <DetailIcon row={row} />
                  </div>
                  <div className="flex min-h-7 w-full items-center gap-2">
                    <DetailValue
                      row={row}
                      onNote={() => setNoteModal({ name: note })}
                      onTask={() => setTaskModal({ name: task })}
                    />
                    {row.name === 'reference_doc' ? (
                      <button
                        type="button"
                        aria-label={`Open the ${row.value.toLowerCase()}`}
                        className="text-ink-gray-5 hover:text-ink-gray-8"
                        onClick={() => {
                          onOpenChange(false)
                          if (row.doctype === 'CRM Lead') void navigate({ to: '/leads/$leadId', params: { leadId: row.docname } })
                          else void navigate({ to: '/deals/$dealId', params: { dealId: row.docname } })
                        }}
                      >
                        <ArrowUpRight className="h-4 w-4 shrink-0" />
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
        {offersCreateLead(data) ? (
          <div className="px-4 pb-7 pt-4 sm:px-6">
            <Button
              variant="solid"
              className="w-full"
              loading={createLead.isPending}
              onClick={() => createLead.mutate()}
              data-testid="call-create-lead"
            >
              Create Lead
            </Button>
          </div>
        ) : null}

        <NoteModal
          open={noteModal !== null}
          onOpenChange={(next) => !next && setNoteModal(null)}
          name={noteModal?.name}
          onInserted={(doc) => void link('note', doc)}
          onUpdated={reload}
        />
        <TaskModal
          open={taskModal !== null}
          onOpenChange={(next) => !next && setTaskModal(null)}
          name={taskModal?.name}
          defaults={TASK_DEFAULTS}
          onInserted={(doc) => void link('task', doc)}
          onUpdated={reload}
        />
        <CallLogModal open={editCall} onOpenChange={setEditCall} name={name} onUpdated={reload} />
      </DialogContent>
    </Dialog>
  )
}

function DetailIcon({ row }: { row: CallDetailRow }) {
  switch (row.name) {
    case 'type':
      return row.incoming ? <PhoneIncoming className="h-3.5 w-3.5" /> : <PhoneOutgoing className="h-3.5 w-3.5" />
    case 'receiver':
      return <Contact className="h-4 w-4" />
    case 'reference_doc':
      return row.value === 'Lead' ? <Users className="h-4 w-4" /> : <Handshake className="h-4 w-4" />
    case 'creation':
      return <Calendar className="h-4 w-4" />
    case 'duration':
      return <Clock className="h-4 w-4" />
    case 'status':
      return <CheckCircle className="h-4 w-4" />
    case 'recording_url_path':
      return <PlayCircle className="h-4 w-4" />
    case 'note':
      return <StickyNote className="h-4 w-4" />
    case 'task':
      return <SquareCheck className="h-4 w-4" />
  }
}

function DetailValue({ row, onNote, onTask }: { row: CallDetailRow; onNote: () => void; onTask: () => void }) {
  switch (row.name) {
    case 'receiver':
      return (
        <div className="flex items-center gap-1">
          <Avatar image={row.caller.image} label={row.caller.label} size="sm" />
          <div className="ml-1">{row.caller.label}</div>
          <ArrowRight className="mx-1 h-4 w-4 text-ink-gray-5" />
          <Avatar image={row.receiver.image} label={row.receiver.label} size="sm" />
          <div className="ml-1">{row.receiver.label}</div>
        </div>
      )
    case 'creation':
      return <CreationValue date={row.value} />
    case 'status':
      return <div className={row.theme ? STATUS_TEXT[row.theme] : undefined}>{row.value}</div>
    case 'recording_url_path':
      return <Recording src={row.value} />
    case 'note':
      return <LinkedBox title={row.value.title} body={row.value.content} onOpen={onNote} testId="call-note" />
    case 'task':
      return <LinkedBox title={row.value.title} body={row.value.description} onOpen={onTask} testId="call-task" />
    default:
      return <div>{row.value}</div>
  }
}

/** `timestampCell`: the exact date, or the relative one when FCRM Settings says Exact; the same as its tooltip. */
function CreationValue({ date }: { date: unknown }) {
  const settings = useCrmSettings()
  const dates = useDateSettings()
  const label = settings.data?.crm_timeline_timestamp_format === 'Exact' ? prettyDate(date) : formatDate(date, dates)
  return (
    <Tooltip text={label}>
      <div>{label}</div>
    </Tooltip>
  )
}

/** What stands in the player's place. */
export function RecordingNote({ children }: { children: React.ReactNode }) {
  return <div className="flex h-9 items-center text-base text-ink-gray-5">{children}</div>
}

/** The browser's player; a recording that cannot be played says so (`recordingError`). */
export function Recording({ src }: { src: string }) {
  const [failed, setFailed] = useState(false)
  if (failed) return <RecordingNote>Recording not available</RecordingNote>
  return (
    <audio
      key={src}
      className="h-9 w-full"
      controls
      preload="none"
      src={src}
      onError={() => setFailed(true)}
      data-testid="call-recording"
    />
  )
}

/** The linked note or task: its title in bold over its text, both sanitised; a click opens it. */
function LinkedBox({ title, body, onOpen, testId }: { title: unknown; body: unknown; onOpen: () => void; testId: string }) {
  return (
    <div
      role="button"
      tabIndex={0}
      className="w-full cursor-pointer rounded border border-outline-gray-2 px-2 pt-1.5 text-base text-ink-gray-7"
      onClick={onOpen}
      onKeyDown={(event) => event.key === 'Enter' && onOpen()}
      data-testid={testId}
    >
      <div className="max-h-24 min-h-16 overflow-y-auto">
        {title ? <RichTextView html={title} className={body ? 'mb-1 font-bold text-ink-gray-7' : 'text-ink-gray-7'} /> : null}
        <RichTextView html={body} className="text-ink-gray-7" />
      </div>
    </div>
  )
}
