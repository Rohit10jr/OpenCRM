/** Signing in: the login page, then the sign-in every later group relies on. */
export async function run(ctx) {
  const { page, BASE, USER, PASSWORD, step, shot } = ctx

  console.log('login')
  await step('login page renders', async () => {
    await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('input[name="username"]', { timeout: 10000 })
    await shot(page, '01-login')
  })

  await step(`sign in as ${USER}`, async () => {
    await page.type('input[name="username"]', USER)
    await page.type('input[name="password"]', PASSWORD)
    await Promise.all([
      page.click('button[type="submit"]'),
      page.waitForFunction(() => location.pathname.startsWith('/deals'), { timeout: 30000 }),
    ])
  })
}
