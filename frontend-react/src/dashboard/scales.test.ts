import { describe, expect, it } from 'vitest'
import { alignedScale, arcPath, fitAxisTitles, fitFontSize, textWidth, truncateText, bands, labelStep, nice, scaleValue, slices, timeExtent, timeTicks, valueScale } from './scales'

describe('value axes (ECharts interval scale)', () => {
  it('rounds to 1, 2, 3, 5 or 10 times a power of ten', () => {
    expect(nice(0.606, true)).toBe(0.5)
    expect(nice(2.02, true)).toBe(2)
    expect(nice(3.5, true)).toBe(3)
    expect(nice(841.67, false)).toBe(1000)
    expect(nice(0.2, true)).toBe(0.2)
  })

  it('runs from zero to a nice end above the largest value', () => {
    expect(valueScale([3, 1, 0])).toMatchObject({ min: 0, max: 3.5, interval: 0.5 })
    expect(valueScale([10]).ticks).toEqual([0, 2, 4, 6, 8, 10, 12])
    expect(valueScale([25000]).ticks).toEqual([0, 5000, 10000, 15000, 20000, 25000, 30000])
  })

  it('shows 0 to 1 when there is nothing, or only zeros', () => {
    expect(valueScale([]).ticks).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1])
    expect(valueScale([0, 0]).ticks).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1])
  })

  it('gives the right-hand axis as many splits as the left', () => {
    const left = valueScale([10])
    const right = alignedScale([5000], left)
    expect(right.ticks).toEqual([0, 1000, 2000, 3000, 4000, 5000, 6000])
    expect(alignedScale([], left).ticks.length).toBe(left.ticks.length)
  })

  it('places a value along the axis', () => {
    expect(scaleValue(6, valueScale([10]), 240)).toBe(120)
  })
})

describe('category axes', () => {
  it('makes a bar 80% of its band, 60 px at most', () => {
    expect(bands(4, 200)).toMatchObject({ band: 50, bar: 40 })
    expect(bands(2, 400).bar).toBe(60)
    expect(bands(4, 200).center(1)).toBe(75)
  })

  it('writes every label that fits, and every n-th when they do not', () => {
    expect(labelStep([30, 40], 60)).toBe(1)
    expect(labelStep([100], 30)).toBe(4)
  })
})

describe('time axes', () => {
  const day = (d: string) => new Date(`${d}T00:00:00`).getTime()

  it('spans the data, a grain either side of a single day', () => {
    expect(timeExtent(['2026-12-02', '2026-12-09'], 'day')).toEqual([day('2026-12-02'), day('2026-12-09')])
    expect(timeExtent(['2026-12-14'], 'day')).toEqual([day('2026-12-13'), day('2026-12-15')])
    expect(timeExtent(['2026-12-01'], 'month')).toEqual([day('2026-11-01'), day('2027-01-01')])
    expect(timeExtent([], 'day')).toBeNull()
  })

  it("labels a month's first day with the month and other days with their number", () => {
    const ticks = timeTicks([day('2026-11-29'), day('2026-12-03')], 700)
    expect(ticks.map((t) => t.label)).toEqual(['29', '30', 'Dec', '2', '3'])
    expect(ticks.find((t) => t.label === 'Dec')?.strong).toBe(true)
  })

  it('steps further apart when the axis is short, and by months over a year', () => {
    expect(timeTicks([day('2026-12-01'), day('2026-12-15')], 140).map((t) => t.label)).toEqual(['Dec', '15'])
    const months = timeTicks([day('2026-01-01'), day('2026-12-01')], 840)
    expect(months[0].label).toBe('2026')
    expect(months.map((t) => t.label)).toContain('Jun')
  })

  it('keeps the tick of the first day with data when ticks thin', () => {
    const extent = timeExtent(['2026-12-14'], 'day')!
    expect(timeTicks(extent, 140).map((t) => t.label)).toEqual(['13', '15'])
    expect(timeTicks(extent, 140, 'day', 70, day('2026-12-14')).map((t) => t.label)).toEqual(['14'])
    expect(timeTicks(extent, 700, 'day', 70, day('2026-12-14')).map((t) => t.label)).toEqual(['13', '14', '15'])
  })

  it('ticks only months for a month grain', () => {
    expect(timeTicks([day('2026-11-01'), day('2027-01-01')], 800, 'month').map((t) => t.label)).toEqual(['Nov', 'Dec', '2027'])
  })
})

describe('donuts', () => {
  it('orders slices largest first and gives each its share as the legend rounds it', () => {
    const rows = [
      { stage: 'Won', count: 1 },
      { stage: 'Qualification', count: 2 },
    ]
    const out = slices(rows, (row) => row.count)
    expect(out.map((s) => [s.row.stage, s.percent])).toEqual([
      ['Qualification', 67],
      ['Won', 33],
    ])
    expect(out[1].end).toBeCloseTo(Math.PI * 2)
  })

  it('draws a ring segment', () => {
    expect(arcPath(50, 50, 20, 40, 0, Math.PI / 2)).toBe('M 50 10 A 40 40 0 0 1 90 50 L 70 50 A 20 20 0 0 0 50 30 Z')
  })

  it('draws a 100% slice as a full ring with no radial edge (no seam)', () => {
    const ring = arcPath(50, 50, 20, 40, 0, Math.PI * 2)
    expect(ring).toBe('M 50 10 A 40 40 0 1 1 50 90 A 40 40 0 1 1 50 10 Z M 50 30 A 20 20 0 1 1 50 70 A 20 20 0 1 1 50 30 Z')
    expect(ring).not.toContain('L ')
  })
})

describe("the number card's font size", () => {
  it("keeps Vue's 24 px while the value fits", () => {
    expect(fitFontSize(78, 120)).toBe(24)
    expect(fitFontSize(0, 50)).toBe(24)
  })

  it('shrinks a value that would be cut until it fits, down to 8 px', () => {
    const size = fitFontSize(78, 51)
    expect(size).toBe(15)
    expect((78 * size) / 24).toBeLessThanOrEqual(51)
    expect(fitFontSize(400, 20)).toBe(8)
  })
})

describe('axis titles on one row', () => {
  const L = '↑ Number of deals'
  const R = 'Deal value ($) ↑'

  it('keeps both when they fit', () => {
    expect(fitAxisTitles(L, R, 400)).toEqual([L, R])
  })

  it('never lets the two overlap: each is cut to fit, with an ellipsis', () => {
    for (const room of [60, 120, 180, 220]) {
      const [left, right] = fitAxisTitles(L, R, room)
      expect(textWidth(left) + textWidth(right) + 12).toBeLessThanOrEqual(Math.max(room, 12))
    }
    const [left, right] = fitAxisTitles(L, R, 180)
    expect(left.endsWith('…') || right.endsWith('…')).toBe(true)
  })

  it('lets a short title keep its text and the long one take the rest', () => {
    const [left, right] = fitAxisTitles('↑ Count', R, 140)
    expect(left).toBe('↑ Count')
    expect(right.endsWith('…')).toBe(true)
  })

  it('cuts a single title to its room', () => {
    expect(fitAxisTitles('↑ Revenue ($)', '', 40)[0]).toBe(truncateText('↑ Revenue ($)', 40))
    expect(textWidth(truncateText('↑ Revenue ($)', 40))).toBeLessThanOrEqual(40)
    expect(truncateText('abc', 100)).toBe('abc')
  })
})
