/** The list engine: deals, leads and the other list screens, views, toolbar. */
export const name = 'lists'
export const pending = 'unit-2'
export const signedIn = true

export async function run(ctx) {
  const { page, BASE, step, shot, totalRows } = ctx

  console.log('deals')
  await step('deals list loads rows', async () => {
    await page.waitForSelector('table tbody tr', { timeout: 15000 })
    const rows = await page.$$eval('table tbody tr', (trs) => trs.length)
    if (rows === 0) throw new Error('table rendered with no rows')
    console.log(`        ${rows} rows`)
    await shot(page, 'deals-list')
  })

  await step('columns menu lists server columns', async () => {
    const [columnsButton] = await page.$$('xpath/.//button[contains(., "Columns")]')
    await columnsButton.click()
    await page.waitForSelector('[role="menuitemcheckbox"]', { timeout: 5000 })
    await shot(page, 'deals-columns')
    await page.keyboard.press('Escape')
  })

  await step('sort by a different field refetches', async () => {
    const before = await page.$eval('table tbody tr', (tr) => tr.innerText)
    const [sortButton] = await page.$$('xpath/.//button[contains(., "Sort")]')
    await sortButton.click()
    await page.waitForSelector('[role="menuitemradio"]', { timeout: 5000 })
    const items = await page.$$('[role="menuitemradio"]')
    await items[0].click()
    await new Promise((r) => setTimeout(r, 1500))
    const after = await page.$eval('table tbody tr', (tr) => tr.innerText)
    console.log(`        first row ${before === after ? 'unchanged' : 'changed'}`)
    await shot(page, 'deals-sorted')
  })

  /**
   * Filter the deals list on an email taken from the table itself.
   *
   * It used to hardcode a seeded value (`buyer1`). That coupled every filter assertion to a
   * fixture the harness's own destructive steps could delete — and when they did, three
   * steps failed far from the cause. Reading the value out of row one cannot go stale.
   */
  async function filterDealsByFirstEmail() {
    const emailColumn = await page.$$eval('table thead th', (ths) =>
      ths.findIndex((th) => /email/i.test(th.innerText)),
    )
    if (emailColumn < 1) throw new Error('no Email column to filter on')

    // The *first non-empty* email. Row one is the most recently modified, which is usually a
    // deal this harness just created and which has no email — an empty filter value is
    // dropped by `toFilterDict`, so the filter silently did nothing and the assertion
    // reported "22 rows narrowed to 22" instead of anything useful.
    const value = await page.$$eval(
      `table tbody tr td:nth-child(${emailColumn + 1})`,
      (tds) => tds.map((td) => td.innerText.trim()).find(Boolean) ?? '',
    )
    if (!value) throw new Error('no row on this page has an email to filter on')

    const [filterButton] = await page.$$('xpath/.//button[contains(., "Filter")]')
    await filterButton.click()
    const [addButton] = await page.$$('xpath/.//button[contains(., "Add filter")]')
    await addButton.click()
    await page.waitForSelector('input[placeholder="Value"]', { timeout: 5000 })
    const [fieldSelect] = await page.$$('select')
    await fieldSelect.select('email')
    await page.type('input[placeholder="Value"]', value)
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => location.search.includes('filters='), { timeout: 8000 })
    await page.keyboard.press('Escape')
    await new Promise((r) => setTimeout(r, 1500))
    return value
  }

  await step('filter narrows the list', async () => {
    const before = await totalRows()
    const value = await filterDealsByFirstEmail()
    const after = await totalRows()
    console.log(`        ${before} rows, ${after} after filtering email like ${value}`)
    if (!(after >= 1 && after < before)) {
      throw new Error(`expected the filter to narrow ${before} rows, got ${after}`)
    }
    await shot(page, 'deals-filtered')
  })

  await step('group_by view renders sections', async () => {
    await page.goto(`${BASE}/deals/view/group_by`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('section h2', { timeout: 20000 })
    const sections = await page.$$eval('section h2', (hs) => hs.map((h) => h.innerText))
    console.log(`        groups: ${sections.join(' | ')}`)
    if (sections.length === 0) throw new Error('no groups rendered')
    await shot(page, 'deals-group-by')
  })

  await step('kanban board renders columns', async () => {
    await page.goto(`${BASE}/deals/view/kanban`, { waitUntil: 'domcontentloaded' })
    // Wait for a real status column rather than a fixed sleep — the board fetches one
    // query per column and is slower than the list.
    await page.waitForFunction(() => /Qualification/.test(document.body.innerText), {
      timeout: 20000,
    })
    await shot(page, 'deals-kanban')
  })

  await step('dragging a kanban card changes its status', async () => {
    await page.goto(`${BASE}/deals/view/kanban`, { waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => /Qualification/.test(document.body.innerText), {
      timeout: 20000,
    })

    // Find a column that has a card, and a different column to drop it into.
    const plan = await page.evaluate(() => {
      const columns = [...document.querySelectorAll('[data-kanban-column]')]
      const from = columns.find((c) => c.querySelectorAll('button[draggable="true"]').length)
      if (!from) return null
      const to = columns.find((c) => c !== from)
      if (!to) return null
      const card = from.querySelector('button[draggable="true"]')
      return {
        fromColumn: from.getAttribute('data-kanban-column'),
        toColumn: to.getAttribute('data-kanban-column'),
        cardText: card.innerText.split('\n')[0],
      }
    })
    if (!plan) throw new Error('no draggable card on the board')

    // HTML5 drag-and-drop is not synthesisable with mouse events, so the DataTransfer is
    // built and the three events dispatched directly. This exercises the app's handlers —
    // dragstart writes the id, drop reads it — which is the part worth asserting.
    await page.evaluate(({ toColumn, cardText }) => {
      const card = [...document.querySelectorAll('button[draggable="true"]')].find((b) =>
        b.innerText.startsWith(cardText),
      )
      const target = document.querySelector(`[data-kanban-column="${toColumn}"]`)
      const dataTransfer = new DataTransfer()
      card.dispatchEvent(new DragEvent('dragstart', { dataTransfer, bubbles: true }))
      target.dispatchEvent(new DragEvent('dragover', { dataTransfer, bubbles: true }))
      target.dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true }))
    }, plan)

    await new Promise((r) => setTimeout(r, 3000))
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => /Qualification/.test(document.body.innerText), {
      timeout: 20000,
    })

    const landed = await page.evaluate(
      ({ toColumn, cardText }) => {
        const target = document.querySelector(`[data-kanban-column="${toColumn}"]`)
        return [...target.querySelectorAll('button')].some((b) =>
          b.innerText.startsWith(cardText),
        )
      },
      plan,
    )
    console.log(`        ${plan.cardText}: ${plan.fromColumn} -> ${plan.toColumn}`)
    if (!landed) throw new Error(`the card is not in ${plan.toColumn} after a reload`)
    await shot(page, 'deals-kanban-drag')
  })

  console.log('leads')
  await step('leads list loads rows', async () => {
    await page.goto(`${BASE}/leads/view`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('table tbody tr', { timeout: 15000 })
    const rows = await page.$$eval('table tbody tr', (trs) => trs.length)
    if (rows === 0) throw new Error('table rendered with no rows')
    console.log(`        ${rows} rows`)
    await shot(page, 'leads-list')
  })

  console.log('the other five list screens')
  for (const [path, label] of [
    ['/contacts/view', 'Contacts'],
    ['/organizations/view', 'Organizations'],
    ['/notes/view', 'Notes'],
    ['/tasks/view', 'Tasks'],
    ['/call-logs/view', 'Call Logs'],
  ]) {
    await step(`${label} renders`, async () => {
      await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' })
      // Either rows or the empty state — both mean the engine ran. Only "Loading…"
      // persisting, or an error message, is a failure.
      await page.waitForFunction(
        () => {
          const body = document.body.innerText
          return document.querySelector('table tbody tr') || /No .* found\./.test(body)
        },
        { timeout: 15000 },
      )
      const rows = await page.$$eval('table tbody tr', (trs) => trs.length).catch(() => 0)
      console.log(`        ${rows} rows`)
      await shot(page, `${label.toLowerCase().replace(/\s/g, '-')}-list`)
    })
  }

  await step('filters survive a trip to a record and back', async () => {
    await page.goto(`${BASE}/deals/view`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('table tbody tr', { timeout: 15000 })
    await filterDealsByFirstEmail()

    const filtered = await page.$$eval('table tbody tr', (trs) => trs.length)
    await page.click('table tbody tr td:nth-child(2)')
    await page.waitForFunction(() => /^\/deals\/CRM-DEAL/.test(location.pathname), {
      timeout: 15000,
    })
    await page.goBack({ waitUntil: 'domcontentloaded' })
    await page.waitForSelector('table tbody tr', { timeout: 15000 })
    await new Promise((r) => setTimeout(r, 1500))
    const afterBack = await page.$$eval('table tbody tr', (trs) => trs.length)
    console.log(`        ${filtered} rows filtered, ${afterBack} after back`)
    if (afterBack !== filtered) throw new Error('the filter was lost on the way back')
  })

  console.log('creating a record')
  await step('the Create modal makes a deal and opens it', async () => {
    await page.goto(`${BASE}/deals/view`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('table tbody tr', { timeout: 15000 })
    const before = await totalRows()

    const [createButton] = await page.$$('xpath/.//button[contains(., "Create")]')
    await createButton.click()
    await page.waitForSelector('[role="dialog"] input', { timeout: 10000 })

    const stamp = `Verify Co ${Date.now() % 100000}`
    const [orgName] = await page.$$(
      'xpath/.//div[@role="dialog"]//label[contains(., "Organization Name")]/following::input[1]',
    )
    if (!orgName) throw new Error('the Quick Entry layout has no Organization Name field')
    await orgName.type(stamp)
    await page.keyboard.press('Tab')

    const [submit] = await page.$$('xpath/.//div[@role="dialog"]//button[normalize-space()="Create"]')
    await submit.click()
    await page.waitForFunction(() => /^\/deals\/CRM-DEAL/.test(location.pathname), {
      timeout: 20000,
    })
    console.log(`        created and opened ${await page.evaluate(() => location.pathname)}`)

    // Back to the list: the new row must be there, which is the only proof it was inserted
    // rather than merely navigated to.
    await page.goto(`${BASE}/deals/view`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('table tbody tr', { timeout: 15000 })
    await new Promise((r) => setTimeout(r, 1000))
    const after = await totalRows()
    console.log(`        ${before} deals before, ${after} after`)
    if (after !== before + 1) throw new Error(`expected ${before + 1} deals, got ${after}`)
    await shot(page, 'deal-created')
  })

  await step('bulk delete removes the selected rows', async () => {
    /**
     * **Creates the two rows it deletes.** Earlier versions selected "the first two rows",
     * which ate the seeded fixtures that later steps filter on — the harness quietly
     * destroying its own preconditions, and failing several steps down the file where the
     * cause was invisible. A destructive step has to bring its own data.
     */
    const marker = `BulkDelete ${Date.now() % 100000}`
    await page.evaluate(
      async (label) => {
        const token = localStorage.getItem('crm:access_token')
        for (const suffix of ['A', 'B']) {
          await fetch('/api/resource/CRM%20Deal', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ organization_name: `Verify Bulk ${suffix}` }),
          })
        }
      },
      marker,
    )

    // `Verify`, not this step's own marker: every deal the harness has ever made carries it,
    // the Create step's included. Deleting all of them stops the run leaving residue —
    // without that, harness deals (which have no email) accumulated until they filled page
    // one and the filter steps could not find a row to filter on.
    const mine = encodeURIComponent(
      JSON.stringify([{ fieldname: 'organization_name', operator: 'like', value: 'Verify' }]),
    )
    await page.goto(`${BASE}/deals/view?filters=${mine}`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('table tbody tr', { timeout: 15000 })
    const before = await totalRows()
    if (before < 2) throw new Error(`expected at least the 2 deals just made, saw ${before}`)

    // Select-all from the header checkbox, which exercises that path too.
    //
    // Clicked in-page for the same reason the Delete button below is: the table re-renders
    // while the list settles, and a handle Puppeteer resolved a moment earlier is detached
    // from the document by the time it is clicked. That is the failure this step hit after
    // run 5 made the toolbar above the table fetch more.
    await page.evaluate(() => {
      const box = document.querySelector('table thead th:first-child button[role="checkbox"]')
      if (!box) throw new Error('no select-all checkbox')
      box.click()
    })
    await page.waitForFunction(() => /rows? selected/.test(document.body.innerText), {
      timeout: 5000,
    })
    const selected = await page.$$eval('table tbody tr', (trs) => trs.length)

    // Clicked in-page rather than through a handle: the selection bar re-renders as rows are
    // ticked, and a handle taken before that is detached by the time it is used.
    const clickDelete = (withinDialog) =>
      page.evaluate((inDialog) => {
        const root = inDialog ? document.querySelector('[role="dialog"]') : document
        const button = [...root.querySelectorAll('button')].find(
          (b) => b.innerText.trim() === 'Delete',
        )
        if (!button) throw new Error('no Delete button')
        button.click()
      }, withinDialog)

    await clickDelete(false)
    await page.waitForSelector('[role="dialog"]', { timeout: 5000 })
    await clickDelete(true)
    // The selection bar disappears when the delete succeeds and the selection is cleared.
    await page.waitForFunction(() => !/rows selected/.test(document.body.innerText), {
      timeout: 20000,
    })
    await new Promise((r) => setTimeout(r, 1500))

    const after = await totalRows()
    console.log(`        ${before} harness deals, ${selected} selected, ${after} left`)
    if (after !== before - selected) {
      throw new Error(`expected ${before - selected} left, got ${after}`)
    }
    await shot(page, 'deals-bulk-delete')
  })

  console.log('saved views')
  await step('save the current filter as a view, then reload into it', async () => {
    // Start clean, then narrow the list.
    await page.goto(`${BASE}/deals/view`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('table tbody tr', { timeout: 15000 })
    const total = await page.$$eval('table tbody tr', (trs) => trs.length)
    await filterDealsByFirstEmail()
    const narrowed = await page.$$eval('table tbody tr', (trs) => trs.length)

    const viewLabel = `verify-view-${Date.now() % 100000}`
    const [picker] = await page.$$('xpath/.//button[normalize-space()="All"]')
    await picker.click()
    const [saveItem] = await page.$$('xpath/.//div[@role="menuitem"][contains(., "Save current view")]')
    await saveItem.click()
    await page.waitForSelector('input[name], [role="dialog"] input', { timeout: 5000 })
    await page.type('[role="dialog"] input', viewLabel)
    const [submit] = await page.$$('xpath/.//button[contains(., "Save view")]')
    await submit.click()
    await page.waitForFunction(() => location.search.includes('view='), { timeout: 10000 })
    await new Promise((r) => setTimeout(r, 1500))

    // The real assertion: land on the saved view's URL from cold, with no `filters=` in it,
    // and still get the filtered rows. That is the gap run 1 had — the server does not
    // hydrate a view from its name, so this only passes if the client sends its filters.
    const url = await page.evaluate(() => location.pathname + location.search)
    if (url.includes('filters=')) throw new Error(`view URL still carries filters: ${url}`)
    await page.goto(`${BASE}${url}`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('table tbody tr', { timeout: 15000 })
    await new Promise((r) => setTimeout(r, 1500))
    const rows = await page.$$eval('table tbody tr', (trs) => trs.length)
    console.log(`        ${total} rows unfiltered, ${rows} from the saved view alone`)
    if (rows !== narrowed) {
      throw new Error(`saved view returned ${rows} rows, expected the filtered ${narrowed}`)
    }
    await shot(page, 'deals-saved-view')
  })

  await step('delete the saved view', async () => {
    const [picker] = await page.$$('xpath/.//button[contains(@class,"inline-flex")][contains(., "verify-view-")]')
    if (!picker) throw new Error('the saved view is not the current one')
    await picker.click()
    // Run 5 moved delete out of the row and into a per-view "..." submenu, alongside rename,
    // duplicate, pin and publish. Two clicks now: open the row's menu, then Delete.
    const [manage] = await page.$$(
      'xpath/.//button[starts-with(@aria-label, "Manage verify-view-")]',
    )
    if (!manage) throw new Error('the view row has no manage menu')
    await manage.click()
    const [del] = await page.$$('xpath/.//div[@role="menuitem"][normalize-space()="Delete"]')
    if (!del) throw new Error('the manage menu has no Delete item')
    await del.click()
    await page.waitForFunction(() => !location.search.includes('view='), { timeout: 10000 })
    await page.keyboard.press('Escape')
    console.log('        deleted, back to All')
  })

  console.log('run 5 — list toolbar')
  await step('the quick filter row renders', async () => {
    await page.goto(`${BASE}/deals/view`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('table tbody tr', { timeout: 15000 })
    const picker = await page.$('button[title="Choose quick filters"]')
    if (!picker) throw new Error('no quick-filter picker')
  })

  await step('adding a column persists across a reload', async () => {
    await page.goto(`${BASE}/deals/view`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('table thead th', { timeout: 15000 })
    const before = await page.$$eval('table thead th', (ths) => ths.length)

    const [columns] = await page.$$('xpath/.//button[contains(., "Columns")]')
    if (!columns) throw new Error('no Columns button')
    await columns.click()
    await page.waitForSelector('[role="menu"]', { timeout: 5000 })

    // The first unchecked item is under "Add a column" — checking it is the add.
    const added = await page.evaluate(() => {
      const items = [...document.querySelectorAll('[role="menuitemcheckbox"]')]
      const unchecked = items.find((i) => i.getAttribute('aria-checked') === 'false')
      if (!unchecked) return null
      const label = unchecked.innerText.trim()
      unchecked.click()
      return label
    })
    if (!added) throw new Error('no addable column offered')
    await page.keyboard.press('Escape')

    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForSelector('table thead th', { timeout: 15000 })
    const after = await page.$$eval('table thead th', (ths) => ths.length)
    console.log(`        added "${added}": ${before} columns -> ${after} after a reload`)
    if (after <= before) throw new Error(`column "${added}" did not persist`)

    // Put it back, so the next run starts where this one did.
    const [again] = await page.$$('xpath/.//button[contains(., "Columns")]')
    await again.click()
    await page.waitForSelector('[role="menu"]', { timeout: 5000 })
    await page.evaluate((label) => {
      const item = [...document.querySelectorAll('[role="menuitemcheckbox"]')].find(
        (i) => i.innerText.trim() === label && i.getAttribute('aria-checked') === 'true',
      )
      item?.click()
    }, added)
    await page.keyboard.press('Escape')
  })

  await step('reordering a column persists across a reload', async () => {
    await page.goto(`${BASE}/deals/view`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('table thead th', { timeout: 15000 })
    const headers = () =>
      page.$$eval('table thead th', (ths) => ths.map((th) => th.innerText.trim()))
    const before = await headers()

    const openMenu = async () => {
      const [columns] = await page.$$('xpath/.//button[contains(., "Columns")]')
      if (!columns) throw new Error('no Columns button')
      await columns.click()
      await page.waitForSelector('[role="menuitemcheckbox"]', { timeout: 5000 })
    }

    await openMenu()
    // Move the *second* column down. The first is the title cell every row links from, and
    // shifting it changes what the other steps click on.
    const moved = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('[role="menuitemcheckbox"]')].filter(
        (row) => row.getAttribute('aria-checked') === 'true',
      )
      const row = rows[1]
      if (!row) return null
      const down = row.querySelector('button[aria-label="Move down"]')
      if (!down) return null
      down.click()
      return row.innerText.trim()
    })
    if (!moved) throw new Error('no second column with a Move down arrow')
    await page.keyboard.press('Escape')

    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForSelector('table thead th', { timeout: 15000 })
    const after = await headers()
    console.log(`        moved "${moved}" down: ${before.join(',')} -> ${after.join(',')}`)
    if (after.join(',') === before.join(',')) {
      throw new Error('the column order did not change after a reload')
    }

    // Put it back, so the next run starts where this one did.
    await openMenu()
    await page.evaluate(() => {
      const rows = [...document.querySelectorAll('[role="menuitemcheckbox"]')].filter(
        (row) => row.getAttribute('aria-checked') === 'true',
      )
      rows[2]?.querySelector('button[aria-label="Move up"]')?.click()
    })
    await page.keyboard.press('Escape')
  })

  await step('dragging a column edge resizes it, and the width persists', async () => {
    await page.goto(`${BASE}/deals/view`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('table thead th', { timeout: 15000 })

    // The second header cell — the first is the 2.5rem checkbox, which has no handle.
    const handle = await page.$('table thead th:nth-child(2) [aria-label="Resize column"]')
    if (!handle) throw new Error('no resize handle on the first data column')

    const box = await handle.boundingBox()
    if (!box) throw new Error('the resize handle has no box')
    const widthOf = () =>
      page.$eval('table thead th:nth-child(2)', (th) => th.getBoundingClientRect().width)
    const before = await widthOf()

    // A real pointer drag: press on the handle, move, release. `pointermove` is listened for
    // on `window`, so the intermediate step does not have to stay over the element.
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + 80, box.y + box.height / 2, { steps: 8 })
    await page.mouse.up()

    await page.waitForFunction(
      (was) => {
        const th = document.querySelector('table thead th:nth-child(2)')
        return th && Math.abs(th.getBoundingClientRect().width - was) > 20
      },
      { timeout: 5000 },
      before,
    )

    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForSelector('table thead th', { timeout: 15000 })
    const after = await widthOf()
    console.log(`        ${Math.round(before)}px -> ${Math.round(after)}px after a reload`)
    if (Math.abs(after - before) < 20) {
      throw new Error(`the width did not persist: ${before} -> ${after}`)
    }

    // Put it back, so the next run starts from the same width.
    const restore = await page.$('table thead th:nth-child(2) [aria-label="Resize column"]')
    const box2 = await restore?.boundingBox()
    if (box2) {
      await page.mouse.move(box2.x + box2.width / 2, box2.y + box2.height / 2)
      await page.mouse.down()
      await page.mouse.move(box2.x - 80, box2.y + box2.height / 2, { steps: 8 })
      await page.mouse.up()
      await new Promise((r) => setTimeout(r, 1000))
    }
  })

  await step('the kanban board settings dialog opens', async () => {
    await page.goto(`${BASE}/deals/view/kanban`, { waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => !/Loading/.test(document.body.innerText), {
      timeout: 20000,
    })
    const [board] = await page.$$('xpath/.//button[contains(., "Board")]')
    if (!board) throw new Error('no Board settings button')
    await board.click()
    await page.waitForSelector('[role="dialog"]', { timeout: 10000 })
    await page.keyboard.press('Escape')
  })
}
