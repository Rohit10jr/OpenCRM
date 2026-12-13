/**
 * Signing in, staying signed in, the token refresh, and signing out, per user; and, once per
 * run, the two refusals the login form must show in the backend's own words.
 *
 * Ends signed out. A later group that needs a session signs in again (the harness does it).
 */
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const name = 'auth'
export const signedIn = false

const LOGIN_PATH = '/api/v1/auth/login/'
const REFRESH_PATH = '/api/v1/auth/token/refresh/'
const ACCESS_KEY = 'crm:access_token'
const REFRESH_KEY = 'crm:refresh_token'

/** The refusals run once per run, not per user: each wrong attempt counts toward the lockout. */
let refusalsDone = false

const BACKEND = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../backend_v2')

function backendPython() {
  if (process.env.CRM_BACKEND_PYTHON) return process.env.CRM_BACKEND_PYTHON
  return [
    path.join(BACKEND, '.venv', 'bin', 'python'),
    path.join(BACKEND, '.venv', 'Scripts', 'python.exe'),
  ].find((candidate) => existsSync(candidate))
}

/**
 * Runs Python in backend_v2's own Django shell. No route can make a disabled account with a
 * password: `password` is never writable and `enabled` is read-only on `/api/v1/users/`
 * (PORT_MAP, User row). Values travel in the environment, never on the command line.
 */
function backendShell(code, env) {
  const python = backendPython()
  if (!python) throw new Error("backend_v2's Python not found (set CRM_BACKEND_PYTHON)")
  execFileSync(python, ['manage.py', 'shell', '-c', code], {
    cwd: BACKEND,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'ignore', 'pipe'],
  })
}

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
    VERIFY_THROWAWAY_USER: `verify-disabled-${randomBytes(4).toString('hex')}@example.com`,
    VERIFY_THROWAWAY_PWD: randomBytes(18).toString('base64url'),
  }

  let created = false
  await step('set up a disabled throwaway account (backend_v2 Django shell)', async () => {
    backendShell(CREATE_DISABLED, throwaway)
    created = true
  })
  if (!created) return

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
    await step('remove the throwaway account', async () => backendShell(REMOVE, throwaway))
  }
}

/** The shell is up: the sidebar, and the signed-in user's name in it. */
async function shellShowsUser(page, username) {
  await page.waitForFunction(
    (who) => {
      const aside = document.querySelector('aside')
      return location.pathname !== '/login' && aside && aside.innerText.includes(who)
    },
    { timeout: 15000 },
    username,
  )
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
  const { page, BASE, step, shot, user } = ctx

  await step('login page renders', async () => {
    await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('input[name="username"]', { timeout: 10000 })
    await shot(page, 'login')
  })

  if (!refusalsDone) {
    refusalsDone = true
    await refusals(ctx)
  }

  if (!(await ctx.signIn())) return

  await step('the shell renders with the signed-in user', async () => {
    await shellShowsUser(page, user.username)
    const tokens = await storedTokens(page)
    if (!tokens.access || !tokens.refresh) throw new Error('no token pair stored')
    const cookie = await fileCookie(page)
    if (cookie?.value !== tokens.access) throw new Error('the /private/files cookie is not the access token')
    await shot(page, 'signed-in-shell')
  })

  await step('a reload keeps the user signed in', async () => {
    await page.reload({ waitUntil: 'domcontentloaded' })
    await shellShowsUser(page, user.username)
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

  let oldRefresh = null
  await step('signing out returns to the login screen and clears the session', async () => {
    oldRefresh = (await storedTokens(page)).refresh
    await page.click('button[title="Sign out"]')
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

  await step('a protected address sends a signed-out visitor to login', async () => {
    await page.goto(`${BASE}/notifications`, { waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => location.pathname === '/login', { timeout: 10000 })
    const search = await page.evaluate(() => location.search)
    if (!search.includes('redirect=')) throw new Error(`no redirect back: ${search}`)
  })
}
