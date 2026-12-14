/** The other pages: data import, welcome (the call log step is `pages-work`'s, notifications `pages-notifications`', the dashboard `pages-dashboard`'s). */
export const name = 'pages'
export const pending = 'unit-5'
export const signedIn = true

export async function run(ctx) {
  const { page, BASE, step } = ctx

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
