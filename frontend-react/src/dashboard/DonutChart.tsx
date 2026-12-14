import { ChartTitle, Legend } from './AxisChart'
import { colorAt, type DonutChartConfig } from './charts'
import { formatValue } from './format'
import { arcPath, slices } from './scales'
import { useElementSize } from './useElementSize'

/**
 * frappe-ui's v1 `DonutChart` (`donutChartOptions.ts`), drawn as SVG: largest slice first,
 * clockwise from the top, between 40% and 70% of the radius, centred in the item; the legend
 * below writes each slice's share ("Qualification (67%)"); with nothing to show, ECharts'
 * empty grey ring. Hovering a slice shows its value and share in the browser's own tooltip.
 */
export function DonutChart({ config }: { config: DonutChartConfig }) {
  const [ref, size] = useElementSize<HTMLDivElement>()
  const parts = slices(config.data, (row) => row[config.valueColumn])
  const label = (row: Record<string, unknown>) => String(row[config.categoryColumn] ?? '')

  const radius = Math.min(size.width, size.height) / 2
  const cx = size.width / 2
  const cy = size.height / 2
  const inner = radius * 0.4
  const outer = radius * 0.7
  const drawn = parts.filter((part) => part.end > part.start)

  return (
    <div className="h-full w-full min-w-0 overflow-hidden px-4 py-2" data-testid="donut-chart">
      <div ref={ref} className="relative h-full w-full">
        {size.width > 0 && size.height > 0 ? (
          <svg width={size.width} height={size.height} className="absolute inset-0" role="img" aria-label={config.title}>
            {drawn.length ? (
              drawn.map((part, index) => (
                <path
                  key={`${label(part.row)}-${index}`}
                  d={arcPath(cx, cy, inner, outer, part.start, part.end)}
                  fill={colorAt(parts.indexOf(part))}
                  // A slice that is the whole ring has no edge to mark.
                  stroke={drawn.length > 1 ? '#fff' : 'none'}
                  strokeWidth={1}
                  fillRule="evenodd"
                  data-testid="donut-slice"
                  data-label={label(part.row)}
                  data-value={part.value}
                >
                  <title>{`${label(part.row)}: ${formatValue(part.value, 1, true)} (${part.percent}%)`}</title>
                </path>
              ))
            ) : (
              <path d={arcPath(cx, cy, inner, outer, 0, Math.PI * 2)} fill="lightgray" fillRule="evenodd" data-testid="donut-empty" />
            )}
          </svg>
        ) : null}
        <div className="absolute left-0 right-0 top-0">
          <ChartTitle title={config.title} subtitle={config.subtitle} />
        </div>
        {parts.length ? (
          <div className="absolute bottom-0 left-0 right-0">
            <Legend items={parts.map((part, index) => ({ label: `${label(part.row)} (${part.percent}%)`, color: colorAt(index) }))} />
          </div>
        ) : null}
      </div>
    </div>
  )
}
