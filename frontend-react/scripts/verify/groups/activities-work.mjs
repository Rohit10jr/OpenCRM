/**
 * The Tasks, Notes and Calls tabs on a lead and a deal, per user (`react/activities-2`):
 * `Activities/TaskArea.vue`, `NoteArea.vue`, `CallArea.vue`, `AllModals.vue`,
 * `ActivityHeader.vue`, `Modals/DoctypeModal.vue` and `CallLogDetailModal.vue`.
 *
 * Per user, on a `ZZ verify Work …` lead and deal owned by the user (made through the API as
 * Administrator): a task with every field, made in its dialog, shown in its row, its status
 * changed from the row, its title edited and the task deleted; a task assigned to another user,
 * who is notified, and whose delete the backend refuses (UPSTREAM_BUGS 62); a note with
 * formatted text and a hostile snippet, and hostile HTML stored through the API, drawn inert,
 * edited and deleted; a call logged by hand from the Calls tab, its row, its recording player
 * (the address is an example.com one and no request for it is let through), its detail, and a
 * note and a task added to it through the call log's routes, the call log edited; on the deal,
 * a task from the Activity tab's New menu, which then shows the Tasks tab. No call is placed and
 * no provider is called. Every record is removed at the end.
 */
import { addCleanup, runOwnCleanups } from '../cleanup.mjs'
import { apiSession } from '../leads-data.mjs'
import { CALL_PREFIX } from '../pages-data.mjs'

export const name = 'activities-work'
export const signedIn = true

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const q = (value) => encodeURIComponent(typeof value === 'string' ? value : JSON.stringify(value))
export const WORK_PREFIX = 'ZZ verify Work'
/** Each user's call numbers: `+1555099` (the sweep's) then a digit of the user's own. */
const CALL_DIGIT = { administrator: '5', 'sales-manager': '6', 'sales-user': '7' }
/** Who each user assigns the second task to: a user other than themselves. */
const OTHER = { administrator: 'sales-user', 'sales-manager': 'sales-user', 'sales-user': 'sales-manager' }

export async function run(ctx) {
  const { page, BASE, step, shot, user, userFor } = ctx
  const admin = userFor('administrator')
  const other = userFor(OTHER[user.key])
  const isAdmin = user.key === 'administrator'
  const me = isAdmin ? 'Administrator' : user.username
  const tag = `${WORK_PREFIX} ${user.key}`
  const calls = `${CALL_PREFIX}${CALL_DIGIT[user.key]}`

  // ---------------------------------------------------------------- page helpers
  const waitForToast = (fragment, timeout = 15000) =>
    page.waitForFunction(
      (text) => [...document.querySelectorAll('[data-sonner-toast]')].some((t) => t.innerText.includes(text)),
      { timeout },
      fragment,
    )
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
  /** A Radix menu opens on a pointer press, so its trigger gets a real click. */
  const menuItem = (label) => clickText('[role="menuitem"]', label)
  const waitMenu = () => page.waitForSelector('[role="menu"]', { visible: true, timeout: 5000 })

  /** The record open on a tab, once the tab's body has drawn. */
  const openTab = async (kind, record, tab) => {
    await page.goto(`${BASE}/${kind}/${record}`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector(`[data-tab="${tab}"]`, { timeout: 20000 })
    await page.click(`[data-tab="${tab}"]`)
    await tabSettled(tab)
  }
  const tabSettled = async (tab) => {
    const body = { tasks: '[data-testid="task-area"]', notes: '[data-testid="note-area"]', calls: '[data-testid="calls-tab"]', activity: '[data-testid="timeline"]' }[tab]
    await page.waitForFunction(
      (selector) => (document.querySelector(selector) || document.querySelector('[data-testid="timeline-empty"]')) && !document.body.innerText.includes('Loading...'),
      { timeout: 20000 },
      body,
    )
    await sleep(400)
  }

  // The dialog on top: a nested dialog (the call's note) is the last one drawn.
  const DIALOG = '[role="dialog"]:last-of-type'
  const dialogTitle = () => page.evaluate(() => [...document.querySelectorAll('[role="dialog"]')].pop()?.querySelector('h2, h3')?.innerText ?? '')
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
  const selectField = async (fieldname, value) => {
    const select = await inDialog(fieldname, 'select')
    await select.select(value)
  }
  /** A `datetime-local` box: the value set as typing would, then the box left so it commits. */
  const dateTimeField = (fieldname, value) =>
    page.evaluate(
      (f, v) => {
        const input = [...document.querySelectorAll('[role="dialog"]')].pop().querySelector(`[data-field="${f}"] input`)
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, v)
        input.dispatchEvent(new Event('input', { bubbles: true }))
        input.focus()
        input.blur()
      },
      fieldname,
      value,
    )
  /** The editor of a Text Editor field: plain words, then bold ones. */
  const writeRich = async (fieldname, plain, bold) => {
    const editor = await inDialog(fieldname, '.ProseMirror')
    await editor.click()
    await page.keyboard.type(plain)
    await page.keyboard.down('Control')
    await page.keyboard.press('KeyB')
    await page.keyboard.up('Control')
    await page.keyboard.type(bold)
    await page.keyboard.down('Control')
    await page.keyboard.press('KeyB')
    await page.keyboard.up('Control')
  }
  /** A Link to User: the picker opened, the person searched for and chosen. */
  const pickUser = async (fieldname, search, value) => {
    const trigger = await inDialog(fieldname, 'button')
    await trigger.click()
    await page.waitForSelector('[data-radix-popper-content-wrapper] input', { visible: true, timeout: 5000 })
    await page.type('[data-radix-popper-content-wrapper] input', search)
    await page.waitForFunction(
      (v) => [...document.querySelectorAll('[data-radix-popper-content-wrapper] li button')].some((b) => b.innerText.includes(v)),
      { timeout: 10000 },
      value,
    )
    await page.evaluate((v) => [...document.querySelectorAll('[data-radix-popper-content-wrapper] li button')].find((b) => b.innerText.includes(v)).click(), value)
  }
  const submitDialog = async (label) => {
    await page.evaluate((l) => [...[...document.querySelectorAll('[role="dialog"]')].pop().querySelectorAll('button')].find((b) => b.innerText.trim() === l).click(), label)
  }
  const dialogClosed = (heading) =>
    page.waitForFunction((h) => ![...document.querySelectorAll('[role="dialog"]')].some((d) => d.querySelector('h2, h3')?.innerText === h), { timeout: 15000 }, heading)
  const dialogError = () => page.evaluate(() => [...document.querySelectorAll('[role="dialog"]')].pop()?.querySelector('[role="alert"]')?.innerText ?? '')

  const taskRow = (title) =>
    page.evaluate(
      (t) => {
        const row = [...document.querySelectorAll('[data-task]')].find((r) => r.querySelector('[data-task-title]')?.innerText === t)
        if (!row) return null
        return {
          name: row.dataset.task,
          // The avatar's initial is the first line; the name the last.
          assignee: (row.querySelector('[data-task-assignee]')?.innerText ?? '').split('\n').pop().trim(),
          due: row.querySelector('[data-task-due]')?.innerText.trim() ?? '',
          priority: row.querySelector('[data-task-priority]')?.innerText.trim() ?? '',
          status: row.querySelector('[data-task-status]')?.getAttribute('data-task-status') ?? '',
        }
      },
      title,
    )
  const waitTaskRow = (title, present = true) =>
    page.waitForFunction(
      (t, p) => [...document.querySelectorAll('[data-task-title]')].some((r) => r.innerText === t) === p,
      { timeout: 15000 },
      title,
      present,
    )

  // ---------------------------------------------------------------- data
  let api = null
  let mine = null
  const forgets = []
  const records = {}
  /** Requests for a call's recording: none may leave the browser (the backend would fetch it). */
  const recordingRequests = []
  /** The interception below; switched off when the group ends, as the page serves every later group. */
  let cdp = null
  const stopInterception = async () => {
    await cdp?.send('Fetch.disable').catch(() => {})
    await cdp?.detach().catch(() => {})
    cdp = null
  }

  const removeOwn = async (session) => {
    const names = async (resource, filters) =>
      ((await session.request('GET', `/api/v1/${resource}/?filters=${q(filters)}&fields=${q(['name'])}&limit_page_length=0`)) ?? []).map((r) => r.name)
    // The call logs first: a note or task linked to a call cannot be deleted before it.
    const callLogs = await names('call-logs', { from: ['like', `${calls}%`] })
    if (callLogs.length) {
      const result = await session.request('POST', '/api/v1/call-logs/bulk-delete/', { items: callLogs, delete_linked: true })
      if (result?.failed?.length) throw new Error(`call logs not deleted: ${result.failed.map((f) => `${f.name} (${f.message})`).join(', ')}`)
    }
    const tasks = (await names('tasks', { title: ['like', `${tag}%`] })).map(String)
    if (tasks.length) {
      const notifications = await names('notifications', { notification_type_doctype: 'CRM Task', notification_type_doc: ['in', tasks] })
      for (const notification of notifications) await session.request('DELETE', `/api/v1/notifications/${encodeURIComponent(notification)}/`)
      const result = await session.request('POST', '/api/v1/tasks/bulk-delete/', { items: tasks, delete_linked: true })
      if (result?.failed?.length) throw new Error(`tasks not deleted: ${result.failed.map((f) => `${f.name} (${f.message})`).join(', ')}`)
    }
    for (const note of await names('notes', { title: ['like', `${tag}%`] })) {
      await session.request('DELETE', `/api/v1/notes/${encodeURIComponent(note)}/`)
    }
    for (const [resource, items] of [
      ['deals', await names('deals', { organization: ['like', `${tag}%`] })],
      ['leads', await names('leads', { first_name: ['like', `${tag}%`] })],
      ['organizations', await names('organizations', { organization_name: ['like', `${tag}%`] })],
    ]) {
      if (!items.length) continue
      const result = await session.request('POST', `/api/v1/${resource}/bulk-delete/`, { items, delete_linked: true })
      if (result?.failed?.length) throw new Error(`${resource} not deleted: ${result.failed.map((f) => `${f.name} (${f.message})`).join(', ')}`)
    }
  }
  const asAdmin = async (work) => {
    const session = await apiSession(BASE, admin)
    try {
      return await work(session)
    } finally {
      await session.close()
    }
  }

  await step('set up: a ZZ verify Work lead and deal owned by the user; recording requests stopped (API)', async () => {
    api = await apiSession(BASE, admin)
    mine = await apiSession(BASE, userFor(user.key))
    await removeOwn(api)
    forgets.push(addCleanup('the activities-work test records', () => asAdmin(removeOwn)))
    records.lead = await api.request('POST', '/api/v1/leads/', { first_name: `${tag} lead`, status: 'New', lead_owner: me })
    await api.request('POST', '/api/v1/organizations/', { organization_name: `${tag} Org` })
    records.deal = await api.request('POST', '/api/v1/deals/', { organization: `${tag} Org`, status: 'Qualification', deal_owner: me })
    records.otherName = other.username === 'Administrator' ? 'Administrator' : other.username
    records.otherFull = (await mine.request('GET', `/api/v1/users/directory/`))?.[0]?.find?.((u) => u.name === records.otherName)?.full_name
    records.meFull = (await mine.request('GET', `/api/v1/users/directory/`))?.[0]?.find?.((u) => u.name === me)?.full_name

    // Through CDP's Fetch domain, only for the recording path: a request is failed in the
    // browser, so the backend never fetches the recording's address.
    cdp = await page.createCDPSession()
    await cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*call-recordings*' }] })
    const session = cdp
    session.on('Fetch.requestPaused', ({ requestId, request }) => {
      recordingRequests.push(request.url)
      session.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }).catch(() => {})
    })
    console.log(`        lead ${records.lead.name}, deal ${records.deal.name}; the other user is ${records.otherName} (${records.otherFull})`)
  })
  if (!records.deal) {
    await step('remove the test records', async () => {
      await stopInterception()
      await runOwnCleanups(forgets)
    })
    return
  }
  const lead = records.lead.name
  const titles = {
    task: `${tag} task`,
    taskEdited: `${tag} task edited`,
    assigned: `${tag} task for another`,
    note: `${tag} note`,
    noteEdited: `${tag} note edited`,
    callNote: `${tag} call note`,
    callTask: `${tag} call task`,
    dealTask: `${tag} deal task`,
  }

  try {
    // -------------------------------------------------------------- Tasks
    await step('Tasks: the empty state, then New Task with every field; the row shows them', async () => {
      await openTab('leads', lead, 'tasks')
      const empty = await page.$eval('[data-testid="timeline-empty"]', (el) => el.innerText)
      if (!empty.includes('No Tasks Found')) throw new Error(`empty state "${empty}"`)
      await clickText('[data-testid="tab-new"]', 'New Task')
      await waitDialog('Create Task')
      await typeField('title', titles.task)
      await writeRich('description', `${tag} description `, 'in bold')
      await selectField('priority', 'High')
      await selectField('status', 'Todo')
      await dateTimeField('due_date', '2026-12-21T15:45')
      await pickUser('assigned_to', isAdmin ? 'Admin' : user.username.split('@')[0], records.meFull ?? me)
      await sleep(300)
      await shot(page, 'lead-task-modal')
      await submitDialog('Create')
      await dialogClosed('Create Task')
      await waitTaskRow(titles.task)
      const row = await taskRow(titles.task)
      if (row.priority !== 'High' || row.status !== 'Todo') throw new Error(`row ${JSON.stringify(row)}`)
      if (!row.due.startsWith('21 Dec, 03:45 pm')) throw new Error(`due "${row.due}"`)
      if (records.meFull && row.assignee !== records.meFull) throw new Error(`assignee "${row.assignee}"`)
      const stored = await mine.request('GET', `/api/v1/tasks/${row.name}/`)
      const want = { title: titles.task, status: 'Todo', priority: 'High', assigned_to: me, reference_doctype: 'CRM Lead', reference_docname: lead }
      for (const [field, value] of Object.entries(want)) {
        if (stored[field] !== value) throw new Error(`${field} stored as ${JSON.stringify(stored[field])}`)
      }
      if (!/<strong>in bold<\/strong>/.test(stored.description)) throw new Error(`description stored as ${stored.description}`)
      if (new Date(stored.due_date).getTime() !== new Date(2026, 11, 21, 15, 45).getTime()) throw new Error(`due stored as ${stored.due_date}`)
      records.task = row.name
      console.log(`        task ${row.name}: ${JSON.stringify(row)}`)
      await dismissToasts()
      await shot(page, 'lead-tasks')
    })

    await step('Tasks: the status changed from the row', async () => {
      await page.click(`[data-task="${records.task}"] [data-task-status-button]`)
      await waitMenu()
      await menuItem('In Progress')
      await page.waitForFunction(
        (n) => document.querySelector(`[data-task="${n}"] [data-task-status]`)?.getAttribute('data-task-status') === 'In Progress',
        { timeout: 10000 },
        records.task,
      )
      const stored = await mine.request('GET', `/api/v1/tasks/${records.task}/`)
      if (stored.status !== 'In Progress') throw new Error(`stored as ${stored.status}`)
    })

    await step('Tasks: a click opens Edit Task with the task; its title changed with Update', async () => {
      await page.click(`[data-task="${records.task}"] [data-task-title]`)
      await waitDialog('Edit Task')
      const loaded = await page.evaluate(() => {
        const dialog = [...document.querySelectorAll('[role="dialog"]')].pop()
        return {
          title: dialog.querySelector('[data-field="title"] input').value,
          status: dialog.querySelector('[data-field="status"] select').value,
          description: dialog.querySelector('[data-field="description"] .ProseMirror').innerHTML,
        }
      })
      if (loaded.title !== titles.task || loaded.status !== 'In Progress' || !loaded.description.includes('<strong>in bold</strong>')) {
        throw new Error(`the dialog opened with ${JSON.stringify(loaded)}`)
      }
      await typeField('title', titles.taskEdited)
      await submitDialog('Update')
      await dialogClosed('Edit Task')
      await waitTaskRow(titles.taskEdited)
      const stored = await mine.request('GET', `/api/v1/tasks/${records.task}/`)
      if (stored.title !== titles.taskEdited || stored.status !== 'In Progress') throw new Error(`stored as ${stored.title}, ${stored.status}`)
    })

    await step('Tasks: Delete asks first, then the task is gone', async () => {
      await page.click(`[data-task="${records.task}"] button[aria-label="Task actions"]`)
      await waitMenu()
      await menuItem('Delete')
      await page.waitForFunction(() => [...document.querySelectorAll('[role="dialog"]')].some((d) => d.innerText.includes('Are you sure you want to delete this task?')), { timeout: 5000 })
      if ((await dialogTitle()) !== 'Delete Task') throw new Error(`asked under "${await dialogTitle()}"`)
      await page.click('[data-testid="confirm-delete-task"]')
      await waitTaskRow(titles.taskEdited, false)
      const left = await mine.request('GET', `/api/v1/tasks/?filters=${q({ name: records.task })}&fields=${q(['name'])}`)
      if (left.length) throw new Error('the task is still stored')
    })

    await step('Tasks: one assigned to another user notifies them', async () => {
      await clickText('[data-testid="tab-new"]', 'New Task')
      await waitDialog('Create Task')
      await typeField('title', titles.assigned)
      await pickUser('assigned_to', other.username === 'Administrator' ? 'Admin' : other.username.split('@')[0], records.otherFull ?? records.otherName)
      await submitDialog('Create')
      await dialogClosed('Create Task')
      await waitTaskRow(titles.assigned)
      const row = await taskRow(titles.assigned)
      if (row.status !== 'Backlog' && row.status !== '') console.log(`        the new task's status is ${row.status}`)
      const otherSession = await apiSession(BASE, other)
      try {
        const inbox = await otherSession.request('GET', '/api/v1/notifications/inbox/')
        const found = (inbox ?? []).find((n) => String(n.notification_type_doc) === row.name && n.type === 'Assignment')
        if (!found) throw new Error(`${records.otherName} has no assignment notification for task ${row.name}`)
        console.log(`        ${records.otherName} was told: "${String(found.notification_text ?? found.message ?? '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()}"`)
      } finally {
        await otherSession.close()
      }
      records.assigned = row.name
    })

    await step('Tasks: its delete is refused with the backend\'s sentence, and the task stays', async () => {
      const row = await taskRow(titles.assigned)
      await page.click(`[data-task="${row.name}"] button[aria-label="Task actions"]`)
      await waitMenu()
      await menuItem('Delete')
      await page.waitForSelector('[data-testid="confirm-delete-task"]', { visible: true, timeout: 5000 })
      await page.click('[data-testid="confirm-delete-task"]')
      await waitForToast(`Cannot delete or cancel because CRM Task ${row.name} is linked with CRM Notification`)
      console.log(`        the toast: ${await toastText()}`)
      await sleep(600)
      if (!(await taskRow(titles.assigned))) throw new Error('the refused task left the tab')
      await shot(page, 'lead-task-delete-refused')
      await dismissToasts()
    }, { expect: [{ status: 417, path: `/api/v1/tasks/${records.assigned}/` }] })

    // -------------------------------------------------------------- Notes
    const hostileTyped = '<img src=x onerror="window.__zzWorkXss=1">'
    await step('Notes: the empty state, then New Note with formatted text and a typed hostile snippet; the card draws it inert', async () => {
      await openTab('leads', lead, 'notes')
      const empty = await page.$eval('[data-testid="timeline-empty"]', (el) => el.innerText)
      if (!empty.includes('No Notes Found')) throw new Error(`empty state "${empty}"`)
      await clickText('[data-testid="tab-new"]', 'New Note')
      await waitDialog('Create Note')
      await typeField('title', titles.note)
      await writeRich('content', `${hostileTyped} `, 'formatted')
      await sleep(300)
      await shot(page, 'lead-note-modal')
      await submitDialog('Create')
      await dialogClosed('Create Note')
      await page.waitForFunction((t) => [...document.querySelectorAll('[data-note-title]')].some((el) => el.innerText === t), { timeout: 15000 }, titles.note)
      const card = await page.evaluate((t) => {
        const el = [...document.querySelectorAll('[data-note]')].find((c) => c.querySelector('[data-note-title]').innerText === t)
        return { name: el.dataset.note, html: el.querySelector('[data-note-content]').innerHTML, text: el.querySelector('[data-note-content]').innerText }
      }, titles.note)
      if (!card.html.includes('<strong>formatted</strong>')) throw new Error(`no bold text in ${card.html}`)
      if (!card.text.includes(hostileTyped)) throw new Error(`the typed snippet is not shown as text: ${card.text}`)
      if (/<img/i.test(card.html)) throw new Error('the typed snippet became an image')
      records.note = card.name
      const stored = await mine.request('GET', `/api/v1/notes/${card.name}/`)
      if (stored.reference_docname !== lead) throw new Error(`the note belongs to ${stored.reference_docname}`)
    })

    await step('Notes: hostile HTML stored through the API is drawn without a way to run', async () => {
      const hostile = [
        '<p>kept text</p>',
        '<img src="x" onerror="window.__zzWorkXss=1">',
        '<script>window.__zzWorkXss=1</script>',
        '<a href="javascript:window.__zzWorkXss=1">link</a>',
        '<svg onload="window.__zzWorkXss=1"></svg>',
        '<iframe srcdoc="<script>parent.__zzWorkXss=1</script>"></iframe>',
      ].join('')
      await mine.request('PATCH', `/api/v1/notes/${records.note}/`, { content: hostile })
      await openTab('leads', lead, 'notes')
      await page.waitForFunction((n) => document.querySelector(`[data-note="${n}"] [data-note-content]`)?.innerText.includes('kept text'), { timeout: 15000 }, records.note)
      await sleep(800)
      const bad = await page.evaluate((n) => {
        const content = document.querySelector(`[data-note="${n}"] [data-note-content]`)
        const found = []
        for (const el of content.querySelectorAll('*')) {
          if (['SCRIPT', 'IFRAME', 'OBJECT', 'EMBED'].includes(el.tagName)) found.push(el.tagName)
          for (const attribute of el.attributes) {
            if (attribute.name.toLowerCase().startsWith('on')) found.push(attribute.name)
            if (/^\s*javascript:/i.test(attribute.value)) found.push(`${attribute.name}=${attribute.value}`)
          }
        }
        return found
      }, records.note)
      if (bad.length) throw new Error(`the card kept: ${bad.join(', ')}`)
      if ((await page.evaluate(() => window.__zzWorkXss ?? null)) !== null) throw new Error('the hostile HTML ran')
      await shot(page, 'lead-notes')
    })

    await step('Notes: a click opens Edit Note; the title changed with Update', async () => {
      await page.click(`[data-note="${records.note}"] [data-note-title]`)
      await waitDialog('Edit Note')
      if ((await page.evaluate(() => window.__zzWorkXss ?? null)) !== null) throw new Error('the hostile HTML ran in the editor')
      await typeField('title', titles.noteEdited)
      await submitDialog('Update')
      await dialogClosed('Edit Note')
      await page.waitForFunction((n, t) => document.querySelector(`[data-note="${n}"] [data-note-title]`)?.innerText === t, { timeout: 15000 }, records.note, titles.noteEdited)
      const stored = await mine.request('GET', `/api/v1/notes/${records.note}/`)
      if (stored.title !== titles.noteEdited) throw new Error(`stored as ${stored.title}`)
    })

    await step('Notes: Delete removes the card, with "Note deleted"', async () => {
      await page.click(`[data-note="${records.note}"] button[aria-label="Note actions"]`)
      await waitMenu()
      await menuItem('Delete')
      await waitForToast('Note deleted')
      await page.waitForFunction((n) => !document.querySelector(`[data-note="${n}"]`), { timeout: 10000 }, records.note)
      await dismissToasts()
    })

    // -------------------------------------------------------------- Calls
    await step('Calls: the empty state, then Log a Call (an invalid duration shows Vue\'s message); the row shows the call', async () => {
      await openTab('leads', lead, 'calls')
      const empty = await page.$eval('[data-testid="timeline-empty"]', (el) => el.innerText)
      if (!empty.includes('No Call History')) throw new Error(`empty state "${empty}"`)
      await clickText('[data-testid="tab-new"]', 'Log a Call')
      await waitDialog('Create Call Log')
      await selectField('type', 'Outgoing')
      await page.waitForFunction(() => [...document.querySelectorAll('[role="dialog"]')].pop().querySelector('[data-field="caller"]'), { timeout: 5000 })
      await pickUser('caller', isAdmin ? 'Admin' : user.username.split('@')[0], records.meFull ?? me)
      await typeField('from', `${calls}01`)
      await typeField('to', `${calls}02`)
      await selectField('status', 'Completed')
      // `DurationInput.vue`: text that is not a duration leaves the box as it was, with the
      // message under it; focusing the box again clears the message.
      const durationState = () =>
        page.evaluate(() => {
          const box = [...document.querySelectorAll('[role="dialog"]')].pop().querySelector('[data-field="duration"]')
          return { value: box.querySelector('input').value, text: box.innerText }
        })
      await typeField('duration', 'abc')
      const invalid = await durationState()
      if (invalid.value !== '' || !invalid.text.includes('Invalid format. Try: 1h 30m 45s, 1:30:45, 90s')) {
        throw new Error(`after "abc" the duration reads ${JSON.stringify(invalid)}`)
      }
      const input = await inDialog('duration')
      await input.click({ count: 3 })
      const refocused = await durationState()
      if (refocused.text.includes('Invalid format')) throw new Error('the message stays once the box is focused again')
      await input.type('1m 5s')
      await page.keyboard.press('Tab')
      const valid = await durationState()
      if (valid.value !== '1m 5s' || valid.text.includes('Invalid format')) throw new Error(`after "1m 5s" the duration reads ${JSON.stringify(valid)}`)
      await submitDialog('Create')
      await dialogClosed('Create Call Log')
      await page.waitForSelector('[data-testid="call-card"]', { timeout: 15000 })
      const listed = await mine.request('GET', `/api/v1/call-logs/?filters=${q({ from: `${calls}01` })}&fields=${q(['name', 'duration', 'telephony_medium', 'reference_docname'])}`)
      if (listed.length !== 1) throw new Error(`${listed.length} call logs stored`)
      const [stored] = listed
      if (stored.duration !== 65 || stored.reference_docname !== lead || stored.telephony_medium !== 'Manual') throw new Error(`stored as ${JSON.stringify(stored)}`)
      records.call = stored.name
      const card = await page.$eval(`[data-call="${records.call}"]`, (el) => el.innerText)
      for (const words of [`${records.meFull ?? me}`, 'has made a call', 'Outbound Call', '1m 5s', 'Completed']) {
        if (!card.includes(words)) throw new Error(`the row reads "${card}"`)
      }
    })

    await step('Calls: a recording shows Listen and a player on the call\'s recording path, and nothing is fetched', async () => {
      // An example.com address, stored through the API: the dialog has no recording field.
      await mine.request('PATCH', `/api/v1/call-logs/${records.call}/`, { recording_url: 'https://example.com/zz-verify-recording.mp3' })
      await openTab('leads', lead, 'calls')
      await page.waitForSelector(`[data-call="${records.call}"] [data-testid="call-listen"]`, { timeout: 15000 })
      await page.click(`[data-call="${records.call}"] [data-testid="call-listen"]`)
      await page.waitForSelector(`[data-call="${records.call}"] [data-testid="call-recording"]`, { timeout: 15000 })
      const player = await page.$eval(`[data-call="${records.call}"] [data-testid="call-recording"]`, (el) => ({ src: el.getAttribute('src'), preload: el.getAttribute('preload') }))
      if (player.src !== `/private/files/call-recordings/${records.call}/` || player.preload !== 'none') throw new Error(`player ${JSON.stringify(player)}`)
      if (!(await page.$eval(`[data-call="${records.call}"]`, (el) => el.innerText.includes('Hide Recording')))) throw new Error('no Hide Recording')
      await sleep(800)
      await shot(page, 'lead-calls')
      if (recordingRequests.length) throw new Error(`the recording was requested: ${recordingRequests.join(', ')}`)
    })

    await step('Calls: the detail, then a note and a task added to the call; they show in the detail', async () => {
      // Inside the card's top padding, off its rounded corner: its centre can land on the Listen / Hide Recording badge, a
      // control that does not open the detail, and where it falls moves with the date badge's width.
      await page.click(`[data-call="${records.call}"] [data-testid="call-card"]`, { offset: { x: 20, y: 5 } })
      await page.waitForFunction(() => document.querySelector('[data-testid="call-detail"] [data-detail="status"]'), { timeout: 15000 })
      const detail = await page.$eval('[data-testid="call-detail"]', (el) => el.innerText)
      for (const words of ['Call Details', 'Outgoing Call', 'Lead', '1m 5s', 'Completed']) {
        if (!detail.includes(words)) throw new Error(`the detail reads "${detail}"`)
      }
      const recording = await page.$eval('[data-testid="call-detail"] [data-testid="call-recording"]', (el) => el.getAttribute('src'))
      if (recording !== `/private/files/call-recordings/${records.call}/`) throw new Error(`the detail's player plays ${recording}`)

      await page.click('[data-testid="call-options"]')
      await waitMenu()
      await menuItem('Add Note')
      await waitDialog('Create Note')
      await typeField('title', titles.callNote)
      await writeRich('content', `${tag} said on the call `, 'call')
      await submitDialog('Create')
      await dialogClosed('Create Note')
      await page.waitForFunction((t) => document.querySelector('[data-testid="call-note"]')?.innerText.includes(t), { timeout: 15000 }, titles.callNote)

      await page.click('[data-testid="call-options"]')
      await waitMenu()
      if (!(await page.$$eval('[role="menuitem"]', (items) => items.map((i) => i.innerText.trim()))).includes('Edit Note')) throw new Error('no Edit Note once a note is linked')
      await menuItem('Add Task')
      await waitDialog('Create Task')
      const start = await page.evaluate(() => {
        const dialog = [...document.querySelectorAll('[role="dialog"]')].pop()
        return [dialog.querySelector('[data-field="status"] select').value, dialog.querySelector('[data-field="priority"] select').value]
      })
      if (start.join() !== 'Backlog,Low') throw new Error(`the call's task starts as ${start.join()}`)
      await typeField('title', titles.callTask)
      await submitDialog('Create')
      await dialogClosed('Create Task')
      await page.waitForFunction((t) => document.querySelector('[data-testid="call-task"]')?.innerText.includes(t), { timeout: 15000 }, titles.callTask)
      await sleep(500)
      await shot(page, 'lead-call-detail')

      const details = await mine.request('GET', `/api/v1/call-logs/${records.call}/details/`)
      if (details._notes?.[0]?.title !== titles.callNote || details._tasks?.[0]?.title !== titles.callTask) {
        throw new Error(`the call links ${JSON.stringify({ notes: details._notes?.map((n) => n.title), tasks: details._tasks?.map((t) => t.title) })}`)
      }
      if (recordingRequests.length) throw new Error(`the recording was requested: ${recordingRequests.join(', ')}`)
    })

    await step('Calls: the call log edited from its detail (Edit Call Log, Update)', async () => {
      await page.click('[data-testid="call-detail"] button[aria-label="Edit Call Log"]')
      await waitDialog('Edit Call Log')
      const shown = await page.evaluate(() => [...document.querySelectorAll('[role="dialog"]')].pop().querySelector('[data-field="duration"] input').value)
      if (shown !== '1m 5s') throw new Error(`the duration shows "${shown}"`)
      await typeField('duration', '2m')
      await submitDialog('Update')
      await dialogClosed('Edit Call Log')
      await page.waitForFunction(() => document.querySelector('[data-testid="call-detail"] [data-detail="duration"]')?.innerText.includes('2m'), { timeout: 15000 })
      const stored = await mine.request('GET', `/api/v1/call-logs/${records.call}/`)
      if (stored.duration !== 120) throw new Error(`stored as ${stored.duration}`)
      await page.keyboard.press('Escape')
      await sleep(300)
    })

    await step('Calls: the note and task added to a call logged by hand, as the record\'s tabs list them', async () => {
      // backend_v2 lists a call's notes and tasks on a record through the call's link rows,
      // and a call logged by hand has none to the record (milestone report).
      const [, , notes, tasks] = await mine.request('GET', `/api/v1/leads/${lead}/activities/`)
      console.log(`        the lead's Notes: ${JSON.stringify(notes.map((n) => n.title))}; Tasks: ${JSON.stringify(tasks.map((t) => t.title))}`)
      await openTab('leads', lead, 'tasks')
      const shown = await page.$$eval('[data-task-title]', (rows) => rows.map((r) => r.innerText))
      const want = tasks.map((t) => t.title).sort()
      if (shown.slice().sort().join('|') !== want.join('|')) throw new Error(`the tab shows ${JSON.stringify(shown)}, the backend ${JSON.stringify(want)}`)
    })

    // -------------------------------------------------------------- Deal
    await step('Deal: Task from the Activity tab\'s New menu; the Tasks tab then shows it', async () => {
      await openTab('deals', records.deal.name, 'activity')
      await page.click('[data-testid="new-activity"]')
      await waitMenu()
      const offered = await page.$$eval('[role="menuitem"]', (items) => items.map((i) => i.innerText.trim()))
      for (const item of ['Email', 'Comment', 'Log a Call', 'Note', 'Task']) {
        if (!offered.includes(item)) throw new Error(`the New menu offers ${offered.join(', ')}`)
      }
      await menuItem('Task')
      await waitDialog('Create Task')
      await typeField('title', titles.dealTask)
      await selectField('priority', 'Medium')
      await submitDialog('Create')
      await dialogClosed('Create Task')
      await page.waitForFunction(() => document.querySelector('[data-tab="tasks"]')?.getAttribute('aria-selected') === 'true', { timeout: 10000 })
      await waitTaskRow(titles.dealTask)
      const row = await taskRow(titles.dealTask)
      if (row.priority !== 'Medium') throw new Error(`row ${JSON.stringify(row)}`)
      const stored = await mine.request('GET', `/api/v1/tasks/${row.name}/`)
      if (stored.reference_doctype !== 'CRM Deal' || stored.reference_docname !== records.deal.name) throw new Error(`the task belongs to ${stored.reference_doctype} ${stored.reference_docname}`)
      await dismissToasts()
      await sleep(300)
      await shot(page, 'deal-tasks')
    })
  } finally {
    await step('remove the test records', async () => {
      try {
        await stopInterception()
        await runOwnCleanups(forgets)
      } finally {
        await api?.close()
        await mine?.close()
      }
    })
  }
}
