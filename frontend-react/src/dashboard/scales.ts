/**
 * The arithmetic of the dashboard's SVG charts, as pure functions. Vue's charts are ECharts
 * 6.1.0 (through frappe-ui's v1 `AxisChart` and `DonutChart`); where a rule here is ECharts'
 * own it says so, and where it is a simpler stand-in it says that too.
 */
import { parseDay, shortMonth } from './format'

// ---------------------------------------------------------------- value axes

/** ECharts' `nice` (`util/number.ts`): 1, 2, 3, 5 or 10 times a power of ten. */
export function nice(value: number, round: boolean): number {
  if (!(value > 0)) return 0
  const exponent = Math.floor(Math.log10(value))
  const exp10 = Math.pow(10, exponent)
  const f = value / exp10
  let nf: number
  if (round) nf = f < 1.5 ? 1 : f < 2.5 ? 2 : f < 4 ? 3 : f < 7 ? 5 : 10
  else nf = f <= 1 ? 1 : f <= 2 ? 2 : f <= 3 ? 3 : f <= 5 ? 5 : 10
  const result = nf * exp10
  return exponent >= -20 ? +result.toFixed(exponent < 0 ? -exponent : 0) : result
}

export type ValueScale = { min: number; max: number; interval: number; ticks: number[] }

const SPLIT_NUMBER = 5

function ticksOf(min: number, max: number, interval: number): number[] {
  const ticks: number[] = []
  const decimals = Math.max(0, -Math.floor(Math.log10(interval)) + 1)
  for (let i = 0; min + i * interval <= max + interval / 1e6; i++) ticks.push(+(min + i * interval).toFixed(decimals))
  return ticks
}

/**
 * A value axis from zero (`scale: false`), as ECharts' interval scale makes one: the largest
 * value with `boundaryGap: ['0%', '1%']` above it, five splits rounded to a nice interval,
 * the ends rounded out to it. Nothing to show, or only zeros, is 0 to 1.
 */
export function valueScale(values: number[]): ValueScale {
  const finite = values.filter((v) => Number.isFinite(v))
  let min = Math.min(0, ...finite)
  let max = Math.max(0, ...finite)
  if (max > min) max += (max - min) * 0.01
  if (min === max) max = min === 0 ? 1 : max + Math.abs(max) / 2
  const interval = nice((max - min) / SPLIT_NUMBER, true)
  min = Math.floor(min / interval) * interval
  max = Math.ceil(max / interval) * interval
  return { min, max, interval, ticks: ticksOf(min, max, interval) }
}

/**
 * The right-hand axis with `alignTicks`: as many splits as the left one, so the grid lines
 * are shared. ECharts' `alignScaleTicks` searches for the interval; this takes the smallest
 * nice one that reaches the largest value.
 */
export function alignedScale(values: number[], primary: ValueScale): ValueScale {
  const splits = primary.ticks.length - 1
  const finite = values.filter((v) => Number.isFinite(v))
  let max = Math.max(0, ...finite)
  if (max > 0) max += max * 0.01
  else max = 1
  const interval = nice(max / splits, false)
  return { min: 0, max: interval * splits, interval, ticks: ticksOf(0, interval * splits, interval) }
}

/** Where a value falls along `length` pixels of a value axis, from its start. */
export function scaleValue(value: number, scale: ValueScale, length: number): number {
  if (scale.max === scale.min) return 0
  return ((value - scale.min) / (scale.max - scale.min)) * length
}

// ---------------------------------------------------------------- category axes

/**
 * A category axis with `boundaryGap` (ECharts' default for categories): each category a band,
 * a bar 80% of it (`barCategoryGap: '20%'`) and at most 60 px (`barMaxWidth: 60`), a line's
 * point at its middle.
 */
export function bands(count: number, length: number) {
  const band = count ? length / count : length
  const bar = Math.min(band * 0.8, 60)
  return { band, bar, center: (index: number) => band * index + band / 2 }
}

/**
 * Which category labels to write when they do not all fit (ECharts' `hideOverlap` and its
 * label interval): every `step`-th, from the first. `widths` are the labels' widths along
 * the axis, `room` the length of one band.
 */
export function labelStep(widths: number[], room: number, gap = 8): number {
  const widest = Math.max(0, ...widths) + gap
  if (!(room > 0) || widest <= room) return 1
  return Math.ceil(widest / room)
}

/** A text's width in pixels, estimated for the 12 px sans-serif the axes use. */
export function textWidth(text: string, size = 12): number {
  return Math.ceil(String(text).length * size * 0.58)
}

// ---------------------------------------------------------------- axis titles

/** `text` cut with an ellipsis to fit `width` pixels (estimated as `textWidth` does). */
export function truncateText(text: string, width: number): string {
  if (textWidth(text) <= width) return text
  let kept = text
  while (kept.length && textWidth(`${kept}…`) > width) kept = kept.slice(0, -1)
  return kept.trimEnd() ? `${kept.trimEnd()}…` : ''
}

/**
 * The left and right axis titles sharing one row `room` pixels wide. ECharts draws both at the
 * axes' ends and lets them overlap on a narrow chart; here, when they do not both fit, the
 * shorter keeps its text if it fits in half and the longer takes what is left, each cut with an
 * ellipsis as needed.
 */
export function fitAxisTitles(left: string, right: string, room: number, gap = 12): [string, string] {
  if (!right) return [truncateText(left, room), '']
  if (!left) return ['', truncateText(right, room)]
  const available = Math.max(0, room - gap)
  if (textWidth(left) + textWidth(right) <= available) return [left, right]
  const half = available / 2
  if (textWidth(left) <= half) return [left, truncateText(right, available - textWidth(left))]
  if (textWidth(right) <= half) return [truncateText(left, available - textWidth(right)), right]
  return [truncateText(left, half), truncateText(right, half)]
}

// ---------------------------------------------------------------- time axes

export type TimeTick = { time: number; label: string; strong: boolean }

const DAY = 86_400_000

/**
 * A time axis' extent: the first to the last day in the data, one grain either side when
 * there is a single day. ECharts rounds a time axis' ends out to its ticks; this keeps the
 * data's own ends.
 */
export function timeExtent(days: unknown[], grain: string): [number, number] | null {
  const times = days.map((d) => parseDay(d)?.getTime()).filter((t): t is number => t !== undefined)
  if (!times.length) return null
  let min = Math.min(...times)
  let max = Math.max(...times)
  if (min === max) {
    const date = new Date(min)
    if (grain === 'month') {
      min = new Date(date.getFullYear(), date.getMonth() - 1, 1).getTime()
      max = new Date(date.getFullYear(), date.getMonth() + 1, 1).getTime()
    } else {
      min -= DAY
      max += DAY
    }
  }
  return [min, max]
}

/**
 * Ticks for a time axis `length` pixels long, at most one per `spacing` pixels: days (every
 * 1, 2, 3, 7 or 14) or months (every 1, 2, 3, 6 or 12); a `month` grain ticks months only. Labels follow ECharts' leveled
 * default: a year's first tick is the year, a month's first the month ("Dec"), any other day
 * its number.
 */
export function timeTicks(extent: [number, number], length: number, grain = 'day', spacing = 70, anchor?: number): TimeTick[] {
  const [min, max] = extent
  // The steps count from the first day with data, so that day keeps its tick when they thin.
  const from = new Date(anchor ?? min)
  const most = Math.max(1, Math.floor(length / spacing))
  const spanDays = (max - min) / DAY
  const ticks: TimeTick[] = []
  const label = (date: Date) => {
    if (date.getMonth() === 0 && date.getDate() === 1) return { label: String(date.getFullYear()), strong: true }
    if (date.getDate() === 1) return { label: shortMonth(date), strong: true }
    return { label: String(date.getDate()), strong: false }
  }
  const dayStep = grain === 'month' ? undefined : [1, 2, 3, 7, 14].find((step) => Math.floor(spanDays / step) + 1 <= most)
  if (dayStep) {
    let first = new Date(from.getFullYear(), from.getMonth(), from.getDate())
    while (new Date(first.getFullYear(), first.getMonth(), first.getDate() - dayStep).getTime() >= min) first = new Date(first.getFullYear(), first.getMonth(), first.getDate() - dayStep)
    for (let date = first; date.getTime() <= max; date = new Date(date.getFullYear(), date.getMonth(), date.getDate() + dayStep)) {
      if (date.getTime() >= min) ticks.push({ time: date.getTime(), ...label(date) })
    }
    return ticks
  }
  const spanMonths = spanDays / 30.44
  const monthStep = [1, 2, 3, 6, 12].find((step) => Math.floor(spanMonths / step) + 1 <= most) ?? Math.ceil(spanMonths / most / 12) * 12
  let first = new Date(from.getFullYear(), from.getMonth(), 1)
  while (new Date(first.getFullYear(), first.getMonth() - monthStep, 1).getTime() >= min) first = new Date(first.getFullYear(), first.getMonth() - monthStep, 1)
  for (let date = first; date.getTime() <= max; date = new Date(date.getFullYear(), date.getMonth() + monthStep, 1)) {
    if (date.getTime() >= min) ticks.push({ time: date.getTime(), ...label(date) })
  }
  return ticks
}

export function scaleTime(time: number, extent: [number, number], length: number): number {
  return extent[1] === extent[0] ? length / 2 : ((time - extent[0]) / (extent[1] - extent[0])) * length
}

// ---------------------------------------------------------------- donuts

/**
 * A donut slice as an SVG path: from `start` to `end`, in radians clockwise from twelve
 * o'clock (ECharts' pie starts at 90° and runs clockwise), between radii `inner` and `outer`.
 */
export function arcPath(cx: number, cy: number, inner: number, outer: number, start: number, end: number): string {
  // A whole ring: two circles, filled even-odd, with no radial edge (two half slices left a seam).
  if (end - start >= Math.PI * 2 - 1e-9) return `${circlePath(cx, cy, outer)} ${circlePath(cx, cy, inner)}`
  const point = (r: number, a: number) => `${round(cx + r * Math.sin(a))} ${round(cy - r * Math.cos(a))}`
  const large = end - start > Math.PI ? 1 : 0
  return [
    `M ${point(outer, start)}`,
    `A ${round(outer)} ${round(outer)} 0 ${large} 1 ${point(outer, end)}`,
    `L ${point(inner, end)}`,
    `A ${round(inner)} ${round(inner)} 0 ${large} 0 ${point(inner, start)}`,
    'Z',
  ].join(' ')
}

const round = (n: number) => Math.round(n * 100) / 100

/** A circle as one closed path of two half arcs. */
function circlePath(cx: number, cy: number, r: number): string {
  return `M ${round(cx)} ${round(cy - r)} A ${round(r)} ${round(r)} 0 1 1 ${round(cx)} ${round(cy + r)} A ${round(r)} ${round(r)} 0 1 1 ${round(cx)} ${round(cy - r)} Z`
}

/**
 * The number card's font size: Vue's 24 px, smaller when the value would not fit the card
 * (Vue cuts it off with an ellipsis). `natural` is the value's width at 24 px.
 */
export function fitFontSize(natural: number, available: number, max = 24, min = 8): number {
  if (!(natural > 0) || !(available > 0) || natural <= available) return max
  return Math.max(min, Math.floor((max * (available - 1)) / natural))
}

export type Slice<T> = { row: T; value: number; start: number; end: number; percent: number }

/**
 * The slices of a donut, largest first (`donutChartOptions.ts` sorts the rows by value,
 * descending), each with its share rounded as the legend writes it (`toFixed(0)`). A value
 * that is not a number counts for nothing in the total.
 */
export function slices<T>(rows: T[], valueOf: (row: T) => unknown): Slice<T>[] {
  const sorted = [...rows].sort((a, b) => {
    const x = valueOf(a) as number
    const y = valueOf(b) as number
    return x === y ? 0 : x > y ? -1 : 1
  })
  const values = sorted.map((row) => Number(valueOf(row)))
  const total = values.reduce((sum, v) => (Number.isNaN(v) ? sum : sum + v), 0)
  let angle = 0
  return sorted.map((row, index) => {
    const value = Number.isNaN(values[index]) ? 0 : values[index]
    const sweep = total > 0 ? (value / total) * Math.PI * 2 : 0
    const slice = { row, value, start: angle, end: angle + sweep, percent: total > 0 ? Number(((value / total) * 100).toFixed(0)) : 0 }
    angle += sweep
    return slice
  })
}
