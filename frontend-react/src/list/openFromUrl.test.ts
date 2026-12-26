import { describe, expect, it } from 'vitest'
import { noteToOpen, openableName, taskToOpen } from './openFromUrl'

const rows = [{ name: '7' }, { name: '9' }]

describe('taskToOpen', () => {
  it('opens the task named, listed or not, once a list has a row, and drops the query', () => {
    expect(taskToOpen('7', rows, 'list')).toEqual({ open: '7', drop: true })
    expect(taskToOpen('12', rows, 'group_by')).toEqual({ open: '12', drop: true })
  })

  it('waits on an empty list and does nothing on the board, as Tasks.vue', () => {
    expect(taskToOpen('7', [], 'list')).toEqual({ open: null, drop: false })
    expect(taskToOpen('7', rows, 'kanban')).toEqual({ open: null, drop: false })
    expect(taskToOpen(undefined, rows, 'list')).toEqual({ open: null, drop: false })
  })
})

describe('noteToOpen', () => {
  it('opens a note shown on the page; drops the query either way', () => {
    expect(noteToOpen('9', rows)).toEqual({ open: '9', drop: true })
    expect(noteToOpen('12', rows)).toEqual({ open: null, drop: true })
    expect(noteToOpen('12', [])).toEqual({ open: null, drop: true })
    expect(noteToOpen(undefined, rows)).toEqual({ open: null, drop: false })
  })
})

describe('a ?open= value that cannot be a record name (openableName)', () => {
  const refused = ['../leads/CRM-LEAD-1', './7', '..', '.', '7/..', '/leads/CRM-LEAD-1', '7//8', '']
  const kept = ['7', 'a1b2c3d4e5', 'Call one', 'x#y?z', '%2e%2e', 'R/GA']

  it('keeps a name and refuses a value with an empty, `.` or `..` part', () => {
    for (const value of kept) expect(openableName(value)).toBe(value)
    for (const value of refused) expect(openableName(value)).toBeUndefined()
    expect(openableName(undefined)).toBeUndefined()
  })

  it('opens no task and no note for such a value', () => {
    for (const value of refused) {
      expect(taskToOpen(value, rows, 'list')).toEqual({ open: null, drop: false })
      expect(noteToOpen(value, [{ name: value }])).toEqual({ open: null, drop: false })
    }
  })
})
