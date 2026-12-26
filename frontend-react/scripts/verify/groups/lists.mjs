/**
 * The list engine's old steps, written for the old backend and pending until each Unit 2
 * milestone moves its area into a live group: the leads list is `lists-leads`, the other six
 * lists and creating from them `lists-pages`, group by and saved views `lists-views`; kanban
 * and bulk actions are still here.
 */
export const name = 'lists'
export const pending = 'unit-2'
export const signedIn = true

export async function run(ctx) {
  const { page, BASE, step, shot, totalRows } = ctx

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
          await fetch('/api/v1/deals/', {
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
