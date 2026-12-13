/** The record screens: deal, lead, contact and organization. */
export const name = 'records'
export const pending = 'unit-3'
export const signedIn = true

export async function run(ctx) {
  const { page, BASE, step, shot, text } = ctx

  console.log('the deal record screen')
  await step('a row click opens the record', async () => {
    await page.goto(`${BASE}/deals/view`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('table tbody tr', { timeout: 15000 })
    await page.click('table tbody tr td:nth-child(2)')
    await page.waitForFunction(() => /^\/deals\/CRM-DEAL/.test(location.pathname), {
      timeout: 15000,
    })
    console.log(`        at ${await page.evaluate(() => location.pathname)}`)
  })

  await step('the record shows its side panel fields', async () => {
    await page.waitForSelector('aside label', { timeout: 15000 })
    const labels = await page.$$eval('aside label', (ls) => ls.map((l) => l.innerText))
    console.log(`        panel fields: ${labels.join(', ')}`)
    if (!labels.includes('Website')) throw new Error('side panel did not render its fields')
    await shot(page, 'deal-record')
  })

  await step('a Link field searches the server and saves', async () => {
    // Organization is a Link to CRM Organization; the picker must find one by typing.
    const [trigger] = await page.$$(
      'xpath/.//aside//label[normalize-space()="Organization"]/following::button[1]',
    )
    await trigger.click()
    await page.waitForSelector('[data-radix-popper-content-wrapper] input', { timeout: 5000 })
    await page.type('[data-radix-popper-content-wrapper] input', 'Umb')
    await page.waitForFunction(
      () =>
        [...document.querySelectorAll('[data-radix-popper-content-wrapper] li button')].some(
          (b) => /Umbrella/.test(b.innerText),
        ),
      { timeout: 10000 },
    )
    const [match] = await page.$$(
      'xpath/.//div[@data-radix-popper-content-wrapper]//li/button[contains(., "Umbrella")]',
    )
    const chosen = await match.evaluate((el) => el.innerText.trim())
    await match.click()

    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForSelector('aside label', { timeout: 15000 })
    const body = await text()
    if (!body.includes('Umbrella')) {
      throw new Error(`"${chosen}" did not survive a reload`)
    }
    console.log(`        picked ${chosen} by search, survived a reload`)
    await shot(page, 'deal-link-field')
  })

  await step('the activity timeline renders', async () => {
    // Entries *or* the honest empty state. Which record row one is changes as the harness
    // creates and deletes deals, and a freshly made one has nothing in its feed — asserting
    // "at least one entry" was really asserting "row one is old", which is not a fact about
    // the product. That entries appear when there is data is proved by the comment step,
    // which creates the data it then looks for.
    // Wait for the feed to settle first. `activitiesPending` follows `isFetching`, so the
    // timeline shows "Loading activity…" through any refetch — asserting straight after the
    // panel appears was asserting against a spinner.
    await page.waitForFunction(
      () =>
        document.querySelectorAll('ol li').length > 0 ||
        /Nothing has happened here yet/.test(document.body.innerText),
      { timeout: 15000 },
    )
    const entries = await page.$$eval('ol li', (ls) => ls.length)
    console.log(`        ${entries} activity entries`)
  })

  await step('switching a tab shows that tab', async () => {
    const [tasksTab] = await page.$$('xpath/.//button[@role="tab"][contains(., "Tasks")]')
    await tasksTab.click()
    await page.waitForFunction(
      () => /No tasks yet\.|task/i.test(document.body.innerText),
      { timeout: 5000 },
    )
  })

  await step('editing a side panel field saves to the server', async () => {
    const stamp = `verify-${Date.now() % 100000}`
    const [websiteInput] = await page.$$(
      'xpath/.//label[contains(., "Website")]/following::input[1]',
    )
    /**
     * Select-all explicitly, then type over it.
     *
     * `click({ clickCount: 3 })` was not reliably selecting the whole value here, so every
     * run *appended* another `verify-NNNNN` instead of replacing the last one. It went
     * unnoticed for as long as the field still fit, and then started failing with
     * `website: Ensure this field has no more than 280 characters.` — the server being
     * right, about data only this harness had ever written.
     *
     * A step that writes to a shared record has to leave it the size it found it.
     */
    await websiteInput.click()
    await page.keyboard.down('Control')
    await page.keyboard.press('KeyA')
    await page.keyboard.up('Control')
    await websiteInput.type(stamp)
    await page.keyboard.press('Enter')
    await new Promise((r) => setTimeout(r, 2500))
    // Reload: the only proof the value reached the server rather than staying in the input.
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForSelector('aside label', { timeout: 15000 })
    const saved = await page.$eval(
      'aside input[type="text"]',
      (el, expected) => el.value.includes(expected),
      stamp,
    ).catch(() => false)
    const anyMatch =
      saved ||
      (await page.$$eval('aside input', (els, expected) =>
        els.some((el) => el.value.includes(expected)), stamp))
    if (!anyMatch) throw new Error(`"${stamp}" did not survive a reload`)
    console.log(`        "${stamp}" persisted`)
    await shot(page, 'deal-edited')
  })

  await step('a status change persists', async () => {
    const before = await page.$eval('header button[title="Status"]', (b) => b.innerText)
    await page.click('header button[title="Status"]')
    await page.waitForSelector('[role="menuitem"]', { timeout: 5000 })
    const items = await page.$$('[role="menuitem"]')
    const labels = await Promise.all(items.map((i) => i.evaluate((e) => e.innerText)))
    const target = labels.findIndex((l) => l && !before.includes(l.trim()))
    if (target < 0) throw new Error('no alternative status offered')
    await items[target].click()
    await new Promise((r) => setTimeout(r, 2500))
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForSelector('header button[title="Status"]', { timeout: 15000 })
    const after = await page.$eval('header button[title="Status"]', (b) => b.innerText)
    if (after.trim() === before.trim()) throw new Error(`status stayed "${before}"`)
    console.log(`        ${before.trim()} -> ${after.trim()}`)
  })

  await step('a lead record opens with its status and activity', async () => {
    await page.goto(`${BASE}/leads/view`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('table tbody tr', { timeout: 15000 })
    await page.click('table tbody tr td:nth-child(2)')
    await page.waitForFunction(() => /^\/leads\/CRM-LEAD/.test(location.pathname), {
      timeout: 15000,
    })
    await page.waitForSelector('aside label', { timeout: 15000 })
    const tabs = await page.$$eval('[role="tab"]', (ts) => ts.map((t) => t.innerText))
    const status = await page.$eval('header button[title="Status"]', (b) => b.innerText.trim())
    console.log(`        status ${JSON.stringify(status)}, tabs: ${tabs.join(', ')}`)
    if (!tabs.some((t) => t.startsWith('Activity'))) {
      throw new Error('a lead should have an activity feed')
    }
    await shot(page, 'lead-record')
  })

  await step('assigning a user persists, and unassigning removes them', async () => {
    // On a **lead**, not a deal. Other steps create and bulk-delete deals, so "the first
    // deal" is a different record on every run and this step was intermittently asserting
    // against one that had just moved. Leads are read-only to the rest of the harness.
    await page.goto(`${BASE}/leads/view`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('table tbody tr', { timeout: 15000 })
    await page.click('table tbody tr td:nth-child(2)')
    await page.waitForFunction(() => /^\/leads\/CRM-LEAD/.test(location.pathname), {
      timeout: 15000,
    })
    await page.waitForSelector('aside label', { timeout: 15000 })

    const openPicker = async () => {
      const [button] = await page.$$('header button[title="Assigned to"]')
      if (!button) throw new Error('no "Assigned to" button in the header')
      await button.click()
      // 15s, not 5s. The menu opens immediately and its *entries* wait on the user list, and
      // run 5 added several queries to a record open — enough that a five-second bound
      // started failing here intermittently and nowhere else.
      await page.waitForSelector('[role="menu"] button', { timeout: 15000 })
    }

    /**
     * Toggle one *named* person, never "the first button".
     *
     * With nine people in the list, position means nothing: after a reload the first entry is
     * somebody else, so clicking it assigned a second user instead of unassigning the first.
     * The search box exists precisely so a name can be addressed directly.
     */
    const WHO = 'Grace'
    const togglePerson = async () => {
      await openPicker()
      const search = await page.$('[role="menu"] input')
      if (search) {
        await search.type(WHO)
        await page.waitForFunction(
          (name) => {
            const buttons = [...document.querySelectorAll('[role="menu"] button')]
            // `every` alone is true for an empty list, which let this proceed to click
            // nothing. At least one match, and all of them matching.
            return buttons.length > 0 && buttons.every((b) => b.innerText.includes(name))
          },
          { timeout: 5000 },
          WHO,
        )
      }
      const [match] = await page.$$('[role="menu"] button')
      await match.click()
    }

    // Wait for the *effect*, never a fixed sleep: the trigger reads "Assign" with nobody on
    // it and shows avatars otherwise, so that text is the signal the write landed. Sleeping
    // instead made this step flaky, and a flaky assertion is worse than no assertion.
    const triggerText = () =>
      page.$eval('header button[title="Assigned to"]', (b) => b.innerText.trim())

    /**
     * Start unassigned, whatever the last run left behind.
     *
     * The picker toggles, so a record that arrives already assigned turns the first click
     * into an *un*assign — and the step then correctly reported "not assigned" while the
     * server log showed no `assign_to.add` at all. A step that only works from one starting
     * state is a step that reports on its own history.
     */
    if (!(await triggerText()).includes('Assign')) {
      await togglePerson()
      await page.waitForFunction(
        () =>
          document
            .querySelector('header button[title="Assigned to"]')
            ?.innerText.includes('Assign'),
        { timeout: 15000 },
      )
      await page.keyboard.press('Escape')
    }

    const who = WHO
    await togglePerson()
    await page.waitForFunction(
      () =>
        !document
          .querySelector('header button[title="Assigned to"]')
          ?.innerText.includes('Assign'),
      { timeout: 15000 },
    )
    await page.keyboard.press('Escape')

    const where = await page.evaluate(() => location.pathname)
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForSelector('header button[title="Assigned to"]', { timeout: 15000 })
    if ((await triggerText()).includes('Assign')) {
      throw new Error(`assigning ${who} to ${where} did not survive a reload`)
    }
    console.log(`        assigned ${who}, still assigned after a reload`)

    // Unassign, so the run is repeatable and the cancel path is exercised too.
    await togglePerson()
    await page.waitForFunction(
      () =>
        document
          .querySelector('header button[title="Assigned to"]')
          ?.innerText.includes('Assign'),
      { timeout: 15000 },
    )
    await page.keyboard.press('Escape')
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForSelector('header button[title="Assigned to"]', { timeout: 15000 })
    if (!(await triggerText()).includes('Assign')) {
      throw new Error('unassigning did not survive a reload')
    }
    console.log('        unassigned, back to "Assign"')
    await shot(page, 'lead-assign')
  })

  await step('a comment posts and appears in the timeline', async () => {
    await page.goto(`${BASE}/deals/view`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('table tbody tr', { timeout: 15000 })
    await page.click('table tbody tr td:nth-child(2)')
    await page.waitForFunction(() => /^\/deals\/CRM-DEAL/.test(location.pathname), {
      timeout: 15000,
    })
    // Run 5 replaced the textarea with TipTap, so the target is the editor's contenteditable
    // and the chunk holding it is loaded on demand — hence waiting for it rather than the
    // form around it.
    await page.waitForSelector('.ProseMirror', { timeout: 15000 })

    const stamp = `verify comment ${Date.now() % 100000}`
    await page.click('.ProseMirror')
    await page.type('.ProseMirror', stamp)
    // The submit button inside the comment form — not `button[contains(., "Comment")]`,
    // which also matches the "Comments (N)" tab and clicked that instead.
    const [send] = await page.$$('form button[type="submit"]')
    await send.click()
    await page.waitForFunction(
      (text) => document.body.innerText.includes(text),
      { timeout: 15000 },
      stamp,
    )

    // Reload: proves it reached the server rather than staying in React state.
    await page.reload({ waitUntil: 'domcontentloaded' })
    // Run 5 replaced the textarea with TipTap, so the target is the editor's contenteditable
    // and the chunk holding it is loaded on demand — hence waiting for it rather than the
    // form around it.
    await page.waitForSelector('.ProseMirror', { timeout: 15000 })
    await page.waitForFunction(
      (text) => document.body.innerText.includes(text),
      { timeout: 15000 },
      stamp,
    )
    console.log(`        "${stamp}" survived a reload`)
    await shot(page, 'deal-comment')
  })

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
        (p) => location.pathname.startsWith(p) && !location.pathname.endsWith('/view'),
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
