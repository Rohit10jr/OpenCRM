import { describe, expect, it } from 'vitest'
import { formatOrderBy, parseOrderBy } from './sortGrammar'

/** `SortBy.vue`'s `sortValues` and `convertToString`. */
describe('order_by', () => {
  it('reads each clause as a field and a direction', () => {
    expect(parseOrderBy('lead_name asc, creation desc')).toEqual([
      { fieldname: 'lead_name', direction: 'asc' },
      { fieldname: 'creation', direction: 'desc' },
    ])
  })

  it('reads the default `modified desc`, or nothing, as no sort', () => {
    expect(parseOrderBy('modified desc')).toEqual([])
    expect(parseOrderBy(undefined)).toEqual([])
    expect(parseOrderBy('')).toEqual([])
  })

  it('keeps `modified desc` when it is one of several clauses', () => {
    expect(parseOrderBy('status asc, modified desc')).toHaveLength(2)
  })

  it('writes the clauses back joined by a comma and a space', () => {
    expect(
      formatOrderBy([
        { fieldname: 'status', direction: 'asc' },
        { fieldname: 'email', direction: 'desc' },
      ]),
    ).toBe('status asc, email desc')
    expect(formatOrderBy([])).toBe('')
  })
})
