/**
 * The owner's follow-ups of 31 Dec 2026 (`react/followups-1`), per user: one function per item
 * below, each with steps that failed before the item's change.
 *
 * Every record is named `ZZ verify followups …` (the template `ZZ verify template followups …`),
 * made through the API as Administrator; the group removes them at the start, at the end and on a
 * signal, and the start-of-run sweep (`cleanup.mjs`) knows both names.
 */
import { addCleanup, runOwnCleanups } from '../cleanup.mjs'
import { apiSession } from '../leads-data.mjs'
import { signOutThroughMenu } from '../shell-ui.mjs'
import { until } from './review-fixes-3.mjs'

export const name = 'followups-1'
export const signedIn = true

const PREFIX = 'ZZ verify followups'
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
  const removeOwn = async (session) => {
    const rows = (await session.request('GET', `/api/v1/leads/?filters=${q({ first_name: ['like', `${tag}%`] })}&fields=${q(['name'])}&limit_page_length=0`)) ?? []
    if (!rows.length) return
    const result = await session.request('POST', '/api/v1/leads/bulk-delete/', { items: rows.map((row) => row.name), delete_linked: true })
    if (result?.failed?.length) throw new Error(`leads not deleted: ${result.failed.map((f) => `${f.name} (${f.message})`).join(', ')}`)
  }

  const t = {
    ...ctx,
    ctx,
    tag,
    asAdmin,
    me: user.key === 'administrator' ? 'Administrator' : user.username,
    other: userFor(user.key === 'sales-manager' ? 'sales-user' : 'sales-manager'),
    open: (to) => page.goto(`${BASE}${to}`, { waitUntil: 'domcontentloaded' }),
  }

  await step('set up: a lead (API)', () =>
    asAdmin(async (api) => {
      await removeOwn(api)
      forgets.push(addCleanup('the followups-1 test records', () => asAdmin(removeOwn)))
      t.lead = (await api.request('POST', '/api/v1/leads/', { first_name: `${tag} lead`, status: 'New', lead_owner: t.me, email: `zz-followups-${user.key}@example.com` })).name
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

const ITEMS = [signInPageFollows]
