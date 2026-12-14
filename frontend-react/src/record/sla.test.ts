import { describe, expect, it } from 'vitest'
import { describeSla, formatSlaDate, formatTime, prettyDate } from './sla'

const now = new Date('2026-12-14T12:00:00Z')
const at = (seconds: number) => new Date(now.getTime() + seconds * 1000).toISOString()

describe('prettyDate (Vue utils, long form)', () => {
  it('words a time ahead as Vue does', () => {
    expect(prettyDate(at(30), now)).toBe('just now')
    expect(prettyDate(at(90), now)).toBe('in 1 minute')
    expect(prettyDate(at(45 * 60), now)).toBe('in 45 minutes')
    expect(prettyDate(at(90 * 60), now)).toBe('in 1 hour')
    expect(prettyDate(at(5 * 3600 + 59), now)).toBe('in 5 hours')
    expect(prettyDate(at(30 * 3600), now)).toBe('tomorrow')
    expect(prettyDate(at(3 * 86400), now)).toBe('in 3 days')
    expect(prettyDate(at(15 * 86400), now)).toBe('in 2 weeks')
  })

  it('words a time past as Vue does', () => {
    expect(prettyDate(at(-30), now)).toBe('just now')
    expect(prettyDate(at(-100), now)).toBe('1 minute ago')
    expect(prettyDate(at(-600), now)).toBe('10 minutes ago')
    expect(prettyDate(at(-3 * 3600), now)).toBe('3 hours ago')
    expect(prettyDate(at(-30 * 3600), now)).toBe('yesterday')
    expect(prettyDate(at(-10 * 86400), now)).toBe('1 week ago')
  })
})

describe('formatTime', () => {
  it('adds the larger units only once they are reached', () => {
    expect(formatTime(0)).toBe('0s')
    expect(formatTime(59)).toBe('59s')
    expect(formatTime(61)).toBe('1m 1s')
    expect(formatTime(3600)).toBe('1h 0m 0s')
    expect(formatTime(90061)).toBe('1d 1h 1m 1s')
  })
})

describe('formatSlaDate', () => {
  it('uses ddd, MMM D, YYYY h:mm a in local time', () => {
    const local = new Date(2026, 11, 14, 15, 5)
    expect(formatSlaDate(local)).toBe('Mon, Dec 14, 2026 3:05 pm')
    expect(formatSlaDate(new Date(2026, 0, 1, 0, 30))).toBe('Thu, Jan 1, 2026 12:30 am')
    expect(formatSlaDate(null)).toBe('')
  })
})

describe('describeSla (SLASection.vue)', () => {
  it('a response still due shows when, amber, with the deadline as its tooltip', () => {
    const doc = { sla_status: 'First Response Due', response_by: at(2 * 3600) }
    expect(describeSla(doc, now)).toEqual({
      label: 'First Response',
      text: 'in 2 hours',
      tooltip: formatSlaDate(doc.response_by),
      theme: 'amber',
    })
  })

  it('a due time already passed is red; under a minute reads as Vue words it', () => {
    expect(describeSla({ sla_status: 'First Response Due', response_by: at(-7200) }, now)).toMatchObject({
      text: '2 hours ago',
      theme: 'red',
    })
    expect(describeSla({ sla_status: 'First Response Due', response_by: at(-20) }, now)).toMatchObject({
      text: 'less than a minute ago',
      theme: 'red',
    })
    expect(describeSla({ sla_status: 'Rolling Response Due', response_by: at(20) }, now)).toMatchObject({
      text: 'In less than a minute',
      theme: 'amber',
    })
  })

  it('a fulfilled or failed response shows how long it took and when', () => {
    const fulfilled = {
      sla_status: 'Fulfilled',
      first_responded_on: at(-60),
      last_responded_on: at(-60),
      first_response_time: 125,
    }
    expect(describeSla(fulfilled, now)).toEqual({
      label: 'First Response',
      text: 'Fulfilled in 2m 5s',
      tooltip: formatSlaDate(at(-60)),
      theme: 'green',
    })
    expect(describeSla({ sla_status: 'Failed', first_response_time: 7200 }, now)).toMatchObject({
      text: 'Failed in 2h 0m 0s',
      theme: 'red',
    })
  })

  it('is a Rolling Response once the last response differs from the first, or is not fulfilled', () => {
    const base = { first_responded_on: at(-600), last_response_time: 30 }
    expect(describeSla({ ...base, sla_status: 'Fulfilled', last_responded_on: at(-60) }, now).label).toBe(
      'Rolling Response',
    )
    expect(
      describeSla({ ...base, sla_status: 'Rolling Response Due', last_responded_on: at(-600), response_by: at(60) }, now)
        .label,
    ).toBe('Rolling Response')
    expect(describeSla({ ...base, sla_status: 'Fulfilled', last_responded_on: at(-600) }, now).label).toBe(
      'First Response',
    )
  })
})
