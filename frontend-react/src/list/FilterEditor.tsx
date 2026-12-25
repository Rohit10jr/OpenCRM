import { useEffect, useState } from 'react'
import { Filter as FilterIcon, Plus, X } from 'lucide-react'
import { isSearchable } from '@/api/routes'
import type { DocField } from '@/api/types'
import { Button } from '@/components/ui/button'
import { DatePicker, DateRangePicker, DateTimePicker } from '@/components/ui/datePickers'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger, Tooltip } from '@/components/ui/primitives'
import { LinkCombobox } from '@/record/LinkCombobox'
import { formatField, formatRangeText } from '@/lib/dates'
import { useDateSettings } from '@/lib/useDateSettings'
import { cn } from '@/lib/utils'
import { FieldPicker } from './FieldPicker'
import {
  defaultOperator,
  defaultValue,
  operatorsFor,
  placeholderFor,
  selectOptions,
  valueAfterOperatorChange,
  valueControl,
} from './filterGrammar'
import type { ListFilter } from './useListView'

/**
 * The Filter control, `Filter.vue`: the button with the count and a clear-all ✕, and the
 * popover of rows ("Where" / "And", field, operator, value, remove), Add Filter and Clear All
 * Filters. Operators and the value's control follow the field's type (`filterGrammar.ts`).
 *
 * The rows are the URL's `filters`, so every change is a navigation and a refetch; a typed
 * value commits on blur or Enter, as Vue's `FormControl` emits `change`.
 */
export function FilterControl({
  fields,
  filters,
  onChange,
}: {
  /** `get_filterable_fields`. */
  fields: DocField[]
  filters: ListFilter[]
  onChange: (filters: ListFilter[]) => void
}) {
  const [open, setOpen] = useState(false)
  const fieldOf = (fieldname: string) => fields.find((field) => field.fieldname === fieldname)

  function update(index: number, patch: Partial<ListFilter>) {
    onChange(filters.map((f, i) => (i === index ? { ...f, ...patch } : f)))
  }

  function setField(index: number, field: DocField) {
    update(index, {
      fieldname: field.fieldname,
      operator: defaultOperator(field.fieldtype),
      value: defaultValue(field),
    })
  }

  const used = new Set(filters.map((filter) => filter.fieldname))
  const options = fields.map((field) => ({ ...field, label: field.label ?? field.fieldname, value: field.fieldname }))
  const available = options.filter((option) => !used.has(option.value))

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <div className="flex items-center">
        <PopoverTrigger asChild>
          <Button
            variant="subtle"
            size="md"
            className={cn(filters.length && 'rounded-r-none')}
            data-testid="filter-button"
          >
            <FilterIcon className="h-4 w-4" />
            Filter
            {filters.length ? (
              <span className="flex h-5 w-5 items-center justify-center rounded bg-surface-white text-xs text-ink-gray-8 shadow-sm">
                {filters.length}
              </span>
            ) : null}
          </Button>
        </PopoverTrigger>
        {filters.length ? (
          <Tooltip text="Clear All Filters">
            <Button
              variant="subtle"
              size="icon"
              className="h-8 w-8 rounded-l-none border-l border-outline-gray-2"
              aria-label="Clear All Filters"
              onClick={() => onChange([])}
            >
              <X className="h-4 w-4" />
            </Button>
          </Tooltip>
        ) : null}
      </div>
      <PopoverContent align="end" className="min-w-[400px] p-2" data-testid="filter-popover">
        {filters.length ? (
          filters.map((filter, index) => {
            const field = fieldOf(filter.fieldname) ?? {
              fieldname: filter.fieldname,
              label: filter.fieldname,
              fieldtype: 'Data',
            }
            return (
              <div key={index} data-filter-row={filter.fieldname} className="mb-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="w-12 text-right text-base text-ink-gray-5">
                    {index === 0 ? 'Where' : 'And'}
                  </div>
                  <FieldPicker
                    options={options}
                    onSelect={(option) => setField(index, option)}
                    trigger={
                      <Button variant="subtle" className="min-w-[140px] justify-between" data-testid="filter-field">
                        <span className="truncate">{field.label ?? field.fieldname}</span>
                      </Button>
                    }
                  />
                  <select
                    aria-label="Operator"
                    className={selectClass}
                    value={filter.operator}
                    onChange={(event) =>
                      update(index, {
                        operator: event.target.value,
                        value: valueAfterOperatorChange(field, event.target.value),
                      })
                    }
                  >
                    {operatorsFor(field.fieldtype, field.fieldname).map((op) => (
                      <option key={op.value} value={op.value}>
                        {op.label}
                      </option>
                    ))}
                  </select>
                  <div className="min-w-[140px]">
                    <FilterValue
                      field={field}
                      operator={filter.operator}
                      value={filter.value}
                      onCommit={(value) => update(index, { value })}
                    />
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Remove filter"
                  onClick={() => onChange(filters.filter((_, i) => i !== index))}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            )
          })
        ) : (
          <div className="mb-3 flex h-7 items-center px-3 text-sm text-ink-gray-5">
            Empty - Choose a field to filter by
          </div>
        )}
        <div className="flex items-center justify-between gap-2">
          <FieldPicker
            options={available}
            onSelect={(field) =>
              onChange([
                ...filters,
                {
                  fieldname: field.fieldname,
                  operator: defaultOperator(field.fieldtype),
                  value: defaultValue(field),
                },
              ])
            }
            trigger={
              <Button variant="ghost" className="text-ink-gray-5">
                <Plus className="h-4 w-4" />
                Add Filter
              </Button>
            }
          />
          {filters.length ? (
            <Button
              variant="ghost"
              className="text-ink-gray-5"
              onClick={() => {
                onChange([])
                setOpen(false)
              }}
            >
              Clear All Filters
            </Button>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  )
}

const selectClass =
  'h-8 rounded border border-outline-gray-2 bg-surface-white px-1.5 text-base text-ink-gray-8'

/** The value's control, by field type and operator (`getValueControl`). */
function FilterValue({
  field,
  operator,
  value,
  onCommit,
}: {
  field: DocField
  operator: string
  value: string
  onCommit: (value: string) => void
}) {
  const control = valueControl(field.fieldtype, operator)
  const placeholder = placeholderFor(field.fieldtype, operator)
  const dates = useDateSettings()
  // Vue's `01/01/2022`, in the format the box reads.
  const dayPlaceholder = formatField('Date', '2022-01-01', dates)

  switch (control) {
    case 'is':
      return (
        <select aria-label="Value" className={cn(selectClass, 'w-full')} value={value} onChange={(e) => onCommit(e.target.value)}>
          <option value="set">Set</option>
          <option value="not set">Not Set</option>
        </select>
      )
    case 'select':
    case 'check': {
      const choices = control === 'check' ? ['Yes', 'No'] : selectOptions(field.options)
      return (
        <select aria-label="Value" className={cn(selectClass, 'w-full')} value={value} onChange={(e) => onCommit(e.target.value)}>
          {choices.map((choice) => (
            <option key={choice} value={choice}>
              {choice}
            </option>
          ))}
        </select>
      )
    }
    case 'link': {
      const target = typeof field.options === 'string' ? field.options : ''
      if (target && isSearchable(target)) {
        return (
          <div className="rounded border border-outline-gray-2">
            <LinkCombobox doctype={target} value={value} placeholder={placeholder} onChange={(next) => onCommit(next ?? '')} />
          </div>
        )
      }
      return <CommitInput value={value} placeholder={placeholder} onCommit={onCommit} />
    }
    case 'number':
      return <CommitInput type="number" value={value} placeholder={placeholder} onCommit={onCommit} />
    case 'date-range': {
      // A pair with a time in it (a stored view's) is shown as its two days.
      const [from = '', to = ''] = value.split(',').map((end) => end.trim().slice(0, 10))
      return (
        <DateRangePicker
          ariaLabel="Value"
          wrapperClassName="min-w-[220px]"
          placeholder={formatRangeText(['2022-01-01', '2022-01-31'], dates)}
          value={[from, to]}
          onCommit={(range) => onCommit(range ? range.join(',') : '')}
        />
      )
    }
    case 'date':
      return (
        <DatePicker ariaLabel="Value" placeholder={dayPlaceholder} value={value} onCommit={(next) => onCommit(next ?? '')} />
      )
    case 'datetime':
      return (
        <DateTimePicker
          ariaLabel="Value"
          wire="system"
          placeholder={dayPlaceholder}
          value={value}
          onCommit={(next) => onCommit(next ?? '')}
        />
      )
    default:
      return <CommitInput value={value} placeholder={placeholder} onCommit={onCommit} />
  }
}

/**
 * An input that commits on blur or Enter rather than on every keystroke: the value is part
 * of the query key, so a controlled input would fetch per character (`Filter.vue` binds on
 * `change` for the same reason).
 */
function CommitInput({
  value,
  onCommit,
  placeholder,
  type = 'text',
}: {
  value: string
  onCommit: (value: string) => void
  placeholder?: string
  type?: string
}) {
  const [draft, setDraft] = useState(value)
  // The committed value can change underneath this — removing a row shifts the rest up.
  useEffect(() => setDraft(value), [value])
  return (
    <Input
      type={type}
      aria-label="Value"
      placeholder={placeholder}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== value && onCommit(draft)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          if (draft !== value) onCommit(draft)
        }
      }}
    />
  )
}
