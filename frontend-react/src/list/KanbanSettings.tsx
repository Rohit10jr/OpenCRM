import { useRef, useState } from 'react'
import { GripVertical, LayoutGrid, Plus, X } from 'lucide-react'
import type { DocField } from '@/api/types'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/primitives'
import { FieldPicker } from './FieldPicker'
import { insertionIndex } from './kanban'
import { STANDARD_FIELDS, useDoctypeFields } from './useFieldOptions'
import type { KanbanChange } from './useViewSettings'

/**
 * Kanban Settings, `KanbanSettings.vue`: the board's Column Field (a Link or Select field),
 * its Title Field, and the fields a card shows, in an order the user drags (Fields Order, with
 * Add Field and a remove on each). Apply hands them to the list, which writes them where Vue
 * does (`updateKanbanSettings`): to the user's standard kanban view, or, on a saved view,
 * into the request until Save Changes. The candidates are the doctype's fields with the
 * standard ones (`getFields({ withStandardFields: true })`).
 */
export function KanbanSettings({
  doctype,
  columnField,
  titleField,
  cardFields,
  onApply,
}: {
  doctype: string
  /** The board as the list answered it. */
  columnField?: string
  titleField?: string
  cardFields: string[]
  onApply: (change: Required<Pick<KanbanChange, 'column_field' | 'title_field' | 'kanban_fields'>>) => void
}) {
  const [open, setOpen] = useState(false)
  const [column, setColumn] = useState('')
  const [title, setTitle] = useState('')
  const [chosen, setChosen] = useState<string[]>([])
  const dragged = useRef<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const all = [...useDoctypeFields(doctype, { enabled: open }), ...STANDARD_FIELDS]
  const fieldOf = (fieldname: string) => all.find((field) => field.fieldname === fieldname)
  const columnFields = all.filter((field) => ['Link', 'Select'].includes(field.fieldtype))
  const option = (field: DocField) => ({ label: field.label, value: field.fieldname, fieldtype: field.fieldtype })
  const shown = chosen.filter((fieldname) => fieldOf(fieldname)?.label)

  const reorder = (clientY: number) => {
    const name = dragged.current
    if (!name || !listRef.current) return
    const rows = [...listRef.current.querySelectorAll<HTMLElement>('[data-card-field]')].filter(
      (row) => row.dataset.cardField !== name,
    )
    const index = insertionIndex(
      rows.map((row) => {
        const rect = row.getBoundingClientRect()
        return rect.top + rect.height / 2
      }),
      clientY,
    )
    const rest = shown.filter((fieldname) => fieldname !== name)
    rest.splice(index, 0, name)
    setChosen(rest)
  }

  return (
    <>
      <Button
        variant="subtle"
        onClick={() => {
          // From the board as it is now: a cancelled dialog leaves nothing behind.
          setColumn(columnField ?? '')
          setTitle(titleField ?? '')
          setChosen(cardFields)
          setOpen(true)
        }}
      >
        <LayoutGrid className="h-4 w-4" />
        Kanban settings
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title="Kanban Settings">
          <div data-testid="kanban-settings">
            <div className="mb-2 text-base text-ink-gray-8">Column Field</div>
            <FieldPicker
              options={columnFields.map(option)}
              onSelect={(picked) => setColumn(picked.value)}
              trigger={
                <Button variant="subtle" className="w-full !justify-start" data-testid="kanban-column-field">
                  {fieldOf(column)?.label ?? ''}
                </Button>
              }
            />
            <div className="mb-2 mt-4 text-base text-ink-gray-8">Title Field</div>
            <FieldPicker
              options={all.filter((field) => !chosen.includes(field.fieldname)).map(option)}
              onSelect={(picked) => setTitle(picked.value)}
              trigger={
                <Button variant="subtle" className="w-full !justify-start" data-testid="kanban-title-field">
                  {fieldOf(title)?.label ?? ''}
                </Button>
              }
            />
          </div>
          <div className="mt-4">
            <div className="mb-2 text-base text-ink-gray-8">Fields Order</div>
            <div
              ref={listRef}
              className="flex flex-col gap-1"
              data-testid="kanban-card-fields"
              onDragEnter={(event) => {
                if (dragged.current) event.preventDefault()
              }}
              onDragOver={(event) => {
                if (!dragged.current) return
                event.preventDefault()
                reorder(event.clientY)
              }}
              onDrop={(event) => {
                event.preventDefault()
                dragged.current = null
              }}
            >
              {shown.map((fieldname) => (
                <div
                  key={fieldname}
                  draggable
                  data-card-field={fieldname}
                  onDragStart={(event) => {
                    dragged.current = fieldname
                    event.dataTransfer.effectAllowed = 'move'
                    event.dataTransfer.setData('text/plain', fieldname)
                  }}
                  onDragEnd={() => {
                    dragged.current = null
                  }}
                  className="flex items-center justify-between gap-2 rounded border border-outline-gray-2 px-1 py-0.5 text-base text-ink-gray-8"
                >
                  <div className="flex items-center gap-2">
                    <GripVertical className="h-3.5 cursor-grab" />
                    <div>{fieldOf(fieldname)?.label}</div>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove ${fieldOf(fieldname)?.label}`}
                    onClick={() => setChosen(shown.filter((name) => name !== fieldname))}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              ))}
            </div>
            <FieldPicker
              options={all.filter((field) => !chosen.includes(field.fieldname)).map(option)}
              onSelect={(picked) => setChosen([...shown, picked.value])}
              renderOption={(picked) => (
                <div className="flex flex-col gap-1 text-ink-gray-9">
                  <div>{picked.label}</div>
                  <div className="text-sm text-ink-gray-4">{`${picked.value} - ${picked.fieldtype}`}</div>
                </div>
              )}
              trigger={
                <Button variant="subtle" className="mt-2 w-full" data-testid="kanban-add-field">
                  <Plus className="h-4 w-4" />
                  Add Field
                </Button>
              }
            />
          </div>
          <Button
            variant="solid"
            className="mt-4 w-full"
            onClick={() => {
              setOpen(false)
              onApply({ column_field: column, title_field: title, kanban_fields: shown })
            }}
          >
            Apply
          </Button>
        </DialogContent>
      </Dialog>
    </>
  )
}
