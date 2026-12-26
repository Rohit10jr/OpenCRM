/**
 * The Tasks, Notes and Call Logs pages, per user (`react/pages-1`): `pages/Tasks.vue`,
 * `TasksListView.vue`, `pages/Notes.vue`, `pages/CallLogs.vue`, `CallLogsListView.vue`,
 * `Modals/DoctypeModal.vue` and `CallLogDetailModal.vue`.
 *
 * Per user, on `ZZ verify Pages …` records made through the API as Administrator (a lead owned
 * by the user, a task and a note, a call log on the lead and one from a number nothing knows):
 * a task's row opens Edit Task, whose title and status change with Update; `/tasks/view?open=`
 * opens the task as Vue's linked-document link does, and an `open` that cannot be a record name
 * (`../leads/<lead>`) opens nothing and reads nothing outside the task's own route; on the board a card opens the same dialog,
 * its Lead button opens the lead, and a column's "+" creates a task with that status; a note's
 * card opens Edit Note, `/notes/view?open=` opens it, and its menu deletes it with no word, as
 * `Notes.vue`; a call log's row opens Call Details with its lines, a note and a task are added
 * from it and shown, and the call log is edited; `/call-logs/view?open=` opens the call from the
 * unknown number, whose Create Lead makes a lead with that number, links the call to it and
 * opens it. No call is placed and no provider is called. Every record is removed at the end,
 * the lead made from the call included.
 */
import { addCleanup, runOwnCleanups } from '../cleanup.mjs'
import { apiSession } from '../leads-data.mjs'
import { CALL_PREFIX } from '../pages-data.mjs'

export const name = 'pages-work'
export const signedIn = true

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const q = (value) => encodeURIComponent(typeof value === 'string' ? value : JSON.stringify(value))
const filterParam = (fieldname, value) => `filters=${q([{ fieldname, operator: 'like', value }])}`
export const PAGES_PREFIX = 'ZZ verify Pages'
/** Each user's call numbers: `+1555099` (the sweep's), `4`, then a digit of the user's own. */
const CALL_DIGIT = { administrator: '1', 'sales-manager': '2', 'sales-user': '3' }

export async function run(ctx) {
  const { page, BASE, step, shot, user, userFor } = ctx
  const admin = userFor('administrator')
  const isAdmin = user.key === 'administrator'
  const me = isAdmin ? 'Administrator' : user.username
  const tag = `${PAGES_PREFIX} ${user.key}`
  const calls = `${CALL_PREFIX}4${CALL_DIGIT[user.key]}`
  const linkedFrom = `${calls}11`
  const unknownFrom = `${calls}21`

  // ---------------------------------------------------------------- page helpers
  const toastText = () => page.$$eval('[data-sonner-toast]', (items) => items.map((t) => t.innerText).join(' | '))
  const dismissToasts = () =>
    page.evaluate(() => document.querySelectorAll('[data-sonner-toast] button[aria-label="Close toast"]').forEach((b) => b.click()))
  const clickText = (selector, text) =>
    page.evaluate(
      (sel, label) => {
        const element = [...document.querySelectorAll(sel)].find((el) => el.innerText.trim() === label)
        if (!element) throw new Error(`no ${sel} reading "${label}"`)
        element.click()
      },
      selector,
      text,
    )
  const menuItem = (label) => clickText('[role="menuitem"]', label)
  const waitMenu = () => page.waitForSelector('[role="menu"]', { visible: true, timeout: 5000 })

  /** A list page, once its rows (or its empty state) have drawn. */
  const openList = async (route, ready = 'table tbody tr') => {
    await page.goto(`${BASE}${route}`, { waitUntil: 'domcontentloaded' })
    await page.waitForFunction(
      (selector) => document.querySelector(selector) || document.querySelector('[data-testid="list-empty"]'),
      { timeout: 20000 },
      ready,
    )
    await sleep(400)
  }
  const tableText = () => page.$eval('[data-testid="list-body"]', (el) => el.innerText)

  const dialogs = () => page.$$eval('[role="dialog"]', (items) => items.map((d) => d.querySelector('h2, h3')?.innerText ?? ''))
  const waitDialog = async (heading) => {
    await page.waitForFunction(
      (h) => {
        const dialog = [...document.querySelectorAll('[role="dialog"]')].pop()
        return dialog && dialog.querySelector('h2, h3')?.innerText === h && !dialog.innerText.includes('Loading…') && dialog.querySelector('[data-field]')
      },
      { timeout: 15000 },
      heading,
    )
    await sleep(300)
  }
  const dialogValue = (fieldname, tagName = 'input') =>
    page.evaluate(
      (f, t) => [...document.querySelectorAll('[role="dialog"]')].pop().querySelector(`[data-field="${f}"] ${t}`)?.value ?? null,
      fieldname,
      tagName,
    )
  const inDialog = (fieldname, tagName = 'input') =>
    page.evaluateHandle(
      (f, t) => [...document.querySelectorAll('[role="dialog"]')].pop().querySelector(`[data-field="${f}"] ${t}`),
      fieldname,
      tagName,
    )
  const typeField = async (fieldname, value) => {
    const input = await inDialog(fieldname)
    await input.click({ count: 3 })
    await input.type(value)
    await page.keyboard.press('Tab')
  }
  const selectField = async (fieldname, value) => (await inDialog(fieldname, 'select')).select(value)
  const submitDialog = (label) =>
    page.evaluate((l) => [...[...document.querySelectorAll('[role="dialog"]')].pop().querySelectorAll('button')].find((b) => b.innerText.trim() === l).click(), label)
  const dialogClosed = (heading) =>
    page.waitForFunction((h) => ![...document.querySelectorAll('[role="dialog"]')].some((d) => d.querySelector('h2, h3')?.innerText === h), { timeout: 15000 }, heading)
  const closeDialog = async (heading) => {
    await page.keyboard.press('Escape')
    await dialogClosed(heading)
  }
  const searchOf = () => page.evaluate(() => location.search)

  const callDetail = async () => {
    await page.waitForFunction(() => document.querySelector('[data-testid="call-detail"] [data-detail="status"]'), { timeout: 15000 })
    await sleep(300)
    return page.$eval('[data-testid="call-detail"]', (el) => el.innerText)
  }

  // ---------------------------------------------------------------- data
  let api = null
  let mine = null
  const forgets = []
  const records = {}

  const removeOwn = async (session) => {
    const names = async (resource, filters) =>
      ((await session.request('GET', `/api/v1/${resource}/?filters=${q(filters)}&fields=${q(['name'])}&limit_page_length=0`)) ?? []).map((r) => r.name)
    const bulk = async (resource, items) => {
      if (!items.length) return
      const result = await session.request('POST', `/api/v1/${resource}/bulk-delete/`, { items, delete_linked: true })
      if (result?.failed?.length) throw new Error(`${resource} not deleted: ${result.failed.map((f) => `${f.name} (${f.message})`).join(', ')}`)
    }
    // The call logs first: a note, task or lead linked to a call is deleted after it.
    await bulk('call-logs', await names('call-logs', { from: ['like', `${calls}%`] }))
    const tasks = (await names('tasks', { title: ['like', `${tag}%`] })).map(String)
    if (tasks.length) {
      for (const notification of await names('notifications', { notification_type_doctype: 'CRM Task', notification_type_doc: ['in', tasks] })) {
        await session.request('DELETE', `/api/v1/notifications/${encodeURIComponent(notification)}/`)
      }
      await bulk('tasks', tasks)
    }
    for (const note of await names('notes', { title: ['like', `${tag}%`] })) {
      await session.request('DELETE', `/api/v1/notes/${encodeURIComponent(note)}/`)
    }
    await bulk('leads', [
      ...(await names('leads', { first_name: ['like', `${tag}%`] })),
      // The lead Create Lead made: named for the call's number, which is the user's own.
      ...(await names('leads', { mobile_no: ['like', `${calls}%`] })),
    ])
  }
  const asAdmin = async (work) => {
    const session = await apiSession(BASE, admin)
    try {
      return await work(session)
    } finally {
      await session.close()
    }
  }

  await step('set up: a ZZ verify Pages lead owned by the user, a task, a note, a call on the lead and one from an unknown number (API)', async () => {
    api = await apiSession(BASE, admin)
    mine = await apiSession(BASE, userFor(user.key))
    await removeOwn(api)
    forgets.push(addCleanup('the pages-work test records', () => asAdmin(removeOwn)))
    records.lead = (await api.request('POST', '/api/v1/leads/', { first_name: `${tag} lead`, status: 'New', lead_owner: me })).name
    records.task = String(
      (
        await api.request('POST', '/api/v1/tasks/', {
          title: `${tag} task`,
          status: 'Todo',
          priority: 'Medium',
          reference_doctype: 'CRM Lead',
          reference_docname: records.lead,
        })
      ).name,
    )
    records.note = (await api.request('POST', '/api/v1/notes/', { title: `${tag} note`, content: '<p>Said on the page.</p>' })).name
    records.linkedCall = (
      await api.request('POST', '/api/v1/call-logs/', {
        type: 'Outgoing',
        from: linkedFrom,
        to: `${calls}12`,
        status: 'Completed',
        duration: 75,
        caller: me,
        reference_doctype: 'CRM Lead',
        reference_docname: records.lead,
      })
    ).name
    records.unknownCall = (
      await api.request('POST', '/api/v1/call-logs/', {
        type: 'Incoming',
        from: unknownFrom,
        to: `${calls}22`,
        status: 'Completed',
        duration: 30,
        receiver: me,
      })
    ).name
    const details = await mine.request('GET', `/api/v1/call-logs/${records.unknownCall}/details/`)
    if (details._lead || details._deal) throw new Error(`the unknown number's call belongs to ${details._lead ?? details._deal}`)
    console.log(`        lead ${records.lead}, task ${records.task}, note ${records.note}, calls ${records.linkedCall} (on the lead) and ${records.unknownCall} (unknown number)`)
  })
  if (!records.unknownCall) {
    await step('remove the test records', async () => {
      try {
        await runOwnCleanups(forgets)
      } finally {
        await api?.close()
        await mine?.close()
      }
    })
    return
  }
  const titles = {
    task: `${tag} task`,
    taskEdited: `${tag} task edited`,
    kanbanTask: `${tag} kanban task`,
    note: `${tag} note`,
    noteEdited: `${tag} note edited`,
    callNote: `${tag} call note`,
    callTask: `${tag} call task`,
  }

  try {
    // -------------------------------------------------------------- Tasks
    await step('Tasks: a row opens Edit Task with the task; title and status changed with Update; the row follows', async () => {
      await openList(`/tasks/view/list?${filterParam('title', tag)}`)
      const listed = await tableText()
      if (!listed.includes(titles.task)) throw new Error(`the list reads "${listed}"`)
      await page.click('table tbody tr td:nth-child(2)')
      await waitDialog('Edit Task')
      const loaded = { title: await dialogValue('title'), status: await dialogValue('status', 'select') }
      if (loaded.title !== titles.task || loaded.status !== 'Todo') throw new Error(`the dialog opened with ${JSON.stringify(loaded)}`)
      await typeField('title', titles.taskEdited)
      await selectField('status', 'In Progress')
      await sleep(300)
      await shot(page, 'tasks-edit')
      await submitDialog('Update')
      await dialogClosed('Edit Task')
      await page.waitForFunction((t) => document.querySelector('[data-testid="list-body"]')?.innerText.includes(t), { timeout: 15000 }, titles.taskEdited)
      const stored = await mine.request('GET', `/api/v1/tasks/${records.task}/`)
      if (stored.title !== titles.taskEdited || stored.status !== 'In Progress') throw new Error(`stored as ${stored.title}, ${stored.status}`)
      if (!(await tableText()).includes('In Progress')) throw new Error('the row does not show In Progress')
    })

    await step('Tasks: /tasks/view?open=<name> opens Edit Task on the task, and the address drops it', async () => {
      await page.goto(`${BASE}/tasks/view?open=${records.task}`, { waitUntil: 'domcontentloaded' })
      await waitDialog('Edit Task')
      const title = await dialogValue('title')
      if (title !== titles.taskEdited) throw new Error(`the dialog opened on "${title}"`)
      await page.waitForFunction(() => !location.search.includes('open='), { timeout: 5000 })
      await closeDialog('Edit Task')
    })

    await step('Tasks: /tasks/view/list?open=<a task that does not exist> shows the backend\'s sentence and offers no Update', async () => {
      const missing = '999999999'
      await page.goto(`${BASE}/tasks/view/list?open=${missing}`, { waitUntil: 'domcontentloaded' })
      await page.waitForFunction(
        (m) => [...document.querySelectorAll('[role="dialog"]')].some((d) => d.innerText.includes(`CRM Task ${m} not found`)),
        { timeout: 15000 },
        missing,
      )
      const update = await page.evaluate(() => {
        const dialog = [...document.querySelectorAll('[role="dialog"]')].pop()
        const button = [...dialog.querySelectorAll('button')].find((b) => b.innerText.trim() === 'Update')
        return button ? button.disabled : 'none'
      })
      if (update !== true) throw new Error(`Update is ${update === 'none' ? 'missing' : 'pressable'}`)
      await closeDialog('Edit Task')
    }, { expect: [{ status: 404, path: '/api/v1/tasks/999999999/' }] })

    await step('Tasks: ?open=../leads/<the lead> (as typed, and as %2e%2e) opens no dialog and reads nothing for it outside /api/v1/tasks/; the address drops it', async () => {
      const seen = []
      const onRequest = (request) => {
        const path = new URL(request.url()).pathname
        if (path.startsWith('/api/v1/')) seen.push(`${request.method()} ${path}`)
      }
      page.on('request', onRequest)
      try {
        for (const open of [`../leads/${records.lead}`, `%2e%2e/leads/${records.lead}`]) {
          await page.goto(`${BASE}/tasks/view/list?${filterParam('title', tag)}&open=${open}`, { waitUntil: 'domcontentloaded' })
          await page.waitForFunction(() => document.querySelector('[data-testid="list-body"], [data-testid="list-empty"]'), { timeout: 20000 })
          await page.waitForFunction(() => !location.search.includes('open='), { timeout: 5000 })
          await sleep(1500)
          const dialogs = await page.$$eval('[role="dialog"]', (items) => items.map((d) => d.innerText.replace(/\s+/g, ' ').slice(0, 80)))
          const strays = seen.filter((line) => line.includes(records.lead))
          if (dialogs.length || strays.length) throw new Error(`?open=${open} opened ${JSON.stringify(dialogs)}; requests naming the lead: ${strays.join(', ') || 'none'}`)
        }
      } finally {
        page.off('request', onRequest)
      }
      console.log(`        ${seen.length} API requests, none naming ${records.lead}`)
    })

    await step('Tasks: the view picker switches the list to Kanban and back with no page error', async () => {
      const errors = []
      const onError = (error) => errors.push(error.message)
      page.on('pageerror', onError)
      try {
        await openList('/tasks/view/list')
        for (const [label, path, ready] of [
          ['Kanban', '/tasks/view/kanban', '[data-testid="kanban-board"] [data-kanban-card]'],
          ['List', '/tasks/view/list', 'table tbody tr'],
        ]) {
          await page.click('[data-testid="view-picker"]')
          await page.waitForSelector('[data-testid="view-menu"]', { visible: true, timeout: 5000 })
          await clickText('[data-view-group="Standard Views"] [role="menuitem"]', label)
          await page.waitForFunction((p) => location.pathname === p, { timeout: 10000 }, path)
          await page
            .waitForFunction((sel) => document.querySelector(sel) && !document.body.innerText.includes('Loading…'), { timeout: 20000 }, ready)
            .catch(() => {
              throw new Error(`${label}: nothing drawn${errors.length ? ` (page error: ${errors.join('; ')})` : ''}`)
            })
          if (errors.length) throw new Error(`${label}: page error: ${errors.join('; ')}`)
        }
      } finally {
        page.off('pageerror', onError)
      }
    })

    await step('Tasks board: a card opens Edit Task; its Lead button opens the lead', async () => {
      await openList(`/tasks/view/kanban?${filterParam('title', tag)}`, `[data-kanban-card="${records.task}"]`)
      await page.click(`[data-kanban-card="${records.task}"] [data-kanban-title]`)
      await waitDialog('Edit Task')
      if ((await dialogValue('title')) !== titles.taskEdited) throw new Error(`the card opened "${await dialogValue('title')}"`)
      await closeDialog('Edit Task')
      await clickText(`[data-kanban-card="${records.task}"] button`, 'Lead')
      await page.waitForFunction((lead) => location.pathname === `/leads/${lead}`, { timeout: 10000 }, records.lead)
      if ((await dialogs()).length) throw new Error(`a dialog opened too: ${(await dialogs()).join(', ')}`)
    })

    await step('Tasks board: a column\'s "+" creates a task with that column\'s status', async () => {
      await openList(`/tasks/view/kanban?${filterParam('title', tag)}`, `[data-kanban-card="${records.task}"]`)
      await page.click('button[aria-label="New in Done"]')
      await waitDialog('Create Task')
      const start = { status: await dialogValue('status', 'select'), priority: await dialogValue('priority', 'select') }
      if (start.status !== 'Done' || start.priority !== 'Low') throw new Error(`the new task starts as ${JSON.stringify(start)}`)
      await typeField('title', titles.kanbanTask)
      await submitDialog('Create')
      await dialogClosed('Create Task')
      const stored = await mine.request('GET', `/api/v1/tasks/?filters=${q({ title: titles.kanbanTask })}&fields=${q(['name', 'status'])}`)
      if (stored.length !== 1 || stored[0].status !== 'Done') throw new Error(`stored as ${JSON.stringify(stored)}`)
      await page.waitForFunction(
        (n) => document.querySelector(`[data-kanban-column="Done"] [data-kanban-card="${n}"]`),
        { timeout: 15000 },
        String(stored[0].name),
      )
      await dismissToasts()
    })

    // -------------------------------------------------------------- Notes
    await step('Notes: a card opens Edit Note; the title changed with Update; the card follows', async () => {
      await openList(`/notes/view?${filterParam('title', tag)}`, `[data-note="${records.note}"]`)
      await page.click(`[data-note="${records.note}"] [data-note-title]`)
      await waitDialog('Edit Note')
      if ((await dialogValue('title')) !== titles.note) throw new Error(`the dialog opened on "${await dialogValue('title')}"`)
      await typeField('title', titles.noteEdited)
      await sleep(300)
      await shot(page, 'notes-edit')
      await submitDialog('Update')
      await dialogClosed('Edit Note')
      await page.waitForFunction((n, t) => document.querySelector(`[data-note="${n}"] [data-note-title]`)?.innerText === t, { timeout: 15000 }, records.note, titles.noteEdited)
      const stored = await mine.request('GET', `/api/v1/notes/${records.note}/`)
      if (stored.title !== titles.noteEdited) throw new Error(`stored as ${stored.title}`)
    })

    await step('Notes: /notes/view?open=<name> opens Edit Note on a note the page shows, and the address drops it', async () => {
      await page.goto(`${BASE}/notes/view?${filterParam('title', tag)}&open=${encodeURIComponent(records.note)}`, { waitUntil: 'domcontentloaded' })
      await waitDialog('Edit Note')
      if ((await dialogValue('title')) !== titles.noteEdited) throw new Error(`the dialog opened on "${await dialogValue('title')}"`)
      await page.waitForFunction(() => !location.search.includes('open='), { timeout: 5000 })
      if (!(await searchOf()).includes('filters=')) throw new Error(`the address lost the rest of its query: ${await searchOf()}`)
      await closeDialog('Edit Note')
    })

    await step('Notes: Delete in the card\'s menu removes it, opens no dialog and says nothing', async () => {
      await dismissToasts()
      await page.click(`[data-note="${records.note}"] button[aria-label="Note options"]`)
      await waitMenu()
      await menuItem('Delete')
      await page.waitForFunction((n) => !document.querySelector(`[data-note="${n}"]`), { timeout: 10000 }, records.note)
      await sleep(800)
      if ((await dialogs()).length) throw new Error(`a dialog opened: ${(await dialogs()).join(', ')}`)
      const toasts = await toastText()
      if (toasts) throw new Error(`a toast showed: ${toasts}`)
      const left = await mine.request('GET', `/api/v1/notes/?filters=${q({ name: records.note })}&fields=${q(['name'])}`)
      if (left.length) throw new Error('the note is still stored')
    })

    // -------------------------------------------------------------- Call Logs
    await step('Call Logs: a row opens Call Details with the call\'s lines, the lead linked; no Create Lead', async () => {
      await openList(`/call-logs/view?${filterParam('from', linkedFrom)}`)
      await page.click('table tbody tr td:nth-child(2)')
      const detail = await callDetail()
      for (const words of ['Call Details', 'Outgoing Call', 'Lead', '1m 15s', 'Completed']) {
        if (!detail.includes(words)) throw new Error(`the detail reads "${detail}"`)
      }
      if (await page.$('[data-testid="call-create-lead"]')) throw new Error('Create Lead is offered for a call on a lead')
    })

    await step('Call Logs: Add Note and Add Task from the detail; both shown in it', async () => {
      await page.click('[data-testid="call-options"]')
      await waitMenu()
      await menuItem('Add Note')
      await waitDialog('Create Note')
      await typeField('title', titles.callNote)
      await submitDialog('Create')
      await dialogClosed('Create Note')
      await page.waitForFunction((t) => document.querySelector('[data-testid="call-note"]')?.innerText.includes(t), { timeout: 15000 }, titles.callNote)
      await page.click('[data-testid="call-options"]')
      await waitMenu()
      await menuItem('Add Task')
      await waitDialog('Create Task')
      await typeField('title', titles.callTask)
      await submitDialog('Create')
      await dialogClosed('Create Task')
      await page.waitForFunction((t) => document.querySelector('[data-testid="call-task"]')?.innerText.includes(t), { timeout: 15000 }, titles.callTask)
      await dismissToasts()
      await sleep(500)
      await shot(page, 'call-log-detail')
      const details = await mine.request('GET', `/api/v1/call-logs/${records.linkedCall}/details/`)
      if (details._notes?.[0]?.title !== titles.callNote || details._tasks?.[0]?.title !== titles.callTask) {
        throw new Error(`the call links ${JSON.stringify({ notes: details._notes?.map((n) => n.title), tasks: details._tasks?.map((t) => t.title) })}`)
      }
    })

    await step('Call Logs: Edit Call Log from the detail; the detail and the row follow', async () => {
      await page.click('[data-testid="call-detail"] button[aria-label="Edit Call Log"]')
      await waitDialog('Edit Call Log')
      if ((await dialogValue('duration')) !== '1m 15s') throw new Error(`the duration shows "${await dialogValue('duration')}"`)
      await typeField('duration', '2m')
      await submitDialog('Update')
      await dialogClosed('Edit Call Log')
      await page.waitForFunction(() => document.querySelector('[data-testid="call-detail"] [data-detail="duration"]')?.innerText.includes('2m'), { timeout: 15000 })
      const stored = await mine.request('GET', `/api/v1/call-logs/${records.linkedCall}/`)
      if (stored.duration !== 120) throw new Error(`stored as ${stored.duration}`)
      await closeDialog('Call Details')
    })

    await step('Call Logs: /call-logs/view?open=<name> opens the unknown number\'s call, which offers Create Lead', async () => {
      await page.goto(`${BASE}/call-logs/view?open=${encodeURIComponent(records.unknownCall)}`, { waitUntil: 'domcontentloaded' })
      const detail = await callDetail()
      for (const words of ['Incoming Call', '30s', 'Completed']) {
        if (!detail.includes(words)) throw new Error(`the detail reads "${detail}"`)
      }
      if (detail.includes('Lead\n') || (await page.$('[data-testid="call-detail"] [data-detail="reference_doc"]'))) throw new Error('the call shows a lead or deal')
      await page.waitForSelector('[data-testid="call-create-lead"]', { visible: true, timeout: 5000 })
      await page.waitForFunction(() => !location.search.includes('open='), { timeout: 5000 })
      await sleep(300)
      await shot(page, 'call-log-create-lead')
    })

    await step('Call Logs: Create Lead makes a lead with the number, links the call to it and opens it; its Activity tab shows the incoming call', async () => {
      await page.click('[data-testid="call-create-lead"]')
      await page.waitForFunction(() => /^\/leads\/[^/]+$/.test(location.pathname), { timeout: 15000 })
      const made = decodeURIComponent(await page.evaluate(() => location.pathname.split('/').pop()))
      records.callLead = made
      const lead = await mine.request('GET', `/api/v1/leads/${encodeURIComponent(made)}/`)
      const want = { mobile_no: unknownFrom, first_name: `Lead from call ${unknownFrom}`, lead_owner: me }
      for (const [field, value] of Object.entries(want)) {
        if (lead[field] !== value) throw new Error(`the lead's ${field} is ${JSON.stringify(lead[field])}`)
      }
      const details = await mine.request('GET', `/api/v1/call-logs/${records.unknownCall}/details/`)
      if (details._lead !== made) throw new Error(`the call now belongs to ${JSON.stringify(details._lead ?? details._deal ?? null)}`)
      await page.waitForFunction((n) => document.body.innerText.includes(n), { timeout: 15000 }, unknownFrom)
      // The Activity tab names the call's direction as it was: an incoming call (`CallArea.vue`).
      // The record screen reopens the tab last used, which an earlier group may have left elsewhere.
      await page.click('[data-tab="activity"]')
      await page.waitForFunction(() => /Inbound Call|Outbound Call/.test(document.querySelector('[data-testid="timeline"]')?.innerText ?? ''), { timeout: 15000 }).catch(() => {})
      const timeline = await page.evaluate(() => document.querySelector('[data-testid="timeline"]')?.innerText ?? '(no timeline)')
      if (!timeline.includes('Inbound Call') || !timeline.includes('has reached out') || timeline.includes('Outbound Call')) throw new Error(`the Activity tab reads "${timeline}"`)
      await sleep(600)
      await shot(page, 'call-log-new-lead')
      console.log(`        lead ${made}: ${lead.first_name}, mobile ${lead.mobile_no}; the call's details name it`)
    })
  } finally {
    await step('remove the test records, the lead made from the call included', async () => {
      try {
        await runOwnCleanups(forgets)
      } finally {
        await api?.close()
        await mine?.close()
      }
    })
  }
}
