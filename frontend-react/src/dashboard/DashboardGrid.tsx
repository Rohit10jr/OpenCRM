import { Tooltip } from '@/components/ui/primitives'
import { AxisChart } from './AxisChart'
import { isError, readAxisChart, readDonutChart, readNumberChart, type DashboardItem } from './charts'
import { DonutChart } from './DonutChart'
import { arrange, columnsFor, gridHeight, position } from './gridLayout'
import { NumberChart } from './NumberChart'
import { useElementSize } from './useElementSize'

/**
 * `components/Dashboard/DashboardGrid.vue`, read-only: each item where the stored layout puts
 * it (`gridLayout.ts`), drawn by `DashboardItem`. Nothing is drawn for an empty layout, as Vue.
 */
export function DashboardGrid({ items }: { items: DashboardItem[] }) {
  const [ref, size] = useElementSize<HTMLDivElement>()
  const cols = columnsFor(size.width)
  const placed = arrange(
    items.map((item) => item.layout),
    cols,
  )

  return (
    <div className="flex-1 p-3">
      <div ref={ref} className="relative w-full" style={{ height: gridHeight(placed) }} data-testid="dashboard-grid">
        {size.width > 0
          ? items.map((item, index) => {
              const box = position(placed[index], size.width, cols)
              return (
                <div
                  key={item.layout.i ?? `${item.name}-${index}`}
                  className="absolute flex p-2 text-ink-gray-8"
                  style={box}
                  data-testid="dashboard-item"
                  data-name={item.name}
                  data-type={item.type}
                >
                  <div className="flex h-full w-full items-center justify-center">
                    <DashboardItemView item={item} />
                  </div>
                </div>
              )
            })
          : null}
      </div>
    </div>
  )
}

/** `components/Dashboard/DashboardItem.vue`: the item's frame by its type, and its chart once it has data. */
function DashboardItemView({ item }: { item: DashboardItem }) {
  if (item.type === 'number_chart') {
    const config = item.data ? readNumberChart(item.data) : null
    return (
      <div className="flex h-full w-full cursor-pointer overflow-hidden rounded shadow">
        {config ? (
          isError(config) ? (
            <ChartError message={config.error} />
          ) : (
            <Tooltip text={config.tooltip}>
              <div className="flex w-full items-start">
                <NumberChart config={config} />
              </div>
            </Tooltip>
          )
        ) : null}
      </div>
    )
  }
  if (item.type === 'spacer') return <div className="h-full w-full overflow-hidden rounded bg-surface-white" />
  if (item.type === 'axis_chart') {
    const config = item.data ? readAxisChart(item.data) : null
    return (
      <div className="h-full w-full rounded-md bg-surface-white shadow">
        {config ? isError(config) ? <ChartError message={config.error} /> : <AxisChart config={config} /> : null}
      </div>
    )
  }
  if (item.type === 'donut_chart') {
    const config = item.data ? readDonutChart(item.data) : null
    return (
      <div className="h-full w-full overflow-hidden rounded-md bg-surface-white shadow">
        {config ? isError(config) ? <ChartError message={config.error} /> : <DonutChart config={config} /> : null}
      </div>
    )
  }
  return <div className="h-full w-full" />
}

/** ECharts' own error state: the reason, in red, in the middle of the item. */
function ChartError({ message }: { message: string }) {
  return (
    <div className="flex h-full w-full items-center justify-center p-2 text-center text-sm text-red-600" data-testid="chart-error">
      Error: {message}
    </div>
  )
}
