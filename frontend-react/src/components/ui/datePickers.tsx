import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import {
  MONTHS,
  TIME_OPTIONS,
  addMonths,
  commitDate,
  commitDateTime,
  commitRange,
  commitTime,
  commitWall,
  dayForKey,
  formatField,
  formatRangeText,
  formatWall,
  isoDay,
  monthDays,
  parseTime,
  pickDay,
  pickTime,
  readInstant,
  storedDay,
  timeOptionAt,
  today,
  wallAt,
  wallOf,
  type Clock,
  type DatetimeWire,
} from '@/lib/dates'
import { useDateSettings } from '@/lib/useDateSettings'
import { cn } from '@/lib/utils'
import { Input } from './input'
import { Popover, PopoverAnchor, PopoverContent } from './primitives'

/**
 * frappe-ui's `DatePicker`, `DateTimePicker`, `TimePicker` and `DateRangePicker`: a text box in
 * the system's formats and a popover with a month's calendar or a list of times. What is typed
 * is committed on Enter or on leaving the box; text that cannot be read goes back to the value.
 * What differs from frappe-ui is in VUE_DIVERGENCES 77.
 */

type BoxProps = {
  id?: string
  ariaLabel?: string
  placeholder?: string
  disabled?: boolean
  /** The text box's own classes. */
  className?: string
  wrapperClassName?: string
  /** Before the text (`#prefix`). */
  icon?: React.ReactNode
  testId?: string
}

type Panel = {
  close: () => void
  /** Goes up each time the arrow key asks for the calendar's focus. */
  focusKey: number
}

function PickerBox({
  id,
  ariaLabel,
  placeholder,
  disabled,
  className,
  wrapperClassName,
  icon,
  testId,
  text,
  onText,
  onKey,
  popup = 'dialog',
  open,
  onOpenChange,
  panelClassName = 'w-60',
  children,
}: BoxProps & {
  /** The value as text. */
  text: string
  /** What was typed, when it is not the value's own text. */
  onText: (typed: string) => void
  /** Answers whether it took the key. */
  onKey?: (event: React.KeyboardEvent<HTMLInputElement>) => boolean
  popup?: 'dialog' | 'listbox'
  open: boolean
  onOpenChange: (open: boolean) => void
  panelClassName?: string
  children: (panel: Panel) => React.ReactNode
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const [focusKey, setFocusKey] = useState(0)
  const box = useRef<HTMLInputElement>(null)
  const wrapper = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  /** Escape is closing the popover: what was typed is dropped. */
  const escaping = useRef(false)

  // A value picked in the popover, or changed by another field's save, replaces what was typed.
  useEffect(() => setDraft(null), [text])

  const commit = () => {
    if (draft !== null && draft !== text && !escaping.current) onText(draft)
    setDraft(null)
  }
  const change = (next: boolean) => {
    if (next && disabled) return
    if (!next) {
      commit()
      setFocusKey(0)
      if (panel.current?.contains(document.activeElement)) box.current?.focus()
      escaping.current = false
    }
    onOpenChange(next)
  }

  return (
    <Popover open={open} onOpenChange={change}>
      <PopoverAnchor asChild>
        <div ref={wrapper} className={cn('relative flex w-full items-center', wrapperClassName)}>
          {icon ? <span className="pointer-events-none absolute left-2 flex items-center">{icon}</span> : null}
          <Input
            ref={box}
            id={id}
            type="text"
            role="combobox"
            autoComplete="off"
            aria-haspopup={popup}
            aria-expanded={open}
            aria-label={ariaLabel}
            data-testid={testId}
            value={draft ?? text}
            placeholder={placeholder}
            disabled={disabled}
            className={cn('pr-7', icon ? 'pl-8' : undefined, className)}
            onClick={() => change(true)}
            onChange={(event) => setDraft(event.target.value)}
            // Also when the focus goes into the popover, so a day or a time picked there is put
            // on what was typed.
            onBlur={commit}
            onKeyDown={(event) => {
              if (onKey?.(event)) {
                event.preventDefault()
                if (event.key === 'Enter') setDraft(null)
              } else if (event.key === 'Enter') {
                event.preventDefault()
                change(false)
              } else if (event.key === 'Escape') {
                setDraft(null)
              } else if (event.key === 'ArrowDown') {
                event.preventDefault()
                if (!open) change(true)
                setFocusKey((key) => key + 1)
              }
            }}
          />
          <button
            type="button"
            tabIndex={-1}
            aria-hidden
            disabled={disabled}
            className="absolute right-2 text-ink-gray-4 disabled:opacity-50"
            // Not a click: the box keeps its focus, and what is typed in it.
            onMouseDown={(event) => {
              event.preventDefault()
              change(!open)
            }}
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
        </div>
      </PopoverAnchor>
      <PopoverContent
        ref={panel}
        className={cn('p-0', panelClassName)}
        aria-label={ariaLabel ?? placeholder}
        data-testid={testId ? `${testId}-panel` : undefined}
        data-date-panel
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onEscapeKeyDown={() => {
          escaping.current = true
        }}
        onInteractOutside={(event) => {
          if (wrapper.current?.contains(event.target as Node)) event.preventDefault()
        }}
      >
        {children({ close: () => change(false), focusKey })}
      </PopoverContent>
    </Popover>
  )
}

const small = 'rounded px-2 py-1 text-sm text-ink-gray-7 hover:bg-surface-gray-2'

/** `DateCalendar.vue`: a month's six weeks, its month and year chosen from two lists. */
function Calendar({
  selected,
  range,
  todayLabel = 'Today',
  focusKey,
  onSelect,
  onToday,
  onClear,
}: {
  selected: string
  range?: readonly [string, string]
  todayLabel?: string
  focusKey: number
  onSelect: (iso: string) => void
  onToday: () => void
  /** Offered while there is a value. */
  onClear?: () => void
}) {
  const now = today(useDateSettings())
  const [focused, setFocused] = useState(selected || now)
  const [choosing, setChoosing] = useState(false)
  const grid = useRef<HTMLDivElement>(null)
  const moved = useRef(false)

  useEffect(() => {
    if (selected) setFocused(selected)
  }, [selected])
  useEffect(() => {
    if (!focusKey && !moved.current) return
    moved.current = false
    grid.current?.querySelector<HTMLElement>(`[data-value="${focused}"]`)?.focus()
  }, [focusKey, focused])

  const [year, month] = [Number(focused.slice(0, 4)), Number(focused.slice(5, 7))]
  const thisYear = Number(now.slice(0, 4))
  const days = monthDays(focused)

  return (
    <div className="p-2" data-testid="calendar">
      <div className="flex items-center justify-between pb-1">
        <button
          type="button"
          className={cn(small, 'font-medium')}
          aria-expanded={choosing}
          data-testid="calendar-month"
          onClick={() => setChoosing(!choosing)}
        >
          {`${MONTHS[month - 1].slice(0, 3)} ${year}`}
        </button>
        <div className="flex items-center">
          <button type="button" aria-label="Previous month" className={cn(small, 'px-1')} onClick={() => setFocused(addMonths(focused, -1))}>
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button type="button" className={small} data-testid="calendar-today" onClick={onToday}>
            {todayLabel}
          </button>
          <button type="button" aria-label="Next month" className={cn(small, 'px-1')} onClick={() => setFocused(addMonths(focused, 1))}>
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {choosing ? (
        <div className="flex h-[196px] gap-1">
          <ChoiceList
            label="Year"
            chosen={year}
            choices={Array.from({ length: 111 }, (_, index) => thisYear - 100 + index)}
            nameOf={String}
            onChoose={(next) => setFocused(addMonths(focused, (next - year) * 12))}
          />
          <ChoiceList
            label="Month"
            chosen={month}
            choices={MONTHS.map((_, index) => index + 1)}
            nameOf={(choice) => MONTHS[choice - 1]}
            onChoose={(next) => {
              setFocused(addMonths(focused, next - month))
              setChoosing(false)
            }}
          />
        </div>
      ) : (
        <div
          ref={grid}
          role="grid"
          aria-label={`${MONTHS[month - 1]} ${year}`}
          onKeyDown={(event) => {
            const next = dayForKey(focused, event.key, event.shiftKey)
            if (!next) return
            event.preventDefault()
            moved.current = true
            setFocused(next)
          }}
        >
          <div role="row" className="grid grid-cols-7 text-center text-xs leading-7 text-ink-gray-4">
            {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((name, index) => (
              <span key={index} role="columnheader">
                {name}
              </span>
            ))}
          </div>
          {[0, 1, 2, 3, 4, 5].map((week) => (
            <div key={week} role="row" className="grid grid-cols-7 justify-items-center">
              {days.slice(week * 7, week * 7 + 7).map((day) => {
                const end = range ? range.includes(day) : day === selected
                const within = Boolean(range?.[1]) && day > range![0] && day < range![1]
                return (
                  <button
                    key={day}
                    type="button"
                    role="gridcell"
                    tabIndex={day === focused ? 0 : -1}
                    aria-label={day === now ? `${day} (Today)` : day}
                    aria-selected={end || within}
                    data-value={day}
                    className={cn(
                      'grid h-7 w-7 place-items-center rounded text-sm text-ink-gray-8 hover:bg-surface-gray-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-ink-gray-4',
                      day.slice(0, 7) !== focused.slice(0, 7) && 'text-ink-gray-3',
                      day === now && 'font-bold',
                      within && 'bg-surface-gray-2',
                      end && 'bg-ink-gray-9 text-white hover:bg-ink-gray-7',
                    )}
                    onClick={() => onSelect(day)}
                  >
                    {Number(day.slice(8))}
                  </button>
                )
              })}
            </div>
          ))}
        </div>
      )}
      {onClear ? (
        <div className="flex justify-end pt-1">
          <button type="button" className={small} data-testid="calendar-clear" onClick={onClear}>
            Clear
          </button>
        </div>
      ) : null}
    </div>
  )
}

function ChoiceList({
  label,
  chosen,
  choices,
  nameOf,
  onChoose,
}: {
  label: string
  chosen: number
  choices: number[]
  nameOf: (choice: number) => string
  onChoose: (choice: number) => void
}) {
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    list.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'center' })
  }, [])
  return (
    <div ref={list} role="group" aria-label={label} className="flex-1 overflow-y-auto">
      {choices.map((choice) => (
        <button
          key={choice}
          type="button"
          aria-pressed={choice === chosen}
          className={cn(small, 'block w-full text-left', choice === chosen && 'bg-surface-gray-3 font-medium')}
          onClick={() => onChoose(choice)}
        >
          {nameOf(choice)}
        </button>
      ))}
    </div>
  )
}

/**
 * The value a control works from: the last one it committed until the caller's changes. A save
 * takes a moment, and a time picked after a day must not go back to the day before it.
 */
function useCurrent<T>(value: T): [T, (value: T) => void] {
  const [current, setCurrent] = useState(value)
  useEffect(() => setCurrent(value), [value])
  return [current, setCurrent]
}

export function DatePicker({
  value,
  onCommit,
  ...box
}: BoxProps & {
  /** `YYYY-MM-DD`, or nothing. */
  value: unknown
  onCommit: (value: string | null) => void
}) {
  const settings = useDateSettings()
  // A Date field answered with a time in it is still that day.
  const day = String(value ?? '').slice(0, 10)
  const [current, setCurrent] = useCurrent(day)
  const [open, setOpen] = useState(false)
  const commit = (next: string | null | undefined) => {
    if (next === undefined || next === current) return
    setCurrent(next ?? '')
    onCommit(next)
  }
  return (
    <PickerBox
      placeholder="Select date"
      {...box}
      text={formatField('Date', current, settings)}
      onText={(typed) => commit(commitDate(typed, current, settings))}
      open={open}
      onOpenChange={setOpen}
    >
      {({ close, focusKey }) => {
        const pick = (next: string | null) => {
          commit(next)
          close()
        }
        return (
          <Calendar
            selected={storedDay(current)}
            focusKey={focusKey}
            onSelect={pick}
            onToday={() => pick(today(settings))}
            onClear={current ? () => pick(null) : undefined}
          />
        )
      }}
    </PickerBox>
  )
}

export function DateTimePicker({
  value,
  onCommit,
  wire = 'utc',
  ...box
}: BoxProps & {
  value: unknown
  onCommit: (value: string | null) => void
  wire?: DatetimeWire
}) {
  const settings = useDateSettings()
  const [current, setCurrent] = useCurrent(value)
  const [open, setOpen] = useState(false)
  // A time chosen before there is a day to put it on.
  const [waiting, setWaiting] = useState<Clock | null>(null)
  const instant = readInstant(current, settings)
  const wall = instant === null ? null : wallOf(instant, settings.zone)
  const clock = wall ?? waiting

  const commit = (next: string | null | undefined) => {
    if (next === undefined) return
    setWaiting(null)
    setCurrent(next)
    onCommit(next)
  }
  return (
    <PickerBox
      placeholder="Select date & time"
      {...box}
      text={formatField('Datetime', current, settings)}
      onText={(typed) => commit(commitDateTime(typed, current, settings, wire))}
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) setWaiting(null)
      }}
    >
      {({ close, focusKey }) => (
        <>
          <Calendar
            selected={wall ? isoDay(wall) : ''}
            todayLabel="Now"
            focusKey={focusKey}
            onSelect={(day) =>
              commit(
                !wall && waiting
                  ? commitWall(wallAt(day, waiting), current, settings, wire)
                  : pickDay(day, current, settings, wire),
              )
            }
            onToday={() => {
              commit(commitWall(wallOf(Date.now(), settings.zone), current, settings, wire))
              close()
            }}
            onClear={
              current
                ? () => {
                    commit(null)
                    close()
                  }
                : undefined
            }
          />
          <div className="p-2 pt-0">
            <TimePicker
              ariaLabel="Time"
              testId="calendar-time"
              value={clock ? formatWall(wallAt('2000-01-01', clock), 'HH:mm:ss') : ''}
              onCommit={(next) => {
                const picked = (next && parseTime(next)) || { hour: 0, minute: 0, second: 0 }
                if (wall) commit(pickTime(picked, current, settings, wire))
                else setWaiting(picked)
              }}
            />
          </div>
        </>
      )}
    </PickerBox>
  )
}

export function TimePicker({
  value,
  onCommit,
  ...box
}: BoxProps & {
  /** `HH:mm:ss`, or nothing. */
  value: unknown
  onCommit: (value: string | null) => void
}) {
  const settings = useDateSettings()
  const [current, setCurrent] = useCurrent(value)
  const [open, setOpen] = useState(false)
  /** The row the arrow keys are on; -1 before they are used. */
  const [active, setActive] = useState(-1)
  const text = formatField('Time', current, settings)
  const clock = parseTime(String(current ?? ''))

  const commit = (next: string | null | undefined) => {
    if (next === undefined) return
    setCurrent(next)
    onCommit(next)
  }
  const pick = (index: number) => {
    commit(commitTime(TIME_OPTIONS[index], current, settings))
    setOpen(false)
    setActive(-1)
  }
  return (
    <PickerBox
      placeholder="Select time"
      {...box}
      popup="listbox"
      panelClassName="w-32"
      text={text}
      onText={(typed) => commit(commitTime(typed, current, settings))}
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        setActive(-1)
      }}
      onKey={(event) => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          setOpen(true)
          const from = active >= 0 ? active : clock ? timeOptionAt(clock) : -1
          const step = event.key === 'ArrowDown' ? 1 : -1
          setActive(from < 0 ? 0 : Math.min(TIME_OPTIONS.length - 1, Math.max(0, from + step)))
          return true
        }
        if (event.key === 'Enter' && active >= 0) {
          pick(active)
          return true
        }
        if (event.key.length === 1) setActive(-1)
        return false
      }}
    >
      {() => (
        <TimeList
          at={active >= 0 ? active : clock ? timeOptionAt(clock) : 36}
          active={active}
          labels={TIME_OPTIONS.map((option) => formatField('Time', option, settings))}
          chosen={text}
          onPick={pick}
        />
      )}
    </PickerBox>
  )
}

function TimeList({
  at,
  active,
  labels,
  chosen,
  onPick,
}: {
  /** The row kept in sight. */
  at: number
  active: number
  labels: string[]
  chosen: string
  onPick: (index: number) => void
}) {
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    list.current?.children[at]?.scrollIntoView({ block: 'nearest' })
  }, [at])
  return (
    <div ref={list} role="listbox" aria-label="Time" className="max-h-48 overflow-y-auto p-1" data-testid="time-options">
      {labels.map((label, index) => (
        <button
          key={label}
          type="button"
          role="option"
          tabIndex={-1}
          aria-selected={label === chosen}
          data-value={TIME_OPTIONS[index]}
          className={cn(
            small,
            'block w-full text-left',
            label === chosen && 'font-medium',
            index === active && 'bg-surface-gray-3',
          )}
          onClick={() => onPick(index)}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

/** Two dates: the first click is one end, the second the other, in either order. */
export function DateRangePicker({
  value,
  onCommit,
  startOpen = false,
  onDismiss,
  ...box
}: BoxProps & {
  /** The two ends, `''` for one not set. */
  value: readonly [string, string]
  onCommit: (value: [string, string] | null) => void
  startOpen?: boolean
  /** The calendar closed while no range is set. */
  onDismiss?: () => void
}) {
  const settings = useDateSettings()
  const [current, setCurrent] = useState(value)
  const [from, to] = value
  useEffect(() => setCurrent([from, to]), [from, to])
  const [open, setOpen] = useState(startOpen)
  /** The first end, while the second is still to be clicked. */
  const [start, setStart] = useState('')
  // A ref: the range picked and the calendar closing come in one event.
  const isSet = useRef(false)
  isSet.current = Boolean(current[0])

  const commit = (next: [string, string] | null | undefined) => {
    if (next === undefined) return
    isSet.current = next !== null
    setCurrent(next ?? ['', ''])
    onCommit(next)
  }
  return (
    <PickerBox
      placeholder="Select range"
      {...box}
      text={formatRangeText(current, settings)}
      onText={(typed) => commit(commitRange(typed, current, settings))}
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) return
        setStart('')
        if (!isSet.current) onDismiss?.()
      }}
    >
      {({ close, focusKey }) => {
        const pick = (day: string) => {
          if (!start) return setStart(day)
          commit(day < start ? [day, start] : [start, day])
          close()
        }
        return (
          <Calendar
            selected={start || storedDay(current[0])}
            range={start ? [start, ''] : current}
            focusKey={focusKey}
            onSelect={pick}
            onToday={() => pick(today(settings))}
            onClear={
              current[0]
                ? () => {
                    commit(null)
                    close()
                  }
                : undefined
            }
          />
        )
      }}
    </PickerBox>
  )
}
