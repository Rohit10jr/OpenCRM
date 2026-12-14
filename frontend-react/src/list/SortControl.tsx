import { useState } from 'react'
import {
  ArrowDownNarrowWide,
  ArrowDownUp,
  ArrowUpNarrowWide,
  ChevronDown,
  ChevronUp,
  GripVertical,
  Plus,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/primitives'
import { FieldPicker } from './FieldPicker'
import { formatOrderBy, parseOrderBy, type SortClause } from './sortGrammar'

type SortOption = { label: string; value: string; fieldname: string }

/**
 * The Sort control, `SortBy.vue`. With no sort (or only the default `modified desc`) the
 * button opens the field list straight away; with one, it is a direction toggle beside the
 * field's label; with several, "Sort" and the count. The popover lists the clauses (drag
 * to reorder, direction, field, remove), Add Sort and Clear Sort. A new clause is
 * ascending, as in Vue. `order_by` lives in the URL; clearing it leaves the default.
 */
export function SortControl({
  options,
  orderBy,
  onChange,
}: {
  options: SortOption[]
  orderBy: string
  onChange: (orderBy: string | undefined) => void
}) {
  const [open, setOpen] = useState(false)
  const [dragging, setDragging] = useState<number | null>(null)
  const clauses = parseOrderBy(orderBy)
  const pickerOptions = options.map((option) => ({ ...option, value: option.fieldname }))
  const unused = pickerOptions.filter(
    (option) => !clauses.some((clause) => clause.fieldname === option.fieldname),
  )
  const labelOf = (fieldname: string) =>
    options.find((option) => option.fieldname === fieldname)?.label ?? fieldname

  const apply = (next: SortClause[]) => onChange(next.length ? formatOrderBy(next) : undefined)
  const add = (fieldname: string) => apply([...clauses, { fieldname, direction: 'asc' }])
  const flip = (index: number) =>
    apply(
      clauses.map((clause, i) =>
        i === index ? { ...clause, direction: clause.direction === 'asc' ? 'desc' : 'asc' } : clause,
      ),
    )

  if (!clauses.length) {
    return (
      <FieldPicker
        options={pickerOptions}
        align="end"
        onSelect={(option) => add(option.fieldname)}
        trigger={
          <Button variant="subtle" data-testid="sort-button">
            <ArrowDownUp className="h-4 w-4" />
            Sort
          </Button>
        }
      />
    )
  }

  const DirectionIcon = (direction: string) =>
    direction === 'asc' ? ArrowUpNarrowWide : ArrowDownNarrowWide

  return (
    <Popover open={open} onOpenChange={setOpen}>
      {clauses.length > 1 ? (
        <PopoverTrigger asChild>
          <Button variant="subtle" data-testid="sort-button">
            <ArrowDownUp className="h-4 w-4" />
            Sort
            <span className="flex h-5 w-5 items-center justify-center rounded bg-surface-white text-xs text-ink-gray-8 shadow-sm">
              {clauses.length}
            </span>
          </Button>
        </PopoverTrigger>
      ) : (
        <div className="flex items-center">
          <Button
            variant="subtle"
            size="icon"
            className="h-8 w-8 rounded-r-none border-r border-outline-gray-2"
            aria-label={clauses[0].direction === 'asc' ? 'Ascending' : 'Descending'}
            onClick={() => flip(0)}
          >
            {(() => {
              const Icon = DirectionIcon(clauses[0].direction)
              return <Icon className="h-4 w-4" />
            })()}
          </Button>
          <PopoverTrigger asChild>
            <Button variant="subtle" className="rounded-l-none" data-testid="sort-button">
              {labelOf(clauses[0].fieldname)}
              {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </Button>
          </PopoverTrigger>
        </div>
      )}
      <PopoverContent align="end" className="min-w-60 p-2" data-testid="sort-popover">
        <div className="mb-3 flex flex-col gap-2">
          {clauses.map((clause, index) => {
            const Icon = DirectionIcon(clause.direction)
            return (
              <div
                key={clause.fieldname}
                data-sort-row={clause.fieldname}
                className="flex items-center gap-1"
                draggable
                onDragStart={() => setDragging(index)}
                onDragOver={(event) => event.preventDefault()}
                onDrop={() => {
                  if (dragging === null || dragging === index) return
                  const next = [...clauses]
                  const [moved] = next.splice(dragging, 1)
                  next.splice(index, 0, moved)
                  setDragging(null)
                  apply(next)
                }}
                onDragEnd={() => setDragging(null)}
              >
                <span className="flex h-7 w-7 cursor-grab items-center justify-center text-ink-gray-5">
                  <GripVertical className="h-4 w-4" />
                </span>
                <div className="flex flex-1">
                  <Button
                    variant="subtle"
                    size="icon"
                    className="h-8 w-8 rounded-r-none border-r border-outline-gray-2"
                    aria-label={clause.direction === 'asc' ? 'Ascending' : 'Descending'}
                    onClick={() => flip(index)}
                  >
                    <Icon className="h-4 w-4" />
                  </Button>
                  <FieldPicker
                    options={pickerOptions}
                    onSelect={(option) =>
                      apply(
                        clauses.map((c, i) =>
                          i === index ? { fieldname: option.fieldname, direction: c.direction } : c,
                        ),
                      )
                    }
                    trigger={
                      <Button variant="subtle" className="flex-1 justify-between rounded-l-none text-ink-gray-5">
                        <span className="truncate">{labelOf(clause.fieldname)}</span>
                        <ChevronDown className="h-4 w-4" />
                      </Button>
                    }
                  />
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Remove sort"
                  onClick={() => apply(clauses.filter((_, i) => i !== index))}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            )
          })}
        </div>
        <div className="flex items-center justify-between gap-2">
          <FieldPicker
            options={unused}
            onSelect={(option) => add(option.fieldname)}
            trigger={
              <Button variant="ghost" className="text-ink-gray-5">
                <Plus className="h-4 w-4" />
                Add Sort
              </Button>
            }
          />
          <Button
            variant="ghost"
            className="text-ink-gray-5"
            onClick={() => {
              apply([])
              setOpen(false)
            }}
          >
            Clear Sort
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
