/**
 * Notifications, per user (`react/pages-2`): `components/Notifications.vue`, `stores/notifications.js`,
 * the Notifications entry of `AppSidebar.vue` and `pages/MobileNotification.vue`.
 *
 * The signed-in user is B; another seed user is A. Through the API, A makes a `ZZ verify Notif …`
 * lead whose name carries HTML (`<img onerror>`), mentions B in a comment on it, gives B a task on
 * it and assigns the lead to B: three real notifications. As B: the sidebar's count rose by three
 * (against the API's count before, not zero: the seed users carry old notifications); the entry
 * opens the panel with the three first, newest first, A's name in each and the HTML drawn inert;
 * the mention opens the lead with the comment in view and marks it read, and the count falls by
 * one; the task's assignment opens the lead's Tasks tab; the panel closes on a click outside, on
 * Escape and from its entry; Mark all as read leaves nothing unread, the count and dots gone within
 * 1.5 s of its answer and the list read a handful of times, not once per notification marked; a notification naming a lead
 * that does not exist opens the error page; on a narrow screen the entry opens the Notifications
 * page. At the end the lead (and with it the comment, the task and the three notifications) and
 * the made-up notification are removed, and B's older notifications that Mark all as read marked
 * are set unread again, through the API as B, so B's bell is as it was.
 */
import { addCleanup, runOwnCleanups } from '../cleanup.mjs'
import { apiSession } from '../leads-data.mjs'

export const name = 'pages-notifications'
export const signedIn = true

export const NOTIF_PREFIX = 'ZZ verify Notif'
/** Who A is for each B: another seed user who may write the lead. */
const SENDER = { administrator: 'sales-manager', 'sales-manager': 'administrator', 'sales-user': 'sales-manager' }

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const q = (value) => encodeURIComponent(typeof value === 'string' ? value : JSON.stringify(value))

export async function run(ctx) {
  const { page, BASE, step, shot, user, userFor } = ctx
  const me = user.key === 'administrator' ? 'Administrator' : user.username
  const sender = userFor(SENDER[user.key])
  const senderName = sender.username
  const tag = `${NOTIF_PREFIX} ${user.key}`
  // What the backend copies into the notification's text: the lead's name, typed by A.
  const hostileName = `${tag} <img src="zz-none" onerror="window.__zzNotifPwned=1">`
  const goneLead = `${tag} gone`

  // ---------------------------------------------------------------- page helpers
  const PANEL = '[data-testid="notifications-panel"]'
  const ENTRY = 'button#notifications-btn'
  const badge = () => page.$eval('[data-testid="unread-count"]', (el) => el.innerText.trim()).catch(() => '')
  const panelOpen = async () => Boolean(await page.$(PANEL))
  const openPanel = async () => {
    if (!(await panelOpen())) await page.click(ENTRY)
    await page.waitForSelector(PANEL, { visible: true, timeout: 5000 })
    await page.waitForFunction(
      (sel) => document.querySelector(`${sel} [data-testid="notification"]`) || document.querySelector(`${sel} [data-testid="notifications-empty"]`),
      { timeout: 15000 },
      PANEL,
    )
  }
  const panelClosed = () => page.waitForFunction((sel) => !document.querySelector(sel), { timeout: 5000 }, PANEL)
  const entries = () =>
    page.$$eval(`${PANEL} [data-testid="notification"]`, (items) =>
      items.map((item) => ({ doc: item.dataset.notificationDoc, type: item.dataset.type, read: item.dataset.read === 'true', text: item.innerText })),
    )
  const waitBadge = (want) =>
    page
      .waitForFunction(
        (w) => (document.querySelector('[data-testid="unread-count"]')?.innerText.trim() ?? '') === w,
        { timeout: 15000 },
        want,
      )
      .catch(async () => {
        throw new Error(`the sidebar count reads "${await badge()}", not "${want}"`)
      })
  /** The badge's text for a count, as `unreadLabel` formats it. */
  const label = (count) => (count ? new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(count) : '')

  // ---------------------------------------------------------------- data
  let mine = null
  let from = null
  const forgets = []
  const records = {}

  const unreadNames = async () =>
    ((await mine.request('GET', `/api/v1/notifications/?filters=${q({ to_user: me, read: 0 })}&fields=${q(['name'])}&limit_page_length=0`)) ?? []).map((row) => row.name)
  const unreadCount = async () => ((await mine.request('GET', '/api/v1/notifications/inbox/')) ?? []).filter((n) => !n.read).length

  const removeOwn = async () => {
    const admin = await apiSession(BASE, userFor('administrator'))
    try {
      const names = async (resource, filters) =>
        ((await admin.request('GET', `/api/v1/${resource}/?filters=${q(filters)}&fields=${q(['name'])}&limit_page_length=0`)) ?? []).map((r) => r.name)
      // Deleting the lead with what links to it removes its comment, its task and their notifications.
      const leads = await names('leads', { first_name: ['like', `${tag}%`] })
      if (leads.length) {
        const result = await admin.request('POST', '/api/v1/leads/bulk-delete/', { items: leads, delete_linked: true })
        if (result?.failed?.length) throw new Error(`leads not deleted: ${result.failed.map((f) => `${f.name} (${f.message})`).join(', ')}`)
      }
      for (const notification of await names('notifications', { reference_name: ['like', `${tag}%`] })) {
        await admin.request('DELETE', `/api/v1/notifications/${encodeURIComponent(notification)}/`)
      }
    } finally {
      await admin.close()
    }
  }
  /** B's notifications that were unread before the run and are read now: unread again, as B. */
  const restoreUnread = async () => {
    const session = await apiSession(BASE, userFor(user.key))
    try {
      const now = new Set(
        ((await session.request('GET', `/api/v1/notifications/?filters=${q({ to_user: me, read: 0 })}&fields=${q(['name'])}&limit_page_length=0`)) ?? []).map((row) => row.name),
      )
      let restored = 0
      for (const name of records.unreadBefore ?? []) {
        if (now.has(name)) continue
        await session.request('PATCH', `/api/v1/notifications/${encodeURIComponent(name)}/`, { read: 0 }).catch((error) => {
          // Removed meanwhile (one of a test record's): nothing to put back.
          if (!/ 404:/.test(error.message)) throw error
        })
        restored++
      }
      if (restored) console.log(`        ${restored} of ${me}'s older notifications set unread again`)
    } finally {
      await session.close()
    }
  }

  await step(`set up: ${senderName} makes a ${NOTIF_PREFIX} lead, mentions ${me} in a comment on it, gives them a task on it and assigns it to them (API)`, async () => {
    mine = await apiSession(BASE, userFor(user.key))
    from = await apiSession(BASE, sender)
    await removeOwn()
    records.unreadBefore = await unreadNames()
    records.before = await unreadCount()
    forgets.push(addCleanup(`${me}'s older notifications set unread again`, restoreUnread))
    forgets.push(addCleanup('the pages-notifications test records', removeOwn))
    records.lead = (await from.request('POST', '/api/v1/leads/', { first_name: hostileName, status: 'New' })).name
    const comment = await from.request('POST', `/api/v1/leads/${records.lead}/comments/`, {
      content: `<p>Over to <span data-type="mention" data-id="${me}" data-label="${me}">@${me}</span> <img src="zz-none" onerror="window.__zzNotifPwned=2"></p>`,
    })
    records.comment = comment.name
    await sleep(50)
    records.task = String(
      (
        await from.request('POST', '/api/v1/tasks/', {
          title: `${tag} task`,
          status: 'Todo',
          priority: 'Low',
          assigned_to: me,
          reference_doctype: 'CRM Lead',
          reference_docname: records.lead,
        })
      ).name,
    )
    await sleep(50)
    await from.request('POST', `/api/v1/leads/${records.lead}/assign/`, { assign_to: JSON.stringify([me]) })
    const inbox = (await mine.request('GET', '/api/v1/notifications/inbox/')) ?? []
    const ours = inbox.filter((n) => n.reference_name === records.lead)
    if (ours.length !== 3) throw new Error(`${me} has ${ours.length} notifications on the lead`)
    records.senderFull = ours[0].from_user.full_name
    records.after = await unreadCount()
    console.log(`        lead ${records.lead}, comment ${records.comment}, task ${records.task}; ${me} had ${records.before} unread, now ${records.after}`)
  })
  if (!records.after) {
    await step('remove the test records', async () => {
      try {
        await runOwnCleanups(forgets)
      } finally {
        await mine?.close()
        await from?.close()
      }
    })
    return
  }

  try {
    await step('the sidebar count rose by three, as the API counts', async () => {
      if (records.after !== records.before + 3) throw new Error(`the API counts ${records.after}, not ${records.before} + 3`)
      await page.goto(`${BASE}/leads/view`, { waitUntil: 'domcontentloaded' })
      await page.waitForSelector(ENTRY, { timeout: 15000 })
      await waitBadge(label(records.after))
      if (await panelOpen()) throw new Error('the panel is open before the entry is clicked')
    })

    await step("the sidebar entry opens the panel: the three first, newest first, with A's name and the texts", async () => {
      await page.click(ENTRY)
      await openPanel()
      const rows = await entries()
      const want = [
        { doc: records.lead, type: 'Assignment', words: `assigned a lead ${tag}` },
        { doc: records.task, type: 'Assignment', words: `assigned a new task ${tag} task to you` },
        { doc: records.comment, type: 'Mention', words: `mentioned you in lead ${tag}` },
      ]
      want.forEach((w, index) => {
        const row = rows[index]
        if (!row || row.doc !== w.doc || row.type !== w.type) throw new Error(`entry ${index + 1} is ${JSON.stringify(row)}, not the ${w.type} on ${w.doc}`)
        const text = row.text.replace(/\s+/g, ' ')
        if (!text.includes(records.senderFull) || !text.includes(w.words) || row.read) throw new Error(`entry ${index + 1} reads "${text}" (read: ${row.read})`)
      })
      if (!rows[0].text.includes('just now') && !/minute/.test(rows[0].text)) throw new Error(`the newest says "${rows[0].text}"`)
      await sleep(400)
      await shot(page, 'notifications-panel')
    })

    await step("the HTML in the lead's name draws inert: no handler, nothing ran", async () => {
      const found = await page.$$eval(`${PANEL} [data-testid="notification-text"]`, (items) => ({
        handlers: items.flatMap((item) => [...item.querySelectorAll('*')].filter((el) => [...el.attributes].some((a) => a.name.startsWith('on')))).length,
        images: items.reduce((n, item) => n + item.querySelectorAll('img').length, 0),
        scripts: items.reduce((n, item) => n + item.querySelectorAll('script').length, 0),
      }))
      const pwned = await page.evaluate(() => window.__zzNotifPwned ?? null)
      if (found.handlers || found.scripts || pwned !== null) throw new Error(`handlers ${found.handlers}, scripts ${found.scripts}, ran ${pwned}`)
      console.log(`        ${found.images} <img> drawn without their handler`)
    })

    await step('the mention opens the lead with the comment in view, marks it read, and the count falls by one', async () => {
      await page.click(`${PANEL} [data-testid="notification"][data-notification-doc="${records.comment}"]`)
      await page.waitForFunction((lead) => location.pathname === `/leads/${lead}`, { timeout: 10000 }, records.lead)
      const hash = await page.evaluate(() => location.hash)
      if (hash !== `#${records.comment}`) throw new Error(`the address's hash is "${hash}"`)
      await panelClosed()
      await page.waitForFunction(
        (id) => {
          const el = document.getElementById(id)
          if (!el) return false
          const box = el.getBoundingClientRect()
          return box.height > 0 && box.top >= 0 && box.top < window.innerHeight
        },
        { timeout: 15000 },
        records.comment,
      )
      const activity = await page.$eval('[data-tab="activity"]', (el) => el.getAttribute('aria-selected'))
      if (activity !== 'true') throw new Error('the Activity tab is not the one shown')
      await waitBadge(label(records.after - 1))
      const stored = ((await mine.request('GET', '/api/v1/notifications/inbox/')) ?? []).find((n) => n.notification_type_doc === records.comment)
      if (!stored?.read) throw new Error('the mention is not read')
      const pwned = await page.evaluate(() => window.__zzNotifPwned ?? null)
      if (pwned !== null) throw new Error(`a handler ran: ${pwned}`)
      await sleep(600)
      await shot(page, 'notifications-opened-lead')
    })

    await step("the task's assignment opens the lead's Tasks tab; the count falls by one more", async () => {
      await openPanel()
      await page.click(`${PANEL} [data-testid="notification"][data-notification-doc="${records.task}"]`)
      await page.waitForFunction(() => location.hash === '#tasks', { timeout: 10000 })
      await panelClosed()
      await page.waitForFunction((title) => document.querySelector('main')?.innerText.includes(title), { timeout: 15000 }, `${tag} task`)
      const selected = await page.$eval('[data-tab="tasks"]', (el) => el.getAttribute('aria-selected') === 'true')
      if (!selected) throw new Error('the Tasks tab is not the one shown')
      await waitBadge(label(records.after - 2))
    })

    await step('the panel closes on a click outside, on Escape, and from its entry', async () => {
      await openPanel()
      await page.mouse.click(1200, 450)
      await panelClosed()
      await openPanel()
      await page.keyboard.press('Escape')
      await panelClosed()
      await openPanel()
      await page.click(ENTRY)
      await panelClosed()
      await openPanel()
      await page.click(`${PANEL} button[aria-label="Close"]`)
      await panelClosed()
    })

    await step('Mark all as read: within 1.5 s of the answer no unread dot and no count, a handful of reloads, nothing unread for the API', async () => {
      await openPanel()
      const unreadBefore = await unreadCount()
      // The backend saves each notification singly and each save is published, so a burst of
      // `crm_notification` frames arrives during the POST: the list must not reload once per frame.
      let inboxReads = 0
      let answered = null
      const onRequest = (request) => {
        if (request.method() === 'GET' && new URL(request.url()).pathname === '/api/v1/notifications/inbox/') inboxReads++
      }
      const onResponse = (response) => {
        if (response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/v1/notifications/mark-as-read/') answered = Date.now()
      }
      page.on('request', onRequest)
      page.on('response', onResponse)
      let cleared
      try {
        await page.click(`${PANEL} [data-testid="mark-all-read"]`)
        const deadline = Date.now() + 30000
        while (answered === null && Date.now() < deadline) await sleep(20)
        if (answered === null) throw new Error('Mark all as read was not answered')
        await page.waitForFunction(
          (sel) =>
            !document.querySelector('[data-testid="unread-count"]') &&
            ![...document.querySelectorAll(`${sel} [data-testid="notification"]`)].some((el) => el.dataset.read !== 'true'),
          { timeout: 15000, polling: 25 },
          PANEL,
        )
        cleared = Date.now() - answered
        // Frames still arriving after the answer may ask for one more read; let them settle.
        await sleep(1500)
      } finally {
        page.off('request', onRequest)
        page.off('response', onResponse)
      }
      console.log(`        ${unreadBefore} unread; the count and dots were gone ${cleared} ms after the answer; ${inboxReads} inbox reads`)
      if (cleared > 1500) throw new Error(`the count and dots took ${cleared} ms after the answer`)
      if (inboxReads > 5) throw new Error(`${inboxReads} inbox reads during one Mark all as read`)
      const left = await unreadCount()
      if (left !== 0) throw new Error(`the API still counts ${left} unread`)
      await page.mouse.move(1200, 450)
      await sleep(400)
      await shot(page, 'notifications-empty-or-all-read')
    })

    await step('a notification naming a lead that does not exist opens the error page', async () => {
      const admin = await apiSession(BASE, userFor('administrator'))
      try {
        records.gone = (
          await admin.request('POST', '/api/v1/notifications/', {
            type: 'Assignment',
            from_user: senderName,
            to_user: me,
            notification_text: `<div class="mb-2 leading-5 text-ink-gray-5"><span>assigned a lead <span class="font-medium text-ink-gray-9">${goneLead}</span> to you</span></div>`,
            notification_type_doctype: 'CRM Lead',
            notification_type_doc: goneLead,
            reference_doctype: 'CRM Lead',
            reference_name: goneLead,
          })
        ).name
      } finally {
        await admin.close()
      }
      if (await panelOpen()) await page.click(ENTRY)
      await panelClosed()
      await openPanel()
      await page.waitForSelector(`${PANEL} [data-testid="notification"][data-notification-doc="${goneLead}"]`, { timeout: 15000 })
      await page.click(`${PANEL} [data-testid="notification"][data-notification-doc="${goneLead}"]`)
      await page.waitForSelector('[data-testid="error-page"]', { visible: true, timeout: 15000 })
      const words = await page.$eval('[data-testid="error-page"]', (el) => el.innerText.replace(/\s+/g, ' ').trim())
      if (!words.includes(goneLead)) throw new Error(`the error page reads "${words}"`)
      console.log(`        the error page: ${words}`)
    }, {
      expect: [
        { status: 404, path: `/api/v1/leads/${encodeURIComponent(goneLead)}/` },
        // The permissions route is asked with the record and answers the same.
        { status: 404, path: `/api/v1/leads/${encodeURIComponent(goneLead)}/permissions/` },
      ],
    })

    await step('on a narrow screen the entry opens the Notifications page with the list', async () => {
      await page.setViewport({ width: 600, height: 900, deviceScaleFactor: 2 })
      try {
        // The list's own address: `/leads/view` moves on to it, and a move closes the drawer.
        await page.goto(`${BASE}/leads/view/list`, { waitUntil: 'domcontentloaded' })
        await page.waitForSelector('button[aria-label="Open menu"]', { visible: true, timeout: 15000 })
        await page.waitForFunction(() => document.querySelector('[data-testid="list-body"], [data-testid="list-empty"]'), { timeout: 20000 })
        await page.click('button[aria-label="Open menu"]')
        await page.waitForFunction(() => document.querySelector('aside').getBoundingClientRect().left >= 0, { timeout: 5000 })
        await page.click('a[aria-label="Notifications"]')
        await page.waitForFunction(() => location.pathname === '/notifications', { timeout: 10000 })
        await page.waitForFunction((lead) => [...document.querySelectorAll('main [data-testid="notification"]')].some((el) => el.dataset.notificationDoc === lead), { timeout: 15000 }, records.lead)
        if (await panelOpen()) throw new Error('the panel opened on a narrow screen')
        if (!(await page.$('main [data-testid="mark-all-read"]'))) throw new Error('the page has no Mark all as read')
        await sleep(400)
        await shot(page, 'notifications-page')
      } finally {
        await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 })
      }
    })
  } finally {
    await step("remove the test records and set the user's older notifications unread again", async () => {
      try {
        await runOwnCleanups(forgets)
        const back = await unreadCount()
        if (back !== records.before) throw new Error(`${me} has ${back} unread, ${records.before} before the run`)
        console.log(`        ${me} has ${back} unread, as before`)
      } finally {
        await mine?.close()
        await from?.close()
      }
    })
  }
}
