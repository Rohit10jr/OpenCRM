/**
 * The shared harness: the browser, one session per user (its own page, `step`, `shot`, sign
 * in), and the WebSocket, API-failure and console watches every group reports into.
 */
import puppeteer from 'puppeteer'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { isStopping } from './cleanup.mjs'
import { failedShotFileName, matchesExpectation, shotFileName } from './config.mjs'

/**
 * The system Chromium when `PUPPETEER_EXECUTABLE_PATH` or `CHROME_PATH` names one, otherwise
 * the browser puppeteer downloaded at install. (Puppeteer reads the first variable itself
 * too; passing it here keeps `CHROME_PATH` as a second way in.)
 */
export function launchBrowser() {
  const executablePath =
    process.env.PUPPETEER_EXECUTABLE_PATH || process.env.CHROME_PATH || undefined
  // Puppeteer's own signal handlers kill the browser and exit at once; the run's handlers
  // (`verify-browser.mjs`) clean up first and close the browser themselves.
  return puppeteer.launch({
    headless: true,
    executablePath,
    args: ['--no-sandbox'],
    handleSIGINT: false,
    handleSIGTERM: false,
  })
}

/**
 * One user's run: a fresh browser context, so no token or storage carries over from the
 * previous user.
 */
/** The `sessionStorage` key under which a group runs with the user's real checklist. */
export const LIVE_ONBOARDING = 'verify:live-onboarding'

export async function createSession({ browser, base, user, shotsDir, userFor, mailLogs = [] }) {
  mkdirSync(shotsDir, { recursive: true })

  const context = await browser.createBrowserContext()
  const page = await context.newPage()
  // Twice the pixels, so the screenshots read sharply; the layout is still 1440 by 900.
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 })

  // Vue opens the getting-started panel on every page load until the user has finished the
  // checklist, and each record a group makes would tick a step of the seed user's stored
  // checklist. So every group runs as a user this browser marks finished, with Vue's own flag
  // (`isOnboardingStepsCompletedfrappecrm<user>`); `pages-welcome-errors` turns that off for
  // its own steps (`LIVE_ONBOARDING`).
  await page.evaluateOnNewDocument(
    (username, live) => {
      if (sessionStorage.getItem(live)) return
      localStorage.setItem(`isOnboardingStepsCompletedfrappecrm${username}`, 'true')
    },
    user.username,
    LIVE_ONBOARDING,
  )

  // The access token lives five minutes. A page loaded with an expired one renews it first
  // (`src/auth/SessionGate.tsx`; `review-fixes-4` checks that), but one that runs out while the
  // page loads has its requests refused once and sent again, which the watch below counts as
  // failures in whatever step was running. So before each load a token that expires within a
  // minute is exchanged in the page itself, as the app's `setTokens` stores it; no token leaves
  // the page.
  const keepSessionFresh = async () => {
    try {
      if (!page.url().startsWith(base)) return
      await page.evaluate(async () => {
        const ACCESS = 'crm:access_token'
        const REFRESH = 'crm:refresh_token'
        const expiresIn = () => {
          const token = localStorage.getItem(ACCESS)
          if (!token) return Infinity
          try {
            const claims = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
            return claims.exp * 1000 - Date.now()
          } catch {
            return Infinity
          }
        }
        if (expiresIn() > 60000 || !localStorage.getItem(REFRESH)) return
        // Already expired: a request of the app's may be refreshing it now; let it finish first.
        if (expiresIn() <= 0) await new Promise((resolve) => setTimeout(resolve, 1500))
        if (expiresIn() > 60000) return
        const response = await fetch('/api/v1/auth/token/refresh/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refresh: localStorage.getItem(REFRESH) }),
        })
        if (!response.ok) return
        const pair = (await response.json())?.message
        if (!pair?.access || !pair?.refresh) return
        localStorage.setItem(ACCESS, pair.access)
        localStorage.setItem(REFRESH, pair.refresh)
        document.cookie = `access_token=${pair.access}; path=/private/files; SameSite=Lax`
      })
    } catch {
      // A closed page or one mid-navigation: the load below shows what state it is in.
    }
  }
  const goto = page.goto.bind(page)
  const reload = page.reload.bind(page)
  page.goto = async (...args) => {
    await keepSessionFresh()
    return goto(...args)
  }
  page.reload = async (...args) => {
    await keepSessionFresh()
    return reload(...args)
  }

  const problems = []
  const results = { passed: 0, failed: 0 }

  const shot = async (target, screen) =>
    target.screenshot({ path: path.join(shotsDir, shotFileName(screen, user.key)), fullPage: false })
  /** A screenshot of someone other than the session's user, such as a throwaway account. */
  const shotAs = async (target, screen, userKey) =>
    target.screenshot({ path: path.join(shotsDir, shotFileName(screen, userKey)), fullPage: false })

  /**
   * What `target` shows as a step fails. The step has failed already, so a page that cannot be
   * drawn (closed, or still navigating) only goes without its picture.
   */
  let failedShots = 0
  const shotFailed = async (target) => {
    const file = failedShotFileName(session.group, ++failedShots, user.key)
    let timer
    const late = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('the page was not drawn in 10 seconds')), 10000)
    })
    try {
      await Promise.race([target.screenshot({ path: path.join(shotsDir, file) }), late])
      console.log(`        screenshot: ${file}`)
    } catch (error) {
      console.log(`        no screenshot of the failure — ${error.message}`)
    } finally {
      clearTimeout(timer)
    }
  }

  /**
   * WebSocket handshakes, watched through CDP.
   *
   * The alternative was exporting connection state from the app purely so a test could read
   * it. This asks the browser what actually happened on the wire instead, which is both
   * stronger evidence and no change to the product.
   */
  // Only `/ws/realtime` counts. Vite's own HMR socket is also `ws://127.0.0.1:5174/?token=…`,
  // which is close enough to ours to have passed this assertion for the wrong reason once.
  const REALTIME_PATH = '/ws/realtime'
  const sockets = { created: [], accepted: [], byId: new Map() }
  const cdp = await page.createCDPSession()
  await cdp.send('Network.enable')
  cdp.on('Network.webSocketCreated', ({ requestId, url }) => {
    sockets.byId.set(requestId, url)
    if (url.includes(REALTIME_PATH)) sockets.created.push(url)
  })
  cdp.on('Network.webSocketHandshakeResponseReceived', ({ requestId, response }) => {
    if ((sockets.byId.get(requestId) ?? '').includes(REALTIME_PATH)) {
      sockets.accepted.push(response.status)
    }
  })

  /** Which step is running, and the failures it declared, so a response can be charged to it. */
  let currentStep = 'startup'
  let currentExpect = []

  /**
   * Every non-2xx API response, with its path and status.
   *
   * The console handler below only ever said "Failed to load resource: 404", which names
   * neither the endpoint nor the screen that asked for it — a run with twelve of those told
   * you something was wrong and nothing else. This records the actual request, so a failure
   * is an address you can look up in `backend_v2/docs/PORT_MAP.md`.
   */
  const apiFailures = []
  page.on('response', async (response) => {
    const url = response.url()
    if (!url.includes('/api/')) return
    const status = response.status()
    if (status < 400) return
    // The path is the useful half; the host and query string are noise.
    const requestPath = url.replace(/^https?:\/\/[^/]+/, '').split('?')[0]
    // Taken now, before the body is awaited: by then the next step may have started.
    const failure = {
      path: requestPath,
      status,
      step: currentStep,
      expected: matchesExpectation({ path: requestPath, status }, currentExpect),
      reason: '',
    }
    apiFailures.push(failure)

    // The body, because a bare "400" says a request was refused and not why. The error body
    // puts the reason in `exception` or `message`, and that sentence is usually the whole
    // diagnosis.
    try {
      const body = await response.text()
      const parsed = JSON.parse(body)
      let reason = parsed.exception || parsed.message || parsed._error_message || ''
      if (typeof reason !== 'string') reason = JSON.stringify(reason)
      if (!reason) reason = body.slice(0, 160)
      failure.reason = reason.slice(0, 200)
    } catch {
      // A redirect or an already-consumed body. The status and path still stand.
    }
  })

  page.on('console', (message) => {
    // Resource errors are recorded above with their URL; this line would add a duplicate
    // that names nothing.
    if (message.text().startsWith('Failed to load resource')) return
    if (message.type() === 'error') problems.push(`console: ${message.text()}`)
  })
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`))

  /**
   * Run one step. `expect` lists API failures the step causes on purpose
   * (`[{ status, path }]`); those do not fail the run. Any other failed request still does.
   */
  const step = async (label, fn, { expect = [] } = {}) => {
    // Stopping on a signal: the run's clean-ups are removing what the steps made.
    if (isStopping()) {
      console.log(`  skip  ${label} — the run is stopping`)
      return
    }
    currentStep = label
    currentExpect = expect
    try {
      await fn()
      results.passed++
      console.log(`  ok    ${label}`)
    } catch (error) {
      results.failed++
      console.log(`  FAIL  ${label} — ${error.message}`)
      problems.push(`${label}: ${error.message}`)
      if (!isStopping()) await shotFailed(page)
    }
  }

  const text = () => page.evaluate(() => document.body.innerText)

  /**
   * The list's total, from the footer's "<shown> of <total>", not the rendered row count.
   *
   * The table is capped at `page_length`, so "one more row than before" stopped being true
   * the moment repeated runs pushed the list past 20 — an assertion that broke on its own
   * success. An empty list has no footer, and counts 0.
   */
  const totalRows = () =>
    page.evaluate(() => {
      const total = document.querySelector('[data-testid="total-count"]')
      if (total) return Number(total.innerText.trim())
      return document.querySelector('[data-testid="list-empty"]') ? 0 : NaN
    })

  const session = {
    page,
    BASE: base,
    user,
    step,
    shot,
    shotAs,
    /** For a step's own tabs, before it closes them; the session's page is taken by `step`. */
    shotFailed,
    /** The group running (`verify-browser.mjs`), which names a failure's screenshot. */
    group: 'startup',
    /** Another seed user's credentials (`verify-browser.mjs`, `loadUser`), for API set-up. */
    userFor,
    /** Files backend_v2's emails may be printed into (`--mail-log`). */
    mailLogs,
    text,
    totalRows,
    sockets,
    signedIn: false,
    problems,
    apiFailures,
    results,
  }

  /** Sign in through the login form, as a step. Groups marked `signedIn` get this first. */
  session.signIn = async () => {
    if (!user.password) {
      results.failed++
      problems.push(`sign in as ${user.key}: ${user.passwordError}`)
      console.log(`  FAIL  sign in as ${user.key} — ${user.passwordError}`)
      return false
    }
    await step(`sign in as ${user.username}`, async () => {
      await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded' })
      await page.waitForSelector('input[name="username"]', { timeout: 10000 })
      await page.type('input[name="username"]', user.username)
      await page.type('input[name="password"]', user.password)
      await Promise.all([
        page.click('button[type="submit"]'),
        // Inside the app: off the login page, with the shell's sidebar drawn.
        page.waitForFunction(
          () => location.pathname !== '/login' && document.querySelector('aside'),
          { timeout: 30000 },
        ),
      ])
      session.signedIn = true
    })
    return session.signedIn
  }

  session.close = () => context.close()

  return session
}

/** The end-of-run report. Returns true when nothing failed. */
export function report(sessions, skipped) {
  console.log('\nskipped (pending):')
  if (skipped.length === 0) console.log('  none')
  for (const group of skipped) console.log(`  ${group.name} — pending ${group.pending}`)

  let ok = true
  let ran = 0
  for (const session of sessions) {
    const { user, results, apiFailures, problems } = session
    ran += results.passed + results.failed
    console.log(`\n${user.key} (${user.username}): ${results.passed} passed, ${results.failed} failed`)

    const unexpected = apiFailures.filter((f) => !f.expected)
    const expected = apiFailures.filter((f) => f.expected)
    console.log('  failed API calls:')
    if (unexpected.length === 0) console.log('    none')
    else {
      // One line per distinct path+status, with the steps that triggered it. The same missing
      // endpoint called from four screens is one gap, not four.
      const grouped = new Map()
      for (const failure of unexpected) {
        const key = `${failure.status} ${failure.path}`
        if (!grouped.has(key)) grouped.set(key, { steps: new Set(), reasons: new Set() })
        grouped.get(key).steps.add(failure.step)
        if (failure.reason) grouped.get(key).reasons.add(failure.reason)
      }
      for (const [key, { steps, reasons }] of grouped) {
        console.log(`    ${key}`)
        for (const reason of reasons) console.log(`        why: ${reason}`)
        console.log(`        during: ${[...steps].join('; ')}`)
      }
    }
    for (const failure of expected) {
      console.log(`  expected: ${failure.status} ${failure.path} (${failure.step})`)
    }

    console.log('  problems:')
    if (problems.length === 0) console.log('    none')
    else problems.forEach((p) => console.log(`    - ${p}`))

    if (results.failed || problems.length || unexpected.length) ok = false
  }

  // A run that checked nothing proves nothing: `--only` on a pending group, say.
  if (ran === 0) {
    console.log('\nno steps ran')
    ok = false
  }
  return ok
}
