import { useMemo } from 'react'
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
  type RowSelectionState,
} from '@tanstack/react-table'
import type { DocRow, ListColumn } from '@/api/types'
import { Checkbox } from '@/components/ui/primitives'
import { Heart } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Cell, type CellOverride } from './Cell'
import { cellFilter } from './cellValues'
import type { ListFilter } from './useListView'
import { useColumnResize } from './useColumnResize'
import { SELECT_WIDTH, tableWidth, trackWidth } from './columnWidths'

/**
 * The list table.
 *
 * Sorting and filtering are **not** TanStack Table's — they are the server's, through
 * `get_data`. The table here is layout and selection only, which is why every column is
 * `enableSorting: false` by implication: sorting a page of 20 rows out of 900 would sort
 * the wrong thing.
 *
 * Column widths come from the payload (`"16rem"`), so the table matches the saved view. They
 * are sized as frappe-ui's `ListView` sizes its grid (`getGridTemplateColumns`): each
 * column's content is exactly its width, with a 1rem gap between columns; columns never
 * stretch to fill the screen (a filler column takes what is left), and a list wider than the
 * screen scrolls sideways (`overflow-x-auto` on the list body).
 */
export function ListTable({
  rows,
  columns,
  selection,
  onSelectionChange,
  onRowClick,
  getStatusColor,
  overrides,
  showHeader = true,
  onResize,
  onCellFilter,
  onToggleLike,
  sessionUser,
  likeFilter,
}: {
  rows: DocRow[]
  columns: ListColumn[]
  selection: RowSelectionState
  onSelectionChange: (updater: React.SetStateAction<RowSelectionState>) => void
  onRowClick?: (row: DocRow) => void
  getStatusColor?: (value: string) => string | undefined
  overrides?: Record<string, CellOverride>
  /**
   * A group_by view stacks one table per group under a single `ListTableHeader`. The
   * widths are fixed from the column descriptors, so the tables line up.
   */
  showHeader?: boolean
  /** Persist a new column width. Omitted where the caller has nowhere to save it. */
  onResize?: (columns: ListColumn[]) => void
  /** A click on a cell's value filters the list on it (`cellFilter`). */
  onCellFilter?: (filter: ListFilter) => void
  onToggleLike?: (row: DocRow, liked: boolean) => void
  sessionUser?: string
  /** The Like column's header heart: whether "liked by me" is on, and the switch. */
  likeFilter?: { applied: boolean; toggle: () => void }
}) {
  const tableColumns = useMemo<ColumnDef<DocRow>[]>(() => {
    const select: ColumnDef<DocRow> = {
      id: 'select',
      size: 32,
      header: ({ table }) => (
        <Checkbox
          checked={
            table.getIsAllRowsSelected()
              ? true
              : table.getIsSomeRowsSelected()
                ? 'indeterminate'
                : false
          }
          onCheckedChange={(checked) => table.toggleAllRowsSelected(checked === true)}
          aria-label="Select all rows"
        />
      ),
      cell: ({ row }) => (
        <Checkbox
          checked={row.getIsSelected()}
          onCheckedChange={(checked) => row.toggleSelected(checked === true)}
          aria-label={`Select ${row.original.name}`}
          // Selecting a row must not also open it.
          onClick={(event) => event.stopPropagation()}
        />
      ),
    }

    const rest: ColumnDef<DocRow>[] = columns.map((column, index) => ({
      id: column.key,
      accessorKey: column.key,
      header: () =>
        column.key === '_liked_by' && likeFilter ? (
          <LikeHeader applied={likeFilter.applied} onToggle={likeFilter.toggle} />
        ) : (
          column.label
        ),
      cell: ({ row }) => (
        <Cell
          row={row.original}
          column={column}
          getStatusColor={getStatusColor}
          overrides={overrides}
          onToggleLike={onToggleLike}
          sessionUser={sessionUser}
          onValueClick={
            onCellFilter
              ? (event, value) => {
                  const filter = cellFilter(column, value, index, columns[0]?.key)
                  if (!filter) return
                  // The value filters; the row under it does not open.
                  event.stopPropagation()
                  event.preventDefault()
                  onCellFilter(filter)
                }
              : undefined
          }
        />
      ),
    }))

    return [select, ...rest]
  }, [columns, getStatusColor, overrides, onCellFilter, onToggleLike, sessionUser, likeFilter])

  const table = useReactTable({
    data: rows,
    columns: tableColumns,
    getCoreRowModel: getCoreRowModel(),
    state: { rowSelection: selection },
    onRowSelectionChange: onSelectionChange,
    // The document name, so a selection survives a refetch that reorders rows.
    getRowId: (row) => row.name,
  })

  const resize = useColumnResize(columns, onResize ?? (() => {}))

  return (
    <table className="table-fixed border-collapse text-base" style={tableWidth(columns, resize.widthOf)}>
      <ColumnWidths columns={columns} widthOf={resize.widthOf} />
      <thead className={showHeader ? 'sticky top-0 z-10 bg-surface-white' : 'hidden'}>
        {table.getHeaderGroups().map((group) => (
          <tr key={group.id} className="border-b border-outline-gray-1">
            {group.headers.map((header, index, headers) => (
              <th
                key={header.id}
                className={cn(
                  'relative truncate px-2 py-2 text-left text-sm font-medium text-ink-gray-5',
                  index === headers.length - 1 && index > 0 && 'text-right',
                )}
              >
                {flexRender(header.column.columnDef.header, header.getContext())}
                {/* Not on the selection column — it is a fixed 2.5rem checkbox. */}
                {onResize && header.id !== 'select' ? (
                  <ResizeHandle onPointerDown={(e) => resize.start(header.id, e)} />
                ) : null}
              </th>
            ))}
            <th aria-hidden data-filler />
          </tr>
        ))}
      </thead>
      <tbody>
        {table.getRowModel().rows.map((row) => (
          <tr
            key={row.id}
            onClick={onRowClick ? () => onRowClick(row.original) : undefined}
            // No pointer cursor without a handler: there is no record screen yet, and a
            // row that looks clickable and is not reads as a broken app.
            className={cn(
              'border-b border-outline-gray-1 hover:bg-surface-gray-1',
              onRowClick && 'cursor-pointer',
            )}
          >
            {row.getVisibleCells().map((cell, index, cells) => (
              <td
                key={cell.id}
                className={cn(
                  'truncate px-2 py-2 text-ink-gray-7',
                  // `Leads.vue` aligns the last column right.
                  index === cells.length - 1 && index > 0 && 'text-right [&>.flex]:justify-end',
                )}
              >
                {flexRender(cell.column.columnDef.cell, cell.getContext())}
              </td>
            ))}
            <td aria-hidden />
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/**
 * The column header on its own, for a group_by view: one of these above a stack of
 * `ListTable`s with `showHeader={false}`.
 *
 * A separate component rather than an empty `ListTable`, which read as a puzzle.
 */
export function ListTableHeader({
  columns,
  onResize,
}: {
  columns: ListColumn[]
  /** Omitted where there is nothing to save to — a group_by section, say. */
  onResize?: (columns: ListColumn[]) => void
}) {
  const resize = useColumnResize(columns, onResize ?? (() => {}))

  return (
    <table className="table-fixed border-collapse text-base" style={tableWidth(columns, resize.widthOf)}>
      <ColumnWidths columns={columns} widthOf={resize.widthOf} />
      <thead className="sticky top-0 z-10 bg-surface-white">
        <tr className="border-b border-outline-gray-1">
          {/* Matches the selection column the tables below render. */}
          <th />
          {columns.map((column) => (
            <th
              key={column.key}
              className="relative truncate px-2 py-2 text-left text-sm font-medium text-ink-gray-5"
            >
              {column.label}
              {onResize ? <ResizeHandle onPointerDown={(e) => resize.start(column.key, e)} /> : null}
            </th>
          ))}
          <th aria-hidden data-filler />
        </tr>
      </thead>
    </table>
  )
}

/**
 * Widths live on `<col>` rather than `<th>` so a group_by section, which hides its own
 * header, still lines up with the shared header above it.
 */
function ColumnWidths({
  columns,
  widthOf,
}: {
  columns: ListColumn[]
  /** Lets the header override a width mid-drag; the body tables just read the stored one. */
  widthOf?: (column: ListColumn) => string | undefined
}) {
  return (
    <colgroup>
      <col style={{ width: SELECT_WIDTH }} />
      {columns.map((column) => {
        const width = widthOf ? widthOf(column) : column.width
        return <col key={column.key} style={width ? { width: trackWidth(width) } : undefined} />
      })}
      {/* The filler: whatever the screen has beyond the columns. */}
      <col />
    </colgroup>
  )
}

/**
 * The grab strip on a column's right edge.
 *
 * Four pixels wide and transparent until hovered — a visible divider on every column would
 * be chrome the table does not otherwise have. `touch-none` because a drag on a trackpad or
 * a touchscreen would otherwise scroll the page instead of moving the edge.
 */
function ResizeHandle({ onPointerDown }: { onPointerDown: (e: React.PointerEvent) => void }) {
  return (
    <span
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize column"
      onPointerDown={onPointerDown}
      className="absolute right-0 top-0 h-full w-1 cursor-col-resize touch-none select-none hover:bg-outline-gray-3"
    />
  )
}

/** The Like column's header: a heart that shows only the records the user likes. */
function LikeHeader({ applied, onToggle }: { applied: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      aria-label="Liked by me"
      aria-pressed={applied}
      className="rounded p-0.5 hover:bg-surface-gray-2"
      onClick={onToggle}
    >
      <Heart className={applied ? 'h-4 w-4 fill-red-500 text-red-500' : 'h-4 w-4'} />
    </button>
  )
}
