import type { ReactNode } from 'react'
import { colorAt, plotted, axisTooltip, type AxisChartConfig, type Series } from './charts'
import { formatLabel, formatValue, parseDay } from './format'
import { alignedScale, bands, fitAxisTitles, truncateText, labelStep, scaleTime, scaleValue, textWidth, timeExtent, timeTicks, valueScale } from './scales'
import { useElementSize } from './useElementSize'

/**
 * frappe-ui's v1 `AxisChart` (`axisChartOptions.ts`, `eChartOptions.ts`), drawn as SVG: the
 * title and subtitle, the y axis' title above it ("↑ Count") and a second one on the right
 * for a series on `y2` ("Deal value ($) ↑"), grid lines at the value ticks, shortened tick
 * labels, bars (rounded at the end, 60 px at most) and lines with their points, a legend
 * when there is more than one series, and, with `swapXY`, horizontal bars with the value axis
 * on top and the first category at the top. Hovering an x shows its values in the browser's
 * own tooltip.
 */
export function AxisChart({ config }: { config: AxisChartConfig }) {
  const [ref, size] = useElementSize<HTMLDivElement>()
  return (
    <div className="flex h-full w-full min-w-0 flex-col overflow-hidden px-4 py-2" data-testid="axis-chart">
      <ChartTitle title={config.title} subtitle={config.subtitle} />
      <div ref={ref} className="relative mt-2 min-h-0 flex-1">
        {size.width > 0 && size.height > 0 ? (
          config.swapXY ? <SwappedPlot config={config} width={size.width} height={size.height} /> : <Plot config={config} width={size.width} height={size.height} />
        ) : null}
      </div>
      {config.series.length > 1 ? (
        <Legend items={config.series.map((s, index) => ({ label: formatLabel(s.name), color: colorAt(index) }))} />
      ) : null}
    </div>
  )
}

export function ChartTitle({ title, subtitle }: { title?: string; subtitle?: string }) {
  return (
    <div className="pl-[0.8%] pt-1">
      <div className="text-[14px] font-medium leading-6 text-ink-gray-8" data-testid="chart-title">
        {title}
      </div>
      {subtitle ? (
        <div className="-mt-0.5 text-[13px] leading-5 text-ink-gray-6" data-testid="chart-subtitle">
          {subtitle}
        </div>
      ) : null}
    </div>
  )
}

export function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <div className="flex flex-wrap justify-center gap-x-3 gap-y-1 px-6 pb-2.5 pt-1 text-xs text-ink-gray-8" data-testid="chart-legend">
      {items.map((item, index) => (
        <span key={`${item.label}-${index}`} className="flex items-center gap-1">
          <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: item.color }} />
          {item.label}
        </span>
      ))}
    </div>
  )
}

const AXIS = '#54555a'
const GRID = '#e2e8f0'
const FONT = { fontSize: 12, fill: AXIS }

/** A bar's outline with its far end rounded (2 px), as `getBarSeriesOptions`' `borderRadius`. */
function barPath(x: number, y: number, w: number, h: number, end: 'top' | 'right'): string {
  const r = Math.min(2, w / 2, h / 2)
  if (w <= 0 || h <= 0) return ''
  if (end === 'top') {
    return `M ${x} ${y + h} V ${y + r} Q ${x} ${y} ${x + r} ${y} H ${x + w - r} Q ${x + w} ${y} ${x + w} ${y + r} V ${y + h} Z`
  }
  return `M ${x} ${y} H ${x + w - r} Q ${x + w} ${y} ${x + w} ${y + r} V ${y + h - r} Q ${x + w} ${y + h} ${x + w - r} ${y + h} H ${x} Z`
}

function Plot({ config, width, height }: { config: AxisChartConfig; width: number; height: number }) {
  const rows = config.data
  const key = config.xAxis.key
  const left = config.series.filter((s) => s.axis !== 'y2')
  const right = config.series.filter((s) => s.axis === 'y2')
  const valuesOf = (series: Series[]) => series.flatMap((s) => rows.map((row) => plotted(row[s.name]) ?? NaN))
  const y = valueScale(valuesOf(left))
  const y2 = right.length ? alignedScale(valuesOf(right), y) : null
  const yLabels = y.ticks.map((t) => formatValue(t, 1, true))
  const y2Labels = y2 ? y2.ticks.map((t) => formatValue(t, 1, true)) : []

  const leftPad = width * 0.01 + Math.max(...yLabels.map((label) => textWidth(label))) + 8
  const rightPad = y2 ? Math.max(...y2Labels.map((label) => textWidth(label))) + 8 : width * 0.015
  const top = 22
  const bottom = 30
  const plotW = Math.max(1, width - leftPad - rightPad)
  const plotH = Math.max(1, height - top - bottom)
  const yAt = (value: number, scale = y) => top + plotH - scaleValue(value, scale, plotH)
  // The two axis titles share the row above the plot; they are cut rather than drawn over each other.
  const yTitle = config.yAxis.title ? `↑ ${config.yAxis.title}` : ''
  const y2Title = y2 && config.y2Axis?.title ? `${config.y2Axis.title} ↑` : ''
  const titles = fitAxisTitles(yTitle, y2Title, plotW + 2)

  const time = config.xAxis.type === 'time'
  const extent = time ? timeExtent(rows.map((row) => row[key]), config.xAxis.timeGrain ?? 'day') : null
  const band = bands(rows.length, plotW)
  const firstDay = time ? Math.min(...rows.map((row) => parseDay(row[key])?.getTime() ?? Infinity)) : Infinity
  const xAt = (row: Record<string, unknown>, index: number) => {
    if (time) {
      const day = parseDay(row[key])
      return leftPad + (extent && day ? scaleTime(day.getTime(), extent, plotW) : 0)
    }
    return leftPad + band.center(index)
  }

  const bars = config.series.filter((s) => s.type === 'bar')
  const barWidth = time ? Math.min(60, (plotW / Math.max(rows.length, 1)) * 0.6) : band.bar
  const eachBar = bars.length ? barWidth / bars.length : 0

  const marks: ReactNode[] = []
  config.series.forEach((s, seriesIndex) => {
    const scale = s.axis === 'y2' && y2 ? y2 : y
    const color = colorAt(seriesIndex)
    if (s.type === 'bar') {
      const slot = bars.indexOf(s)
      rows.forEach((row, index) => {
        const value = plotted(row[s.name])
        if (value === null) return
        const x = xAt(row, index) - barWidth / 2 + slot * eachBar
        const top0 = yAt(Math.max(value, 0), scale)
        const base = yAt(Math.min(value, 0), scale)
        marks.push(
          <path
            key={`bar-${s.name}-${index}`}
            d={barPath(x, top0, eachBar, base - top0, 'top')}
            fill={s.colorByData ? colorAt(index) : color}
            data-testid="axis-bar"
            data-series={s.name}
            data-x={String(row[key])}
            data-value={value}
          />,
        )
      })
      return
    }
    const points = rows
      .map((row, index) => ({ row, value: plotted(row[s.name]), x: xAt(row, index) }))
      .filter((p): p is { row: Record<string, unknown>; value: number; x: number } => p.value !== null)
      .sort((a, b) => a.x - b.x)
    // `connectNulls`: a missing value is skipped and its neighbours joined.
    const d = points.map((p, index) => `${index ? 'L' : 'M'} ${p.x} ${yAt(p.value, scale)}`).join(' ')
    if (s.type === 'area' && points.length) {
      marks.push(<path key={`area-${s.name}`} d={`${d} L ${points[points.length - 1].x} ${yAt(0, scale)} L ${points[0].x} ${yAt(0, scale)} Z`} fill={color} opacity={0.5} />)
    }
    marks.push(<path key={`line-${s.name}`} d={d} fill="none" stroke={color} strokeWidth={2} data-testid="axis-line" data-series={s.name} />)
    if (s.showDataPoints) {
      points.forEach((p, index) =>
        marks.push(
          <circle key={`point-${s.name}-${index}`} cx={p.x} cy={yAt(p.value, scale)} r={3.5} fill={color} data-testid="axis-point" data-series={s.name} data-x={String(p.row[key])} data-value={p.value} />,
        ),
      )
    }
  })

  // The x labels: every category that fits (every n-th when they do not), or the time ticks.
  const xLabels: ReactNode[] = []
  if (time && extent) {
    for (const tick of timeTicks(extent, plotW, config.xAxis.timeGrain ?? 'day', 70, Number.isFinite(firstDay) ? firstDay : undefined)) {
      const at = leftPad + scaleTime(tick.time, extent, plotW)
      // A label at either end is kept inside the chart (ECharts moves it in the same way).
      const half = textWidth(tick.label) / 2
      const anchor = at + half > width ? 'end' : at - half < 0 ? 'start' : 'middle'
      xLabels.push(
        <text key={tick.time} x={at} y={top + plotH + 20} textAnchor={anchor} {...FONT} fontWeight={tick.strong ? 600 : 400} data-testid="axis-x-label">
          {tick.label}
        </text>,
      )
    }
  } else {
    const labels = rows.map((row) => String(row[key] ?? ''))
    const step = labelStep(labels.map((label) => textWidth(label)), band.band)
    labels.forEach((label, index) => {
      if (index % step) return
      xLabels.push(
        <text key={`x-${index}`} x={xAt(rows[index], index)} y={top + plotH + 20} textAnchor="middle" {...FONT} data-testid="axis-x-label">
          {label}
        </text>,
      )
    })
  }

  // One hover target per x: the band of a category, or half-way to each neighbour of a day.
  const xs = rows.map((row, index) => xAt(row, index))
  const hover = rows.map((row, index) => {
    const from = time ? (index ? (xs[index - 1] + xs[index]) / 2 : leftPad) : leftPad + band.band * index
    const to = time ? (index < rows.length - 1 ? (xs[index] + xs[index + 1]) / 2 : leftPad + plotW) : from + band.band
    return (
      <rect key={`hover-${index}`} x={Math.min(from, to)} y={top} width={Math.abs(to - from)} height={plotH} fill="transparent" data-testid="axis-hover">
        <title>{axisTooltip(config, row).join('\n')}</title>
      </rect>
    )
  })

  return (
    <svg width={width} height={height} className="absolute inset-0" role="img" aria-label={config.title}>
      {y.ticks.map((tick) => (
        <line key={`grid-${tick}`} x1={leftPad} x2={leftPad + plotW} y1={yAt(tick)} y2={yAt(tick)} stroke={GRID} />
      ))}
      {y.ticks.map((tick, index) => (
        <text key={`y-${tick}`} x={leftPad - 8} y={yAt(tick) + 4} textAnchor="end" {...FONT} data-testid="axis-y-label">
          {yLabels[index]}
        </text>
      ))}
      {y2?.ticks.map((tick, index) => (
        <text key={`y2-${tick}`} x={leftPad + plotW + 8} y={yAt(tick, y2) + 4} textAnchor="start" {...FONT}>
          {y2Labels[index]}
        </text>
      ))}
      {config.yAxis.title ? (
        <text x={leftPad - 2} y={top - 10} {...FONT} fill="#0f172a" data-testid="axis-y-title">
          {titles[0]}
          {titles[0] !== yTitle ? <title>{yTitle}</title> : null}
        </text>
      ) : null}
      {y2 && config.y2Axis?.title ? (
        <text x={leftPad + plotW} y={top - 10} textAnchor="end" {...FONT} fill="#0f172a" data-testid="axis-y2-title">
          {titles[1]}
          {titles[1] !== y2Title ? <title>{y2Title}</title> : null}
        </text>
      ) : null}
      <line x1={leftPad} x2={leftPad + plotW} y1={yAt(0)} y2={yAt(0)} stroke={AXIS} />
      {marks}
      {xLabels}
      {hover}
    </svg>
  )
}

/** `swapXY` (the funnel): categories down the left, first at the top; values along the top. */
function SwappedPlot({ config, width, height }: { config: AxisChartConfig; width: number; height: number }) {
  const rows = config.data
  const key = config.xAxis.key
  const x = valueScale(config.series.flatMap((s) => rows.map((row) => plotted(row[s.name]) ?? NaN)))
  const labels = rows.map((row) => String(row[key] ?? ''))
  const leftPad = width * 0.01 + Math.max(0, ...labels.map((label) => textWidth(label))) + 8
  // The last value tick is centred on the plot's right end: room for half of it.
  const rightPad = Math.max(width * 0.025, textWidth(formatValue(x.ticks[x.ticks.length - 1], 1, true)) / 2 + 2)
  const top = 40
  const bottom = 10
  const plotW = Math.max(1, width - leftPad - rightPad)
  const plotH = Math.max(1, height - top - bottom)
  const xAt = (value: number) => leftPad + scaleValue(value, x, plotW)
  const band = bands(rows.length, plotH)
  const step = labelStep(labels.map(() => 14), band.band)

  return (
    <svg width={width} height={height} className="absolute inset-0" role="img" aria-label={config.title}>
      {x.ticks.map((tick) => (
        <g key={`v-${tick}`}>
          <line x1={xAt(tick)} x2={xAt(tick)} y1={top} y2={top + plotH} stroke={GRID} />
          <text x={xAt(tick)} y={top - 8} textAnchor="middle" {...FONT} data-testid="axis-y-label">
            {formatValue(tick, 1, true)}
          </text>
        </g>
      ))}
      {config.yAxis.title ? (
        <text x={leftPad + plotW} y={top - 26} textAnchor="end" {...FONT} fill="#0f172a" data-testid="axis-y-title">
          {truncateText(`${config.yAxis.title} →`, plotW)}
          {truncateText(`${config.yAxis.title} →`, plotW) !== `${config.yAxis.title} →` ? <title>{`${config.yAxis.title} →`}</title> : null}
        </text>
      ) : null}
      <line x1={leftPad} x2={leftPad} y1={top} y2={top + plotH} stroke={AXIS} />
      {config.series.map((s, seriesIndex) =>
        rows.map((row, index) => {
          const value = plotted(row[s.name])
          if (value === null) return null
          const thickness = band.bar / config.series.length
          const y0 = top + band.center(index) - band.bar / 2 + seriesIndex * thickness
          return (
            <path
              key={`bar-${s.name}-${index}`}
              d={barPath(xAt(Math.min(value, 0)), y0, xAt(Math.max(value, 0)) - xAt(Math.min(value, 0)), thickness, 'right')}
              fill={s.colorByData ? colorAt(index) : colorAt(seriesIndex)}
              data-testid="axis-bar"
              data-series={s.name}
              data-x={labels[index]}
              data-value={value}
            />
          )
        }),
      )}
      {labels.map((label, index) =>
        index % step ? null : (
          <text key={`c-${index}`} x={leftPad - 6} y={top + band.center(index) + 4} textAnchor="end" {...FONT} data-testid="axis-x-label">
            {label}
          </text>
        ),
      )}
      {rows.map((row, index) => (
        <rect key={`hover-${index}`} x={leftPad} y={top + band.band * index} width={plotW} height={band.band} fill="transparent" data-testid="axis-hover">
          <title>{axisTooltip(config, row).join('\n')}</title>
        </rect>
      ))}
    </svg>
  )
}
