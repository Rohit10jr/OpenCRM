import { cn } from '@/lib/utils'
import type { NumberChartConfig } from './charts'
import { formatValue } from './format'

/**
 * frappe-ui's v1 `NumberChart`: the title, the value shortened ("1.2K") between its prefix
 * and suffix, and the delta with its arrow, green when it is good news and red when not
 * (`negativeIsBetter` turns that round). A delta of 0 is not shown. Vue draws the prefix as
 * HTML; here it is text, as every chart label is.
 */
export function NumberChart({ config }: { config: NumberChartConfig }) {
  const delta = Number(config.delta) || 0
  const good = config.negativeIsBetter ? delta < 0 : delta >= 0
  return (
    <div
      className={cn('flex max-h-[140px] w-full items-center gap-2 overflow-hidden bg-surface-white px-6 pt-5 text-ink-gray-8', delta ? 'pb-6' : 'pb-3')}
      data-testid="number-chart"
    >
      <div className="flex w-full flex-col">
        <span className="truncate text-sm font-medium text-ink-gray-5" data-testid="chart-title">
          {config.title}
        </span>
        <div className="flex flex-1 shrink-0 items-center gap-0.5 truncate text-[24px] font-semibold leading-10 text-ink-gray-6" data-testid="number-value">
          {config.prefix ? <span>{config.prefix}</span> : null}
          {formatValue(config.value, 1, true)}
          {config.suffix}
        </div>
        {delta ? (
          <div className={cn('flex items-center gap-0.5 text-xs font-medium', good ? 'text-green-600' : 'text-red-600')} data-testid="number-delta">
            <span>{delta >= 0 ? '↑' : '↓'}</span>
            <span>
              {config.deltaPrefix}
              {formatValue(delta, 1, true)}
              {config.deltaSuffix}
            </span>
          </div>
        ) : null}
      </div>
    </div>
  )
}
