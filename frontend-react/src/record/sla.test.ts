import { describe, expect, it } from 'vitest'
import { describeSla, formatTime } from './sla'

const dates = { dateFormat: 'DD/MM/YYYY', timeFormat: 'HH:mm', zone: 'Asia/Kolkata', systemZone: 'UTC' }
const now = new Date('2026-12-14T12:00:00Z')
const at = (seconds: number) => new Date(now.getTime() + seconds * 1000).toISOString()

describe('formatTime', () => {
  it('adds the larger units only once they are reached', () => {
    expect(formatTime(0)).toBe('0s')
    expect(formatTime(59)).toBe('59s')
    expect(formatTime(61)).toBe('1m 1s')
    expect(formatTime(3600)).toBe('1h 0m 0s')
    expect(formatTime(90061)).toBe('1d 1h 1m 1s')
  })
})

describe('describeSla (SLASection.vue)', () => {
  it('a response still due shows when, amber, with the deadline as its tooltip', () => {
    const doc = { sla_status: 'First Response Due', response_by: at(2 * 3600) }
    expect(describeSla(doc, dates, now)).toEqual({
      label: 'First Response',
      text: 'in 2 hours',
      tooltip: 'Mon, Dec 14, 2026 7:30 pm',
      theme: 'amber',
    })
  })

  it('a due time already passed is red; under a minute reads as Vue words it', () => {
    expect(describeSla({ sla_status: 'First Response Due', response_by: at(-7200) }, dates, now)).toMatchObject({
      text: '2 hours ago',
      theme: 'red',
    })
    expect(describeSla({ sla_status: 'First Response Due', response_by: at(-20) }, dates, now)).toMatchObject({
      text: 'less than a minute ago',
      theme: 'red',
    })
    expect(describeSla({ sla_status: 'Rolling Response Due', response_by: at(20) }, dates, now)).toMatchObject({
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
    expect(describeSla(fulfilled, dates, now)).toEqual({
      label: 'First Response',
      text: 'Fulfilled in 2m 5s',
      tooltip: 'Mon, Dec 14, 2026 5:29 pm',
      theme: 'green',
    })
    expect(describeSla({ sla_status: 'Failed', first_response_time: 7200 }, dates, now)).toMatchObject({
      text: 'Failed in 2h 0m 0s',
      theme: 'red',
    })
  })

  it('is a Rolling Response once the last response differs from the first, or is not fulfilled', () => {
    const base = { first_responded_on: at(-600), last_response_time: 30 }
    expect(describeSla({ ...base, sla_status: 'Fulfilled', last_responded_on: at(-60) }, dates, now).label).toBe(
      'Rolling Response',
    )
    expect(
      describeSla({ ...base, sla_status: 'Rolling Response Due', last_responded_on: at(-600), response_by: at(60) }, dates, now)
        .label,
    ).toBe('Rolling Response')
    expect(describeSla({ ...base, sla_status: 'Fulfilled', last_responded_on: at(-600) }, dates, now).label).toBe(
      'First Response',
    )
  })
})
