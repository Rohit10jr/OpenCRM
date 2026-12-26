/**
 * The pure parts of `Settings/EmailTemplate/*`: the list's search and For filter, the form's
 * validation sentences, and what Save sends on New and on Edit.
 */

export type EmailTemplate = {
  name: string
  enabled?: boolean | number | null
  use_html?: boolean | number | null
  reference_doctype?: string | null
  subject?: string | null
  response?: string | null
  response_html?: string | null
  modified?: string
  owner?: string
}

export type ContentType = 'Rich Text' | 'HTML'

/** What the New and Edit forms hold (`NewEmailTemplate.vue`'s `template`). */
export type TemplateForm = {
  name: string
  enabled: boolean
  reference_doctype: string
  subject: string
  content_type: ContentType
  response: string
  response_html: string
}

/** `EmailTemplatePage.vue`'s list resource. */
export const TEMPLATE_FIELDS = [
  'name',
  'enabled',
  'use_html',
  'reference_doctype',
  'subject',
  'response',
  'response_html',
  'modified',
  'owner',
]
export const TEMPLATE_FILTERS = { reference_doctype: ['in', ['CRM Lead', 'CRM Deal']] }
export const TEMPLATE_PAGE_LENGTH = 20

/** `EmailTemplates.vue` shows the search and the For filter once more than ten rows are loaded. */
export const SEARCH_THRESHOLD = 10

export const FOR_OPTIONS = [
  { label: 'All', value: 'All' },
  { label: 'Lead', value: 'CRM Lead' },
  { label: 'Deal', value: 'CRM Deal' },
] as const

/** `EmailTemplates.vue`'s `templatesList`: name or subject contains the search, then the For filter. */
export function filterTemplates(rows: EmailTemplate[], search: string, doctype: string): EmailTemplate[] {
  const needle = search.toLowerCase()
  let list = rows
  if (needle) {
    list = list.filter(
      (row) => row.name.toLowerCase().includes(needle) || String(row.subject ?? '').toLowerCase().includes(needle),
    )
  }
  if (doctype !== 'All') list = list.filter((row) => row.reference_doctype === doctype)
  return list
}

/** The "For" column: `reference_doctype.replace('CRM ', '')`. */
export function forLabel(doctype: string | null | undefined): string {
  return String(doctype ?? '').replace('CRM ', '')
}

/** `NewEmailTemplate.vue`'s starting `template`, with `preset` over it. */
export function newTemplateForm(preset: Partial<TemplateForm> = {}): TemplateForm {
  return {
    name: '',
    reference_doctype: 'CRM Deal',
    subject: '',
    content_type: 'Rich Text',
    response_html: '',
    response: '',
    enabled: false,
    ...preset,
  }
}

/** A saved template as the form holds it; Content Type follows `use_html` (`EditEmailTemplate.vue`). */
export function templateFormFrom(template: EmailTemplate): TemplateForm {
  return {
    name: template.name,
    enabled: Boolean(template.enabled),
    reference_doctype: template.reference_doctype ?? '',
    subject: template.subject ?? '',
    content_type: template.use_html ? 'HTML' : 'Rich Text',
    response: template.response ?? '',
    response_html: template.response_html ?? '',
  }
}

/** Duplicate: the template's values, " - Copy" after its name, disabled (`NewEmailTemplate.vue`). */
export function duplicateForm(template: EmailTemplate): TemplateForm {
  return { ...templateFormFrom(template), name: `${template.name} - Copy`, enabled: false }
}

/** The form's checks, in Vue's order: the first problem's sentence, or ''. */
export function validateTemplate(form: TemplateForm): string {
  if (!form.name) return 'Name is required'
  if (!form.subject) return 'Subject is required'
  if (form.content_type === 'Rich Text' && !form.response) return 'Content is required'
  if (form.content_type === 'HTML' && !form.response_html) return 'Content is required'
  return ''
}

/** The stored fields the form writes; Content Type is not one, `use_html` is. */
export function templateValues(form: TemplateForm) {
  return {
    enabled: form.enabled ? 1 : 0,
    reference_doctype: form.reference_doctype,
    subject: form.subject,
    response: form.response,
    response_html: form.response_html,
    use_html: form.content_type === 'HTML' ? 1 : 0,
  }
}

/** What New and Duplicate insert: the name and the stored fields. */
export function templateInsert(form: TemplateForm) {
  return { name: form.name, ...templateValues(form) }
}

export type TemplateUpdate = {
  rename: string | null
  values: ReturnType<typeof templateValues> | null
}

/** `EditEmailTemplate.vue`'s `updateTemplate`: a changed name is a rename; any other change a `set_value`. */
export function planTemplateUpdate(saved: EmailTemplate, form: TemplateForm): TemplateUpdate {
  const before = templateValues(templateFormFrom(saved))
  const after = templateValues(form)
  const rename = form.name !== saved.name ? form.name : null
  const changed = JSON.stringify(before) !== JSON.stringify(after)
  return { rename, values: changed ? after : null }
}

/** Whether Save is offered on Edit (`EditEmailTemplate.vue`'s `dirty`). */
export function templateDirty(saved: EmailTemplate, form: TemplateForm): boolean {
  const update = planTemplateUpdate(saved, form)
  return Boolean(update.rename || update.values)
}
