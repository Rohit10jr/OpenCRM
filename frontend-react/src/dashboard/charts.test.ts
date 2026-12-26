import { describe, expect, it } from 'vitest'
import { axisTooltip, isError, plotted, readAxisChart, readDonutChart, readNumberChart, type AxisChartConfig } from './charts'

describe('reading a dashboard item (DashboardItem.vue, frappe-ui v1 charts)', () => {
  it('takes a number card with a value; an unknown chart is the backend\'s error', () => {
    expect(readNumberChart({ title: 'Total leads', value: 5 })).toMatchObject({ value: 5 })
    expect(readNumberChart({ error: 'Invalid chart name' })).toEqual({ error: 'Invalid chart name' })
  })

  it('refuses an axis chart without axes, and swapped axes on a time axis or a line', () => {
    expect(isError(readAxisChart({ error: 'Invalid chart name' }))).toBe(true)
    const base = { data: [], xAxis: { key: 'stage', type: 'category' }, yAxis: {}, series: [{ name: 'count', type: 'bar' }] }
    expect(isError(readAxisChart({ ...base, swapXY: true }))).toBe(false)
    expect(readAxisChart({ ...base, swapXY: true, xAxis: { key: 'd', type: 'time' } })).toEqual({ error: 'Swap axes is not supported for time series data' })
    expect(isError(readAxisChart({ ...base, swapXY: true, series: [{ name: 'v', type: 'line' }] }))).toBe(true)
  })

  it("reads the funnel's colour by bar", () => {
    const config = readAxisChart({
      data: [],
      xAxis: { key: 'stage', type: 'category' },
      swapXY: true,
      series: [{ name: 'count', type: 'bar', echartOptions: { colorBy: 'data' } }],
    }) as AxisChartConfig
    expect(config.series[0].colorByData).toBe(true)
  })

  it('takes a donut with no rows as empty', () => {
    expect(readDonutChart({ title: 'Leads by source', categoryColumn: 'source', valueColumn: 'count' })).toMatchObject({ data: [] })
  })

  it("plots nothing for forecasted revenue's empty month", () => {
    expect(plotted('')).toBeNull()
    expect(plotted(null)).toBeNull()
    expect(plotted(0)).toBe(0)
    expect(plotted('12.5')).toBe(12.5)
  })

  it('writes the x, then the values largest first without zeros', () => {
    const config = {
      data: [],
      xAxis: { key: 'date', type: 'time', timeGrain: 'day' },
      yAxis: {},
      series: [{ name: 'leads', type: 'line' }, { name: 'deals', type: 'line' }, { name: 'won_deals', type: 'line' }],
    } as AxisChartConfig
    expect(axisTooltip(config, { date: '2026-12-14', leads: 5, deals: 6, won_deals: 0 })).toEqual(['December 14, 2026', 'Deals: 6', 'Leads: 5'])
  })
})
