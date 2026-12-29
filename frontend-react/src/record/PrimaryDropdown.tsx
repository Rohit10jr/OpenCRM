import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, ChevronUp, Plus, SquarePen, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ErrorMessage } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger, Tooltip } from '@/components/ui/primitives'
import { pressesRow } from '@/lib/keyboard'
import { cn } from '@/lib/utils'

/** One row of the dropdown: the value, and whether it is the primary one. */
export type PrimaryOption = { name: string; value: string; selected: boolean }

/**
 * `PrimaryDropdown.vue` and `PrimaryDropdownItem.vue`, the side panel's `Dropdown` control for a
 * contact's emails and phone numbers: the primary value on the button; in the list each row, a
 * check on the primary one, a click on another making it primary; Edit and Delete on each row;
 * Create New adding a draft row, kept here rather than in the record so an unfinished value is
 * never saved. A row saves on Save, Enter or leaving it; an empty value saves nothing; a value
 * the check refuses, or a save that fails, stays open with its message.
 */
export function PrimaryDropdown({
  value,
  placeholder,
  itemPlaceholder,
  label,
  options,
  validate,
  onSelect,
  onSave,
  onDelete,
  onCreate,
  testId,
}: {
  value: string
  placeholder?: string
  itemPlaceholder?: string
  label: string
  options: PrimaryOption[]
  validate: (value: string) => string
  onSelect: (option: PrimaryOption) => void
  /** Saves an edited row; false (or a throw) keeps it open. */
  onSave: (option: PrimaryOption, value: string) => Promise<boolean>
  onDelete: (option: PrimaryOption) => void
  /** Saves the draft row; false (or a throw) keeps it open. */
  onCreate: (value: string) => Promise<boolean>
  testId?: string
}) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(false)

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) setDraft(false)
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          data-testid={testId}
          className="flex h-7 w-full min-w-0 items-center justify-between gap-2 rounded border border-transparent bg-transparent px-2.5 text-base text-ink-gray-8 hover:border-outline-gray-2"
        >
          {value ? (
            <span className="truncate">{value}</span>
          ) : (
            <span className="truncate text-ink-gray-4">{placeholder}</span>
          )}
          {open ? (
            <ChevronUp className="h-4 w-4 shrink-0 text-ink-gray-5" />
          ) : (
            <ChevronDown className="h-4 w-4 shrink-0 text-ink-gray-5" />
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-72 p-1.5" data-testid={testId ? `${testId}-list` : undefined}>
        <div className="space-y-1">
          {options.map((option) => (
            <PrimaryDropdownItem
              key={option.name}
              option={option}
              placeholder={itemPlaceholder}
              validate={validate}
              onSelect={() => onSelect(option)}
              onSave={(next) => onSave(option, next)}
              onDelete={() => onDelete(option)}
            />
          ))}
          {draft ? (
            <PrimaryDropdownItem
              option={{ name: '', value: '', selected: false }}
              placeholder={itemPlaceholder}
              validate={validate}
              isNew
              onSave={async (next) => {
                const created = await onCreate(next)
                if (created) setDraft(false)
                return created
              }}
              onDelete={() => setDraft(false)}
            />
          ) : null}
          {!options.length && !draft ? (
            <div className="p-1.5 pl-3 pr-4 text-base text-ink-gray-4">No {label} available</div>
          ) : null}
        </div>
        {draft ? null : (
          <div className="mt-1.5 border-t border-outline-gray-1 pt-1.5">
            <Button variant="ghost" className="w-full justify-start" onClick={() => setDraft(true)}>
              <Plus className="h-4 w-4" />
              Create New
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}

function PrimaryDropdownItem({
  option,
  placeholder,
  validate,
  isNew = false,
  onSelect,
  onSave,
  onDelete,
}: {
  option: PrimaryOption
  placeholder?: string
  validate: (value: string) => string
  isNew?: boolean
  onSelect?: () => void
  onSave: (value: string) => Promise<boolean>
  onDelete: () => void
}) {
  const [editing, setEditing] = useState(isNew)
  const [text, setText] = useState(option.value)
  const [error, setError] = useState('')
  const saving = useRef(false)
  const editingRef = useRef(isNew)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!editing) setText(option.value)
  }, [option.value, editing])

  useEffect(() => {
    editingRef.current = editing
    if (editing) input.current?.focus()
  }, [editing])

  async function save() {
    // Blur and the Save click both come here: save once, and never after leaving edit mode, so
    // the blur of an input being removed cannot save a value that was cancelled.
    if (saving.current || !editingRef.current) return
    const value = text.trim()
    if (!value) return
    const problem = validate(value)
    if (problem) {
      setError(problem)
      input.current?.focus()
      return
    }
    saving.current = true
    try {
      const saved = await onSave(value)
      if (!saved) {
        setError('Could not save, try again')
        input.current?.focus()
        return
      }
      editingRef.current = false
      setEditing(false)
    } catch {
      setError('Could not save, try again')
      input.current?.focus()
    } finally {
      saving.current = false
    }
  }

  function cancel() {
    editingRef.current = false
    setEditing(false)
    setError('')
    if (isNew) return onDelete()
    setText(option.value)
  }

  return (
    <div data-row={option.name || 'new'} data-value={option.value}>
      <div
        role={editing ? undefined : 'button'}
        tabIndex={editing ? -1 : 0}
        aria-selected={option.selected}
        className={cn(
          'group flex h-8 items-center gap-2 rounded px-2 text-base text-ink-gray-8',
          !editing && 'cursor-pointer hover:bg-surface-gray-2',
          option.selected && !editing && 'bg-surface-gray-2',
        )}
        onClick={() => {
          if (!editing && !option.selected) onSelect?.()
        }}
        onKeyDown={(event) => {
          if (editing || !pressesRow(event)) return
          event.preventDefault()
          if (!option.selected) onSelect?.()
        }}
      >
        {option.selected ? (
          <Tooltip text="Primary">
            <Check className="h-4 w-4 shrink-0 text-ink-gray-8" aria-label="Primary" />
          </Tooltip>
        ) : (
          <span className="h-4 w-4 shrink-0" aria-hidden />
        )}
        {editing ? (
          <input
            ref={input}
            value={text}
            placeholder={placeholder}
            className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-ink-gray-4"
            onChange={(event) => {
              setText(event.target.value)
              setError('')
            }}
            onBlur={() => void save()}
            onKeyDown={(event) => {
              event.stopPropagation()
              if (event.key === 'Enter') event.currentTarget.blur()
            }}
          />
        ) : (
          <span className="min-w-0 flex-1 truncate">{option.value}</span>
        )}
        {editing ? (
          <div className="flex shrink-0 items-center gap-1">
            {/* A mousedown that does not take the focus, so the input's blur does not save first. */}
            <Button
              variant="outline"
              size="sm"
              onMouseDown={(event) => event.preventDefault()}
              onClick={(event) => {
                event.stopPropagation()
                void save()
              }}
            >
              <Check className="h-3.5 w-3.5" />
              Save
            </Button>
            <Tooltip text="Cancel">
              <Button
                variant="outline"
                size="icon"
                aria-label="Cancel"
                onMouseDown={(event) => event.preventDefault()}
                onClick={(event) => {
                  event.stopPropagation()
                  cancel()
                }}
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </Tooltip>
          </div>
        ) : (
          <div className="flex shrink-0 items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 [&:has(:focus-visible)]:opacity-100">
            <Tooltip text="Edit">
              <Button
                variant="ghost"
                size="icon"
                aria-label="Edit"
                onClick={(event) => {
                  event.stopPropagation()
                  setEditing(true)
                }}
              >
                <SquarePen className="h-3.5 w-3.5" />
              </Button>
            </Tooltip>
            <Tooltip text="Delete">
              <Button
                variant="ghost"
                size="icon"
                aria-label="Delete"
                className="text-red-600"
                onClick={(event) => {
                  event.stopPropagation()
                  onDelete()
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </Tooltip>
          </div>
        )}
      </div>
      {error ? (
        <div className="pl-8 pr-2 pt-1">
          <ErrorMessage message={error} />
        </div>
      ) : null}
    </div>
  )
}
