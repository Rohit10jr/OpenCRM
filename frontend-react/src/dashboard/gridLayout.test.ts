import { describe, expect, it } from 'vitest'
import { arrange, columnsFor, gridHeight, position, type GridItem } from './gridLayout'

// backend_v2 `dashboard/layout.py`, DEFAULT_DASHBOARD_LAYOUT_JSON, in its order.
const DEFAULT: GridItem[] = [
  ['total_leads', 0, 0, 4, 3],
  ['ongoing_deals', 8, 0, 4, 3],
  ['won_deals', 12, 0, 4, 3],
  ['average_won_deal_value', 16, 0, 4, 3],
  ['average_deal_value', 0, 2, 4, 3],
  ['average_time_to_close_a_lead', 4, 0, 4, 3],
  ['average_time_to_close_a_deal', 4, 2, 4, 3],
  ['spacer', 8, 2, 12, 3],
  ['sales_trend', 0, 4, 10, 9],
  ['forecasted_revenue', 10, 4, 10, 9],
  ['funnel_conversion', 0, 11, 10, 9],
  ['deals_by_stage_donut', 10, 11, 10, 9],
  ['lost_deal_reasons', 0, 32, 20, 9],
  ['leads_by_source', 0, 18, 10, 9],
  ['deals_by_source', 10, 18, 10, 9],
  ['deals_by_territory', 0, 25, 10, 9],
  ['deals_by_salesperson', 10, 25, 10, 9],
].map(([i, x, y, w, h]) => ({ i, x, y, w, h }) as GridItem)

describe('the grid (grid-layout-plus, vertical compaction)', () => {
  it('pushes the overlapping default layout down to where the grid draws it', () => {
    const rows = Object.fromEntries(arrange(DEFAULT, 20).map((item) => [item.i, item.y]))
    expect(rows).toEqual({
      total_leads: 0,
      ongoing_deals: 0,
      won_deals: 0,
      average_won_deal_value: 0,
      average_time_to_close_a_lead: 0,
      average_deal_value: 3,
      average_time_to_close_a_deal: 3,
      spacer: 3,
      sales_trend: 6,
      forecasted_revenue: 6,
      funnel_conversion: 15,
      deals_by_stage_donut: 15,
      leads_by_source: 24,
      deals_by_source: 24,
      deals_by_territory: 33,
      deals_by_salesperson: 33,
      lost_deal_reasons: 42,
    })
    expect(gridHeight(arrange(DEFAULT, 20))).toBe(51 * 42)
  })

  it('floats an item up into a gap', () => {
    const [item] = arrange([{ i: 'a', x: 0, y: 7, w: 4, h: 2 }], 20)
    expect(item.y).toBe(0)
  })

  it('leaves the stored layout as it was', () => {
    const before = JSON.stringify(DEFAULT)
    arrange(DEFAULT, 20)
    arrange(DEFAULT, 1)
    expect(JSON.stringify(DEFAULT)).toBe(before)
  })

  it('stacks everything in one column below 480 px', () => {
    expect(columnsFor(479)).toBe(1)
    expect(columnsFor(480)).toBe(20)
    const one = arrange(DEFAULT, 1)
    expect(one.every((item) => item.x === 0 && item.w === 1)).toBe(true)
    const tops = one.map((item) => item.y).sort((a, b) => a - b)
    expect(new Set(tops).size).toBe(one.length)
  })

  it('places an item in pixels: 42 px rows, the width split in twenty', () => {
    expect(position({ i: 'a', x: 10, y: 6, w: 10, h: 9 }, 1200, 20)).toEqual({ left: 600, top: 252, width: 600, height: 378 })
  })
})
