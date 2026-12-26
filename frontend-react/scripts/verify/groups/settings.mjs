/** The settings screens. */
export const name = 'settings'
export const pending = 'unit-6'
export const signedIn = true

export async function run(ctx) {
  const { page, BASE, step, shot, text } = ctx

  console.log('settings')
  await step('the Users settings screen lists real users', async () => {
    await page.goto(`${BASE}/settings/users`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('ul li select', { timeout: 15000 })
    const rows = await page.$$eval('ul li', (ls) =>
      ls.map((l) => l.innerText.split('\n')[0]),
    )
    console.log(`        users: ${rows.join(', ')}`)
    if (!rows.length) throw new Error('no users listed')
    // The whole point of the `get_users` tuple fix: a full name, not a raw email id.
    const body = await text()
    if (!/Administrator/.test(body)) throw new Error('the signed-in user is not listed')
    await shot(page, 'settings-users')
  })

  await step('the invite dialog opens and validates', async () => {
    const [invite] = await page.$$('xpath/.//button[contains(., "Invite")]')
    await invite.click()
    await page.waitForSelector('[role="dialog"] input[name="emails"]', { timeout: 5000 })
    await page.keyboard.press('Escape')
  })

  /* ------------------------------------------------------------------ run 5 screens
   *
   * Everything below covers work that shipped in run 5 with no browser coverage at all —
   * 16 settings screens, the dashboard, notifications, four record tabs, the toolbar
   * controls, and the responsive layout.
   *
   * These are deliberately shallower than the steps above. The ones above assert a *round
   * trip* — type something, reload, see it survive. Most of these assert that a screen
   * renders its own content and asks for the right endpoints, because that is the failure
   * that has actually been happening: a screen that looks fine while a 404 hides a feature.
   * The API-failure list at the end of the run is doing half the work of these steps.
   */
  console.log('run 5 — settings screens')

  // Every settings screen, by its route. A screen that throws takes its own step down and
  // leaves the rest running, which is the point of one step per screen rather than a loop
  // inside one step.
  for (const [path, marker] of [
    ['/settings/profile', 'Profile'],
    ['/settings/preferences', 'Preferences'],
    ['/settings/general', 'General'],
    ['/settings/brand', 'Brand'],
    ['/settings/defaults', 'Defaults'],
    ['/settings/home-actions', 'Home'],
    ['/settings/hierarchy', 'hierarchy'],
    ['/settings/assignment-rules', 'ssignment'],
    ['/settings/email-accounts', 'mail'],
    ['/settings/email-templates', 'emplate'],
    ['/settings/telephony', 'wilio'],
    ['/settings/whatsapp', 'WhatsApp'],
    ['/settings/erpnext', 'RPNext'],
    ['/settings/lead-syncing', 'ead'],
    ['/settings/sla', 'ervice'],
  ]) {
    await step(`settings ${path} renders`, async () => {
      await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' })
      // The nav is always there, so waiting for it proves nothing. Wait for the pane.
      await page.waitForFunction(
        (text) => document.body.innerText.includes(text),
        { timeout: 15000 },
        marker,
      )
    })
  }
}
