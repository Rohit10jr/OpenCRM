import { useEffect, useId, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { Check, ChevronDown, ChevronLeft, Loader2, Plus, Settings2, X } from 'lucide-react'
import { toast } from 'sonner'
import { call, callGet, errorMessages } from '@/api/client'
import { keys } from '@/api/queryKeys'
import { deleteDoc, getDoc, updateDoc } from '@/api/resource'
import { Button } from '@/components/ui/button'
import { ErrorMessage, Input, Label } from '@/components/ui/input'
import {
  Avatar,
  Badge,
  Dialog,
  DialogContent,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Switch,
  Tooltip,
} from '@/components/ui/primitives'
import { useUsers } from '@/list/useLookups'
import { cn } from '@/lib/utils'
import { canManageAssignmentRules } from '@/permissions/roles'
import { showRefusal } from '@/permissions/showRefusal'
import { useRoles } from '@/permissions/useRoles'
import { SettingSelect } from './SettingRow'
import { SettingsEmptyState } from './SettingsEmptyState'
import { SettingsPage } from './SettingsLayout'
import {
  APPLY_ON_OPTIONS,
  NO_RULE_ERRORS,
  PRIORITY_OPTIONS,
  ROUTING_OPTIONS,
  RULE_DOCTYPE,
  WEEKDAYS,
  assigneeChoices,
  documentWord,
  planRuleUpdate,
  priorityLabel,
  ruleDirty,
  ruleErrorToast,
  ruleFormFrom,
  ruleToggleRefusal,
  toggleDay,
  validateRule,
  type AssignmentRuleDoc,
  type RuleErrors,
  type RuleForm,
  type RuleSummary,
} from './assignmentRules'
import { ConditionsReadOnly, NameDialog, RowMenu, useLeaveGuard } from './rulesUi'

const SUMMARY_KEY = ['assignment-rules', 'summary'] as const
const firstMessage = (error: unknown, fallback: string) => errorMessages(error)[0] || fallback
const CONDITIONS_DOCS = 'https://docs.frappe.io/crm/assignment-rule'

/**
 * `AssignmentRulePage.vue`: the list (`AssignmentRules.vue`, `AssignmentRuleListItem.vue`) and
 * one rule (`AssignmentRuleView.vue`) as steps of one page.
 *
 * There is no New: a rule needs an assign condition and the condition builder is not built
 * (PLAN §5), so React edits the ordinary fields of existing rules and shows their conditions
 * read-only (VUE_DIVERGENCES). The list is read through `summary/`, which every CRM role may;
 * a rule's record is Administrator's and a System Manager's alone (`canManageAssignmentRules`),
 * so anyone else sees the list read-only: the priority as text, the switch disabled, no row
 * menu, and a rule does not open (Unit 8, S6).
 */
export function AssignmentRulesSettingsPage() {
  const canManage = canManageAssignmentRules(useRoles())
  const [open, setOpen] = useState<string | null>(null)
  if (open && canManage) return <RuleView key={open} name={open} onBack={() => setOpen(null)} onRenamed={setOpen} />
  return <RuleList canManage={canManage} onOpen={setOpen} />
}

function useInvalidateRules() {
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries({ queryKey: SUMMARY_KEY })
}

function RuleList({ canManage, onOpen }: { canManage: boolean; onOpen: (name: string) => void }) {
  const rules = useQuery({
    queryKey: SUMMARY_KEY,
    queryFn: () => callGet<RuleSummary[]>('crm.api.assignment_rule.get_assignment_rules_list'),
  })
  const rows = rules.data ?? []

  return (
    <SettingsPage
      title="Assignment Rules"
      description="Auto-assign leads/deals to the right sales user based on predefined conditions"
    >
      <div data-testid="assignment-rules">
        {rules.isPending ? (
          <div className="mt-12 flex justify-center">
            <Loader2 className="h-4 w-4 animate-spin text-ink-gray-5" />
          </div>
        ) : rules.isError ? (
          <ErrorMessage message={firstMessage(rules.error, 'Could not read assignment rules')} />
        ) : !rows.length ? (
          <SettingsEmptyState
            name="Assignment Rules"
            description={canManage ? 'Add one to get started.' : undefined}
            icon={Settings2}
            testId="assignment-rules-empty"
          />
        ) : (
          <div className="w-full">
            <div className="flex items-center p-2 text-[13px] text-ink-gray-5">
              <div className="w-7/12">Assignment Rule</div>
              <div className="w-3/12">Priority</div>
              <div className="w-2/12">Enabled</div>
            </div>
            <div className="mx-2 h-px border-t border-outline-gray-2" />
            <ul className="divide-y divide-outline-gray-1">
              {rows.map((row) => (
                <RuleRow key={row.name} row={row} canManage={canManage} onOpen={onOpen} />
              ))}
            </ul>
          </div>
        )}
      </div>
    </SettingsPage>
  )
}

function RuleRow({ row, canManage, onOpen }: { row: RuleSummary; canManage: boolean; onOpen: (name: string) => void }) {
  const invalidate = useInvalidateRules()
  // The select and switch move at once and go back if the backend refuses.
  const [priority, setPriority] = useState(String(row.priority))
  const [enabled, setEnabled] = useState(!row.disabled)
  useEffect(() => setPriority(String(row.priority)), [row.priority])
  useEffect(() => setEnabled(!row.disabled), [row.disabled])
  const [duplicating, setDuplicating] = useState<string | null>(null)

  const setValue = useMutation({
    mutationFn: ({ values }: { values: Record<string, unknown>; label: string }) => updateDoc(RULE_DOCTYPE, row.name, values),
    onSuccess: (_, { label }) => {
      toast.success(`Assignment rule ${label} updated`)
      void invalidate()
    },
    onError: (error) => {
      showRefusal(error, 'Could not update the assignment rule')
      setPriority(String(row.priority))
      setEnabled(!row.disabled)
    },
  })

  const duplicate = useMutation({
    mutationFn: (newName: string) =>
      call<{ name: string }>('crm.api.assignment_rule.duplicate_assignment_rule', { docname: row.name, new_name: newName }),
    onSuccess: (copy) => {
      toast.success('Assignment rule duplicated')
      setDuplicating(null)
      void invalidate()
      onOpen(copy.name)
    },
    onError: (error) => showRefusal(error, 'Could not duplicate the assignment rule'),
  })

  const remove = useMutation({
    mutationFn: () => deleteDoc(RULE_DOCTYPE, row.name),
    onSuccess: () => {
      toast.success('Assignment rule deleted')
      void invalidate()
    },
    onError: (error) => showRefusal(error, 'Could not delete the assignment rule'),
  })

  return (
    <li data-rule={row.name} className="flex items-center justify-between rounded p-3 hover:bg-surface-gray-1">
      {canManage ? (
        <button type="button" className="w-7/12 min-w-0 pr-3 text-left" onClick={() => onOpen(row.name)}>
          <RuleTitle row={row} />
        </button>
      ) : (
        <div className="w-7/12 min-w-0 pr-3">
          <RuleTitle row={row} />
        </div>
      )}
      <div className="w-3/12 pr-2">
        {canManage ? (
          <select
            aria-label={`Priority: ${row.name}`}
            className="h-7 w-full max-w-36 truncate rounded border-0 bg-transparent pl-2 pr-5 text-sm text-ink-gray-8 hover:bg-surface-gray-3 focus:outline-none"
            value={priority}
            onChange={(event) => {
              setPriority(event.target.value)
              setValue.mutate({ values: { priority: Number(event.target.value) }, label: 'priority' })
            }}
          >
            {PRIORITY_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        ) : (
          <span data-testid="rule-priority" className="pl-2 text-sm text-ink-gray-8">
            {priorityLabel(row.priority)}
          </span>
        )}
      </div>
      <div className="flex w-2/12 items-center justify-between">
        <Switch
          aria-label={`Enabled: ${row.name}`}
          checked={enabled}
          disabled={!canManage}
          onCheckedChange={() => {
            const refusal = ruleToggleRefusal(row)
            if (refusal) {
              toast.error(refusal)
              return
            }
            setEnabled(Boolean(row.disabled))
            setValue.mutate({ values: { disabled: row.disabled ? 0 : 1 }, label: 'status' })
          }}
        />
        {canManage ? (
          <RowMenu name={row.name} onDuplicate={() => setDuplicating(`${row.name} (Copy)`)} onDelete={() => remove.mutate()} />
        ) : null}
      </div>
      <NameDialog
        open={duplicating !== null}
        title="Duplicate Assignment Rule"
        label="New Assignment Rule Name"
        value={duplicating ?? ''}
        pending={duplicate.isPending}
        testId="duplicate-rule"
        onChange={setDuplicating}
        onClose={() => setDuplicating(null)}
        onSubmit={() => duplicate.mutate(duplicating ?? '')}
      />
    </li>
  )
}

function RuleTitle({ row }: { row: RuleSummary }) {
  return (
    <>
      <div className="truncate text-sm font-medium text-ink-gray-7">{row.name}</div>
      {row.description ? <div className="mt-0.5 truncate text-sm text-ink-gray-5">{row.description}</div> : null}
    </>
  )
}

function RuleView({ name, onBack, onRenamed }: { name: string; onBack: () => void; onRenamed: (name: string) => void }) {
  const queryClient = useQueryClient()
  const invalidate = useInvalidateRules()
  const queryKey = keys.doc.one(RULE_DOCTYPE, name)
  const rule = useQuery({
    queryKey,
    queryFn: () => getDoc<AssignmentRuleDoc>(RULE_DOCTYPE, name),
    staleTime: 0,
    retry: false,
  })
  const [form, setForm] = useState<RuleForm | null>(null)
  const [errors, setErrors] = useState<RuleErrors>(NO_RULE_ERRORS)
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (rule.data) setForm(ruleFormFrom(rule.data))
  }, [rule.data])

  const dirty = Boolean(rule.data && form && ruleDirty(rule.data, form))
  const guard = useLeaveGuard(dirty, 'go-back')
  const change = (changes: Partial<RuleForm>) => setForm((current) => (current ? { ...current, ...changes } : current))
  const check = (field: keyof RuleErrors, next: RuleForm | null = form) => {
    if (next) setErrors((current) => validateRule(next, current, field))
  }

  async function save() {
    if (!rule.data || !form) return
    const found = validateRule(form)
    setErrors(found)
    const problem = ruleErrorToast(found)
    if (problem) {
      toast.error(problem)
      return
    }
    const plan = planRuleUpdate(rule.data, form)
    setSaving(true)
    try {
      if (plan.values) {
        try {
          await updateDoc(RULE_DOCTYPE, name, plan.values)
        } catch (error) {
          showRefusal(error, 'Some error occurred while updating assignment rule')
          return
        }
      }
      if (plan.rename) {
        try {
          const renamed = await call<string>('frappe.client.rename_doc', { doctype: RULE_DOCTYPE, old_name: name, new_name: plan.rename })
          toast.success('Assignment rule updated')
          void invalidate()
          queryClient.removeQueries({ queryKey, exact: true })
          onRenamed(renamed || plan.rename)
        } catch (error) {
          showRefusal(error, 'Some error occurred while renaming assignment rule')
          await queryClient.invalidateQueries({ queryKey })
        }
        return
      }
      await queryClient.invalidateQueries({ queryKey })
      void invalidate()
      toast.success('Assignment rule updated')
    } finally {
      setSaving(false)
    }
  }

  const back = (
    <div className="flex min-w-0 items-center gap-2">
      <button
        type="button"
        data-testid="rule-back"
        className="-ml-1 flex min-w-0 items-center gap-1 text-lg font-semibold leading-5 text-ink-gray-8 hover:opacity-70"
        onClick={() => guard.leave(onBack)}
      >
        <ChevronLeft className="h-5 w-5 shrink-0" />
        <span className="truncate">{form?.name || name}</span>
      </button>
      {dirty ? <Badge label="Not Saved" theme="amber" /> : null}
    </div>
  )

  if (rule.isError) {
    return (
      <SettingsPage title={back} className="px-4 md:px-8">
        <div data-testid="rule-refused">
          <ErrorMessage message={firstMessage(rule.error, 'Could not read the assignment rule')} />
        </div>
      </SettingsPage>
    )
  }
  if (!rule.data || !form) {
    return (
      <div className="flex h-full items-center justify-center p-12">
        <Loader2 className="h-4 w-4 animate-spin text-ink-gray-5" />
      </div>
    )
  }
  const doc = rule.data
  const word = documentWord(form.document_type)

  return (
    <SettingsPage
      className="px-4 md:px-8"
      title={back}
      actions={
        <div className="flex items-center gap-4" data-testid="rule-actions">
          <label className="flex h-7 items-center gap-2">
            <Switch aria-label="Enabled" checked={!form.disabled} onCheckedChange={(on) => change({ disabled: !on })} />
            <span className="text-[13px] text-ink-gray-7">Enabled</span>
          </label>
          <Button variant="solid" disabled={!dirty} loading={saving} onClick={() => void save()}>
            Save
          </Button>
        </div>
      }
    >
      <div data-testid="assignment-rule" className="flex flex-col">
        <RuleFields form={form} errors={errors} change={change} check={check} />

        <hr className="my-8 border-outline-gray-2" />
        <ConditionSection
          title="Assignment Condition"
          description={`Choose which ${word} are affected by this assignment rule.`}
          condition={doc.assign_condition}
          testId="assign-condition"
        />
        <hr className="my-8 border-outline-gray-2" />
        <ConditionSection
          title="Unassignment Condition"
          description={`Choose which ${word} are affected by this un-assignment rule.`}
          condition={doc.unassign_condition}
          testId="unassign-condition"
        />

        <hr className="my-8 border-outline-gray-2" />
        <div className="flex flex-col gap-1">
          <span className="text-[16px] font-semibold text-ink-gray-8">Assignment Schedule</span>
          <span className="text-[13px] text-ink-gray-6">Choose the days of the week when this rule should be active.</span>
        </div>
        <div className="mt-6" data-testid="assignment-schedule">
          <div className="rounded-lg border border-outline-gray-2 px-2 text-[13px]">
            <div className="grid grid-cols-[3fr_1fr] items-center p-2 px-4 text-ink-gray-5">
              <div>Days</div>
              <div>Active</div>
            </div>
            {WEEKDAYS.map((day) => (
              <div key={day} className="grid grid-cols-[3fr_1fr] items-center border-t border-outline-gray-1 px-4 py-3.5">
                <div className="font-medium text-ink-gray-7">{day}</div>
                <Switch
                  aria-label={`Active: ${day}`}
                  checked={form.days.includes(day)}
                  onCheckedChange={(on) => change({ days: toggleDay(form.days, day, on) })}
                />
              </div>
            ))}
          </div>
          <div className="mt-2">
            <ErrorMessage message={errors.assignmentDays} />
          </div>
        </div>

        <hr className="my-8 border-outline-gray-2" />
        <AssigneeRules
          form={form}
          lastUser={doc.last_user}
          error={errors.users}
          change={(changes) => {
            const next = { ...form, ...changes }
            change(changes)
            check('users', next)
          }}
          onInvite={guard.bypass}
        />
      </div>
      {guard.dialog}
    </SettingsPage>
  )
}

function RuleFields({
  form,
  errors,
  change,
  check,
}: {
  form: RuleForm
  errors: RuleErrors
  change: (changes: Partial<RuleForm>) => void
  check: (field: keyof RuleErrors, next?: RuleForm) => void
}) {
  const id = useId()
  return (
    <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-name`}>
          Name<span className="text-red-600"> *</span>
        </Label>
        <Input
          id={`${id}-name`}
          name="name"
          placeholder="Name"
          maxLength={50}
          value={form.name}
          onChange={(event) => change({ name: event.target.value })}
          onBlur={() => check('assignmentRuleName')}
        />
        <ErrorMessage message={errors.assignmentRuleName} />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label>Priority</Label>
        <SettingSelect
          label="Priority"
          className="w-full"
          value={form.priority}
          options={PRIORITY_OPTIONS}
          onChange={(priority) => change({ priority })}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-description`}>
          Description<span className="text-red-600"> *</span>
        </Label>
        <textarea
          id={`${id}-description`}
          name="description"
          rows={3}
          maxLength={250}
          placeholder="Description"
          className="w-full rounded border border-outline-gray-2 bg-surface-white p-2 text-sm text-ink-gray-8 placeholder:text-ink-gray-4 focus:outline-none focus:ring-2 focus:ring-ink-gray-4"
          value={form.description}
          onChange={(event) => change({ description: event.target.value })}
          onBlur={() => check('description')}
        />
        <ErrorMessage message={errors.description} />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label>Apply On</Label>
        <SettingSelect
          label="Apply On"
          className="w-full"
          value={form.document_type}
          options={APPLY_ON_OPTIONS}
          onChange={(document_type) => change({ document_type })}
        />
      </div>
    </div>
  )
}

function ConditionSection({
  title,
  description,
  condition,
  testId,
}: {
  title: string
  description: string
  condition: string
  testId: string
}) {
  return (
    <div>
      <div className="flex flex-col gap-1">
        <span className="text-[16px] font-semibold text-ink-gray-8">{title}</span>
        <span className="text-[13px] text-ink-gray-6">
          {description}{' '}
          <a className="font-medium underline" href={CONDITIONS_DOCS} target="_blank" rel="noreferrer">
            Learn about conditions
          </a>
        </span>
      </div>
      <div className="mt-5">
        <ConditionsReadOnly condition={condition} testId={testId} />
      </div>
    </div>
  )
}

function AssigneeRules({
  form,
  lastUser,
  error,
  change,
  onInvite,
}: {
  form: RuleForm
  lastUser: string | null
  error: string
  change: (changes: Partial<RuleForm>) => void
  onInvite: (go: () => void) => void
}) {
  const { getUser } = useUsers()
  const word = documentWord(form.document_type)
  const [routingOpen, setRoutingOpen] = useState(false)
  return (
    <div data-testid="assignee-rules">
      <div className="flex flex-col gap-1">
        <span className="text-[16px] font-semibold text-ink-gray-8">Assignee Rules</span>
        <span className="text-[13px] text-ink-gray-6">Choose how {word} are assigned among salespeople.</span>
      </div>
      <div className="mt-8 flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-sm font-medium text-ink-gray-8">{form.document_type === 'CRM Lead' ? 'Lead' : 'Deal'} routing</div>
          <div className="mt-1 text-[13px] text-ink-gray-6">Choose how {word} are assigned among the selected assignees.</div>
        </div>
        <Popover open={routingOpen} onOpenChange={setRoutingOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              data-testid="routing"
              className="flex h-7 min-w-40 items-center justify-between gap-2 rounded border border-outline-gray-2 bg-surface-gray-2 px-2 text-sm text-ink-gray-8 hover:bg-surface-gray-3"
            >
              {ROUTING_OPTIONS.find((option) => option.value === form.rule)?.label ?? form.rule}
              <ChevronDown className="h-4 w-4" />
            </button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-48 p-1" data-testid="routing-options">
            {ROUTING_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                className="flex w-full items-center justify-between rounded p-2 text-[13px] text-ink-gray-7 hover:bg-surface-gray-1"
                onClick={() => {
                  change({ rule: option.value })
                  setRoutingOpen(false)
                }}
              >
                {option.label}
                {form.rule === option.value ? <Check className="h-4 w-4" /> : null}
              </button>
            ))}
          </PopoverContent>
        </Popover>
      </div>
      <div className="mt-7 flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-sm font-medium text-ink-gray-8">Assignees</div>
          <div className="mt-1 text-[13px] text-ink-gray-6">Select the assignees for {word}.</div>
        </div>
        <AssigneeSearch assigned={form.users} onAdd={(user) => change({ users: [...form.users, user] })} onInvite={onInvite} />
      </div>
      <div className="mt-4 flex flex-wrap gap-2" data-testid="assignees">
        {form.users.map((name) => {
          const user = getUser(name)
          return (
            <div key={name} data-assignee={name} className="flex w-max select-none items-center gap-2 rounded-lg bg-surface-gray-2 p-1 px-2 text-[13px]">
              <Avatar size="sm" image={user.user_image} label={user.full_name} />
              <div className="text-ink-gray-7">{user.full_name}</div>
              {lastUser && (user.email === lastUser || name === lastUser) ? (
                <Tooltip text="Last user assigned by this rule">
                  <div className="select-none rounded-full bg-blue-600 p-0.5 px-2 text-xs text-white">Last</div>
                </Tooltip>
              ) : null}
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Remove ${user.full_name}`}
                onClick={() => change({ users: form.users.filter((u) => u !== name) })}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          )
        })}
      </div>
      <ErrorMessage message={error} />
    </div>
  )
}

function AssigneeSearch({
  assigned,
  onAdd,
  onInvite,
}: {
  assigned: string[]
  onAdd: (user: string) => void
  onInvite: (go: () => void) => void
}) {
  const navigate = useNavigate()
  const { users } = useUsers()
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')
  const [query, setQuery] = useState('')
  const [inviting, setInviting] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setQuery(typed), 300)
    return () => clearTimeout(timer)
  }, [typed])
  const choices = assigneeChoices(users, query, assigned)

  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button variant="subtle">
            <Plus className="h-4 w-4" />
            Add Assignee
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-60 p-0 py-1" data-testid="assignee-search">
          <div className="relative px-1.5 pt-0.5">
            <Input aria-label="Search" placeholder="Search" autoComplete="off" value={typed} onChange={(event) => setTyped(event.target.value)} />
            <button
              type="button"
              aria-label="Clear search"
              className="absolute right-1.5 top-0.5 inline-flex h-8 w-7 items-center justify-center"
              onClick={() => setTyped('')}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <ul className="my-2 max-h-64 overflow-y-auto px-1.5">
            {choices.map((user) => (
              <li key={user.name}>
                <button
                  type="button"
                  data-user={user.email || user.name}
                  className="flex w-full items-center gap-2 rounded p-1.5 text-left text-sm hover:bg-surface-gray-1"
                  onClick={() => onAdd(user.email || user.name)}
                >
                  <Avatar image={user.user_image} label={user.full_name} />
                  <div className="flex min-w-0 flex-col gap-1">
                    <div className="truncate font-semibold text-ink-gray-7">{user.full_name}</div>
                    <div className="truncate text-ink-gray-6">{user.email}</div>
                  </div>
                </button>
              </li>
            ))}
            {!choices.length ? <li className="mt-1.5 rounded p-1.5 text-sm text-ink-gray-5">No Results Found</li> : null}
          </ul>
          <div className="border-t border-outline-gray-1 p-1.5 pb-0.5">
            <Button
              variant="ghost"
              className="w-full"
              onClick={() => {
                setOpen(false)
                setInviting(true)
              }}
            >
              <Plus className="h-4 w-4" />
              Invite Agent
            </Button>
          </div>
        </PopoverContent>
      </Popover>
      <Dialog open={inviting} onOpenChange={setInviting}>
        <DialogContent title="Invite Agent" data-testid="invite-agent" aria-describedby={undefined}>
          <p className="text-sm text-ink-gray-7">You will be redirected to invite user page, unsaved changes will be lost.</p>
          <div className={cn('mt-5 flex justify-end')}>
            <Button
              variant="solid"
              onClick={() => {
                setInviting(false)
                onInvite(() => void navigate({ to: '/settings/invite', replace: true }))
              }}
            >
              Go to Invite Page
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
