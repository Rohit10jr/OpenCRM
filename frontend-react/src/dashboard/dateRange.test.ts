import { describe, expect, it } from 'vitest'
import { formatRange, formatter, getLastXDays, orderRange, parseDateRange, periodParams } from './dateRange'

const TODAY = new Date(2026, 11, 14)

describe('the dashboard period (utils/dashboard.ts)', () => {
  it('a preset goes back that many days to today', () => {
    expect(getLastXDays(30, TODAY)).toBe('2026-11-14,2026-12-14')
    expect(getLastXDays(7, TODAY)).toBe('2026-12-07,2026-12-14')
    expect(getLastXDays(90, TODAY)).toBe('2026-09-15,2026-12-14')
  })

  it('reads either form of a period, and nothing as two empty ends', () => {
    expect(parseDateRange('2026-11-14,2026-12-14')).toEqual(['2026-11-14', '2026-12-14'])
    expect(parseDateRange(['2026-11-01', '2026-11-30'])).toEqual(['2026-11-01', '2026-11-30'])
    expect(parseDateRange(null)).toEqual(['', ''])
    expect(parseDateRange([])).toEqual(['', ''])
  })

  it('sends only the ends it has', () => {
    expect(periodParams('2026-11-14,2026-12-14')).toEqual({ from_date: '2026-11-14', to_date: '2026-12-14' })
    expect(periodParams(null)).toEqual({})
  })

  it("labels a custom range with the year only when it is not this year's", () => {
    expect(formatRange('2026-11-01', TODAY)).toBe('Nov 1')
    expect(formatRange('2025-11-01', TODAY)).toBe('Nov 1, 2025')
    expect(formatter(['2026-11-01', '2026-11-30'], TODAY)).toBe('Nov 1 to Nov 30')
  })

  it('puts the earlier day first', () => {
    expect(orderRange('2026-12-10', '2026-12-01')).toEqual(['2026-12-01', '2026-12-10'])
    expect(orderRange('2026-12-01', '2026-12-10')).toEqual(['2026-12-01', '2026-12-10'])
  })
})
