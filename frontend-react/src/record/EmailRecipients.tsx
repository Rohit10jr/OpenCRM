import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Search, X } from 'lucide-react'
import { callGet } from '@/api/client'
import { ErrorMessage } from '@/components/ui/input'
import { Avatar } from '@/components/ui/primitives'
import { cn } from '@/lib/utils'
import { addAddresses, recipientOptions } from './emailReply'

export type EmailRecipientsHandle = { focus: () => void }

/**
 * `Controls/MultiSelectEmailInput.vue`: the addresses as chips (each removed by its x, or by
 * Backspace: once to reach the last chip, again to remove it), and an input that searches the
 * contacts' addresses (`contacts/search-emails/`, `[full_name, email, name]` rows, 300ms after
 * the last key) and offers what was typed when nothing matches. Enter takes the highlighted
 * option; each comma-separated address in it is added if new and valid, else its message shows.
 */
export const EmailRecipients = forwardRef<
  EmailRecipientsHandle,
  { id: string; values: string[]; onChange: (values: string[]) => void }
>(function EmailRecipients({ id, values, onChange }, ref) {
  const input = useRef<HTMLInputElement>(null)
  const chips = useRef<(HTMLButtonElement | null)[]>([])
  const [query, setQuery] = useState('')
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)

  useImperativeHandle(ref, () => ({ focus: () => input.current?.focus() }), [])

  useEffect(() => {
    const timer = window.setTimeout(() => setText(query), 300)
    return () => window.clearTimeout(timer)
  }, [query])

  const search = useQuery({
    queryKey: ['search-emails', text],
    queryFn: () => callGet<unknown>('crm.api.contact.search_emails', { txt: text }),
    enabled: open,
    staleTime: 30_000,
  })
  // Results for what is in the field now, not for what was there 300ms ago: Enter right after
  // typing an address takes the address, not a contact the earlier search found.
  const options = recipientOptions(text === query ? search.data : [], query)

  const add = (typed: string) => {
    const result = addAddresses(values, typed)
    setError(result.error)
    setInfo(result.info)
    setQuery(result.query)
    if (result.values.length !== values.length) onChange(result.values)
    if (!result.error) setOpen(false)
  }

  const removeLast = () => {
    if (query) return
    const last = chips.current[values.length - 1]
    if (last && document.activeElement === last) {
      const rest = values.slice(0, -1)
      onChange(rest)
      window.setTimeout(() => (rest.length ? chips.current[rest.length - 1]?.focus() : input.current?.focus()))
    } else {
      last?.focus()
    }
  }

  return (
    <div className="flex-1" data-testid={`recipients-${id}`}>
      <div className="flex flex-wrap gap-1">
        {values.map((value, index) => (
          <button
            key={value}
            type="button"
            ref={(element) => {
              chips.current[index] = element
            }}
            data-testid="recipient-chip"
            className="inline-flex h-7 items-center gap-1 rounded bg-surface-gray-2 px-2 text-base text-ink-gray-8 hover:bg-surface-gray-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-outline-gray-4"
            onKeyDown={(event) => {
              if (event.key === 'Backspace' || event.key === 'Delete') {
                event.preventDefault()
                event.stopPropagation()
                removeLast()
              }
            }}
          >
            {value}
            <X
              className="h-3.5 w-3.5"
              aria-label={`Remove ${value}`}
              onClick={(event) => {
                event.stopPropagation()
                onChange(values.filter((entry) => entry !== value))
              }}
            />
          </button>
        ))}
        <div className="relative min-w-40 flex-1">
          <input
            ref={input}
            id={id}
            type="text"
            autoComplete="off"
            role="combobox"
            aria-expanded={open}
            className="h-7 w-full border-none bg-surface-white px-2 text-base text-ink-gray-8 focus:outline-none"
            value={query}
            onFocus={() => setOpen(true)}
            // Clicking an option blurs the input first; the list stays long enough to take it.
            onBlur={() => window.setTimeout(() => setOpen(false), 150)}
            onChange={(event) => {
              setQuery(event.target.value)
              setActive(0)
              setOpen(true)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Backspace' && !query) {
                event.preventDefault()
                removeLast()
              } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault()
                setOpen(true)
                if (options.length) {
                  const step = event.key === 'ArrowDown' ? 1 : -1
                  setActive((current) => (current + step + options.length) % options.length)
                }
              } else if (event.key === 'Enter') {
                event.preventDefault()
                const option = options[active] ?? options[0]
                if (open && option) add(option.value)
              } else if (event.key === 'Escape') {
                setOpen(false)
              }
            }}
          />
          {open ? (
            <ul
              role="listbox"
              data-testid="recipient-options"
              className="absolute left-0 z-20 mt-1 max-h-48 w-72 overflow-y-auto rounded-lg bg-surface-white p-1.5 shadow-2xl ring-1 ring-black/5"
            >
              {options.length ? (
                options.map((option, index) => (
                  <li
                    key={option.value}
                    role="option"
                    aria-selected={index === active}
                    data-value={option.value}
                    className={cn(
                      'flex cursor-pointer items-center rounded px-2 py-1 text-base',
                      index === active && 'bg-surface-gray-3',
                    )}
                    onMouseEnter={() => setActive(index)}
                    onMouseDown={(event) => {
                      event.preventDefault()
                      add(option.value)
                    }}
                  >
                    <Avatar label={option.label} className="mr-2 h-7 w-7" />
                    <div className="flex flex-col gap-1 p-1 text-ink-gray-8">
                      <div className="text-base font-medium">{option.label}</div>
                      <div className="text-sm text-ink-gray-5">{option.value}</div>
                    </div>
                  </li>
                ))
              ) : (
                <li className="flex gap-2 rounded px-2 py-1 text-base text-ink-gray-5">
                  <Search className="h-4 w-4" />
                  No results found
                </li>
              )}
            </ul>
          ) : null}
        </div>
      </div>
      <ErrorMessage message={error} />
      {info ? <div className="mt-2 whitespace-pre-line pl-2 text-sm text-blue-600">{info}</div> : null}
    </div>
  )
})
