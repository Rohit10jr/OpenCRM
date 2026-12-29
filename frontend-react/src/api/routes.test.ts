import { describe, expect, it } from 'vitest'
import {
  COLLECTIONS,
  DOCUMENTS,
  RESOURCES,
  ROUTES,
  RouteError,
  encodeName,
  isRouteName,
  resolveRoute,
  routeUrl,
  type RoutePath,
} from './routes'

describe('resolveRoute', () => {
  it('sends a plain entry to its route, inputs unchanged in the body', () => {
    expect(resolveRoute('login', { usr: 'ada@example.com', pwd: 'x' })).toEqual({
      method: 'POST',
      url: '/api/v1/auth/login/',
      data: { usr: 'ada@example.com', pwd: 'x' },
    })
  })

  it('moves the named input into the route and out of the body', () => {
    expect(
      resolveRoute('crm.api.user.update_user_role', { user: 'ada@example.com', new_role: 'Sales User' }),
    ).toEqual({
      method: 'POST',
      url: '/api/v1/users/ada%40example.com/update-role/',
      data: { new_role: 'Sales User' },
    })
  })

  it('turns the record type into its resource, and drops it from the inputs', () => {
    expect(
      resolveRoute('crm.api.doc.delete_bulk_docs', { doctype: 'CRM Lead', items: ['a', 'b'] }),
    ).toEqual({ method: 'POST', url: '/api/v1/leads/bulk-delete/', data: { items: ['a', 'b'] } })
  })

  it('puts a GET route’s inputs in the query string, JSON-encoding what is not a scalar', () => {
    const resolved = resolveRoute('crm.api.doc.get_data', {
      doctype: 'CRM Deal',
      filters: { status: 'Open' },
      columns: [{ key: 'name' }],
      page_length: 20,
      order_by: 'modified desc',
      kanban: false,
      view: null,
      group_by_field: undefined,
    })
    expect(resolved).toEqual({
      method: 'GET',
      url: '/api/v1/deals/list-view/',
      params: {
        filters: '{"status":"Open"}',
        columns: '[{"key":"name"}]',
        page_length: '20',
        order_by: 'modified desc',
        kanban: 'false',
      },
    })
    expect(resolved).not.toHaveProperty('data')
  })

  it('keeps `doctype` as an input where the route does not take it', () => {
    expect(resolveRoute('crm.api.doc.sort_options', { doctype: 'CRM Lead' })).toEqual({
      method: 'GET',
      url: '/api/v1/meta/sort-options/',
      params: { doctype: 'CRM Lead' },
    })
  })

  it('reshapes set_value into a PATCH of the one field', () => {
    expect(
      resolveRoute('frappe.client.set_value', {
        doctype: 'CRM Deal',
        name: 'CRM-DEAL-2026-00001',
        fieldname: 'status',
        value: 'Won',
      }),
    ).toEqual({
      method: 'PATCH',
      url: '/api/v1/deals/CRM-DEAL-2026-00001/',
      data: { status: 'Won' },
    })
  })

  it('accepts set_value with an object of fields, as Frappe does', () => {
    expect(
      resolveRoute('frappe.client.set_value', {
        doctype: 'User',
        name: 'ada@example.com',
        fieldname: { first_name: 'Ada', last_name: 'L' },
      }),
    ).toEqual({
      method: 'PATCH',
      url: '/api/v1/users/ada%40example.com/',
      data: { first_name: 'Ada', last_name: 'L' },
    })
  })

  it('leaves the name out of a settings record’s route', () => {
    expect(
      resolveRoute('frappe.client.set_value', {
        doctype: 'FCRM Settings',
        name: 'FCRM Settings',
        fieldname: 'currency',
        value: 'EUR',
      }),
    ).toEqual({ method: 'PATCH', url: '/api/v1/crm-settings/', data: { currency: 'EUR' } })
    expect(resolveRoute('frappe.client.get', { doctype: 'CRM Twilio Settings', name: 'x' })).toEqual(
      { method: 'GET', url: '/api/v1/twilio-settings/' },
    )
  })

  it('carries a name with a slash, a space, #, ? and % so the backend reads it back whole', () => {
    const name = 'R/GA #1? 100%'
    const { url } = resolveRoute('frappe.client.get', { doctype: 'CRM Organization', name })
    expect(url).toBe('/api/v1/organizations/R/GA%20%231%3F%20100%25/')
    // What the server does with the path: percent-decode it, and match the name lazily
    // before the trailing slash (`core/routers.py`, lookup `.+?`).
    const decoded = decodeURIComponent(url)
    expect(/^\/api\/v1\/organizations\/(.+?)\/?$/.exec(decoded)?.[1]).toBe(name)
    // And through the URL parser the browser uses, nothing is cut at `#` or `?`.
    const parsed = new URL(url, 'http://127.0.0.1')
    expect(parsed.search).toBe('')
    expect(parsed.hash).toBe('')
    expect(decodeURIComponent(parsed.pathname)).toBe(`/api/v1/organizations/${name}/`)
  })

  it('carries an integer name', () => {
    expect(resolveRoute('frappe.client.delete', { doctype: 'CRM Task', name: 42 })).toEqual({
      method: 'DELETE',
      url: '/api/v1/tasks/42/',
    })
  })

  it('uses the `doc` input as the body of an insert', () => {
    expect(
      resolveRoute('frappe.client.insert', { doctype: 'CRM Lead', doc: { first_name: 'Ada' } }),
    ).toEqual({ method: 'POST', url: '/api/v1/leads/', data: { first_name: 'Ada' } })
  })

  it('takes the record type out of a multipart form and keeps the rest of the form', () => {
    const form = new FormData()
    form.append('doctype', 'CRM Deal')
    form.append('docname', 'CRM-DEAL-2026-00001')
    form.append('is_private', '1')
    const resolved = resolveRoute('upload_file', form)
    expect(resolved.url).toBe('/api/v1/deals/upload/')
    const sent = resolved.data as FormData
    expect(sent.get('doctype')).toBeNull()
    expect(sent.get('docname')).toBe('CRM-DEAL-2026-00001')
    // The caller's form is not changed.
    expect(form.get('doctype')).toBe('CRM Deal')
  })

  it('does not change the caller’s inputs', () => {
    const args = { doctype: 'CRM Lead', name: 'L-1', fieldname: 'status', value: 'Open' }
    resolveRoute('frappe.client.set_value', args)
    expect(args).toEqual({ doctype: 'CRM Lead', name: 'L-1', fieldname: 'status', value: 'Open' })
  })

  it('refuses an unserved record type, with its reason', () => {
    expect(() => resolveRoute('frappe.client.get', { doctype: 'WhatsApp Templates', name: 'x' })).toThrow(
      /WhatsApp Templates is not served: not ported in backend\/ or backend_v2: it is frappe_whatsapp's/,
    )
  })

  it('refuses a call it cannot carry', () => {
    expect(() => resolveRoute('crm.api.doc.get_data', {})).toThrow(RouteError)
    expect(() => resolveRoute('crm.api.doc.get_data', { doctype: 'No Such Type' })).toThrow(
      /no route serves the record type No Such Type/,
    )
    expect(() => resolveRoute('crm.api.doc.get_data', { doctype: 'CRM Product' })).toThrow(
      /not served for CRM Product/,
    )
    expect(() => resolveRoute('frappe.client.get', { doctype: 'Version' })).toThrow(/withheld/)
    expect(() => resolveRoute('crm.api.user.update_user_role', { new_role: 'x' })).toThrow(
      /needs `user`/,
    )
    // A dynamic string that escaped the type still sends nothing.
    expect(() => resolveRoute('no.such.path' as RoutePath)).toThrow(/not in the route table/)
  })

  it('does not compile with a path the table does not know', () => {
    // @ts-expect-error: `npm run typecheck` fails if this ever compiles.
    expect(() => resolveRoute('no.such.path')).toThrow(RouteError)
  })

  it('sends the record type of a timeline, which get_activities alone did not carry', () => {
    expect(resolveRoute('crm.api.activities.get_activities', { doctype: 'CRM Lead', name: 'CRM-LEAD-1' })).toEqual({
      method: 'GET',
      url: '/api/v1/leads/CRM-LEAD-1/activities/',
    })
    expect(() => resolveRoute('crm.api.activities.get_activities', { name: 'CRM-LEAD-1' })).toThrow(RouteError)
  })

  it('reads a record’s permissions with its type and name in the route', () => {
    expect(resolveRoute('frappe.client.get_doc_permissions', { doctype: 'CRM Lead', docname: 'L-1' })).toEqual({
      method: 'GET',
      url: '/api/v1/leads/L-1/permissions/',
    })
  })

  it('changes a deal’s contacts through the deal’s own routes, the contact in the body', () => {
    expect(resolveRoute('crm.fcrm.doctype.crm_deal.crm_deal.add_contact', { deal: 'D-1', contact: 'C 1' })).toEqual({
      method: 'POST',
      url: '/api/v1/deals/D-1/add-contact/',
      data: { contact: 'C 1' },
    })
    expect(resolveRoute('crm.fcrm.doctype.crm_deal.crm_deal.remove_contact', { deal: 'D-1', contact: 'C 1' })).toEqual({
      method: 'POST',
      url: '/api/v1/deals/D-1/remove-contact/',
      data: { contact: 'C 1' },
    })
    expect(
      resolveRoute('crm.fcrm.doctype.crm_deal.crm_deal.set_primary_contact', { deal: 'D-1', contact: 'C 1' }),
    ).toEqual({ method: 'POST', url: '/api/v1/deals/D-1/set-primary-contact/', data: { contact: 'C 1' } })
  })

  it('removes linked references with the source record in the route and the items in the body', () => {
    expect(
      resolveRoute('crm.api.doc.remove_linked_doc_reference', {
        doctype: 'CRM Deal',
        docname: 'D-1',
        items: [{ doctype: 'CRM Task', docname: '7' }],
        remove_contact: false,
        delete: false,
      }),
    ).toEqual({
      method: 'POST',
      url: '/api/v1/deals/D-1/linked-documents/',
      data: { items: [{ doctype: 'CRM Task', docname: '7' }], remove_contact: false, delete: false },
    })
  })

  it('uploads a file attached to nothing to files/upload/', () => {
    const form = new FormData()
    form.append('is_private', '0')
    expect(resolveRoute('upload_file/unattached', form)).toMatchObject({ method: 'POST', url: '/api/v1/files/upload/' })
  })

  it('reads the time zones Preferences offers from users/timezones/', () => {
    expect(resolveRoute('frappe.core.doctype.user.user.get_timezones')).toMatchObject({
      method: 'GET',
      url: '/api/v1/users/timezones/',
    })
  })

  it('adds a contact’s email or phone with the contact in the route', () => {
    expect(resolveRoute('crm.api.contact.create_new', { contact: 'Ann Lee', field: 'email', value: 'a@x.io' })).toEqual({
      method: 'POST',
      url: '/api/v1/contacts/Ann%20Lee/create-new-email-or-phone/',
      data: { field: 'email', value: 'a@x.io' },
    })
  })

  it('edits and deletes a contact’s email or phone row through the contact', () => {
    expect(
      resolveRoute('frappe.client.set_value/Contact Email', {
        contact: 'Ann Lee',
        name: 'ab12cd34ef',
        fieldname: 'email_id',
        value: 'b@x.io',
      }),
    ).toEqual({
      method: 'PATCH',
      url: '/api/v1/contacts/Ann%20Lee/email-ids/ab12cd34ef/',
      data: { email_id: 'b@x.io' },
    })
    expect(resolveRoute('frappe.client.delete/Contact Phone', { contact: 'R/GA', name: 'ff00' })).toEqual({
      method: 'DELETE',
      url: '/api/v1/contacts/R/GA/phone-nos/ff00/',
    })
    expect(() => resolveRoute('frappe.client.delete/Contact Email', { contact: 'Ann Lee' })).toThrow(RouteError)
  })

  it('sends an email from a lead or a deal with the record in the route and the rest in the body', () => {
    expect(
      resolveRoute('frappe.core.doctype.communication.email.make', {
        doctype: 'CRM Deal',
        name: 'CRM-DEAL-2026-00001',
        recipients: 'a@example.com',
        subject: 'Hi',
        content: '<p>x</p>',
        send_email: 1,
      }),
    ).toEqual({
      method: 'POST',
      url: '/api/v1/deals/CRM-DEAL-2026-00001/send-email/',
      data: { recipients: 'a@example.com', subject: 'Hi', content: '<p>x</p>', send_email: 1 },
    })
  })

  it('renders an email template with its name in the route and the record in the body', () => {
    expect(
      resolveRoute('frappe.email.doctype.email_template.email_template.get_email_template', {
        template_name: 'Follow up/2',
        doc: { name: 'CRM-LEAD-1', first_name: 'Jane' },
      }),
    ).toEqual({
      method: 'POST',
      url: '/api/v1/email-templates/Follow%20up/2/render/',
      data: { doc: { name: 'CRM-LEAD-1', first_name: 'Jane' } },
    })
  })

  it('reads a call log’s details, and adds a note or a task to it, with the call in the route', () => {
    expect(resolveRoute('crm.fcrm.doctype.crm_call_log.crm_call_log.get_call_log', { name: 'be4a0f4a' })).toEqual({
      method: 'GET',
      url: '/api/v1/call-logs/be4a0f4a/details/',
    })
    expect(
      resolveRoute('crm.integrations.api.add_task_to_call_log', { call_sid: 'be4a0f4a', task: { name: 7, title: 'T' } }),
    ).toEqual({
      method: 'POST',
      url: '/api/v1/call-logs/be4a0f4a/add-task/',
      data: { task: { name: 7, title: 'T' } },
    })
  })

  it('makes a lead from a call log with the call in the route and the details in the body', () => {
    expect(
      resolveRoute('crm.fcrm.doctype.crm_call_log.crm_call_log.create_lead_from_call_log', { call_log: 'be4a0f4a', lead_details: {} }),
    ).toEqual({
      method: 'POST',
      url: '/api/v1/call-logs/be4a0f4a/create-lead/',
      data: { lead_details: {} },
    })
  })

  it('sends a WhatsApp message, a template and a reaction with the record or message in the route', () => {
    expect(
      resolveRoute('crm.api.whatsapp.get_whatsapp_messages', { reference_doctype: 'CRM Deal', reference_name: 'CRM-DEAL-2026-00001' }),
    ).toEqual({ method: 'GET', url: '/api/v1/deals/CRM-DEAL-2026-00001/whatsapp-messages/' })
    expect(
      resolveRoute('crm.api.whatsapp.create_whatsapp_message', {
        reference_doctype: 'CRM Lead',
        reference_name: 'CRM-LEAD-2026-00001',
        message: 'Hi',
        to: '+15550100',
        attach: '',
        reply_to: '',
        content_type: 'text',
      }),
    ).toEqual({
      method: 'POST',
      url: '/api/v1/leads/CRM-LEAD-2026-00001/whatsapp-messages/',
      data: { message: 'Hi', to: '+15550100', attach: '', reply_to: '', content_type: 'text' },
    })
    expect(
      resolveRoute('crm.api.whatsapp.send_whatsapp_template', {
        reference_doctype: 'CRM Deal',
        reference_name: 'CRM-DEAL-2026-00001',
        to: '+15550100',
        template: 'welcome',
      }),
    ).toEqual({
      method: 'POST',
      url: '/api/v1/deals/CRM-DEAL-2026-00001/whatsapp-template/',
      data: { to: '+15550100', template: 'welcome' },
    })
    expect(resolveRoute('crm.api.whatsapp.react_on_whatsapp_message', { emoji: '👍', reply_to_name: 'a1b2c3d4e5' })).toEqual({
      method: 'POST',
      url: '/api/v1/whatsapp-messages/a1b2c3d4e5/react/',
      data: { emoji: '👍' },
    })
  })

  it('refuses the WhatsApp templates list without a request: neither backend serves it', () => {
    expect(() => resolveRoute('frappe.client.get_list', { doctype: 'WhatsApp Templates' })).toThrow(/not served/)
  })

  it('renames a record with its type and old name in the route', () => {
    expect(
      resolveRoute('frappe.client.rename_doc', { doctype: 'CRM Organization', old_name: 'Acme', new_name: 'Acme Ltd' }),
    ).toEqual({ method: 'POST', url: '/api/v1/organizations/Acme/rename/', data: { new_name: 'Acme Ltd' } })
  })

  it('renames an email account and an email template, as their settings screens do', () => {
    expect(
      resolveRoute('frappe.client.rename_doc', { doctype: 'Email Account', old_name: 'Support', new_name: 'Help' }),
    ).toEqual({ method: 'POST', url: '/api/v1/email-accounts/Support/rename/', data: { new_name: 'Help' } })
    expect(
      resolveRoute('frappe.client.rename_doc', { doctype: 'Email Template', old_name: 'Quote', new_name: 'Quote 2' }),
    ).toEqual({ method: 'POST', url: '/api/v1/email-templates/Quote/rename/', data: { new_name: 'Quote 2' } })
  })

  it('renames an assignment rule and an SLA policy, and duplicates a rule by its name in the route', () => {
    expect(
      resolveRoute('frappe.client.rename_doc', { doctype: 'Assignment Rule', old_name: 'Web leads', new_name: 'Web' }),
    ).toEqual({ method: 'POST', url: '/api/v1/assignment-rules/Web%20leads/rename/', data: { new_name: 'Web' } })
    expect(
      resolveRoute('frappe.client.rename_doc', { doctype: 'CRM Service Level Agreement', old_name: 'Gold', new_name: 'Gold 2' }),
    ).toEqual({ method: 'POST', url: '/api/v1/service-level-agreements/Gold/rename/', data: { new_name: 'Gold 2' } })
    expect(
      resolveRoute('crm.api.assignment_rule.duplicate_assignment_rule', { docname: 'Web leads', new_name: 'Web leads (Copy)' }),
    ).toEqual({ method: 'POST', url: '/api/v1/assignment-rules/Web%20leads/duplicate/', data: { new_name: 'Web leads (Copy)' } })
  })

  it('sets up an email account with its data in the body, and refreshes the Twilio apps', () => {
    expect(resolveRoute('crm.api.settings.create_email_account', { data: { service: 'GMail' } })).toEqual({
      method: 'POST',
      url: '/api/v1/email-accounts/setup/',
      data: { data: { service: 'GMail' } },
    })
    expect(resolveRoute('run_doc_method/CRM Twilio Settings/fetch_applications')).toEqual({
      method: 'POST',
      url: '/api/v1/twilio-settings/fetch-applications/',
      data: {},
    })
  })

  it('sends the text typed into a search as a JSON string, so the backend searches it as typed', () => {
    // backend_v2 JSON-decodes every query value that parses (API_CONTRACT §3).
    for (const txt of ['0', 'null', 'false', '[]', '1e5', '"x"', 'NaN', 'acme', '']) {
      const link = resolveRoute('frappe.desk.search.search_link', { doctype: 'Contact', txt, page_length: 10 })
      expect(link.params, txt).toEqual({ txt: JSON.stringify(txt), page_length: '10' })
      expect(resolveRoute('crm.api.contact.search_emails', { txt }).params, txt).toEqual({ txt: JSON.stringify(txt) })
    }
  })

  it('gives the refresh route', () => {
    expect(routeUrl('token/refresh')).toBe('/api/v1/auth/token/refresh/')
  })
})

describe('the table', () => {
  it('names a resource for every record type a route is served on', () => {
    for (const [path, entry] of Object.entries(ROUTES)) {
      if ('unserved' in entry) continue
      const route: string = entry.route
      const usesResource = route.includes('<resource>')
      expect(usesResource, path).toBe(Boolean('resourceFrom' in entry && entry.resourceFrom))
      expect(usesResource, path).toBe(Boolean('on' in entry && entry.on?.length))
      if ('nameFrom' in entry) expect(route, path).toContain('<name>')
      expect(route, path).toMatch(/^\/api\/v1\/.*\/$/)
    }
  })

  it('splits the record types into collections and singletons', () => {
    expect(COLLECTIONS).toContain('CRM Lead')
    expect(COLLECTIONS).not.toContain('FCRM Settings')
    expect(DOCUMENTS).toContain('FCRM Settings')
    expect(DOCUMENTS).not.toContain('WhatsApp Templates')
    expect(DOCUMENTS).not.toContain('DocType')
    expect(RESOURCES['CRM Lead']).toEqual({ segment: 'leads', kind: 'collection' })
  })

  it('encodes each part of a name and keeps its slashes', () => {
    expect(encodeName('a/b c')).toBe('a/b%20c')
    expect(encodeName('x#y?z%')).toBe('x%23y%3Fz%25')
  })

  it('refuses a name with an empty, `.` or `..` part, which the address could not keep', () => {
    for (const name of ['', '.', '..', '../leads/CRM-LEAD-1', './7', '7/..', 'a/./b', '/leads/x', 'x/', 'a//b']) {
      expect(() => encodeName(name)).toThrow(RouteError)
      expect(isRouteName(name)).toBe(false)
    }
  })

  it("puts a record name in its own record type's route, whatever the browser does to the address", () => {
    const names = ['7', 'CRM-TASK-1', 'a b', 'x#y?z', '%2e%2e', '%2E.', '.x', 'x..', '...', 'R/GA', 'a\\..\\b']
    const refused = ['../leads/CRM-LEAD-1', './7', '/leads/CRM-LEAD-1', '..', '7/../..']
    for (const name of [...names, ...refused]) {
      let url: string
      try {
        url = resolveRoute('frappe.client.get', { doctype: 'CRM Task', name }).url
      } catch (error) {
        expect(error).toBeInstanceOf(RouteError)
        expect(refused).toContain(name)
        continue
      }
      // The URL parser is the browser's normalisation: `.`/`..` parts, `%2e`, `\\` as `/`.
      const path = new URL(url, 'http://127.0.0.1:5174/').pathname
      expect(path.startsWith('/api/v1/tasks/'), `${name} -> ${path}`).toBe(true)
      expect(decodeURIComponent(path.slice('/api/v1/tasks/'.length, -1))).toBe(name)
    }
  })

  it('refuses `.` and `..` as a row', () => {
    for (const row of ['.', '..']) {
      expect(() =>
        resolveRoute('frappe.client.delete/Contact Phone', { contact: 'Ann Lee', name: row }),
      ).toThrow(RouteError)
    }
  })
})
