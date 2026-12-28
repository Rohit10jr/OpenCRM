import { useRef, useState } from 'react'
import { Columns3, GripVertical, Pencil, Plus, RotateCcw, X } from 'lucide-react'
import type { DocField, ListColumn } from '@/api/types'
import { Button } from '@/components/ui/button'
import { FormControl } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/primitives'
import { FieldPicker } from './FieldPicker'
import type { ColumnChange } from './useViewSettings'

/**
 * The Columns control, `ColumnSettings.vue`: the columns in order (drag to reorder, edit a
 * label and width, remove), Add Column from the doctype's fields and the standard ones, Reset
 * Changes (back to what the list opened with) once something changed, and Reset to Default
 * while the list is not on the doctype's defaults. Every change is saved at once
 * (`useViewSettings`).
 */
export function ColumnMenu({
  columns,
  rows,
  isDefault,
  loaded,
  fields,
  onChange,
  saving,
}: {
  /** The columns in use, from the payload. */
  columns: ListColumn[]
  /** The payload's `rows`: the fields each row is fetched with. */
  rows: string[]
  /** The payload's `is_default`. */
  isDefault: boolean
  /** The columns are this view's answer, not the previous one's standing in for it. */
  loaded: boolean
  /** The doctype's fields and the standard ones: the candidates to add. */
  fields: DocField[]
  onChange: (change: ColumnChange) => void
  saving?: boolean
}) {
  const [editing, setEditing] = useState<ListColumn | null>(null)
  const [draft, setDraft] = useState({ label: '', width: '' })
  const [dragging, setDragging] = useState<number | null>(null)
  const [changed, setChanged] = useState(false)
  // What the view opened with, for Reset Changes (`oldValues`, taken once; the menu is keyed by
  // the view, so each has its own).
  const initial = useRef<ColumnChange | null>(null)
  if (!initial.current && loaded && columns.length) {
    initial.current = { columns, rows, isDefault }
  }

  const apply = (change: ColumnChange) => {
    setChanged(true)
    onChange(change)
  }

  const inUse = new Set(columns.map((column) => column.key))
  const addable = fields
    .filter((field) => !inUse.has(field.fieldname))
    .map((field) => ({ ...field, label: field.label ?? field.fieldname, value: field.fieldname }))

  function add(field: DocField) {
    const column: ListColumn & { align?: string } = {
      label: field.label,
      type: field.fieldtype,
      key: field.fieldname,
      options: field.options ?? undefined,
      width: '10rem',
      ...(['Float', 'Int', 'Percent', 'Currency', 'Duration'].includes(field.fieldtype)
        ? { align: 'right' }
        : { align: 'left' }),
    }
    apply({ columns: [...columns, column], rows: [...rows, field.fieldname] })
  }

  function remove(column: ListColumn) {
    apply({
      columns: columns.filter((c) => c.key !== column.key),
      // `name` stays fetched: every row needs it.
      rows: column.key === 'name' ? rows : rows.filter((row) => row !== column.key),
    })
  }

  function move(from: number, to: number) {
    if (from === to) return
    const next = [...columns]
    const [moved] = next.splice(from, 1)
    next.splice(to, 0, moved)
    apply({ columns: next, rows })
  }

  return (
    <Popover onOpenChange={(open) => !open && setEditing(null)}>
      <PopoverTrigger asChild>
        <Button variant="subtle" loading={saving} data-testid="columns-button">
          <Columns3 className="h-4 w-4" />
          Columns
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="min-w-40 p-1.5" data-testid="columns-popover">
        {editing ? (
          <div className="flex flex-col items-center gap-3 px-2 py-1.5">
            <FormControl
              label="Label"
              value={draft.label}
              placeholder="First Name"
              className="w-52"
              onChange={(event) => setDraft({ ...draft, label: event.target.value })}
            />
            <div className="w-52">
              <FormControl
                label="Width"
                value={draft.width}
                placeholder="10rem"
                onChange={(event) => setDraft({ ...draft, width: event.target.value })}
              />
              <p className="mt-1 text-sm text-ink-gray-5">
                Width can be in number, pixel or rem (eg. 3, 30px, 10rem)
              </p>
            </div>
            <div className="flex w-full gap-2 border-t border-outline-gray-1 pt-2">
              <Button variant="subtle" className="flex-1" onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <Button
                variant="solid"
                className="flex-1"
                onClick={() => {
                  apply({
                    columns: columns.map((column) =>
                      column.key === editing.key
                        ? { ...column, label: draft.label, width: draft.width }
                        : column,
                    ),
                    rows,
                  })
                  setEditing(null)
                }}
              >
                Update
              </Button>
            </div>
          </div>
        ) : (
          <>
            {columns.map((column, index) => (
              <div
                key={column.key}
                data-column-row={column.key}
                draggable
                onDragStart={() => setDragging(index)}
                onDragOver={(event) => event.preventDefault()}
                onDrop={() => {
                  if (dragging !== null) move(dragging, index)
                  setDragging(null)
                }}
                onDragEnd={() => setDragging(null)}
                className="flex cursor-grab items-center justify-between gap-6 rounded px-2 py-1.5 text-base text-ink-gray-8 hover:bg-surface-gray-2"
              >
                <div className="flex items-center gap-2">
                  <GripVertical className="h-3.5 w-3.5 text-ink-gray-5" />
                  <div>{column.label}</div>
                </div>
                <div className="flex items-center gap-0.5">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-5 w-5 p-1"
                    aria-label={`Edit ${column.label}`}
                    onClick={() => {
                      setDraft({ label: column.label, width: column.width ?? '' })
                      setEditing(column)
                    }}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-5 w-5 p-1"
                    aria-label={`Remove ${column.label}`}
                    onClick={() => remove(column)}
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            ))}
            <div className="mt-1.5 flex flex-col gap-1 border-t border-outline-gray-1 pt-1.5">
              <FieldPicker
                options={addable}
                onSelect={add}
                trigger={
                  <Button variant="ghost" className="w-full justify-start text-ink-gray-5">
                    <Plus className="h-4 w-4" />
                    Add Column
                  </Button>
                }
              />
              {changed && initial.current ? (
                <Button
                  variant="ghost"
                  className="w-full justify-start text-ink-gray-5"
                  onClick={() => {
                    onChange(initial.current as ColumnChange)
                    setChanged(false)
                  }}
                >
                  <RotateCcw className="h-4 w-4" />
                  Reset Changes
                </Button>
              ) : null}
              {!isDefault ? (
                <Button
                  variant="ghost"
                  className="w-full justify-start text-ink-gray-5"
                  onClick={() => apply({ columns: [], rows: [], isDefault: true })}
                >
                  <RotateCcw className="h-4 w-4" />
                  Reset to Default
                </Button>
              ) : null}
            </div>
          </>
        )}
      </PopoverContent>
    </Popover>
  )
}
