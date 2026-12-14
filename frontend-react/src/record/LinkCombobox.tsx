import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check, ChevronDown, Plus, X } from 'lucide-react'
import { callGet } from '@/api/client'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/primitives'
import { cn } from '@/lib/utils'

/**
 * Pick a linked document, searching the server.
 *
 * **Replaces a `<select>` of the 100 most recently modified rows**, which run 2 shipped and
 * recorded as a defect: past a hundred rows the 101st could not be chosen at all. This is
 * what the Vue `Link` control does — `frappe.desk.search.search_link` filters server-side
 * (`client.py:312`) and returns `{ value, description }`, so the list is never truncated in
 * a way the user cannot get around.
 *
 * A Popover with an input rather than a full combobox library: the whole behaviour is
 * "type, get ten results, click one", and cmdk would be a dependency for a keystroke
 * handler and a list.
 */
export function LinkCombobox({
  doctype,
  value,
  placeholder,
  disabled,
  onChange,
  renderValue,
  renderOption,
  filters,
  onCreate,
  children,
}: {
  /** The target doctype — a Link field's `options`. */
  doctype: string
  value: string
  placeholder?: string
  disabled?: boolean
  onChange: (value: string | null) => void
  /** How the chosen value is drawn (a user's name and avatar, rather than the address). */
  renderValue?: (value: string) => React.ReactNode
  /** How a result is drawn, likewise. */
  renderOption?: (value: string) => React.ReactNode
  /** The Link's `filters` (`link_filters`), sent with the search as Vue's `Link` sends them. */
  filters?: Record<string, unknown>
  /**
   * `Link.vue`'s `onCreate`: a "Create New" button under the results, given the text typed and
   * a function that closes the list.
   */
  onCreate?: (text: string, close: () => void) => void
  /** A trigger of the caller's own in place of the field (`Link.vue`'s `#target` slot). */
  children?: React.ReactNode
}) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [debounced, setDebounced] = useState('')

  // One request per pause in typing, not per keystroke — the list engine learned the same
  // lesson about `get_data`.
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(search), 250)
    return () => clearTimeout(timer)
  }, [search])

  const results = useQuery({
    queryKey: ['search_link', doctype, debounced, filters ?? null],
    queryFn: () =>
      callGet<{ value: string; description: string }[]>('frappe.desk.search.search_link', {
        doctype,
        txt: debounced,
        page_length: 10,
        ...(filters ? { filters } : {}),
      }),
    enabled: open && Boolean(doctype),
    // Results for a given search term do not change while a popover is open.
    staleTime: 30_000,
  })

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) {
          // Both, not just `search`: leaving the debounced term behind meant reopening
          // within 250ms rendered results for the *previous* search under an empty input.
          setSearch('')
          setDebounced('')
        }
      }}
    >
      {children ? (
        <PopoverTrigger asChild>{children}</PopoverTrigger>
      ) : (
        // Clear is a sibling of the trigger, not a child. A `role="button"` nested inside a
        // real `<button>` is invalid interactive content and is not reachable by keyboard as
        // its own control, however well the click handler behaves.
        <div className="relative flex w-full items-center">
          <PopoverTrigger asChild disabled={disabled}>
            <button
              type="button"
              disabled={disabled}
              className={cn(
                'flex h-8 w-full items-center gap-1 rounded border border-transparent bg-transparent py-0 pl-2 text-left text-base',
                value ? 'pr-12' : 'pr-7',
                'hover:border-outline-gray-2 focus:border-outline-gray-2 focus:outline-none disabled:opacity-50',
                value ? 'text-ink-gray-8' : 'text-ink-gray-4',
              )}
            >
              <span className="flex-1 truncate">
                {value ? (renderValue ? renderValue(value) : value) : placeholder || 'Select…'}
              </span>
            </button>
          </PopoverTrigger>

          <span className="pointer-events-none absolute right-2 text-ink-gray-4">
            <ChevronDown className="h-3.5 w-3.5" />
          </span>
          {value && !disabled ? (
            <button
              type="button"
              aria-label="Clear"
              onClick={() => onChange(null)}
              className="absolute right-7 text-ink-gray-4 hover:text-ink-gray-7"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
      )}

      <PopoverContent className="w-72 p-1.5">
        <Input
          autoFocus
          value={search}
          placeholder={`Search ${doctype}…`}
          onChange={(event) => setSearch(event.target.value)}
        />
        <ul className="mt-1.5 max-h-64 overflow-y-auto">
          {results.isFetching && !results.data ? (
            <li className="px-2 py-1.5 text-sm text-ink-gray-4">Searching…</li>
          ) : null}
          {results.data?.map((row) => (
            <li key={row.value}>
              <button
                type="button"
                onClick={() => {
                  onChange(row.value)
                  setOpen(false)
                }}
                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-base text-ink-gray-7 hover:bg-surface-gray-2"
              >
                <span className="min-w-0 flex-1 truncate">
                  {renderOption ? renderOption(row.value) : row.value}
                  {row.description ? (
                    <span className="ml-2 text-sm text-ink-gray-4">{row.description}</span>
                  ) : null}
                </span>
                {row.value === value ? <Check className="h-3.5 w-3.5 shrink-0" /> : null}
              </button>
            </li>
          ))}
          {results.data?.length === 0 ? (
            <li className="px-2 py-1.5 text-sm text-ink-gray-4">No matches.</li>
          ) : null}
        </ul>
        {onCreate ? (
          <button
            type="button"
            onClick={() => onCreate(search, () => setOpen(false))}
            className="mt-1 flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-base text-ink-gray-7 hover:bg-surface-gray-2"
          >
            <Plus className="h-4 w-4" />
            Create New
          </button>
        ) : null}
      </PopoverContent>
    </Popover>
  )
}
