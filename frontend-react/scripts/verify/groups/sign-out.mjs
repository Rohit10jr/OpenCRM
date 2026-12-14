/** Signing out through the user menu, last, from the shell. */
import { signOutThroughMenu } from '../shell-ui.mjs'

export const name = 'sign-out'
export const signedIn = true

export async function run(ctx) {
  const { page, BASE, step } = ctx

  await step('sign out returns to login', async () => {
    await page.goto(`${BASE}/notifications`, { waitUntil: 'domcontentloaded' })
    await signOutThroughMenu(page)
    await page.waitForFunction(() => location.pathname === '/login', { timeout: 10000 })
    ctx.signedIn = false
  })
}
