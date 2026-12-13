/** The other pages: dashboard, notifications, call logs, data import, welcome. */
export const name = 'pages'
export const pending = 'unit-5'
export const signedIn = true

export async function run(ctx) {
  const { page, BASE, step, shot, text } = ctx

  console.log('run 5 — dashboard and notifications')
  await step('the dashboard renders tiles', async () => {
    await page.goto(`${BASE}/dashboard`, { waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => !/Loading/.test(document.body.innerText), {
      timeout: 20000,
    })
    const body = await text()
    if (/Could not|error/i.test(body)) throw new Error('the dashboard reported an error')

    // Asserted, not just counted. The first version printed a line count and passed on zero,
    // which is the exact shape of failure this harness exists to catch: a screen that fetches
    // successfully, renders nothing, and reports success.
    const main = await page.$eval('main', (el) => el.innerText.trim()).catch(() => '')
    console.log(`        ${main.split('\n').filter(Boolean).length} lines in <main>`)
    await shot(page, 'dashboard')
    if (!main) throw new Error('the dashboard fetched without error and rendered nothing')
    void body
  })

  await step('notifications render', async () => {
    await page.goto(`${BASE}/notifications`, { waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => /Notifications/.test(document.body.innerText), {
      timeout: 15000,
    })
  })

  await step('a call log row opens its detail', async () => {
    await page.goto(`${BASE}/call-logs/view`, { waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => !/Loading/.test(document.body.innerText), {
      timeout: 20000,
    })
    const rows = await page.$$('table tbody tr')
    if (!rows.length) {
      console.log('        no call logs in this database — nothing to open')
      return
    }
    await page.click('table tbody tr td:nth-child(2)')
    await page.waitForSelector('[role="dialog"]', { timeout: 10000 })
    await page.keyboard.press('Escape')
  })

  await step('the data import screen renders', async () => {
    await page.goto(`${BASE}/data-import`, { waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => !/^\s*$/.test(document.body.innerText), {
      timeout: 15000,
    })
  })

  await step('the welcome screen renders its checklist', async () => {
    await page.goto(`${BASE}/welcome`, { waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => /Welcome to Frappe CRM/.test(document.body.innerText), {
      timeout: 15000,
    })
  })
}
