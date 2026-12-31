import { useEffect, useId, useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronLeft, Copy, FileText, Loader2, MoreHorizontal, Plus, RefreshCw, Search, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { call, errorMessages } from '@/api/client'
import { keys } from '@/api/queryKeys'
import { createDoc, deleteDoc, getList, updateDoc } from '@/api/resource'
import { RichTextEditor } from '@/components/RichText'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ErrorMessage, Input, Label } from '@/components/ui/input'
import { Switch } from '@/components/ui/primitives'
import { canManageEmailTemplates } from '@/permissions/roles'
import { refusalMessage } from '@/permissions/refusal'
import { showRefusal } from '@/permissions/showRefusal'
import { useRoles } from '@/permissions/useRoles'
import { SettingSelect } from './SettingRow'
import { SettingsEmptyState } from './SettingsEmptyState'
import { SettingsPage } from './SettingsLayout'
import {
  FOR_OPTIONS,
  SEARCH_THRESHOLD,
  TEMPLATE_FIELDS,
  TEMPLATE_FILTERS,
  TEMPLATE_PAGE_LENGTH,
  duplicateForm,
  filterTemplates,
  forLabel,
  newTemplateForm,
  planTemplateUpdate,
  templateDirty,
  templateFormFrom,
  templateInsert,
  validateTemplate,
  type EmailTemplate,
  type TemplateForm,
} from './emailTemplates'
import { clearNewTemplate, peekNewTemplate } from './templateStep'
import { useUnsavedEdits } from './unsavedEdits'

const DOCTYPE = 'Email Template'
const firstMessage = (error: unknown, fallback: string) => errorMessages(error)[0] || fallback

type Step =
  | { page: 'list' }
  | { page: 'new'; form: TemplateForm; duplicate: boolean }
  | { page: 'edit'; template: EmailTemplate }

/**
 * `EmailTemplatePage.vue`: the list (`EmailTemplates.vue`), New and Duplicate
 * (`NewEmailTemplate.vue`) and Edit (`EditEmailTemplate.vue`) as steps of one page. The
 * composer's template picker opens it on New for the record's type (`templateStep.ts`).
 *
 * Every user sees it, as in Vue; only a System Manager or Administrator may write
 * (`canManageEmailTemplates`), so anyone else is shown the list and each template read-only,
 * with no New, Duplicate, Delete or Save and the Enabled switches disabled (Unit 8, S5).
 */
export function EmailTemplatesSettingsPage() {
  const canManage = canManageEmailTemplates(useRoles())
  const [step, setStep] = useState<Step>(() => {
    const requested = peekNewTemplate()
    return requested && canManage
      ? { page: 'new', form: newTemplateForm({ reference_doctype: requested }), duplicate: false }
      : { page: 'list' }
  })
  useEffect(() => clearNewTemplate(), [])
  const toList = () => setStep({ page: 'list' })

  if (step.page === 'new') return <NewTemplate initial={step.form} duplicate={step.duplicate} onDone={toList} />
  if (step.page === 'edit') return <EditTemplate template={step.template} readOnly={!canManage} onDone={toList} />
  return (
    <TemplateList
      canManage={canManage}
      onNew={() => setStep({ page: 'new', form: newTemplateForm(), duplicate: false })}
      onDuplicate={(template) => setStep({ page: 'new', form: duplicateForm(template), duplicate: true })}
      onEdit={(template) => setStep({ page: 'edit', template })}
    />
  )
}

function useInvalidateTemplates() {
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries({ queryKey: ['doc', DOCTYPE] })
}

function TemplateList({
  canManage,
  onNew,
  onDuplicate,
  onEdit,
}: {
  canManage: boolean
  onNew: () => void
  onDuplicate: (template: EmailTemplate) => void
  onEdit: (template: EmailTemplate) => void
}) {
  const invalidate = useInvalidateTemplates()
  const [pages, setPages] = useState(1)
  const params = {
    fields: TEMPLATE_FIELDS,
    filters: TEMPLATE_FILTERS,
    order_by: 'modified desc',
    limit_page_length: TEMPLATE_PAGE_LENGTH * pages,
  }
  const templates = useQuery({
    queryKey: keys.doc.list(DOCTYPE, params),
    queryFn: () => getList<EmailTemplate>(DOCTYPE, params),
    placeholderData: keepPreviousData,
  })
  const rows = templates.data ?? []
  const hasNextPage = rows.length === params.limit_page_length

  const [typed, setTyped] = useState('')
  const [search, setSearch] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setSearch(typed), 300)
    return () => clearTimeout(timer)
  }, [typed])
  const [doctype, setDoctype] = useState('All')
  const shown = filterTemplates(rows, search, doctype)

  // The switch moves at once and goes back if the backend refuses (Vue's `v-model` and revert).
  const [enabledOverride, setEnabledOverride] = useState<Record<string, boolean>>({})
  useEffect(() => setEnabledOverride({}), [templates.data])
  const toggle = useMutation({
    mutationFn: ({ name, enabled }: { name: string; enabled: boolean }) => updateDoc(DOCTYPE, name, { enabled: enabled ? 1 : 0 }),
    onMutate: ({ name, enabled }) => setEnabledOverride((current) => ({ ...current, [name]: enabled })),
    onSuccess: (_, { enabled }) => {
      toast.success(enabled ? 'Template enabled successfully' : 'Template disabled successfully')
      void invalidate()
    },
    onError: (error, { name }) => {
      showRefusal(error, 'Failed to update template')
      setEnabledOverride((current) => {
        const next = { ...current }
        delete next[name]
        return next
      })
    },
  })

  const remove = useMutation({
    mutationFn: (name: string) => deleteDoc(DOCTYPE, name),
    onSuccess: () => {
      toast.success('Template deleted successfully')
      void invalidate()
    },
    onError: (error) => showRefusal(error, 'Failed to delete template'),
  })

  return (
    <SettingsPage
      title="Email Templates"
      description="Add, edit, and manage email templates for various CRM communications"
      actions={
        canManage ? (
          <Button variant="solid" onClick={onNew}>
            <Plus className="h-4 w-4" />
            New
          </Button>
        ) : null
      }
    >
      <div data-testid="email-templates">
        {templates.isPending ? (
          <div className="mt-28 flex justify-center">
            <Loader2 className="h-6 w-6 animate-spin text-ink-gray-5" />
          </div>
        ) : templates.isError && !rows.length ? (
          <ErrorMessage message={refusalMessage(templates.error, 'Could not read email templates')} />
        ) : !rows.length ? (
          <SettingsEmptyState
            name="Email Templates"
            description={canManage ? 'Add one to get started.' : undefined}
            icon={FileText}
            testId="email-templates-empty"
          />
        ) : (
          <div className="flex flex-col">
            {rows.length > SEARCH_THRESHOLD ? (
              <div className="mb-4 flex items-center justify-between gap-2 px-2">
                <div className="relative w-1/2 sm:w-1/3">
                  <Search className="pointer-events-none absolute left-2 top-1.5 h-4 w-4 text-ink-gray-6" />
                  <Input
                    aria-label="Search Template"
                    className="pl-8"
                    placeholder="Search Template"
                    value={typed}
                    onChange={(event) => setTyped(event.target.value)}
                  />
                </div>
                <SettingSelect label="For" value={doctype} options={FOR_OPTIONS} onChange={setDoctype} />
              </div>
            ) : null}
            <div className="flex items-center px-4 py-2 text-[13px] text-ink-gray-5">
              <div className="w-4/6">Template Name</div>
              <div className="w-1/6">For</div>
              <div className="w-1/6">Enabled</div>
            </div>
            <div className="mx-4 h-px border-t border-outline-gray-1" />
            <ul className="divide-y divide-outline-gray-1 px-2">
              {shown.map((template) => {
                const enabled = enabledOverride[template.name] ?? Boolean(template.enabled)
                return (
                  <li
                    key={template.name}
                    data-template={template.name}
                    role="button"
                    tabIndex={0}
                    className="flex cursor-pointer items-center justify-between rounded p-3 hover:bg-surface-gray-1"
                    onClick={() => onEdit(template)}
                    onKeyDown={(event) => {
                      if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
                        event.preventDefault()
                        onEdit(template)
                      }
                    }}
                  >
                    <div className="flex w-4/6 min-w-0 flex-col pr-5">
                      <div className="truncate text-sm font-medium text-ink-gray-7">{template.name}</div>
                      <div className="truncate text-[13px] text-ink-gray-5">{template.subject}</div>
                    </div>
                    <div className="w-1/6 text-sm text-ink-gray-6">{forLabel(template.reference_doctype)}</div>
                    <div
                      className="flex w-1/6 items-center justify-between"
                      onClick={(event) => event.stopPropagation()}
                      onKeyDown={(event) => event.stopPropagation()}
                    >
                      <Switch
                        aria-label={`Enabled: ${template.name}`}
                        checked={enabled}
                        disabled={!canManage}
                        onCheckedChange={(next) => toggle.mutate({ name: template.name, enabled: next })}
                      />
                      {canManage ? (
                        <TemplateMenu
                          name={template.name}
                          onDuplicate={() => onDuplicate(template)}
                          onDelete={() => remove.mutate(template.name)}
                        />
                      ) : null}
                    </div>
                  </li>
                )
              })}
            </ul>
            {hasNextPage ? (
              <div className="flex justify-center">
                <Button className="mt-3.5" loading={templates.isFetching} onClick={() => setPages((n) => n + 1)}>
                  {templates.isFetching ? null : <RefreshCw className="h-4 w-4" />}
                  Load More
                </Button>
              </div>
            ) : null}
          </div>
        )}
      </div>
    </SettingsPage>
  )
}

/** The row's "..." menu: Duplicate, and Delete with "Confirm Delete" in its place (`ConfirmDelete`). */
function TemplateMenu({ name, onDuplicate, onDelete }: { name: string; onDuplicate: () => void; onDelete: () => void }) {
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
        {confirming ? (
          <DropdownMenuItem className="text-red-600 focus:text-red-700" onSelect={onDelete}>
            <Trash2 className="h-4 w-4" />
            Confirm Delete
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem
            onSelect={(event) => {
              // Keeps the menu open so the confirm row can replace this one.
              event.preventDefault()
              setConfirming(true)
            }}
          >
            <Trash2 className="h-4 w-4 text-ink-gray-6" />
            Delete
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** A template form's page: Vue's back button with the page's name, the Enabled switch, the save button. */
function TemplateFormPage({
  title,
  readOnly = false,
  enabled,
  onEnabled,
  onBack,
  action,
  testId,
  children,
}: {
  title: string
  readOnly?: boolean
  enabled: boolean
  onEnabled: (enabled: boolean) => void
  onBack: () => void
  action: React.ReactNode
  testId: string
  children: React.ReactNode
}) {
  return (
    <SettingsPage
      testId={testId}
      className="flex flex-col gap-6 px-4 md:px-8"
      title={
        <button
          type="button"
          className="-ml-1 flex max-w-full items-center gap-1 text-lg font-semibold leading-5 text-ink-gray-8 hover:opacity-70"
          onClick={onBack}
          data-testid="template-back"
        >
          <ChevronLeft className="h-5 w-5 shrink-0" />
          <span className="truncate">{title}</span>
        </button>
      }
      actions={
        <div className="flex h-7 shrink-0 items-center gap-4">
          <label className="flex items-center gap-2">
            <Switch aria-label="Enabled" checked={enabled} disabled={readOnly} onCheckedChange={onEnabled} />
            <span className="text-[13px] text-ink-gray-7">Enabled</span>
          </label>
          {action}
        </div>
      }
    >
      {children}
    </SettingsPage>
  )
}

function Required() {
  return <span className="text-red-600"> *</span>
}

/** The fields both forms share (`NewEmailTemplate.vue`, `EditEmailTemplate.vue`). */
function TemplateFields({
  form,
  subjectPlaceholder,
  readOnly = false,
  onChange,
}: {
  form: TemplateForm
  subjectPlaceholder: string
  readOnly?: boolean
  onChange: (changes: Partial<TemplateForm>) => void
}) {
  const id = useId()
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-4 sm:flex-row">
        <div className="flex flex-1 flex-col gap-1.5">
          <Label htmlFor={`${id}-name`}>
            Name
            <Required />
          </Label>
          <Input
            id={`${id}-name`}
            name="name"
            placeholder="Payment Reminder"
            disabled={readOnly}
            value={form.name}
            onChange={(e) => onChange({ name: e.target.value })}
          />
        </div>
        <div className="flex flex-1 flex-col gap-1.5">
          <Label>For</Label>
          <SettingSelect
            label="For"
            className="w-full"
            placeholder="Deal"
            disabled={readOnly}
            value={form.reference_doctype}
            options={[
              { label: 'Deal', value: 'CRM Deal' },
              { label: 'Lead', value: 'CRM Lead' },
            ]}
            onChange={(value) => onChange({ reference_doctype: value })}
          />
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-subject`}>
          Subject
          <Required />
        </Label>
        <Input
          id={`${id}-subject`}
          name="subject"
          placeholder={subjectPlaceholder}
          disabled={readOnly}
          value={form.subject}
          onChange={(e) => onChange({ subject: e.target.value })}
        />
      </div>
      <div className="flex flex-col gap-1.5 border-t border-outline-gray-1 pt-4">
        <Label>Content Type</Label>
        <SettingSelect
          label="Content Type"
          className="w-full"
          disabled={readOnly}
          value={form.content_type}
          options={[
            { label: 'Rich Text', value: 'Rich Text' },
            { label: 'HTML', value: 'HTML' },
          ]}
          onChange={(value) => onChange({ content_type: value as TemplateForm['content_type'] })}
        />
      </div>
      {form.content_type === 'HTML' ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-html`}>
            Content
            <Required />
          </Label>
          <textarea
            id={`${id}-html`}
            name="response_html"
            rows={10}
            className="w-full rounded border border-outline-gray-2 bg-surface-white p-2 font-mono text-[13px] text-ink-gray-8 placeholder:text-ink-gray-4 focus:outline-none focus:ring-2 focus:ring-ink-gray-4"
            placeholder={
              '<p>Dear {{ lead_name }},</p>\n\n<p>This is a reminder for the payment of {{ grand_total }}.</p>\n\n<p>Thanks,</p>\n<p>Frappé</p>'
            }
            disabled={readOnly}
            value={form.response_html}
            onChange={(e) => onChange({ response_html: e.target.value })}
          />
        </div>
      ) : (
        <div className="flex flex-col gap-1.5" data-testid="template-rich-content">
          <div className="text-[13px] text-ink-gray-5">
            Content
            <Required />
          </div>
          <RichTextEditor
            value={form.response}
            disabled={readOnly}
            placeholder={'Dear {{ lead_name }}, \n\nThis is a reminder for the payment of {{ grand_total }}. \n\nThanks, \nFrappé'}
            contentClassName="min-h-[180px] max-h-80 overflow-auto"
            onChange={(html) => onChange({ response: html })}
          />
        </div>
      )}
    </div>
  )
}

function NewTemplate({ initial, duplicate, onDone }: { initial: TemplateForm; duplicate: boolean; onDone: () => void }) {
  const invalidate = useInvalidateTemplates()
  const [form, setForm] = useState(initial)
  const [error, setError] = useState('')
  const change = (changes: Partial<TemplateForm>) => setForm((current) => ({ ...current, ...changes }))

  const create = useMutation({
    mutationFn: () => createDoc(DOCTYPE, templateInsert(form)),
    onSuccess: () => {
      toast.success('Template created successfully')
      void invalidate()
      onDone()
    },
    onError: (e) => setError(firstMessage(e, 'Failed to create template')),
  })

  const submit = () => {
    const problem = validateTemplate(form)
    setError(problem)
    if (!problem) create.mutate()
  }

  return (
    <TemplateFormPage
      testId="email-template-new"
      title={duplicate ? 'Duplicate Template' : 'New Template'}
      enabled={form.enabled}
      onEnabled={(enabled) => change({ enabled })}
      onBack={onDone}
      action={
        <Button variant="solid" loading={create.isPending} onClick={submit}>
          {duplicate ? <Copy className="h-4 w-4" /> : null}
          {duplicate ? 'Duplicate' : 'Save'}
        </Button>
      }
    >
      <TemplateFields form={form} subjectPlaceholder="Payment Reminder from Frappé - (#{{ name }})" onChange={change} />
      <ErrorMessage message={error} />
    </TemplateFormPage>
  )
}

function EditTemplate({ template: opened, readOnly, onDone }: { template: EmailTemplate; readOnly: boolean; onDone: () => void }) {
  const invalidate = useInvalidateTemplates()
  /** What is stored: its name changes with a rename, so a refused second step can be sent again. */
  const [template, setTemplate] = useState(opened)
  const [form, setForm] = useState(() => templateFormFrom(opened))
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const change = (changes: Partial<TemplateForm>) => setForm((current) => ({ ...current, ...changes }))
  const dirty = templateDirty(template, form)
  useUnsavedEdits(dirty)

  async function save() {
    const problem = validateTemplate(form)
    setError(problem)
    if (problem) return
    const plan = planTemplateUpdate(template, form)
    if (!plan.rename && !plan.values) return
    setSaving(true)
    let name = template.name
    if (plan.rename) {
      try {
        name = await call<string>('frappe.client.rename_doc', { doctype: DOCTYPE, old_name: template.name, new_name: plan.rename })
        const renamed = name
        setTemplate((current) => ({ ...current, name: renamed }))
        change({ name: renamed })
        void invalidate()
        toast.success('Template renamed successfully')
      } catch (e) {
        setSaving(false)
        setError(firstMessage(e, 'Failed to rename template'))
        return
      }
      if (!plan.values) {
        onDone()
        return
      }
    }
    if (plan.values) {
      try {
        await updateDoc(DOCTYPE, name, plan.values)
        void invalidate()
        toast.success('Template updated successfully')
        onDone()
      } catch (e) {
        setSaving(false)
        setError(firstMessage(e, 'Failed to update template'))
      }
    }
  }

  return (
    <TemplateFormPage
      testId="email-template-edit"
      title={form.name}
      readOnly={readOnly}
      enabled={form.enabled}
      onEnabled={(enabled) => change({ enabled })}
      onBack={onDone}
      action={
        readOnly ? null : (
          <Button variant="solid" disabled={!dirty} loading={saving} onClick={() => void save()}>
            Save
          </Button>
        )
      }
    >
      <TemplateFields
        form={form}
        readOnly={readOnly}
        subjectPlaceholder="Payment reminder from Frappé - (#{{ name }})"
        onChange={change}
      />
      <ErrorMessage message={error} />
    </TemplateFormPage>
  )
}
