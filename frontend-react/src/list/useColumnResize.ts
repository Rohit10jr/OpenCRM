import { useCallback, useRef, useState } from 'react'
import type { ListColumn } from '@/api/types'
import { COLUMN_GAP_REM } from './columnWidths'

/** frappe-ui's `ListHeaderItem` floor. */
const MIN_WIDTH = 50

/**
 * Drag a column's right edge to resize it.
 *
 * **The width is local while dragging and saved once, on release.** Every column write is a
 * round trip to `CRM View Settings`, so persisting per mousemove would be one request per
 * pixel — the same lesson `FieldInput` learned about committing on blur rather than on
 * keystroke.
 *
 * Listeners go on `window`, not the handle, because a fast drag outruns the element and the
 * pointer ends up over the page; bound to the handle, the column would stop following the
 * cursor and stick.
 *
 * A dragged width is stored in pixels (`"180px"`), as frappe-ui's `ListHeaderItem` stores
 * it; the defaults the server sends are in `rem`, and both are valid CSS widths.
 */
export function useColumnResize(
  columns: ListColumn[],
  onCommit: (columns: ListColumn[]) => void,
) {
  /** Pixel widths mid-drag, keyed by column. Empty except while dragging. */
  const [pending, setPending] = useState<Record<string, number>>({})
  const drag = useRef<{ key: string; startX: number; startWidth: number; width: number }>()
  // Read on release: the columns may have changed while the edge was held.
  const latest = useRef({ columns, onCommit })
  latest.current = { columns, onCommit }

  const start = useCallback(
    (key: string, event: React.PointerEvent) => {
      event.preventDefault()
      event.stopPropagation()

      // Measure the header cell rather than reading `column.width`: the stored value may be
      // absent, and a column with no width is whatever the table gave it. The cell is the
      // width plus the gap between columns (`trackWidth`); the width is what is stored.
      const th = (event.currentTarget as HTMLElement).closest('th')
      const startWidth = th ? th.getBoundingClientRect().width - gapPx() : MIN_WIDTH
      drag.current = { key, startX: event.clientX, startWidth, width: startWidth }

      const move = (moveEvent: PointerEvent) => {
        if (!drag.current) return
        const delta = moveEvent.clientX - drag.current.startX
        const width = Math.max(MIN_WIDTH, drag.current.startWidth + delta)
        drag.current.width = width
        setPending({ [drag.current.key]: width })
      }

      const end = () => {
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', end)

        const current = drag.current
        drag.current = undefined
        if (!current) return

        setPending({})
        const width = Math.round(current.width)
        // A click with no movement is not a resize, and saving one would write the
        // measured width over a stored value the user never touched.
        if (width === Math.round(current.startWidth)) return
        latest.current.onCommit(
          latest.current.columns.map((column) =>
            column.key === current.key ? { ...column, width: `${width}px` } : column,
          ),
        )
      }

      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', end)
    },
    [],
  )

  /** The width to render: the drag's if one is in flight, else the stored one. */
  const widthOf = useCallback(
    (column: ListColumn) =>
      pending[column.key] ? `${pending[column.key]}px` : column.width,
    [pending],
  )

  return { start, widthOf }
}

/** The gap between columns in pixels, at the page's root font size. */
function gapPx(): number {
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
  return COLUMN_GAP_REM * rem
}
