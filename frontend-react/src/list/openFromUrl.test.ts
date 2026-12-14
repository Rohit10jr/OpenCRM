import { describe, expect, it } from 'vitest'
import { noteToOpen, taskToOpen } from './openFromUrl'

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
