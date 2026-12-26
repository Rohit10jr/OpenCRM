/** Signing out, last. */
export const name = 'sign-out'
export const pending = 'unit-1'
export const signedIn = true

export async function run(ctx) {
  const { page, BASE, step } = ctx

  console.log('sign out')
  await step('sign out returns to login', async () => {
    await page.goto(`${BASE}/deals/view`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('button[title="Sign out"]', { timeout: 10000 })
    const [signOut] = await page.$$('xpath/.//button[@title="Sign out"]')
    await signOut.click()
    await page.waitForFunction(() => location.pathname === '/login', { timeout: 10000 })
    ctx.signedIn = false
  })
}
