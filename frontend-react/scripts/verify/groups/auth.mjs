/**
 * Signing in: the login page, then the sign-in (now in the harness, `session.signIn`, which
 * every signed-in group gets first). Signing out is its own group, run last.
 */
export const name = 'auth'
export const pending = 'unit-1'
export const signedIn = false

export async function run(ctx) {
  const { page, BASE, step, shot } = ctx

  await step('login page renders', async () => {
    await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('input[name="username"]', { timeout: 10000 })
    await shot(page, 'login')
  })

  await ctx.signIn()
}
