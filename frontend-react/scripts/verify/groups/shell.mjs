/**
 * The shell after sign-in, per user: every request it makes succeeds, with no console error;
 * the sidebar shows exactly the entries Vue's `AppSidebar.vue` shows that user; the user menu
 * opens with the user's name and Vue's rows; the sidebar collapses and expands; the narrow
 * sidebar opens as a drawer; and a private file loads with the file cookie and is refused
 * without it.
 *
 * Signs in itself (`signedIn` false), so that it sees every request from the login answer on.
 */
import {
  closeUserMenu,
  directoryUser,
  openUserMenu,
  shownFullName,
  waitForShellUser,
} from '../shell-ui.mjs'

export const name = 'shell'
export const signedIn = false
/** It signs in itself, so the run must read the user's password. */
export const signsIn = true

/** Where `/` lands with no default view: the leads list (`router.js`, `Home`). */
const LANDING = '/leads/view/list'

const LIST_LINKS = ['Leads', 'Deals', 'Contacts', 'Organizations', 'Notes', 'Tasks', 'Call Logs']

/**
 * `AppSidebar.vue`, top to bottom, for a role: Notifications; Dashboard (not in the narrow
 * sidebar); the lists; then, on a wide screen, Getting started while the onboarding steps are
 * open or Help once they are done, Clear Demo Data for a manager while demo data exists, and
 * Collapse. Kept beside `src/components/layout/shell.ts`, which the unit tests cover; this is
 * what the browser must show. The seed has no saved views, so no view section.
 */
function expectedEntries({ role, narrow, demoDataCreated, onboardingDone }) {
  const manager = role === 'Sales Manager' || role === 'System Manager'
  const entries = ['Notifications', ...(narrow ? [] : ['Dashboard']), ...LIST_LINKS]
  if (narrow) return entries
  if (!onboardingDone) entries.push('Getting started')
  if (manager && demoDataCreated) entries.push('Clear Demo Data')
  if (onboardingDone) entries.push('Help')
  entries.push('Collapse')
  return entries
}

/** The menu rows `FCRM Settings` gives every role by default, on a wide screen. */
const MENU_ROWS = ['Apps', 'Settings', 'About', 'Log out']

/** The labels of the sidebar's rows, in order. */
const sidebarEntries = (page) =>
  page.$$eval('aside [data-sidebar-entry]', (rows) => rows.map((row) => row.dataset.sidebarEntry))

const asideBox = (page) =>
  page.evaluate(() => {
    const box = document.querySelector('aside').getBoundingClientRect()
    return { left: box.left, right: box.right, width: box.width }
  })

/** A read with the page's own token, for what the expected entries depend on. */
const apiGet = (page, route, method = 'GET') =>
  page.evaluate(
    async (url, verb) => {
      const token = localStorage.getItem('crm:access_token')
      const response = await fetch(url, { method: verb, headers: { Authorization: `Bearer ${token}` } })
      return (await response.json()).message
    },
    route,
    method,
  )

/** A one-pixel PNG, uploaded as a private file and removed again. */
const PIXEL =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg=='

export async function run(ctx) {
  const { page, BASE, step, shot } = ctx

  // Every API answer from here until the shell is idle: what the shell asks for after sign-in.
  const seen = []
  const onResponse = (response) => {
    const url = new URL(response.url())
    if (url.pathname.startsWith('/api/')) {
      seen.push({
        method: response.request().method(),
        path: url.pathname,
        query: url.search,
        status: response.status(),
      })
    }
  }
  // The page's own requests, to tell when it is idle. Puppeteer's `waitForNetworkIdle` was
  // tried and, about one run in four, never settled with nothing open and nothing started
  // after the last read; this counts the same events itself.
  const inFlight = new Set()
  const started = []
  let lastActivity = Date.now()
  const onRequest = (request) => {
    inFlight.add(request)
    started.push(request.url().replace(/^https?:\/\/[^/]+/, '').slice(0, 100))
    lastActivity = Date.now()
  }
  const onDone = (request) => {
    inFlight.delete(request)
    lastActivity = Date.now()
  }
  /** No request open and none started for `idleTime` ms. */
  const waitForIdle = async (idleTime, timeout) => {
    const deadline = Date.now() + timeout
    while (inFlight.size || Date.now() - lastActivity < idleTime) {
      if (Date.now() > deadline) {
        const open = [...inFlight].map((r) => r.url()).join(', ') || 'none'
        throw new Error(`not idle after ${timeout} ms; open: ${open}; last: ${started.slice(-3).join(' | ')}`)
      }
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
  }
  page.on('response', onResponse)
  page.on('request', onRequest)
  page.on('requestfinished', onDone)
  page.on('requestfailed', onDone)
  try {
    if (ctx.signedIn) {
      await step('open the app at / (already signed in)', async () => {
        await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' })
      })
    } else if (!(await ctx.signIn())) {
      return
    }
    await step('the shell settles after sign-in, on the leads list, with every request answered', async () => {
      await page.waitForFunction((path) => location.pathname === path, { timeout: 15000 }, LANDING)
      await page.waitForSelector('aside [data-sidebar-entry="Notifications"]', { timeout: 15000 })
      // The full users list is fetched when the browser is idle (`stores/users.js`), so idle
      // means after it.
      const deadline = Date.now() + 30000
      while (!seen.some((r) => r.path === '/api/v1/users/directory/' && r.query.includes('include_all'))) {
        if (Date.now() > deadline) throw new Error('the full users list was never read')
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
      await waitForIdle(2500, 30000)
    })
  } finally {
    page.off('response', onResponse)
    page.off('request', onRequest)
    page.off('requestfinished', onDone)
    page.off('requestfailed', onDone)
  }

  await step('list the requests the shell made', async () => {
    for (const r of seen) console.log(`        ${r.method} ${r.path}${r.query} ${r.status}`)
    const failed = seen.filter((r) => r.status >= 400)
    if (failed.length) {
      throw new Error(`failed: ${failed.map((r) => `${r.method} ${r.path} ${r.status}`).join(', ')}`)
    }
    if (!seen.some((r) => r.path === '/api/v1/users/directory/')) {
      throw new Error('the users directory was never read')
    }
  })

  let me = null
  await step('the sidebar shows exactly the entries for the role', async () => {
    me = await directoryUser(page)
    if (!me) throw new Error('the users directory has no row for the signed-in user')
    const boot = await apiGet(page, '/api/v1/boot/', 'POST')
    // Vue's rule: finished once this browser's flag says so, or every stored step is completed.
    const onboarding = await apiGet(page, '/api/v1/onboarding/status/')
    const steps = onboarding?.frappecrm_onboarding_status
    const flagged = await page.evaluate(
      (user) => localStorage.getItem(`isOnboardingStepsCompletedfrappecrm${user}`) === 'true',
      me.name,
    )
    const onboardingDone = flagged || (Array.isArray(steps) && steps.length > 0 && steps.every((s) => s.completed))
    const expected = expectedEntries({
      role: me.role,
      narrow: false,
      demoDataCreated: Boolean(boot?.demo_data_created),
      onboardingDone,
    })
    const shown = await sidebarEntries(page)
    if (JSON.stringify(shown) !== JSON.stringify(expected)) {
      throw new Error(`role ${me.role}: expected ${JSON.stringify(expected)}, shown ${JSON.stringify(shown)}`)
    }
    console.log(`        ${me.role}: ${shown.join(', ')}`)
    await shot(page, 'shell')
  })

  await step('the user menu opens with the user’s name and Vue’s rows', async () => {
    const name = await shownFullName(page)
    if (!me || name !== me.full_name) throw new Error(`the menu shows "${name}", not "${me?.full_name}"`)
    const rows = await openUserMenu(page)
    if (JSON.stringify(rows) !== JSON.stringify(MENU_ROWS)) {
      throw new Error(`menu rows: ${JSON.stringify(rows)}`)
    }
    await shot(page, 'shell-user-menu')
    await closeUserMenu(page)
  })

  await step('the sidebar collapses to icons and expands again', async () => {
    const open = await asideBox(page)
    await page.click('aside button[aria-label="Collapse"]')
    await page.waitForFunction(() => document.querySelector('aside').getBoundingClientRect().width < 60, {
      timeout: 5000,
    })
    const stored = await page.evaluate(() => localStorage.getItem('isSidebarCollapsed'))
    if (stored !== 'true') throw new Error(`isSidebarCollapsed is ${stored}`)
    await new Promise((resolve) => setTimeout(resolve, 400))
    await shot(page, 'shell-collapsed')
    await page.click('aside button[aria-label="Expand"]')
    await page.waitForFunction(
      (width) => document.querySelector('aside').getBoundingClientRect().width >= width - 1,
      { timeout: 5000 },
      open.width,
    )
  })

  await step('the narrow sidebar is a drawer with the narrow entries', async () => {
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 })
    try {
      await page.waitForSelector('button[aria-label="Open menu"]', { visible: true, timeout: 5000 })
      await page.waitForFunction(() => document.querySelector('aside').getBoundingClientRect().right <= 0, {
        timeout: 5000,
      })
      await page.click('button[aria-label="Open menu"]')
      await page.waitForFunction(() => document.querySelector('aside').getBoundingClientRect().left >= 0, {
        timeout: 5000,
      })
      const shown = await sidebarEntries(page)
      const expected = expectedEntries({ role: me?.role, narrow: true })
      if (JSON.stringify(shown) !== JSON.stringify(expected)) {
        throw new Error(`expected ${JSON.stringify(expected)}, shown ${JSON.stringify(shown)}`)
      }
      await new Promise((resolve) => setTimeout(resolve, 400))
      await shot(page, 'shell-narrow')
      // A link closes the drawer.
      await page.click('aside [data-sidebar-entry="Deals"]')
      await page.waitForFunction(() => document.querySelector('aside').getBoundingClientRect().right <= 0, {
        timeout: 10000,
      })
    } finally {
      await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 })
    }
  })

  await step('a private file loads with the file cookie and is refused without it', async () => {
    await page.goto(`${BASE}${LANDING}`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('aside [data-sidebar-entry="Notifications"]', { timeout: 15000 })
    const result = await page.evaluate(async (pixel) => {
      const token = localStorage.getItem('crm:access_token')
      const bytes = Uint8Array.from(atob(pixel), (c) => c.charCodeAt(0))
      const form = new FormData()
      form.append('file', new Blob([bytes], { type: 'image/png' }), `verify-shell-${Date.now()}.png`)
      form.append('is_private', '1')
      const uploaded = await fetch('/api/v1/files/upload/', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      })
      const file = (await uploaded.json()).message
      let loaded = false
      let withoutCookie = 0
      let deleted = 0
      try {
        // The way an avatar or a brand logo is fetched: an <img>, which can carry no header.
        loaded = await new Promise((resolve) => {
          const img = new Image()
          img.onload = () => resolve(img.naturalWidth === 1)
          img.onerror = () => resolve(false)
          img.src = file.file_url
        })
        withoutCookie = (await fetch(file.file_url, { credentials: 'omit' })).status
      } finally {
        deleted = (
          await fetch(`/api/v1/files/${encodeURIComponent(file.name)}/`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${token}` },
          })
        ).status
      }
      return { url: file.file_url, name: file.name, loaded, withoutCookie, deleted }
    }, PIXEL)
    if (!result.url.startsWith('/private/files/')) throw new Error(`not private: ${result.url}`)
    if (!result.loaded) throw new Error(`${result.url} did not load as an image when signed in`)
    if (result.withoutCookie < 400) {
      throw new Error(`${result.url} answered ${result.withoutCookie} without the cookie`)
    }
    if (result.deleted < 200 || result.deleted >= 300) {
      throw new Error(`deleting the uploaded file ${result.name} answered ${result.deleted}`)
    }
    console.log(
      `        ${result.url}: loads signed in; ${result.withoutCookie} without the cookie; deleted (${result.deleted})`,
    )
  })

  // Leaves the session signed in, for a later group.
  await step('back to the shell at the leads list', async () => {
    if (me) await waitForShellUser(page, me.full_name)
  })
}
