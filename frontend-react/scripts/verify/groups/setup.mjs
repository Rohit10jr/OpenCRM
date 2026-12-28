/**
 * The app and backend_v2 are up and reachable through the dev proxy. Signs nobody in.
 */
export const name = 'setup'
export const signedIn = false

// Login without credentials: backend_v2 refuses it before any password is checked
// (`accounts/services.py`, `login`), so it never counts toward the login lockout the way a
// wrong password would. The status and sentence are the documented ones
// (`backend_v2/docs/API_CONTRACT.md` §2, login refusals: ValidationError 417).
const LOGIN_PATH = '/api/v1/auth/login/'
const MISSING_CREDENTIALS = 'Both usr and pwd are required'

export async function run(ctx) {
  const { page, BASE, step, shot } = ctx

  await step('the app root loads', async () => {
    const response = await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' })
    // 304: the page this browser already holds is current.
    if (!response || !(response.ok() || response.status() === 304)) {
      throw new Error(`GET / answered ${response ? response.status() : 'nothing'}`)
    }
    await page.waitForFunction(() => document.querySelector('#root')?.childElementCount > 0, {
      timeout: 15000,
    })
  })

  await step('a signed-out visitor lands on the login screen', async () => {
    await page.waitForFunction(() => location.pathname === '/login', { timeout: 15000 })
    await page.waitForSelector('input[name="username"]', { timeout: 10000 })
    await page.waitForSelector('input[name="password"]', { timeout: 10000 })
    await shot(page, 'login')
  })

  await step(
    'backend_v2 answers /api/v1/ through the dev proxy',
    async () => {
      const answer = await page.evaluate(async (url) => {
        const response = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
        })
        return { status: response.status, body: await response.text() }
      }, LOGIN_PATH)
      let body
      try {
        body = JSON.parse(answer.body)
      } catch {
        throw new Error(`POST ${LOGIN_PATH} answered ${answer.status} with no JSON body`)
      }
      if (answer.status !== 417 || body.exc_type !== 'ValidationError') {
        throw new Error(
          `POST ${LOGIN_PATH} answered ${answer.status} ${body.exc_type ?? ''}, expected 417 ValidationError`,
        )
      }
      if (body.message !== MISSING_CREDENTIALS) {
        throw new Error(`unexpected message: ${JSON.stringify(body.message)}`)
      }
    },
    { expect: [{ status: 417, path: LOGIN_PATH }] },
  )
}
