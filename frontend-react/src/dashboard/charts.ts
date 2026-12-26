/**
 * What `GET /api/v1/dashboard/` answers (backend_v2 `dashboard/charts.py`): the stored layout,
 * each item with its chart's `data`. An item's `type` picks what draws it, as
 * `components/Dashboard/DashboardItem.vue` does: `number_chart`, `axis_chart`, `donut_chart`
 * and `spacer`; any other type draws nothing. These readers check a payload has what its
 * chart needs, where frappe-ui's chart would throw and show "Error: …" in the item.
 */
import type { GridItem } from './gridLayout'
import { formatDate, formatLabel, formatValue } from './format'

export type DashboardItem = {
  name: string
  type: string
  tooltip?: string
  layout: GridItem
  data: unknown
}

export type NumberChartConfig = {
  title?: string
  tooltip?: string
  value: number
  prefix?: string
  suffix?: string
  delta?: number
  deltaPrefix?: string
  deltaSuffix?: string
  negativeIsBetter?: boolean
}

export type Series = { name: string; type: 'bar' | 'line' | 'area'; axis?: 'y' | 'y2'; showDataPoints?: boolean; colorByData?: boolean }

export type AxisChartConfig = {
  data: Record<string, unknown>[]
  title?: string
  subtitle?: string
  xAxis: { key: string; type: 'category' | 'time' | 'value'; timeGrain?: string; title?: string }
  yAxis: { title?: string }
  y2Axis?: { title?: string }
  swapXY?: boolean
  series: Series[]
}

export type DonutChartConfig = {
  data: Record<string, unknown>[]
  title?: string
  subtitle?: string
  categoryColumn: string
  valueColumn: string
}

/** ECharts 6.1.0's default palette (`visual/tokens.ts`, `color.theme`): Vue's charts pass no colours. */
export const PALETTE = ['#5070dd', '#b6d634', '#505372', '#ff994d', '#0ca8df', '#ffd10a', '#fb628b', '#785db0', '#3fbe95']

export const colorAt = (index: number) => PALETTE[index % PALETTE.length]

const isObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)

/** Why a payload cannot be drawn: the backend's own `error` when it sent one. */
function failure(data: unknown, fallback: string): { error: string } {
  return { error: isObject(data) && typeof data.error === 'string' ? data.error : fallback }
}

export function readNumberChart(data: unknown): NumberChartConfig | { error: string } {
  if (!isObject(data) || Number.isNaN(Number(data.value))) return failure(data, 'This chart has no value')
  return data as NumberChartConfig
}

/** `axisChartOptions.ts` throws without an x axis, and for swapped axes on anything but bars on one axis. */
export function readAxisChart(data: unknown): AxisChartConfig | { error: string } {
  if (!isObject(data) || !isObject(data.xAxis) || !Array.isArray(data.series)) return failure(data, 'This chart has no axes')
  const config = data as unknown as AxisChartConfig
  if (config.swapXY && config.xAxis.type === 'time') return { error: 'Swap axes is not supported for time series data' }
  if (config.swapXY && config.series.some((s) => s.axis === 'y2' || s.type !== 'bar')) {
    return { error: 'Swap axes is not supported for non-bar series or y2 axis' }
  }
  return {
    ...config,
    data: Array.isArray(config.data) ? config.data : [],
    yAxis: isObject(config.yAxis) ? config.yAxis : {},
    series: config.series.map((s) => {
      const options = (s as { echartOptions?: { colorBy?: string } }).echartOptions
      return { ...s, colorByData: options?.colorBy === 'data' }
    }),
  }
}

export function readDonutChart(data: unknown): DonutChartConfig | { error: string } {
  if (!isObject(data)) return failure(data, 'This chart has no data')
  return { ...(data as unknown as DonutChartConfig), data: Array.isArray(data.data) ? (data.data as Record<string, unknown>[]) : [] }
}

export const isError = (value: object): value is { error: string } => 'error' in value

/** A plotted value: a number, or nothing for `''` and null (`forecasted_revenue` sends `''` for a month's zero). */
export function plotted(value: unknown): number | null {
  if (value === '' || value === null || value === undefined) return null
  const number = Number(value)
  return Number.isNaN(number) ? null : number
}

/**
 * The axis tooltip's lines for one x (`eChartOptions.ts`' formatter): the x (a date as its
 * grain writes it), then each series' value, largest first, a value of 0 left out.
 */
export function axisTooltip(config: AxisChartConfig, row: Record<string, unknown>): string[] {
  const x = row[config.xAxis.key]
  const head = config.xAxis.type === 'time' ? formatDate(x, config.xAxis.timeGrain) : String(x ?? '')
  const lines = config.series
    .map((s) => ({ name: s.name, value: row[s.name] }))
    // Strictly 0, as Vue's: a `''` month stays and is written as 0.
    .filter((p) => p.value !== 0)
    .sort((a, b) => Number(b.value) - Number(a.value))
    .map((p) => `${formatLabel(p.name)}: ${formatValue(p.value)}`)
  return [head, ...lines]
}
