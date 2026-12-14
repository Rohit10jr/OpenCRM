import type { DocRow, KanbanColumn, KanbanGroup } from '@/api/types'

/**
 * The kanban board's column arithmetic, as `KanbanView.vue` and `ViewControls.vue` do it:
 * the colours a board starts with, what a drag, a colour, Delete or Add Column makes of the
 * columns, and what is written to the view (`updateColumn`, `loadMoreKanban`).
 */

/** `utils/index.js` `colors`: the column colours, in the order a new board takes them. */
export const KANBAN_COLORS = [
  'gray',
  'blue',
  'green',
  'red',
  'pink',
  'orange',
  'amber',
  'yellow',
  'cyan',
  'teal',
  'violet',
  'purple',
  'black',
] as const

/**
 * The board's columns with their colours: when no column has one, each takes the next of
 * `KANBAN_COLORS` in turn (`KanbanView.vue`, `columns`).
 */
export function withDefaultColors(groups: KanbanGroup[]): KanbanGroup[] {
  if (groups.some((group) => group.column.color)) return groups
  return groups.map((group, index) => ({
    ...group,
    column: { ...group.column, color: KANBAN_COLORS[index % KANBAN_COLORS.length] },
  }))
}

/**
 * The columns as `updateColumn` writes them: each column's cards in their order on the board,
 * without the page length "Load More" grew. The counts the list answered are left out too:
 * the server counts again on every read.
 */
export function columnsToSave(groups: KanbanGroup[]): KanbanColumn[] {
  return groups.map(({ column, data }) => {
    const { page_length: _pageLength, all_count: _all, count: _count, ...rest } = column
    return { ...rest, order: data.map((row) => row.name) }
  })
}

/** The board with a card taken out of its column and put in `toColumn` at `index`. */
export function moveCard(
  groups: KanbanGroup[],
  name: string,
  toColumn: string,
  index: number,
): KanbanGroup[] {
  let card: DocRow | undefined
  const without = groups.map((group) => {
    const found = group.data.find((row) => row.name === name)
    if (!found) return group
    card = found
    return { ...group, data: group.data.filter((row) => row.name !== name) }
  })
  if (!card) return groups
  const moved = card
  return without.map((group) => {
    if (group.column.name !== toColumn) return group
    const data = [...group.data]
    data.splice(Math.max(0, Math.min(index, data.length)), 0, moved)
    return { ...group, data }
  })
}

/** The board with the column at `from` moved to `to` (indexes among all its columns). */
export function moveColumn(groups: KanbanGroup[], from: number, to: number): KanbanGroup[] {
  if (from === to || from < 0 || from >= groups.length) return groups
  const out = [...groups]
  const [column] = out.splice(from, 1)
  out.splice(Math.max(0, Math.min(to, out.length)), 0, column)
  return out
}

/** A column's colour chosen in its popover (`column.column.color = color`). */
export function setColumnColor(groups: KanbanGroup[], name: string, color: string): KanbanGroup[] {
  return groups.map((group) =>
    group.column.name === name ? { ...group, column: { ...group.column, color } } : group,
  )
}

/** Delete in a column's menu: the column is kept, marked `delete`, and not drawn. */
export function deleteColumn(groups: KanbanGroup[], name: string): KanbanGroup[] {
  return groups.map((group) =>
    group.column.name === name ? { ...group, column: { ...group.column, delete: true } } : group,
  )
}

/** Add Column: a deleted column drawn again, moved to the end (`addColumn`). */
export function addColumn(groups: KanbanGroup[], name: string): KanbanGroup[] {
  const group = groups.find((g) => g.column.name === name)
  if (!group) return groups
  return [
    ...groups.filter((g) => g !== group),
    { ...group, column: { ...group.column, delete: false } },
  ]
}

/** What Add Column offers: the columns marked deleted (`deletedColumns`). */
export function deletedColumns(columns: KanbanColumn[] | undefined): string[] {
  return (columns ?? []).filter((column) => column.delete).map((column) => column.name)
}

/**
 * Load More on a column (`loadMoreKanban`): 40 cards the first time, then 20 more each time.
 * The columns as the list answered them, with that column's page length grown.
 */
export function loadMoreColumns(columns: KanbanColumn[], name: string): KanbanColumn[] {
  return columns.map((column) => {
    if (column.name !== name) return column
    return { ...column, page_length: column.page_length ? column.page_length + 20 : 40 }
  })
}

/**
 * A view's `kanban_fields` or `kanban_columns`, which the views store as JSON text and the
 * list answers parsed; anything else counts as none.
 */
export function parseList<T>(value: unknown): T[] {
  if (Array.isArray(value)) return value as T[]
  if (typeof value !== 'string' || !value) return []
  try {
    const parsed = JSON.parse(value)
    return Array.isArray(parsed) ? (parsed as T[]) : []
  } catch {
    return []
  }
}

/**
 * Where a dragged item lands among items laid out along one axis: before the first whose
 * middle lies past the pointer, else at the end. `middles` are the items' midpoints, the
 * dragged one left out.
 */
export function insertionIndex(middles: number[], pointer: number): number {
  const index = middles.findIndex((middle) => pointer < middle)
  return index === -1 ? middles.length : index
}
