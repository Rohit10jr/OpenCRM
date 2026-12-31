/**
 * The owner's follow-ups of 31 Dec 2026 (`react/followups-1`), per user: one function per item
 * below, each with steps that failed before the item's change.
 *
 * Every record is named `ZZ verify followups …` (the template `ZZ verify template followups …`, the
 * email `ZZ verify Mail followups …`), made through the API as Administrator; the group removes them at the start, at the end and on a
 * signal, and the start-of-run sweep (`cleanup.mjs`) knows them all.
 *
 * The email a step sends is answered inside the browser (`intercept`): none goes out.
 */
import { addCleanup, runOwnCleanups } from '../cleanup.mjs'
import { TEMPLATE_PREFIX, removeTestTemplates } from '../email-telephony-data.mjs'
import { apiSession } from '../leads-data.mjs'
import { MAIL_PREFIX } from '../mail-data.mjs'
import { signOutThroughMenu } from '../shell-ui.mjs'
import { intercept, until } from './review-fixes-3.mjs'

export const name = 'followups-1'
export const signedIn = true

const PREFIX = 'ZZ verify followups'
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const q = (value) => encodeURIComponent(JSON.stringify(value))

export async function run(ctx) {
  const { page, BASE, step, user, userFor } = ctx
  const tag = `${PREFIX} ${user.key}`
  const template = `${TEMPLATE_PREFIX} followups ${user.key}`
  const subject = `${MAIL_PREFIX} followups ${user.key}`
  const forgets = []

  const asAdmin = async (work) => {
    const session = await apiSession(BASE, userFor('administrator'))
    try {
      return await work(session)
    } finally {
      await session.close()
    }
  }
  const removeOwn = async (session) => {
    await removeTestTemplates(session, template)
    const emails = (await session.request('GET', `/api/v1/communications/?filters=${q({ subject: ['like', `${subject}%`] })}&fields=${q(['name'])}&limit_page_length=0`)) ?? []
    for (const row of emails) await session.request('DELETE', `/api/v1/communications/${encodeURIComponent(row.name)}/`)
    const rows = (await session.request('GET', `/api/v1/leads/?filters=${q({ first_name: ['like', `${tag}%`] })}&fields=${q(['name'])}&limit_page_length=0`)) ?? []
    if (!rows.length) return
    const result = await session.request('POST', '/api/v1/leads/bulk-delete/', { items: rows.map((row) => row.name), delete_linked: true })
    if (result?.failed?.length) throw new Error(`leads not deleted: ${result.failed.map((f) => `${f.name} (${f.message})`).join(', ')}`)
  }

  const t = {
    ...ctx,
    ctx,
    tag,
    template,
    subject,
    asAdmin,
    me: user.key === 'administrator' ? 'Administrator' : user.username,
    other: userFor(user.key === 'sales-manager' ? 'sales-user' : 'sales-manager'),
    open: (to) => page.goto(`${BASE}${to}`, { waitUntil: 'domcontentloaded' }),
  }

  await step('set up: a lead and an email template with a table (API)', () =>
    asAdmin(async (api) => {
      await removeOwn(api)
      forgets.push(addCleanup('the followups-1 test records', () => asAdmin(removeOwn)))
      t.lead = (await api.request('POST', '/api/v1/leads/', { first_name: `${tag} lead`, status: 'New', lead_owner: t.me, email: `zz-followups-${user.key}@example.com` })).name
      await api.request('POST', '/api/v1/email-templates/', { name: template, subject, response: TABLE, enabled: 1, reference_doctype: 'CRM Lead' })
    }))
  try {
    if (t.lead) for (const item of ITEMS) await item(t)
  } finally {
    await step('remove the test records', () => runOwnCleanups(forgets))
  }
}

// ------------------------------------------------------------------ 1

/** `work(openTab)` in a browser context of its own: sign-ins and sign-outs there leave the run's session alone. */
async function inOwnContext(t, work) {
  const context = await t.page.browser().createBrowserContext()
  try {
    await work(async () => {
      const tab = await context.newPage()
      await tab.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 })
      // As the harness does for the run's own user: the getting-started panels stay shut.
      await tab.evaluateOnNewDocument((names) => names.forEach((name) => localStorage.setItem(`isOnboardingStepsCompletedfrappecrm${name}`, 'true')), [t.user.username, t.other.username])
      tab.on('pageerror', (error) => t.problems.push(`pageerror (${name}): ${error.message}`))
      return tab
    })
  } finally {
    await context.close()
    await t.page.bringToFront()
  }
}

const pathOf = (tab) => tab.evaluate(() => location.pathname).catch(() => '')
const shownName = (tab) => tab.evaluate(() => document.querySelector('[data-testid="user-full-name"]')?.innerText.trim() ?? '').catch(() => '')

async function signInAt(tab, who) {
  await tab.waitForSelector('input[name="username"]', { timeout: 15000 })
  await tab.type('input[name="username"]', who.username)
  await tab.type('input[name="password"]', who.password)
  await tab.click('button[type="submit"]')
  await until(`${who.username} signed in`, async () => (await pathOf(tab)) !== '/login' && (await shownName(tab)), 30000)
  return shownName(tab)
}

/** The sign-in page follows a sign-in made in another tab; a page where a password is typed does not. */
async function signInPageFollows(t) {
  const { step, shot, BASE, user, other } = t
  const address = '/contacts/view/list'
  await step('1 after a sign-out in one tab, another user’s sign-in there takes the other tab off the sign-in page, to its address', () =>
    inOwnContext(t, async (openTab) => {
      const first = await openTab()
      const second = await openTab()
      await second.bringToFront()
      await second.goto(`${BASE}/login`)
      await signInAt(second, user)
      await first.bringToFront()
      await first.goto(`${BASE}${address}`)
      await first.waitForSelector('[data-testid="user-full-name"]', { timeout: 20000 })
      await second.bringToFront()
      await signOutThroughMenu(second)
      await until('the sign-in page in both tabs', async () => (await pathOf(second)) === '/login' && (await pathOf(first)) === '/login')
      await first.waitForSelector('input[name="username"]', { timeout: 15000 })
      const theirs = await signInAt(second, other)
      await until('the first tab to leave the sign-in page', async () => (await pathOf(first)) === address, 10000).catch(async () => {
        throw new Error(`the first tab is at ${await pathOf(first)}`)
      })
      await until(`${theirs} in the first tab`, async () => (await shownName(first)) === theirs)
      await first.bringToFront()
      await sleep(1000)
      await shot(first, 'followups-1-signed-in-elsewhere')
      await signOutThroughMenu(first)
      await until('the sign-out', async () => (await pathOf(first)) === '/login')
    }))

  await step('1 a new password being typed is kept when another tab signs in', () =>
    inOwnContext(t, async (openTab) => {
      const first = await openTab()
      const second = await openTab()
      await first.bringToFront()
      await first.goto(`${BASE}/update-password?key=zz-verify-followups`)
      await first.waitForSelector('input[type="password"]', { timeout: 15000 })
      await first.type('input[type="password"]', 'typed so far')
      await second.bringToFront()
      await second.goto(`${BASE}/login`)
      await signInAt(second, other)
      await sleep(1500)
      const typed = await first.$eval('input[type="password"]', (el) => el.value).catch(() => null)
      if (typed !== 'typed so far') throw new Error(`the box holds ${JSON.stringify(typed)} at ${await pathOf(first)}`)
      await signOutThroughMenu(second)
      await until('the sign-out', async () => (await pathOf(second)) === '/login')
    }))
}

// ------------------------------------------------------------------ 2

/** Two rows of plain text; what tries to run or to style the page around it must not come through. */
const TABLE =
  '<p>Before</p><table class="fixed inset-0" onclick="window.zzTable=1"><thead><tr><th>Item</th><th>Price</th></tr></thead>' +
  '<tbody><tr><td>A</td><td onmouseover="window.zzTable=1">1</td></tr><tr><td>B<script>window.zzTable=1</script></td><td colspan="99999999">2</td></tr></tbody></table><p>After</p>'
const CELLS = '[["Item","Price"],["A","1"],["B","2"]]'

/** The first table under `root` as its cells' texts, one list per row. */
const cellsOf = (root) => JSON.stringify([...(root?.querySelector('table')?.rows ?? [])].map((row) => [...row.cells].map((cell) => cell.innerText.trim())))
const readCells = `(${cellsOf})`

/** A table keeps its rows and cells in the composer, in what is sent, in the thread, in a quote and in a comment. */
async function tables(t) {
  const { page, step, shot } = t
  const box = '[data-testid="email-box"] .ProseMirror'
  const inEditor = (selector) => page.evaluate(`${readCells}(document.querySelector(${JSON.stringify(selector)}))`)
  const buttonNamed = (text) => page.evaluate((label) => [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === label).click(), text)
  const styled = (selector) =>
    page.$eval(selector, (cell) => {
      const style = getComputedStyle(cell)
      return parseFloat(style.borderTopWidth) > 0 && parseFloat(style.paddingLeft) >= 4
    })
  const openLead = async () => {
    await t.open(`/leads/${t.lead}`)
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.innerText.trim() === 'Reply'), { timeout: 20000 })
  }
  let sent = null

  await step('2 a template with a two-row table, picked in the composer, shows its rows with separate cells, and is sent so', async () => {
    await openLead()
    await page.click('[data-tab="emails"]')
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.innerText.trim() === 'New Email'), { timeout: 10000 })
    await buttonNamed('New Email')
    await page.waitForSelector(box, { visible: true, timeout: 10000 })
    await page.click('[data-testid="email-box"] button[aria-label="Insert Email Template"]')
    await page.waitForSelector('[data-testid="email-template-picker"] input', { visible: true, timeout: 10000 })
    await page.type('[data-testid="email-template-picker"] input', t.template)
    const card = await page.waitForFunction((text) => [...document.querySelectorAll('[data-testid="email-template-card"]')].find((c) => c.innerText.includes(text)), { timeout: 10000 }, t.template)
    await card.click()
    await page.waitForFunction((selector) => document.querySelector(selector)?.innerText.includes('After'), { timeout: 10000 }, box)
    const cells = await inEditor(box)
    if (cells !== CELLS) throw new Error(`the editor holds ${cells}: ${JSON.stringify(await page.$eval(box, (el) => el.innerText))}`)
    if (!(await styled(`${box} td`))) throw new Error('the cells have no border or padding')
    await sleep(500)
    await shot(page, 'followups-1-table-composer')
    // A change makes the editor's own HTML what is sent; untouched, the template's goes out.
    await page.focus(box)
    await page.keyboard.down('Control')
    await page.keyboard.press('End')
    await page.keyboard.up('Control')
    await page.keyboard.type(' and more')
    const sends = await intercept(page, '*/send-email/*', () => ({ status: 200, body: { message: { name: 'zz-followups' } } }))
    try {
      await page.click('[data-testid="email-send"]')
      sent = JSON.parse((await until('the send', () => sends.seen.find((request) => request.method === 'POST'))).postData).content
    } finally {
      await sends.stop()
    }
    const out = await page.evaluate(`${readCells}(new DOMParser().parseFromString(${JSON.stringify(sent)}, 'text/html').body)`)
    if (out !== CELLS || !sent.includes('After and more')) throw new Error(`the sent HTML holds ${out}: ${sent}`)
    if (/script|onclick|onmouseover|99999999|fixed/.test(sent)) throw new Error(`sent ${sent}`)
    if (await page.evaluate(() => window.zzTable)) throw new Error('a handler or a script in the template ran')
  })
  if (!sent) return

  await step('2 the email so sent shows the table in the thread, and a reply quotes it whole', async () => {
    await t.asAdmin((api) =>
      api.request('POST', '/api/v1/communications/', {
        communication_type: 'Communication',
        communication_medium: 'Email',
        sent_or_received: 'Received',
        reference_doctype: 'CRM Lead',
        reference_name: t.lead,
        subject: t.subject,
        // Below it a table with no attributes, and one that lays a newsletter out, which gets no lines.
        content: `${sent}<table><tbody><tr><td><i id="zz-plain">plain</i></td></tr></tbody></table><table cellpadding="0"><tbody><tr><td><i id="zz-layout">laid out</i></td></tr></tbody></table>`,
        sender: 'zz-followups-sender@example.com',
        sender_full_name: `${t.tag} Sender`,
        recipients: 'zz-followups-to@example.com',
      }),
    )
    await openLead()
    await page.click('[data-tab="emails"]')
    await page.waitForSelector('[data-testid="email-entry"] iframe', { timeout: 15000 })
    const framed = async () => page.evaluate(`${readCells}(document.querySelector('[data-testid="email-entry"] iframe').contentDocument)`)
    await until('the table in the thread', async () => (await framed()) === CELLS, 10000).catch(async () => { throw new Error(`the thread shows ${await framed()}`) })
    const lines = await page.$eval('[data-testid="email-entry"] iframe', (frame) =>
      ['td', '#zz-plain', '#zz-layout'].map((selector) => {
        const style = frame.contentWindow.getComputedStyle(frame.contentDocument.querySelector(selector).closest('td'))
        return `${style.borderTopWidth} ${style.paddingLeft}`
      }))
    if (lines.join() !== '1px 8px,1px 8px,0px 0px') throw new Error(`the thread's cells have border and padding ${lines.join(', ')}`)
    await page.click('[data-testid="email-entry"] button[aria-label="Reply"]')
    await page.waitForSelector(`${box} blockquote`, { visible: true, timeout: 10000 })
    const quoted = await inEditor(`${box} blockquote`)
    if (quoted !== CELLS) throw new Error(`the quote holds ${quoted}`)
    await sleep(500)
    await shot(page, 'followups-1-table-thread-reply')
  })

  await step('2 a table inserted in a comment takes its commands: a row more, a column less, no table', async () => {
    await openLead()
    await buttonNamed('Comment')
    const editor = '[data-testid="comment-box"] .ProseMirror'
    await page.waitForSelector(editor, { visible: true, timeout: 10000 })
    const press = (label) => page.click(`[data-testid="comment-box"] button[aria-label="${label}"]`)
    const size = () => page.$$eval(`${editor} tr`, (rows) => rows.map((row) => row.cells.length).join())
    await page.click(editor)
    if (await page.$('[data-testid="table-toolbar"]')) throw new Error('the table commands show outside a table')
    await press('Table')
    await page.waitForSelector('[data-testid="comment-box"] [data-testid="table-toolbar"]', { timeout: 5000 })
    if ((await size()) !== '3,3,3') throw new Error(`the table is ${await size()}`)
    await page.keyboard.type('Plan')
    await press('Insert row below')
    await press('Delete column')
    if ((await size()) !== '2,2,2,2') throw new Error(`the table is ${await size()}`)
    await press('Insert column left')
    await page.keyboard.press('Tab')
    await page.keyboard.type('x')
    await sleep(300)
    await shot(page, 'followups-1-table-comment')
    await press('Delete table')
    await page.waitForFunction(() => !document.querySelector('[data-testid="table-toolbar"]'), { timeout: 5000 })
    if (await page.$(`${editor} table`)) throw new Error('the table is still there')
  })
}

// ------------------------------------------------------------------ 3

/** The stored access token past its `exp`, which backend_v2 refuses; the refresh token stays the real one. */
const expire = (tab) =>
  tab.evaluate((key) => {
    const [header, payload, signature] = localStorage.getItem(key).split('.')
    const claims = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')))
    claims.exp = Math.floor(Date.now() / 1000) - 60
    const encoded = btoa(JSON.stringify(claims)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    localStorage.setItem(key, `${header}.${encoded}.${signature}`)
  }, 'crm:access_token')

/** A list asked for while the sign-in cannot be renewed says that, and the user stays signed in. */
async function serverUnavailable(t) {
  const { step, shot, BASE, user } = t
  await step('3 with the refresh answering 503, a list says the server could not be reached; the user stays signed in, and the list loads after', () =>
    inOwnContext(t, async (openTab) => {
      const tab = await openTab()
      await tab.goto(`${BASE}/login`)
      await signInAt(tab, user)
      await tab.goto(`${BASE}/leads/view/list`)
      await tab.waitForSelector('table thead, [data-testid="list-empty"]', { timeout: 20000 })
      await sleep(1000)
      const refresh = await intercept(tab, '*/api/v1/auth/token/refresh/*', () => ({ status: 503 }))
      const shown = () => tab.evaluate(() => document.querySelector('main')?.innerText ?? document.body.innerText)
      try {
        await expire(tab)
        await tab.click('aside a[href="/contacts/view"]')
        await until('the refresh', () => refresh.seen.length)
        await until('the sentence', async () => (await shown()).includes('The server could not be reached or is busy. You have not been signed out: try again in a moment.'), 10000).catch(async () => {
          throw new Error(`the list shows ${JSON.stringify((await shown()).slice(0, 400))}`)
        })
        if ((await tab.evaluate(() => document.body.innerText)).includes('Given token not valid')) throw new Error('the token’s sentence is shown as well')
        if (!(await pathOf(tab)).startsWith('/contacts/view') || !(await shownName(tab))) throw new Error(`the tab is at ${await pathOf(tab)}`)
        if (!(await tab.evaluate(() => localStorage.getItem('crm:refresh_token')))) throw new Error('the refresh token is gone')
        await shot(tab, 'followups-1-server-unavailable')
      } finally {
        await refresh.stop()
      }
      await tab.click('aside a[href="/leads/view"]')
      await tab.reload()
      await tab.waitForSelector('table thead, [data-testid="list-empty"]', { timeout: 20000 })
      await signOutThroughMenu(tab)
      await until('the sign-out', async () => (await pathOf(tab)) === '/login')
    }))
}

// ------------------------------------------------------------------ 4

/** The backend makes the newest assignee the owner (and nobody, once one is removed): the panel shows it without a reload. */
async function ownerAfterAssigning(t) {
  const { page, step, shot, other, me } = t
  const ownerShown = () => page.$eval('[data-field="lead_owner"]', (el) => el.innerText.replace(/\s+/g, ' ').trim())
  const stored = () => t.asAdmin(async (api) => (await api.request('GET', `/api/v1/leads/${t.lead}/`)).lead_owner)
  const close = async (route) => {
    const answered = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes(`/api/v1/leads/${t.lead}/${route}/`), { timeout: 10000 })
    await page.keyboard.press('Escape')
    await answered
  }
  await step('4 a second assignee becomes the Lead Owner, and the side panel shows them without a reload', async () => {
    await t.open(`/leads/${t.lead}`)
    await page.waitForSelector('[data-field="lead_owner"]', { timeout: 20000 })
    await page.waitForSelector('[data-testid="assign-to"] [title], [data-testid="assign-to"]', { timeout: 10000 })
    if ((await stored()) !== me) throw new Error(`the owner is ${await stored()} before`)
    const before = await until('the owner', ownerShown)
    await page.evaluate(() => (window.zzMark = true))
    await page.click('[data-testid="assign-to"]')
    await page.waitForSelector('[data-testid="assign-to-panel"]', { timeout: 10000 })
    await page.click('[data-testid="assignees"]')
    const option = `[data-testid="assign-picker"] button[data-user="${other.username}"]`
    await page.waitForSelector(option, { timeout: 15000 })
    await page.click(option)
    await page.waitForSelector(`[data-testid="assign-to-panel"] [data-assignee="${other.username}"]`, { timeout: 5000 })
    await close('assign')
    if ((await stored()) !== other.username) throw new Error(`the backend's owner is ${await stored()}`)
    await until('another owner in the panel', async () => (await ownerShown()) !== before, 5000)
    console.log(`        Lead Owner: "${before}" -> "${await ownerShown()}"`)
    if (!(await page.evaluate(() => window.zzMark))) throw new Error('the page was reloaded')
    await shot(page, 'followups-1-owner-after-assign')
  })
}

const ITEMS = [signInPageFollows, tables, serverUnavailable, ownerAfterAssigning]
