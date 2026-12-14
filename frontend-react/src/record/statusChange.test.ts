import { describe, expect, it } from 'vitest'
import { statusChangeStep } from './statusChange'

const TYPES: Record<string, string> = { Qualification: 'Ongoing', Won: 'Won', Lost: 'Lost', 'Not Interested': 'Lost' }
const typeOf = (status: string) => TYPES[status]

describe('statusChangeStep', () => {
  it('a change without a status, or to a status that is not Lost, is saved', () => {
    expect(statusChangeStep({ next_step: 'Call' }, typeOf, {})).toBe('save')
    expect(statusChangeStep({ status: 'Won', probability: 100 }, typeOf, {})).toBe('save')
  })

  it('a Lost-type status on a record with no reason asks for one, from the side panel as from the header', () => {
    expect(statusChangeStep({ status: 'Lost', probability: 0 }, typeOf, { status: 'Qualification' })).toBe('ask-lost-reason')
    expect(statusChangeStep({ status: 'Not Interested' }, typeOf, { lost_reason: '' })).toBe('ask-lost-reason')
  })

  it('"Other" asks unless there are notes; any other reason is enough', () => {
    expect(statusChangeStep({ status: 'Lost' }, typeOf, { lost_reason: 'Other', lost_notes: '' })).toBe('ask-lost-reason')
    expect(statusChangeStep({ status: 'Lost' }, typeOf, { lost_reason: 'Other', lost_notes: 'Went quiet' })).toBe('save')
    expect(statusChangeStep({ status: 'Lost' }, typeOf, { lost_reason: 'Pricing' })).toBe('save')
  })

  it('a reason saved in the same change (the Data tab) counts', () => {
    expect(statusChangeStep({ status: 'Lost', lost_reason: 'Pricing' }, typeOf, {})).toBe('save')
    expect(statusChangeStep({ status: 'Lost', lost_reason: '' }, typeOf, { lost_reason: 'Pricing' })).toBe('ask-lost-reason')
  })
})
