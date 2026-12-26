import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { ArrowUpRight, ChevronDown, ListTodo, Minimize2, StickyNote, User, X } from 'lucide-react'
import { toast } from 'sonner'
import { call, callGet, errorMessage } from '@/api/client'
import { useSession } from '@/auth/session'
import { RichTextEditor } from '@/components/RichText'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Avatar, Tooltip } from '@/components/ui/primitives'
import { TaskPriorityIcon, TaskStatusIcon } from '@/list/taskIcons'
import { useUsers } from '@/list/useLookups'
import { toLocalInput } from '@/lib/format'
import { cn } from '@/lib/utils'
import { CALL_INTEGRATIONS_KEY } from '@/pages/settings/telephonySettings'
import { useSocketEvent } from '@/realtime/useSocket'
import { LinkCombobox } from '@/record/LinkCombobox'
import { taskPriorities, taskStatuses } from '@/record/activityTabs'
import { useDoctypeMeta } from '@/record/useRecord'
import {
  callPanelReducer,
  callRecord,
  callRecordLink,
  callsOffered,
  canClose,
  elapsedSeconds,
  exotelEnabled,
  footerAction,
  initialCallPanel,
  initialPosition,
  savesFor,
  type CallPanelAction,
  type CallPanelState,
  type CallRecord,
  type CallTask,
} from './callPanelState'
import { formatDuration, type CallStatus } from './callStatus'
import { showRefusal } from '@/permissions/showRefusal'
import { useRecordPermissions } from '@/permissions/useRecordPermissions'

/**
 * The Exotel call panel (`ExotelCallUI.vue`, set up as `CallUI.vue` does for an enabled Exotel):
 * a popup for an incoming call to the signed-in user, minimised to a pill above the page,
 * dragged by its header, with a note and a task saved to the call's log. Which events it takes
 * is `callPanelState.ts`. A call placed from any screen (`makeCall`, reached through
 * `callContext.ts`) opens it as "Calling...". Twilio's in-browser phone is not built
 * (CLAUDE.md rule 23).
 */

/** `get_contact_by_phone_number`: a contact (with `deal`), a lead (with `lead`), or the number. */
export type CallContact = {
  name?: string
  full_name?: string
  mobile_no?: string
  image?: string
  deal?: string
  lead?: string
}

export type CallPanelController = {
  state: CallPanelState
  dispatch: (action: CallPanelAction) => void
  contact: CallContact | undefined
  elapsed: number
  saving: boolean
  save: () => void
  openRecord: () => void
  /** The Deal / Lead button's record, once the user is known to be able to open it. */
  recordLink: CallRecord | null
  /** Calls may be offered and placed (`callsOffered`). */
  offered: boolean
  makeCall: (number: string) => void
}

/** The panel's state, its socket event, the contact lookup and the note and task saves. */
export function useCallPanel(): CallPanelController {
  const { user } = useSession()
  const navigate = useNavigate()
  const integrations = useQuery({
    queryKey: CALL_INTEGRATIONS_KEY,
    queryFn: () => callGet<unknown>('crm.integrations.api.is_call_integration_enabled'),
    enabled: Boolean(user),
    staleTime: Infinity,
    retry: false,
  })
  // Incoming events follow Exotel being on (`CallUI.vue` sets the Exotel UI up whenever it is);
  // placing a call also needs Vue's `makeCall` not to choose Twilio.
  const exotel = exotelEnabled(integrations.data)
  const offered = callsOffered(integrations.data)
  const [state, dispatch] = useReducer(callPanelReducer, undefined, () =>
    initialCallPanel(initialPosition(window.innerWidth, window.innerHeight)),
  )

  useSocketEvent('exotel_call', (payload) => dispatch({ type: 'event', payload, user, exotel, now: Date.now() }))

  // `CountUpTimer.vue`: one tick a second while the call is in progress.
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (state.timerStartedAt === null) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [state.timerStartedAt])

  const contact = useQuery({
    queryKey: ['call-contact', state.number],
    queryFn: () =>
      callGet<CallContact>('crm.integrations.api.get_contact_by_phone_number', { phone_number: state.number }),
    enabled: state.shown !== 'none' && Boolean(state.number),
    retry: false,
  })

  const [saving, setSaving] = useState(false)
  const save = () => {
    const { sid, note, task } = state
    const wants = savesFor(state)
    const requests: Promise<void>[] = []
    // `createUpdateNote` / `createUpdateTask`: a name in the body changes the saved one.
    if (wants.note) {
      requests.push(
        call<{ name: string }>('crm.integrations.api.add_note_to_call_log', {
          call_sid: sid,
          note: { name: note.name, content: note.content },
        }).then((answer) => dispatch({ type: 'saved', kind: 'note', name: answer.name, sid })),
      )
    }
    if (wants.task) {
      requests.push(
        call<{ name: string }>('crm.integrations.api.add_task_to_call_log', { call_sid: sid, task }).then(
          (answer) => dispatch({ type: 'saved', kind: 'task', name: answer.name, sid }),
        ),
      )
    }
    if (!requests.length) return
    setSaving(true)
    void Promise.all(requests.map((request) => request.catch((error) => showRefusal(error)))).finally(
      () => setSaving(false),
    )
  }

  // `makeOutgoingCall`: the panel opens on the answer; a refusal shows the backend's sentence.
  const makeCall = useCallback((number: string) => {
    // No number sends no `to_number`, as Vue's `makeCall(doc.mobile_no)` with none: the backend
    // then refuses with "to_number is required" before anything else.
    call<{ CallSid?: string }>('crm.integrations.exotel.handler.make_a_call', { to_number: number || undefined })
      .then((answer) => dispatch({ type: 'calling', number, sid: String(answer?.CallSid ?? '') }))
      .catch((error) => toast.error(errorMessage(error)))
  }, [])

  // The named record's permissions route decides whether the button is drawn (T8).
  const named = callRecord(contact.data)
  const recordLink = callRecordLink(
    named,
    useRecordPermissions(named?.doctype ?? '', named?.name ?? '', { enabled: Boolean(named) }),
  )

  const openRecord = () => {
    if (recordLink?.label === 'Deal') void navigate({ to: '/deals/$dealId', params: { dealId: recordLink.name } })
    else if (recordLink) void navigate({ to: '/leads/$leadId', params: { leadId: recordLink.name } })
  }

  return {
    state,
    dispatch,
    contact: contact.data,
    elapsed: elapsedSeconds(state, now),
    saving,
    save,
    openRecord,
    recordLink,
    offered,
    makeCall,
  }
}

/** The minimised call, above the page (Vue draws it in the header's right-hand end). */
export function CallPill({ panel }: { panel: CallPanelController }) {
  if (panel.state.shown !== 'pill') return null
  return <CallPillView {...panel} />
}

/** The popup, wherever it was dragged to. */
export function CallPopup({ panel }: { panel: CallPanelController }) {
  if (panel.state.shown !== 'popup') return null
  return <CallPopupView {...panel} />
}

type ViewProps = Pick<CallPanelController, 'state' | 'dispatch' | 'contact' | 'elapsed'>

export function CallPillView({ state, dispatch, contact, elapsed }: ViewProps) {
  return (
    <div className="flex shrink-0 justify-end border-b border-outline-gray-1 px-5 py-1.5" data-testid="call-pill-bar">
      <button
        type="button"
        data-testid="call-pill"
        className="flex cursor-pointer select-none items-center justify-between gap-1 rounded-full bg-gray-900 px-2 py-[7px] text-base text-gray-50"
        onClick={() => dispatch({ type: 'toggle' })}
      >
        <span className="mr-1 flex size-5 shrink-0 items-center justify-center rounded-full bg-gray-700">
          {contact?.image ? (
            <Avatar image={contact.image} label={contact.full_name} size="sm" />
          ) : (
            <User className="size-3" />
          )}
        </span>
        <span data-testid="call-contact-name">{displayName(contact, state.number)}</span>
        <span>·</span>
        <StatusText status={state.status} elapsed={elapsed} duration={state.duration} />
      </button>
    </div>
  )
}

export function CallPopupView({
  state,
  dispatch,
  contact,
  elapsed,
  saving,
  save,
  openRecord,
  recordLink,
}: ViewProps & Pick<CallPanelController, 'saving' | 'save' | 'openRecord' | 'recordLink'>) {
  const drag = useRef<{ dx: number; dy: number } | null>(null)
  const action = footerAction(state)
  const name = displayName(contact, state.number)
  const mobile = contact?.mobile_no || state.number

  return (
    <div
      data-testid="call-popup"
      className="fixed z-30 flex min-h-44 w-[280px] flex-col gap-2 rounded-xl bg-gray-900 p-4 pt-2.5 text-gray-50 shadow-2xl"
      style={{ left: state.position.x, top: state.position.y }}
      onClick={(event) => event.stopPropagation()}
    >
      <div
        className="flex cursor-move select-none touch-none items-center justify-between gap-1 text-base"
        data-testid="call-popup-header"
        // `useDraggable` on the header: the popup follows the pointer from where it was taken.
        onPointerDown={(event) => {
          if ((event.target as HTMLElement).closest('button')) return
          event.preventDefault()
          drag.current = { dx: event.clientX - state.position.x, dy: event.clientY - state.position.y }
          event.currentTarget.setPointerCapture?.(event.pointerId)
        }}
        onPointerMove={(event) => {
          if (!drag.current) return
          dispatch({ type: 'move', position: { x: event.clientX - drag.current.dx, y: event.clientY - drag.current.dy } })
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      >
        <div className="flex items-center gap-2 truncate">
          {state.pane !== 'none' ? (
            <div className="flex items-center gap-3 truncate">
              <ContactMark contact={contact} size="size-7" />
              <div className="flex flex-col gap-1 overflow-hidden text-base leading-4">
                <div className="truncate font-medium" data-testid="call-contact-name">
                  {name}
                </div>
                <div className="text-gray-400">
                  {state.status === 'In progress' ? (
                    <span>
                      <span>{mobile}</span>
                      <span> · </span>
                      <span data-testid="call-timer">{formatDuration(elapsed)}</span>
                    </span>
                  ) : (
                    <StatusText status={state.status} elapsed={elapsed} duration={state.duration} />
                  )}
                </div>
              </div>
            </div>
          ) : (
            <StatusText status={state.status} elapsed={elapsed} duration={state.duration} />
          )}
        </div>
        <div className="flex">
          <Tooltip text="Minimize">
            <button
              type="button"
              aria-label="Minimize"
              data-testid="call-minimise"
              className="grid size-8 shrink-0 place-items-center rounded hover:bg-gray-800"
              onClick={() => dispatch({ type: 'toggle' })}
            >
              <Minimize2 className="size-4" />
            </button>
          </Tooltip>
          {canClose(state.status) ? (
            <button
              type="button"
              aria-label="Close"
              data-testid="call-close"
              className="grid size-8 shrink-0 place-items-center rounded hover:bg-gray-800"
              onClick={() => dispatch({ type: 'close' })}
            >
              <X className="size-4" />
            </button>
          ) : null}
        </div>
      </div>

      <div className="flex-1">
        {state.pane === 'note' ? (
          <div data-testid="call-note">
            <RichTextEditor
              value={state.note.content}
              placeholder="Take a note..."
              onChange={(content) => dispatch({ type: 'note', content })}
              className="mt-1"
              contentClassName="h-[290px] overflow-auto"
            />
          </div>
        ) : state.pane === 'task' ? (
          <TaskPanel task={state.task} onChange={(patch) => dispatch({ type: 'task', patch })} />
        ) : (
          <div className="flex items-center gap-3">
            <ContactMark contact={contact} size="size-8" />
            {contact?.full_name ? (
              <div className="flex flex-col gap-1">
                <div className="text-lg font-medium leading-5" data-testid="call-contact-name">
                  {contact.full_name}
                </div>
                <div className="text-base leading-4 text-gray-400" data-testid="call-number">
                  {mobile}
                </div>
              </div>
            ) : (
              <div className="text-lg font-medium leading-5" data-testid="call-number">
                {mobile}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="flex justify-between gap-2">
        <div className="flex gap-2">
          <PanelButton label="Add a Note" testId="call-note-button" active={state.pane === 'note'} onClick={() => dispatch({ type: 'pane', pane: 'note' })}>
            <StickyNote className="size-4" />
          </PanelButton>
          <PanelButton label="Add a Task" testId="call-task-button" active={state.pane === 'task'} onClick={() => dispatch({ type: 'pane', pane: 'task' })}>
            <ListTodo className="size-4" />
          </PanelButton>
          {recordLink ? (
            <button
              type="button"
              data-testid="call-record-link"
              className="flex h-8 items-center gap-1.5 rounded bg-gray-800 px-3 text-base hover:bg-gray-700"
              onClick={openRecord}
            >
              {recordLink.label}
              <ArrowUpRight className="size-4" />
            </button>
          ) : null}
        </div>
        {action ? (
          <Button
            size="md"
            data-testid="call-save"
            className="bg-white text-gray-900 hover:bg-gray-200"
            loading={saving}
            onClick={save}
          >
            {action === 'update' ? 'Update' : 'Save'}
          </Button>
        ) : null}
      </div>
    </div>
  )
}

/** `TaskPanel.vue`: title, description, status, priority, assignee and due date. */
function TaskPanel({ task, onChange }: { task: CallTask; onChange: (patch: Partial<CallTask>) => void }) {
  const meta = useDoctypeMeta('CRM Task')
  const fields = meta.data?.docs?.find((doc) => doc.name === 'CRM Task')?.fields
  const { users, getUser } = useUsers()
  const person = (name: string) => (
    <span className="flex items-center gap-1.5">
      <Avatar image={getUser(name).user_image} label={getUser(name).full_name} size="xs" />
      <span className="truncate">{getUser(name).full_name}</span>
    </span>
  )

  return (
    <div className="flex flex-col gap-2 text-base" data-testid="call-task">
      <Input
        placeholder="Schedule a task..."
        value={task.title}
        data-testid="call-task-title"
        className="border-none bg-transparent px-0 text-gray-50 placeholder:text-gray-500 focus-visible:ring-0"
        onChange={(event) => onChange({ title: event.target.value })}
      />
      <RichTextEditor
        value={task.description}
        placeholder="Add description..."
        onChange={(description) => onChange({ description })}
        contentClassName="h-[110px] overflow-auto"
      />
      <div className="flex gap-2">
        <Choice
          label="Status"
          value={task.status}
          options={taskStatuses(fields)}
          icon={(value) => <TaskStatusIcon status={value} className="text-current" />}
          onPick={(status) => onChange({ status })}
        />
        <Choice
          label="Priority"
          value={task.priority}
          options={taskPriorities(fields)}
          icon={(value) => <TaskPriorityIcon priority={value} />}
          onPick={(priority) => onChange({ priority })}
        />
      </div>
      {/* `TaskPanel.vue`'s `.user button`: a gray-9 button with light text, as the panel's
          other controls; the picker's own trigger is drawn for a light page. */}
      <LinkCombobox
        doctype="User"
        value={task.assigned_to}
        filters={{ name: ['in', users.map((user) => user.name)], ignore_user_type: 1 }}
        renderOption={person}
        onChange={(value) => onChange({ assigned_to: value ?? '' })}
      >
        <button
          type="button"
          data-testid="call-task-assignee"
          className="flex h-7 w-full items-center gap-1.5 rounded bg-gray-800 px-2 text-left text-sm text-gray-50 hover:bg-gray-700"
        >
          <span className="min-w-0 flex-1 truncate" data-testid="call-task-assignee-name">
            {task.assigned_to ? person(task.assigned_to) : <span className="text-gray-400">John Doe</span>}
          </span>
          <ChevronDown className="size-3.5 shrink-0 text-gray-400" />
        </button>
      </LinkCombobox>
      <input
        type="datetime-local"
        aria-label="Due date"
        data-testid="call-task-due"
        className="h-7 w-48 rounded bg-gray-800 px-2 text-sm text-gray-50 [color-scheme:dark]"
        value={toLocalInput(task.due_date)}
        onChange={(event) =>
          onChange({ due_date: event.target.value ? new Date(event.target.value).toISOString() : '' })
        }
      />
    </div>
  )
}

function Choice({
  label,
  value,
  options,
  icon,
  onPick,
}: {
  label: string
  value: string
  options: string[]
  icon: (value: string) => React.ReactNode
  onPick: (value: string) => void
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={label}
          data-testid={`call-task-${label.toLowerCase()}`}
          className="flex h-7 items-center gap-1.5 rounded bg-gray-800 px-2 text-sm hover:bg-gray-700"
        >
          {icon(value)}
          {value}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {options.map((option) => (
          <DropdownMenuItem key={option} onSelect={() => onPick(option)}>
            {icon(option)}
            {option}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function PanelButton({
  label,
  testId,
  active,
  onClick,
  children,
}: {
  label: string
  testId: string
  active: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <Tooltip text={label}>
      <button
        type="button"
        aria-label={label}
        aria-pressed={active}
        data-testid={testId}
        className="grid size-8 place-items-center rounded bg-gray-800 hover:bg-gray-700"
        onClick={onClick}
      >
        {children}
      </button>
    </Tooltip>
  )
}

function ContactMark({ contact, size }: { contact: CallContact | undefined; size: string }) {
  if (contact?.image) return <Avatar image={contact.image} label={contact.full_name} className={cn(size, 'shrink-0')} />
  return (
    <span className={cn('flex shrink-0 items-center justify-center rounded-full bg-gray-700', size)}>
      <User className="size-3" />
    </span>
  )
}

/** The status, the timer while in progress, and the ended or unanswered call in red, blinking. */
function StatusText({ status, elapsed, duration }: { status: CallStatus | undefined; elapsed: number; duration?: number }) {
  if (status === 'In progress') {
    return (
      <span data-testid="call-status" data-status={status}>
        <span data-testid="call-timer">{formatDuration(elapsed)}</span>
      </span>
    )
  }
  if (canClose(status)) {
    return (
      <span data-testid="call-status" data-status={status} className="call-blink text-red-500">
        <span>{status}</span>
        {status === 'Call ended' && duration !== undefined ? (
          <span>
            <span> · </span>
            <span data-testid="call-duration">{formatDuration(duration)}</span>
          </span>
        ) : null}
      </span>
    )
  }
  return (
    <span data-testid="call-status" data-status={status ?? ''}>
      {status ?? ''}
    </span>
  )
}

function displayName(contact: CallContact | undefined, number: string): string {
  return contact?.full_name || contact?.mobile_no || number
}
