import { exotelCallStatus, type CallStatus, type ExotelCallPayload } from './callStatus'

/**
 * The call panel's state (`ExotelCallUI.vue`) as a reducer the unit tests drive with the
 * `exotel_call` events the backend publishes.
 *
 * `exotel_call` goes to every signed-in socket (`backend_v2/integrations/exotel.py`), so which
 * events the panel takes is decided here: nothing unless Exotel is enabled; with no call
 * showing, an event for the signed-in user opens it; with a call showing, that call's events
 * change it and a new incoming call for the signed-in user opens the popup for that call, even
 * from the pill; any other event is ignored (Vue lets any call's event overwrite the open popup;
 * VUE_DIVERGENCES 66). A call this user places (`calling`) opens it on `make_a_call`'s answer.
 */

export type CallPane = 'none' | 'note' | 'task'

/** `note` in `ExotelCallUI.vue`: the name once saved, and the editor's HTML. */
export type CallNote = { name: string; content: string }

/** `task` in `ExotelCallUI.vue`, with Vue's defaults (status Backlog, priority Low). */
export type CallTask = {
  name: string
  title: string
  description: string
  assigned_to: string
  due_date: string
  status: string
  priority: string
}

export type Position = { x: number; y: number }

export type CallPanelState = {
  /** The call the panel follows (`CallSid`). */
  sid: string
  status: CallStatus | undefined
  /** The other party's number, looked up for the contact. */
  number: string
  /** `showCallPopup` / `showSmallCallPopup`: the popup, the header's pill, or neither. */
  shown: 'none' | 'popup' | 'pill'
  /** When the timer started (ms), while the call is in progress. */
  timerStartedAt: number | null
  /** Seconds, once the call has ended. */
  duration?: number
  pane: CallPane
  note: CallNote
  task: CallTask
  /** What changed since it was last saved, the note and the task each (Vue has one `dirty` for both). */
  dirty: { note: boolean; task: boolean }
  /** The popup's top-left corner (`useDraggable`'s `style`). */
  position: Position
}

export type CallPanelAction =
  | { type: 'event'; payload: unknown; user: string | null; exotel: boolean; now: number }
  | { type: 'calling'; number: string; sid: string }
  | { type: 'toggle' }
  | { type: 'close' }
  | { type: 'pane'; pane: Exclude<CallPane, 'none'> }
  | { type: 'move'; position: Position }
  | { type: 'note'; content: string }
  | { type: 'task'; patch: Partial<Omit<CallTask, 'name'>> }
  /** `sent`: what the request carried, so words typed while it was on its way still count as changed. */
  | { type: 'saved'; kind: 'note'; name: string; sid: string; sent: CallNote }
  | { type: 'saved'; kind: 'task'; name: string; sid: string; sent: CallTask }

export const emptyNote = (): CallNote => ({ name: '', content: '' })

export const emptyTask = (): CallTask => ({
  name: '',
  title: '',
  description: '',
  assigned_to: '',
  due_date: '',
  status: 'Backlog',
  priority: 'Low',
})

/** `useDraggable`'s `initialValue`: `{ x: width - 350, y: height - 250 }`. */
export function initialPosition(width: number, height: number): Position {
  return { x: width - 350, y: height - 250 }
}

export function initialCallPanel(position: Position): CallPanelState {
  return {
    sid: '',
    status: undefined,
    number: '',
    shown: 'none',
    timerStartedAt: null,
    duration: undefined,
    pane: 'none',
    note: emptyNote(),
    task: emptyTask(),
    dirty: { note: false, task: false },
    position,
  }
}

type IntegrationsAnswer = { integrations?: Record<string, unknown>; default_calling_medium?: unknown } | null

/** `is_call_integration_enabled`'s answer names Exotel as enabled. */
export function exotelEnabled(answer: unknown): boolean {
  return (answer as IntegrationsAnswer)?.integrations?.exotel === true
}

/**
 * A call may be offered and placed: Exotel is enabled, and `CallUI.vue` `makeCall` would not
 * place a Twilio call instead (Twilio enabled and the user's default medium Twilio). Twilio's
 * in-browser phone is not built, so there nothing is offered.
 */
export function callsOffered(answer: unknown): boolean {
  const twilioDefault =
    (answer as IntegrationsAnswer)?.integrations?.twilio === true &&
    (answer as IntegrationsAnswer)?.default_calling_medium === 'Twilio'
  return exotelEnabled(answer) && !twilioDefault
}

/**
 * What the panel does with one `exotel_call` event: `open` it for an event of the signed-in
 * user's when no call is showing, or for a new incoming call of theirs over a call that shows;
 * `update` it with an event of its own call; or `ignore` the event.
 */
export function callEventDecision(
  state: Pick<CallPanelState, 'shown' | 'sid'>,
  payload: unknown,
  user: string | null,
  exotel: boolean,
): 'open' | 'update' | 'ignore' {
  if (!exotel || !payload || typeof payload !== 'object') return 'ignore'
  const event = payload as ExotelCallPayload
  const forMe = Boolean(user && event.AgentEmail && event.AgentEmail === user)
  if (state.shown === 'none') return forMe ? 'open' : 'ignore'
  if ((event.CallSid ?? '') === state.sid) return 'update'
  // Over a call that shows, only the event that rings a new call (Vue's "Incoming call", the one
  // event that changes its number while shown) opens it: a late event of an earlier call does not.
  return forMe && exotelCallStatus(event).status === 'Incoming call' ? 'open' : 'ignore'
}

/** The close X: once the call has ended or was not answered. */
export function canClose(status: CallStatus | undefined): boolean {
  return status === 'Call ended' || status === 'No answer'
}

/** A note with text in it: the editor's empty document is `<p></p>`. */
export function noteHasContent(content: string): boolean {
  return Boolean(content) && content !== '<p></p>'
}

/**
 * The footer's button: Save while neither the note nor the task is saved and there is a note or a
 * task title; once one is, Update while either has something to send: a change to a saved one, or
 * one that is not saved yet, whose request was refused, say (VUE_DIVERGENCES 84). Else none.
 */
export function footerAction(state: Pick<CallPanelState, 'note' | 'task' | 'dirty'>): 'update' | 'save' | null {
  const { note, task, dirty } = state
  const noteToSend = dirty.note && Boolean(note.name || noteHasContent(note.content))
  const taskToSend = dirty.task && Boolean(task.name || task.title)
  if (!noteToSend && !taskToSend) return null
  return note.name || task.name ? 'update' : 'save'
}

/** The same fields, whatever the name: a first save gives the task one. */
function sameTask(a: CallTask, b: CallTask): boolean {
  return (Object.keys(a) as (keyof CallTask)[]).every((key) => key === 'name' || a[key] === b[key])
}

/** What Save and Update send: the note when it has text, the task when it has a title. */
export function savesFor(state: Pick<CallPanelState, 'note' | 'task'>): { note: boolean; task: boolean } {
  return { note: noteHasContent(state.note.content), task: Boolean(state.task.title) }
}

/** The timer's seconds: `CountUpTimer.vue` counts from its start. */
export function elapsedSeconds(state: Pick<CallPanelState, 'timerStartedAt'>, now: number): number {
  return state.timerStartedAt === null ? 0 : Math.max(0, Math.floor((now - state.timerStartedAt) / 1000))
}

/** `updateWindowHeight`: the popup moves up 224 px as a pane opens and back down as it closes. */
function shiftForPane(position: Position, opening: boolean): Position {
  let y = opening ? position.y - 224 : position.y + 224
  if (y < 0) y = 10
  return { ...position, y }
}

function applyStatus(state: CallPanelState, event: ExotelCallPayload, now: number): CallPanelState {
  const result = exotelCallStatus(event)
  const next = { ...state }
  // An event the states do not name keeps the last status rather than blanking the panel.
  if (result.status) next.status = result.status
  if (result.phoneNumber) next.number = result.phoneNumber
  if (result.timer === 'start' && next.timerStartedAt === null) next.timerStartedAt = now
  if (result.timer === 'stop') next.timerStartedAt = null
  if (result.durationSeconds !== undefined) next.duration = result.durationSeconds
  return next
}

export function callPanelReducer(state: CallPanelState, action: CallPanelAction): CallPanelState {
  switch (action.type) {
    case 'event': {
      const decision = callEventDecision(state, action.payload, action.user, action.exotel)
      if (decision === 'ignore') return state
      const event = action.payload as ExotelCallPayload
      if (decision === 'open') {
        const opened: CallPanelState = {
          ...initialCallPanel(state.position),
          sid: event.CallSid ?? '',
          number: event.CallFrom || event.From || '',
          shown: 'popup',
        }
        return applyStatus(opened, event, action.now)
      }
      return applyStatus(state, event, action.now)
    }
    case 'calling':
      // `makeOutgoingCall`'s success: the answer's `CallSid` becomes the panel's call, so its
      // status events follow it and the note and task go to its log. A call placed while another
      // shows replaces it, as in Vue; the note and task start empty (Vue keeps the old call's).
      return {
        ...initialCallPanel(state.position),
        sid: action.sid,
        number: action.number,
        status: 'Calling...',
        shown: 'popup',
      }
    case 'toggle':
      if (state.shown === 'none') return state
      return { ...state, shown: state.shown === 'popup' ? 'pill' : 'popup' }
    case 'close':
      if (!canClose(state.status)) return state
      return initialCallPanel(state.position)
    case 'pane': {
      // `showNoteWindow` / `showTaskWindow`: toggles one pane and closes the other; the popup
      // moves only when no pane was open or the last one closes.
      const other = action.pane === 'note' ? 'task' : 'note'
      const opening = state.pane !== action.pane
      const position = state.pane === other ? state.position : shiftForPane(state.position, opening)
      return { ...state, pane: opening ? action.pane : 'none', position }
    }
    case 'move':
      return { ...state, position: action.position }
    case 'note':
      if (action.content === state.note.content) return state
      return { ...state, note: { ...state.note, content: action.content }, dirty: { ...state.dirty, note: true } }
    case 'task':
      return { ...state, task: { ...state.task, ...action.patch }, dirty: { ...state.dirty, task: true } }
    case 'saved':
      // An answer that lands after its call was closed belongs to no panel.
      if (action.sid !== state.sid || state.shown === 'none') return state
      return action.kind === 'note'
        ? {
            ...state,
            note: { ...state.note, name: action.name },
            dirty: { ...state.dirty, note: state.note.content !== action.sent.content },
          }
        : {
            ...state,
            task: { ...state.task, name: action.name },
            dirty: { ...state.dirty, task: !sameTask(state.task, action.sent) },
          }
  }
}

/** The record the call panel's Deal / Lead button names: the contact's deal, else the lead. */
export type CallRecord = { doctype: 'CRM Deal' | 'CRM Lead'; name: string; label: 'Deal' | 'Lead' }

export function callRecord(contact: { deal?: string; lead?: string } | undefined): CallRecord | null {
  if (contact?.deal) return { doctype: 'CRM Deal', name: contact.deal, label: 'Deal' }
  if (contact?.lead) return { doctype: 'CRM Lead', name: contact.lead, label: 'Lead' }
  return null
}

/**
 * Whether the Deal / Lead button is drawn (docs/react/PERMISSIONS.md T8): only once the named
 * record's permissions route has answered that this user may read it. It is a link to the
 * record, so it is not offered while that is unknown, nor when the route refuses (403) or the
 * record is missing (404). Vue draws it whenever the lookup names one (VUE_DIVERGENCES 71).
 */
export function callRecordLink(
  record: CallRecord | null,
  permissions: { can: (action: 'read') => boolean },
): CallRecord | null {
  return record && permissions.can('read') ? record : null
}
