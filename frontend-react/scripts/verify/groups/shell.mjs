/** The app shell: the sidebar on a narrow viewport. */
export const name = 'shell'
export const pending = 'unit-1'
export const signedIn = true

export async function run(ctx) {
  const { page, BASE, step, shot } = ctx

  await step('the sidebar collapses to a drawer on a narrow viewport', async () => {
    await page.setViewport({ width: 640, height: 900 })
    await page.goto(`${BASE}/deals/view`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('button[aria-label="Open menu"]', { timeout: 15000 })

    // The sidebar is off-canvas rather than removed, so the test is its position, not its
    // presence — `-translate-x-full` puts it left of the viewport.
    const hidden = await page.evaluate(() => {
      const aside = document.querySelector('aside')
      return aside ? aside.getBoundingClientRect().right <= 0 : false
    })
    if (!hidden) throw new Error('the sidebar is still on screen at 640px')

    await page.click('button[aria-label="Open menu"]')
    await page.waitForFunction(
      () => {
        const aside = document.querySelector('aside')
        return aside && aside.getBoundingClientRect().right > 0
      },
      { timeout: 5000 },
    )
    await shot(page, 'mobile-drawer')
    await page.setViewport({ width: 1440, height: 900 })
  })
}
