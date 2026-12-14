import { useLayoutEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import type { NumberChartConfig } from './charts'
import { formatValue } from './format'
import { fitFontSize } from './scales'
import { useElementSize } from './useElementSize'

/**
 * frappe-ui's v1 `NumberChart`: the title, the value shortened ("1.2K") between its prefix
 * and suffix, and the delta with its arrow, green when it is good news and red when not
 * (`negativeIsBetter` turns that round). A delta of 0 is not shown. Vue draws the prefix as
 * HTML; here it is text, as every chart label is. Vue cuts a value too wide for its card with
 * an ellipsis; here the value's size steps down until it fits (`fitFontSize`).
 */
export function NumberChart({ config }: { config: NumberChartConfig }) {
  const delta = Number(config.delta) || 0
  const good = config.negativeIsBetter ? delta < 0 : delta >= 0
  const value = `${config.prefix ?? ''}${formatValue(config.value, 1, true)}${config.suffix ?? ''}`

  const [boxRef, box] = useElementSize<HTMLDivElement>()
  const measureRef = useRef<HTMLSpanElement>(null)
  const [fontSize, setFontSize] = useState(24)
  useLayoutEffect(() => {
    setFontSize(fitFontSize(measureRef.current?.offsetWidth ?? 0, box.width))
  }, [value, box.width])

  return (
    <div
      className={cn('relative flex max-h-[140px] w-full items-center gap-2 overflow-hidden bg-surface-white px-6 pt-5 text-ink-gray-8', delta ? 'pb-6' : 'pb-3')}
      data-testid="number-chart"
    >
      <div className="flex w-full min-w-0 flex-col">
        <span className="truncate text-sm font-medium text-ink-gray-5" data-testid="chart-title">
          {config.title}
        </span>
        <div
          ref={boxRef}
          className="flex h-10 flex-1 shrink-0 items-center overflow-hidden whitespace-nowrap font-semibold text-ink-gray-6"
          style={{ fontSize }}
          data-testid="number-value"
        >
          {value}
        </div>
        {/* The value at 24 px, unseen, for its natural width. */}
        <span ref={measureRef} aria-hidden className="pointer-events-none invisible absolute left-0 top-0 whitespace-nowrap text-[24px] font-semibold">
          {value}
        </span>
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
