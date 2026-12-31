/**
 * The sign-in pages' look; signing in, staying signed in, the token refresh, and signing out, per user; and, once per
 * run, the two refusals the login form must show in the backend's own words.
 *
 * Ends signed out. A later group that needs a session signs in again (the harness does it).
 */
import { randomBytes } from 'node:crypto'
import { backendShell } from '../backend-shell.mjs'
import { PREFIX, addCleanup } from '../cleanup.mjs'
import { directoryUser, signOutThroughMenu, waitForShellUser } from '../shell-ui.mjs'

export const name = 'auth'
export const signedIn = false

const LOGIN_PATH = '/api/v1/auth/login/'
const REFRESH_PATH = '/api/v1/auth/token/refresh/'
const ACCESS_KEY = 'crm:access_token'
const REFRESH_KEY = 'crm:refresh_token'

/**
 * The screen opened with an expired access token, and the requests it makes on its first
 * visit, each refused once before the replay. Not visited earlier in this group, so its
 * requests are not already cached.
 */
const EXPIRED_TOKEN_SCREEN = '/contacts/view'
const EXPIRED_TOKEN_REFUSED = [
  '/api/v1/contacts/list-view/',
  '/api/v1/views/',
  '/api/v1/meta/filterable-fields/',
  '/api/v1/meta/quick-filters/',
  '/api/v1/meta/sort-options/',
  '/api/v1/meta/group-by-fields/',
  '/api/v1/meta/doctype/',
  // The contacts list reads the organizations directory for the company logos (`react/lists-2`).
  '/api/v1/organizations/directory/',
]

/** The refusals run once per run, not per user: each wrong attempt counts toward the lockout. */
let refusalsDone = false

/** The pages' look runs once per run: nobody is signed in, so no role changes it. */
let looksDone = false

/** The sign-in pages, with the heading in the row beside the logo. */
const PAGES = [
  { name: 'login', path: '/login', title: 'SIGN IN', button: 'Sign in' },
  { name: 'forgot-password', path: '/forgot-password', title: 'RESET PASSWORD', button: 'Send reset link' },
  { name: 'update-password', path: '/update-password?key=zz-verify-look', title: 'CHOOSE A PASSWORD', button: 'Set password' },
  // Without a key the page refuses at once and asks the backend nothing (10 invitations an hour).
  { name: 'accept-invitation', path: '/accept-invitation', title: 'JOINING', button: 'Go to sign in' },
]
const PHONE = { width: 390, height: 844, deviceScaleFactor: 2 }

// No route can make a disabled account with a password: `password` is never writable and
// `enabled` is read-only on `/api/v1/users/` (PORT_MAP, User row). So backend_v2's own shell.
const CREATE_DISABLED = `
import os
from accounts.models import User
name = os.environ["VERIFY_THROWAWAY_USER"]
User.objects.filter(name=name).delete()
User.objects.create_user(name, os.environ["VERIFY_THROWAWAY_PWD"], enabled=False, first_name="Verify")
`
const REMOVE = `
import os
from accounts.models import User
User.objects.filter(name=os.environ["VERIFY_THROWAWAY_USER"]).delete()
`

/** The login form's error line (`ErrorMessage`, a red `<p>`), once it shows. */
async function loginError(page) {
  await page.waitForSelector('form p.text-red-600', { timeout: 10000 })
  return page.$eval('form p.text-red-600', (el) => el.innerText)
}

async function submitLogin(page, base, username, password) {
  await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('input[name="username"]', { timeout: 10000 })
  await page.type('input[name="username"]', username)
  await page.type('input[name="password"]', password)
  await page.click('button[type="submit"]')
}

async function refusals(ctx) {
  const { page, BASE, step, shot } = ctx
  const throwaway = {
    VERIFY_THROWAWAY_USER: `${PREFIX.disabledUser}${randomBytes(4).toString('hex')}@example.com`,
    VERIFY_THROWAWAY_PWD: randomBytes(18).toString('base64url'),
  }

  let created = false
  // An interrupted run removes it too (`cleanup.mjs`).
  const forget = addCleanup(`the disabled account ${throwaway.VERIFY_THROWAWAY_USER}`, async () =>
    backendShell(REMOVE, throwaway),
  )
  await step('set up a disabled throwaway account (backend_v2 Django shell)', async () => {
    backendShell(CREATE_DISABLED, throwaway)
    created = true
  })
  if (!created) {
    forget()
    return
  }

  try {
    await step(
      'a wrong password shows "Invalid login credentials"',
      async () => {
        await submitLogin(page, BASE, throwaway.VERIFY_THROWAWAY_USER, 'not-the-password')
        const text = await loginError(page)
        if (!text.includes('Invalid login credentials')) {
          throw new Error(`the form shows: ${JSON.stringify(text)}`)
        }
        await shot(page, 'login-wrong-password')
      },
      { expect: [{ status: 401, path: LOGIN_PATH }] },
    )

    await step(
      'a disabled account shows "User disabled or missing"',
      async () => {
        await submitLogin(
          page,
          BASE,
          throwaway.VERIFY_THROWAWAY_USER,
          throwaway.VERIFY_THROWAWAY_PWD,
        )
        const text = await loginError(page)
        if (!text.includes('User disabled or missing')) {
          throw new Error(`the form shows: ${JSON.stringify(text)}`)
        }
        await shot(page, 'login-disabled-account')
      },
      { expect: [{ status: 401, path: LOGIN_PATH }] },
    )
  } finally {
    await step('remove the throwaway account', async () => {
      backendShell(REMOVE, throwaway)
      forget()
    })
  }
}

/** The four pages at a desktop's and a phone's width, and the password's show/hide button. */
async function looks(ctx) {
  const { page, BASE, step, shot } = ctx

  for (const { name: screen, path, title, button } of PAGES) {
    await step(`${path}: the logo, "${title}", tall fields and a full-width button`, async () => {
      const desktop = page.viewport()
      try {
        for (const [suffix, viewport] of [['', desktop], ['-phone', PHONE]]) {
          await page.setViewport(viewport)
          await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' })
          await page.waitForFunction(
            (label) => [...document.querySelectorAll('button')].some((b) => b.innerText.trim() === label),
            { timeout: 10000 },
            button,
          )
          const seen = await page.evaluate((label) => {
            const box = (el) => el.getBoundingClientRect()
            const row = document.querySelector('[data-testid="auth-header"]')
            const main = box([...document.querySelectorAll('button')].find((b) => b.innerText.trim() === label))
            return {
              mark: Boolean(row?.querySelector('[data-testid="opencrm-logo"] svg')),
              words: row?.innerText.split('\n').map((w) => w.trim()).filter(Boolean),
              headings: document.querySelectorAll('h1').length,
              rowHeight: box(row).height,
              column: box(row).width,
              button: { width: main.width, height: main.height },
              fields: [...document.querySelectorAll('input')].map((el) => ({
                height: box(el).height,
                width: box(el).width,
                named: Boolean(el.getAttribute('aria-label')) && el.placeholder === el.getAttribute('aria-label'),
              })),
              overflow: document.documentElement.scrollWidth > innerWidth,
            }
          }, button)
          const wrong = []
          if (!seen.mark || seen.headings !== 1) wrong.push('the logo or the heading')
          if (JSON.stringify(seen.words) !== JSON.stringify(['OpenCRM', title])) wrong.push('the row')
          if (seen.rowHeight > 40) wrong.push('the row wraps')
          if (seen.button.width !== seen.column || seen.button.height !== 48) wrong.push('the button')
          if (seen.fields.some((f) => f.height !== 48 || f.width !== seen.column || !f.named)) wrong.push('a field')
          if (seen.overflow) wrong.push('the page scrolls sideways')
          if (wrong.length) throw new Error(`${wrong.join(', ')} at ${viewport.width}px: ${JSON.stringify(seen)}`)
          await shot(page, `auth-look-${screen}${suffix}`)
        }
      } finally {
        await page.setViewport(desktop)
      }
    })
  }

  await step('login: "Forgot your password?" is at the right, between the password and the button', async () => {
    await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('input[name="password"]', { timeout: 10000 })
    const at = await page.evaluate(() => {
      const box = (selector) => document.querySelector(selector).getBoundingClientRect().toJSON()
      return { password: box('input[name="password"]'), link: box('a[href="/forgot-password"]'), button: box('button[type="submit"]') }
    })
    if (at.link.top < at.password.bottom || at.link.bottom > at.button.top || Math.abs(at.link.right - at.button.right) > 1) {
      throw new Error(JSON.stringify(at))
    }
    await page.click('a[href="/forgot-password"]')
    await page.waitForFunction(() => location.pathname === '/forgot-password', { timeout: 10000 })
  })

  await step('each password field shows and hides its own text, and the button sends nothing', async () => {
    const sent = []
    const onRequest = (request) => {
      if (request.method() === 'POST') sent.push(new URL(request.url()).pathname)
    }
    page.on('request', onRequest)
    try {
      for (const { path, count } of [{ path: '/login', count: 1 }, { path: '/update-password?key=zz-verify-look', count: 2 }]) {
        await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' })
        await page.waitForSelector('input[type="password"]', { timeout: 10000 })
        // Filled, so that a button that submitted the form would send it.
        for (const field of await page.$$('input')) await field.type('zz verify typed')
        const state = () =>
          page.$$eval('button[aria-pressed]', (els) =>
            els.map((el) => `${el.parentElement.querySelector('input').type} ${el.getAttribute('aria-label')} ${el.getAttribute('aria-pressed')}`),
          )
        const hidden = 'password Show password false'
        const shown = 'text Hide password true'
        const expectState = async (when, want) => {
          const now = await state()
          if (JSON.stringify(now) !== JSON.stringify(want)) throw new Error(`${path}, ${when}: ${JSON.stringify(now)}`)
        }
        await expectState('at first', Array(count).fill(hidden))
        for (let i = 0; i < count; i++) {
          const toggle = (await page.$$('button[aria-pressed]'))[i]
          const others = (mine) => Array.from({ length: count }, (_, n) => (n === i ? mine : hidden))
          await toggle.click()
          await expectState(`field ${i + 1} shown`, others(shown))
          if (count === 1) await shot(page, 'auth-look-login-password-shown')
          // From the field, Tab reaches the button; Space presses it.
          await (await page.$$('input[autocomplete$="password"]'))[i].focus()
          await page.keyboard.press('Tab')
          await page.keyboard.press('Space')
          await expectState(`field ${i + 1} hidden from the keyboard`, others(hidden))
        }
      }
      if (sent.length) throw new Error(`sent: ${sent.join(', ')}`)
    } finally {
      page.off('request', onRequest)
    }
  })
}

/**
 * The shell is up: the user menu shows the signed-in user's full name, as the users
 * directory gives it.
 */
async function shellShowsUser(page) {
  await page.waitForSelector('[data-testid="user-full-name"]', { timeout: 15000 })
  const entry = await directoryUser(page)
  if (!entry) throw new Error('the users directory has no row for the signed-in user')
  await waitForShellUser(page, entry.full_name)
}

const storedTokens = (page) =>
  page.evaluate(
    (keys) => ({ access: localStorage.getItem(keys[0]), refresh: localStorage.getItem(keys[1]) }),
    [ACCESS_KEY, REFRESH_KEY],
  )

/** The `/private/files` copy of the access token (`src/auth/tokens.ts`), or null. */
async function fileCookie(page) {
  const cookies = await page.browserContext().cookies()
  return cookies.find((c) => c.name === 'access_token' && c.path === '/private/files') ?? null
}

export async function run(ctx) {
  const { page, BASE, step, shot } = ctx

  await step('login page renders', async () => {
    await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('input[name="username"]', { timeout: 10000 })
    await shot(page, 'login')
  })

  if (!looksDone) {
    looksDone = true
    await looks(ctx)
  }

  if (!refusalsDone) {
    refusalsDone = true
    await refusals(ctx)
  }

  if (!(await ctx.signIn())) return

  await step('the shell renders with the signed-in user', async () => {
    await shellShowsUser(page)
    const tokens = await storedTokens(page)
    if (!tokens.access || !tokens.refresh) throw new Error('no token pair stored')
    const cookie = await fileCookie(page)
    if (cookie?.value !== tokens.access) throw new Error('the /private/files cookie is not the access token')
    await shot(page, 'signed-in-shell')
  })

  await step('a reload keeps the user signed in', async () => {
    await page.reload({ waitUntil: 'domcontentloaded' })
    await shellShowsUser(page)
  })

  // Opening the dashboard reads `GET /api/v1/dashboard/` for the first time this session; with
  // the access token made unusable it answers 401 once, before the replay. (The app turns
  // off refetch-on-focus, so a new screen is the way to make a request on demand.)
  const replayed = ['/api/v1/dashboard/', '/api/v1/users/directory/', '/api/v1/views/']
  await step(
    'an unusable access token is refreshed once and the request replayed',
    async () => {
      await new Promise((resolve) => setTimeout(resolve, 1500))
      const before = await storedTokens(page)

      // The same claims with a broken signature: the route guard still reads a user from it,
      // so the app navigates, and backend_v2 refuses it with a 401.
      await page.evaluate((key) => {
        const [header, payload, signature] = localStorage.getItem(key).split('.')
        localStorage.setItem(key, `${header}.${payload}.${signature.split('').reverse().join('')}x`)
      }, ACCESS_KEY)

      const seen = []
      const onResponse = (response) => {
        const url = new URL(response.url())
        if (url.pathname.startsWith('/api/')) {
          seen.push({ method: response.request().method(), path: url.pathname, status: response.status() })
        }
      }
      page.on('response', onResponse)
      try {
        await page.click('aside a[href="/dashboard"]')
        await page.waitForFunction(
          (key, old) => localStorage.getItem(key) && localStorage.getItem(key) !== old,
          { timeout: 15000 },
          REFRESH_KEY,
          before.refresh,
        )
        await new Promise((resolve) => setTimeout(resolve, 2000))
      } finally {
        page.off('response', onResponse)
      }

      const refreshes = seen.filter((r) => r.path === REFRESH_PATH)
      if (refreshes.length !== 1 || refreshes[0].status !== 200) {
        throw new Error(`expected one refresh answered 200, saw ${JSON.stringify(refreshes)}`)
      }
      const refused = seen.filter((r) => r.status === 401)
      if (!refused.length) throw new Error('no request was refused with 401')
      for (const r of refused) {
        const at = seen.indexOf(r)
        const replay = seen.slice(at + 1).find((s) => s.path === r.path && s.method === r.method)
        if (!replay || replay.status >= 400) {
          throw new Error(`${r.method} ${r.path} was not replayed successfully`)
        }
      }
      const after = await storedTokens(page)
      if (after.refresh === before.refresh) throw new Error('the refresh token did not rotate')
      const cookie = await fileCookie(page)
      if (cookie?.value !== after.access) {
        throw new Error('the /private/files cookie was not rewritten with the new token')
      }
      console.log(
        `        ${refused.length} refused, 1 refresh, replayed: ${refused.map((r) => r.path).join(', ')}`,
      )
      await shot(page, 'after-token-refresh')
    },
    { expect: replayed.map((p) => ({ status: 401, path: p })) },
  )

  // An access token past its `exp`, in a tab that is signed in: the guard lets the move to
  // another screen through, as Vue's does (its session store decides "signed in" once, at
  // load, and on sign-in), and the screen's first request answers 401 and is refreshed. The
  // signature no longer matches the rebuilt payload; backend_v2 answers 401 either way.
  await step(
    'an expired access token does not send the user to login on navigation',
    async () => {
      await new Promise((resolve) => setTimeout(resolve, 1500))
      const before = await storedTokens(page)

      await page.evaluate((key) => {
        const [header, payload, signature] = localStorage.getItem(key).split('.')
        const decode = (part) => JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/')))
        const encode = (value) =>
          btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
        const claims = decode(payload)
        claims.exp = Math.floor(Date.now() / 1000) - 60
        localStorage.setItem(key, `${header}.${encode(claims)}.${signature}`)
      }, ACCESS_KEY)

      const seen = []
      const paths = []
      const onResponse = (response) => {
        const url = new URL(response.url())
        if (url.pathname.startsWith('/api/')) {
          seen.push({ method: response.request().method(), path: url.pathname, status: response.status() })
        }
      }
      const onNavigated = (frame) => {
        if (frame === page.mainFrame()) paths.push(new URL(frame.url()).pathname)
      }
      page.on('response', onResponse)
      page.on('framenavigated', onNavigated)
      try {
        await page.click(`aside a[href="${EXPIRED_TOKEN_SCREEN}"]`)
        // Ends early on the login page, so the check below names where the tab went.
        await page.waitForFunction(
          (key, old) =>
            location.pathname.startsWith('/login') ||
            (localStorage.getItem(key) && localStorage.getItem(key) !== old),
          { timeout: 15000 },
          REFRESH_KEY,
          before.refresh,
        )
        await new Promise((resolve) => setTimeout(resolve, 2000))
      } finally {
        page.off('response', onResponse)
        page.off('framenavigated', onNavigated)
      }

      const where = await page.evaluate(() => location.pathname)
      // The list opens at its default view type, as `router.js` sends it (`/contacts/view/list`).
      if (where !== `${EXPIRED_TOKEN_SCREEN}/list`) throw new Error(`the tab is at ${where}`)
      if (paths.some((p) => p.startsWith('/login'))) {
        throw new Error(`the tab passed through the login page: ${paths.join(' -> ')}`)
      }
      const refreshes = seen.filter((r) => r.path === REFRESH_PATH)
      if (refreshes.length !== 1 || refreshes[0].status !== 200) {
        throw new Error(`expected one refresh answered 200, saw ${JSON.stringify(refreshes)}`)
      }
      const refused = seen.filter((r) => r.status === 401)
      if (!refused.length) throw new Error('no request was refused with 401')
      for (const r of refused) {
        const at = seen.indexOf(r)
        const replay = seen.slice(at + 1).find((s) => s.path === r.path && s.method === r.method)
        if (!replay || replay.status >= 400) {
          throw new Error(`${r.method} ${r.path} was not replayed successfully`)
        }
      }
      const failed = seen.filter((r) => r.status >= 400 && r.status !== 401)
      if (failed.length) throw new Error(`requests failed: ${JSON.stringify(failed)}`)
      await shellShowsUser(page)
      console.log(
        `        at ${where}; ${refused.length} refused, 1 refresh, replayed: ${refused.map((r) => r.path).join(', ')}`,
      )
      await shot(page, 'after-expired-token-navigation')
    },
    { expect: EXPIRED_TOKEN_REFUSED.map((p) => ({ status: 401, path: p })) },
  )

  let oldRefresh = null
  await step('signing out returns to the login screen and clears the session', async () => {
    oldRefresh = (await storedTokens(page)).refresh
    await signOutThroughMenu(page)
    await page.waitForFunction(() => location.pathname === '/login', { timeout: 15000 })
    await page.waitForSelector('input[name="username"]', { timeout: 10000 })
    const tokens = await storedTokens(page)
    if (tokens.access || tokens.refresh) throw new Error('tokens are still stored')
    if (await fileCookie(page)) throw new Error('the /private/files cookie is still set')
    ctx.signedIn = false
    await shot(page, 'signed-out')
  })

  await step(
    'the signed-out refresh token is revoked',
    async () => {
      const status = await page.evaluate(
        async (url, refresh) =>
          (
            await fetch(url, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ refresh }),
            })
          ).status,
        REFRESH_PATH,
        oldRefresh,
      )
      if (status !== 401) throw new Error(`the old refresh token still answers ${status}`)
    },
    { expect: [{ status: 401, path: REFRESH_PATH }] },
  )

  // A `redirect` that is not a path inside the app is refused: signing in lands where `/`
  // lands, with the shell drawn (`src/auth/loginRedirect.ts`).
  for (const target of ['https://example.com', '//example.com']) {
    await step(`signing in from /login?redirect=${target} lands inside the app`, async () => {
      await page.goto(`${BASE}/login?redirect=${encodeURIComponent(target)}`, {
        waitUntil: 'domcontentloaded',
      })
      await page.waitForSelector('input[name="username"]', { timeout: 10000 })
      await page.type('input[name="username"]', ctx.user.username)
      await page.type('input[name="password"]', ctx.user.password)
      await page.click('button[type="submit"]')
      await page.waitForFunction(
        () => location.pathname !== '/login' && document.querySelector('aside'),
        { timeout: 30000 },
      )
      await shellShowsUser(page)
      const where = await page.evaluate(() => ({ origin: location.origin, path: location.pathname }))
      if (where.origin !== new URL(BASE).origin || where.path.includes('example.com')) {
        throw new Error(`landed on ${where.origin}${where.path}`)
      }
      if ((await ctx.text()).includes('Page not found')) throw new Error(`"Page not found" at ${where.path}`)
      console.log(`        landed on ${where.path}`)
      await shot(page, `login-redirect-refused-${target.startsWith('//') ? 'protocol-relative' : 'absolute'}`)
      await signOutThroughMenu(page)
      await page.waitForFunction(() => location.pathname === '/login', { timeout: 15000 })
    })
  }

  await step('a protected address sends a signed-out visitor to login', async () => {
    await page.goto(`${BASE}/notifications`, { waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => location.pathname === '/login', { timeout: 10000 })
    const search = await page.evaluate(() => location.search)
    if (!search.includes('redirect=')) throw new Error(`no redirect back: ${search}`)
  })
}
