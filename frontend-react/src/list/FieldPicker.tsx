import { useState } from 'react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/primitives'
import { cn } from '@/lib/utils'

/**
 * frappe-ui's `Combobox` as the list toolbar uses it: a trigger that opens a searchable
 * list of fields, and choosing one calls `onSelect`. Add Filter, Add Sort, Add Column and
 * the quick-filter editor's Add Filter all pick a field this way, as in Vue.
 */
export type PickerOption = { label: string; value: string; [key: string]: unknown }

export function FieldPicker<T extends PickerOption>({
  options,
  onSelect,
  trigger,
  align = 'start',
  placeholder = 'Search',
  renderOption,
  footer,
  emptyText = 'No results found',
}: {
  options: T[]
  onSelect: (option: T) => void
  /** The button that opens the list (rendered as the popover's trigger). */
  trigger: React.ReactNode
  align?: 'start' | 'end'
  placeholder?: string
  /** An option's content, when it is more than its label (the combobox's `item-label` slot). */
  renderOption?: (option: T) => React.ReactNode
  /** Below the list (the combobox's `footer` slot); it gets a way to close the list. */
  footer?: (close: () => void) => React.ReactNode
  /** What the list says when nothing matches (the combobox's `empty-text`). */
  emptyText?: string
}) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const term = search.trim().toLowerCase()
  const shown = term
    ? options.filter(
        (option) =>
          option.label.toLowerCase().includes(term) || option.value.toLowerCase().includes(term),
      )
    : options

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) setSearch('')
      }}
    >
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent align={align} className="w-60 p-1.5" data-field-picker="">
        <input
          autoFocus
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={placeholder}
          className="mb-1 h-7 w-full rounded border border-outline-gray-2 bg-surface-white px-2 text-base focus:outline-none"
        />
        <div role="listbox" className="max-h-64 overflow-y-auto">
          {shown.length === 0 ? (
            <p className="px-2 py-1.5 text-sm text-ink-gray-4">{emptyText}</p>
          ) : (
            shown.map((option) => (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={false}
                data-value={option.value}
                className={cn(
                  'flex w-full items-center rounded px-2 py-1.5 text-left text-base text-ink-gray-7 hover:bg-surface-gray-2',
                )}
                onClick={() => {
                  setOpen(false)
                  setSearch('')
                  onSelect(option)
                }}
              >
                {renderOption ? renderOption(option) : <span className="truncate">{option.label}</span>}
              </button>
            ))
          )}
        </div>
        {footer ? (
          <div className="mt-1 border-t border-outline-gray-1 pt-1">
            {footer(() => {
              setOpen(false)
              setSearch('')
            })}
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  )
}
