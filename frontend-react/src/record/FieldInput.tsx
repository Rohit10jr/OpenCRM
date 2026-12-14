import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { RichTextEditor } from '@/components/RichText'
import { useBootValues } from '@/components/layout/useShellData'
import { Input } from '@/components/ui/input'
import { Avatar, Checkbox } from '@/components/ui/primitives'
import { useUsers } from '@/list/useLookups'
import { toLocalInput } from '@/lib/format'
import { flt, formattedCurrency, formattedFloat, formattedPercent, type Sysdefaults } from '@/lib/numberFormat'
import { cn } from '@/lib/utils'
import { isSearchable } from '@/api/routes'
import { durationCommit, formatDuration } from './duration'
import { LinkCombobox } from './LinkCombobox'
import type { PanelField, SelectChoice } from './types'

/**
 * One editable field, chosen by fieldtype.
 *
 * This is the write-side twin of the list engine's `Cell`, which renders the same
 * fieldtypes read-only. They are deliberately *not* one component: a Currency cell is a
 * formatted string and a Currency input is a number box, and the branch that tried to be
 * both would be longer than the two of them.
 *
 * Every input commits on blur or Enter rather than per keystroke — each commit is a
 * `set_value` round trip, and the list engine learned the same lesson about refetching
 * per character.
 */
export function FieldInput({
  field,
  value,
  onCommit,
  disabled,
  onCreate,
  doc,
}: {
  field: PanelField
  value: unknown
  onCommit: (value: unknown) => void
  disabled?: boolean
  /** A Link's "Create New" (`Link.vue`'s `onCreate`), where the page offers one. */
  onCreate?: (text: string, close: () => void) => void
  /** The document the field is on: a Currency's `options` names its currency field there. */
  doc?: Record<string, unknown>
}) {
  const readOnly = disabled || Boolean(field.read_only)

  switch (field.fieldtype) {
    // A checkbox, as `SidePanelLayout.vue` and `Field.vue` draw it; a click that leaves the
    // value as it was sends nothing (`checkChange`).
    case 'Check':
      return (
        <Checkbox
          className="ml-2.5"
          checked={Boolean(value)}
          onCheckedChange={(checked) => {
            const next = checked ? 1 : 0
            if (next !== (value ? 1 : 0)) onCommit(next)
          }}
          disabled={readOnly}
        />
      )

    // `parsePanelField` turns a Link to User into this: the user's name and avatar.
    case 'User':
      return <UserInput field={field} value={value} onCommit={onCommit} disabled={readOnly} />

    case 'Select':
      return (
        <SelectInput field={field} value={value} onCommit={onCommit} disabled={readOnly} />
      )

    case 'Link':
      return (
        <LinkInput field={field} value={value} onCommit={onCommit} disabled={readOnly} onCreate={onCreate} />
      )

    case 'Date':
      return (
        <TextLike
          field={field}
          type="date"
          // The API returns `2026-08-24`; `<input type="date">` wants exactly that, but a
          // Datetime field arrives with a time part that would make the input blank.
          value={String(value ?? '').slice(0, 10)}
          onCommit={onCommit}
          disabled={readOnly}
        />
      )

    case 'Datetime':
      return (
        <TextLike
          field={field}
          type="datetime-local"
          value={toLocalInput(value)}
          onCommit={(next) => onCommit(next ? new Date(next).toISOString() : null)}
          disabled={readOnly}
        />
      )

    // `SidePanelLayout.vue` and `Field.vue`: a `FormattedInput` showing the formatted value
    // (focused too, all of it selected); what is typed is read with `flt`.
    case 'Currency':
    case 'Float':
    case 'Percent':
      return (
        <FormattedNumber field={field} value={value} doc={doc} onCommit={onCommit} disabled={readOnly} />
      )

    case 'Duration':
      return <DurationInput field={field} value={value} onCommit={onCommit} disabled={readOnly} />

    case 'Int':
      return (
        <TextLike
          field={field}
          type="number"
          value={value == null ? (field.fieldtype === 'Int' ? '0' : '') : String(value)}
          // `flt` for Float, Currency and Percent: an empty or unreadable entry is 0.
          onCommit={(next) =>
            onCommit(
              field.fieldtype === 'Int'
                ? next === '' ? null : Number(next)
                : Number.isFinite(Number(next)) ? Number(next) : 0,
            )
          }
          disabled={readOnly}
        />
      )

    // `_frappe_fieldtype` maps every Django `TextField` to `Small Text`
    // (`frappe_core/metadata.py:181`), so this is what a description or an address arrives
    // as. A single-line input for one is not wrong so much as unusable.
    case 'Small Text':
    case 'Long Text':
    case 'Text':
    // `Field.vue` draws a Code field as a textarea too (a dropdown item's icon, an SVG).
    case 'Code':
      return (
        <TextArea
          field={field}
          value={value == null ? '' : String(value)}
          onCommit={onCommit}
          disabled={readOnly}
        />
      )

    case 'Text Editor':
      return (
        <RichTextEditor
          value={typeof value === 'string' ? value : ''}
          placeholder={field.placeholder}
          disabled={readOnly}
          onChange={onCommit}
        />
      )

    /**
     * Read-only, deliberately.
     *
     * A JSON field is a structured value the server put there, and a side-panel text box is
     * the wrong instrument for editing one — a stray comma writes a string where an object
     * was. Showing it beats hiding it; editing it belongs to whatever wrote it.
     */
    case 'JSON':
      return (
        <pre className="max-h-32 overflow-auto rounded bg-surface-gray-1 p-2 text-sm text-ink-gray-7">
          {value == null ? '' : JSON.stringify(value, null, 2)}
        </pre>
      )

    default:
      return (
        <TextLike
          field={field}
          type="text"
          value={value == null ? '' : String(value)}
          onCommit={onCommit}
          disabled={readOnly}
        />
      )
  }
}

/** `window.sysdefaults` from the boot values; empty until they arrive. */
export function useSysdefaults(): Sysdefaults {
  return useBootValues().data?.sysdefaults ?? {}
}

/** The text a Currency, Float or Percent field shows (`getFormatted*` of `stores/meta.js`). */
export function formattedNumber(
  field: PanelField,
  doc: Record<string, unknown>,
  defaults: Sysdefaults,
  parentDoc?: Record<string, unknown> | null,
): string {
  const numberField = { fieldname: field.fieldname, precision: field.precision, options: field.options }
  if (field.fieldtype === 'Currency') return formattedCurrency(numberField, doc, defaults, parentDoc)
  if (field.fieldtype === 'Percent') return formattedPercent(numberField, doc, defaults)
  return formattedFloat(numberField, doc, defaults)
}

/**
 * `FormattedInput.vue`: shows `display` while not focused and `editing` while focused (all of it
 * selected), and commits on change, that is on leaving it or Enter, only when the text changed.
 */
export function FormattedInput({
  display,
  editing,
  onCommit,
  disabled,
  placeholder,
  className,
  ariaLabel,
  onFocus,
}: {
  display: string
  editing: string
  onCommit: (text: string) => void
  disabled?: boolean
  placeholder?: string
  className?: string
  ariaLabel?: string
  onFocus?: () => void
}) {
  const [focused, setFocused] = useState(false)
  const [draft, setDraft] = useState(editing)
  const ref = useRef<HTMLInputElement>(null)
  // Selected once the editing text is in the box, before any key reaches it (`nextTick` in Vue).
  useLayoutEffect(() => {
    if (focused) ref.current?.select()
  }, [focused])
  return (
    <Input
      ref={ref}
      type="text"
      aria-label={ariaLabel}
      value={focused ? draft : display}
      placeholder={placeholder}
      disabled={disabled}
      className={className ?? 'border-transparent bg-transparent hover:border-outline-gray-2 focus:border-outline-gray-2'}
      onFocus={() => {
        setDraft(editing)
        setFocused(true)
        onFocus?.()
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        setFocused(false)
        if (draft !== editing) onCommit(draft)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          e.currentTarget.blur()
        }
      }}
    />
  )
}

function FormattedNumber({
  field,
  value,
  doc,
  onCommit,
  disabled,
}: {
  field: PanelField
  value: unknown
  doc?: Record<string, unknown>
  onCommit: (value: unknown) => void
  disabled?: boolean
}) {
  const defaults = useSysdefaults()
  const text = formattedNumber(field, { ...doc, [field.fieldname]: value }, defaults)
  return (
    <FormattedInput
      display={text}
      editing={text}
      placeholder={field.placeholder}
      disabled={disabled}
      onCommit={(typed) => onCommit(flt(typed, defaults))}
    />
  )
}

/**
 * `DurationInput.vue`: the seconds shown as `1h 30m 45s`, typed in any of its forms; an empty box
 * clears the field; text that is not a duration is not committed and says so under the box.
 */
function DurationInput({
  field,
  value,
  onCommit,
  disabled,
}: {
  field: PanelField
  value: unknown
  onCommit: (value: unknown) => void
  disabled?: boolean
}) {
  const [problem, setProblem] = useState('')
  const text = formatDuration(value)
  return (
    <div>
      <FormattedInput
        display={text}
        editing={text}
        placeholder={field.placeholder || '1h 30m 45s'}
        disabled={disabled}
        onFocus={() => setProblem('')}
        onCommit={(typed) => {
          const { problem: message, seconds } = durationCommit(typed)
          setProblem(message)
          if (seconds !== undefined) onCommit(seconds)
        }}
      />
      {problem ? <p className="mt-1.5 text-xs text-red-600">{problem}</p> : null}
    </div>
  )
}

/** The textarea twin of `TextLike`: same draft-then-commit-on-blur contract. */
function TextArea({
  field,
  value,
  onCommit,
  disabled,
}: {
  field: PanelField
  value: string
  onCommit: (value: string) => void
  disabled?: boolean
}) {
  const [draft, setDraft] = useState(value)

  useEffect(() => setDraft(value), [value])

  return (
    <textarea
      className="min-h-16 w-full resize-y rounded border border-outline-gray-2 bg-surface-white px-2 py-1.5 text-base text-ink-gray-8 focus:outline-none focus:ring-2 focus:ring-ink-gray-4 disabled:opacity-50"
      placeholder={field.placeholder}
      value={draft}
      disabled={disabled}
      onChange={(event) => setDraft(event.target.value)}
      // No Enter-to-commit here: Enter is a newline in a textarea, which is the point of it.
      onBlur={() => draft !== value && onCommit(draft)}
    />
  )
}

/** The shared text-ish input: draft locally, commit on blur or Enter. */
function TextLike({
  field,
  type,
  value,
  onCommit,
  disabled,
}: {
  field: PanelField
  type: string
  value: string
  onCommit: (value: string) => void
  disabled?: boolean
}) {
  const [draft, setDraft] = useState(value)

  // The saved value can change underneath this — another field's save refetches the
  // document — so the draft follows it.
  useEffect(() => setDraft(value), [value])

  return (
    <Input
      type={type}
      value={draft}
      placeholder={field.placeholder}
      disabled={disabled}
      className="border-transparent bg-transparent hover:border-outline-gray-2 focus:border-outline-gray-2"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== value && onCommit(draft)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          e.currentTarget.blur()
        }
      }}
    />
  )
}

/**
 * A Select's choices.
 *
 * **Two shapes, because there are two.** This port sends an array of `{label, value}`
 * (`no_of_employees` on CRM Organization is the one that found this); upstream Frappe
 * sends them newline-joined in the same field, and the stock layouts are authored against
 * that. Accepting only the Frappe shape called `.split` on an array and took the whole
 * record screen down behind an error boundary.
 */
function SelectInput({
  field,
  value,
  onCommit,
  disabled,
}: {
  field: PanelField
  value: unknown
  onCommit: (value: unknown) => void
  disabled?: boolean
}) {
  const choices: SelectChoice[] = Array.isArray(field.options)
    ? field.options
    : String(field.options ?? '')
        .split('\n')
        .map((choice) => ({ label: choice, value: choice }))

  return (
    <select
      value={String(value ?? '')}
      disabled={disabled}
      onChange={(e) => onCommit(e.target.value)}
      // An empty select reads as its placeholder, in the placeholder's colour, as the other
      // empty fields do.
      className={cn(selectClass, value == null || value === '' ? 'text-ink-gray-4' : 'text-ink-gray-8')}
    >
      {/* The stored value can be empty even when no choice is; without this the select
          would display the first choice for a field that is genuinely unset. */}
      {choices.some((choice) => choice.value === '') ? null : (
        <option value="">{field.placeholder ?? '—'}</option>
      )}
      {choices.map((choice) => (
        <option key={choice.value} value={choice.value} className="text-ink-gray-8">
          {choice.label || '—'}
        </option>
      ))}
    </select>
  )
}

/** A Link to User (`SidePanelLayout.vue`'s `User` case): CRM users, shown by name with an avatar. */
function UserInput({
  field,
  value,
  onCommit,
  disabled,
}: {
  field: PanelField
  value: unknown
  onCommit: (value: unknown) => void
  disabled?: boolean
}) {
  const { users, getUser } = useUsers()
  const person = (name: string) => (
    <span className="flex items-center gap-1.5">
      <Avatar image={getUser(name).user_image} label={getUser(name).full_name} size="sm" />
      <span className="truncate">{getUser(name).full_name}</span>
    </span>
  )
  return (
    <LinkCombobox
      doctype="User"
      value={String(value ?? '')}
      placeholder={`Select ${field.label}...`}
      disabled={disabled}
      onChange={onCommit}
      filters={{ name: ['in', users.map((user) => user.name)], ignore_user_type: 1 }}
      renderValue={person}
      renderOption={person}
    />
  )
}

/**
 * A Link field's `options` names the target doctype, so the choices are that doctype's
 * documents — searched server-side through `LinkCombobox`.
 *
 * This was a `<select>` of the 100 most recently modified rows until run 3. Past a hundred
 * rows the 101st could not be selected at all, which is fine for Territory with six and
 * wrong for Organization at scale.
 */
function LinkInput({
  field,
  value,
  onCommit,
  disabled,
  onCreate,
}: {
  field: PanelField
  value: unknown
  onCommit: (value: unknown) => void
  disabled?: boolean
  onCreate?: (text: string, close: () => void) => void
}) {
  const target = linkSearchTarget(field)

  // A Link to a record type with no search route falls back to free text, which is what the
  // value is anyway: a picker that can never return a result is a field the user cannot fill.
  if (!target) {
    return (
      <TextLike
        field={field}
        type="text"
        value={value == null ? '' : String(value)}
        onCommit={onCommit}
        disabled={disabled}
      />
    )
  }

  return (
    <LinkCombobox
      doctype={target}
      value={String(value ?? '')}
      placeholder={field.placeholder}
      disabled={disabled}
      onChange={onCommit}
      onCreate={onCreate}
    />
  )
}

/**
 * The record type a Link field searches, or null when backend_v2 serves no search for it.
 * Salutation, Gender, Currency and Address were free text while the first port did not model
 * them; backend_v2 serves all four with a search route, as Vue's `Link` expects.
 */
export function linkSearchTarget(field: Pick<PanelField, 'options'>): string | null {
  // A Link's `options` is always the target doctype name; the array shape is Select's.
  const target = typeof field.options === 'string' ? field.options : ''
  return target && isSearchable(target) ? target : null
}

const selectClass = cn(
  'h-8 w-full truncate rounded border border-transparent bg-transparent px-2 text-base',
  'hover:border-outline-gray-2 focus:border-outline-gray-2 focus:outline-none disabled:opacity-50',
)
