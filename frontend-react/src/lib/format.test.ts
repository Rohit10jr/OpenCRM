import { describe, expect, it } from 'vitest'
import { formatCurrency, parseAssignees } from './format'

describe('parseAssignees', () => {
  /**
   * Frappe stores `_assign` as a JSON string; this port sometimes returns a real array.
   * Both shapes appear against the same backend, so both are accepted.
   */
  it('reads both the JSON-string and the array shape', () => {
    expect(parseAssignees('["a@example.com","b@example.com"]')).toEqual([
      'a@example.com',
      'b@example.com',
    ])
    expect(parseAssignees(['a@example.com'])).toEqual(['a@example.com'])
  })

  it('never throws on a malformed value, because one bad row must not take out the table', () => {
    expect(parseAssignees('{not json')).toEqual([])
    expect(parseAssignees('{"a":1}')).toEqual([])
    expect(parseAssignees(null)).toEqual([])
    expect(parseAssignees(42)).toEqual([])
  })
})

describe('formatCurrency', () => {
  it('falls back to a plain number when Intl rejects the code', () => {
    // The row's `currency` is free text on the server, so an unknown code is reachable.
    expect(formatCurrency(1234.5, 'NOTACURRENCY')).toBe('1,234.5')
  })

  it.each([null, undefined, ''])('is empty for %j rather than showing a zero', (value) => {
    expect(formatCurrency(value)).toBe('')
  })

  it('formats a real amount', () => {
    expect(formatCurrency(1000, 'USD')).toContain('1,000')
  })
})
