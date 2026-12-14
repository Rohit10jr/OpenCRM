import { useRef, useState } from 'react'
import { MoreHorizontal, Plus, RefreshCw, Trash2 } from 'lucide-react'
import type { DocRow, KanbanColumn, KanbanGroup } from '@/api/types'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/primitives'
import { cn } from '@/lib/utils'
import { FieldPicker } from './FieldPicker'
import {
  KANBAN_COLORS,
  addColumn,
  columnsToSave,
  deleteColumn,
  insertionIndex,
  moveCard,
  moveColumn,
  setColumnColor,
  withDefaultColors,
} from './kanban'
import { statusDotClass } from './statusColor'

/** How a page draws a card's title, its fields and its footer (`KanbanView.vue`'s slots). */
export type KanbanCardSlots = {
  title: (row: DocRow, titleField: string) => React.ReactNode
  field: (row: DocRow, fieldname: string) => React.ReactNode
  actions?: (row: DocRow) => React.ReactNode
}

type Dragging = { kind: 'card'; name: string } | { kind: 'column'; name: string }

/**
 * What a drag carries, by kind. The drop reads the name from the drag itself rather than from
 * the board's memory of what it started: `dragend` can come before the drop (a drag the
 * browser hands to automation does that), and the drop must still land.
 */
const CARD = 'application/x-kanban-card'
const COLUMN = 'application/x-kanban-column'
const carries = (event: React.DragEvent, type: string) => event.dataTransfer.types.includes(type)

/**
 * The kanban board, `KanbanView.vue`.
 *
 * In kanban mode `get_data` answers a list of `{ column, fields, data }`, one per column of
 * the column field, deleted columns included (they come back empty and are not drawn). A
 * column's header has its colour (a popover of colours and Apply), its name, a menu with
 * Delete and a "+" that creates a record in that column; its cards follow, then Load More
 * while it has more than it shows. After the columns, Add Column offers the deleted ones back,
 * with Reload Columns below them.
 *
 * Dragging, as Vue's two `Draggable`s do it, with the browser's own drag and drop: a card
 * dropped in another column changes the record's column field (`onCardMove`, one
 * `set_value`); a card dropped in its own column at a new place, or a column dragged to a new
 * place, writes the columns with each one's order of cards (`onColumnsChange`), which is how
 * the server orders them next time (`get_records_based_on_order`). The board shows the move at
 * once and puts it back if the write is refused.
 */
export function KanbanBoard({
  groups: answered,
  titleField,
  card,
  onCardClick,
  onCardMove,
  onColumnsChange,
  onLoadMore,
  onReloadColumns,
  onNewClick,
}: {
  groups: KanbanGroup[]
  titleField: string
  card: KanbanCardSlots
  onCardClick?: (row: DocRow) => void
  /** A card dropped in another column; a refusal rejects, and the card goes back. */
  onCardMove?: (name: string, toColumn: string) => Promise<unknown>
  /** The columns changed on the board: order, colour, deleted or added back. */
  onColumnsChange: (columns: KanbanColumn[]) => Promise<unknown> | void
  onLoadMore: (column: string) => void
  onReloadColumns: () => void
  /** The column header's "+" (`options.onNewClick`). */
  onNewClick?: (column: string) => void
}) {
  /** The board as changed on screen, until the list answers again. */
  const [local, setLocal] = useState<{ source: KanbanGroup[]; groups: KanbanGroup[] } | null>(null)
  const groups = withDefaultColors(local && local.source === answered ? local.groups : answered)
  const dragging = useRef<Dragging | null>(null)
  const [target, setTarget] = useState<{ column: string; index: number } | null>(null)
  const boardRef = useRef<HTMLDivElement>(null)

  const show = (next: KanbanGroup[]) => setLocal({ source: answered, groups: next })
  const goBack = () => setLocal(null)

  /** Write the board's columns as `updateColumn` does, and show them meanwhile. */
  const saveColumns = (next: KanbanGroup[]) => {
    show(next)
    const done = onColumnsChange(columnsToSave(next))
    if (done) done.catch(goBack)
  }

  const endDrag = () => {
    dragging.current = null
    setTarget(null)
  }

  /** Where a card dragged over a column would land among its other cards. */
  const cardIndex = (columnElement: HTMLElement, clientY: number, name: string) => {
    const cards = [...columnElement.querySelectorAll<HTMLElement>('[data-kanban-card]')].filter(
      (element) => element.dataset.kanbanCard !== name,
    )
    return insertionIndex(
      cards.map((element) => {
        const rect = element.getBoundingClientRect()
        return rect.top + rect.height / 2
      }),
      clientY,
    )
  }

  /** Where a dragged column would land among the other drawn columns. */
  const columnIndex = (clientX: number, name: string) => {
    const columns = [...(boardRef.current?.querySelectorAll<HTMLElement>('[data-kanban-column]') ?? [])].filter(
      (element) => element.dataset.kanbanColumn !== name,
    )
    return insertionIndex(
      columns.map((element) => {
        const rect = element.getBoundingClientRect()
        return rect.left + rect.width / 2
      }),
      clientX,
    )
  }

  const dropCard = (name: string, column: string, index: number) => {
    const from = groups.find((g) => g.data.some((row) => row.name === name))?.column.name
    if (!from) return
    const next = moveCard(groups, name, column, index)
    if (from !== column) {
      // Vue sends only the record's new value for a move to another column.
      show(next)
      onCardMove?.(name, column).catch(goBack)
      return
    }
    const before = groups.find((g) => g.column.name === column)?.data.map((row) => row.name)
    const after = next.find((g) => g.column.name === column)?.data.map((row) => row.name)
    if (before?.join('\u0000') !== after?.join('\u0000')) saveColumns(next)
  }

  const dropColumn = (name: string, visibleIndex: number) => {
    const from = groups.findIndex((g) => g.column.name === name)
    if (from === -1) return
    const others = groups.filter((g) => g.column.name !== name)
    const shownOthers = others.filter((g) => !g.column.delete)
    // Before the drawn column now at that place, or after the last drawn one.
    const before = shownOthers[visibleIndex]
    const to = before ? others.indexOf(before) : others.length
    const next = moveColumn(groups, from, to)
    if (next !== groups && next.some((g, i) => g !== groups[i])) saveColumns(next)
  }

  const deleted = groups.filter((g) => g.column.delete).map((g) => g.column.name)

  return (
    <div className="flex h-full overflow-x-auto" data-testid="kanban-board">
      <div
        ref={boardRef}
        className="mx-2 flex pb-3.5 sm:mx-2.5"
        // Both `dragenter` and `dragover` must be cancelled for an element to take a drop.
        onDragEnter={(event) => {
          if (carries(event, COLUMN)) event.preventDefault()
        }}
        onDragOver={(event) => {
          if (!carries(event, COLUMN)) return
          event.preventDefault()
          event.dataTransfer.dropEffect = 'move'
        }}
        onDrop={(event) => {
          if (!carries(event, COLUMN)) return
          event.preventDefault()
          const name = event.dataTransfer.getData(COLUMN)
          dropColumn(name, columnIndex(event.clientX, name))
          endDrag()
        }}
      >
        {groups
          .filter((group) => !group.column.delete)
          .map((group) => (
            <Column
              key={group.column.name}
              group={group}
              titleField={titleField}
              card={card}
              cardDropIndex={
                target?.column === group.column.name ? target.index : null
              }
              draggingCard={dragging.current?.kind === 'card' ? dragging.current.name : undefined}
              onCardClick={onCardClick}
              onColor={(color) => show(setColumnColor(groups, group.column.name, color))}
              onApplyColor={() => saveColumns(groups)}
              onDelete={() => saveColumns(deleteColumn(groups, group.column.name))}
              onNewClick={onNewClick}
              onLoadMore={onLoadMore}
              onColumnDragStart={(event) => {
                if (event.target !== event.currentTarget) return
                dragging.current = { kind: 'column', name: group.column.name }
                event.dataTransfer.effectAllowed = 'move'
                event.dataTransfer.setData(COLUMN, group.column.name)
                event.dataTransfer.setData('text/plain', group.column.name)
              }}
              onCardDragStart={(event, row) => {
                event.stopPropagation()
                dragging.current = { kind: 'card', name: row.name }
                event.dataTransfer.effectAllowed = 'move'
                event.dataTransfer.setData(CARD, row.name)
                event.dataTransfer.setData('text/plain', row.name)
              }}
              onCardDragOver={(event) => {
                if (!carries(event, CARD)) return
                event.preventDefault()
                event.stopPropagation()
                event.dataTransfer.dropEffect = 'move'
                const drag = dragging.current
                const index = cardIndex(event.currentTarget, event.clientY, drag?.name ?? '')
                if (target?.column !== group.column.name || target.index !== index) {
                  setTarget({ column: group.column.name, index })
                }
              }}
              onCardDrop={(event) => {
                if (!carries(event, CARD)) return
                event.preventDefault()
                event.stopPropagation()
                const name = event.dataTransfer.getData(CARD)
                dropCard(name, group.column.name, cardIndex(event.currentTarget, event.clientY, name))
                endDrag()
              }}
              onDragEnd={endDrag}
            />
          ))}
      </div>
      <div className="min-w-64 shrink-0">
        <FieldPicker
          options={deleted.map((name) => ({ label: name, value: name }))}
          onSelect={(option) => saveColumns(addColumn(groups, option.value))}
          trigger={
            <Button variant="subtle" className="mb-1 mr-5 mt-2.5 w-full" data-testid="kanban-add-column">
              <Plus className="h-4 w-4" />
              Add Column
            </Button>
          }
          footer={(close) => (
            <Button
              variant="subtle"
              className="w-full"
              onClick={() => {
                close()
                onReloadColumns()
              }}
            >
              <RefreshCw className="h-4 w-4" />
              Reload Columns
            </Button>
          )}
        />
      </div>
    </div>
  )
}

/** Where a dragged card would land. */
function DropLine() {
  return <div aria-hidden data-kanban-drop-line="" className="h-0.5 shrink-0 rounded bg-ink-gray-4" />
}

function Column({
  group,
  titleField,
  card,
  cardDropIndex,
  draggingCard,
  onCardClick,
  onColor,
  onApplyColor,
  onDelete,
  onNewClick,
  onLoadMore,
  onColumnDragStart,
  onCardDragStart,
  onCardDragOver,
  onCardDrop,
  onDragEnd,
}: {
  group: KanbanGroup
  titleField: string
  card: KanbanCardSlots
  /** Where a dragged card would land, among the column's other cards. */
  cardDropIndex: number | null
  draggingCard?: string
  onCardClick?: (row: DocRow) => void
  onColor: (color: string) => void
  onApplyColor: () => void
  onDelete: () => void
  onNewClick?: (column: string) => void
  onLoadMore: (column: string) => void
  onColumnDragStart: (event: React.DragEvent<HTMLDivElement>) => void
  onCardDragStart: (event: React.DragEvent<HTMLDivElement>, row: DocRow) => void
  onCardDragOver: (event: React.DragEvent<HTMLDivElement>) => void
  onCardDrop: (event: React.DragEvent<HTMLDivElement>) => void
  onDragEnd: () => void
}) {
  const { column, data } = group
  const [colorOpen, setColorOpen] = useState(false)
  const all = column.all_count ?? 0
  const shown = column.count ?? data.length

  // The drop line's place counts the cards other than the one dragged.
  let position = -1
  return (
    <>
      <div
        data-kanban-column={column.name}
        draggable
        onDragStart={onColumnDragStart}
        onDragEnd={onDragEnd}
        onDragEnter={(event) => {
          if (carries(event, CARD)) event.preventDefault()
        }}
        onDragOver={onCardDragOver}
        onDrop={onCardDrop}
        className="group/column flex w-72 min-w-72 flex-col gap-2.5 rounded-lg p-2.5 hover:bg-surface-gray-2"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center text-base">
            <Popover open={colorOpen} onOpenChange={setColorOpen}>
              <PopoverTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`${column.name} colour`}
                  data-kanban-color={String(column.color ?? '')}
                  className="hover:!bg-surface-gray-2"
                >
                  <span className={statusDotClass(column.color as string | undefined)} />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="flex min-w-40 flex-col gap-3 px-3 py-2.5">
                <div className="flex gap-1">
                  {KANBAN_COLORS.map((color) => (
                    <Button
                      key={color}
                      variant="ghost"
                      size="icon"
                      aria-label={color}
                      onClick={() => onColor(color)}
                    >
                      <span className={statusDotClass(color)} />
                    </Button>
                  ))}
                </div>
                <div className="flex flex-row-reverse">
                  <Button
                    variant="solid"
                    onClick={() => {
                      setColorOpen(false)
                      onApplyColor()
                    }}
                  >
                    Apply
                  </Button>
                </div>
              </PopoverContent>
            </Popover>
            <div className="text-ink-gray-9" data-kanban-column-name="">
              {column.name}
            </div>
          </div>
          <div className="flex">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`${column.name} options`}
                  className="pointer-events-none opacity-0 transition-opacity group-hover/column:pointer-events-auto group-hover/column:opacity-100 data-[state=open]:pointer-events-auto data-[state=open]:opacity-100"
                >
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={onDelete}>
                  <Trash2 className="h-4 w-4" />
                  Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`New in ${column.name}`}
              onClick={() => onNewClick?.(column.name)}
            >
              <Plus className="h-4 w-4" />
            </Button>
          </div>
        </div>
        <div className="flex h-full flex-col gap-2 overflow-y-auto">
          <div className="flex flex-1 flex-col gap-3.5" data-column={column.name}>
            {data.map((row) => {
              if (row.name !== draggingCard) position += 1
              const lineHere = row.name !== draggingCard && cardDropIndex === position
              return (
              <div key={row.name} className="contents">
                {lineHere ? <DropLine /> : null}
                <div
                  role="link"
                  tabIndex={0}
                  draggable
                  data-kanban-card={row.name}
                  onDragStart={(event) => onCardDragStart(event, row)}
                  onDragEnd={onDragEnd}
                  onClick={() => onCardClick?.(row)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') onCardClick?.(row)
                  }}
                  className={cn(
                    'flex flex-col rounded-lg border border-outline-gray-2 bg-surface-white px-3.5 pb-2.5 pt-3 text-base text-ink-gray-9',
                    onCardClick && 'cursor-pointer',
                  )}
                >
                  <div className="flex h-5 items-center" data-kanban-title="">
                    {card.title(row, titleField)}
                  </div>
                  <div className="my-2.5 h-px border-b border-outline-gray-1" />
                  <div className="flex flex-col gap-3.5">
                    {group.fields.map((fieldname) => (
                      <div key={fieldname} data-kanban-field={fieldname} className="contents">
                        {card.field(row, fieldname)}
                      </div>
                    ))}
                  </div>
                  <div className="mb-2 mt-2.5 h-px border-b border-outline-gray-1" />
                  {card.actions ? (
                    card.actions(row)
                  ) : (
                    <div className="flex items-center justify-between gap-2">
                      <div />
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Actions"
                        onClick={(event) => {
                          event.stopPropagation()
                          event.preventDefault()
                        }}
                      >
                        <Plus className="h-4 w-4" />
                      </Button>
                    </div>
                  )}
                </div>
              </div>
              )
            })}
            {cardDropIndex !== null && cardDropIndex > position ? <DropLine /> : null}
          </div>
          {shown < all ? (
            <div className="flex items-center justify-center">
              <Button variant="subtle" onClick={() => onLoadMore(column.name)}>
                Load More
              </Button>
            </div>
          ) : null}
        </div>
      </div>
    </>
  )
}
