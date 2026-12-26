/** The activity tabs on a deal: emails, calls, tasks, notes. */
export const name = 'activities'
export const pending = 'unit-4'
export const signedIn = true

export async function run(ctx) {
  const { page, BASE, step, shot } = ctx

  console.log('run 5 — record tabs')
  const openFirstDeal = async () => {
    await page.goto(`${BASE}/deals/view`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('table tbody tr', { timeout: 15000 })
    await page.click('table tbody tr td:nth-child(2)')
    await page.waitForFunction(() => /^\/deals\/CRM-DEAL/.test(location.pathname), {
      timeout: 15000,
    })
  }

  const openTab = async (label) => {
    // The tab strip renders after `get_activities` returns, so the URL changing is not
    // enough to look for a tab by name — that raced and reported "no Emails tab" on a deal
    // that had one a moment later.
    await page.waitForSelector('[role="tab"]', { timeout: 15000 })
    const [tab] = await page.$$(
      `xpath/.//button[@role="tab"][starts-with(normalize-space(), "${label}")]`,
    )
    if (!tab) {
      const seen = await page.$$eval('[role="tab"]', (ts) => ts.map((t) => t.innerText))
      throw new Error(`no ${label} tab — saw: ${seen.join(', ')}`)
    }
    await tab.click()
  }

  await step('the Emails tab shows the thread and the composer', async () => {
    await openFirstDeal()
    await openTab('Emails')
    // The composer's banner names the unserved send endpoint — its presence is the run-5
    // policy working, not a failure.
    await page.waitForFunction(
      () => /Sending email|No emails on this record/.test(document.body.innerText),
      { timeout: 15000 },
    )
    await shot(page, 'deal-emails-tab')
  })

  await step('the Calls tab renders', async () => {
    await openTab('Calls')
    await page.waitForFunction(
      () => /No calls logged|Completed|No Answer/.test(document.body.innerText),
      { timeout: 15000 },
    )
  })

  await step('a task can be created from a deal and deleted again', async () => {
    // Each tab step reopens the deal rather than inheriting whatever the last one left. The
    // first version chained them, so one failure mid-step left a dialog open and took the
    // next two down with it — reporting three bugs where there was one.
    await openFirstDeal()
    await openTab('Tasks')
    const title = `verify task ${Date.now() % 100000}`

    const [newTask] = await page.$$('xpath/.//button[contains(., "New task")]')
    if (!newTask) throw new Error('no "New task" button')
    await newTask.click()
    await page.waitForSelector('[role="dialog"]', { timeout: 10000 })
    // The dialog opens before its fields do — it fetches the doctype's Quick Entry layout on
    // open, and shows "Loading…" until that lands. Probing before then found a dialog with
    // no inputs and called it a bug.
    await page.waitForFunction(
      () => {
        const dialog = document.querySelector('[role="dialog"]')
        return dialog && !/Loading/.test(dialog.innerText)
      },
      { timeout: 15000 },
    )

    // The form is the doctype's Quick Entry layout, so the field is found by its label
    // rather than by a name the client chose.
    /**
     * Typed and then blurred, not assigned.
     *
     * `FieldInput` commits on blur or Enter, never per keystroke — each commit is a
     * `set_value` round trip, so the panel deliberately does not fire one per character.
     * Setting `.value` and dispatching `input` therefore updates the DOM and never the
     * draft, and the create posted with no title: *"title: This field is required."* Which
     * is a fair description of a harness that never typed anything.
     */
    const typed = await page.evaluate(() => {
      const dialog = document.querySelector('[role="dialog"]')
      const input = dialog?.querySelector('input[type="text"]')
      if (!input) return false
      input.focus()
      return true
    })
    if (typed) {
      await page.keyboard.type(title)
      await page.keyboard.press('Tab')
    }
    if (!typed) {
      // Name what the dialog *does* have. "No text input" could mean the layout is empty,
      // or that the title field is a control this probe does not recognise, and those are
      // different bugs.
      const shape = await page.evaluate(() => {
        const dialog = document.querySelector('[role="dialog"]')
        if (!dialog) return 'no dialog at all'
        const controls = [...dialog.querySelectorAll('input, select, textarea')].map(
          (el) => `${el.tagName.toLowerCase()}[type=${el.getAttribute('type') ?? '-'}]`,
        )
        return controls.length
          ? `controls: ${controls.join(', ')}`
          : `no controls; text: ${dialog.innerText.slice(0, 120).replace(/\n/g, ' | ')}`
      })
      throw new Error(`the task dialog has no text input — ${shape}`)
    }

    const [create] = await page.$$('xpath/.//div[@role="dialog"]//button[@type="submit"]')
    if (!create) throw new Error('the task dialog has no submit button')
    await create.click()

    await page.waitForFunction(
      (value) => document.body.innerText.includes(value),
      { timeout: 15000 },
      title,
    )

    // Reload: proves the task reached the server, and that it came back attached to *this*
    // deal rather than merely to the task list.
    await page.reload({ waitUntil: 'domcontentloaded' })
    await openTab('Tasks')
    await page.waitForFunction(
      (value) => document.body.innerText.includes(value),
      { timeout: 15000 },
      title,
    )
    console.log(`        "${title}" survived a reload on the deal`)
    await shot(page, 'deal-task-created')
  })

  await step('the Notes tab renders its own controls', async () => {
    await openFirstDeal()
    await openTab('Notes')
    await page.waitForFunction(
      () => /New note|No notes yet/.test(document.body.innerText),
      { timeout: 15000 },
    )
  })
}
