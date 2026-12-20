/**
 * Email Accounts, Email Templates and Telephony, per user (`react/settings-4`): `EmailConfig.vue`
 * and its steps, `EmailTemplate/*`, `EmailTemplateSelectorModal.vue`'s Create, `Telephony/*`.
 *
 * **No request leaves this machine for a mail server or a phone provider.** What would reach one
 * is never sent: Add Email Account's Create through `email-accounts/setup/` checks the account
 * with its mail server, so Administrator's Add stops at the form's own validation sentences (the
 * Sales Manager's Create is refused by the backend's role check, which runs first); the group's
 * own account row is made through the resource's create and edited with fields whose save reaches
 * no server (`backend_v2/configuration/views.py`; no direction is ever turned on). A Twilio save
 * checks the account with Twilio only with `ENABLE_TWILIO` on and an account SID
 * (`integrations/serializers.py`, PE-78), and Refresh Apps calls Twilio only with that switch on
 * (`integrations/views.py`): the set-up reads the switches through backend_v2's shell first and,
 * with `ENABLE_TWILIO` on, writes nothing to Twilio's settings. An Exotel save reaches nothing.
 * The call button is never clicked.
 *
 * Administrator: the account's card and badge; Add's service picker and each validation
 * sentence, then Back; Edit's "No changes made", a harmless change with Vue's toast, a rename.
 * Templates: New's sentences then a template, the Enabled switch's two toasts, search and the
 * For filter, Load More, Duplicate, Edit with a rename, Delete behind Confirm Delete, and the
 * composer's picker listing the template and opening New for a lead. Telephony: Default Medium
 * made and cleared; Exotel enabled with Record Calls, the integrations answer read again, the
 * lead's call button following it, then disabled; Twilio's disabled state, Enable, Update,
 * Refresh Apps' sentence, Disable.
 * Sales Manager: the Accounts item with the backend's empty list and its refusal of Create, in
 * the form and through the API; the templates list and the backend's refusal of New and of the
 * switch; their own agent row; the provider pages, as Administrator.
 * Sales User: no Accounts item (a typed address goes to Profile, asking nothing); the templates
 * as the Sales Manager; their own agent row, no Integrations section, and the backend's answer
 * to a read of Twilio's settings.
 *
 * Before anything changes, the Twilio and Exotel records and the user's agent row are
 * snapshotted as Administrator and a clean-up that puts them back is registered; the last step
 * runs it, removes the group's templates, account and lead, and checks all is as it was.
 */
import { addCleanup, runOwnCleanups } from '../cleanup.mjs'
import { backendShell } from '../backend-shell.mjs'
import { ACCOUNT_PREFIX } from '../account-data.mjs'
import { apiSession } from '../leads-data.mjs'
import {
  TEMPLATE_PREFIX,
  removeTestTemplates,
  restoreTelephony,
  snapshotTelephony,
  telephonyDifferences,
} from '../email-telephony-data.mjs'

export const name = 'settings-email-telephony'
export const signedIn = true

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const ROLE = { administrator: 'System Manager', 'sales-manager': 'Sales Manager', 'sales-user': 'Sales User' }
const q = (value) => encodeURIComponent(typeof value === 'string' ? value : JSON.stringify(value))
const TWILIO_SENTENCE = 'Twilio configuration is missing'

export async function run(ctx) {
  const { page, BASE, step, shot, user, userFor } = ctx
  const role = ROLE[user.key]
  const isAdmin = role === 'System Manager'
  const isManager = role !== 'Sales User'
  const me = user.username
  const forgets = []
  const tag = `${TEMPLATE_PREFIX} ${user.key}`
  const accountName = `${ACCOUNT_PREFIX} et ${user.key}`
  const renamedAccount = `${accountName} renamed`
  const template = `${tag} main`
  let admin = null
  let snapshot = null
  let switches = null
  let leadName = null

  // ---------------------------------------------------------------- helpers
  const path_ = () => page.evaluate(() => location.pathname)
  const waitForPath = (want, timeout = 15000) =>
    page.waitForFunction((p) => location.pathname === p, { timeout }, want).catch(async () => {
      throw new Error(`the address is ${await path_()}, not ${want}`)
    })
  const waitForToast = (fragment, timeout = 15000) =>
    page
      .waitForFunction(
        (text) => [...document.querySelectorAll('[data-sonner-toast]')].some((t) => t.innerText.includes(text)),
        { timeout },
        fragment,
      )
      .catch(() => {
        throw new Error(`no toast "${fragment}"`)
      })
  const dismissToasts = async () => {
    await page.evaluate(() =>
      document.querySelectorAll('[data-sonner-toast] button[aria-label="Close toast"]').forEach((b) => b.click()),
    )
    await page.waitForFunction(() => !document.querySelector('[data-sonner-toast]'), { timeout: 15000 }).catch(() => {})
  }
  const waitForText = (text, scope = 'body', timeout = 15000) =>
    page
      .waitForFunction((t, sel) => document.querySelector(sel)?.innerText.includes(t), { timeout }, text, scope)
      .catch(() => {
        throw new Error(`the page never read "${text}"`)
      })
  const clickButton = async (text, scope = 'body') => {
    await page
      .waitForFunction(
        (label, sel) =>
          [...(document.querySelector(sel)?.querySelectorAll('button, [role="menuitem"]') ?? [])].some(
            (b) => b.innerText.trim() === label && !b.disabled,
          ),
        { timeout: 10000 },
        text,
        scope,
      )
      .catch(() => {
        throw new Error(`no "${text}" button`)
      })
    await page.evaluate(
      (label, sel) =>
        [...document.querySelector(sel).querySelectorAll('button, [role="menuitem"]')]
          .find((b) => b.innerText.trim() === label && !b.disabled)
          .click(),
      text,
      scope,
    )
    await sleep(250)
  }
  const hasButton = (text, scope = 'body') =>
    page.evaluate(
      (label, sel) => [...(document.querySelector(sel)?.querySelectorAll('button') ?? [])].some((b) => b.innerText.trim() === label),
      text,
      scope,
    )
  const alertText = (scope) => page.evaluate((sel) => document.querySelector(`${sel} [role="alert"]`)?.innerText ?? '', scope)
  const waitForAlert = (scope, sentence) =>
    page
      .waitForFunction(
        (sel, want) => document.querySelector(`${sel} [role="alert"]`)?.innerText === want,
        { timeout: 10000 },
        scope,
        sentence,
      )
      .catch(async () => {
        throw new Error(`the form says "${await alertText(scope)}", not "${sentence}"`)
      })
  const typeInto = async (selector, value) => {
    await page.$eval(selector, (el) => {
      el.focus()
      el.select()
    })
    await page.keyboard.press('Backspace')
    if (value) await page.type(selector, value)
  }
  const open = async (to, testId) => {
    await page.goto(`${BASE}${to}`, { waitUntil: 'domcontentloaded' })
    await waitForPath(to)
    await page.waitForSelector(`[data-testid="${testId}"]`, { timeout: 15000 })
    await sleep(300)
  }
  const narrowShot = async (screen) => {
    const view = page.viewport()
    await page.setViewport({ width: 600, height: 900, deviceScaleFactor: 2 })
    try {
      await sleep(600)
      const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
      if (wide) throw new Error(`${screen} scrolls sideways at 600 px`)
      await shot(page, `${screen}-600`)
    } finally {
      await page.setViewport(view)
      await sleep(300)
    }
  }
  /** The requests the page sends while `fn` runs, as `METHOD path`. */
  const watchRequests = async (fn, pattern = /\/api\/v1\//) => {
    const seen = []
    const onRequest = (request) => {
      const url = request.url()
      if (pattern.test(url)) seen.push(`${request.method()} ${url.replace(/^https?:\/\/[^/]+/, '').split('?')[0]}`)
    }
    page.on('request', onRequest)
    try {
      await fn()
    } finally {
      page.off('request', onRequest)
    }
    return seen
  }
  /** A raw request as a seed user: the status and the message, for the backend's refusals. */
  const rawAs = async (key, method, route, body) => {
    const { username, password } = userFor(key)
    const login = await fetch(`${BASE}/api/v1/auth/login/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ usr: username, pwd: password }),
    })
    const { access, refresh } = (await login.json()).message
    try {
      const response = await fetch(`${BASE}${route}`, {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${access}` },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      const json = await response.json().catch(() => null)
      return { status: response.status, message: json?.message }
    } finally {
      await fetch(`${BASE}/api/v1/auth/logout/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${access}` },
        body: JSON.stringify({ refresh }),
      }).catch(() => {})
    }
  }
  const expectRefusal = async (key, method, route, body, status, sentence) => {
    const answer = await rawAs(key, method, route, body)
    console.log(`        ${method} ${route}: ${answer.status} "${answer.message}"`)
    if (answer.status !== status) throw new Error(`${method} ${route} answered ${answer.status}`)
    if (answer.message !== sentence) throw new Error(`the refusal reads "${answer.message}", not "${sentence}"`)
  }
  const templateRow = (name) => `[data-template="${name}"]`
  const templateByName = async (name) =>
    ((await admin.request('GET', `/api/v1/email-templates/?filters=${q({ name })}&fields=${q(['name', 'enabled', 'subject', 'reference_doctype', 'use_html'])}`)) ?? [])[0] ?? null
  const accountByName = async (name) =>
    ((await admin.request('GET', `/api/v1/email-accounts/?filters=${q({ name })}&fields=${q(['name', 'email_account_name', 'default_incoming', 'enable_incoming', 'enable_outgoing'])}`)) ?? [])[0] ?? null
  const agentOf = async () => {
    try {
      return await admin.request('GET', `/api/v1/telephony-agents/${encodeURIComponent(me)}/`)
    } catch {
      return null
    }
  }
  const settingsDoc = (route) => admin.request('GET', route)
  const agentPath = `/api/v1/telephony-agents/${encodeURIComponent(me)}/`

  // ---------------------------------------------------------------- set up
  let ready = false
  await step('set up: read the provider switches (backend_v2 shell); snapshot Twilio, Exotel and the agent row as Administrator, clean-up registered; the account, templates and lead (API)', async () => {
    switches = JSON.parse(
      backendShell(
        'import json\nfrom django.conf import settings as s\nprint(json.dumps({"twilio": bool(s.ENABLE_TWILIO), "exotel": bool(s.ENABLE_EXOTEL)}))',
      )
        .split('\n')
        .pop(),
    )
    console.log(`        ENABLE_TWILIO ${switches.twilio ? 'on' : 'off'}, ENABLE_EXOTEL ${switches.exotel ? 'on' : 'off'}`)
    if (switches.twilio) console.log('        ENABLE_TWILIO is on: the Twilio steps write nothing (a save could reach Twilio)')
    admin = await apiSession(BASE, userFor('administrator'))
    snapshot = await snapshotTelephony(admin, me)
    console.log(
      `        before: Twilio ${snapshot.twilio.enabled ? 'enabled' : 'disabled'}, Exotel ${snapshot.exotel.enabled ? 'enabled' : 'disabled'}, ${snapshot.agent ? 'an' : 'no'} agent row for ${me}`,
    )
    forgets.push(
      addCleanup(`Twilio, Exotel and ${me}'s agent row put back from the snapshot; the group's templates, account and lead removed`, async () => {
        const session = await apiSession(BASE, userFor('administrator'))
        try {
          await restoreTelephony(session, me, snapshot)
          await removeTestTemplates(session, tag)
          const rows = (await session.request('GET', `/api/v1/email-accounts/?filters=${q({ name: ['like', `${accountName}%`] })}&fields=${q(['name'])}`)) ?? []
          for (const row of rows) await session.request('DELETE', `/api/v1/email-accounts/${encodeURIComponent(row.name)}/`)
          if (leadName) await session.request('DELETE', `/api/v1/leads/${encodeURIComponent(leadName)}/`).catch(() => {})
        } finally {
          await session.close()
        }
      }),
    )
    await removeTestTemplates(admin, tag)
    if (isAdmin) {
      const left = (await admin.request('GET', `/api/v1/email-accounts/?filters=${q({ name: ['like', `${accountName}%`] })}&fields=${q(['name'])}`)) ?? []
      for (const row of left) await admin.request('DELETE', `/api/v1/email-accounts/${encodeURIComponent(row.name)}/`)
      await admin.request('POST', '/api/v1/email-accounts/', {
        email_account_name: accountName,
        email_id: 'zz-verify-et@verify.invalid',
        service: 'GMail',
        enable_incoming: 0,
        enable_outgoing: 0,
        default_incoming: 1,
        default_outgoing: 0,
      })
      const lead = await admin.request('POST', '/api/v1/leads/', {
        first_name: `ZZ verify ET ${user.key}`,
        last_name: 'Caller',
        mobile_no: '+15550990001',
        status: 'New',
        lead_owner: me,
      })
      leadName = lead.name
    }
    // More than twenty, so the search, the For filter and Load More all show.
    for (let n = 1; n <= 21; n++) {
      await admin.request('POST', '/api/v1/email-templates/', {
        name: `${tag} filler ${String(n).padStart(2, '0')}`,
        subject: `Filler ${n}`,
        response: `<p>Filler ${n}</p>`,
        reference_doctype: n % 2 ? 'CRM Lead' : 'CRM Deal',
        enabled: 0,
      })
    }
    ready = true
  })
  if (!ready) {
    await step('clean up', () => runOwnCleanups(forgets))
    return
  }

  try {
    if (isAdmin) await adminAccountSteps()
    else if (isManager) await managerAccountSteps()
    else await salesUserAccountSteps()

    if (isAdmin) await adminTemplateSteps()
    else await refusedTemplateSteps()

    await agentSteps()
    if (isManager) await providerSteps()
    else await salesUserTelephonySteps()
  } finally {
    await step('clean up: Twilio, Exotel and the agent row as they were; the group\'s templates, account and lead removed; checked', async () => {
      await runOwnCleanups(forgets)
      const session = await apiSession(BASE, userFor('administrator'))
      try {
        const left = await telephonyDifferences(session, me, snapshot)
        if (left.length) throw new Error(`still differs: ${left.join(', ')}`)
        const templates = (await session.request('GET', `/api/v1/email-templates/?filters=${q({ name: ['like', `${tag}%`] })}&fields=${q(['name'])}`)) ?? []
        if (templates.length) throw new Error(`${templates.length} templates are left`)
        const accounts = (await session.request('GET', `/api/v1/email-accounts/?filters=${q({ name: ['like', `${accountName}%`] })}&fields=${q(['name'])}`)) ?? []
        if (accounts.length) throw new Error(`${accounts.length} of the group's accounts are left`)
      } finally {
        await session.close()
        await admin?.close()
      }
    })
  }

  // ================================================================ accounts
  async function adminAccountSteps() {
    await step('Email Accounts: the group\'s account as a card with its logo, name, address and "Default Inbox"', async () => {
      await open('/settings/email-accounts', 'email-accounts')
      const card = `[data-account="${accountName}"]`
      await page.waitForSelector(card, { timeout: 15000 })
      const text = await page.$eval(card, (el) => el.innerText)
      for (const want of [accountName, 'zz-verify-et@verify.invalid', 'Default Inbox']) {
        if (!text.includes(want)) throw new Error(`the card reads ${JSON.stringify(text)}`)
      }
      if (!(await page.$(`${card} img`))) throw new Error('the card has no provider logo')
      await shot(page, 'settings-email-accounts')
      await narrowShot('settings-email-accounts')
    })

    await step('Add: the six services; GMail\'s info and link; each validation sentence in Vue\'s order; Back; nothing sent to setup/', async () => {
      const sent = await watchRequests(async () => {
        await clickButton('Add Account')
        await page.waitForSelector('[data-testid="email-account-add"]', { timeout: 10000 })
        const services = await page.$$eval('[data-service]', (els) => els.map((e) => e.dataset.service))
        if (JSON.stringify(services) !== JSON.stringify(['GMail', 'Outlook', 'Sendgrid', 'SparkPost', 'Yahoo', 'Yandex'])) {
          throw new Error(`the services are ${services}`)
        }
        await page.click('[data-service="GMail"]')
        await waitForText('Setting up GMail requires you to enable two factor authentication', '[data-testid="email-account-add"]')
        const link = await page.$eval('[data-testid="email-account-info"] a', (a) => a.href)
        if (link !== 'https://support.google.com/accounts/answer/185833') throw new Error(`the link is ${link}`)
        const scope = '[data-testid="email-account-add"]'
        await clickButton('Create', scope)
        await waitForAlert(scope, 'Account name is required')
        await page.type(`${scope} input[name="email_account_name"]`, 'ZZ verify never created')
        await clickButton('Create', scope)
        await waitForAlert(scope, 'Email ID is required')
        await page.type(`${scope} input[name="email_id"]`, 'not-an-address')
        await clickButton('Create', scope)
        await waitForAlert(scope, 'Invalid email ID')
        await typeInto(`${scope} input[name="email_id"]`, 'zz-verify-never@verify.invalid')
        await clickButton('Create', scope)
        await waitForAlert(scope, 'Password is required')
        // Create Lead from Incoming Emails shows only with Enable Incoming ticked (never saved here).
        if (await page.$(`${scope} [data-field="create_lead_from_incoming_email"]`)) throw new Error('Create Lead shows with incoming off')
        await page.click(`${scope} [data-field="enable_incoming"] [role="checkbox"]`)
        await page.waitForSelector(`${scope} [data-field="create_lead_from_incoming_email"]`, { timeout: 5000 })
        await shot(page, 'settings-email-account-add')
        await narrowShot('settings-email-account-add')
        await clickButton('Back', scope)
        await page.waitForSelector('[data-testid="email-accounts"]', { timeout: 10000 })
      })
      if (sent.some((r) => r.includes('/email-accounts/setup/') || /^(POST|PATCH) \/api\/v1\/email-accounts\//.test(r))) {
        throw new Error(`a write was sent: ${sent.join(', ')}`)
      }
    })

    await step('Edit: the account\'s fields, the password empty; Update with nothing changed says "No changes made" and sends nothing', async () => {
      await page.click(`[data-account="${accountName}"]`)
      const scope = '[data-testid="email-account-edit"]'
      await page.waitForSelector(scope, { timeout: 10000 })
      const values = await page.$$eval(`${scope} input`, (inputs) => Object.fromEntries(inputs.filter((i) => i.name).map((i) => [i.name, i.value])))
      if (values.email_account_name !== accountName || values.email_id !== 'zz-verify-et@verify.invalid' || values.password !== '') {
        throw new Error(`the form holds ${JSON.stringify({ ...values, password: values.password ? '(not empty)' : '' })}`)
      }
      await shot(page, 'settings-email-account-edit')
      await narrowShot('settings-email-account-edit')
      const sent = await watchRequests(async () => {
        await clickButton('Update Account', scope)
        await waitForToast('No changes made')
      }, /\/api\/v1\/email-accounts\//)
      if (sent.some((r) => !r.startsWith('GET'))) throw new Error(`sent ${sent.join(', ')}`)
      await dismissToasts()
    })

    await step('Edit: Default Incoming off → Vue\'s toast, the card says "Inbox", stored (API); no direction turned on', async () => {
      const scope = '[data-testid="email-account-edit"]'
      await page.click(`${scope} [data-field="default_incoming"] [role="checkbox"]`)
      await clickButton('Update Account', scope)
      await waitForToast('Email account updated successfully')
      await page.waitForSelector(`[data-account="${accountName}"]`, { timeout: 10000 })
      await page.waitForFunction((sel) => document.querySelector(sel)?.innerText.includes('Inbox') && !document.querySelector(sel)?.innerText.includes('Default'), { timeout: 10000 }, `[data-account="${accountName}"]`)
      const row = await accountByName(accountName)
      if (row.default_incoming || row.enable_incoming || row.enable_outgoing) throw new Error(`stored ${JSON.stringify(row)}`)
      await dismissToasts()
    })

    await step('Edit: a new Account Name is a rename → the card shows the new name (API: the old name is gone)', async () => {
      await page.click(`[data-account="${accountName}"]`)
      const scope = '[data-testid="email-account-edit"]'
      await page.waitForSelector(scope, { timeout: 10000 })
      await typeInto(`${scope} input[name="email_account_name"]`, renamedAccount)
      await clickButton('Update Account', scope)
      await waitForToast('Email account updated successfully')
      await page.waitForSelector(`[data-account="${renamedAccount}"]`, { timeout: 10000 })
      if (await accountByName(accountName)) throw new Error('the old name is still there')
      if (!(await accountByName(renamedAccount))) throw new Error('the new name is not there')
      await dismissToasts()
    })
  }

  async function managerAccountSteps() {
    await step('a Sales Manager sees Accounts with the backend\'s empty list (PE-27)', async () => {
      await open('/settings/email-accounts', 'email-accounts')
      await page.waitForSelector('[data-testid="email-accounts-empty"]', { timeout: 15000 })
      await waitForText('No Email Accounts Found')
      if (await page.$('[data-account]')) throw new Error('an account is listed')
      await shot(page, 'settings-email-accounts')
    })

    await step('a Sales Manager is offered no Add Account (only a System Manager or Administrator may add one; Unit 8, S4)', async () => {
      if (await hasButton('Add Account')) throw new Error('Add Account shows')
      if (await page.$('[data-testid="email-account-add"]')) throw new Error('the Add form shows')
    })

    await step('the backend refuses a Sales Manager setup/ and lists them no account (API)', async () => {
      await expectRefusal('sales-manager', 'POST', '/api/v1/email-accounts/setup/', { data: { service: 'GMail', email_account_name: 'ZZ verify never created' } }, 403, 'Not permitted')
      const listed = await rawAs('sales-manager', 'GET', '/api/v1/email-accounts/')
      if (listed.status !== 200 || listed.message.length !== 0) throw new Error(`the list answered ${listed.status} with ${listed.message?.length} rows`)
    })
  }

  async function salesUserAccountSteps() {
    await step('a Sales User has no Accounts item; the typed address goes to Profile without reading accounts', async () => {
      const seen = await watchRequests(async () => {
        await page.goto(`${BASE}/settings/profile`, { waitUntil: 'domcontentloaded' })
        await page.waitForSelector('[data-testid="settings-nav"]', { timeout: 15000 })
        const items = await page.$$eval('[data-settings-item]', (els) => els.map((e) => e.dataset.settingsItem))
        if (items.includes('Accounts')) throw new Error('the list shows Accounts')
        if (!items.includes('Templates') || !items.includes('Telephony')) throw new Error(`the list is ${items}`)
        await page.goto(`${BASE}/settings/email-accounts`, { waitUntil: 'domcontentloaded' })
        await waitForPath('/settings/profile')
        await page.waitForSelector('[data-testid="profile-name"]', { timeout: 15000 })
        await sleep(500)
      }, /\/api\/v1\/email-accounts\//)
      if (seen.length) throw new Error(`the hidden page asked for ${seen.join(', ')}`)
    })
  }

  // ================================================================ templates
  async function openTemplates() {
    await open('/settings/email-templates', 'email-templates')
    await page.waitForSelector('[data-template]', { timeout: 15000 })
  }

  async function adminTemplateSteps() {
    await step('Templates: twenty rows, newest first, the search and For filter (more than ten), Load More shows the rest', async () => {
      await openTemplates()
      const count = await page.$$eval('[data-template]', (rows) => rows.length)
      if (count !== 20) throw new Error(`${count} rows on the first page`)
      if (!(await page.$('input[aria-label="Search Template"]'))) throw new Error('no search')
      if (!(await page.$('select[aria-label="For"]'))) throw new Error('no For filter')
      await clickButton('Load More')
      await page.waitForFunction(() => document.querySelectorAll('[data-template]').length > 20, { timeout: 10000 })
    })

    await step('New: "Name is required", "Subject is required", "Content is required", then a Lead template is created with Vue\'s toast', async () => {
      await clickButton('New')
      const scope = '[data-testid="email-template-new"]'
      await page.waitForSelector(scope, { timeout: 10000 })
      await clickButton('Save', scope)
      await waitForAlert(scope, 'Name is required')
      await page.type(`${scope} input[name="name"]`, template)
      await clickButton('Save', scope)
      await waitForAlert(scope, 'Subject is required')
      await page.type(`${scope} input[name="subject"]`, 'ZZ verify subject {{ lead_name }}')
      await clickButton('Save', scope)
      await waitForAlert(scope, 'Content is required')
      await page.select(`${scope} select[aria-label="For"]`, 'CRM Lead')
      await page.click(`${scope} [data-testid="template-rich-content"] .ProseMirror`)
      await page.keyboard.type('Hello {{ lead_name }}, ZZ verify body')
      await page.click(`${scope} [aria-label="Enabled"]`)
      await clickButton('Save', scope)
      await waitForToast('Template created successfully')
      await page.waitForSelector(templateRow(template), { timeout: 10000 })
      const row = await templateByName(template)
      if (!row || !row.enabled || row.reference_doctype !== 'CRM Lead' || row.use_html) throw new Error(`stored ${JSON.stringify(row)}`)
      await dismissToasts()
    })

    await step('the Enabled switch: off → "Template disabled successfully", on → "Template enabled successfully" (API)', async () => {
      const toggle = `${templateRow(template)} [aria-label="Enabled: ${template}"]`
      await page.click(toggle)
      await waitForToast('Template disabled successfully')
      if ((await templateByName(template)).enabled) throw new Error('still enabled')
      await dismissToasts()
      await page.click(toggle)
      await waitForToast('Template enabled successfully')
      if (!(await templateByName(template)).enabled) throw new Error('still disabled')
      await dismissToasts()
    })

    await step('search and For: the name finds the row alone; For Deal hides it, For Lead shows it', async () => {
      await page.type('input[aria-label="Search Template"]', `${tag} main`)
      await page.waitForFunction((n) => {
        const rows = [...document.querySelectorAll('[data-template]')].map((r) => r.dataset.template)
        return rows.length === 1 && rows[0] === n
      }, { timeout: 10000 }, template)
      await page.select('select[aria-label="For"]', 'CRM Deal')
      await page.waitForFunction(() => !document.querySelector('[data-template]'), { timeout: 5000 })
      await page.select('select[aria-label="For"]', 'CRM Lead')
      await page.waitForSelector(templateRow(template), { timeout: 5000 })
      await shot(page, 'settings-email-templates')
      await narrowShot('settings-email-templates')
      await page.select('select[aria-label="For"]', 'All')
    })

    await step('Duplicate: "Duplicate Template" with " - Copy", disabled; Duplicate creates it (API)', async () => {
      await page.click(`${templateRow(template)} [aria-label="More for ${template}"]`)
      await page.waitForSelector('[role="menu"]', { visible: true, timeout: 5000 })
      await clickButton('Duplicate', '[role="menu"]')
      const scope = '[data-testid="email-template-new"]'
      await page.waitForSelector(scope, { timeout: 10000 })
      await waitForText('Duplicate Template', scope)
      const name = await page.$eval(`${scope} input[name="name"]`, (i) => i.value)
      if (name !== `${template} - Copy`) throw new Error(`the name is ${name}`)
      const on = await page.$eval(`${scope} [aria-label="Enabled"]`, (s) => s.getAttribute('data-state'))
      if (on !== 'unchecked') throw new Error('the copy starts enabled')
      await clickButton('Duplicate', scope)
      await waitForToast('Template created successfully')
      const row = await templateByName(`${template} - Copy`)
      if (!row || row.enabled) throw new Error(`stored ${JSON.stringify(row)}`)
      await dismissToasts()
    })

    await step('Edit: a new name and subject → "Template renamed successfully" and "Template updated successfully" (API)', async () => {
      const copy = `${template} - Copy`
      const renamed = `${tag} renamed`
      await page.type('input[aria-label="Search Template"]', '')
      await typeInto('input[aria-label="Search Template"]', copy)
      await page.waitForSelector(templateRow(copy), { timeout: 10000 })
      await page.click(`${templateRow(copy)} .truncate`)
      const scope = '[data-testid="email-template-edit"]'
      await page.waitForSelector(scope, { timeout: 10000 })
      const disabled = await page.evaluate((sel) => [...document.querySelectorAll(`${sel} button`)].find((b) => b.innerText.trim() === 'Save').disabled, scope)
      if (!disabled) throw new Error('Save is offered with nothing changed')
      await typeInto(`${scope} input[name="name"]`, renamed)
      await typeInto(`${scope} input[name="subject"]`, 'ZZ verify subject changed')
      await shot(page, 'settings-email-template-edit')
      await narrowShot('settings-email-template-edit')
      await clickButton('Save', scope)
      await waitForToast('Template renamed successfully')
      await waitForToast('Template updated successfully')
      await page.waitForSelector('[data-testid="email-templates"]', { timeout: 10000 })
      if (await templateByName(copy)) throw new Error('the old name is still there')
      const row = await templateByName(renamed)
      if (!row || row.subject !== 'ZZ verify subject changed') throw new Error(`stored ${JSON.stringify(row)}`)
      await dismissToasts()
    })

    await step('Delete: the menu\'s Delete turns into Confirm Delete; confirming → "Template deleted successfully" (API)', async () => {
      const renamed = `${tag} renamed`
      await page.waitForSelector('input[aria-label="Search Template"]', { timeout: 10000 })
      await typeInto('input[aria-label="Search Template"]', renamed)
      await page.waitForSelector(templateRow(renamed), { timeout: 10000 })
      await page.click(`${templateRow(renamed)} [aria-label="More for ${renamed}"]`)
      await page.waitForSelector('[role="menu"]', { visible: true, timeout: 5000 })
      await clickButton('Delete', '[role="menu"]')
      await page.waitForFunction(() => [...document.querySelectorAll('[role="menu"] [role="menuitem"]')].some((i) => i.innerText.trim() === 'Confirm Delete'), { timeout: 5000 })
      if (!(await templateByName(renamed))) throw new Error('deleted before the confirmation')
      await clickButton('Confirm Delete', '[role="menu"]')
      await waitForToast('Template deleted successfully')
      await page.waitForFunction((sel) => !document.querySelector(sel), { timeout: 10000 }, templateRow(renamed))
      if (await templateByName(renamed)) throw new Error('still stored')
      await dismissToasts()
    })

    await step('the composer\'s template picker lists the Lead template; its Create opens New Template for Lead', async () => {
      await page.goto(`${BASE}/leads/${encodeURIComponent(leadName)}`, { waitUntil: 'domcontentloaded' })
      await page.waitForSelector('[data-tab="emails"]', { timeout: 20000 })
      await page.click('[data-tab="emails"]')
      await sleep(500)
      await clickButton('New Email')
      await page.waitForSelector('[data-testid="email-box"] .ProseMirror', { visible: true, timeout: 10000 })
      await page.click('[data-testid="email-box"] button[aria-label="Insert Email Template"]')
      await page.waitForSelector('[data-testid="email-template-picker"]', { visible: true, timeout: 10000 })
      await page.type('[data-testid="email-template-picker"] input', template)
      await page.waitForFunction(
        (n) => [...document.querySelectorAll('[data-testid="email-template-card"]')].some((c) => c.innerText.includes(n)),
        { timeout: 10000 },
        template,
      )
      await clickButton('Create', '[data-testid="email-template-picker"]')
      await waitForPath('/settings/email-templates')
      const scope = '[data-testid="email-template-new"]'
      await page.waitForSelector(scope, { timeout: 15000 })
      await waitForText('New Template', scope)
      const forValue = await page.$eval(`${scope} select[aria-label="For"]`, (s) => s.value)
      if (forValue !== 'CRM Lead') throw new Error(`For is ${forValue}`)
      await clickButton('New Template', scope)
      await page.waitForSelector('[data-testid="email-templates"]', { timeout: 10000 })
    })
  }

  async function refusedTemplateSteps() {
    await step(`the templates list, as for everyone; the search and For filter show`, async () => {
      await openTemplates()
      if (!(await page.$('input[aria-label="Search Template"]'))) throw new Error('no search')
      await shot(page, 'settings-email-templates')
    })

    await step('no New; a template opens read-only: Name and Subject disabled, the switch disabled, no Save (Unit 8, S5)', async () => {
      if (await hasButton('New')) throw new Error('New shows')
      const first = await page.$eval('[data-template]', (row) => row.dataset.template)
      if (await page.$(`${templateRow(first)} [aria-label="More for ${first}"]`)) throw new Error('the row menu shows')
      await page.click(`${templateRow(first)} .truncate`)
      const scope = '[data-testid="email-template-edit"]'
      await page.waitForSelector(scope, { timeout: 10000 })
      const form = await page.$eval(scope, (el) => ({
        name: el.querySelector('input[name="name"]')?.disabled,
        subject: el.querySelector('input[name="subject"]')?.disabled,
        forSelect: el.querySelector('select[aria-label="For"]')?.disabled,
        enabled: el.querySelector('[aria-label="Enabled"]')?.disabled,
        save: [...el.querySelectorAll('button')].some((b) => b.innerText.trim() === 'Save'),
      }))
      if (!form.name || !form.subject || !form.forSelect || !form.enabled || form.save) throw new Error(`the form is ${JSON.stringify(form)}`)
      await shot(page, 'settings-email-template-edit')
      await page.click('[data-testid="template-back"]')
      await page.waitForSelector('[data-testid="email-templates"]', { timeout: 10000 })
    })

    const filler = `${tag} filler 21`
    await step('the Enabled switch is disabled and sends nothing; the backend still refuses a create and a change (API, status and sentence)', async () => {
      await page.waitForSelector('input[aria-label="Search Template"]', { timeout: 10000 })
      await typeInto('input[aria-label="Search Template"]', filler)
      await page.waitForSelector(templateRow(filler), { timeout: 10000 })
      const toggle = `${templateRow(filler)} [aria-label="Enabled: ${filler}"]`
      if (!(await page.$eval(toggle, (b) => b.disabled))) throw new Error('the switch is enabled')
      await page.click(toggle).catch(() => {})
      await sleep(500)
      if ((await page.$eval(toggle, (b) => b.getAttribute('data-state'))) !== 'unchecked') throw new Error('the switch moved')
      await expectRefusal(user.key, 'POST', '/api/v1/email-templates/', { name: `${tag} refused`, subject: 'ZZ verify refused', response: 'ZZ verify body' }, 403, 'Not permitted to create Email Template')
      await expectRefusal(user.key, 'PATCH', `/api/v1/email-templates/${encodeURIComponent(filler)}/`, { enabled: 1 }, 403, `No permission for Email Template ${filler}`)
      if (await templateByName(`${tag} refused`)) throw new Error('the template was stored')
      if ((await templateByName(filler)).enabled) throw new Error('the template was enabled')
    })
  }

  // ================================================================ telephony
  async function agentSteps() {
    await step('Telephony: own Default Medium (no number rows: both switches are off); Twilio → Not Saved, Update makes the row with Vue\'s toast (API)', async () => {
      await open('/settings/telephony', 'telephony-settings')
      await page.waitForSelector('[data-testid="default-medium"] select', { timeout: 15000 })
      for (const label of ['Twilio Number', 'Exotel Number', 'Personal Mobile Number']) {
        const shown = await page.evaluate((l) => document.querySelector('[data-testid="telephony-settings"]').innerText.includes(l), label)
        if (shown !== (label === 'Twilio Number' ? switches.twilio && Boolean(snapshot.twilio.enabled) : switches.exotel && Boolean(snapshot.exotel.enabled))) {
          throw new Error(`${label} is ${shown ? 'shown' : 'hidden'}`)
        }
      }
      const hadRow = Boolean(snapshot.agent)
      await page.select('[data-testid="default-medium"] select', 'Twilio')
      await waitForText('Not Saved')
      await clickButton('Update')
      await waitForToast(hadRow ? 'Document updated successfully' : 'Document created successfully')
      const row = await agentOf()
      if (row?.default_medium !== 'Twilio') throw new Error(`the row's medium is ${row?.default_medium}`)
      await page.waitForFunction(() => !document.body.innerText.includes('Not Saved'), { timeout: 5000 })
      if (isAdmin) {
        await shot(page, 'settings-telephony')
        await narrowShot('settings-telephony')
      } else {
        await shot(page, 'settings-telephony')
      }
      await dismissToasts()
    }, { expect: [{ status: 404, path: agentPath }] })

    await step('Telephony: Clear empties Default Medium; Update stores it with Vue\'s toast (API)', async () => {
      await page.click('[data-testid="default-medium"] button[aria-label="Clear"]')
      await clickButton('Update')
      await waitForToast('Document updated successfully')
      const row = await agentOf()
      if (row?.default_medium) throw new Error(`the row's medium is ${row.default_medium}`)
      await dismissToasts()
    })
  }

  async function providerSteps() {
    await step('Integrations: Twilio and Exotel rows with Configure', async () => {
      await page.waitForSelector('[data-testid="telephony-integrations"]', { timeout: 10000 })
      for (const provider of ['Twilio', 'Exotel']) {
        const text = await page.$eval(`[data-integration="${provider}"]`, (el) => el.innerText)
        if (!text.includes(`Configure your ${provider} telephony integration settings here`)) throw new Error(`${provider} reads ${text}`)
      }
    })

    await step('Exotel: disabled state; Enable → its fields; Record Calls; Update stores both (API); back on Telephony the integrations answer is read again', async () => {
      await page.click('[data-integration="Exotel"] button')
      await page.waitForSelector('[data-testid="exotel-disabled"]', { timeout: 10000 })
      await waitForText('Exotel Integration Disabled')
      await clickButton('Enable', '[data-testid="exotel-settings"]')
      const names = await page.$$eval('[data-testid="exotel-settings"] input', (inputs) => inputs.map((i) => i.name))
      if (JSON.stringify(names) !== JSON.stringify(['api_key', 'api_token', 'account_sid', 'webhook_verify_token', 'subdomain'])) {
        throw new Error(`the fields are ${names}`)
      }
      const tokenType = await page.$eval('[data-testid="exotel-settings"] input[name="api_token"]', (i) => i.type)
      if (tokenType !== 'password') throw new Error('the API token is not masked')
      await page.click('[data-testid="exotel-settings"] [aria-label="Record Calls"]')
      await waitForText('Not Saved')
      await shot(page, 'settings-telephony-exotel')
      if (isAdmin) await narrowShot('settings-telephony-exotel')
      // The answer is marked stale on save and read again by the next screen that shows it.
      const sent = await watchRequests(async () => {
        await clickButton('Update', '[data-testid="provider-actions"]')
        await waitForToast('Document updated successfully')
        await sleep(500)
        await page.click('[data-testid="telephony-back"]')
        await page.waitForSelector('[data-testid="telephony-integrations"]', { timeout: 10000 })
        await sleep(800)
      })
      if (!sent.includes('PATCH /api/v1/exotel-settings/')) throw new Error(`sent ${sent.join(', ')}`)
      if (!sent.includes('GET /api/v1/telephony/integrations/')) throw new Error('the integrations answer was not read again')
      await page.click('[data-integration="Exotel"] button')
      await page.waitForSelector('[data-testid="exotel-settings"] input[name="api_key"]', { timeout: 10000 })
      const doc = await settingsDoc('/api/v1/exotel-settings/')
      if (!doc.enabled || !doc.record_call) throw new Error(`stored enabled ${doc.enabled}, record_call ${doc.record_call}`)
      await dismissToasts()
    })

    if (isAdmin) {
      await step('the lead\'s call button follows the integrations answer (with ENABLE_EXOTEL off it says no, so none shows)', async () => {
        const answer = await admin.request('GET', '/api/v1/telephony/integrations/')
        const anyOn = Object.values(answer.integrations ?? {}).some(Boolean)
        await page.goto(`${BASE}/leads/${encodeURIComponent(leadName)}`, { waitUntil: 'domcontentloaded' })
        await page.waitForSelector('[data-tab="emails"]', { timeout: 20000 })
        await sleep(800)
        const shown = Boolean(await page.$('button[aria-label="Make a Call"]'))
        console.log(`        integrations: ${JSON.stringify(answer.integrations)}; the call button is ${shown ? 'shown' : 'not shown'}`)
        if (shown !== anyOn) throw new Error(`the button is ${shown ? 'shown' : 'hidden'} while the answer says ${anyOn}`)
        await open('/settings/telephony', 'telephony-settings')
        await page.click('[data-integration="Exotel"] button')
        await page.waitForSelector('[data-testid="exotel-settings"] input[name="api_key"]', { timeout: 10000 })
      })
    }

    await step('Exotel: Disable stores it off (API) and goes back to the disabled state', async () => {
      await clickButton('Disable', '[data-testid="provider-actions"]')
      await waitForToast('Document updated successfully')
      await page.waitForSelector('[data-testid="exotel-disabled"]', { timeout: 10000 })
      const doc = await settingsDoc('/api/v1/exotel-settings/')
      if (doc.enabled) throw new Error('still enabled')
      await page.click('[data-testid="telephony-back"]')
      await page.waitForSelector('[data-testid="telephony-integrations"]', { timeout: 10000 })
      await dismissToasts()
    })

    await step('Twilio: disabled state; Enable shows Account SID, Auth Token (masked) and Record Calls only', async () => {
      await page.click('[data-integration="Twilio"] button')
      await page.waitForSelector('[data-testid="twilio-disabled"]', { timeout: 10000 })
      await waitForText('Twilio Integration Disabled')
      await clickButton('Enable', '[data-testid="twilio-settings"]')
      const names = await page.$$eval('[data-testid="twilio-settings"] input', (inputs) => inputs.map((i) => i.name))
      if (JSON.stringify(names) !== JSON.stringify(['account_sid', 'auth_token'])) throw new Error(`the fields are ${names}`)
      const tokenType = await page.$eval('[data-testid="twilio-settings"] input[name="auth_token"]', (i) => i.type)
      if (tokenType !== 'password') throw new Error('the auth token is not masked')
      if (!(await page.$('[data-testid="twilio-settings"] [aria-label="Record Calls"]'))) throw new Error('no Record Calls')
      await shot(page, 'settings-telephony-twilio')
      if (isAdmin) await narrowShot('settings-telephony-twilio')
    })

    if (switches.twilio) {
      await step('Twilio: Update, the app picker, Refresh Apps and Disable not tried: ENABLE_TWILIO is on and a save could reach Twilio', async () => {
        await clickButton('Discard Changes', '[data-testid="provider-actions"]')
        console.log('        skipped by design (only the owner can try these with a real account)')
      })
      return
    }

    await step('Twilio (ENABLE_TWILIO off, so the save is only stored): Update stores Enabled (API)', async () => {
      const sent = await watchRequests(async () => {
        await clickButton('Update', '[data-testid="provider-actions"]')
        await waitForToast('Document updated successfully')
        await sleep(800)
      })
      if (!sent.includes('PATCH /api/v1/twilio-settings/')) throw new Error(`sent ${sent.join(', ')}`)
      const doc = await settingsDoc('/api/v1/twilio-settings/')
      if (!doc.enabled) throw new Error('not stored')
      await dismissToasts()
    })

    await step('Twilio: with an account SID and apps stored (set-up, API), the app picker shows; Refresh Apps → the backend\'s sentence', async () => {
      await admin.request('PATCH', '/api/v1/twilio-settings/', {
        account_sid: 'ACzzverify00000000000000000000000',
        twilio_apps: 'ZZ verify app one,ZZ verify app two',
      })
      await page.click('[data-testid="telephony-back"]')
      await page.waitForSelector('[data-testid="telephony-integrations"]', { timeout: 10000 })
      await page.click('[data-integration="Twilio"] button')
      await page.waitForSelector('[data-testid="twilio-app"]', { timeout: 10000 })
      await page.click('[data-testid="twilio-app"] button[aria-label="Twilio App Name"]')
      await page.waitForSelector('[data-testid="twilio-apps"]', { visible: true, timeout: 5000 })
      const apps = await page.$$eval('[data-testid="twilio-apps"] li button', (els) => els.map((e) => e.innerText.trim()))
      if (JSON.stringify(apps) !== JSON.stringify(['ZZ verify app one', 'ZZ verify app two'])) throw new Error(`the apps are ${apps}`)
      if (isAdmin) await shot(page, 'settings-telephony-twilio-apps')
      await clickButton('Refresh Apps', '[data-testid="twilio-apps"]')
      await waitForToast(TWILIO_SENTENCE)
      await page.keyboard.press('Escape')
      await dismissToasts()
    }, { expect: [{ status: 417, path: '/api/v1/twilio-settings/fetch-applications/' }] })

    await step('Twilio: Disable stores it off (API)', async () => {
      await clickButton('Disable', '[data-testid="provider-actions"]')
      await waitForToast('Document updated successfully')
      await page.waitForSelector('[data-testid="twilio-disabled"]', { timeout: 10000 })
      const doc = await settingsDoc('/api/v1/twilio-settings/')
      if (doc.enabled) throw new Error('still enabled')
      await dismissToasts()
    })

    await step('the backend answers Refresh Apps with its sentence while ENABLE_TWILIO is off (API, as this user)', async () => {
      await expectRefusal(user.key, 'POST', '/api/v1/twilio-settings/fetch-applications/', {}, 417, TWILIO_SENTENCE)
    })
  }

  async function salesUserTelephonySteps() {
    await step('a Sales User has no Integrations section, and the backend refuses them Twilio\'s and Exotel\'s settings (API)', async () => {
      if (await page.$('[data-testid="telephony-integrations"]')) throw new Error('the Integrations section shows')
      if (await hasButton('Configure')) throw new Error('a Configure button shows')
      await expectRefusal('sales-user', 'GET', '/api/v1/twilio-settings/', undefined, 403, 'No permission for CRM Twilio Settings CRM Twilio Settings')
      await expectRefusal('sales-user', 'GET', '/api/v1/exotel-settings/', undefined, 403, 'No permission for CRM Exotel Settings CRM Exotel Settings')
    })
  }
}
