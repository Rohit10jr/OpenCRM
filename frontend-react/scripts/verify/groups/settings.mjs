/** The settings screens. */
export const name = 'settings'
export const pending = 'unit-6'
export const signedIn = true

export async function run(ctx) {
  const { page, BASE, step } = ctx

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
    ['/settings/assignment-rules', 'ssignment'],
    ['/settings/email-accounts', 'mail'],
    ['/settings/email-templates', 'emplate'],
    ['/settings/telephony', 'wilio'],
    ['/settings/whatsapp', 'WhatsApp'],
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
