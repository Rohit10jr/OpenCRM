import { describe, expect, it } from 'vitest'
import { callStatus, cellFilter, formatDuration, formatTime, slaBadge, taskDueDate, timestampCell, website } from './cellValues'

const dates = { dateFormat: 'DD/MM/YYYY', timeFormat: 'HH:mm', zone: 'Asia/Kolkata', systemZone: 'UTC' }

/** The cells `LeadsListView.vue` draws specially (`Leads.vue`, `parseRows`). */
describe('slaBadge', () => {
  const now = new Date('2026-12-14T12:00:00Z')

  it('is red when failed, green when fulfilled, amber otherwise', () => {
    expect(slaBadge({ sla_status: 'Failed' }, dates, now)?.theme).toBe('red')
    expect(slaBadge({ sla_status: 'Fulfilled' }, dates, now)?.theme).toBe('green')
    expect(slaBadge({ sla_status: 'Paused' }, dates, now)?.theme).toBe('amber')
    expect(slaBadge({ sla_status: '' }, dates, now)).toBeNull()
  })

  it('shows the time to the response while one is due, red once it has passed', () => {
    const due = slaBadge(
      { sla_status: 'First Response Due', response_by: '2026-12-15T12:00:00Z' },
      dates,
      now,
    )
    expect(due?.value).toBe('tomorrow')
    expect(due?.tooltip).toBe('Tue, Dec 15, 2026 5:30 pm')
    expect(due?.theme).toBe('amber')
    const late = slaBadge(
      { sla_status: 'Rolling Response Due', response_by: '2026-12-13T12:00:00Z' },
      dates,
      now,
    )
    expect(late?.theme).toBe('red')
  })
})

describe('timestampCell', () => {
  it('shows the relative time with the date as the tooltip, swapped for `Exact`', () => {
    const relative = timestampCell('2026-12-01T20:00:00Z', dates)
    const exact = timestampCell('2026-12-01T20:00:00Z', dates, 'Exact')
    expect(relative.tooltip).toBe('Wed, Dec 2, 2026 1:30 am')
    expect(exact.shown).toBe(relative.tooltip)
    expect(exact.tooltip).toBe(relative.shown)
    expect(timestampCell(null, dates)).toEqual({ shown: '', tooltip: '' })
  })
})

describe('formatTime and website', () => {
  it('writes seconds as days, hours, minutes and seconds, the larger units only when set', () => {
    expect(formatTime(45)).toBe('45s')
    expect(formatTime(3725)).toBe('1h 2m 5s')
    expect(formatTime(90061)).toBe('1d 1h 1m 1s')
  })

  it('drops the scheme and www. from a website', () => {
    expect(website('https://www.example.com/a')).toBe('example.com/a')
    expect(website('example.com')).toBe('example.com')
    expect(website(null)).toBe('')
  })
})

/** `ViewControls.vue`'s `applyFilter`: clicking a value filters on it. */
describe('cellFilter', () => {
  const status = { key: 'status', type: 'Link' }

  it('filters on the value as an equality', () => {
    expect(cellFilter(status, 'New', 2)).toEqual({ fieldname: 'status', operator: '=', value: 'New' })
  })

  it('leaves the first column, dates and empty cells to open the row', () => {
    expect(cellFilter(status, 'New', 0)).toBeUndefined()
    expect(cellFilter({ key: 'modified', type: 'Datetime' }, '2026-12-01', 3)).toBeUndefined()
    expect(cellFilter(status, '', 2)).toBeUndefined()
  })

  it('filters `_assign` on the clicked user with like', () => {
    expect(cellFilter({ key: '_assign', type: 'Text' }, 'ada@example.com', 4)).toEqual({
      fieldname: '_assign',
      operator: 'like',
      value: 'ada@example.com',
    })
  })
})

describe('formatDuration', () => {
  it('reads as Vue short form', () => {
    expect(formatDuration(3723)).toBe('1h 2m 3s')
    expect(formatDuration(75)).toBe('1m 15s')
    expect(formatDuration(3600)).toBe('1h')
    expect(formatDuration(0)).toBe('0s')
    expect(formatDuration('')).toBe('')
    expect(formatDuration(null)).toBe('')
    expect(formatDuration('x')).toBe('')
  })
})

describe('callStatus', () => {
  it('labels and colours as utils/callLog.js', () => {
    expect(callStatus('Completed', 'Incoming')).toEqual({ label: 'Completed', theme: 'green' })
    expect(callStatus('Busy', 'Outgoing')).toEqual({ label: 'Declined', theme: 'amber' })
    expect(callStatus('No Answer', 'Incoming')).toEqual({ label: 'Missed Call', theme: 'red' })
    expect(callStatus('No Answer', 'Outgoing')).toEqual({ label: 'No Answer', theme: 'red' })
    expect(callStatus('', 'Outgoing')).toEqual({ label: '', theme: undefined })
  })
})

describe('taskDueDate', () => {
  it('formats as TasksListView, in the shown zone', () => {
    expect(taskDueDate('2027-01-10T08:35:00Z', dates)).toEqual({
      shown: '10 Jan, 02:05 pm',
      tooltip: 'Sun, Jan 10, 2027 | 02:05 pm',
    })
    expect(taskDueDate('2027-01-02T19:00:00Z', dates).shown).toBe('3 Jan, 12:30 am')
    expect(taskDueDate(null, dates)).toEqual({ shown: '', tooltip: '' })
  })
})
