import { describe, expect, it } from 'vitest'
import { formatDate, formatLabel, formatValue, parseDay } from './format'

describe('formatValue (frappe-ui helpers.ts)', () => {
  it('shortens in en-US compact notation with one digit, as the number card and axes write', () => {
    expect(formatValue(0, 1, true)).toBe('0')
    expect(formatValue(7, 1, true)).toBe('7')
    expect(formatValue(1234.5, 1, true)).toBe('1.2K')
    expect(formatValue(25000, 1, true)).toBe('25K')
    expect(formatValue(1_500_000, 1, true)).toBe('1.5M')
    expect(formatValue(-33.333, 1, true)).toBe('-33.3')
    expect(formatValue(12.25, 1, true)).toBe('12.3')
  })

  it('without shortening guesses up to two decimals from the value', () => {
    expect(formatValue(1234)).toBe('1,234')
    expect(formatValue(1234.5)).toBe('1,234.5')
    expect(formatValue(2.3456)).toBe('2.35')
  })

  it('writes a value that is not a number as it is, and the empty string as 0', () => {
    expect(formatValue('n/a')).toBe('n/a')
    expect(formatValue('')).toBe('0')
  })
})

describe('formatLabel', () => {
  it('capitalises each word of a series name', () => {
    expect(formatLabel('won_deals')).toBe('Won Deals')
    expect(formatLabel('count')).toBe('Count')
  })
})

describe('formatDate', () => {
  it('writes a day and a month as the tooltip does', () => {
    expect(formatDate('2026-12-04', 'day')).toBe('December 4, 2026')
    expect(formatDate('2026-12-01', 'month')).toBe('December, 2026')
  })

  it('reads YYYY-MM-DD as a local day', () => {
    const day = parseDay('2026-01-31')!
    expect([day.getFullYear(), day.getMonth(), day.getDate()]).toEqual([2026, 0, 31])
    expect(parseDay('soon')).toBeNull()
  })
})
