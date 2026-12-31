import { useEffect, useId, useRef, useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Calendar, ChevronDown, ChevronLeft, ChevronUp, Loader2, MoreHorizontal, Pencil, Plus, Search, ShieldCheck, X } from 'lucide-react'
import { toast } from 'sonner'
import { call, errorMessages } from '@/api/client'
import { keys } from '@/api/queryKeys'
import { createDoc, deleteDoc, getDoc, getList, updateDoc } from '@/api/resource'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { DatePicker } from '@/components/ui/datePickers'
import { ErrorMessage, Input, Label } from '@/components/ui/input'
import {
  Badge,
  Checkbox,
  Dialog,
  DialogContent,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Switch,
} from '@/components/ui/primitives'
import { formatField } from '@/lib/dates'
import { useDateSettings } from '@/lib/useDateSettings'
import { showRefusal } from '@/permissions/showRefusal'
import { SettingSelect } from './SettingRow'
import { SettingsEmptyState } from './SettingsEmptyState'
import { SettingsPage } from './SettingsLayout'
import { APPLY_ON_OPTIONS } from './assignmentRules'
import { ConditionsReadOnly, ConfirmDeleteItem, DurationField, NameDialog, RowMenu, useLeaveGuard } from './rulesUi'
import {
  NO_SLA_ERRORS,
  NO_WORKDAY_ERRORS,
  SLA_DOCTYPE,
  SLA_INVALID_TOAST,
  SLA_LIST_FIELDS,
  SLA_PAGE_LENGTH,
  SLA_SEARCH_THRESHOLD,
  WORKDAY_OPTIONS,
  addPriority,
  addWorkDay,
  conditionJsonReads,
  duplicateSla,
  formatClock,
  planSlaUpdate,
  priorityModalProblem,
  savePriority,
  setDefaultPriority,
  slaDirty,
  slaFormFrom,
  toHHMMSS,
  validateSla,
  validateSlaField,
  validateWorkDay,
  workDayChoices,
  workDayFieldError,
  workDayRangeErrors,
  type Priority,
  type SlaDoc,
  type SlaErrors,
  type SlaForm,
  type SlaRow,
  type WorkDay,
  type WorkDayErrors,
} from './slaPolicies'

const firstMessage = (error: unknown, fallback: string) => errorMessages(error)[0] || fallback

/**
 * `SlaConfig.vue`: the list (`SlaPolicyList.vue`) and one policy (`SlaPolicyView.vue`) as steps of
 * one page. Managers only, as `Settings.vue` shows it and the backend allows.
 *
 * There is no New: a policy's conditions need the condition builder, which is not built (PLAN
 * §5). React edits existing policies' other fields and shows their conditions read-only; the
 * holiday list is chosen from existing lists only (Vue's create and edit links open Frappe Desk,
 * which this stack has not). VUE_DIVERGENCES has each.
 */
export function SlaSettingsPage() {
  const [open, setOpen] = useState<string | null>(null)
  if (open) return <SlaView key={open} name={open} onBack={() => setOpen(null)} onRenamed={setOpen} />
  return <SlaList onOpen={setOpen} />
}

function useInvalidateSla() {
  const queryClient = useQueryClient()
  // The lists only: a policy being renamed is still mounted under its old name, which would 404.
  return () => queryClient.invalidateQueries({ queryKey: ['doc', SLA_DOCTYPE, 'list'] })
}

function SlaList({ onOpen }: { onOpen: (name: string) => void }) {
  const invalidate = useInvalidateSla()
  const [typed, setTyped] = useState('')
  const [search, setSearch] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setSearch(typed), 300)
    return () => clearTimeout(timer)
  }, [typed])
  const params = {
    fields: SLA_LIST_FIELDS,
    filters: search ? { name: ['like', `%${search}%`] } : {},
    order_by: 'modified desc',
    limit_page_length: SLA_PAGE_LENGTH,
  }
  const policies = useQuery({
    queryKey: keys.doc.list(SLA_DOCTYPE, params),
    queryFn: () => getList<SlaRow>(SLA_DOCTYPE, params),
    placeholderData: keepPreviousData,
  })
  const rows = policies.data ?? []
  const [duplicating, setDuplicating] = useState<{ from: string; name: string } | null>(null)

  const [enabledOverride, setEnabledOverride] = useState<Record<string, boolean>>({})
  useEffect(() => setEnabledOverride({}), [policies.data])
  const toggle = useMutation({
    mutationFn: ({ name, enabled }: { name: string; enabled: boolean }) => updateDoc(SLA_DOCTYPE, name, { enabled: enabled ? 1 : 0 }),
    onMutate: ({ name, enabled }) => setEnabledOverride((current) => ({ ...current, [name]: enabled })),
    onSuccess: () => {
      toast.success('SLA policy status updated')
      void invalidate()
    },
    onError: (error, { name }) => {
      showRefusal(error, 'Something went wrong, try again later')
      setEnabledOverride((current) => {
        const next = { ...current }
        delete next[name]
        return next
      })
    },
  })

  const duplicate = useMutation({
    mutationFn: async ({ from, name }: { from: string; name: string }) => {
      const doc = await getDoc<SlaDoc>(SLA_DOCTYPE, from)
      return createDoc<SlaDoc>(SLA_DOCTYPE, duplicateSla(doc, name))
    },
    onSuccess: (copy) => {
      toast.success('SLA policy duplicated')
      setDuplicating(null)
      void invalidate()
      onOpen(copy.name)
    },
    onError: (error) => showRefusal(error, 'Some error occurred while creating SLA policy'),
  })

  const remove = useMutation({
    mutationFn: (name: string) => deleteDoc(SLA_DOCTYPE, name),
    onSuccess: () => {
      toast.success('SLA policy deleted')
      void invalidate()
    },
    onError: (error) => showRefusal(error, 'Something went wrong, try again later'),
  })

  return (
    <SettingsPage title="SLA Policies" description="Manage your service level agreement policies">
      <div data-testid="sla-policies">
        {rows.length > SLA_SEARCH_THRESHOLD || typed ? (
          <div className="relative mx-2 mb-4">
            <Search className="pointer-events-none absolute left-2 top-1.5 h-4 w-4 text-ink-gray-6" />
            <Input aria-label="Search" className="pl-8 pr-8" placeholder="Search" value={typed} onChange={(event) => setTyped(event.target.value)} />
            {typed ? (
              <Button variant="ghost" size="icon" aria-label="Clear search" className="absolute right-1 top-0.5" onClick={() => setTyped('')}>
                <X className="h-4 w-4" />
              </Button>
            ) : null}
          </div>
        ) : null}
        {policies.isPending ? (
          <div className="mt-12 flex justify-center">
            <Loader2 className="h-4 w-4 animate-spin text-ink-gray-5" />
          </div>
        ) : policies.isError ? (
          <ErrorMessage message={firstMessage(policies.error, 'Could not read SLA policies')} />
        ) : !rows.length ? (
          <SettingsEmptyState name="SLA Policies" description="Add one to get started." icon={ShieldCheck} testId="sla-policies-empty" />
        ) : (
          <div>
            <div className="grid grid-cols-7 items-center gap-3 px-2 text-[13px] text-ink-gray-5">
              <div className="col-span-5">Policy Name</div>
              <div className="col-span-1">Apply On</div>
              <div className="col-span-1">Enabled</div>
            </div>
            <hr className="mx-2 mt-2 border-outline-gray-2" />
            <ul className="divide-y divide-outline-gray-1">
              {rows.map((row) => {
                const enabled = enabledOverride[row.name] ?? Boolean(row.enabled)
                return (
                  <li key={row.name} data-sla={row.name} className="grid grid-cols-7 items-center gap-4 rounded hover:bg-surface-gray-1">
                    <button type="button" className="col-span-5 flex h-14 min-w-0 items-center gap-2 pl-2 text-left" onClick={() => onOpen(row.name)}>
                      <span className="truncate text-sm font-medium text-ink-gray-7">{row.name}</span>
                      {row.default ? <Badge label="Default" theme="gray" /> : null}
                    </button>
                    <div className="col-span-1 text-[13px] text-ink-gray-8">{row.apply_on === 'CRM Lead' ? 'Lead' : 'Deal'}</div>
                    <div className="col-span-1 flex items-center justify-between pr-2">
                      <Switch
                        aria-label={`Enabled: ${row.name}`}
                        checked={enabled}
                        onCheckedChange={() => {
                          if (row.default) {
                            toast.error('An SLA set as default cannot be disabled')
                            return
                          }
                          toggle.mutate({ name: row.name, enabled: !row.enabled })
                        }}
                      />
                      <RowMenu
                        name={row.name}
                        onDuplicate={() => setDuplicating({ from: row.name, name: `${row.name} (Copy)` })}
                        onDelete={() => remove.mutate(row.name)}
                      />
                    </div>
                  </li>
                )
              })}
            </ul>
          </div>
        )}
      </div>
      <NameDialog
        open={duplicating !== null}
        title="Duplicate SLA Policy"
        label="New SLA Policy Name"
        maxLength={100}
        value={duplicating?.name ?? ''}
        pending={duplicate.isPending}
        testId="duplicate-sla"
        onChange={(name) => setDuplicating((current) => (current ? { ...current, name } : current))}
        onClose={() => setDuplicating(null)}
        onSubmit={() => duplicating && duplicate.mutate(duplicating)}
      />
    </SettingsPage>
  )
}

function SlaView({ name, onBack, onRenamed }: { name: string; onBack: () => void; onRenamed: (name: string) => void }) {
  const queryClient = useQueryClient()
  const invalidate = useInvalidateSla()
  const queryKey = keys.doc.one(SLA_DOCTYPE, name)
  const policy = useQuery({
    queryKey,
    queryFn: () => getDoc<SlaDoc>(SLA_DOCTYPE, name),
    staleTime: 0,
    retry: false,
  })
  const [form, setForm] = useState<SlaForm | null>(null)
  const [errors, setErrors] = useState<SlaErrors>(NO_SLA_ERRORS)
  const [saving, setSaving] = useState(false)
  const dates = useDateSettings()
  const warned = useRef(false)
  useEffect(() => {
    if (!policy.data) return
    setForm(slaFormFrom(policy.data))
    setErrors(NO_SLA_ERRORS)
    if (!warned.current && !conditionJsonReads(policy.data.condition_json)) {
      warned.current = true
      toast.error('Assignment conditions are invalid or corrupt, recreate the conditions.')
    }
  }, [policy.data])

  const dirty = Boolean(policy.data && form && slaDirty(policy.data, form))
  const guard = useLeaveGuard(dirty, 'confirm')
  const change = (changes: Partial<SlaForm>) => setForm((current) => (current ? { ...current, ...changes } : current))

  // `watchDebounced` on the priorities: their sentence follows each change. Each of Vue's
  // one-field checks clears the others' sentences first (`validateSlaData(key)`), as here.
  const prioritiesText = form ? JSON.stringify(form.priorities) : ''
  const loadedPriorities = policy.data ? JSON.stringify(slaFormFrom(policy.data).priorities) : ''
  useEffect(() => {
    if (!form || prioritiesText === loadedPriorities) return
    const timer = setTimeout(() => setErrors({ ...NO_SLA_ERRORS, priorities: validateSlaField(form, 'priorities') }), 300)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prioritiesText])

  const statuses = useQuery({
    queryKey: keys.doc.list('CRM Communication Status', { fields: ['name'] }),
    queryFn: () => getList<{ name: string }>('CRM Communication Status', { fields: ['name'] }),
  })
  const priorityOptions = (statuses.data ?? []).map((row) => row.name)

  async function save() {
    if (!policy.data || !form) return
    const found = validateSla(form)
    setErrors(found)
    if (Object.values(found).some(Boolean)) {
      toast.error(SLA_INVALID_TOAST)
      return
    }
    const plan = planSlaUpdate(policy.data, form)
    setSaving(true)
    try {
      if (plan.values) {
        try {
          await updateDoc(SLA_DOCTYPE, name, plan.values)
        } catch (error) {
          showRefusal(error, 'Some error occurred while updating SLA policy')
          return
        }
      }
      if (plan.rename) {
        try {
          const renamed = await call<string>('frappe.client.rename_doc', { doctype: SLA_DOCTYPE, old_name: name, new_name: plan.rename })
          toast.success('SLA policy updated')
          void invalidate()
          queryClient.removeQueries({ queryKey, exact: true })
          onRenamed(renamed || plan.rename)
        } catch (error) {
          showRefusal(error, 'Some error occurred while renaming SLA policy')
          await queryClient.invalidateQueries({ queryKey })
        }
        return
      }
      await queryClient.invalidateQueries({ queryKey })
      void invalidate()
      toast.success('SLA policy updated')
    } finally {
      setSaving(false)
    }
  }

  const back = (
    <div className="flex min-w-0 items-center gap-2">
      <button
        type="button"
        data-testid="sla-back"
        className="-ml-1 flex min-w-0 items-center gap-1 text-lg font-semibold leading-5 text-ink-gray-7 hover:opacity-70"
        onClick={() => guard.leave(onBack)}
      >
        <ChevronLeft className="h-5 w-5 shrink-0" />
        <span className="truncate">{form?.sla_name || name}</span>
      </button>
      {dirty ? <Badge label="Not Saved" theme="amber" /> : null}
    </div>
  )

  if (policy.isError) {
    return (
      <SettingsPage title={back} className="px-4 md:px-8">
        <ErrorMessage message={firstMessage(policy.error, 'Could not read the SLA policy')} />
      </SettingsPage>
    )
  }
  if (!policy.data || !form) {
    return (
      <div className="flex h-full items-center justify-center p-12">
        <Loader2 className="h-4 w-4 animate-spin text-ink-gray-5" />
      </div>
    )
  }

  return (
    <SettingsPage
      className="px-4 md:px-8"
      title={back}
      actions={
        <div className="flex items-center gap-4" data-testid="sla-actions">
          <label className="flex h-7 items-center gap-2">
            <Switch
              aria-label="Enabled"
              checked={form.enabled}
              onCheckedChange={() => {
                if (form.default) {
                  toast.error('An SLA set as default cannot be disabled')
                  return
                }
                change({ enabled: !form.enabled })
              }}
            />
            <span className="text-[13px] font-medium text-ink-gray-7">Enabled</span>
          </label>
          <Button variant="solid" disabled={!dirty} loading={saving} onClick={() => void save()}>
            Save
          </Button>
        </div>
      }
    >
      <div data-testid="sla-policy" className="flex flex-col">
        <SlaFields form={form} errors={errors} change={change} setErrors={setErrors} />

        <hr className="my-8 border-outline-gray-2" />
        <div className="flex flex-col gap-1">
          <span className="text-[16px] font-semibold text-ink-gray-8">Assignment conditions</span>
          <span className="text-[13px] text-ink-gray-6">Choose which leads/deals are affected by this policy.</span>
        </div>
        <div className="mt-3 flex flex-col gap-5">
          <label className="flex items-center gap-2 text-sm font-medium text-ink-gray-6">
            <Checkbox
              aria-label="Set as default SLA"
              checked={form.default}
              onCheckedChange={() => change(form.default ? { default: false } : { default: true, enabled: true })}
            />
            Set as default SLA
          </label>
          <ConditionsReadOnly condition={policy.data.condition} testId="sla-condition" />
        </div>

        <hr className="my-8 border-outline-gray-2" />
        <div className="flex flex-col gap-1">
          <span className="text-[16px] font-semibold text-ink-gray-8">Valid From</span>
          <span className="text-[13px] text-ink-gray-6">Choose how long this SLA policy will be active.</span>
        </div>
        <div className="mt-3.5 flex flex-col gap-5 md:flex-row">
          {(['start_date', 'end_date'] as const).map((field) => (
            <div key={field} className="flex w-full flex-col gap-1.5">
              <Label htmlFor={`sla-${field}`}>{field === 'start_date' ? 'Start Date' : 'End Date'}</Label>
              <DatePicker
                id={`sla-${field}`}
                icon={<Calendar className="h-4 w-4 text-ink-gray-5" />}
                placeholder={formatField('Date', field === 'start_date' ? '2025-01-11' : '2025-12-25', dates)}
                value={form[field]}
                onCommit={(value) => {
                  const next = { ...form, [field]: value ?? '' }
                  change({ [field]: value ?? '' })
                  setErrors({ ...NO_SLA_ERRORS, [field]: validateSlaField(next, field) })
                }}
              />
              <ErrorMessage message={errors[field]} />
            </div>
          ))}
        </div>

        <hr className="my-8 border-outline-gray-2" />
        <div className="flex flex-col gap-1">
          <span className="text-[16px] font-semibold text-ink-gray-8">Response &amp; Follow Up</span>
          <span className="text-[13px] text-ink-gray-6">Add time targets around support milestones like first response</span>
        </div>
        <div className="mt-5">
          <PriorityTable
            rows={form.priorities}
            options={priorityOptions}
            error={errors.priorities}
            onChange={(priorities) => change({ priorities })}
          />
        </div>

        <hr className="my-8 border-outline-gray-2" />
        <WorkSchedule form={form} error={errors.working_hours} change={change} />
      </div>
      {guard.dialog}
    </SettingsPage>
  )
}

function SlaFields({
  form,
  errors,
  change,
  setErrors,
}: {
  form: SlaForm
  errors: SlaErrors
  change: (changes: Partial<SlaForm>) => void
  setErrors: React.Dispatch<React.SetStateAction<SlaErrors>>
}) {
  const id = useId()
  return (
    <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-name`}>
          Name<span className="text-red-600"> *</span>
        </Label>
        <Input
          id={`${id}-name`}
          name="sla_name"
          placeholder="Name"
          maxLength={100}
          value={form.sla_name}
          onChange={(event) => change({ sla_name: event.target.value })}
          onBlur={() => setErrors({ ...NO_SLA_ERRORS, sla_name: validateSlaField(form, 'sla_name') })}
        />
        <ErrorMessage message={errors.sla_name} />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label>
          Apply On<span className="text-red-600"> *</span>
        </Label>
        <SettingSelect label="Apply On" className="w-full" value={form.apply_on} options={APPLY_ON_OPTIONS} onChange={(apply_on) => change({ apply_on })} />
      </div>
      <div className="flex flex-col gap-0.5">
        <label className="flex items-center gap-2 text-sm text-ink-gray-8">
          <Checkbox
            aria-label="Rolling Responses"
            checked={form.rolling_responses}
            onCheckedChange={(checked) => change({ rolling_responses: checked === true })}
          />
          Rolling Responses
        </label>
        <div className="text-[13px] text-ink-gray-5">
          Restart the SLA each time the customer replies (status changes to Open) and fulfill it when marked as Replied
        </div>
      </div>
    </div>
  )
}

function PriorityTable({
  rows,
  options,
  error,
  onChange,
}: {
  rows: Priority[]
  options: string[]
  error: string
  onChange: (rows: Priority[]) => void
}) {
  const [editing, setEditing] = useState<number | null>(null)
  const columns = 'grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,0.8fr)_2rem]'
  return (
    <div data-testid="sla-priorities">
      <div className="rounded-lg border border-outline-gray-2 px-2 text-[13px]">
        {rows.length ? (
          <div className={`grid ${columns} items-center gap-2 p-3 px-4 text-ink-gray-5`}>
            <div className="ml-2 truncate">
              Priority<span className="text-red-500"> *</span>
            </div>
            <div className="ml-2 truncate">
              First Response Time<span className="text-red-500"> *</span>
            </div>
            <div className="truncate">Default Priority</div>
          </div>
        ) : null}
        {rows.map((row, index) => (
          <div key={`${index}-${row.priority}`} data-priority={row.priority} className={`grid ${columns} items-center gap-2 border-t border-outline-gray-1 px-4 py-3.5`}>
            <select
              aria-label={`Priority ${index + 1}`}
              className="h-7 w-full truncate rounded border-0 bg-transparent pl-2 pr-5 text-sm text-ink-gray-8 hover:bg-surface-gray-3 focus:outline-none"
              value={row.priority}
              onChange={(event) => onChange(rows.map((r, i) => (i === index ? { ...r, priority: event.target.value } : r)))}
            >
              {options.includes(row.priority) ? null : <option value={row.priority}>{row.priority}</option>}
              {options.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
            <DurationField
              label={`First Response Time ${index + 1}`}
              className="[&_input]:border-transparent [&_input]:bg-transparent [&_input:hover]:bg-surface-gray-2"
              value={row.first_response_time}
              onChange={(seconds) => onChange(rows.map((r, i) => (i === index ? { ...r, first_response_time: seconds } : r)))}
            />
            <Checkbox
              aria-label={`Default Priority ${index + 1}`}
              checked={row.default_priority}
              onCheckedChange={(checked) => onChange(setDefaultPriority(rows, index, checked === true))}
            />
            <RowActions
              name={row.priority}
              onEdit={() => setEditing(index)}
              onDelete={() => onChange(rows.filter((_, i) => i !== index))}
            />
          </div>
        ))}
        {!rows.length ? <div className="p-4 text-center text-ink-gray-5">No Priorities in the list</div> : null}
      </div>
      {rows.length !== options.length || error ? (
        <div className="mt-2.5 flex items-center justify-between gap-3">
          <div>
            {rows.length !== options.length ? (
              <Button
                variant="subtle"
                onClick={() => {
                  const next = addPriority(rows, options)
                  if (next.problem) toast.error(next.problem)
                  else onChange(next.rows)
                }}
              >
                <Plus className="h-4 w-4" />
                Add Row
              </Button>
            ) : null}
          </div>
          <ErrorMessage message={error} />
        </div>
      ) : null}
      {editing !== null && rows[editing] ? (
        <PriorityModal
          row={rows[editing]}
          options={options}
          onClose={() => setEditing(null)}
          onSave={(edited) => {
            onChange(savePriority(rows, editing, edited))
            setEditing(null)
          }}
          onDelete={() => {
            onChange(rows.filter((_, i) => i !== editing))
            setEditing(null)
          }}
        />
      ) : null}
    </div>
  )
}

/** A table row's "..." menu: Edit, and Delete with "Confirm Delete" in its place. */
function RowActions({ name, onEdit, onDelete }: { name: string; onEdit: () => void; onDelete: () => void }) {
  const [confirming, setConfirming] = useState(false)
  return (
    <div className="flex justify-end">
      <DropdownMenu onOpenChange={(open) => !open && setConfirming(false)}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={`More for ${name}`}>
            <MoreHorizontal className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={onEdit}>
            <Pencil className="h-4 w-4 text-ink-gray-6" />
            Edit
          </DropdownMenuItem>
          <ConfirmDeleteItem confirming={confirming} onConfirming={() => setConfirming(true)} onDelete={onDelete} />
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

/** The modal's Delete: Delete, then Confirm Delete in red. */
function ModalDelete({ onDelete }: { onDelete: () => void }) {
  const [confirming, setConfirming] = useState(false)
  return (
    <Button
      variant="subtle"
      className={confirming ? 'text-red-600' : undefined}
      onClick={() => (confirming ? onDelete() : setConfirming(true))}
    >
      {confirming ? 'Confirm Delete' : 'Delete'}
    </Button>
  )
}

/** `EditResponseResolutionModal.vue`. */
function PriorityModal({
  row,
  options,
  onClose,
  onSave,
  onDelete,
}: {
  row: Priority
  options: string[]
  onClose: () => void
  onSave: (row: Priority) => void
  onDelete: () => void
}) {
  const [draft, setDraft] = useState<Priority>(row)
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent title="Edit Response & Resolution" data-testid="priority-modal" aria-describedby={undefined}>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label>
              Priority<span className="text-red-600"> *</span>
            </Label>
            <SettingSelect
              label="Priority"
              className="w-full"
              placeholder="Select Priority"
              value={draft.priority}
              options={options.map((option) => ({ label: option, value: option }))}
              onChange={(priority) => setDraft({ ...draft, priority })}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label>
              First Response Time<span className="text-red-600"> *</span>
            </Label>
            <DurationField
              label="First Response Time"
              value={draft.first_response_time}
              onChange={(first_response_time) => setDraft({ ...draft, first_response_time })}
            />
          </div>
          <label className="flex items-center gap-2 text-sm text-ink-gray-8">
            <Checkbox
              aria-label="Set Default Priority"
              checked={draft.default_priority}
              onCheckedChange={(checked) => setDraft({ ...draft, default_priority: checked === true })}
            />
            Set Default Priority
          </label>
        </div>
        <div className="mt-5 flex justify-between">
          <ModalDelete onDelete={onDelete} />
          <div className="flex gap-2">
            <Button variant="subtle" onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant="solid"
              onClick={() => {
                const problem = priorityModalProblem(draft)
                if (problem) toast.error(problem)
                else onSave(draft)
              }}
            >
              Save
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function WorkSchedule({ form, error, change }: { form: SlaForm; error: string; change: (changes: Partial<SlaForm>) => void }) {
  const [editing, setEditing] = useState<number | null>(null)
  const rows = form.working_hours
  const columns = 'grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_2rem]'
  return (
    <div data-testid="sla-work-schedule">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <div className="text-[16px] font-semibold text-ink-gray-8">Work Schedule &amp; Holidays</div>
          <div className="max-w-lg text-[13px] text-ink-gray-6">
            Set working days, hours, and holidays by selecting a predefined schedule or creating a new one
          </div>
        </div>
        <HolidayListPicker value={form.holiday_list} onChange={(holiday_list) => change({ holiday_list })} />
      </div>
      <div className="mt-5">
        <div className="rounded-lg border border-outline-gray-2 px-2 text-[13px]">
          {rows.length ? (
            <div className={`grid ${columns} items-center gap-2 p-3 px-4 text-ink-gray-5`}>
              <div className="ml-2 truncate">
                Day<span className="text-red-500"> *</span>
              </div>
              <div className="truncate">
                Start Time<span className="text-red-500"> *</span>
              </div>
              <div className="truncate">
                End Time<span className="text-red-500"> *</span>
              </div>
            </div>
          ) : null}
          {rows.map((row, index) => (
            <div key={`${index}-${row.workday}`} data-workday={row.workday} className={`grid ${columns} items-center gap-2 border-t border-outline-gray-1 px-4 py-3.5`}>
              <select
                aria-label={`Day ${index + 1}`}
                className="h-7 w-full truncate rounded border-0 bg-transparent pl-2 pr-5 text-sm text-ink-gray-8 hover:bg-surface-gray-3 focus:outline-none"
                value={row.workday}
                onChange={(event) =>
                  change({ working_hours: rows.map((r, i) => (i === index ? { ...r, workday: event.target.value } : r)) })
                }
              >
                {WORKDAY_OPTIONS.map((day) => (
                  <option key={day} value={day}>
                    {day}
                  </option>
                ))}
              </select>
              <div className="text-ink-gray-8">{formatClock(row.start_time)}</div>
              <div className="text-ink-gray-8">{formatClock(row.end_time)}</div>
              <RowActions
                name={row.workday}
                onEdit={() => setEditing(index)}
                onDelete={() => change({ working_hours: rows.filter((_, i) => i !== index) })}
              />
            </div>
          ))}
          {!rows.length ? <div className="p-4 text-center text-ink-gray-5">No Workdays in the List</div> : null}
        </div>
        <div className="mt-2.5 flex items-center justify-between gap-3">
          {rows.length < 7 ? (
            <Button variant="subtle" onClick={() => change({ working_hours: addWorkDay(rows) })}>
              <Plus className="h-4 w-4" />
              Add Row
            </Button>
          ) : (
            <span />
          )}
          <ErrorMessage message={error} />
        </div>
      </div>
      {editing !== null && rows[editing] ? (
        <WorkDayModal
          row={rows[editing]}
          rows={rows}
          onClose={() => setEditing(null)}
          onSave={(edited) => {
            change({ working_hours: rows.map((r, i) => (i === editing ? edited : r)) })
            setEditing(null)
          }}
          onDelete={() => {
            change({ working_hours: rows.filter((_, i) => i !== editing) })
            setEditing(null)
          }}
        />
      ) : null}
    </div>
  )
}

/** `WorkDayModal.vue`, opened by a row's Edit. */
function WorkDayModal({
  row,
  rows,
  onClose,
  onSave,
  onDelete,
}: {
  row: WorkDay
  rows: WorkDay[]
  onClose: () => void
  onSave: (row: WorkDay) => void
  onDelete: () => void
}) {
  const id = useId()
  const [draft, setDraft] = useState<WorkDay>({ workday: row.workday, start_time: toHHMMSS(row.start_time), end_time: toHHMMSS(row.end_time) })
  const [errors, setErrors] = useState<WorkDayErrors>(NO_WORKDAY_ERRORS)
  const choices = workDayChoices(rows, row.workday)
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent title="Edit Workday" data-testid="workday-modal" aria-describedby={undefined}>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label>Workday</Label>
            <SettingSelect
              label="Workday"
              className="w-full"
              placeholder="Select Workday"
              value={draft.workday}
              options={choices.map((day) => ({ label: day, value: day }))}
              onChange={(workday) => setDraft({ ...draft, workday })}
            />
            <ErrorMessage message={errors.workday} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-start`}>Start Time</Label>
            <Input
              id={`${id}-start`}
              name="start_time"
              type="time"
              step={1}
              value={draft.start_time}
              onChange={(event) => setDraft({ ...draft, start_time: event.target.value })}
              onBlur={() => setErrors((current) => ({ ...current, start_time: workDayFieldError(draft, 'start_time') }))}
            />
            <ErrorMessage message={errors.start_time} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-end`}>End Time</Label>
            <Input
              id={`${id}-end`}
              name="end_time"
              type="time"
              step={1}
              value={draft.end_time}
              onChange={(event) => setDraft({ ...draft, end_time: event.target.value })}
              onBlur={() => setErrors((current) => workDayRangeErrors(draft, current).errors)}
            />
            <ErrorMessage message={errors.end_time} />
          </div>
        </div>
        <div className="mt-5 flex justify-between">
          <ModalDelete onDelete={onDelete} />
          <div className="flex gap-2">
            <Button variant="subtle" onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant="solid"
              onClick={() => {
                const checked = validateWorkDay(draft)
                setErrors(checked.errors)
                if (!checked.ok) {
                  toast.error('Please fix the errors in the form')
                  return
                }
                onSave({ workday: draft.workday, start_time: toHHMMSS(draft.start_time), end_time: toHHMMSS(draft.end_time) })
              }}
            >
              Save
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** `SlaHolidays.vue`'s picker, over the existing holiday lists; choosing the chosen one clears it. */
function HolidayListPicker({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [open, setOpen] = useState(false)
  const lists = useQuery({
    queryKey: keys.doc.list('CRM Holiday List', { fields: ['name'] }),
    queryFn: () => getList<{ name: string }>('CRM Holiday List', { fields: ['name'] }),
  })
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="subtle" className="text-[13px]" data-testid="holiday-list">
          {value || 'Select Holiday List'}
          {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="min-w-40 p-1" data-testid="holiday-lists">
        <div className="max-h-52 overflow-y-auto">
          {(lists.data ?? []).map((list) => (
            <button
              key={list.name}
              type="button"
              data-holiday-list={list.name}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-sm text-ink-gray-8 hover:bg-surface-gray-3"
              onClick={() => onChange(value === list.name ? '' : list.name)}
            >
              <input type="radio" readOnly tabIndex={-1} checked={value === list.name} className="pointer-events-none" />
              <span className="select-none">{list.name}</span>
            </button>
          ))}
          {lists.isSuccess && !lists.data.length ? (
            <div className="p-2.5 text-center text-[13px] text-ink-gray-5">No holiday list found</div>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  )
}
