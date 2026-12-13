/** Signing out through the user menu, last, from the shell. */
export const name = 'sign-out'
export const signedIn = true

export async function run(ctx) {
  const { page, BASE, step } = ctx

  await step('sign out returns to login', async () => {
    await page.goto(`${BASE}/notifications`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('button[title="Sign out"]', { timeout: 10000 })
    await page.click('button[title="Sign out"]')
    await page.waitForFunction(() => location.pathname === '/login', { timeout: 10000 })
    ctx.signedIn = false
  })
}
