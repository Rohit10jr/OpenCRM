import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, X } from 'lucide-react'
import { toast } from 'sonner'
import { call, callGet } from '@/api/client'
import { showRefusal } from '@/permissions/showRefusal'
import { isSearchable } from '@/api/routes'
import { Button } from '@/components/ui/button'
import { DatePicker, DateTimePicker } from '@/components/ui/datePickers'
import { Input } from '@/components/ui/input'
import { Checkbox, Tooltip } from '@/components/ui/primitives'
import { LinkCombobox } from '@/record/LinkCombobox'
import { FieldPicker } from './FieldPicker'
import {
  applyQuickFilter,
  quickFilterValue,
  selectOptions,
  type QuickFilter,
} from './filterGrammar'
import type { ListFilter } from './useListView'
import { useDoctypeFields } from './useFieldOptions'

/**
 * Quick filters: the row of one-field filters at the left of the list's toolbar
 * (`ViewControls.vue`, `QuickFilterField.vue`), and the editor a manager opens from More
 * Options → Customize Quick Filters.
 *
 * `crm.api.doc.get_quick_filters` names the fields. Each writes into the same URL `filters`
 * the Filter popover does, so a quick filter and a popover filter on one field are one
 * filter: a Check, Select, Link, Date or Datetime value as an equality, anything else as
 * `like` (`applyQuickFilter`); an empty value removes it.
 */

export function useQuickFilters(doctype: string) {
  return useQuery({
    queryKey: ['quick-filters', doctype],
    queryFn: () =>
      callGet<QuickFilter[]>('crm.api.doc.get_quick_filters', { doctype }),
    staleTime: Infinity,
  })
}

export function QuickFilterBar({
  quickFilters,
  filters,
  onChange,
}: {
  quickFilters: QuickFilter[]
  filters: ListFilter[]
  onChange: (filters: ListFilter[]) => void
}) {
  // A text filter commits half a second after it was typed, when the others may have changed.
  // Read here and not from the render: the address takes a commit a moment later, and one filter
  // committed in that moment would otherwise be put on the filters without the other.
  const latest = useRef(filters)
  const shown = JSON.stringify(filters)
  useEffect(() => {
    latest.current = JSON.parse(shown) as ListFilter[]
  }, [shown])
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto" data-testid="quick-filters">
      {quickFilters.map((filter) => (
        <div key={filter.fieldname} className="m-1 min-w-36" data-quick-filter={filter.fieldname}>
          <QuickFilterField
            filter={filter}
            value={quickFilterValue(filter, filters)}
            onChange={(value) => {
              latest.current = applyQuickFilter(filter, value, latest.current)
              onChange(latest.current)
            }}
          />
        </div>
      ))}
    </div>
  )
}

/** One quick filter's control, by field type (`QuickFilterField.vue`). */
function QuickFilterField({
  filter,
  value,
  onChange,
}: {
  filter: QuickFilter
  value: string
  onChange: (value: string) => void
}) {
  switch (filter.fieldtype) {
    case 'Check':
      return (
        <label className="flex h-8 items-center gap-2 text-base text-ink-gray-7">
          <Checkbox
            checked={value === 'Yes'}
            onCheckedChange={(checked) => onChange(checked === true ? 'Yes' : '')}
          />
          {filter.label}
        </label>
      )
    case 'Select':
      return (
        <select
          aria-label={filter.label}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="h-8 w-full cursor-pointer rounded border border-outline-gray-2 bg-surface-gray-2 px-2 text-base text-ink-gray-8"
        >
          {/* The server puts a blank first option in (`get_quick_filters`); it shows the label. */}
          {selectOptions(filter.options).map((choice) => (
            <option key={choice} value={choice}>
              {choice || filter.label}
            </option>
          ))}
        </select>
      )
    case 'Link': {
      const target = typeof filter.options === 'string' ? filter.options : ''
      if (target && isSearchable(target)) {
        return (
          <div className="rounded bg-surface-gray-2">
            <LinkCombobox
              doctype={target}
              value={value}
              placeholder={filter.label}
              onChange={(next) => onChange(next ?? '')}
            />
          </div>
        )
      }
      return <DebouncedInput label={filter.label} value={value} onChange={onChange} />
    }
    case 'Date':
    case 'Datetime': {
      const picker = {
        ariaLabel: filter.label,
        placeholder: filter.label,
        value,
        onCommit: (next: string | null) => onChange(next ?? ''),
        className: 'bg-surface-gray-2',
      }
      return filter.fieldtype === 'Date' ? <DatePicker {...picker} /> : <DateTimePicker {...picker} wire="system" />
    }
    default:
      return <DebouncedInput label={filter.label} value={value} onChange={onChange} />
  }
}

/** A text quick filter applies 500 ms after typing stops (`useDebounceFn(…, 500)`). */
function DebouncedInput({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (value: string) => void
}) {
  const [draft, setDraft] = useState(value)
  const timer = useRef<ReturnType<typeof setTimeout>>()
  const typing = useRef(false)
  useEffect(() => {
    if (!typing.current) setDraft(value)
  }, [value])
  useEffect(() => () => clearTimeout(timer.current), [])
  return (
    <Input
      aria-label={label}
      placeholder={label}
      value={draft}
      className="bg-surface-gray-2"
      onChange={(event) => {
        const next = event.target.value
        setDraft(next)
        typing.current = true
        clearTimeout(timer.current)
        timer.current = setTimeout(() => {
          typing.current = false
          onChange(next.trim())
        }, 500)
      }}
    />
  )
}

/**
 * Customize Quick Filters (`ViewControls.vue`, `customizeQuickFilter`): the chosen fields as
 * chips to drag into order or remove, Add Filter from the doctype's fields, Save and ✕.
 * A manager's choice is the workspace's (`update_quick_filters` writes one CRM Global
 * Settings row per doctype); Vue offers it to managers only.
 */
export function QuickFilterEditor({
  doctype,
  current,
  onClose,
}: {
  doctype: string
  current: QuickFilter[]
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const [chosen, setChosen] = useState<QuickFilter[]>(() =>
    current.map(({ label, fieldname, fieldtype }) => ({ label, fieldname, fieldtype })),
  )
  const [dragging, setDragging] = useState<number | null>(null)
  const fields = useDoctypeFields(doctype)

  const options = fields
    .filter((field) => field.label)
    .filter((field) => !chosen.some((filter) => filter.fieldname === field.fieldname))
    .map((field) => ({ label: field.label, value: field.fieldname, fieldtype: field.fieldtype }))
  // `quickFilterOptions` checks `f.fieldname`, which its options do not have, so Name is
  // always offered; only when it is not already chosen here.
  if (!chosen.some((filter) => filter.fieldname === 'name')) {
    options.push({ label: 'Name', value: 'name', fieldtype: 'Data' })
  }

  const save = useMutation({
    mutationFn: () =>
      call('crm.api.doc.update_quick_filters', {
        quick_filters: chosen.map((filter) => filter.fieldname),
        old_filters: current.map((filter) => filter.fieldname),
        doctype,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['quick-filters', doctype] })
      toast.success('Quick filters updated successfully')
      onClose()
    },
    onError: (error) => showRefusal(error),
  })

  return (
    <div className="flex flex-1 items-center justify-between gap-2" data-testid="quick-filter-editor">
      <div className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto pl-1">
        {chosen.map((filter, index) => (
          <div
            key={filter.fieldname}
            data-quick-filter-chip={filter.fieldname}
            className="group cursor-grab whitespace-nowrap"
            draggable
            onDragStart={() => setDragging(index)}
            onDragOver={(event) => event.preventDefault()}
            onDrop={() => {
              if (dragging === null || dragging === index) return
              const next = [...chosen]
              const [moved] = next.splice(dragging, 1)
              next.splice(index, 0, moved)
              setDragging(null)
              setChosen(next)
            }}
            onDragEnd={() => setDragging(null)}
          >
            <Tooltip text={filter.fieldname}>
              <span className="inline-flex h-8 items-center gap-1 rounded bg-surface-gray-2 px-3 text-base text-ink-gray-8">
                {filter.label}
                <button
                  type="button"
                  aria-label={`Remove ${filter.label}`}
                  className="hidden group-hover:inline-flex"
                  onClick={() =>
                    setChosen(chosen.filter((item) => item.fieldname !== filter.fieldname))
                  }
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </span>
            </Tooltip>
          </div>
        ))}
        <FieldPicker
          options={options}
          onSelect={(option) =>
            setChosen([
              ...chosen,
              { label: option.label, fieldname: option.value, fieldtype: String(option.fieldtype ?? '') },
            ])
          }
          trigger={
            <Button variant="ghost" className="mr-2 whitespace-nowrap">
              <Plus className="h-4 w-4" />
              Add Filter
            </Button>
          }
        />
      </div>
      <div className="h-6 border-l border-outline-gray-2" />
      <div className="flex gap-1">
        <Button variant="subtle" loading={save.isPending} onClick={() => save.mutate()}>
          Save
        </Button>
        <Button variant="subtle" size="icon" className="h-8 w-8" aria-label="Close" onClick={onClose}>
          <X className="h-4 w-4" />
        </Button>
      </div>
    </div>
  )
}

