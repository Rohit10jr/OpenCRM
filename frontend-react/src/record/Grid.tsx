import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { GripVertical, SquarePen } from 'lucide-react'
import { callGet } from '@/api/client'
import { Button } from '@/components/ui/button'
import { DatePicker, DateTimePicker, TimePicker } from '@/components/ui/datePickers'
import { Input } from '@/components/ui/input'
import { Checkbox, Dialog, DialogContent, Tooltip } from '@/components/ui/primitives'
import { formatField, isDateField } from '@/lib/dates'
import { currencyWithPrecision, flt, formattedCurrency, formattedFloat, type Sysdefaults } from '@/lib/numberFormat'
import { useDateSettings } from '@/lib/useDateSettings'
import { cn } from '@/lib/utils'
import { CreateModal } from './CreateModal'
import { evaluateDependsOn } from './dependsOn'
import { FieldLayoutForm } from './FieldLayoutForm'
import { FormattedInput, useSysdefaults } from './FieldInput'
import { LinkCombobox } from './LinkCombobox'
import { moveRow, newGridRow, randomRowName, type ProductRow } from './products'
import { createDocumentModal } from './quickModals'
import type { PanelField, PanelSection } from './types'

/** A field of the child table's meta (`getdoctype`'s child doc). */
export type ChildField = PanelField & {
  in_list_view?: number | boolean
  columns?: number | null
  default?: string | null
  hidden?: number | boolean
  reqd?: number | boolean
  depends_on?: string
}

/** The types `Grid.vue` never draws as a column (`restrictedFieldTypes`) and the layout breaks. */
const NOT_A_COLUMN = new Set([
  'Section Break',
  'Column Break',
  'Tab Break',
  'Table',
  'Table MultiSelect',
  'Image',
  'HTML',
  'Button',
  'Fold',
  'Heading',
])
const NUMERIC = new Set(['Int', 'Float', 'Currency', 'Percent'])
/** The drag's own type, so a row takes a drop from this grid's rows only. */
const ROW_DRAG = 'application/x-crm-grid-row'

/**
 * `Controls/Grid.vue`: a child table as an editable grid. The columns are the child doctype's
 * fields marked `in_list_view`, in the order the meta serves them, each `columns` wide (2 when
 * unset); a checkbox and the row's number before them, an Edit Row button after. Rows are
 * edited in their cells (the child doctype's `editable_grid`), or in Editing Row's form (the
 * `Grid Row` layout); Add Row appends one, Delete removes the checked ones, and a row is
 * dragged by its number to reorder it. Every change goes to `onChange`, and is saved with the
 * record by the page.
 *
 * Not here: the column editor (Edit Grid Fields) and Editing Row's Edit Fields Layout, which are
 * layout editors (PLAN.md section 5).
 */
export function Grid({
  label,
  childDoctype,
  childFields,
  parentDoctype,
  parentFieldname,
  rows,
  parentDoc,
  onChange,
  onRowChange,
  editableGrid = true,
  readOnly = false,
}: {
  label?: string
  childDoctype: string
  childFields: ChildField[]
  parentDoctype: string
  parentFieldname: string
  rows: ProductRow[]
  parentDoc: Record<string, unknown>
  /** The rows after an add, a delete or a reorder. */
  onChange: (rows: ProductRow[]) => void
  /** One cell's change (`triggerOnChange(fieldname, value, row)`). */
  onRowChange: (rowName: string, fieldname: string, value: unknown) => void
  /**
   * The child doctype's `editable_grid`. Without it a click on a row opens Editing Row and a
   * Check cell cannot be changed in the grid, as `Grid.vue` does.
   */
  editableGrid?: boolean
  /**
   * The record may not be changed: every cell read-only, no selection, dragging or Add Row,
   * and Edit Row opens the row read-only.
   */
  readOnly?: boolean
}) {
  const defaults = useSysdefaults()
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [editing, setEditing] = useState<number | null>(null)
  const [dragFrom, setDragFrom] = useState<number | null>(null)
  const [creatingFor, setCreatingFor] = useState<{ row: string; field: string; doctype: string } | null>(null)

  const columns = childFields.filter(
    (field) => field.in_list_view && !field.hidden && !NOT_A_COLUMN.has(field.fieldtype),
  )
  const template = columns.map((field) => `minmax(0, ${field.columns || 2}fr)`).join(' ') || '1fr'
  const allSelected = rows.length > 0 && rows.every((row) => selected.has(row.name))

  function toggle(name: string) {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return next
    })
  }

  function addRow() {
    const valueFields = childFields.filter((field) => !NOT_A_COLUMN.has(field.fieldtype))
    onChange([
      ...rows,
      newGridRow(
        valueFields,
        rows.length + 1,
        { doctype: parentDoctype, parentfield: parentFieldname, childDoctype },
        randomRowName(),
      ),
    ])
  }

  function deleteRows() {
    onChange(rows.filter((row) => !selected.has(row.name)))
    setSelected(new Set())
  }

  if (!columns.length) return null

  return (
    <div className="flex flex-1 flex-col text-base" data-testid={`grid-${parentFieldname}`}>
      {label ? <div className="mb-1.5 text-sm text-ink-gray-5">{label}</div> : null}
      <div className="rounded border border-outline-gray-2">
        <div className="flex items-center truncate rounded-t bg-surface-gray-2 text-ink-gray-5">
          <div className="inline-flex h-8 w-12 shrink-0 items-center justify-center border-r border-outline-gray-2 p-2">
            <Checkbox
              aria-label="Select all rows"
              disabled={readOnly}
              checked={allSelected}
              onCheckedChange={(checked) => setSelected(checked ? new Set(rows.map((row) => row.name)) : new Set())}
            />
          </div>
          <div className="inline-flex w-12 shrink-0 items-center justify-center border-r border-outline-gray-2 px-1 py-2 text-sm">
            No.
          </div>
          <div className="grid w-full truncate" style={{ gridTemplateColumns: template }}>
            {columns.map((field) => (
              <div
                key={field.fieldname}
                title={field.label}
                className={cn(
                  'truncate border-r border-outline-gray-2 p-2 text-sm',
                  NUMERIC.has(field.fieldtype) && 'text-right',
                )}
              >
                {field.label}
                {field.reqd ? <span className="text-red-500">*</span> : null}
              </div>
            ))}
          </div>
          <div className="w-12 shrink-0" />
        </div>

        {rows.length ? (
          rows.map((row, index) => (
            <div
              key={row.name}
              data-row={index + 1}
              className={cn(
                'flex items-center border-t border-outline-gray-2 bg-surface-white',
                dragFrom !== null && dragFrom !== index && 'hover:bg-surface-gray-1',
                !editableGrid && 'cursor-pointer',
              )}
              onClick={editableGrid ? undefined : () => setEditing(index)}
              onDragOver={(event) => {
                if (event.dataTransfer.types.includes(ROW_DRAG)) event.preventDefault()
              }}
              onDrop={(event) => {
                const from = Number(event.dataTransfer.getData(ROW_DRAG))
                if (!event.dataTransfer.types.includes(ROW_DRAG) || !Number.isInteger(from)) return
                event.preventDefault()
                onChange(moveRow(rows, from, index))
                setDragFrom(null)
              }}
            >
              <div className="inline-flex h-9 w-12 shrink-0 items-center justify-center border-r border-outline-gray-2 p-2">
                <Checkbox
                  aria-label={`Select row ${index + 1}`}
                  disabled={readOnly}
                  checked={selected.has(row.name)}
                  onClick={(event) => event.stopPropagation()}
                  onCheckedChange={() => toggle(row.name)}
                />
              </div>
              <div
                draggable={!readOnly}
                onDragStart={(event) => {
                  event.dataTransfer.effectAllowed = 'move'
                  event.dataTransfer.setData(ROW_DRAG, String(index))
                  setDragFrom(index)
                }}
                onDragEnd={() => setDragFrom(null)}
                title="Drag to move"
                className="group inline-flex h-9 w-12 shrink-0 cursor-grab items-center justify-center border-r border-outline-gray-2 px-1 py-2 text-sm text-ink-gray-8"
              >
                <span className="group-hover:hidden">{index + 1}</span>
                <GripVertical className="hidden h-4 w-4 text-ink-gray-5 group-hover:block" />
              </div>
              <div className="grid h-9 w-full" style={{ gridTemplateColumns: template }}>
                {columns.map((field) => (
                  <div key={field.fieldname} className="h-9 min-w-0 border-r border-outline-gray-2" data-cell={field.fieldname}>
                    <Cell
                      field={field}
                      row={row}
                      parentDoc={parentDoc}
                      defaults={defaults}
                      editableGrid={editableGrid}
                      readOnly={readOnly}
                      onChange={(value) => onRowChange(row.name, field.fieldname, value)}
                      onCreate={
                        !readOnly &&
                        field.fieldtype === 'Link' && typeof field.options === 'string' && field.options !== 'User'
                          ? (_text, close) => {
                              setCreatingFor({ row: row.name, field: field.fieldname, doctype: String(field.options) })
                              close()
                            }
                          : undefined
                      }
                    />
                  </div>
                ))}
              </div>
              <div className="flex w-12 shrink-0 items-center justify-center">
                <Tooltip text="Edit Row">
                  <Button variant="ghost" size="icon" aria-label="Edit Row" onClick={() => setEditing(index)}>
                    <SquarePen className="h-4 w-4" />
                  </Button>
                </Tooltip>
              </div>
            </div>
          ))
        ) : (
          <div className="flex flex-col items-center border-t border-outline-gray-2 p-5 text-sm text-ink-gray-5">
            No Data
          </div>
        )}
      </div>

      <div className="mt-2 flex flex-row gap-2">
        {selected.size && !readOnly ? (
          <Button variant="danger" onClick={deleteRows}>
            Delete
          </Button>
        ) : null}
        <Button variant="subtle" onClick={addRow} disabled={readOnly}>
          Add Row
        </Button>
      </div>

      {editing !== null && rows[editing] ? (
        <GridRowDialog
          index={editing}
          row={rows[editing]}
          childDoctype={childDoctype}
          parentDoctype={parentDoctype}
          readOnly={readOnly}
          onClose={() => setEditing(null)}
          onRowChange={(fieldname, value) => onRowChange(rows[editing].name, fieldname, value)}
        />
      ) : null}

      <CreateModal
        doctype={creatingFor?.doctype ?? 'CRM Product'}
        title={creatingFor?.doctype ?? 'CRM Product'}
        open={creatingFor !== null}
        onOpenChange={(open) => !open && setCreatingFor(null)}
        behaviour={createDocumentModal(creatingFor?.doctype ?? 'CRM Product', {})}
        onCreated={(name) => creatingFor && onRowChange(creatingFor.row, creatingFor.field, name)}
      />
    </div>
  )
}

/**
 * One cell, as `Grid.vue` draws each type. A number shows formatted when not focused and with
 * its precision while edited (`FormattedInput`): a Currency with its symbol, a Percent with `%`;
 * what is typed is read with `flt`. A read-only field other than a number is a disabled box.
 */
function Cell({
  field,
  row,
  parentDoc,
  defaults,
  editableGrid,
  readOnly: locked,
  onChange,
  onCreate,
}: {
  field: ChildField
  row: ProductRow
  parentDoc: Record<string, unknown>
  defaults: Sysdefaults
  editableGrid: boolean
  readOnly: boolean
  onChange: (value: unknown) => void
  onCreate?: (text: string, close: () => void) => void
}) {
  const dates = useDateSettings()
  const value = row[field.fieldname]
  const readOnly = locked || Boolean(field.read_only)
  const numberField = { fieldname: field.fieldname, precision: field.precision, options: field.options }
  const cellInput = 'h-9 rounded-none border-0 bg-transparent text-right focus:ring-1 focus:ring-outline-gray-3 disabled:opacity-100 disabled:text-ink-gray-6'
  const commit = (typed: string) => onChange(flt(typed, defaults))

  if (readOnly && !NUMERIC.has(field.fieldtype) && field.fieldtype !== 'Check') {
    return (
      <Input
        value={isDateField(field.fieldtype) ? formatField(field.fieldtype, value, dates) : value == null ? '' : String(value)}
        placeholder={field.placeholder || field.label}
        disabled
        aria-label={field.label}
        className="h-9 rounded-none border-0 bg-transparent"
      />
    )
  }
  const picker = {
    value,
    onCommit: onChange,
    ariaLabel: field.label,
    placeholder: field.placeholder || field.label,
    className: 'h-9 rounded-none border-0 bg-transparent focus:ring-1 focus:ring-outline-gray-3',
  }
  switch (field.fieldtype) {
    case 'Date':
      return <DatePicker {...picker} />
    case 'Datetime':
      return <DateTimePicker {...picker} />
    case 'Time':
      return <TimePicker {...picker} />
    case 'Link':
      return (
        <LinkCombobox
          doctype={String(field.options ?? '')}
          value={value == null ? '' : String(value)}
          placeholder={field.placeholder || field.label}
          onChange={(next) => onChange(next ?? '')}
          onCreate={onCreate}
        />
      )
    case 'Check':
      return (
        <div className="flex h-full items-center justify-center">
          <Checkbox
            aria-label={field.label}
            checked={Boolean(value)}
            disabled={!editableGrid || readOnly}
            onCheckedChange={(checked) => onChange(Boolean(checked))}
          />
        </div>
      )
    case 'Select':
      return (
        <select
          aria-label={field.label}
          value={value == null ? '' : String(value)}
          onChange={(event) => onChange(event.target.value)}
          className="h-9 w-full rounded-none border-0 bg-transparent px-2 text-base text-ink-gray-8 focus:outline-none focus:ring-1 focus:ring-outline-gray-3"
        >
          {selectChoices(field.options).includes(value == null ? '' : String(value)) ? null : <option value="" />}
          {selectChoices(field.options).map((choice) => (
            <option key={choice} value={choice}>
              {choice}
            </option>
          ))}
        </select>
      )
    case 'Int':
      return (
        <FormattedInput
          ariaLabel={field.label}
          className={cellInput}
          display={String(value || '0')}
          editing={String(value || '0')}
          disabled={readOnly}
          onCommit={onChange}
        />
      )
    case 'Percent':
      return (
        <FormattedInput
          ariaLabel={field.label}
          className={cellInput}
          display={`${value || '0'}%`}
          editing={formattedFloat(numberField, row, defaults)}
          disabled={readOnly}
          onCommit={commit}
        />
      )
    case 'Float': {
      const editing = formattedFloat(numberField, row, defaults)
      return (
        <FormattedInput
          ariaLabel={field.label}
          className={cellInput}
          display={value ? String(value) : editing}
          editing={editing}
          disabled={readOnly}
          onCommit={commit}
        />
      )
    }
    case 'Currency':
      return (
        <FormattedInput
          ariaLabel={field.label}
          className={cellInput}
          display={formattedCurrency(numberField, row, defaults, parentDoc)}
          editing={currencyWithPrecision(numberField, row, defaults)}
          disabled={readOnly}
          onCommit={commit}
        />
      )
    default:
      return (
        <FormattedInput
          ariaLabel={field.label}
          className="h-9 rounded-none border-0 bg-transparent focus:ring-1 focus:ring-outline-gray-3"
          display={value == null ? '' : String(value)}
          editing={value == null ? '' : String(value)}
          placeholder={field.placeholder || field.label}
          onCommit={onChange}
        />
      )
  }
}

/** A Select's `options`, one choice a line, as `Grid.vue`'s select reads them. */
function selectChoices(options: unknown): string[] {
  if (Array.isArray(options)) return options.map((option) => String(option?.value ?? option))
  return String(options ?? '').split('\n')
}

type LayoutTab = { name: string; label?: string; sections: PanelSection[] }

/**
 * `GridRowModal.vue`: "Editing Row <n>", the row in the child doctype's `Grid Row` layout
 * (`get_fields_layout` with `parent_doctype`); each change goes to the row at once.
 */
function GridRowDialog({
  index,
  row,
  childDoctype,
  parentDoctype,
  readOnly,
  onClose,
  onRowChange,
}: {
  index: number
  row: ProductRow
  childDoctype: string
  parentDoctype: string
  readOnly: boolean
  onClose: () => void
  onRowChange: (fieldname: string, value: unknown) => void
}) {
  const layout = useQuery({
    queryKey: ['grid-row-layout', childDoctype, parentDoctype],
    queryFn: () =>
      callGet<LayoutTab[]>('crm.fcrm.doctype.crm_fields_layout.crm_fields_layout.get_fields_layout', {
        doctype: childDoctype,
        type: 'Grid Row',
        parent_doctype: parentDoctype,
      }),
    staleTime: Infinity,
  })
  const sections = (layout.data ?? [])
    .flatMap((tab) => tab.sections ?? [])
    .map((section) => ({
      ...section,
      columns: (section.columns ?? []).map((column) => ({
        ...column,
        fields: column.fields.filter((field) =>
          evaluateDependsOn((field as PanelField & { depends_on?: string }).depends_on, row),
        ),
      })),
    }))
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent title={`Editing Row ${index + 1}`} className="max-w-4xl" data-testid="grid-row-dialog">
        <FieldLayoutForm sections={sections} doc={row} onChange={onRowChange} readOnly={readOnly} />
      </DialogContent>
    </Dialog>
  )
}
