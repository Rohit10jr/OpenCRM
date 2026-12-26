import { describe, expect, it } from 'vitest'
import {
  accountBadge,
  accountStateFrom,
  addableServices,
  emptyAccountState,
  isCustomService,
  planAccountUpdate,
  validateAccount,
  type EmailAccount,
} from './emailAccounts'
import {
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
} from './emailTemplates'
import { docChanges, isDocDirty, isIntegrationEnabled, twilioApps } from './telephonySettings'

describe('email accounts', () => {
  it('offers Vue\'s six services, without Frappe Mail', () => {
    expect(addableServices.map((s) => s.name)).toEqual(['GMail', 'Outlook', 'Sendgrid', 'SparkPost', 'Yahoo', 'Yandex'])
    expect(isCustomService('Frappe Mail')).toBe(true)
    expect(isCustomService('GMail')).toBe(false)
  })

  it('badges an account as EmailAccountCard.vue does', () => {
    expect(accountBadge({ default_incoming: 1, default_outgoing: 1 })).toBe('Default Sending & Inbox')
    expect(accountBadge({ default_incoming: true, default_outgoing: false })).toBe('Default Inbox')
    expect(accountBadge({ default_incoming: 0, default_outgoing: 1 })).toBe('Default Sending')
    expect(accountBadge({})).toBe('Inbox')
  })

  it('validates in Vue\'s order with its sentences', () => {
    const state = emptyAccountState('GMail')
    expect(validateAccount(state, false)).toBe('Account name is required')
    state.email_account_name = 'Support'
    expect(validateAccount(state, false)).toBe('Email ID is required')
    state.email_id = 'not an address'
    expect(validateAccount(state, false)).toBe('Invalid email ID')
    state.email_id = 'support@acme.test'
    expect(validateAccount(state, false)).toBe('Password is required')
    expect(validateAccount(state, false, { passwordOptional: true })).toBe('')
    expect(validateAccount(state, true)).toBe('API key is required')
    state.api_key = 'key'
    expect(validateAccount(state, true)).toBe('')
  })

  const saved: EmailAccount = {
    name: 'Support',
    email_account_name: 'Support',
    email_id: 'support@acme.test',
    service: 'GMail',
    enable_incoming: 0,
    enable_outgoing: 1,
    default_incoming: 0,
    default_outgoing: 0,
  }

  it('sends nothing when nothing changed, the secrets left empty', () => {
    expect(planAccountUpdate(saved, accountStateFrom(saved))).toEqual({ rename: null, values: null })
  })

  it('renames on a changed name alone', () => {
    const state = { ...accountStateFrom(saved), email_account_name: 'Help' }
    expect(planAccountUpdate(saved, state)).toEqual({ rename: 'Help', values: null })
  })

  it('sends the form but the name on another change, and no secret that was not typed', () => {
    const state = { ...accountStateFrom(saved), default_incoming: true }
    const plan = planAccountUpdate(saved, state)
    expect(plan.rename).toBeNull()
    expect(plan.values).toMatchObject({ default_incoming: true, email_id: 'support@acme.test', service: 'GMail' })
    expect(plan.values).not.toHaveProperty('email_account_name')
    expect(plan.values).not.toHaveProperty('password')
    expect(plan.values).not.toHaveProperty('api_secret')
  })

  it('sends a typed password', () => {
    const state = { ...accountStateFrom(saved), password: 'typed' }
    expect(planAccountUpdate(saved, state).values).toMatchObject({ password: 'typed' })
  })

  it('does not count the Create Lead box as a change, as Vue\'s isDirty', () => {
    const state = { ...accountStateFrom(saved), create_lead_from_incoming_email: true }
    expect(planAccountUpdate(saved, state).values).toBeNull()
  })
})

describe('email templates', () => {
  const rows: EmailTemplate[] = [
    { name: 'Welcome', subject: 'Hello there', reference_doctype: 'CRM Lead' },
    { name: 'Quote', subject: 'Your quote', reference_doctype: 'CRM Deal' },
    { name: 'No subject', subject: null, reference_doctype: 'CRM Deal' },
  ]

  it('searches name and subject, then filters by For', () => {
    expect(filterTemplates(rows, 'QUOTE', 'All').map((r) => r.name)).toEqual(['Quote'])
    expect(filterTemplates(rows, 'hello', 'All').map((r) => r.name)).toEqual(['Welcome'])
    expect(filterTemplates(rows, '', 'CRM Deal').map((r) => r.name)).toEqual(['Quote', 'No subject'])
    expect(filterTemplates(rows, 'o', 'CRM Lead').map((r) => r.name)).toEqual(['Welcome'])
  })

  it('labels For without the CRM prefix', () => {
    expect(forLabel('CRM Lead')).toBe('Lead')
    expect(forLabel(null)).toBe('')
  })

  it('validates in Vue\'s order', () => {
    const form = newTemplateForm()
    expect(validateTemplate(form)).toBe('Name is required')
    form.name = 'T'
    expect(validateTemplate(form)).toBe('Subject is required')
    form.subject = 'S'
    expect(validateTemplate(form)).toBe('Content is required')
    form.content_type = 'HTML'
    form.response = '<p>rich</p>'
    expect(validateTemplate(form)).toBe('Content is required')
    form.response_html = '<p>html</p>'
    expect(validateTemplate(form)).toBe('')
  })

  it('starts a new template for Deal, disabled, unless the picker names the record type', () => {
    expect(newTemplateForm()).toMatchObject({ reference_doctype: 'CRM Deal', enabled: false, content_type: 'Rich Text' })
    expect(newTemplateForm({ reference_doctype: 'CRM Lead' }).reference_doctype).toBe('CRM Lead')
  })

  it('duplicates with " - Copy", disabled, keeping HTML', () => {
    const form = duplicateForm({ name: 'Quote', enabled: 1, use_html: 1, response_html: '<b>x</b>', subject: 's', reference_doctype: 'CRM Deal' })
    expect(form).toMatchObject({ name: 'Quote - Copy', enabled: false, content_type: 'HTML', response_html: '<b>x</b>' })
  })

  it('inserts use_html from the Content Type', () => {
    const form = { ...newTemplateForm(), name: 'T', subject: 'S', content_type: 'HTML' as const, response_html: '<p>x</p>' }
    expect(templateInsert(form)).toEqual({
      name: 'T',
      enabled: 0,
      reference_doctype: 'CRM Deal',
      subject: 'S',
      response: '',
      response_html: '<p>x</p>',
      use_html: 1,
    })
  })

  const saved: EmailTemplate = { name: 'Quote', enabled: 1, use_html: 0, reference_doctype: 'CRM Deal', subject: 'S', response: '<p>r</p>', response_html: '' }

  it('plans a rename, a set_value, both or nothing', () => {
    const form = templateFormFrom(saved)
    expect(planTemplateUpdate(saved, form)).toEqual({ rename: null, values: null })
    expect(templateDirty(saved, form)).toBe(false)
    expect(planTemplateUpdate(saved, { ...form, name: 'Quote 2' })).toEqual({ rename: 'Quote 2', values: null })
    const both = planTemplateUpdate(saved, { ...form, name: 'Quote 2', enabled: false })
    expect(both.rename).toBe('Quote 2')
    expect(both.values).toMatchObject({ enabled: 0, use_html: 0 })
    expect(templateDirty(saved, { ...form, content_type: 'HTML' })).toBe(true)
  })
})

describe('telephony', () => {
  it('reads which integration is enabled', () => {
    const answer = { integrations: { twilio: false, exotel: true }, default_calling_medium: null }
    expect(isIntegrationEnabled(answer, 'exotel')).toBe(true)
    expect(isIntegrationEnabled(answer, 'twilio')).toBe(false)
    expect(isIntegrationEnabled(undefined, 'twilio')).toBe(false)
  })

  it('lists Twilio apps only with an account SID', () => {
    expect(twilioApps({ account_sid: '', twilio_apps: 'a,b' })).toEqual([])
    expect(twilioApps({ account_sid: 'AC1', twilio_apps: '' })).toEqual([])
    expect(twilioApps({ account_sid: 'AC1', twilio_apps: 'a,b' })).toEqual(['a', 'b'])
  })

  it('is dirty and changed as frappe-ui compares a document', () => {
    expect(isDocDirty({}, {})).toBe(false)
    expect(isDocDirty({ default_medium: '' }, {})).toBe(true)
    expect(docChanges({ name: 'x', enabled: true, record_call: false }, { name: 'x', enabled: false, record_call: false })).toEqual({
      enabled: true,
    })
    expect(docChanges({ auth_token: 'typed', doctype: 'X' }, {})).toEqual({ auth_token: 'typed' })
  })
})
