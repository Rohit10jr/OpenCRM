import { describe, expect, it } from 'vitest'
import { callStatus } from '@/list/cellValues'
import {
  callDateBadge,
  callDetailRows,
  callMark,
  callTabEntries,
  callWords,
  linkedName,
  offersCreateLead,
  sortByModified,
  taskPriorities,
  taskStatuses,
} from './activityTabs'

describe('the Tasks and Notes order', () => {
  it('puts the most recently changed first', () => {
    const rows = [
      { name: 'a', modified: '2026-12-01T10:00:00Z' },
      { name: 'b', modified: '2026-12-03T10:00:00Z' },
      { name: 'c', modified: '2026-12-02T10:00:00Z' },
    ]
    expect(sortByModified(rows).map((row) => row.name)).toEqual(['b', 'c', 'a'])
    expect(rows[0].name).toBe('a')
  })
})

describe('the Calls order', () => {
  const calls = [
    { name: 'late', creation: '2026-12-03T10:00:00Z' },
    { name: 'early', creation: '2026-12-01T10:00:00Z' },
  ]
  it('follows the timeline setting', () => {
    expect(callTabEntries(calls, false).map((c) => c.name)).toEqual(['early', 'late'])
    expect(callTabEntries(calls, true).map((c) => c.name)).toEqual(['late', 'early'])
  })
})

describe('taskStatuses', () => {
  it('takes the meta’s choices, as a string or as a list', () => {
    expect(taskStatuses([{ fieldname: 'status', options: 'Open\nClosed' }])).toEqual(['Open', 'Closed'])
    expect(taskStatuses([{ fieldname: 'status', options: [{ value: '' }, { value: 'Open' }] }])).toEqual(['Open'])
  })
  it('falls back to Vue’s five', () => {
    expect(taskStatuses()).toEqual(['Backlog', 'Todo', 'In Progress', 'Done', 'Canceled'])
  })
})

describe('taskPriorities', () => {
  it('takes the meta’s priority choices', () => {
    expect(taskPriorities([{ fieldname: 'priority', options: 'Low\nHigh' }])).toEqual(['Low', 'High'])
    expect(taskPriorities([{ fieldname: 'status', options: 'Open' }])).toEqual(['Low', 'Medium', 'High'])
  })
  it('falls back to Vue’s three', () => {
    expect(taskPriorities()).toEqual(['Low', 'Medium', 'High'])
  })
})

describe('a call’s words and marks', () => {
  it('names the direction', () => {
    expect(callWords('Incoming')).toEqual({ did: 'has reached out', heading: 'Inbound Call' })
    expect(callWords('Outgoing')).toEqual({ did: 'has made a call', heading: 'Outbound Call' })
  })
  it('marks a missed and a declined call before the direction', () => {
    expect(callMark('No Answer', 'Outgoing')).toBe('missed')
    expect(callMark('Busy', 'Incoming')).toBe('declined')
    expect(callMark('Completed', 'Incoming')).toBe('inbound')
    expect(callMark('Completed', 'Outgoing')).toBe('outbound')
  })
  it('dates the badge as MMM D, dddd', () => {
    const dates = { dateFormat: 'DD/MM/YYYY', timeFormat: 'HH:mm', zone: 'Asia/Kolkata', systemZone: 'UTC' }
    expect(callDateBadge('2026-12-14T15:00:00Z', dates)).toBe('Dec 14, Monday')
    expect(callDateBadge('2026-12-14T19:00:00Z', dates)).toBe('Dec 15, Tuesday')
    expect(callDateBadge(null, dates)).toBe('')
  })
})

describe('callDetailRows', () => {
  const base = {
    type: 'Outgoing',
    status: 'Completed',
    creation: '2026-12-14T10:00:00Z',
    _duration: '1m 5s',
    _caller: { label: 'Ada', image: '' },
    _receiver: { label: 'Unknown', image: null },
  }
  it('lists the rows Vue shows, in its order', () => {
    const rows = callDetailRows(
      { ...base, _lead: 'L-1', recording_url_path: '/private/files/call-recordings/x/', _notes: [{ name: 'n1' }], _tasks: [{ name: 7 }] },
      callStatus,
    )
    expect(rows.map((row) => row.name)).toEqual([
      'type',
      'receiver',
      'reference_doc',
      'creation',
      'duration',
      'status',
      'recording_url_path',
      'note',
      'task',
    ])
    expect(rows[0]).toMatchObject({ value: 'Outgoing Call', incoming: false })
    expect(rows[2]).toMatchObject({ value: 'Lead', doctype: 'CRM Lead', docname: 'L-1' })
    expect(rows[5]).toMatchObject({ value: 'Completed', theme: 'green' })
  })
  it('leaves out what has no value, and says Missed Call for an unanswered incoming one', () => {
    const rows = callDetailRows({ ...base, type: 'Incoming', status: 'No Answer', _duration: '', _deal: 'D-1' }, callStatus)
    expect(rows.map((row) => row.name)).toEqual(['type', 'receiver', 'reference_doc', 'creation', 'status'])
    expect(rows[2]).toMatchObject({ value: 'Deal', doctype: 'CRM Deal' })
    expect(rows[4]).toMatchObject({ value: 'Missed Call', theme: 'red' })
  })
  it('names the first linked note or task', () => {
    expect(linkedName([{ name: 846 }, { name: 1 }])).toBe('846')
    expect(linkedName([])).toBeNull()
    expect(linkedName(undefined)).toBeNull()
  })
})

describe('offersCreateLead', () => {
  it('offers it for a call with no lead and no deal, once the call is read', () => {
    expect(offersCreateLead({ name: 'c1' })).toBe(true)
    expect(offersCreateLead({ name: 'c1', _lead: 'CRM-LEAD-1' })).toBe(false)
    expect(offersCreateLead({ name: 'c1', _deal: 'CRM-DEAL-1' })).toBe(false)
    expect(offersCreateLead(undefined)).toBe(false)
  })
})
