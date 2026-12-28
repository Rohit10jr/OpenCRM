import { describe, expect, it } from 'vitest'
import { readPermissions } from '@/permissions/recordPermissions'
import {
  callEventDecision,
  callRecord,
  callRecordLink,
  callPanelReducer,
  callsOffered,
  canClose,
  elapsedSeconds,
  emptyTask,
  exotelEnabled,
  footerAction,
  initialCallPanel,
  initialPosition,
  noteHasContent,
  savesFor,
  type CallPanelAction,
  type CallPanelState,
} from './callPanelState'

/**
 * Which `exotel_call` events the panel takes, and the panel's states (`ExotelCallUI.vue`), with
 * the payloads `backend_v2/integrations/exotel.py` publishes as Exotel sends them.
 */

const ME = 'ada@example.com'
/** The answer to a save sent with `from`'s note and task. */
const saved = (kind: 'note' | 'task', name: string, sid: string, from: CallPanelState): CallPanelAction =>
  kind === 'note' ? { type: 'saved', kind, name, sid, sent: from.note } : { type: 'saved', kind, name, sid, sent: from.task }
const incoming = (sid: string, agent = ME) => ({
  CallSid: sid,
  EventType: 'Dial',
  Direction: 'incoming',
  Status: 'busy',
  CallFrom: '+1 555 0710',
  From: '+1 555 0710',
  AgentEmail: agent,
})
const ringing = (sid: string) => ({
  CallSid: sid,
  EventType: 'answered',
  Direction: 'outbound-api',
  Status: 'in-progress',
  'Legs[0][Status]': 'in-progress',
  'Legs[1][Status]': '',
})
const inProgress = (sid: string) => ({ ...ringing(sid), 'Legs[1][Status]': 'in-progress' })
const completed = (sid: string, seconds = '42') => ({
  CallSid: sid,
  EventType: 'terminal',
  Direction: 'outbound-api',
  Status: 'completed',
  'Legs[0][OnCallDuration]': seconds,
})
const incomingEnded = (sid: string) => ({
  CallSid: sid,
  Direction: 'incoming',
  CallType: 'completed',
  DialCallStatus: 'completed',
  DialCallDuration: '65',
  AgentEmail: ME,
})
const incomingMissed = (sid: string) => ({
  CallSid: sid,
  Direction: 'incoming',
  CallType: 'incomplete',
  DialCallStatus: 'no-answer',
  AgentEmail: ME,
})

const start = () => initialCallPanel(initialPosition(1280, 800))
function run(events: unknown[], { user = ME, exotel = true, state = start(), now = 1_000_000 } = {}) {
  return events.reduce<CallPanelState>(
    (current, payload, index) =>
      callPanelReducer(current, { type: 'event', payload, user, exotel, now: now + index * 1000 }),
    state,
  )
}

describe('exotelEnabled (`is_call_integration_enabled`)', () => {
  it('is Exotel being on, and nothing else', () => {
    expect(exotelEnabled({ integrations: { twilio: false, exotel: true } })).toBe(true)
    expect(exotelEnabled({ integrations: { twilio: true, exotel: false } })).toBe(false)
    expect(exotelEnabled({ integrations: {} })).toBe(false)
    expect(exotelEnabled(undefined)).toBe(false)
  })
})

describe('callsOffered: CallUI.vue makeCall would place an Exotel call', () => {
  const answer = (exotel: boolean, twilio: boolean, medium: string | null = null) => ({
    integrations: { twilio, exotel },
    default_calling_medium: medium,
  })
  it('is offered with Exotel on, unless Twilio is on and the default medium', () => {
    expect(callsOffered(answer(true, false))).toBe(true)
    expect(callsOffered(answer(true, false, 'Twilio'))).toBe(true)
    expect(callsOffered(answer(true, true, 'Exotel'))).toBe(true)
    expect(callsOffered(answer(true, true, 'Twilio'))).toBe(false)
  })
  it('is offered with both on and no default (React shows no medium dialog)', () => {
    expect(callsOffered(answer(true, true))).toBe(true)
  })
  it('is not offered with Exotel off', () => {
    expect(callsOffered(answer(false, true))).toBe(false)
    expect(callsOffered(answer(false, true, 'Exotel'))).toBe(false)
    expect(callsOffered(answer(false, false))).toBe(false)
    expect(callsOffered(undefined)).toBe(false)
  })
  it('leaves incoming calls to exotelEnabled: both on, default Twilio, Exotel is still enabled', () => {
    expect(exotelEnabled(answer(true, true, 'Twilio'))).toBe(true)
  })
})

describe('callEventDecision: which events the panel takes', () => {
  it('takes nothing at all while Exotel is not enabled', () => {
    expect(callEventDecision(start(), incoming('A'), ME, false)).toBe('ignore')
    expect(run([incoming('A')], { exotel: false }).shown).toBe('none')
  })

  it('opens for an incoming call whose agent is the signed-in user', () => {
    expect(callEventDecision(start(), incoming('A'), ME, true)).toBe('open')
  })

  it("ignores another user's call while nothing shows", () => {
    expect(callEventDecision(start(), incoming('A', 'grace@example.com'), ME, true)).toBe('ignore')
    expect(callEventDecision(start(), ringing('A'), ME, true)).toBe('ignore')
    expect(callEventDecision(start(), incoming('A'), null, true)).toBe('ignore')
    expect(callEventDecision(start(), { ...incoming('A'), AgentEmail: '' }, '', true)).toBe('ignore')
  })

  it("follows its own call once one shows, the pill included, and no other call's status (Vue lets any call's event overwrite it)", () => {
    const shown = run([incoming('A')])
    expect(callEventDecision(shown, ringing('A'), ME, true)).toBe('update')
    expect(callEventDecision(shown, ringing('B'), ME, true)).toBe('ignore')
    expect(callEventDecision(shown, incomingEnded('B'), ME, true)).toBe('ignore')
    const pill = callPanelReducer(shown, { type: 'toggle' })
    expect(callEventDecision(pill, ringing('B'), ME, true)).toBe('ignore')
    expect(callEventDecision(pill, completed('A'), ME, true)).toBe('update')
  })

  it('opens for a new incoming call for this user while another shows, as Vue; not for another user\'s', () => {
    const shown = run([incoming('A')])
    expect(callEventDecision(shown, incoming('B'), ME, true)).toBe('open')
    expect(callEventDecision(shown, incoming('B', 'grace@example.com'), ME, true)).toBe('ignore')
    expect(callEventDecision(shown, incoming('B'), null, true)).toBe('ignore')
    expect(callEventDecision(shown, incoming('B'), ME, false)).toBe('ignore')
  })

  it('ignores a payload that is not an object', () => {
    expect(callEventDecision(start(), null, ME, true)).toBe('ignore')
    expect(callEventDecision(start(), 'call', ME, true)).toBe('ignore')
  })
})

describe('callPanelReducer: the states', () => {
  it('opens the popup as an incoming call, with the caller number', () => {
    const state = run([incoming('A')])
    expect(state).toMatchObject({ shown: 'popup', sid: 'A', status: 'Incoming call', number: '+1 555 0710' })
  })

  it('takes the number from CallFrom, then From', () => {
    expect(run([{ ...incoming('A'), CallFrom: '', From: '+1 555 0711' }]).number).toBe('+1 555 0711')
  })

  it('goes ringing → in progress (timer from that moment) → ended (duration, timer stopped)', () => {
    const now = 5_000_000
    let state = run([incoming('A'), ringing('A')], { now })
    expect(state.status).toBe('Ringing...')
    expect(state.timerStartedAt).toBeNull()
    state = run([inProgress('A')], { state, now: now + 10_000 })
    expect(state.status).toBe('In progress')
    expect(state.timerStartedAt).toBe(now + 10_000)
    expect(elapsedSeconds(state, now + 17_400)).toBe(7)
    // A second in-progress event does not restart the count.
    state = run([inProgress('A')], { state, now: now + 12_000 })
    expect(state.timerStartedAt).toBe(now + 10_000)
    state = run([completed('A', '42')], { state, now: now + 52_000 })
    expect(state).toMatchObject({ status: 'Call ended', duration: 42, timerStartedAt: null })
    expect(elapsedSeconds(state, now + 60_000)).toBe(0)
  })

  it("leaves the panel as it is on another call's status event, or another user's incoming call", () => {
    const before = run([incoming('A'), inProgress('A')])
    const after = run([completed('B'), incoming('B', 'grace@example.com'), ringing('B')], { state: before })
    expect(after).toBe(before)
  })

  it('keeps the last status on an event its states do not name', () => {
    const state = run([incoming('A'), { CallSid: 'A', EventType: 'something-else' }])
    expect(state.status).toBe('Incoming call')
  })

  it('ends an incoming call with its duration, and reads an unanswered one as No answer', () => {
    expect(run([incoming('A'), incomingEnded('A')])).toMatchObject({ status: 'Call ended', duration: 65 })
    expect(run([incoming('A'), incomingMissed('A')]).status).toBe('No answer')
  })

  it("a new incoming call for this user over an ended call opens the popup for it, with an empty note and task", () => {
    let state = run([incoming('A'), inProgress('A'), completed('A')])
    state = callPanelReducer(state, { type: 'note', content: '<p>Spoke to them</p>' })
    state = callPanelReducer(state, saved('note', 'N-1', 'A', state))
    state = callPanelReducer(state, { type: 'task', patch: { title: 'Call back' } })
    state = callPanelReducer(state, { type: 'pane', pane: 'task' })
    const next = run([{ ...incoming('B'), CallFrom: '+1 555 0799', From: '+1 555 0799' }], { state })
    expect(next).toMatchObject({
      shown: 'popup',
      sid: 'B',
      status: 'Incoming call',
      number: '+1 555 0799',
      timerStartedAt: null,
      duration: undefined,
      pane: 'none',
      note: { name: '', content: '' },
      task: emptyTask(),
      dirty: { note: false, task: false },
    })
    expect(next.position).toEqual(state.position)
    // A save answered for the earlier call belongs to no panel.
    expect(callPanelReducer(next, saved('task', 'T-1', 'A', next))).toBe(next)
  })

  it("over the pill it opens the popup for the new call; another user's incoming call, or the earlier call's late event, leaves the pill", () => {
    const pill = callPanelReducer(run([incoming('A'), incomingEnded('A')]), { type: 'toggle' })
    expect(pill.shown).toBe('pill')
    expect(run([incoming('B', 'grace@example.com'), incomingMissed('OLD')], { state: pill })).toBe(pill)
    expect(run([incoming('B')], { state: pill })).toMatchObject({ shown: 'popup', sid: 'B', status: 'Incoming call' })
  })

  it('minimises to the pill and restores by the same toggle', () => {
    const popup = run([incoming('A')])
    const pill = callPanelReducer(popup, { type: 'toggle' })
    expect(pill.shown).toBe('pill')
    expect(callPanelReducer(pill, { type: 'toggle' }).shown).toBe('popup')
    expect(callPanelReducer(start(), { type: 'toggle' }).shown).toBe('none')
  })

  it('closes only once the call has ended or was not answered, resetting the note and the task', () => {
    let state = run([incoming('A')])
    state = callPanelReducer(state, { type: 'note', content: '<p>Called back</p>' })
    state = callPanelReducer(state, { type: 'task', patch: { title: 'Send the quote', priority: 'High' } })
    expect(canClose(state.status)).toBe(false)
    expect(callPanelReducer(state, { type: 'close' })).toBe(state)
    state = run([incomingEnded('A')], { state })
    const closed = callPanelReducer(state, { type: 'close' })
    expect(closed).toMatchObject({ shown: 'none', sid: '', status: undefined, note: { name: '', content: '' }, task: emptyTask(), pane: 'none' })
    // The next call for this user opens a fresh panel where the last one was.
    expect(closed.position).toEqual(state.position)
    expect(canClose('No answer')).toBe(true)
    expect(canClose('Ringing...')).toBe(false)
  })

  it('moves the popup up 224 px when a pane opens and back when it closes, switching panes in place', () => {
    const state = run([incoming('A')])
    const y = state.position.y
    const note = callPanelReducer(state, { type: 'pane', pane: 'note' })
    expect(note).toMatchObject({ pane: 'note', position: { y: y - 224 } })
    const task = callPanelReducer(note, { type: 'pane', pane: 'task' })
    expect(task).toMatchObject({ pane: 'task', position: { y: y - 224 } })
    const closed = callPanelReducer(task, { type: 'pane', pane: 'task' })
    expect(closed).toMatchObject({ pane: 'none', position: { y } })
    const high = callPanelReducer({ ...state, position: { x: 5, y: 100 } }, { type: 'pane', pane: 'note' })
    expect(high.position).toEqual({ x: 5, y: 10 })
  })

  it('starts where useDraggable starts it, and moves where it is dragged', () => {
    expect(initialPosition(1280, 800)).toEqual({ x: 930, y: 550 })
    const moved = callPanelReducer(run([incoming('A')]), { type: 'move', position: { x: 12, y: 34 } })
    expect(moved.position).toEqual({ x: 12, y: 34 })
  })
})

describe('the note and the task: Save, then Update', () => {
  it('offers Save once there is a note or a task title, and saves whichever has content', () => {
    let state = run([incoming('A')])
    expect(footerAction(state)).toBeNull()
    state = callPanelReducer(state, { type: 'note', content: '<p></p>' })
    expect(footerAction(state)).toBeNull()
    state = callPanelReducer(state, { type: 'task', patch: { title: 'Send the quote' } })
    expect(footerAction(state)).toBe('save')
    expect(savesFor(state)).toEqual({ note: false, task: true })
    state = callPanelReducer(state, { type: 'note', content: '<p>Wants a demo</p>' })
    expect(savesFor(state)).toEqual({ note: true, task: true })
  })

  it('keeps the saved names, then offers Update only after a change', () => {
    let state = run([incoming('A')])
    state = callPanelReducer(state, { type: 'note', content: '<p>Wants a demo</p>' })
    state = callPanelReducer(state, { type: 'task', patch: { title: 'Send the quote' } })
    state = callPanelReducer(state, saved('note', 'NOTE-1', 'A', state))
    state = callPanelReducer(state, saved('task', 'TASK-1', 'A', state))
    expect(state.note.name).toBe('NOTE-1')
    expect(state.task.name).toBe('TASK-1')
    expect(footerAction(state)).toBeNull()
    state = callPanelReducer(state, { type: 'task', patch: { status: 'Todo' } })
    expect(footerAction(state)).toBe('update')
    state = callPanelReducer(state, saved('task', 'TASK-1', 'A', state))
    expect(footerAction(state)).toBeNull()
  })

  it('offers Update for the piece whose save was refused, and nothing once it is saved', () => {
    let state = run([incoming('A')])
    state = callPanelReducer(state, { type: 'note', content: '<p>Wants a demo</p>' })
    state = callPanelReducer(state, { type: 'task', patch: { title: 'Send the quote' } })
    state = callPanelReducer(state, saved('note', 'NOTE-1', 'A', state))
    expect(footerAction(state)).toBe('update')
    expect(savesFor(state)).toEqual({ note: true, task: true })
    state = callPanelReducer(state, saved('task', 'TASK-1', 'A', state))
    expect(footerAction(state)).toBeNull()
  })

  it('offers Update for what was typed while the save was on its way', () => {
    let state = run([incoming('A')])
    state = callPanelReducer(state, { type: 'note', content: '<p>Wants</p>' })
    const sent = state
    state = callPanelReducer(state, { type: 'note', content: '<p>Wants a demo</p>' })
    state = callPanelReducer(state, saved('note', 'NOTE-1', 'A', sent))
    expect(footerAction(state)).toBe('update')
    state = callPanelReducer(state, saved('note', 'NOTE-1', 'A', state))
    expect(footerAction(state)).toBeNull()
  })

  it('offers nothing for a task that has no title yet beside a saved note', () => {
    let state = run([incoming('A')])
    state = callPanelReducer(state, { type: 'note', content: '<p>Wants a demo</p>' })
    state = callPanelReducer(state, { type: 'task', patch: { description: '<p>x</p>' } })
    state = callPanelReducer(state, saved('note', 'NOTE-1', 'A', state))
    expect(footerAction(state)).toBeNull()
  })

  it('drops an answer for a call that is no longer shown', () => {
    const ended = run([incoming('A'), incomingEnded('A')])
    const closed = callPanelReducer(ended, { type: 'close' })
    expect(callPanelReducer(closed, saved('note', 'NOTE-1', 'A', closed))).toBe(closed)
    const other = run([incoming('B')], { state: closed })
    expect(callPanelReducer(other, saved('note', 'NOTE-1', 'A', other))).toBe(other)
  })

  it('starts a task as Vue does: Backlog, Low', () => {
    expect(emptyTask()).toMatchObject({ status: 'Backlog', priority: 'Low', title: '', assigned_to: '', due_date: '' })
  })

  it("reads the editor's empty document as no note", () => {
    expect(noteHasContent('')).toBe(false)
    expect(noteHasContent('<p></p>')).toBe(false)
    expect(noteHasContent('<p>x</p>')).toBe(true)
  })
})

describe('placing a call: ExotelCallUI.vue makeOutgoingCall', () => {
  const placed = (state = start(), sid = 'OUT-1') =>
    callPanelReducer(state, { type: 'calling', number: '+1 555 0720', sid })

  it("opens the popup reading Calling..., with the dialled number and the answer's CallSid", () => {
    expect(placed()).toMatchObject({
      shown: 'popup',
      sid: 'OUT-1',
      status: 'Calling...',
      number: '+1 555 0720',
      timerStartedAt: null,
      pane: 'none',
    })
    expect(canClose('Calling...')).toBe(false)
  })

  it("follows its own call's status events: ringing → in progress → ended", () => {
    let state = run([ringing('OUT-1')], { state: placed() })
    expect(state.status).toBe('Ringing...')
    state = run([inProgress('OUT-1')], { state, now: 2_000_000 })
    expect(state).toMatchObject({ status: 'In progress', timerStartedAt: 2_000_000 })
    state = run([completed('OUT-1', '42')], { state })
    expect(state).toMatchObject({ status: 'Call ended', duration: 42, number: '+1 555 0720' })
  })

  it("takes no other call's status event, nor another user's incoming call, while it shows", () => {
    const state = placed()
    expect(run([ringing('OTHER'), completed('OTHER'), incoming('IN-1', 'grace@example.com')], { state })).toBe(state)
  })

  it('a new incoming call for this user over "Calling..." opens the popup for the incoming call', () => {
    const state = callPanelReducer(placed(), { type: 'toggle' })
    expect(run([incoming('IN-1')], { state })).toMatchObject({ shown: 'popup', sid: 'IN-1', status: 'Incoming call', number: '+1 555 0710' })
  })

  it('a call placed while another shows replaces it, with an empty note and task', () => {
    let state = run([incoming('A'), inProgress('A')])
    state = callPanelReducer(state, { type: 'note', content: '<p>Spoke to them</p>' })
    state = callPanelReducer(state, { type: 'toggle' })
    const next = placed(state, 'OUT-2')
    expect(next).toMatchObject({ shown: 'popup', sid: 'OUT-2', status: 'Calling...', timerStartedAt: null, note: { name: '', content: '' }, task: emptyTask(), dirty: { note: false, task: false } })
    expect(next.position).toEqual(state.position)
    // A save answered for the old call belongs to no panel.
    expect(callPanelReducer(next, saved('note', 'N-1', 'A', next))).toBe(next)
  })
})

describe('the Deal / Lead button', () => {
  const ALL = { permissions: { read: true, write: true, delete: true } }

  it('names the contact\'s deal before a lead, and nothing for a bare number', () => {
    expect(callRecord({ deal: 'D1', lead: 'L1' })).toEqual({ doctype: 'CRM Deal', name: 'D1', label: 'Deal' })
    expect(callRecord({ lead: 'L1' })).toEqual({ doctype: 'CRM Lead', name: 'L1', label: 'Lead' })
    expect(callRecord({})).toBeNull()
    expect(callRecord(undefined)).toBeNull()
  })

  it('is drawn once the named record\'s permissions route answers that the user may read it', () => {
    const lead = callRecord({ lead: 'L1' })
    expect(callRecordLink(lead, readPermissions('success', ALL))).toEqual(lead)
  })

  it('is not drawn while that is unknown, nor when the route refuses or the record is missing', () => {
    const lead = callRecord({ lead: 'L1' })
    expect(callRecordLink(lead, readPermissions('pending', undefined))).toBeNull()
    expect(callRecordLink(lead, readPermissions('error', undefined))).toBeNull()
    expect(callRecordLink(lead, readPermissions('error', undefined, new Error('Network Error')))).toBeNull()
    expect(callRecordLink(null, readPermissions('success', ALL))).toBeNull()
  })
})
