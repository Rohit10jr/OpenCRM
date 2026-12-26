import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { MoreHorizontal, X } from 'lucide-react'
import { toast } from 'sonner'
import { call, callGet } from '@/api/client'
import { showRefusal } from '@/permissions/showRefusal'
import type { DocField } from '@/api/types'
import { RichTextEditor } from '@/components/RichText'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { DatePicker } from '@/components/ui/datePickers'
import { Input } from '@/components/ui/input'
import { Avatar, Checkbox, Dialog, DialogContent, Popover, PopoverContent, PopoverTrigger, Tooltip } from '@/components/ui/primitives'
import { useDateSettings } from '@/lib/useDateSettings'
import { LinkCombobox } from '@/record/LinkCombobox'
import {
  BULK_ACTION_LABELS,
  bulkActionsFor,
  bulkEditValue,
  convertOutcomes,
  editableFields,
  failedUpdateMessage,
  selectionText,
  type BulkAction,
} from './bulkActions'
import { BulkDeleteDialog, DeleteLinkedDocDialog } from './DeleteDialogs'
import { FieldPicker } from './FieldPicker'
import { useUsers } from './useLookups'

/**
 * frappe-ui's `ListSelectBanner` as the list views fill it: at the foot of the list while rows
 * are selected, the count, the bulk actions ("…"), Select all and a button that unselects.
 */
export function SelectionBanner({
  count,
  allSelected,
  onSelectAll,
  onUnselectAll,
  children,
}: {
  count: number
  allSelected: boolean
  onSelectAll: () => void
  onUnselectAll: () => void
  /** The banner's `#actions` slot. */
  children?: React.ReactNode
}) {
  if (!count) return null
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-6 z-20 mx-auto w-max text-base">
      <div
        className="pointer-events-auto flex min-w-[596px] items-center gap-3 rounded-xl bg-surface-white px-4 py-2 shadow-2xl ring-1 ring-outline-gray-1"
        data-testid="selection-banner"
      >
        <div className="flex flex-1 justify-between border-r border-outline-gray-2 text-ink-gray-9">
          <div className="flex items-center gap-3">
            <Checkbox checked disabled aria-hidden />
            <div data-testid="selection-count">{selectionText(count)}</div>
          </div>
          <div className="me-3">{children}</div>
        </div>
        <div className="flex items-center gap-1">
          <Button variant="ghost" disabled={allSelected} onClick={onSelectAll}>
            Select all
          </Button>
          <Button variant="ghost" size="icon" aria-label="Unselect all" onClick={onUnselectAll}>
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  )
}

/**
 * `ListBulkActions.vue`: what can be done with the selected rows. Edit, Delete, Assign To and
 * Clear Assignment as the list allows (`bulkActionsFor`), and Convert to Deal on leads. Every
 * user is offered the same; the server decides each record.
 *
 * `onDone` is Vue's `reload`: unselect and reload the list.
 */
export function BulkActions({
  doctype,
  selected,
  onDone,
  onQueuedDelete,
}: {
  doctype: string
  selected: string[]
  onDone: () => void
  /** Follow a queued bulk delete (`useQueuedDelete`). */
  onQueuedDelete: () => () => void
}) {
  const [open, setOpen] = useState<BulkAction | null>(null)
  const actions = bulkActionsFor(doctype)
  if (!actions.length) return null

  const close = () => setOpen(null)
  const done = () => {
    setOpen(null)
    onDone()
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label="Bulk actions">
            <MoreHorizontal className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" data-testid="bulk-actions-menu">
          {actions.map((action) => (
            <DropdownMenuItem key={action} onSelect={() => setOpen(action)}>
              {BULK_ACTION_LABELS[action]}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      {open === 'edit' ? <BulkEditDialog doctype={doctype} selected={selected} onClose={close} onDone={done} /> : null}
      {open === 'assign' ? (
        <BulkAssignDialog doctype={doctype} selected={selected} onClose={close} onDone={done} />
      ) : null}
      {open === 'clear' ? (
        <ClearAssignmentDialog doctype={doctype} selected={selected} onClose={close} onDone={done} />
      ) : null}
      {open === 'convert' ? <ConvertDialog selected={selected} onClose={close} onDone={done} /> : null}
      {open === 'delete' && selected.length === 1 ? (
        <DeleteLinkedDocDialog
          doctype={doctype}
          docname={selected[0]}
          open
          onOpenChange={(next) => !next && close()}
          onDeleted={done}
        />
      ) : null}
      {open === 'delete' && selected.length > 1 ? (
        <BulkDeleteDialog
          doctype={doctype}
          items={selected}
          open
          onOpenChange={(next) => !next && close()}
          onDone={done}
          onQueued={onQueuedDelete}
        />
      ) : null}
    </>
  )
}

const TYPE_NUMBER = ['Float', 'Int', 'Currency', 'Percent']

/**
 * `EditValueModal.vue`: a field (from `get_fields`, less hidden and read-only ones) and a
 * value, set on every selected record by the bulk update (20 or more are queued).
 */
function BulkEditDialog({
  doctype,
  selected,
  onClose,
  onDone,
}: {
  doctype: string
  selected: string[]
  onClose: () => void
  onDone: () => void
}) {
  const fields = useQuery({
    queryKey: ['fields', doctype],
    queryFn: () => callGet<(DocField & { hidden?: number; read_only?: number })[]>('crm.api.doc.get_fields', { doctype }),
    select: (data) =>
      editableFields(data).map((field) => ({ ...field, label: field.label ?? field.fieldname, value: field.fieldname })),
  })
  const [field, setField] = useState<(DocField & { label: string; value: string }) | null>(null)
  const [value, setValue] = useState('')
  const dates = useDateSettings()

  const update = useMutation({
    mutationFn: () =>
      call('frappe.desk.doctype.bulk_update.bulk_update.submit_cancel_or_update_docs', {
        doctype,
        docnames: selected,
        action: 'update',
        data: { [field?.fieldname ?? '']: bulkEditValue(field?.fieldtype ?? '', value, dates) },
      }),
    onSuccess: (answer) => {
      // Records the server would not update come back by name; Vue reads no answer.
      const failed = failedUpdateMessage(answer)
      if (failed) toast.error('Bulk Operation Failed', { description: failed })
      onDone()
    },
    onError: (error) => showRefusal(error),
  })

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent title="Bulk Edit" data-testid="bulk-edit-dialog">
        <div className="mb-4">
          <div className="mb-1.5 text-sm text-ink-gray-5">Field</div>
          <FieldPicker
            options={fields.data ?? []}
            onSelect={(option) => {
              setValue('')
              setField(option)
            }}
            trigger={
              <Button variant="subtle" className="w-full justify-start" data-testid="bulk-edit-field">
                <span className={field ? 'text-ink-gray-8' : 'text-ink-gray-4'}>{field?.label ?? 'Source'}</span>
              </Button>
            }
          />
        </div>
        <div>
          <div className="mb-1.5 text-sm text-ink-gray-5">Value</div>
          <ValueInput key={field?.fieldname ?? ''} field={field} value={value} onChange={setValue} />
        </div>
        <Button
          variant="solid"
          className="mt-6 w-full"
          loading={update.isPending}
          onClick={() => update.mutate()}
        >
          {`Update ${selected.length} Records`}
        </Button>
      </DialogContent>
    </Dialog>
  )
}

/** `getValueComponent`: the value's control by the field's type. */
function ValueInput({
  field,
  value,
  onChange,
}: {
  field: DocField | null
  value: string
  onChange: (value: string) => void
}) {
  const fieldtype = field?.fieldtype ?? ''
  if (fieldtype === 'Select' || fieldtype === 'Check') {
    const options = fieldtype === 'Check' ? ['Yes', 'No'] : String(field?.options ?? '').split('\n')
    return (
      <select
        data-testid="bulk-edit-value"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-8 w-full rounded border border-outline-gray-2 bg-surface-white px-2 text-base text-ink-gray-8"
      >
        <option value="" disabled hidden />
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    )
  }
  if (fieldtype === 'Link') {
    return (
      <div className="rounded border border-outline-gray-2" data-testid="bulk-edit-value">
        <LinkCombobox doctype={String(field?.options ?? '')} value={value} onChange={(next) => onChange(next ?? '')} />
      </div>
    )
  }
  if (TYPE_NUMBER.includes(fieldtype)) {
    return <Input data-testid="bulk-edit-value" type="number" value={value} onChange={(event) => onChange(event.target.value)} />
  }
  if (fieldtype === 'Date' || fieldtype === 'Datetime') {
    return <DatePicker testId="bulk-edit-value" value={value} onCommit={(next) => onChange(next ?? '')} />
  }
  if (fieldtype === 'Text Editor') {
    return <RichTextEditor value={value} onChange={onChange} />
  }
  return (
    <Input
      data-testid="bulk-edit-value"
      placeholder="Contact Us"
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  )
}

/**
 * `AssignmentModal.vue` with `docs`: CRM users to add, then the bulk assign. Vue's starts with
 * whoever was chosen the last time the dialog was used on this list; this starts empty
 * (VUE_DIVERGENCES 39).
 */
function BulkAssignDialog({
  doctype,
  selected,
  onClose,
  onDone,
}: {
  doctype: string
  selected: string[]
  onClose: () => void
  onDone: () => void
}) {
  const { users, getUser } = useUsers()
  const [assignees, setAssignees] = useState<string[]>([])
  const [picking, setPicking] = useState(false)
  const [search, setSearch] = useState('')

  const assign = useMutation({
    mutationFn: (added: string[]) =>
      call('frappe.desk.form.assign_to.add_multiple', {
        doctype,
        name: JSON.stringify(selected),
        assign_to: added,
        bulk_assign: true,
        re_assign: true,
      }),
    onSuccess: onDone,
    // `AssignmentModal.vue` closes as soon as the request is sent, so a refusal leaves the
    // selection as it was and the dialog shut.
    onError: (error) => {
      showRefusal(error)
      onClose()
    },
  })

  const needle = search.trim().toLowerCase()
  const options = users.filter(
    (user) => !needle || `${user.full_name ?? ''} ${user.name}`.toLowerCase().includes(needle),
  )

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent title="Assign To" className="max-w-xl" data-testid="bulk-assign-dialog">
        <Popover
          open={picking}
          onOpenChange={(next) => {
            setPicking(next)
            if (!next) setSearch('')
          }}
        >
          <PopoverTrigger asChild>
            <div
              role="button"
              tabIndex={0}
              data-testid="assignees"
              className="flex min-h-12 w-full cursor-text flex-wrap items-center gap-1.5 rounded-lg bg-surface-gray-2 p-1.5 pb-5"
            >
              {assignees.map((name) => (
                <Tooltip key={name} text={name}>
                  <div
                    className="flex items-center rounded-full border border-outline-gray-1 bg-surface-white p-0.5 text-sm text-ink-gray-6"
                    onClick={(event) => event.stopPropagation()}
                  >
                    <Avatar image={getUser(name).user_image} label={getUser(name).full_name} size="sm" />
                    <div className="ml-1">{getUser(name).full_name}</div>
                    <Button
                      variant="ghost"
                      className="m-1 h-4 w-4 rounded-full p-0"
                      aria-label={`Remove ${name}`}
                      onClick={(event) => {
                        event.stopPropagation()
                        setAssignees(assignees.filter((a) => a !== name))
                      }}
                    >
                      <X className="h-3 w-3 text-ink-gray-6" />
                    </Button>
                  </div>
                </Tooltip>
              ))}
            </div>
          </PopoverTrigger>
          <PopoverContent className="w-72 p-1.5" data-testid="assign-picker">
            <Input autoFocus value={search} placeholder="John Doe" onChange={(event) => setSearch(event.target.value)} />
            <ul className="mt-1.5 max-h-64 overflow-y-auto">
              {options.map((user) => (
                <li key={user.name}>
                  <button
                    type="button"
                    data-user={user.name}
                    onClick={() => {
                      if (!assignees.includes(user.name)) setAssignees([...assignees, user.name])
                      setPicking(false)
                      setSearch('')
                    }}
                    className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-base text-ink-gray-9 hover:bg-surface-gray-2"
                  >
                    <Avatar image={user.user_image} label={user.full_name} size="sm" />
                    <span className="truncate">{user.full_name || user.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          </PopoverContent>
        </Popover>
        <div className="mt-6 flex items-center justify-end gap-2">
          <Button variant="subtle" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="solid"
            loading={assign.isPending}
            onClick={() => (assignees.length ? assign.mutate(assignees) : onClose())}
          >
            Update
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** `clearAssignments`: every assignee of the selected records removed, after a question. */
function ClearAssignmentDialog({
  doctype,
  selected,
  onClose,
  onDone,
}: {
  doctype: string
  selected: string[]
  onClose: () => void
  onDone: () => void
}) {
  const clear = useMutation({
    mutationFn: () =>
      call('frappe.desk.form.assign_to.remove_multiple', {
        doctype,
        names: JSON.stringify(selected),
        ignore_permissions: true,
      }),
    onSuccess: () => {
      toast.success('Assignment Cleared Successfully')
      onDone()
    },
    onError: (error) => showRefusal(error),
  })
  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent title="Clear Assignment" data-testid="clear-assignment-dialog">
        <p className="text-base text-ink-gray-7">
          {`Are you sure you want to clear assignment for ${selected.length} item(s)?`}
        </p>
        <div className="mt-6 flex justify-end">
          <Button variant="danger" className="w-full" loading={clear.isPending} onClick={() => clear.mutate()}>
            Clear Assignment
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** `convertToDeal`: each selected lead converted, one call per lead, after a question. */
function ConvertDialog({
  selected,
  onClose,
  onDone,
}: {
  selected: string[]
  onClose: () => void
  onDone: () => void
}) {
  const [busy, setBusy] = useState(false)
  const convert = async () => {
    setBusy(true)
    const results = await Promise.allSettled(
      selected.map((lead) => call('crm.fcrm.doctype.crm_lead.crm_lead.convert_to_deal', { lead })),
    )
    setBusy(false)
    for (const outcome of convertOutcomes(results)) {
      if (outcome.ok) toast.success(outcome.text)
      else toast.error(outcome.text)
    }
    if (results.some((result) => result.status === 'fulfilled')) onDone()
    else onClose()
  }
  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent title="Convert to Deal" data-testid="convert-dialog">
        <p className="text-base text-ink-gray-7">
          {`Are you sure you want to convert ${selected.length} lead(s) to deal(s)?`}
        </p>
        <div className="mt-6 flex justify-end">
          <Button variant="solid" className="w-full" loading={busy} onClick={() => void convert()}>
            Convert
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
