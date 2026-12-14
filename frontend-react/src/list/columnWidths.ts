import type { CSSProperties } from 'react'
import type { ListColumn } from '@/api/types'

/**
 * Column sizing as frappe-ui's `ListView` does it (`getGridTemplateColumns`, a grid with
 * `gap-4`): a column's content is exactly its stored width, with a 1rem gap between columns.
 * Pure, so it is tested without a browser.
 */

/** The gap between two columns' contents, in rem: frappe-ui's `gap-4`. */
export const COLUMN_GAP_REM = 1

/** The selection column. */
export const SELECT_WIDTH = '2.5rem'

/**
 * A column's track: its width, plus the 1rem gap frappe-ui's grid puts between columns
 * (`gap-4`), which here is the cell's padding (`px-2` on each side). So the content is the
 * stored width, as in Vue.
 */
export function trackWidth(width: string): string {
  return `calc(${width} + ${COLUMN_GAP_REM}rem)`
}

/**
 * The table's width: the selection column and every column's track, but never less than the
 * list (the filler column takes the rest). Without a width on every column (none of the
 * server's defaults lacks one) the table is the list's width, and widthless columns share it.
 */
export function tableWidth(
  columns: ListColumn[],
  widthOf: (column: ListColumn) => string | undefined = (column) => column.width,
): CSSProperties {
  const widths = columns.map(widthOf)
  if (!widths.length || widths.some((width) => !width)) return { width: '100%' }
  return {
    width: `calc(${[SELECT_WIDTH, ...widths.map((width) => trackWidth(width as string))].join(' + ')})`,
    minWidth: '100%',
  }
}

