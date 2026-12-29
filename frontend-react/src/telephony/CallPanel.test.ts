import { createElement, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/primitives'
import { listen } from '@/realtime/events'
import type { CrmSocket, SocketHandler } from '@/realtime/socket'
import { callPanelReducer, callRecord, initialCallPanel, initialPosition, type CallPanelState, type CallRecord } from './callPanelState'

vi.mock('@/api/client', () => ({
  call: vi.fn(() => Promise.resolve(null)),
  callGet: vi.fn(() => new Promise(() => {})),
  errorMessage: (_error: unknown, fallback = 'Something went wrong') => fallback,
}))

// The users directory reads through a store the server renderer cannot subscribe to.
vi.mock('@/list/useLookups', () => ({
  useUsers: () => ({ users: [], getUser: (name: string) => ({ name, full_name: name }) }),
}))

const { CallPillView, CallPopupView } = await import('./CallPanel')

/**
 * The panel as it is drawn after the `exotel_call` events a socket delivers: the events go
 * through the socket's handler (`listen`, what `useSocketEvent` registers) into the panel's
 * reducer, and the popup and the pill are drawn from the state they leave. There is no DOM in
 * these tests (`vitest.config.ts`), so the views are rendered to markup.
 */

const ME = 'ada@example.com'
const NUMBER = '+1 555 0710'

function fakeSocket() {
  const handlers = new Map<string, SocketHandler[]>()
  const socket: CrmSocket = {
    on(event, handler) {
      handlers.set(event, [...(handlers.get(event) ?? []), handler])
      return socket
    },
    off(event, handler) {
      handlers.set(event, (handlers.get(event) ?? []).filter((h) => h !== handler))
      return socket
    },
    emit: () => socket,
    close: () => {},
    connected: true,
  }
  const deliver = (event: string, payload: unknown) => (handlers.get(event) ?? []).forEach((h) => h(payload))
  return { socket, deliver }
}

/** A mounted panel: the state the socket's events leave, for a user and an Exotel switch. */
function mountPanel({ user = ME, exotel = true }: { user?: string; exotel?: boolean } = {}) {
  const { socket, deliver } = fakeSocket()
  let state: CallPanelState = initialCallPanel(initialPosition(1280, 800))
  let clock = 1_000_000
  const dispatch = (action: Parameters<typeof callPanelReducer>[1]) => {
    state = callPanelReducer(state, action)
  }
  const off = listen(socket, 'exotel_call', () => (payload) =>
    dispatch({ type: 'event', payload, user, exotel, now: clock }),
  )
  return {
    event: (payload: Record<string, string>, after = 0) => {
      clock += after
      deliver('exotel_call', payload)
    },
    dispatch,
    get state() {
      return state
    },
    off,
    /** The popup and the pill, as markup, `seconds` after the last event. */
    draw(
      seconds = 0,
      contact?: { full_name?: string; mobile_no?: string; deal?: string; lead?: string },
      recordLink: CallRecord | null = null,
    ) {
      const props = {
        state,
        dispatch,
        contact,
        elapsed: state.timerStartedAt === null ? 0 : seconds,
        saving: false,
        save: () => {},
        openRecord: () => {},
        recordLink,
      }
      const wrap = (element: ReactElement) =>
        renderToStaticMarkup(
          createElement(
            QueryClientProvider,
            { client: new QueryClient() },
            createElement(TooltipProvider, null, element),
          ),
        )
      return {
        popup: state.shown === 'popup' ? wrap(createElement(CallPopupView, props)) : '',
        pill: state.shown === 'pill' ? wrap(createElement(CallPillView, props)) : '',
      }
    },
  }
}

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
const incoming = (sid: string, agent = ME) => ({
  CallSid: sid,
  EventType: 'Dial',
  Direction: 'incoming',
  Status: 'busy',
  CallFrom: NUMBER,
  From: NUMBER,
  AgentEmail: agent,
})
const leg = (sid: string, second: string) => ({
  CallSid: sid,
  EventType: 'answered',
  Direction: 'outbound-api',
  Status: 'in-progress',
  'Legs[0][Status]': 'in-progress',
  'Legs[1][Status]': second,
})

describe('CallPanel, driven by socket events', () => {
  it('draws nothing while Exotel is not enabled', () => {
    const panel = mountPanel({ exotel: false })
    panel.event(incoming('ZZ1'))
    expect(panel.draw()).toEqual({ popup: '', pill: '' })
  })

  it("draws nothing for another user's incoming call", () => {
    const panel = mountPanel()
    panel.event(incoming('ZZ1', 'grace@example.com'))
    expect(panel.draw()).toEqual({ popup: '', pill: '' })
  })

  it('opens as an incoming call with the number, then the looked-up name; no X while it rings', () => {
    const panel = mountPanel()
    panel.event(incoming('ZZ1'))
    const { popup } = panel.draw()
    expect(text(popup)).toContain('Incoming call')
    expect(text(popup)).toContain(NUMBER)
    expect(popup).not.toContain('data-testid="call-close"')
    expect(popup).not.toContain('data-testid="call-save"')
    const found = { full_name: 'ZZ verify Caller', mobile_no: NUMBER, deal: 'CRM-DEAL-1' }
    // Not yet known whether the user may open the deal: no button.
    const unknown = panel.draw(0, found)
    expect(text(unknown.popup)).toContain('ZZ verify Caller')
    expect(unknown.popup).not.toContain('data-testid="call-record-link"')
    const named = panel.draw(0, found, callRecord(found))
    expect(named.popup).toContain('data-testid="call-record-link"')
    expect(text(named.popup)).toContain('Deal')
  })

  it('shows the timer in progress, ignores another call meanwhile, and ends with the duration and the X', () => {
    const panel = mountPanel()
    panel.event(incoming('ZZ1'))
    panel.event(leg('ZZ1', ''), 1000)
    expect(text(panel.draw().popup)).toContain('Ringing...')
    panel.event(leg('ZZ1', 'in-progress'), 1000)
    expect(text(panel.draw(7).popup)).toContain('00:07')
    panel.event({ CallSid: 'ZZ2', EventType: 'terminal', Direction: 'outbound-api', Status: 'completed', 'Legs[0][OnCallDuration]': '5' })
    expect(panel.state.status).toBe('In progress')
    panel.event({ CallSid: 'ZZ1', EventType: 'terminal', Direction: 'outbound-api', Status: 'completed', 'Legs[0][OnCallDuration]': '42' }, 40_000)
    const { popup } = panel.draw()
    expect(text(popup)).toContain('Call ended · 00:42')
    expect(popup).toContain('call-blink')
    expect(popup).toContain('data-testid="call-close"')
  })

  it('minimises to the pill with the name and status, and restores', () => {
    const panel = mountPanel()
    panel.event(incoming('ZZ1'))
    panel.dispatch({ type: 'toggle' })
    const { popup, pill } = panel.draw(0, { full_name: 'ZZ verify Caller', mobile_no: NUMBER })
    expect(popup).toBe('')
    expect(text(pill)).toBe('ZZ verify Caller · Incoming call')
    panel.dispatch({ type: 'toggle' })
    expect(panel.draw().popup).toContain('data-testid="call-popup"')
  })

  it('shows Save for a note, Update after its save and a change, and nothing once closed', () => {
    const panel = mountPanel()
    panel.event(incoming('ZZ1'))
    panel.dispatch({ type: 'pane', pane: 'note' })
    panel.dispatch({ type: 'note', content: '<p>Wants a demo</p>' })
    expect(text(panel.draw().popup)).toContain('Save')
    panel.dispatch({ type: 'saved', kind: 'note', name: 'NOTE-1', sid: 'ZZ1', sent: panel.state.note })
    expect(panel.draw().popup).not.toContain('data-testid="call-save"')
    panel.dispatch({ type: 'note', content: '<p>Wants a demo on Friday</p>' })
    expect(text(panel.draw().popup)).toContain('Update')
    panel.event({ CallSid: 'ZZ1', Direction: 'incoming', CallType: 'incomplete', DialCallStatus: 'no-answer', AgentEmail: ME })
    expect(text(panel.draw().popup)).toContain('No answer')
    panel.dispatch({ type: 'close' })
    expect(panel.draw()).toEqual({ popup: '', pill: '' })
    expect(panel.state.note).toEqual({ name: '', content: '' })
  })

  it('draws the task panel with Vue’s defaults', () => {
    const panel = mountPanel()
    panel.event(incoming('ZZ1'))
    panel.dispatch({ type: 'pane', pane: 'task' })
    const html = panel.draw().popup
    expect(html).toContain('placeholder="Schedule a task..."')
    expect(html).toContain('data-task-status="Backlog"')
    expect(html).toContain('data-task-priority="Low"')
  })

  it('a placed call opens reading Calling... with the dialled number and no X, then follows its own events', () => {
    const panel = mountPanel()
    panel.dispatch({ type: 'calling', number: NUMBER, sid: 'ZZOUT1' })
    const { popup } = panel.draw()
    expect(text(popup)).toContain('Calling...')
    expect(text(popup)).toContain(NUMBER)
    expect(popup).not.toContain('data-testid="call-close"')
    panel.event(leg('ZZOUT1', ''), 1000)
    expect(text(panel.draw().popup)).toContain('Ringing...')
    panel.event(leg('ZZOUT1', 'in-progress'), 1000)
    expect(text(panel.draw(3).popup)).toContain('00:03')
  })

  it('stops following the socket once unmounted', () => {
    const panel = mountPanel()
    panel.off()
    panel.event(incoming('ZZ1'))
    expect(panel.state.shown).toBe('none')
  })
})
