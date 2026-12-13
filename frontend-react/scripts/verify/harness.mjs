/**
 * The shared harness: the browser, the page, `step`, `shot`, and the WebSocket, API-failure
 * and console watches every group reports into.
 */
import puppeteer from 'puppeteer'
import { mkdirSync } from 'node:fs'

export async function createHarness({ BASE, USER, PASSWORD, SHOTS }) {
  mkdirSync(SHOTS, { recursive: true })

  const problems = []
  const shot = async (page, name) =>
    page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false })

  const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] })
  const page = await browser.newPage()
  await page.setViewport({ width: 1440, height: 900 })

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
  const cdp = await page.target().createCDPSession()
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

  /**
   * Every non-2xx API response, with its path and status.
   *
   * The console handler below only ever said "Failed to load resource: 404", which names
   * neither the endpoint nor the screen that asked for it — a run with twelve of those told
   * you something was wrong and nothing else. This records the actual request, so a failure
   * is a dotted path you can look up in `BACKEND_GAPS.md`.
   */
  const apiFailures = []
  page.on('response', async (response) => {
    const url = response.url()
    if (!url.includes('/api/')) return
    const status = response.status()
    if (status < 400) return
    // The dotted path is the useful half; the host and query string are noise.
    const path = url.replace(/^https?:\/\/[^/]+/, '').split('?')[0]

    // The body, because a bare "400" says a request was refused and not why. Frappe puts the
    // reason in `exception` or `message`, and that sentence is usually the whole diagnosis.
    let reason = ''
    try {
      const body = await response.text()
      const parsed = JSON.parse(body)
      reason = parsed.exception || parsed.message || parsed._error_message || ''
      if (typeof reason !== 'string') reason = JSON.stringify(reason)
      if (!reason) reason = body.slice(0, 160)
    } catch {
      // A redirect or an already-consumed body. The status and path still stand.
    }
    apiFailures.push({ path, status, step: currentStep, reason: reason.slice(0, 200) })
  })

  page.on('console', (message) => {
    // Resource errors are recorded above with their URL; this line would add a duplicate
    // that names nothing.
    if (message.text().startsWith('Failed to load resource')) return
    if (message.type() === 'error') problems.push(`console: ${message.text()}`)
  })
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`))

  /** Which step is running, so a failed request can name the screen that made it. */
  let currentStep = 'startup'

  const step = async (label, fn) => {
    currentStep = label
    try {
      await fn()
      console.log(`  ok    ${label}`)
    } catch (error) {
      console.log(`  FAIL  ${label} — ${error.message}`)
      problems.push(`${label}: ${error.message}`)
    }
  }

  const text = () => page.evaluate(() => document.body.innerText)

  /**
   * The toolbar's total, not the rendered row count.
   *
   * The table is capped at `page_length`, so "one more row than before" stopped being true
   * the moment repeated runs pushed the list past 20 — an assertion that broke on its own
   * success.
   */
  const totalRows = () =>
    page.evaluate(() => {
      const span = [...document.querySelectorAll('span')].find((el) =>
        /^\d+ rows?$/.test(el.innerText.trim()),
      )
      return span ? Number(span.innerText.trim().split(' ')[0]) : NaN
    })

  async function finish() {
    await browser.close()

    console.log('\nfailed API calls:')
    if (apiFailures.length === 0) console.log('  none')
    else {
      // One line per distinct path+status, with the steps that triggered it. The same missing
      // endpoint called from four screens is one gap, not four.
      const grouped = new Map()
      for (const failure of apiFailures) {
        const key = `${failure.status} ${failure.path}`
        if (!grouped.has(key)) grouped.set(key, { steps: new Set(), reasons: new Set() })
        grouped.get(key).steps.add(failure.step)
        if (failure.reason) grouped.get(key).reasons.add(failure.reason)
      }
      for (const [key, { steps, reasons }] of grouped) {
        console.log(`  ${key}`)
        for (const reason of reasons) console.log(`      why: ${reason}`)
        console.log(`      during: ${[...steps].join('; ')}`)
      }
    }

    console.log('\nproblems:')
    if (problems.length === 0) console.log('  none')
    else problems.forEach((p) => console.log(`  - ${p}`))

    process.exit(problems.length || apiFailures.length ? 1 : 0)
  }

  return { page, BASE, USER, PASSWORD, step, shot, text, totalRows, sockets, finish }
}
