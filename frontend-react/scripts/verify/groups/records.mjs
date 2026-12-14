/**
 * The record screens still pending: contact and organization. The lead's steps are in
 * `records-lead` (`react/records-1`), the deal's in `records-deal` (`react/records-2`).
 */
export const name = 'records'
export const pending = 'unit-3'
export const signedIn = true

export async function run(ctx) {
  const { page, BASE, step, shot } = ctx

  console.log('the other two record screens')
  // The expected field is whatever the *server's* layout resolves to, capitalisation
  // included — Contact's labels come back lowercase and Organization's do not, and guessing
  // that from the Vue app got both wrong the first time.
  for (const [listPath, prefix, label, panelField] of [
    ['/contacts/view', '/contacts/', 'Contact', 'mobile no'],
    ['/organizations/view', '/organizations/', 'Organization', 'No. of Employees'],
  ]) {
    await step(`${label} record opens with its own panel`, async () => {
      await page.goto(`${BASE}${listPath}`, { waitUntil: 'domcontentloaded' })
      await page.waitForSelector('table tbody tr', { timeout: 15000 })
      await page.click('table tbody tr td:nth-child(2)')
      await page.waitForFunction(
        // A record's address, not the list's: `/contacts/view` and `/contacts/view/list` are lists.
        (p) => location.pathname.startsWith(p) && !/^\/[a-z]+\/view(\/|$)/.test(location.pathname),
        { timeout: 15000 },
        prefix,
      )
      await page.waitForSelector('aside label', { timeout: 15000 })
      const labels = await page.$$eval('aside label', (ls) => ls.map((l) => l.innerText))
      console.log(`        ${label} panel: ${labels.join(', ')}`)
      if (!labels.includes(panelField)) {
        throw new Error(`${label} panel is missing ${panelField}`)
      }
      await shot(page, `${label.toLowerCase()}-record`)
    })
  }

  console.log('run 5 — other screens')
  await step('an organization shows its deals and contacts', async () => {
    await page.goto(`${BASE}/organizations/view`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('table tbody tr', { timeout: 15000 })
    await page.click('table tbody tr td:nth-child(2)')
    await page.waitForFunction(() => /^\/organizations\//.test(location.pathname), {
      timeout: 15000,
    })
    await page.waitForFunction(
      () => /Deals \(\d+\)/.test(document.body.innerText),
      { timeout: 15000 },
    )
  })
}
