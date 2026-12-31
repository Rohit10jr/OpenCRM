import { useCallback, useId, useRef, useState } from 'react'
import { useBlocker } from '@tanstack/react-router'
import { Copy, MoreHorizontal, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input, Label } from '@/components/ui/input'
import { Dialog, DialogContent } from '@/components/ui/primitives'
import { durationCommit, formatDuration } from '@/record/duration'
import { cn } from '@/lib/utils'
import { useUnsavedEdits } from './unsavedEdits'

/**
 * The pieces the assignment rule and SLA policy screens share: a row's "..." menu, the
 * duplicate dialog, the long-form duration box, the conditions drawn read-only, and the
 * Unsaved Changes guard.
 */

/** A row's "..." menu: Duplicate, and Delete with "Confirm Delete" in its place (`ConfirmDelete`). */
export function RowMenu({ name, onDuplicate, onDelete }: { name: string; onDuplicate: () => void; onDelete: () => void }) {
  const [confirming, setConfirming] = useState(false)
  return (
    <DropdownMenu onOpenChange={(open) => !open && setConfirming(false)}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={`More for ${name}`}>
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={onDuplicate}>
          <Copy className="h-4 w-4 text-ink-gray-6" />
          Duplicate
        </DropdownMenuItem>
        <ConfirmDeleteItem confirming={confirming} onConfirming={() => setConfirming(true)} onDelete={onDelete} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** `ConfirmDelete`'s two menu rows: Delete, then Confirm Delete in its place. */
export function ConfirmDeleteItem({
  confirming,
  onConfirming,
  onDelete,
}: {
  confirming: boolean
  onConfirming: () => void
  onDelete: () => void
}) {
  return confirming ? (
    <DropdownMenuItem className="text-red-600 focus:text-red-700" onSelect={onDelete}>
      <Trash2 className="h-4 w-4" />
      Confirm Delete
    </DropdownMenuItem>
  ) : (
    <DropdownMenuItem
      onSelect={(event) => {
        // Keeps the menu open so the confirm row can replace this one.
        event.preventDefault()
        onConfirming()
      }}
    >
      <Trash2 className="h-4 w-4 text-ink-gray-6" />
      Delete
    </DropdownMenuItem>
  )
}

/** The Duplicate dialog of both lists: one name, Close and Duplicate. */
export function NameDialog({
  open,
  title,
  label,
  value,
  maxLength,
  pending,
  testId,
  onChange,
  onClose,
  onSubmit,
}: {
  open: boolean
  title: string
  label: string
  value: string
  maxLength?: number
  pending: boolean
  testId: string
  onChange: (value: string) => void
  onClose: () => void
  onSubmit: () => void
}) {
  const id = useId()
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent title={title} data-testid={testId} aria-describedby={undefined}>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={id}>{label}</Label>
          <Input id={id} value={value} maxLength={maxLength} onChange={(event) => onChange(event.target.value)} />
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="subtle" onClick={onClose}>
            Close
          </Button>
          <Button variant="solid" loading={pending} onClick={onSubmit}>
            Duplicate
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/**
 * `DurationInput.vue` with `long-form`: the seconds shown as `1 hour 30 minutes`, typed in any of
 * its forms, committed on leaving the box or Enter, Escape puts the shown text back. An empty box
 * commits null; text that is not a duration is not committed and says so under the box.
 */
export function DurationField({
  value,
  onChange,
  label,
  className,
}: {
  value: number | null
  onChange: (seconds: number | null) => void
  label: string
  className?: string
}) {
  const shown = formatDuration(value, true)
  const [editing, setEditing] = useState<string | null>(null)
  const [problem, setProblem] = useState('')
  const skipBlur = useRef(false)
  const commit = (text: string) => {
    const { problem: message, seconds } = durationCommit(text, true)
    setProblem(message)
    setEditing(null)
    if (seconds !== undefined) onChange(seconds)
  }
  return (
    <div className={className}>
      <Input
        aria-label={label}
        placeholder="1h 30m 45s"
        value={editing ?? shown}
        onFocus={(event) => {
          setEditing(shown)
          setProblem('')
          event.currentTarget.select()
        }}
        onChange={(event) => {
          setEditing(event.target.value)
          setProblem('')
        }}
        onBlur={() => {
          if (skipBlur.current) {
            skipBlur.current = false
            return
          }
          if (editing !== null) commit(editing)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            skipBlur.current = true
            commit(editing ?? shown)
            event.currentTarget.blur()
          } else if (event.key === 'Escape') {
            event.stopPropagation()
            skipBlur.current = true
            setEditing(null)
            setProblem('')
            event.currentTarget.blur()
          }
        }}
      />
      {problem ? <p className="mt-1.5 text-xs text-red-600">{problem}</p> : null}
    </div>
  )
}

/**
 * A rule's or policy's stored condition, read-only: the condition builder is not built (PLAN
 * §5), so the expression is shown as Vue's "Old Condition" block shows one and never sent.
 */
export function ConditionsReadOnly({ condition, testId }: { condition: string; testId: string }) {
  return (
    <div data-testid={testId} className="flex flex-col gap-2 rounded-lg border border-outline-gray-2 p-3">
      {condition ? (
        <code className="whitespace-pre-wrap break-words text-[13px] leading-5 text-ink-gray-6">{condition}</code>
      ) : (
        <span className="text-[13px] text-ink-gray-5">No conditions.</span>
      )}
      <span className="text-[13px] text-ink-gray-5">Conditions are edited in the Vue app for now.</span>
    </div>
  )
}

/**
 * Vue's Unsaved Changes question on leaving a form with changes: the form's own back button
 * (`leave`), any other way out of the page through the app, and closing or reloading the tab
 * (the browser's own question, `useUnsavedChangesWarning`). `bypass` leaves without asking
 * (Invite Agent's dialog has already said the changes will be lost).
 */
export function useLeaveGuard(dirty: boolean, actions: 'go-back' | 'confirm') {
  useUnsavedEdits(dirty)
  const skip = useRef(false)
  const shouldBlockFn = useCallback(() => !skip.current, [])
  const blocker = useBlocker({ shouldBlockFn, enableBeforeUnload: dirty, disabled: !dirty, withResolver: true })
  const [pendingBack, setPendingBack] = useState<(() => void) | null>(null)
  const open = blocker.status === 'blocked' || pendingBack !== null

  const stay = () => {
    if (blocker.status === 'blocked') blocker.reset()
    setPendingBack(null)
  }
  const go = () => {
    if (blocker.status === 'blocked') {
      blocker.proceed()
      return
    }
    const back = pendingBack
    setPendingBack(null)
    back?.()
  }

  const dialog = (
    <Dialog open={open} onOpenChange={(next) => !next && stay()}>
      <DialogContent title="Unsaved Changes" data-testid="unsaved-changes" aria-describedby={undefined}>
        <p className="text-sm text-ink-gray-7">Are you sure you want to go back? Unsaved changes will be lost.</p>
        <div className={cn('mt-5 flex gap-2', actions === 'confirm' ? 'flex-row-reverse' : 'justify-end')}>
          {actions === 'confirm' ? (
            <>
              <Button variant="solid" onClick={go}>
                Confirm
              </Button>
              <Button variant="outline" onClick={stay}>
                Cancel
              </Button>
            </>
          ) : (
            <Button variant="solid" onClick={go}>
              Go Back
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )

  return {
    leave: (back: () => void) => (dirty ? setPendingBack(() => back) : back()),
    bypass: (fn: () => void) => {
      skip.current = true
      fn()
    },
    dialog,
  }
}
