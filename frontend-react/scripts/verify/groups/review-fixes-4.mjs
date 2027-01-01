/**
 * The findings of the 26 Dec review the owner decided on 29 Dec (docs/react/REVIEW_2.md), per user
 * (`react/review-fixes-4`): one function per finding below, each with steps that failed before the
 * finding's fix.
 *
 * Every record is named `ZZ verify review4 <user> …`, made through the API as Administrator; the
 * group removes them at the start, at the end and on a signal, and the start-of-run sweep
 * (`cleanup.mjs`) knows them. The WhatsApp picture (3.2) is named `zz-verify-wa-review4-…` and its
 * message numbered `+155509989…`, which the sweep knows too.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { removeTestFiles } from '../attachments-data.mjs'
import { parseEnvFile } from '../config.mjs'
import { WA_FILE_PREFIX, WA_NUMBER_PREFIX, removeTestMessages } from '../whatsapp-data.mjs'
import { refusalBody } from '../calls-data.mjs'
import { addCleanup, runOwnCleanups } from '../cleanup.mjs'
import { apiSession } from '../leads-data.mjs'
import { addressOf } from '../shell-ui.mjs'
import { intercept, until } from './review-fixes-3.mjs'

export const name = 'review-fixes-4'
export const signedIn = true

const PREFIX = 'ZZ verify review4'
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const q = (value) => encodeURIComponent(JSON.stringify(value))

export async function run(ctx) {
  const { page, BASE, step, user, userFor } = ctx
  const tag = `${PREFIX} ${user.key}`
  const forgets = []

  const asAdmin = async (work) => {
    const session = await apiSession(BASE, userFor('administrator'))
    try {
      return await work(session)
    } finally {
      await session.close()
    }
  }
  const number = `${WA_NUMBER_PREFIX}9${['administrator', 'sales-manager', 'sales-user'].indexOf(user.key)}`
  const picture = `${WA_FILE_PREFIX}review4-${user.key}`
  const removeOwn = async (session) => {
    await removeTestMessages(session, number)
    await removeTestFiles(session, picture)
    for (const [resource, field] of [['leads', 'first_name'], ['contacts', 'first_name'], ['organizations', 'organization_name']]) {
      const rows = await session.request('GET', `/api/v1/${resource}/?filters=${q({ [field]: ['like', `${tag}%`] })}&fields=${q(['name'])}&limit_page_length=0`)
      if (!rows?.length) continue
      const result = await session.request('POST', `/api/v1/${resource}/bulk-delete/`, { items: rows.map((row) => row.name), delete_linked: true })
      if (result?.failed?.length) throw new Error(`${resource} not deleted: ${result.failed.map((f) => `${f.name} (${f.message})`).join(', ')}`)
    }
  }

  const t = {
    ...ctx,
    ctx,
    tag,
    number,
    picture,
    asAdmin,
    me: user.key === 'administrator' ? 'Administrator' : user.username,
    open: (to) => page.goto(`${BASE}${to}`, { waitUntil: 'domcontentloaded' }),
  }

  await step('set up: a lead, an organization and contacts (API)', () =>
    asAdmin(async (api) => {
      await removeOwn(api)
      forgets.push(addCleanup('the review-fixes-4 test records', () => asAdmin(removeOwn)))
      for (const [index, word] of ['null', '1e5', 'plain'].entries()) {
        const contact = await api.request('POST', '/api/v1/contacts/', {
          first_name: `${tag} ${word}`,
          email_ids: [{ email_id: `zz-review4-${index}-${user.key}@example.com`, is_primary: 1 }],
        })
        if (word === 'plain') t.contact = contact.name
      }
      t.organization = (await api.request('POST', '/api/v1/organizations/', { organization_name: `${tag} org` })).name
      t.lead = (await api.request('POST', '/api/v1/leads/', { first_name: `${tag} lead`, status: 'New', lead_owner: t.me, email: `zz-review4-lead-${user.key}@example.com` })).name
    }))
  try {
    if (t.lead) for (const finding of FINDINGS) await finding(t)
  } finally {
    await step('remove the test records', () => runOwnCleanups(forgets))
  }
}

// ------------------------------------------------------------------ 1.4

/** Text that reads as JSON is searched as it was typed: in an email's To box and in a link picker. */
async function searchAsTyped(t) {
  const { page, step, shot } = t
  await step('1.4 "null" and "1e5" typed into an email’s To box find the contacts so named, and no others', async () => {
    await t.open(`/leads/${t.lead}`)
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.innerText.trim() === 'Reply'), { timeout: 20000 })
    await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === 'Reply').click())
    await page.waitForSelector('#email-to', { visible: true, timeout: 15000 })
    // The box moves the focus as it opens, and a blur closes the list a moment later.
    await sleep(1000)
    const offered = () => page.$$eval('[data-testid="recipient-options"] [role="option"]', (options) => options.map((o) => o.innerText.replace(/\s+/g, ' ').trim()))
    for (const word of ['1e5', 'null']) {
      await page.focus('#email-to')
      await page.$eval('#email-to', (el) => el.select())
      await page.keyboard.type(word)
      // Only what was typed is searched: every contact offered holds it, this group's own among them.
      let options = []
      await until('the search', async () => {
        options = await offered()
        return options.some((o) => o.includes(`${t.tag} ${word}`)) && options.every((o) => o.toLowerCase().includes(word))
      }, 5000).catch(() => { throw new Error(`"${word}" offers ${JSON.stringify(options)}`) })
    }
    await shot(page, 'review4-1-4-recipients')
  })
  await step('1.4 "false" typed into the Source picker finds nothing, not every source', async () => {
    await t.open(`/leads/${t.lead}`)
    const trigger = '[data-field="source"] button'
    await page.waitForSelector(trigger, { timeout: 20000 })
    await page.click(trigger)
    const search = 'input[placeholder="Search CRM Lead Source…"]'
    await page.waitForSelector(search, { timeout: 5000 })
    await page.waitForFunction((sel) => document.querySelector(sel).parentElement.parentElement.querySelectorAll('li button').length > 0, { timeout: 10000 }, search)
    await page.type(search, 'false')
    await page
      .waitForFunction((sel) => document.querySelector(sel).parentElement.parentElement.innerText.includes('No matches.'), { timeout: 5000 }, search)
      .catch(() => { throw new Error('sources are still listed') })
    await shot(page, 'review4-1-4-link')
  })
}

// ------------------------------------------------------------------ 2.12

/** A contact's or an organization's list that could not be read says so. */
async function tabsRefused(t) {
  const { page, step, shot } = t
  const sentence = 'ZZ verify review4: the backend refuses this'
  for (const [screen, tab, pattern] of [
    [`/contacts/${encodeURIComponent(t.contact)}`, 'deals', '*/linked-deals/*'],
    [`/organizations/${encodeURIComponent(t.organization)}`, 'deals', '*/api/v1/deals/?*'],
    [`/organizations/${encodeURIComponent(t.organization)}`, 'contacts', '*/api/v1/contacts/?*'],
  ]) {
    const kind = screen.split('/')[1]
    await step(`2.12 the refused ${tab} of a record in ${kind} show the refusal, not "No … Found"`, async () => {
      const refused = await intercept(page, pattern, () => ({ status: 403, body: refusalBody(sentence) }))
      try {
        await t.open(screen)
        await page.waitForSelector(`[data-testid="record-lists"] [data-tab="${tab}"]`, { timeout: 20000 })
        await page.click(`[data-testid="record-lists"] [data-tab="${tab}"]`)
        await until('the refused read', () => refused.seen.length)
        const panel = () => page.$eval('[data-testid="record-lists"] [role="tabpanel"]', (el) => el.innerText.trim())
        await until('an answer in the tab', panel)
        const shown = await panel()
        if (shown !== sentence) throw new Error(`the tab shows ${JSON.stringify(shown)}`)
        await shot(page, `review4-2-12-${kind}-${tab}`)
      } finally {
        await refused.stop()
      }
    }, { expect: [{ status: 403, path: kind === 'contacts' ? `/api/v1/contacts/${encodeURIComponent(t.contact)}/linked-deals/` : `/api/v1/${tab}/` }] })
  }
}

// ------------------------------------------------------------------ sessions

const KEYS = ['crm:access_token', 'crm:refresh_token']
const storedPair = (tab) => tab.evaluate((keys) => keys.map((key) => localStorage.getItem(key)), KEYS)
const storePair = (tab, pair) => tab.evaluate((keys, values) => keys.forEach((key, i) => localStorage.setItem(key, values[i])), KEYS, pair)

/** The stored access token past its `exp`, which backend_v2 refuses; the refresh token stays the real one. */
const expire = (tab) =>
  tab.evaluate((key) => {
    const [header, payload, signature] = localStorage.getItem(key).split('.')
    const claims = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')))
    claims.exp = Math.floor(Date.now() / 1000) - 60
    const encoded = btoa(JSON.stringify(claims)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    localStorage.setItem(key, `${header}.${encoded}.${signature}`)
  }, KEYS[0])

/**
 * `work(openTab)` in tabs of its own, whose requests are refused on purpose, which the run's watch
 * would count. The group's page waits on an address that starts no app, and is opened again after.
 */
async function inTabs(t, finding, work) {
  const tabs = []
  await t.page.goto(`${t.BASE}/src/index.css`)
  try {
    await work(async () => {
      const tab = await t.page.browserContext().newPage()
      tabs.push(tab)
      await tab.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 })
      tab.on('pageerror', (error) => t.problems.push(`pageerror (${finding}): ${error.message}`))
      return tab
    })
  } catch (error) {
    for (const tab of tabs) await t.shotFailed(tab)
    throw error
  } finally {
    for (const tab of tabs) await tab.close().catch(() => {})
    await t.page.bringToFront()
    await t.open('/notifications')
    t.ctx.signedIn = await t.page.waitForSelector('[data-testid="user-full-name"]', { timeout: 15000 }).then(() => true, () => false)
  }
}

// ------------------------------------------------------------------ 1.2

/** A page loaded with an expired access token renews the session and stays on its address. */
async function resumeAtLoad(t) {
  const { step, shot, BASE } = t
  const address = `/leads/${t.lead}`
  const leadShown = (tab) =>
    tab.waitForFunction((name) => document.querySelector('[data-testid="side-panel"]') && document.body.innerText.includes(name), { timeout: 20000 }, `${t.tag} lead`)
  const at = (tab) => tab.evaluate(() => location.pathname + location.search)

  await step('1.2 a lead opened, and reloaded, with an expired access token shows the lead, never the login page', () =>
    inTabs(t, '1.2', async (openTab) => {
      const tab = await openTab()
      await tab.goto(`${BASE}/src/index.css`)
      const passed = []
      const refused = []
      tab.on('framenavigated', (frame) => frame === tab.mainFrame() && passed.push(new URL(frame.url()).pathname))
      tab.on('response', (r) => r.status() === 401 && refused.push(new URL(r.url()).pathname))
      for (const load of [() => tab.goto(`${BASE}${address}`), () => tab.reload()]) {
        const [, before] = await storedPair(tab)
        await expire(tab)
        await load()
        await until('the lead or the login page', () => tab.evaluate(() => location.pathname === '/login' || Boolean(document.querySelector('[data-testid="side-panel"]'))))
        if ((await at(tab)) !== address) throw new Error(`the tab is at ${await at(tab)}`)
        await leadShown(tab)
        const [, after] = await storedPair(tab)
        if (!after || after === before) throw new Error('the pair was not renewed')
      }
      if (passed.some((path) => path.startsWith('/login'))) throw new Error(`the tab passed ${passed.join(' -> ')}`)
      if (refused.length) throw new Error(`requests went out before the pair was renewed: ${refused.join(', ')}`)
      await sleep(1000)
      await tab.bringToFront()
      await shot(tab, 'review4-1-2-lead')
    }))

  await step('1.2 while the refresh cannot be answered the page says so and keeps the session; Try Again opens the lead', () =>
    inTabs(t, '1.2', async (openTab) => {
      const tab = await openTab()
      await tab.goto(`${BASE}/src/index.css`)
      const before = await storedPair(tab)
      await expire(tab)
      let down = true
      const refresh = await intercept(tab, '*/api/v1/auth/token/refresh/*', () => (down ? { status: 502 } : null))
      try {
        await tab.goto(`${BASE}${address}`)
        await tab.waitForSelector('[data-testid="session-unavailable"]', { timeout: 10000 })
        if ((await at(tab)) !== address) throw new Error(`the tab is at ${await at(tab)}`)
        if ((await storedPair(tab))[1] !== before[1]) throw new Error('the refresh token changed or is gone')
        await tab.bringToFront()
        const row = await tab.$eval('[data-testid="session-unavailable"] [data-testid="auth-header"]', (el) => el.innerText.split('\n').map((w) => w.trim()).filter(Boolean).join(' | '))
        if (row !== 'OpenCRM | COULD NOT CONNECT') throw new Error(`the header row reads ${row}`)
        await shot(tab, 'review4-1-2-unavailable')
        down = false
        await tab.click('[data-testid="session-unavailable"] button')
        await leadShown(tab)
      } finally {
        await refresh.stop()
      }
    }))

  await step('1.2 a refused refresh at load goes to the login page, which remembers the lead', () =>
    inTabs(t, '1.2', async (openTab) => {
      const tab = await openTab()
      await tab.goto(`${BASE}/src/index.css`)
      const pair = await storedPair(tab)
      await expire(tab)
      const refresh = await intercept(tab, '*/api/v1/auth/token/refresh/*', () => ({ status: 401, body: { exc_type: 'AuthenticationError', message: 'refused' } }))
      try {
        await tab.goto(`${BASE}${address}`)
        await tab.waitForSelector('input[name="username"]', { timeout: 15000 })
        if ((await at(tab)) !== `/login?redirect=${encodeURIComponent(address)}`) throw new Error(`the tab is at ${await at(tab)}`)
        if (refresh.seen.length !== 1) throw new Error(`${refresh.seen.length} refreshes were asked`)
        if ((await storedPair(tab)).some(Boolean)) throw new Error('tokens are still stored')
        await tab.bringToFront()
        await shot(tab, 'review4-1-2-login')
      } finally {
        await refresh.stop()
        // The backend was never asked: the pair is still good.
        await tab.goto(`${BASE}/src/index.css`)
        await storePair(tab, pair)
      }
    }))
}

// ------------------------------------------------------------------ 1.5

/** A tab follows a sign-in or a sign-out in another tab, and is left alone by the same user's new pair. */
async function anotherTabsUser(t) {
  const { step, shot, BASE, userFor } = t
  const other = userFor(t.user.key === 'sales-manager' ? 'sales-user' : 'sales-manager')
  const address = '/leads/view/list'
  const shown = (tab) => tab.waitForSelector('[data-testid="user-full-name"]', { timeout: 20000 }).then(() => tab.$eval('[data-testid="user-full-name"]', (el) => el.innerText.trim()))
  const listed = (tab) => tab.waitForSelector('table thead, [data-testid="list-empty"]', { timeout: 20000 })
  /** A mark on the document, which a reload drops. */
  const mark = (tab) => tab.evaluate(() => (window.zzMark = true))
  const marked = (tab) => tab.evaluate(() => Boolean(window.zzMark))

  await step('1.5 with two tabs: a refresh in one leaves the other alone; a sign-out, or another user’s sign-in, reloads it', () =>
    inTabs(t, '1.5', async (openTab) => {
      const first = await openTab()
      const second = await openTab()
      for (const tab of [first, second]) {
        // As the harness does for the run's own user: the other one's getting-started panel stays shut.
        await tab.evaluateOnNewDocument((name) => localStorage.setItem(`isOnboardingStepsCompletedfrappecrm${name}`, 'true'), other.username)
        await tab.bringToFront()
        await tab.goto(`${BASE}${address}`)
        await listed(tab)
      }
      const name = await shown(first)
      let pair = await storedPair(second)
      let theirs = null
      try {
        await mark(first)
        await expire(second)
        await second.evaluate(() => document.querySelector('aside a[href="/contacts/view"]').click())
        await until('a new pair', async () => ![null, pair[1]].includes((await storedPair(second))[1]))
        await sleep(1500)
        pair = await storedPair(second)
        if (!(await marked(first))) throw new Error('a refresh in the second tab reloaded the first')

        // What signing out leaves in the shared storage; the backend is not told, the pair is used again.
        await second.evaluate((keys) => keys.forEach((key) => localStorage.removeItem(key)), KEYS)
        // Not `waitForFunction`, which waits for a frame: a tab in the background draws none.
        await until('the login page', () => first.evaluate(() => location.pathname === '/login').catch(() => false), 10000).catch(() => { throw new Error('the first tab still shows the app after a sign-out in the second') })
        const back = await first.evaluate(() => new URLSearchParams(location.search).get('redirect'))
        if (!back?.startsWith(address)) throw new Error(`the login page remembers ${JSON.stringify(back)}`)

        // The sign-in page follows this by reloading itself, to the address it remembers. A `goto`
        // here would race that reload, and either one can cancel the other.
        await storePair(second, pair)
        await first.bringToFront()
        await until('the first tab back at its address', () => first.evaluate((to) => location.pathname === to, address).catch(() => false), 20000)
        await listed(first)
        await mark(first)

        const login = await fetch(`${BASE}/api/v1/auth/login/`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ usr: other.username, pwd: other.password }),
        })
        if (!login.ok) throw new Error(`signing in as ${other.username} answered ${login.status}`)
        theirs = (await login.json()).message
        await first.bringToFront()
        await storePair(second, [theirs.access, theirs.refresh])
        await until('a reload of the first tab', async () => !(await marked(first).catch(() => true)), 10000)
        await until(`${theirs.full_name}'s name in the first tab`, async () => (await shown(first)) === theirs.full_name)
        if (theirs.full_name === name) throw new Error('both users have one name')
        await listed(first)
        const at = await first.evaluate(() => location.pathname)
        if (at !== address) throw new Error(`the first tab is at ${at}`)
        await sleep(1000)
        await shot(first, 'review4-1-5-other-user')
      } finally {
        const [, refresh] = await storedPair(second)
        await storePair(second, pair)
        if (theirs) {
          await fetch(`${BASE}/api/v1/auth/logout/`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${theirs.access}` },
            body: JSON.stringify({ refresh }),
          }).catch(() => {})
        }
      }
    }))
}

// ------------------------------------------------------------------ 5.9

/** The two unlisted settings pages by their addresses. */
async function unlistedSettings(t) {
  const { page, step, shot } = t
  const manager = t.user.key !== 'sales-user'
  const at = () => addressOf(page)
  await step(manager ? '5.9 a typed /settings/whatsapp opens' : '5.9 a typed /settings/whatsapp goes to the first page of the list, and asks nothing of WhatsApp', async () => {
    const asked = []
    const watch = (request) => request.url().includes('/whatsapp/installed/') && asked.push(request.url())
    page.on('request', watch)
    try {
      await t.open('/settings/whatsapp')
      await page.waitForSelector('[data-testid="settings-nav"]', { timeout: 20000 })
      await page.waitForFunction((wanted) => [...document.querySelectorAll('h2')].some((h) => h.innerText.trim() === wanted), { timeout: 10000 }, manager ? 'WhatsApp' : 'Profile')
      await sleep(1000)
      if ((await at()) !== (manager ? '?settings=whatsapp' : '?settings=profile')) throw new Error(`the address is ${await at()}`)
      if (Boolean(asked.length) !== manager) throw new Error(`${asked.length} WhatsApp reads were made`)
      await shot(page, 'review4-5-9-whatsapp')
    } finally {
      page.off('request', watch)
    }
  })
  await step('5.9 a typed /settings/lead-syncing is no page: the invalid page', async () => {
    await t.open('/settings/lead-syncing')
    await page.waitForSelector('[data-testid="invalid-page"]', { timeout: 15000 }).catch(() => { throw new Error('the page is drawn') })
    if ((await at()) !== '/settings/lead-syncing') throw new Error(`the address is ${await at()}`)
    await shot(page, 'review4-5-9-lead-syncing')
  })
}

// ------------------------------------------------------------------ 3.2

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==', 'base64')

/** `alan@example.com`, a Sales User who is given no lead here, as `userFor` gives the others. */
function outsider() {
  const file = process.env.CRM_ENV_FILE ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../backend_v2/.env')
  const password = process.env.SALES2_PWD ?? parseEnvFile(readFileSync(file, 'utf8')).SALES2_PWD
  if (!password) throw new Error('SALES2_PWD is not set')
  return { username: 'alan@example.com', password }
}

/**
 * A picture sent on a lead is drawn for the others who may read the lead, and for nobody else. The
 * Sales User sends on their own lead and the Sales Manager reads; the other two send on a lead of
 * the Sales User's, who reads. Nothing goes to WhatsApp: the send is answered in the browser, and
 * the message it would have made is stored through the `whatsapp-messages/` resource as the sender,
 * as `activities-whatsapp` stores its own.
 */
async function pictureForReaders(t) {
  const { page, step, shot, shotAs, BASE, userFor } = t
  const readerKey = t.user.key === 'sales-user' ? 'sales-manager' : 'sales-user'
  const reader = userFor(readerKey)
  const enabled = () => ({ status: 200, body: { message: true } })
  const openTab = async (tab, name) => {
    await tab.goto(`${BASE}/leads/${t.sharedLead}`, { waitUntil: 'domcontentloaded' })
    await tab.waitForSelector(`[data-tab="${name}"]`, { timeout: 20000 })
    await tab.click(`[data-tab="${name}"]`)
  }
  /** What `/private/files/…` answers `who`, signed in through the API. */
  const fileStatus = async (who, url) => {
    const login = await fetch(`${BASE}/api/v1/auth/login/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ usr: who.username, pwd: who.password }),
    })
    if (!login.ok) throw new Error(`signing in as ${who.username} answered ${login.status}`)
    const { access, refresh } = (await login.json()).message
    const auth = { Authorization: `Bearer ${access}` }
    const { status } = await fetch(`${BASE}${url}`, { headers: auth })
    await fetch(`${BASE}/api/v1/auth/logout/`, { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh }) }).catch(() => {})
    return status
  }

  const folder = mkdtempSync(path.join(os.tmpdir(), WA_FILE_PREFIX))
  let url = null
  await step('3.2 a picture chosen in the WhatsApp tab is uploaded, sent, and listed on the Attachments tab', async () => {
    const owner = t.user.key === 'sales-user' ? t.me : userFor('sales-user').username
    t.sharedLead = (await t.asAdmin((api) => api.request('POST', '/api/v1/leads/', { first_name: `${t.tag} shared`, status: 'New', lead_owner: owner, mobile_no: t.number }))).name
    const file = path.join(folder, `${t.picture}.png`)
    // Bytes of its own after the end, so no two runs share a stored file.
    writeFileSync(file, Buffer.concat([PNG, randomBytes(16)]))
    const on = await intercept(page, '*/api/v1/whatsapp/enabled/*', enabled)
    const sends = await intercept(page, '*/whatsapp-messages/*', (request) => (request.method === 'POST' ? { status: 200, body: { message: 'zz-review4' } } : null))
    try {
      await openTab(page, 'whatsapp')
      await page.waitForSelector('[data-testid="whatsapp-attach"]', { timeout: 15000 })
      await page.click('[data-testid="whatsapp-attach"]')
      await page.waitForSelector('[data-upload="image"]', { visible: true, timeout: 5000 })
      const [chooser] = await Promise.all([page.waitForFileChooser({ timeout: 5000 }), page.click('[data-upload="image"]')])
      await chooser.accept([file])
      const sent = await until('the send', () => sends.seen.find((request) => request.method === 'POST'))
      const body = JSON.parse(sent.postData)
      url = body.attach
      if (!url?.startsWith('/private/files/') || body.content_type !== 'image') throw new Error(`sent ${sent.postData}`)
      const session = await apiSession(BASE, t.user)
      try {
        await session.request('POST', '/api/v1/whatsapp-messages/', { reference_doctype: 'CRM Lead', reference_name: t.sharedLead, type: 'Outgoing', to: t.number, content_type: 'image', attach: url, message: url, status: 'Sent' })
      } finally {
        await session.close()
      }
      // Without a reload: the upload refreshed the record's files.
      await page.click('[data-tab="attachments"]')
      await page
        .waitForFunction((name) => document.querySelector('[data-testid="attachment-area"]')?.innerText.includes(name), { timeout: 10000 }, t.picture)
        .catch(() => { throw new Error('the picture is not on the Attachments tab') })
      await shot(page, 'review4-3-2-attachments')
    } finally {
      await sends.stop()
      await on.stop()
    }
  })
  rmSync(folder, { recursive: true, force: true })
  if (!url) return

  await step(`3.2 the picture is drawn for ${reader.username}, who may read the lead`, async () => {
    const status = await fileStatus(reader, url)
    if (status !== 200) throw new Error(`the file answers ${status}`)
    const context = await page.browser().createBrowserContext()
    try {
      const tab = await context.newPage()
      await tab.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 })
      // As the harness does for the run's own users, so the reader's stored checklist is not touched.
      await tab.evaluateOnNewDocument((name) => localStorage.setItem(`isOnboardingStepsCompletedfrappecrm${name}`, 'true'), reader.username)
      await tab.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' })
      await tab.waitForSelector('input[name="username"]', { timeout: 10000 })
      await tab.type('input[name="username"]', reader.username)
      await tab.type('input[name="password"]', reader.password)
      await tab.click('button[type="submit"]')
      await tab.waitForFunction(() => location.pathname !== '/login' && document.querySelector('aside'), { timeout: 30000 })
      await intercept(tab, '*/api/v1/whatsapp/enabled/*', enabled)
      await openTab(tab, 'whatsapp')
      await tab.waitForFunction(() => {
        const image = document.querySelector('[data-testid="whatsapp-image"]')
        return image?.complete && image.naturalWidth > 0
      }, { timeout: 15000 })
      await sleep(500)
      await shotAs(tab, `review4-3-2-picture-from-${t.user.key}`, readerKey)
    } finally {
      await context.close()
    }
  })
  await step('3.2 a user who may read the lead and not change it is offered no upload in the WhatsApp tab', async () => {
    const on = await intercept(page, '*/api/v1/whatsapp/enabled/*', enabled)
    const rights = await intercept(page, `*/api/v1/leads/${t.sharedLead}/permissions/*`, () => ({ status: 200, body: { message: { permissions: { read: true } } } }))
    try {
      await openTab(page, 'whatsapp')
      await page.waitForSelector('[data-testid="whatsapp-input"]', { timeout: 15000 })
      await until('the permissions', () => rights.seen.length)
      await sleep(500)
      if (await page.$('[data-testid="whatsapp-attach"]')) throw new Error('the + menu is there')
    } finally {
      await rights.stop()
      await on.stop()
    }
  })
  await step('3.2 the picture is refused to alan@example.com, who may not read the lead', async () => {
    const status = await fileStatus(outsider(), url)
    if (status !== 403) throw new Error(`the file answers ${status}`)
  })
}

const FINDINGS = [searchAsTyped, tabsRefused, resumeAtLoad, anotherTabsUser, unlistedSettings, pictureForReaders]
