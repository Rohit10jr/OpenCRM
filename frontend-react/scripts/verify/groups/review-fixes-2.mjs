/**
 * The medium findings of the 26 Dec review (docs/react/REVIEW_2.md, "fix next"), per user
 * (`react/review-fixes-2`): one function per finding below, each with steps that failed before the
 * finding's fix.
 *
 * Every record is named `ZZ verify review2 <user> …` (`TEMPLATE_PREFIX` and `ACCOUNT_PREFIX` for a
 * template and an email account, which have a name of their own to sweep by), made through the API
 * as Administrator and owned by the user where the type has an owner; the group removes them at
 * the end and on a signal, and the start-of-run sweep (`cleanup.mjs`) knows them all.
 *
 * A request is held, refused or answered inside the browser (`intercept`) where a step needs a
 * failure or an order the backend would not give on its own.
 */
import { ACCOUNT_PREFIX } from '../account-data.mjs'
import { backendShell, backendShellAsync } from '../backend-shell.mjs'
import { FLAGS, PUBLISH, answerTelephony, refusalBody, watchRealtimeSocket, wrongFlags } from '../calls-data.mjs'
import { addCleanup, runOwnCleanups } from '../cleanup.mjs'
import { TEMPLATE_PREFIX, removeTestTemplates } from '../email-telephony-data.mjs'
import { apiSession } from '../leads-data.mjs'
import { restoreViews, snapshotViews } from '../views-data.mjs'

export const name = 'review-fixes-2'
export const signedIn = true

const PREFIX = 'ZZ verify review2'
const REMOTE_HOST = 'elsewhere.example.org'

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const q = (value) => encodeURIComponent(typeof value === 'string' ? value : JSON.stringify(value))

async function until(what, check, timeout = 15000) {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    const answer = await check()
    if (answer) return answer
    await sleep(50)
  }
  throw new Error(`${what} did not happen within ${timeout} ms`)
}

/**
 * Requests matching `pattern`, answered in the browser: `answer(request)` gives `{status, body}`
 * (or a promise of one), or nothing to let the request go on. `seen` holds each request. With
 * `stage` `Response` the server has done its work and its answer is what waits.
 */
async function intercept(page, pattern, answer, stage = 'Request') {
  const cdp = await page.createCDPSession()
  const seen = []
  await cdp.send('Fetch.enable', { patterns: [{ urlPattern: pattern, requestStage: stage }] })
  cdp.on('Fetch.requestPaused', async ({ requestId, request }) => {
    seen.push(request)
    const reply = await answer(request, seen.length)
    if (!reply) return void cdp.send('Fetch.continueRequest', { requestId }).catch(() => {})
    await cdp
      .send('Fetch.fulfillRequest', {
        requestId,
        responseCode: reply.status,
        responseHeaders: [{ name: 'Content-Type', value: 'application/json' }],
        body: Buffer.from(JSON.stringify(reply.body ?? {})).toString('base64'),
      })
      .catch(() => {})
  })
  return {
    seen,
    stop: async () => {
      await cdp.send('Fetch.disable').catch(() => {})
      await cdp.detach().catch(() => {})
    },
  }
}

export async function run(ctx) {
  const { page, BASE, step, user, userFor } = ctx
  const admin = userFor('administrator')
  const tag = `${PREFIX} ${user.key}`
  const forgets = []

  const removeOwn = async (session) => {
    for (const view of (await session.request('GET', `/api/v1/view-settings/?filters=${q({ label: ['like', `${tag}%`] })}&fields=${q(['name'])}&limit_page_length=0`)) ?? [])
      await session.request('DELETE', `/api/v1/view-settings/${view.name}/`)
    const names = async (resource, field) =>
      ((await session.request('GET', `/api/v1/${resource}/?filters=${q({ [field]: ['like', `${tag}%`] })}&fields=${q(['name'])}&limit_page_length=0`)) ?? []).map((r) => r.name)
    await removeTestTemplates(session, `${TEMPLATE_PREFIX} review2 ${user.key}`)
    for (const row of (await session.request('GET', `/api/v1/email-accounts/?filters=${q({ name: ['like', `${ACCOUNT_PREFIX} review2 ${user.key}%`] })}&fields=${q(['name'])}`)) ?? [])
      await session.request('DELETE', `/api/v1/email-accounts/${encodeURIComponent(row.name)}/`)
    for (const [resource, field] of [['leads', 'first_name'], ['deals', 'organization'], ['notes', 'title'], ['tasks', 'title'], ['contacts', 'first_name'], ['organizations', 'organization_name']]) {
      const items = await names(resource, field)
      if (!items.length) continue
      const result = await session.request('POST', `/api/v1/${resource}/bulk-delete/`, { items, delete_linked: true })
      if (result?.failed?.length) throw new Error(`${resource} not deleted: ${result.failed.map((f) => `${f.name} (${f.message})`).join(', ')}`)
    }
  }
  const asAdmin = async (work) => {
    const session = await apiSession(BASE, admin)
    try {
      return await work(session)
    } finally {
      await session.close()
    }
  }

  const t = {
    ...ctx,
    ctx,
    tag,
    me: user.key === 'administrator' ? 'Administrator' : user.username,
    asAdmin,
    openLead: async (tab, lead = t.lead) => {
      await page.goto(`${BASE}/leads/${lead}`, { waitUntil: 'domcontentloaded' })
      await page.waitForSelector(`[data-tab="${tab}"]`, { timeout: 20000 })
      await page.click(`[data-tab="${tab}"]`)
    },
    /** An organization of the group's own, made through `api`; its name. */
    organization: async (api, suffix) => (await api.request('POST', '/api/v1/organizations/', { organization_name: `${tag} ${suffix}` })).name,
    /** Replace an input's text. */
    fill: async (selector, text) => {
      await page.waitForSelector(selector, { visible: true, timeout: 10000 })
      await page.click(selector, { count: 3 })
      await page.keyboard.type(text)
    },
    /** Click the first element of `selector` whose text is `label` (or starts with it). */
    clickText: async (selector, label) => {
      const find = (sel, text) => [...document.querySelectorAll(sel)].find((el) => el.innerText.trim().startsWith(text))
      await page.waitForFunction(find, { timeout: 15000 }, selector, label)
      await page.evaluate(`(${find})(${JSON.stringify(selector)}, ${JSON.stringify(label)}).click()`)
    },
  }

  await step('set up: a lead of the user’s (API)', () =>
    asAdmin(async (api) => {
      await removeOwn(api)
      forgets.push(addCleanup('the review-fixes-2 test records', () => asAdmin(removeOwn)))
      t.lead = (await api.request('POST', '/api/v1/leads/', { first_name: `${tag} lead`, status: 'New', lead_owner: t.me })).name
    }))
  try {
    if (t.lead) for (const finding of FINDINGS) await finding(t)
  } finally {
    await step('remove the test records', () => runOwnCleanups(forgets))
  }
}

// ------------------------------------------------------------------ 3.14

const hostile = (tag) =>
  [
    '<style>#root{display:none!important}</style>',
    `<p style="position:fixed;inset:0" class="fixed inset-0">${tag} text, <strong>bold words</strong></p>`,
    `<form action="https://${REMOTE_HOST}/"><input name="p"><button>Go</button></form>`,
    `<p><img src="https://${REMOTE_HOST}/picture.png" alt="remote picture"></p>`,
  ].join('')

/** What enters an editor (a template, a signature, a reply's quote, a note) is the narrow list only. */
async function editorContent(t) {
  const { page, step, shot, tag } = t
  const checkEditor = async (selector, remote) => {
    await page.waitForFunction((sel, text) => document.querySelector(sel)?.innerText.includes(text), { timeout: 15000 }, selector, `${tag} text`)
    await sleep(1000)
    const seen = await page.$eval(selector, (el) => ({
      bold: [...el.querySelectorAll('strong')].map((b) => b.innerText).includes('bold words'),
      kept: [...el.querySelectorAll('style, form, input, button, [style], [class*="fixed"]')].map((n) => n.tagName),
      pictures: [...el.querySelectorAll('img:not(.ProseMirror-separator)')].map((img) => img.src),
      app: document.querySelector('#root').getBoundingClientRect().width === innerWidth,
    }))
    if (!seen.bold || seen.kept.length || seen.pictures.length || !seen.app) throw new Error(`the editor: ${JSON.stringify(seen)}`)
    if (remote.length) throw new Error(`${remote.length} request(s) to the other address`)
  }
  const watched = async (work) => {
    const remote = []
    const onRequest = (request) => request.url().includes(REMOTE_HOST) && remote.push(request.url())
    page.on('request', onRequest)
    try {
      await work(remote)
    } finally {
      page.off('request', onRequest)
    }
  }
  const EDITOR = '[data-testid="email-box"] .ProseMirror'
  const template = `${TEMPLATE_PREFIX} review2 ${t.user.key}`
  const note = `${tag} note`

  await step('3.14 set up: a template and a note holding the same markup (API)', () =>
    t.asAdmin(async (api) => {
      await api.request('POST', '/api/v1/email-templates/', { name: template, subject: template, response: hostile(tag), enabled: 1, reference_doctype: 'CRM Lead' })
      await api.request('POST', '/api/v1/notes/', { title: note, content: hostile(tag), reference_doctype: 'CRM Lead', reference_docname: t.lead })
    }))
  await step('3.14 a picked email template enters the composer without its styles, form and remote picture', () =>
    watched(async (remote) => {
      await t.openLead('comments')
      await t.clickText('button', 'Reply')
      await page.waitForSelector(EDITOR, { visible: true, timeout: 15000 })
      await page.click('[data-testid="email-box"] button[aria-label="Insert Email Template"]')
      await page.waitForSelector('[data-testid="email-template-picker"] input', { visible: true, timeout: 10000 })
      await page.type('[data-testid="email-template-picker"] input', template)
      await t.clickText('[data-testid="email-template-card"]', template)
      await checkEditor(EDITOR, remote)
      await shot(page, 'review2-3-14-template')
    }))
  await step('3.14 so does a signature', () =>
    watched(async (remote) => {
      const signature = await intercept(page, '*/api/v1/users/signature/*', () => ({ status: 200, body: { message: hostile(tag) } }))
      try {
        await t.openLead('comments')
        await until('the signature read', () => signature.seen.length)
        await sleep(500)
        await t.clickText('button', 'Reply')
        await page.waitForSelector(EDITOR, { visible: true, timeout: 15000 })
        await checkEditor(EDITOR, remote)
      } finally {
        await signature.stop()
      }
    }))
  await step('3.14 a note opened in Edit Note', () =>
    watched(async (remote) => {
      await t.openLead('notes')
      await t.clickText('[data-note]', note)
      await checkEditor('[role="dialog"] .ProseMirror', remote)
      await shot(page, 'review2-3-14-note')
    }))
  await step('3.14 the quote of a reply enters the composer the same way, after the marker the thread folds at', async () => {
    // Last, and its requests not counted: the thread's own frame loads an email's pictures (VUE_DIVERGENCES 48).
    await t.asAdmin((api) =>
      api.request('POST', '/api/v1/communications/', {
        communication_type: 'Communication',
        communication_medium: 'Email',
        sent_or_received: 'Received',
        reference_doctype: 'CRM Lead',
        reference_name: t.lead,
        subject: `${tag} mail`,
        content: hostile(tag),
        sender: 'zz-verify-review2@example.com',
        recipients: 'zz-verify-review2-to@example.com',
      }),
    )
    await t.openLead('emails')
    await page.waitForSelector('[data-testid="email-entry"] button[aria-label="Reply"]', { timeout: 15000 })
    await page.click('[data-testid="email-entry"] button[aria-label="Reply"]')
    await page.waitForSelector(EDITOR, { visible: true, timeout: 15000 })
    await checkEditor(EDITOR, [])
    if (!(await page.$(`${EDITOR} p.reply-to-content + blockquote`))) throw new Error('no marker before the quote')
  })
}

// ------------------------------------------------------------------ 2.1

/**
 * `docinfo_update` for the lead, of the kind `key` names: `assignments` refreshes the assignees and
 * `like_logs` the document. backend_v2 publishes neither itself (`realtime-events`).
 */
const PUBLISH_DOCINFO = `
import os
from core import realtime
name = os.environ["R2_LEAD"]
doc = {"name": "zz-review2", "reference_doctype": "CRM Lead", "reference_name": name}
realtime.publish_to_doc("CRM Lead", name, "docinfo_update", {"doc": doc, "key": os.environ["R2_KEY"], "action": "add"})
`

/** Assign To changes only what the user changed, and opens only once the assignees are read. */
async function assignTo(t) {
  const { page, step, shot } = t
  const other = t.me === 'grace@example.com' ? 'ada@example.com' : 'grace@example.com'
  const assigned = () => t.asAdmin((api) => api.request('GET', `/api/v1/leads/${t.lead}/assigned-users/`))
  await step('2.1 someone assigned while the panel is open stays assigned when it closes', async () => {
    await t.openLead('comments')
    await page.waitForSelector('[data-testid="assign-to"] button:not([disabled])', { timeout: 15000 })
    // The owner's assignment is drawn by name.
    await page.waitForFunction(() => document.querySelector('[data-testid="assign-to"]').innerText.trim() !== 'Assign To', { timeout: 15000 })
    const sent = await intercept(page, '*/remove-assignments/*', () => null)
    try {
      await page.click('[data-testid="assign-to"]')
      await page.waitForSelector(`[data-testid="assign-to-panel"] [data-assignee="${t.me}"]`, { timeout: 5000 })
      await t.asAdmin((api) => api.request('POST', `/api/v1/leads/${t.lead}/assign/`, { assign_to: [other] }))
      await backendShellAsync(PUBLISH_DOCINFO, { R2_LEAD: t.lead, R2_KEY: 'assignments' })
      await page.waitForFunction(() => document.querySelectorAll('[data-testid="assign-to"] [data-name]').length === 2, { timeout: 15000 })
      await page.keyboard.press('Escape')
      await page.waitForSelector('[data-testid="assign-to-panel"]', { hidden: true, timeout: 5000 })
      await sleep(1500)
      const users = await assigned()
      if (sent.seen.length || !users.includes(other) || !users.includes(t.me)) throw new Error(`${sent.seen.length} removal(s) sent; assigned: ${users.join(', ')}`)
      await shot(page, 'review2-2-1-assignees')
    } finally {
      await sent.stop()
    }
  })
  await step('2.1 Assign To does not open before the assignees are read', async () => {
    let release
    const held = new Promise((resolve) => (release = resolve))
    const read = await intercept(page, '*/assigned-users/*', () => held.then(() => null))
    try {
      await page.goto(`${t.BASE}/leads/${t.lead}`, { waitUntil: 'domcontentloaded' })
      await page.waitForSelector('[data-testid="assign-to"]', { timeout: 20000 })
      await until('the assignees read', () => read.seen.length)
      await page.click('[data-testid="assign-to"]')
      await sleep(500)
      if (await page.$('[data-testid="assign-to-panel"]')) throw new Error('the panel opened')
      release()
      await page.waitForFunction(() => document.querySelectorAll('[data-testid="assign-to"] [data-name]').length === 2, { timeout: 15000 })
      await page.click('[data-testid="assign-to"]')
      await page.waitForSelector(`[data-testid="assign-to-panel"] [data-assignee="${other}"]`, { timeout: 5000 })
      await page.keyboard.press('Escape')
    } finally {
      release()
      await read.stop()
    }
  })
}

// ------------------------------------------------------------------ 1.3

/** While refreshes answer 502 the user stays signed in; once they are answered again so are the requests. */
async function refreshUnavailable(t) {
  const { step, shot, problems } = t
  await step('1.3 a refresh the server cannot answer keeps the user signed in, and the next request refreshes', async () => {
    // A tab of its own: every request in it is refused on purpose, which the run's watch would count.
    await t.page.goto(`${t.BASE}/src/index.css`)
    const tab = await t.page.browserContext().newPage()
    let down = true
    let refresh = null
    try {
      await tab.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 })
      tab.on('pageerror', (error) => problems.push(`pageerror (1.3): ${error.message}`))
      await tab.goto(`${t.BASE}/notifications`, { waitUntil: 'domcontentloaded' })
      await tab.waitForSelector('[data-testid="user-full-name"]', { timeout: 20000 })
      await sleep(1500)
      refresh = await intercept(tab, '*/api/v1/auth/token/refresh/*', () => (down ? { status: 502, body: {} } : null))
      const stored = () => tab.evaluate(() => localStorage.getItem('crm:refresh_token'))
      const before = await stored()
      // Past its `exp`, which backend_v2 refuses; the refresh token stays the real one.
      await tab.evaluate(() => {
        const [header, payload, signature] = localStorage.getItem('crm:access_token').split('.')
        const claims = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')))
        claims.exp = Math.floor(Date.now() / 1000) - 60
        const encoded = btoa(JSON.stringify(claims)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
        localStorage.setItem('crm:access_token', `${header}.${encoded}.${signature}`)
      })
      const visit = (href) => tab.evaluate((to) => document.querySelector(`aside a[href="${to}"]`).click(), href)
      await visit('/contacts/view')
      await until('the refresh', () => refresh.seen.length)
      await sleep(1000)
      const at = await tab.evaluate(() => ({ path: location.pathname, shell: Boolean(document.querySelector('[data-testid="user-full-name"]')) }))
      if (!at.shell || !at.path.startsWith('/contacts/view')) throw new Error(`the page: ${JSON.stringify(at)}`)
      if (!before || (await stored()) !== before) throw new Error('the stored refresh token changed or is gone')
      await tab.bringToFront()
      await shot(tab, 'review2-1-3-signed-in')
      down = false
      await visit('/organizations/view')
      await until('a new pair', async () => ![null, before].includes(await stored()))
      await tab.waitForSelector('table thead, [data-testid="list-empty"]', { timeout: 15000 })
    } finally {
      await refresh?.stop()
      await tab.close().catch(() => {})
      await t.page.bringToFront()
      await t.page.goto(`${t.BASE}/notifications`, { waitUntil: 'domcontentloaded' })
      t.ctx.signedIn = await t.page.waitForSelector('[data-testid="user-full-name"]', { timeout: 15000 }).then(() => true, () => false)
    }
  })
}

// ------------------------------------------------------------------ 2.4

/** A reload of the open record that fails keeps the screen, and what is typed on it. */
async function failedReload(t) {
  const { page, step, shot } = t
  const sentence = 'ZZ verify review2: the document could not be read'
  await step(
    '2.4 a failed reload of the open record is a toast: the screen and the comment being typed stay',
    async () => {
      await t.openLead('comments')
      await page.waitForSelector('[data-testid="open-comment-box"]', { visible: true, timeout: 15000 })
      await page.click('[data-testid="open-comment-box"]')
      await page.waitForSelector('[data-testid="comment-box"] .ProseMirror', { visible: true, timeout: 15000 })
      await page.click('[data-testid="comment-box"] .ProseMirror')
      await page.keyboard.type('Half a sentence')
      await sleep(1500)
      const reads = await intercept(page, `*/api/v1/leads/${t.lead}/`, (request, n) =>
        request.method === 'GET' && n === 1
          ? { status: 500, body: { exc_type: 'ValidationError', _server_messages: JSON.stringify([JSON.stringify({ message: sentence })]) } }
          : null,
      )
      try {
        await backendShellAsync(PUBLISH_DOCINFO, { R2_LEAD: t.lead, R2_KEY: 'like_logs' })
        await until('the document read again', () => reads.seen.length)
        await page.waitForFunction((text) => [...document.querySelectorAll('[data-sonner-toast]')].some((el) => el.innerText.includes(text)), { timeout: 5000 }, sentence)
        const typed = await page.$eval('[data-testid="comment-box"] .ProseMirror', (el) => el.innerText).catch(() => null)
        if (!typed?.includes('Half a sentence')) throw new Error(`the comment box: ${JSON.stringify(typed)}`)
        await shot(page, 'review2-2-4-screen-kept')
      } finally {
        await reads.stop()
      }
    },
    { expect: [{ status: 500, path: `/api/v1/leads/${t.lead}/` }] },
  )
}

// ------------------------------------------------------------------ 2.3

/**
 * The Data tab puts a picked status's probability into the form, and one typed after it is saved. The
 * stock deal layout has no Status, so the layout's answer gains it in the browser, not in the database.
 */
async function statusProbability(t) {
  const { page, step, shot } = t
  const status = 'Negotiation'
  await step('2.3 a status picked in the Data tab brings its probability at once; one typed after it is what Save sends', async () => {
    const { deal, expected, layout } = await t.asAdmin(async (api) => ({
      deal: (await api.request('POST', '/api/v1/deals/', { status: 'Qualification', deal_owner: t.me, organization: await t.organization(api, 'deal org') })).name,
      expected: Number((await api.request('GET', `/api/v1/deal-statuses/value/?fieldname=probability&filters=${q({ name: status })}`)).probability),
      layout: await api.request('GET', `/api/v1/fields-layouts/layout/?doctype=${q('CRM Deal')}&type=${q('Data Fields')}`),
    }))
    layout[0].sections[0].columns[0].fields.unshift({ fieldname: 'status', fieldtype: 'Link', label: 'Status', options: 'CRM Deal Status' })
    const layouts = await intercept(page, '*/api/v1/fields-layouts/layout/*', (request) =>
      request.url.includes('Data') && request.url.includes('Fields') ? { status: 200, body: { message: layout } } : null,
    )
    const probability = '[data-testid="data-tab"] [data-field="probability"] input'
    try {
      await page.goto(`${t.BASE}/deals/${deal}`, { waitUntil: 'domcontentloaded' })
      await page.waitForSelector('[data-tab="data"]', { timeout: 20000 })
      await page.click('[data-tab="data"]')
      await page.waitForSelector(probability, { timeout: 15000 })
      await page.click('[data-testid="data-tab"] [data-field="status"] button')
      await page.waitForSelector('[data-radix-popper-content-wrapper] input', { timeout: 5000 })
      await page.type('[data-radix-popper-content-wrapper] input', status)
      await t.clickText('[data-radix-popper-content-wrapper] li button', status)
      const shown = () => page.$eval(probability, (input) => parseFloat(input.value))
      await until(`the probability ${expected} in the form`, async () => (await shown()) === expected)
      await shot(page, 'review2-2-3-probability')
      await page.click(probability, { count: 3 })
      await page.keyboard.type('42')
      await page.keyboard.press('Tab')
      const saved = page.waitForResponse((r) => r.request().method() === 'PATCH' && new URL(r.url()).pathname === `/api/v1/deals/${deal}/`, { timeout: 15000 })
      await t.clickText('[data-testid="data-tab"] button', 'Save')
      const response = await saved
      if (!response.ok()) throw new Error(`the save answered ${response.status()}`)
      const stored = await t.asAdmin((api) => api.request('GET', `/api/v1/deals/${deal}/`))
      if (stored.status !== status || Number(stored.probability) !== 42) throw new Error(`stored: ${stored.status}, ${stored.probability}`)
    } finally {
      await layouts.stop()
    }
  })
}

// ------------------------------------------------------------- 4.1, 4.2, 4.3

const COLUMNS = {
  lead_name: { label: 'Name', type: 'Data', key: 'lead_name', width: '12rem' },
  status: { label: 'Status', type: 'Select', key: 'status', width: '8rem' },
  email: { label: 'Email', type: 'Data', key: 'email', width: '12rem' },
  mobile_no: { label: 'Mobile No', type: 'Data', key: 'mobile_no', width: '11rem' },
}
const ROWS = ['name', 'lead_name', 'status', 'email', 'mobile_no', 'modified', '_assign']

/** Column changes: a public view's own, each built on the last, and Reset Changes per view. */
async function columnChanges(t) {
  const { page, BASE, step, shot, tag } = t
  const heads = () => page.$$eval('table thead th', (ths) => ths.map((th) => th.innerText.trim()).filter(Boolean))
  const waitHeads = async (wanted) => {
    let seen = []
    await until(`the columns ${wanted.join(', ')}`, async () => (seen = await heads()).join() === wanted.join(), 8000).catch((error) => {
      throw new Error(`${error.message}; shown: ${seen.join(', ')}`)
    })
  }
  const settled = async () => {
    await page.waitForSelector('table thead', { timeout: 20000 })
    await page.waitForNetworkIdle({ idleTime: 600, timeout: 15000 }).catch(() => {})
  }
  const removeColumn = async (label) => {
    if (!(await page.$('[data-testid="columns-popover"]'))) await page.click('[data-testid="columns-button"]')
    await page.waitForSelector(`[data-testid="columns-popover"] button[aria-label="Remove ${label}"]`, { timeout: 5000 })
    await page.$eval(`[data-testid="columns-popover"] button[aria-label="Remove ${label}"]`, (button) => button.click())
  }
  const closeMenu = async () => {
    await page.keyboard.press('Escape')
    await page.waitForSelector('[data-testid="columns-popover"]', { hidden: true, timeout: 5000 })
  }
  /** Another view opened inside the app, as the sidebar does. */
  const switchTo = async (key) => {
    const entry = `aside [data-sidebar-entry="${tag} ${key}"]`
    await page.waitForSelector(entry, { timeout: 10000 })
    await page.$eval(entry, (el) => el.closest('a').click())
    // The router quotes a view's name that reads as a number.
    await until('the view in the address', async () => (await page.evaluate(() => new URL(location.href).searchParams.get('view')))?.replace(/"/g, '') === views[key])
    await settled()
  }
  const views = {}
  await step('4.1 set up: two public views of the leads list (API)', () =>
    t.asAdmin(async (api) => {
      for (const [key, columns] of [['A', ['lead_name', 'status', 'email']], ['B', ['lead_name', 'status', 'mobile_no']]]) {
        const { name } = await api.request('POST', '/api/v1/view-settings/create-view/', {
          view: {
            doctype: 'CRM Lead',
            label: `${tag} ${key}`,
            type: 'list',
            route_name: 'Leads',
            filters: { lead_name: ['like', `%${tag}%`] },
            columns: columns.map((column) => COLUMNS[column]),
            rows: ROWS,
          },
        })
        await api.request('POST', `/api/v1/view-settings/${name}/public/`, { value: true })
        views[key] = String(name)
      }
    }))
  const openView = async (key) => {
    await page.goto(`${BASE}/leads/view/list?view=${views[key]}`, { waitUntil: 'domcontentloaded' })
    await settled()
  }

  await step('4.1 a column removed on a public view and not saved is not taken to the next view, nor back again', async () => {
    await openView('A')
    await waitHeads(['Name', 'Status', 'Email'])
    await removeColumn('Status')
    await waitHeads(['Name', 'Email'])
    await closeMenu()
    await switchTo('B')
    await waitHeads(['Name', 'Status', 'Mobile No'])
    if (await page.$('[data-testid="view-changed"]')) throw new Error('the second view offers to save changes')
    await shot(page, 'review2-4-1-second-view')
    await switchTo('A')
    await waitHeads(['Name', 'Status', 'Email'])
  })

  await step('4.3 Reset Changes puts back the columns of the view on screen, not the one before it', async () => {
    const reset = () =>
      page.evaluate(() => [...document.querySelectorAll('[data-testid="columns-popover"] button')].some((b) => b.innerText.trim() === 'Reset Changes'))
    await openView('A')
    await waitHeads(['Name', 'Status', 'Email'])
    await removeColumn('Status')
    await waitHeads(['Name', 'Email'])
    await closeMenu()
    await switchTo('B')
    await waitHeads(['Name', 'Status', 'Mobile No'])
    await page.click('[data-testid="columns-button"]')
    await page.waitForSelector('[data-testid="columns-popover"]', { timeout: 5000 })
    if (await reset()) throw new Error('Reset Changes is offered on a view nothing was changed on')
    await removeColumn('Status')
    await waitHeads(['Name', 'Mobile No'])
    await shot(page, 'review2-4-3-reset-changes')
    await t.clickText('[data-testid="columns-popover"] button', 'Reset Changes')
    await waitHeads(['Name', 'Status', 'Mobile No'])
    await closeMenu()
  })
  await step('4.2 two columns removed while the first save is on its way are both removed, and saved', async () => {
    const mine = await apiSession(BASE, t.user)
    try {
      const before = await snapshotViews(mine.request, t.me)
      const forget = addCleanup('the review-fixes-2 leads columns', async () => {
        const session = await apiSession(BASE, t.user)
        try {
          await restoreViews(session.request, t.me, before)
        } finally {
          await session.close()
        }
      })
      let release
      const held = new Promise((resolve) => (release = resolve))
      try {
        await mine.request('POST', '/api/v1/view-settings/standard-view/', {
          view: { doctype: 'CRM Lead', type: 'list', label: 'List', route_name: 'Leads', filters: { lead_name: ['like', `%${tag}%`] }, columns: Object.values(COLUMNS), rows: ROWS },
        })
        await page.goto(`${BASE}/leads/view/list`, { waitUntil: 'domcontentloaded' })
        await settled()
        await waitHeads(['Name', 'Status', 'Email', 'Mobile No'])
        const writes = await intercept(page, '*/api/v1/view-settings/standard-view/*', (_request, n) => (n === 1 ? held.then(() => null) : null), 'Response')
        try {
          await removeColumn('Status')
          await until('the first save', () => writes.seen.length)
          await removeColumn('Email')
          await sleep(300)
          release()
          await until('two saves', () => writes.seen.length === 2)
          await waitHeads(['Name', 'Mobile No'])
          await settled()
          await waitHeads(['Name', 'Mobile No'])
        } finally {
          release()
          await writes.stop()
        }
        const stored = [...(await snapshotViews(mine.request, t.me)).values()].find((view) => view.is_standard && view.dt === 'CRM Lead' && (view.type || 'list') === 'list')
        const keys = JSON.parse(stored.columns).map((column) => column.key).join()
        if (keys !== 'lead_name,mobile_no') throw new Error(`stored: ${keys}`)
        await closeMenu()
        await shot(page, 'review2-4-2-both-removed')
      } finally {
        await runOwnCleanups([forget])
      }
    } finally {
      await mine.close()
    }
  })
}

// ------------------------------------------------------------------ 5.1

/** A save that renames and whose second step is refused can be pressed again: it goes to the new name. */
async function renameThenRefused(t) {
  if (t.user.key !== 'administrator') return
  const { page, BASE, step, shot } = t
  const sentence = 'ZZ verify review2: refused once'
  const cases = [
    {
      what: 'an email template',
      resource: 'email-templates',
      name: `${TEMPLATE_PREFIX} review2 ${t.user.key} rename`,
      record: { subject: 'before', response: '<p>text</p>', enabled: 1, reference_doctype: 'CRM Lead' },
      open: async (name) => {
        await page.waitForSelector('[data-testid="email-templates"] .truncate', { timeout: 15000 })
        // Drawn only over a list long enough to search.
        if (await page.$('input[aria-label="Search Template"]')) await t.fill('input[aria-label="Search Template"]', name)
        await t.clickText('[data-testid="email-templates"] .truncate', name)
      },
      form: '[data-testid="email-template-edit"]',
      nameInput: 'input[name="name"]',
      change: (form) => t.fill(`${form} input[name="subject"]`, 'after'),
      save: 'Save',
      stored: (row) => row.subject === 'after',
    },
    {
      what: 'an email account',
      resource: 'email-accounts',
      name: `${ACCOUNT_PREFIX} review2 ${t.user.key}`,
      record: { email_id: 'zz-verify-review2@verify.invalid', service: 'GMail', enable_incoming: 0, enable_outgoing: 0, default_incoming: 1, default_outgoing: 0 },
      open: (name) => page.waitForSelector(`[data-account="${name}"]`, { timeout: 15000 }).then((row) => row.click()),
      form: '[data-testid="email-account-edit"]',
      nameInput: 'input[name="email_account_name"]',
      change: (form) => page.click(`${form} [data-field="default_incoming"] [role="checkbox"]`),
      save: 'Update Account',
      stored: (row) => !row.default_incoming,
    },
  ]
  for (const c of cases) {
    const renamed = `${c.name} new`
    const base = `/api/v1/${c.resource}/`
    await step(
      `5.1 ${c.what} renamed and changed, the change refused once: Save again stores it under the new name`,
      async () => {
        await t.asAdmin((api) => api.request('POST', base, { ...c.record, [c.resource === 'email-accounts' ? 'email_account_name' : 'name']: c.name }))
        await page.goto(`${BASE}/settings/${c.resource}`, { waitUntil: 'domcontentloaded' })
        await c.open(c.name)
        await page.waitForSelector(c.form, { timeout: 10000 })
        await t.fill(`${c.form} ${c.nameInput}`, renamed)
        await c.change(c.form)
        let refused = 0
        const writes = await intercept(page, `*${base}*`, (request) =>
          request.method === 'PATCH' && !refused++
            ? { status: 417, body: { exc_type: 'ValidationError', _server_messages: JSON.stringify([JSON.stringify({ message: sentence })]) } }
            : null,
        )
        try {
          await t.clickText(`${c.form} button`, c.save)
          await page.waitForFunction((sel) => document.querySelector(`${sel} [role="alert"]`)?.innerText, { timeout: 10000 }, c.form)
          await shot(page, `review2-5-1-refused-${c.resource}`)
          await t.clickText(`${c.form} button`, c.save)
          await page.waitForSelector(c.form, { hidden: true, timeout: 10000 }).catch(async () => {
            throw new Error(`the form is still open: ${await page.$eval(`${c.form} [role="alert"]`, (el) => el.innerText).catch(() => 'no message')}`)
          })
        } finally {
          await writes.stop()
        }
        const row = await t.asAdmin((api) => api.request('GET', `${base}${encodeURIComponent(renamed)}/`))
        if (!c.stored(row)) throw new Error('the change is not stored under the new name')
      },
      { expect: [{ status: 417, path: `${base}${encodeURIComponent(renamed)}/` }] },
    )
  }
}

// ------------------------------------------------------------------ 6.1

/**
 * The call panel after a save half refused, and after words typed during a save. As in
 * `realtime-call-panel`, no provider is on and none is asked: Exotel is answered on in the browser,
 * the call's event comes from the backend's shell, and here the note's and task's requests are
 * answered in the browser too, so nothing is stored.
 */
async function callPanelSave(t) {
  const { page, BASE, step, shot } = t
  const button = () => page.$eval('[data-testid="call-save"]', (el) => el.innerText.trim()).catch(() => '')
  const waitButton = (want) =>
    until(`the button "${want}"`, async () => (await button()) === want, 5000).catch(async () => {
      throw new Error(`the footer offers "${await button()}", not "${want}"`)
    })
  // The refusal's toast lies over the panel's foot for a moment, so the button is pressed in the DOM.
  const press = () => page.$eval('[data-testid="call-save"]', (el) => el.click())
  const path = `/api/v1/call-logs/ZZverify-R2-${t.user.key}/`
  await step(
    '6.1 the call panel offers Update for a refused task, and for a note typed on during its save',
    async () => {
      const wrong = wrongFlags(backendShell(FLAGS).split('\n').pop())
      if (wrong) throw new Error(wrong)
      const socket = await watchRealtimeSocket(page)
      const telephony = await answerTelephony(page)
      telephony.exotel = true
      let release
      const held = new Promise((resolve) => (release = resolve))
      let tasks = 0
      let notes = 0
      const saves = await intercept(page, `*${path}*`, async (request) => {
        if (request.url.includes('/add-task/')) {
          tasks += 1
          return tasks === 1 ? { status: 417, body: refusalBody('ZZ verify review2: refused once') } : { status: 200, body: { message: { name: 'ZZ-TASK' } } }
        }
        notes += 1
        if (notes === 2) await held
        return { status: 200, body: { message: { name: 'ZZ-NOTE' } } }
      })
      try {
        await page.goto(`${BASE}/notifications`, { waitUntil: 'domcontentloaded' })
        await until('the socket', () => socket.liveSocket())
        await sleep(1500)
        const call = { CallSid: `ZZverify-R2-${t.user.key}`, EventType: 'Dial', Direction: 'incoming', Status: 'busy', CallFrom: '+15550990099', From: '+15550990099', AgentEmail: t.me }
        await backendShellAsync(PUBLISH, { CP_MESSAGE: JSON.stringify(call) })
        await page.waitForSelector('[data-testid="call-note-button"]', { visible: true, timeout: 10000 })
        await page.click('[data-testid="call-note-button"]')
        const editor = '[data-testid="call-note"] .ProseMirror'
        await page.waitForSelector(editor, { visible: true, timeout: 15000 })
        await page.click(editor)
        await page.keyboard.type('Wants a demo')
        await page.click('[data-testid="call-task-button"]')
        await page.waitForSelector('[data-testid="call-task-title"]', { timeout: 5000 })
        await page.type('[data-testid="call-task-title"]', 'Send the quote')
        await waitButton('Save')
        await press()
        await until('both answers', () => tasks === 1 && notes === 1)
        await sleep(800)
        await waitButton('Update')
        await shot(page, 'review2-6-1-update-offered')
        await page.click('[data-testid="call-note-button"]')
        await page.waitForSelector(editor, { visible: true, timeout: 5000 })
        await press()
        await until('the second save', () => notes === 2 && tasks === 2)
        await page.click(editor)
        await page.keyboard.press('End')
        await page.keyboard.type(' on Friday')
        release()
        await sleep(800)
        await waitButton('Update')
        await press()
        await until('the third save', () => notes === 3)
        await waitButton('')
        const last = JSON.parse(saves.seen.filter((r) => r.url.includes('/add-note/')).pop().postData)
        if (!JSON.stringify(last).includes('Wants a demo on Friday')) throw new Error('the last note sent lacks the words typed')
        if (telephony.calls.length) throw new Error('the call route was asked')
      } finally {
        release()
        await saves.stop()
        await telephony.stop()
        await socket.detach()
        await page.goto(`${BASE}/notifications`, { waitUntil: 'domcontentloaded' })
      }
    },
    { expect: [{ status: 417, path: `${path}add-task/` }] },
  )
}

// ------------------------------------------------------------------ 2.2

/** Moving between lists inside the app, so that what one of them read stays read, and what a list shows. */
function listTools({ page, tag }) {
  const listOf = (route, field) => `${route}?filters=${q([{ fieldname: field, operator: 'like', value: `%${tag}%` }])}`
  /** Opened inside the app: the page is not loaded again, so what was read stays read. */
  const go = (path) => page.evaluate((to) => window.history.pushState({}, '', to), path)
  const listText = () => page.$eval('[data-testid="list-body"]', (el) => el.innerText).catch(() => '')
  /** The list on screen has (or has not) `text`; a stale one is given the time to be read again. */
  const lists = async (text, wanted) => {
    await page.waitForSelector('[data-testid="list-body"]', { timeout: 15000 })
    await until(`the list ${wanted ? 'showing' : 'without'} "${text}"`, async () => {
      const shown = await listText()
      return shown && !shown.includes('Loading') && shown.includes(text) === wanted
    }, 8000)
  }
  return { listOf, go, lists }
}

/** The delete dialog gone through: what links to the record first, then the record. */
async function deleteWithLinked({ page, clickText }, doctype) {
  const dialog = '[data-testid="delete-dialog"]'
  // Delete is there, disabled, until what links to the record has been read.
  const ready = (sel) => [...document.querySelectorAll(`${sel} button`)].some((b) => ['Delete', 'Delete All'].includes(b.innerText.trim()) && !b.disabled)
  await page.waitForFunction(ready, { timeout: 10000 }, dialog)
  if ((await page.$eval(dialog, (el) => el.innerText)).includes('Delete All')) {
    await clickText(`${dialog} button`, 'Delete All')
    await clickText(`${dialog} button`, 'Delete Linked Item')
    await page.waitForFunction((sel, type) => document.querySelector(sel)?.innerText.includes(`Are you sure you want to delete ${type}`), { timeout: 10000 }, dialog, doctype)
  }
  const confirm = (sel) => [...document.querySelectorAll(`${sel} button`)].find((b) => b.innerText.trim() === 'Delete' && !b.disabled)
  await page.waitForFunction(confirm, { timeout: 10000 }, dialog)
  await page.evaluate(`(${confirm})(${JSON.stringify(dialog)}).click()`)
}

/** Lists read a moment ago, opened again after a record was deleted, renamed or changed on its screen. */
async function staleLists(t) {
  const { page, BASE, step, shot, tag } = t
  const { listOf, go, lists } = listTools(t)
  const LEADS = listOf('/leads/view/list', 'lead_name')
  const DEALS = listOf('/deals/view/list', 'organization')
  const CONTACTS = listOf('/contacts/view/list', 'full_name')
  const toast = (text) =>
    page.waitForFunction((wanted) => [...document.querySelectorAll('[data-sonner-toast]')].some((el) => el.innerText.includes(wanted)), { timeout: 10000 }, text)
  const r = {}
  await step('2.2 set up: a lead, a deal of an organization, a contact with two emails (API)', () =>
    t.asAdmin(async (api) => {
      r.gone = (await api.request('POST', '/api/v1/leads/', { first_name: `${tag} gone`, status: 'New', lead_owner: t.me })).name
      r.org = await t.organization(api, 'org before')
      r.deal = (await api.request('POST', '/api/v1/deals/', { status: 'Qualification', deal_owner: t.me, organization: r.org })).name
      r.first = `zz-review2-${t.user.key}-first@example.com`
      r.second = `zz-review2-${t.user.key}-second@example.com`
      r.contact = (
        await api.request('POST', '/api/v1/contacts/', {
          first_name: `${tag} person`,
          email_ids: [{ email_id: r.first, is_primary: 1 }, { email_id: r.second, is_primary: 0 }],
        })
      ).name
    }))
  if (!r.contact) return

  const goneRoutes = ['', 'permissions/'].map((end) => ({ status: 404, path: `/api/v1/leads/${r.gone}/${end}` }))
  await step(
    '2.2 a lead deleted from its screen is gone from the list read before, and its address no longer opens it',
    async () => {
      await page.goto(`${BASE}${LEADS}`, { waitUntil: 'domcontentloaded' })
      await lists(`${tag} gone`, true)
      await go(`/leads/${r.gone}`)
      await page.waitForSelector('[data-testid="delete-record"]', { visible: true, timeout: 15000 })
      await page.click('[data-testid="delete-record"]')
      // A read sent before the delete was answered is the open screen's own.
      const asked = []
      let deleted = false
      const onResponse = (response) => {
        if (response.request().method() === 'DELETE') deleted = true
      }
      const onRequest = (request) => deleted && new URL(request.url()).pathname.startsWith(`/api/v1/leads/${r.gone}/`) && request.method() === 'GET' && asked.push(request.url())
      page.on('request', onRequest)
      page.on('response', onResponse)
      await deleteWithLinked(t, 'CRM Lead')
      await page.waitForFunction(() => location.pathname.startsWith('/leads/view'), { timeout: 10000 })
      await go(LEADS)
      await lists(`${tag} gone`, false)
      page.off('request', onRequest)
      page.off('response', onResponse)
      if (asked.length) throw new Error(`the deleted lead was asked for again: ${asked.join(', ')}`)
      await shot(page, 'review2-2-2-list-after-delete')
      // Both reads are refused, and both belong to this step.
      const refused = goneRoutes.map(({ path }) => page.waitForResponse((response) => new URL(response.url()).pathname === path, { timeout: 10000 }))
      await go(`/leads/${r.gone}`)
      await page.waitForFunction(() => document.body.innerText.includes('Document not found'), { timeout: 10000 })
      await Promise.all(refused)
    },
    { expect: goneRoutes },
  )

  await step('2.2 an organization renamed on its screen has its new name in the deals list and on the deal', async () => {
    const renamed = `${tag} org after`
    await page.goto(`${BASE}${DEALS}`, { waitUntil: 'domcontentloaded' })
    await lists(r.org, true)
    await go(`/deals/${r.deal}`)
    const shown = (name) => page.waitForFunction((want) => document.querySelector('[data-testid="record-aside"]')?.innerText.includes(want), { timeout: 8000 }, name)
    await shown(r.org)
    await go(`/organizations/${encodeURIComponent(r.org)}`)
    await t.fill('[data-field="organization_name"] input', renamed)
    await page.keyboard.press('Enter')
    await page.waitForFunction((org) => decodeURIComponent(location.pathname) === `/organizations/${org}`, { timeout: 10000 }, renamed)
    await go(DEALS)
    await lists(renamed, true)
    await lists(r.org, false)
    await shot(page, 'review2-2-2-list-after-rename')
    await go(`/deals/${r.deal}`)
    await shown(renamed)
  })

  await step('2.2 a contact added to a deal has the deal on its own screen', async () => {
    await page.goto(`${BASE}/contacts/${encodeURIComponent(r.contact)}`, { waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => document.querySelector('[data-testid="tab-count-deals"]')?.innerText.trim() === '0', { timeout: 15000 })
    await go(`/deals/${r.deal}`)
    await page.waitForSelector('[data-testid="add-deal-contact"]', { visible: true, timeout: 15000 })
    await page.click('[data-testid="add-deal-contact"]')
    await page.waitForSelector('[data-radix-popper-content-wrapper] input', { timeout: 5000 })
    await page.type('[data-radix-popper-content-wrapper] input', `${tag} person`)
    await t.clickText('[data-radix-popper-content-wrapper] li button', `${tag} person`)
    await toast('Contact Added')
    await go(`/contacts/${encodeURIComponent(r.contact)}`)
    await page.waitForFunction(() => document.querySelector('[data-testid="tab-count-deals"]')?.innerText.trim() === '1', { timeout: 8000 })
  })

  await step('2.2 another primary email chosen on a contact is in the contacts list', async () => {
    await page.goto(`${BASE}${CONTACTS}`, { waitUntil: 'domcontentloaded' })
    await lists(r.first, true)
    await go(`/contacts/${encodeURIComponent(r.contact)}`)
    await page.waitForSelector('[data-testid="contact-email"]', { visible: true, timeout: 15000 })
    await page.click('[data-testid="contact-email"]')
    const option = `[data-testid="contact-email-list"] [data-value="${r.second}"] [role="button"]`
    await page.waitForSelector(option, { timeout: 10000 })
    await page.click(option)
    await page.waitForFunction((want) => document.querySelector('[data-testid="contact-email"]')?.innerText.includes(want), { timeout: 10000 }, r.second)
    await page.keyboard.press('Escape')
    await go(CONTACTS)
    await lists(r.second, true)
  })
}

// ------------------------------------------------------------------ 4.9

/** The other lists after a lead is deleted from its list with what links to it, and after a conversion. */
async function otherLists(t) {
  const { page, BASE, step, shot, tag } = t
  const { listOf, go, lists } = listTools(t)
  const r = {}
  await step('4.9 set up: a lead with a task, and one to convert (API)', () =>
    t.asAdmin(async (api) => {
      r.linked = (await api.request('POST', '/api/v1/leads/', { first_name: `${tag} linked`, status: 'New', lead_owner: t.me })).name
      await api.request('POST', '/api/v1/tasks/', { title: `${tag} task`, reference_doctype: 'CRM Lead', reference_docname: r.linked, assigned_to: t.me })
      r.convert = (await api.request('POST', '/api/v1/leads/', { first_name: `${tag} convert`, status: 'New', lead_owner: t.me, organization: `${tag} convert org` })).name
    }))
  if (!r.convert) return

  await step('4.9 a lead deleted from the list with its task: the task is gone from the tasks list read before', async () => {
    const TASKS = listOf('/tasks/view/list', 'title')
    await page.goto(`${BASE}${TASKS}`, { waitUntil: 'domcontentloaded' })
    await lists(`${tag} task`, true)
    await go(listOf('/leads/view/list', 'lead_name'))
    const box = `button[aria-label="Select ${r.linked}"]`
    await page.waitForSelector(box, { visible: true, timeout: 15000 })
    await page.click(box)
    await page.click('button[aria-label="Bulk actions"]')
    await t.clickText('[data-testid="bulk-actions-menu"] [role="menuitem"]', 'Delete')
    await deleteWithLinked(t, 'CRM Lead')
    await lists(`${tag} linked`, false)
    await go(TASKS)
    await lists(`${tag} task`, false)
    await shot(page, 'review2-4-9-tasks')
  })
  await step('4.9 a lead converted to a deal: its contact is in the contacts list read before', async () => {
    const CONTACTS = listOf('/contacts/view/list', 'full_name')
    await page.goto(`${BASE}${CONTACTS}`, { waitUntil: 'domcontentloaded' })
    await lists(`${tag} convert`, false)
    await go(`/leads/${r.convert}`)
    await page.waitForSelector('[data-testid="convert-to-deal"]', { visible: true, timeout: 15000 })
    await page.click('[data-testid="convert-to-deal"]')
    await page.waitForFunction(() => document.querySelector('[data-testid="convert-dialog"]')?.innerText.includes('Status'), { timeout: 10000 })
    await t.clickText('[data-testid="convert-dialog"] button', 'Convert')
    await page.waitForFunction(() => /^\/deals\/CRM-DEAL/.test(location.pathname), { timeout: 15000 })
    await go(CONTACTS)
    await lists(`${tag} convert`, true)
  })
}

// ------------------------------------------------------------------ 3.3

/** A comment edited on its record keeps its picture and its mention. */
async function editedComment(t) {
  const { page, step, shot, tag } = t
  const PICTURE =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
  await step('3.3 a comment edited on its record keeps its picture and its mention', async () => {
    const mine = await apiSession(t.BASE, t.user)
    try {
      await mine.request('POST', `/api/v1/leads/${t.lead}/comments/`, {
        content: `<p>${tag} words <span class="mention" data-type="mention" data-id="${t.me}" data-label="${t.me}">@${t.me}</span> please</p><p><img src="${PICTURE}" alt="dot"></p>`,
      })
    } finally {
      await mine.close()
    }
    await t.openLead('comments')
    const comment = '[data-testid="comment"]'
    await page.waitForSelector(`${comment} button[aria-label="Comment actions"]`, { visible: true, timeout: 15000 })
    await page.click(`${comment} button[aria-label="Comment actions"]`)
    await t.clickText('[role="menuitem"]', 'Edit')
    const editor = `${comment} .ProseMirror`
    await page.waitForSelector(editor, { visible: true, timeout: 15000 })
    await page.waitForSelector(`${editor} span[data-type="mention"]`, { timeout: 5000 })
    await page.waitForSelector(`${editor} img[alt="dot"]`, { timeout: 5000 })
    // On the first word: a click on the mention selects it, and typing would replace it.
    await page.click(`${editor} p`, { offset: { x: 8, y: 8 } })
    await page.keyboard.press('End')
    await page.keyboard.type(', edited')
    await shot(page, 'review2-3-3-edit-box')
    const saved = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.url().includes('/api/v1/comments/'), { timeout: 15000 })
    await t.clickText(`${comment} button`, 'Save')
    const response = await saved
    if (!response.ok()) throw new Error(`the save answered ${response.status()}`)
    const sent = String(response.request().postData())
    await page.waitForFunction((sel) => !document.querySelector(`${sel} .ProseMirror`) && document.querySelector(sel)?.innerText.includes('please, edited'), { timeout: 10000 }, comment)
    const kept = await page.$eval(comment, (el) => ({ picture: Boolean(el.querySelector('img[alt="dot"]')), mention: Boolean(el.querySelector('span[data-type="mention"]')) }))
    if (!kept.picture || !kept.mention || !sent.includes('data-type')) throw new Error(`after the save: ${JSON.stringify(kept)}`)
  })
}

const FINDINGS = [editorContent, assignTo, refreshUnavailable, failedReload, statusProbability, columnChanges, renameThenRefused, callPanelSave, staleLists, otherLists, editedComment]
