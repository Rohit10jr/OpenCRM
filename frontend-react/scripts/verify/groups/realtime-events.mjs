/**
 * The realtime socket and the events the screens follow, per user (`react/realtime-1`):
 * `frontend/src/socket.js`, `Notifications.vue`, `Activities.vue`'s `docinfo_update` and
 * `whatsapp_message` handlers, and the queued bulk delete's `progress` and `msgprint`.
 *
 * The signed-in user is B; A is another seed user who may write B's leads (Administrator, or
 * the Sales Manager when B is Administrator). Through the API, B makes two leads `ZZ verify RT
 * <user> A` and `B` and eleven `… bulk NN`, all B's own. Then, without a reload: A mentions B →
 * the sidebar's count rises and the panel lists it; with lead A open on Comments, A comments →
 * it shows; with lead B open, a comment on A sends B nothing and the shell's event naming A on
 * B's group makes no request; A assigns lead A (backend_v2 publishes nothing for that, so the
 * shell publishes the `assignments` event the key table names) → the assignees show it; A
 * attaches a file → the Attachments tab lists it; with WhatsApp's "enabled" answer replaced in
 * the browser, a `whatsapp_message` for lead A from the shell reloads its conversation and one
 * for lead B does not; eleven leads deleted together are queued → progress and outcome toasts,
 * the list empty; signing out closes the socket and signing in opens a new one that still
 * delivers; an expired access token leaves the open socket delivering. Events from the shell
 * go through `core.realtime`, as the backend's own publishers do.
 *
 * No socket address is printed: it carries the access token.
 */
import { addCleanup, runOwnCleanups } from '../cleanup.mjs'
import { backendShell, backendShellAsync } from '../backend-shell.mjs'
import { FILE_PREFIX, removeTestFiles } from '../attachments-data.mjs'
import { apiSession } from '../leads-data.mjs'
import { signOutThroughMenu } from '../shell-ui.mjs'

export const name = 'realtime-events'
export const signedIn = true

export const RT_PREFIX = 'ZZ verify RT'
/** Who A is for each B: another seed user who may write B's leads. */
const SENDER = { administrator: 'sales-manager', 'sales-manager': 'administrator', 'sales-user': 'administrator' }
/** How long an event may take to show, from the moment its cause has finished. */
const ARRIVAL_LIMIT = 5000
/** How long to watch for something that must not happen. */
const QUIET = 3000

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const q = (value) => encodeURIComponent(typeof value === 'string' ? value : JSON.stringify(value))

const PUBLISH = `
import json, os
from core import realtime
message = json.loads(os.environ["RT_MESSAGE"])
if os.environ.get("RT_DOCTYPE"):
    ok = realtime.publish_to_doc(os.environ["RT_DOCTYPE"], os.environ["RT_NAME"], os.environ["RT_EVENT"], message)
else:
    ok = realtime.publish(os.environ["RT_EVENT"], message, user=os.environ.get("RT_USER") or None)
print("published" if ok else "dropped")
`

export async function run(ctx) {
  const { page, BASE, step, shot, user, userFor } = ctx
  const me = user.key === 'administrator' ? 'Administrator' : user.username
  const sender = userFor(SENDER[user.key])
  const senderName = sender.username
  const tag = `${RT_PREFIX} ${user.key}`
  const fileName = `${FILE_PREFIX}realtime-${user.key}.txt`

  // ---------------------------------------------------------------- the socket, through CDP
  // Which sockets are the app's (`/ws/realtime`), by request id; their URLs are never kept.
  const cdp = await page.createCDPSession()
  await cdp.send('Network.enable')
  await cdp.send('Page.enable')
  // `gone`: closed, or its page replaced by a full load (CDP reports no close for those).
  const ws = { ids: new Set(), opened: [], gone: new Set(), frames: [] }
  cdp.on('Network.webSocketCreated', ({ requestId, url }) => {
    if (url.includes('/ws/realtime')) ws.ids.add(requestId)
  })
  cdp.on('Network.webSocketHandshakeResponseReceived', ({ requestId, response }) => {
    if (ws.ids.has(requestId) && response.status === 101) ws.opened.push(requestId)
  })
  cdp.on('Network.webSocketClosed', ({ requestId }) => {
    if (ws.ids.has(requestId)) ws.gone.add(requestId)
  })
  cdp.on('Page.frameNavigated', ({ frame }) => {
    if (!frame.parentId) for (const id of ws.ids) ws.gone.add(id)
  })
  cdp.on('Network.webSocketFrameReceived', ({ requestId, response }) => {
    if (!ws.ids.has(requestId)) return
    try {
      const frame = JSON.parse(response.payloadData)
      ws.frames.push({ socket: requestId, at: Date.now(), event: frame.event, message: frame.message })
    } catch {
      // Not ours to read.
    }
  })
  /** The app's socket that is open now (the newest), if any. */
  const liveSocket = () => [...ws.opened].reverse().find((id) => !ws.gone.has(id)) ?? null
  const openSockets = () => ws.opened.filter((id) => !ws.gone.has(id))
  const waitFor = async (predicate, timeout, what) => {
    const until = Date.now() + timeout
    while (Date.now() < until) {
      const value = predicate()
      if (value) return value
      await sleep(50)
    }
    throw new Error(`${what} did not happen within ${timeout} ms`)
  }
  const waitOpenSocket = () => waitFor(liveSocket, 15000, 'a /ws/realtime handshake answered 101')
  const frameAfter = (since, event, match = () => true) =>
    ws.frames.find((f) => f.at >= since && f.event === event && match(f.message))
  /** The open record's subscription has been answered, so an event for it can be published. */
  const waitSubscribed = (doctype, docname) =>
    waitFor(
      () => ws.frames.find((f) => f.socket === liveSocket() && f.event === 'doc_subscribed' && f.message?.doctype === doctype && f.message?.name === docname),
      15000,
      `the subscription to ${doctype} ${docname}`,
    )

  // Requests the page makes, by path, to say what an event did or did not cause.
  const requests = []
  const onRequest = (request) => {
    const url = new URL(request.url())
    if (url.pathname.startsWith('/api/')) requests.push({ at: Date.now(), method: request.method(), path: url.pathname })
  }
  page.on('request', onRequest)
  const responses = []
  const onResponse = (response) => {
    const url = new URL(response.url())
    if (url.pathname.startsWith('/api/')) responses.push({ at: Date.now(), path: url.pathname, status: response.status() })
  }
  page.on('response', onResponse)
  const requestsSince = (since, match) => requests.filter((r) => r.at >= since && match(r.path))

  /** A mark in the page: still there afterwards means the page did not load again. */
  const markPage = () => page.evaluate(() => (window.__zzRtMark = Math.random()))
  const notReloaded = async (mark) => {
    if ((await page.evaluate(() => window.__zzRtMark)) !== mark) throw new Error('the page was loaded again')
  }

  const publish = (event, message, { doctype, docname, to } = {}) =>
    backendShellAsync(PUBLISH, {
      RT_EVENT: event,
      RT_MESSAGE: JSON.stringify(message ?? {}),
      RT_DOCTYPE: doctype ?? '',
      RT_NAME: docname ?? '',
      RT_USER: to ?? '',
    }).then((out) => {
      if (!out.endsWith('published')) throw new Error(`core.realtime answered "${out}" for ${event}`)
    })

  // ---------------------------------------------------------------- page helpers
  const PANEL = '[data-testid="notifications-panel"]'
  const ENTRY = 'button#notifications-btn'
  const badge = () => page.$eval('[data-testid="unread-count"]', (el) => el.innerText.trim()).catch(() => '')
  const label = (count) => (count ? new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(count) : '')
  const waitBadge = (want, timeout = 15000) =>
    page
      .waitForFunction((w) => (document.querySelector('[data-testid="unread-count"]')?.innerText.trim() ?? '') === w, { timeout }, want)
      .catch(async () => {
        throw new Error(`the sidebar count reads "${await badge()}", not "${want}" after ${timeout} ms`)
      })
  const openRecord = async (docname, tab) => {
    await page.goto(`${BASE}/leads/${docname}`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector(`[data-tab="${tab}"]`, { timeout: 20000 })
    await page.click(`[data-tab="${tab}"]`)
    await page.waitForFunction(() => !document.body.innerText.includes('Loading...'), { timeout: 20000 })
    await waitSubscribed('CRM Lead', docname)
  }
  const bodyHas = (text, timeout) =>
    page.waitForFunction((t) => document.body.innerText.includes(t), { timeout }, text)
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
  const assignees = () =>
    page.$$eval('[data-testid="assign-to"] [data-name]', (els) => els.map((el) => el.getAttribute('data-name'))).catch(() => [])

  // ---------------------------------------------------------------- data
  let mine = null
  let from = null
  const forgets = []
  const records = {}
  const unreadCount = async () => ((await mine.request('GET', '/api/v1/notifications/inbox/')) ?? []).filter((n) => !n.read).length

  const removeOwn = async () => {
    const admin = await apiSession(BASE, userFor('administrator'))
    try {
      await removeTestFiles(admin, `${FILE_PREFIX}realtime-${user.key}`)
      const leads = ((await admin.request('GET', `/api/v1/leads/?filters=${q({ first_name: ['like', `${tag}%`] })}&fields=${q(['name'])}&limit_page_length=0`)) ?? []).map((r) => r.name)
      // Ten at a time: more is queued, and answered before it is done.
      for (let start = 0; start < leads.length; start += 10) {
        const result = await admin.request('POST', '/api/v1/leads/bulk-delete/', { items: leads.slice(start, start + 10), delete_linked: true })
        if (result?.failed?.length) throw new Error(`leads not deleted: ${result.failed.map((f) => `${f.name} (${f.message})`).join(', ')}`)
      }
    } finally {
      await admin.close()
    }
  }

  await step(`set up: realtime is on and WhatsApp off; ${me} makes ${tag} A, B and eleven bulk leads, their own (API)`, async () => {
    // The shell's own first line says how many objects it imported; the answer is the last.
    const flags = backendShell('from django.conf import settings; print(settings.ENABLE_REALTIME, settings.ENABLE_WHATSAPP)').split('\n').pop()
    if (flags !== 'True False') throw new Error(`ENABLE_REALTIME, ENABLE_WHATSAPP read "${flags}", not "True False"; the group's steps did not run`)
    mine = await apiSession(BASE, userFor(user.key))
    from = await apiSession(BASE, sender)
    await removeOwn()
    forgets.push(addCleanup('the realtime-events test records', removeOwn))
    // B's own leads, made by B: assigning a lead to yourself notifies nobody, so B's bell moves
    // only for the steps below.
    const lead = (suffix) => mine.request('POST', '/api/v1/leads/', { first_name: `${tag} ${suffix}`, status: 'New', lead_owner: me })
    records.a = (await lead('A')).name
    records.b = (await lead('B')).name
    records.bulk = []
    for (let n = 0; n < 11; n++) records.bulk.push((await lead(`bulk ${String(n).padStart(2, '0')}`)).name)
    records.unreadBefore = await unreadCount()
    console.log(`        lead A ${records.a}, lead B ${records.b}, ${records.bulk.length} bulk leads; ${me} has ${records.unreadBefore} unread; A is ${senderName}`)
  })
  if (!records.bulk?.length) {
    await step('remove the test records', async () => {
      try {
        await runOwnCleanups(forgets)
      } finally {
        page.off('request', onRequest)
        page.off('response', onResponse)
        await cdp.detach().catch(() => {})
        await mine?.close()
        await from?.close()
      }
    })
    return
  }

  /** A mentions B in a comment on lead A; answers when the API has answered. */
  const mention = async (words) =>
    (
      await from.request('POST', `/api/v1/leads/${records.a}/comments/`, {
        content: `<p>${words} <span data-type="mention" data-id="${me}" data-label="${me}">@${me}</span></p>`,
      })
    ).name

  /** The mention reaches the bell without a reload: the count, then the panel's first entry. */
  const mentionArrives = async (words, screenshot) => {
    await page.goto(`${BASE}/leads/view`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector(ENTRY, { timeout: 15000 })
    const before = await unreadCount()
    await waitBadge(label(before))
    await waitOpenSocket()
    await sleep(500)
    const mark = await markPage()
    const comment = await mention(words)
    const sent = Date.now()
    await waitBadge(label(before + 1), ARRIVAL_LIMIT)
    const took = Date.now() - sent
    await page.click(ENTRY)
    await page.waitForSelector(`${PANEL} [data-testid="notification"]`, { visible: true, timeout: 5000 })
    const first = await page.$eval(`${PANEL} [data-testid="notification"]`, (el) => ({ doc: el.dataset.notificationDoc, type: el.dataset.type }))
    if (first.doc !== comment || first.type !== 'Mention') throw new Error(`the panel's first entry is ${JSON.stringify(first)}, not the mention ${comment}`)
    await notReloaded(mark)
    if (screenshot) {
      await sleep(400)
      await shot(page, screenshot)
    }
    await page.keyboard.press('Escape')
    await page.waitForFunction((sel) => !document.querySelector(sel), { timeout: 5000 }, PANEL)
    return took
  }

  try {
    await step('the socket opens against the real server: one /ws/realtime handshake answered 101 (address not printed)', async () => {
      await page.goto(`${BASE}/leads/view`, { waitUntil: 'domcontentloaded' })
      await waitOpenSocket()
      // A development build mounts the provider twice: the first socket closes once it opens.
      await sleep(1500)
      const open = openSockets()
      if (open.length !== 1) throw new Error(`${open.length} realtime sockets are open`)
    })

    await step(`(a) ${senderName} mentions ${me} on lead A: the sidebar count rises and the panel lists it, without a reload, within ${ARRIVAL_LIMIT} ms`, async () => {
      const took = await mentionArrives(`${tag} first mention`, 'realtime-bell')
      console.log(`        shown ${took} ms after the API answered`)
    })

    await step(`(b) lead A open on Comments: ${senderName}'s comment shows without a reload, within ${ARRIVAL_LIMIT} ms`, async () => {
      await openRecord(records.a, 'comments')
      const mark = await markPage()
      const words = `${tag} comment while open`
      const since = Date.now()
      await from.request('POST', `/api/v1/leads/${records.a}/comments/`, { content: `<p>${words}</p>` })
      const sent = Date.now()
      await bodyHas(words, ARRIVAL_LIMIT).catch(() => {
        throw new Error(`the comment is not shown ${ARRIVAL_LIMIT} ms after the API answered`)
      })
      const took = Date.now() - sent
      const frame = frameAfter(since, 'docinfo_update', (m) => m?.key === 'comments' && m?.doc?.reference_name === records.a)
      if (!frame) throw new Error('no docinfo_update for lead A reached the socket')
      const reads = requestsSince(since, (p) => p === `/api/v1/leads/${records.a}/activities/`)
      if (!reads.length) throw new Error('the timeline was not read again')
      await notReloaded(mark)
      console.log(`        shown ${took} ms after the API answered; timeline read ${reads.length} time(s)`)
      await sleep(400)
      await shot(page, 'realtime-comment-arrives')
    })

    await step(`(b) lead B open: a comment on lead A reaches nothing, and an event naming lead A on B's subscription makes no request (${QUIET} ms each)`, async () => {
      await openRecord(records.b, 'comments')
      await sleep(800)
      let since = Date.now()
      await from.request('POST', `/api/v1/leads/${records.a}/comments/`, { content: `<p>${tag} comment while B is open</p>` })
      await sleep(QUIET)
      if (frameAfter(since, 'docinfo_update')) throw new Error('a docinfo_update reached the socket while lead B was open')
      let made = requestsSince(since, (p) => p.startsWith('/api/v1/leads/'))
      if (made.length) throw new Error(`requests made: ${made.map((r) => r.path).join(', ')}`)
      // The record check itself: an event on B's own subscription that names lead A.
      since = Date.now()
      await publish(
        'docinfo_update',
        { doc: { name: 'zz-rt', reference_doctype: 'CRM Lead', reference_name: records.a }, key: 'comments', action: 'add' },
        { doctype: 'CRM Lead', docname: records.b },
      )
      await waitFor(() => frameAfter(since, 'docinfo_update'), ARRIVAL_LIMIT, 'the event on lead B reaching the socket')
      await sleep(QUIET)
      made = requestsSince(since, (p) => p.startsWith('/api/v1/leads/'))
      if (made.length) throw new Error(`requests made: ${made.map((r) => r.path).join(', ')}`)
    })

    await step(`(c) ${senderName} assigns lead A through the API: backend_v2 publishes nothing for it (no Assignment comment), so the assignees stay as they were for ${QUIET} ms`, async () => {
      await openRecord(records.a, 'activity')
      const before = await assignees()
      records.assignSince = Date.now()
      await from.request('POST', `/api/v1/leads/${records.a}/assign/`, { assign_to: JSON.stringify([senderName]) })
      await sleep(QUIET)
      if (frameAfter(records.assignSince, 'docinfo_update')) throw new Error('a docinfo_update arrived: the backend now publishes assignments, update this step')
      const after = await assignees()
      if (after.includes(senderName)) throw new Error(`the assignees already show ${senderName}`)
      console.log(`        assignees shown: ${before.join(', ') || '(one, by name)'}`)
    })

    await step(`(c) the assignments event the backend's key table names, from the shell: the assignees show ${senderName} without a reload, within ${ARRIVAL_LIMIT} ms of the event`, async () => {
      const mark = await markPage()
      const since = Date.now()
      await publish(
        'docinfo_update',
        { doc: { name: 'zz-rt-assign', reference_doctype: 'CRM Lead', reference_name: records.a }, key: 'assignments', action: 'add' },
        { doctype: 'CRM Lead', docname: records.a },
      )
      const arrived = await waitFor(() => frameAfter(since, 'docinfo_update', (m) => m?.key === 'assignments'), ARRIVAL_LIMIT, 'the event reaching the socket')
      await page
        .waitForFunction((who) => Boolean(document.querySelector(`[data-testid="assign-to"] [data-name="${who}"]`)), { timeout: ARRIVAL_LIMIT }, senderName)
        .catch(async () => {
          throw new Error(`the assignees read ${JSON.stringify(await assignees())} after ${ARRIVAL_LIMIT} ms`)
        })
      const took = Date.now() - arrived.at
      await notReloaded(mark)
      console.log(`        shown ${took} ms after the event reached the socket; assignees ${(await assignees()).join(', ')}`)
      await sleep(400)
      await shot(page, 'realtime-assignment-arrives')
    })

    await step(`(d) lead A open on Attachments: a file ${senderName} attaches through the API is listed without a reload, within ${ARRIVAL_LIMIT} ms`, async () => {
      await openRecord(records.a, 'attachments')
      const mark = await markPage()
      const since = Date.now()
      const form = new FormData()
      form.append('file', new Blob([`${tag} attachment`], { type: 'text/plain' }), fileName)
      form.append('docname', records.a)
      form.append('is_private', '1')
      await from.upload('/api/v1/leads/upload/', form)
      const sent = Date.now()
      await page
        .waitForFunction((n) => [...document.querySelectorAll('[data-testid="attachment-name"]')].some((el) => el.innerText.trim() === n), { timeout: ARRIVAL_LIMIT }, fileName)
        .catch(() => {
          throw new Error(`the file is not listed ${ARRIVAL_LIMIT} ms after the API answered`)
        })
      const took = Date.now() - sent
      if (!frameAfter(since, 'docinfo_update', (m) => m?.key === 'attachments')) throw new Error('no attachments event reached the socket')
      await notReloaded(mark)
      console.log(`        listed ${took} ms after the API answered`)
    })

    await step(`(e) WhatsApp's "enabled" answer replaced in the browser: a whatsapp_message for lead A from the shell reads its conversation again within ${ARRIVAL_LIMIT} ms; one for lead B does not (${QUIET} ms); the replacement is then switched off`, async () => {
      const fetcher = await page.createCDPSession()
      await fetcher.send('Fetch.enable', { patterns: [{ urlPattern: '*/api/v1/whatsapp/enabled/*', requestStage: 'Request' }] })
      fetcher.on('Fetch.requestPaused', ({ requestId }) => {
        fetcher
          .send('Fetch.fulfillRequest', {
            requestId,
            responseCode: 200,
            responseHeaders: [{ name: 'Content-Type', value: 'application/json' }],
            body: Buffer.from(JSON.stringify({ message: true })).toString('base64'),
          })
          .catch(() => {})
      })
      const conversation = `/api/v1/leads/${records.a}/whatsapp-messages/`
      try {
        await openRecord(records.a, 'whatsapp')
        await waitFor(() => requests.some((r) => r.path === conversation), 10000, 'the conversation being read')
        await sleep(800)
        let since = Date.now()
        await publish('whatsapp_message', { reference_doctype: 'CRM Lead', reference_name: records.a })
        const arrived = await waitFor(() => frameAfter(since, 'whatsapp_message'), ARRIVAL_LIMIT, 'the event reaching the socket')
        const read = await waitFor(() => requestsSince(since, (p) => p === conversation)[0], ARRIVAL_LIMIT, 'the conversation being read again')
        console.log(`        read again ${read.at - arrived.at} ms after the event reached the socket`)
        since = Date.now()
        await publish('whatsapp_message', { reference_doctype: 'CRM Lead', reference_name: records.b })
        await waitFor(() => frameAfter(since, 'whatsapp_message'), ARRIVAL_LIMIT, 'the event for lead B reaching the socket')
        await sleep(QUIET)
        const made = requestsSince(since, (p) => p.includes('whatsapp'))
        if (made.length) throw new Error(`requests made: ${made.map((r) => r.path).join(', ')}`)
      } finally {
        await fetcher.send('Fetch.disable').catch(() => {})
        await fetcher.detach().catch(() => {})
      }
      // The page still believes WhatsApp is on until it loads again.
      await page.goto(`${BASE}/leads/${records.a}`, { waitUntil: 'domcontentloaded' })
      await page.waitForSelector('[data-tab="activity"]', { timeout: 20000 })
      await sleep(800)
      if (await page.$('[data-tab="whatsapp"]')) throw new Error('the WhatsApp tab is still shown after the replacement was switched off')
    })

    await step('(f) eleven leads deleted together are queued: the progress and the outcome show, the rows are gone and the list is right', async () => {
      const list = `/leads/view/list?filters=${q([{ fieldname: 'lead_name', operator: 'like', value: `${tag} bulk` }])}`
      await page.goto(`${BASE}${list}`, { waitUntil: 'domcontentloaded' })
      await page.waitForFunction(
        (n) => document.querySelectorAll('table tbody tr button[role="checkbox"]').length === n && !document.body.innerText.includes('Loading…'),
        { timeout: 20000 },
        records.bulk.length,
      )
      await page.click(`button[aria-label="Select ${records.bulk[0]}"]`)
      await clickText('[data-testid="selection-banner"] button', 'Select all')
      await page.waitForFunction(
        (want) => document.querySelector('[data-testid="selection-count"]')?.innerText.trim() === want,
        { timeout: 5000 },
        `${records.bulk.length} rows selected`,
      )
      await page.click('button[aria-label="Bulk actions"]')
      await page.waitForSelector('[data-testid="bulk-actions-menu"]', { timeout: 5000 })
      await clickText('[data-testid="bulk-actions-menu"] [role="menuitem"]', 'Delete')
      await page.waitForSelector('[data-testid="bulk-delete-dialog"]', { timeout: 5000 })
      await clickText('[data-testid="bulk-delete-dialog"] button', `Delete ${records.bulk.length} items`)
      await page.waitForSelector('[data-testid="bulk-delete-confirm"]', { timeout: 5000 })
      // Every toast's text as it is drawn: the progress toast is replaced as the worker goes.
      await page.evaluate(() => {
        window.__zzRtToasts = []
        const seen = () =>
          document.querySelectorAll('[data-sonner-toast]').forEach((t) => {
            const text = t.innerText.trim().replace(/\s+/g, ' ')
            if (text && !window.__zzRtToasts.includes(text)) window.__zzRtToasts.push(text)
          })
        window.__zzRtObserver = new MutationObserver(seen)
        window.__zzRtObserver.observe(document.body, { childList: true, subtree: true, characterData: true })
      })
      const since = Date.now()
      const answer = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes('/api/v1/leads/bulk-delete/'), { timeout: 20000 })
      await clickText('[data-testid="bulk-delete-confirm"] button', 'Delete')
      const body = (await (await answer).json()).message
      if (body !== 'success') throw new Error(`answered ${JSON.stringify(body)}, not queued`)
      await page
        .waitForFunction(() => [...document.querySelectorAll('[data-sonner-toast]')].some((t) => t.innerText.includes('Deleted all documents successfully')), { timeout: 60000 })
        .catch(() => {
          throw new Error('no outcome toast within 60 s')
        })
      await page.waitForFunction(() => document.querySelector('[data-testid="list-empty"]'), { timeout: 20000 })
      const toasts = await page.evaluate(() => {
        window.__zzRtObserver?.disconnect()
        return window.__zzRtToasts
      })
      const progress = ws.frames.filter((f) => f.at >= since && f.event === 'progress')
      if (progress.length !== records.bulk.length) throw new Error(`${progress.length} progress events reached the socket, not ${records.bulk.length}`)
      if (!toasts.some((t) => /^Deleting CRM Lead \d+ \/ 11/.test(t))) throw new Error(`no progress toast was drawn (toasts: ${toasts.join(' | ')})`)
      const left = ((await mine.request('GET', `/api/v1/leads/?filters=${q({ name: ['in', records.bulk] })}&fields=${q(['name'])}&limit_page_length=0`)) ?? []).length
      if (left) throw new Error(`${left} of the leads are still there`)
      await sleep(300)
      await shot(page, 'realtime-bulk-delete')
      console.log(`        ${progress.length} progress events; toasts drawn: ${toasts.filter((t) => t.startsWith('Deleting')).length} progress, then "${toasts.at(-1)}"`)
    })

    await step('(g) signing out closes the socket: an event for this user after it reaches this tab on no socket, and the login page opens none; signing in again opens a new one', async () => {
      const before = liveSocket()
      if (!before) throw new Error('no socket is open before signing out')
      await signOutThroughMenu(page)
      ctx.signedIn = false
      await page.waitForFunction(() => location.pathname === '/login', { timeout: 10000 })
      await waitFor(() => ws.gone.has(before), 5000, 'the socket closing')
      const since = Date.now()
      await publish('crm_notification', {}, { to: me })
      await sleep(QUIET)
      if (ws.frames.some((f) => f.at >= since)) throw new Error('a frame reached the tab after signing out')
      if (openSockets().length) throw new Error('a socket is open on the login page')
      await page.waitForSelector('input[name="username"]', { timeout: 10000 })
      await page.type('input[name="username"]', user.username)
      await page.type('input[name="password"]', user.password)
      await Promise.all([
        page.click('button[type="submit"]'),
        page.waitForFunction(() => location.pathname !== '/login' && document.querySelector('aside'), { timeout: 30000 }),
      ])
      ctx.signedIn = true
      const after = await waitOpenSocket()
      if (after === before) throw new Error('the socket from before signing out is reported open')
    })

    await step(`(g) after signing in again, (a) still works: a new mention shows within ${ARRIVAL_LIMIT} ms`, async () => {
      const took = await mentionArrives(`${tag} mention after signing in again`)
      console.log(`        shown ${took} ms after the API answered`)
    })

    await step(`(h) the access token expires on an open socket: an event is still delivered on the same socket, with no reconnect, as the code expects (the server checks the token at the handshake only)`, async () => {
      await page.goto(`${BASE}/leads/view`, { waitUntil: 'domcontentloaded' })
      await page.waitForSelector(ENTRY, { timeout: 15000 })
      const socket = await waitOpenSocket()
      // The page's own first reads done, so the token expires under the event alone.
      await page.waitForFunction(() => !document.body.innerText.includes('Loading…'), { timeout: 20000 })
      await sleep(1500)
      const sockets = ws.ids.size
      // As the `auth` group does: the stored token's `exp` set a minute in the past.
      await page.evaluate(() => {
        const key = 'crm:access_token'
        const [header, payload, signature] = localStorage.getItem(key).split('.')
        const decode = (part) => JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/')))
        const encode = (value) => btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
        const claims = decode(payload)
        claims.exp = Math.floor(Date.now() / 1000) - 60
        localStorage.setItem(key, `${header}.${encode(claims)}.${signature}`)
      })
      const since = Date.now()
      await publish('crm_notification', {}, { to: me })
      const frame = await waitFor(() => frameAfter(since, 'crm_notification'), ARRIVAL_LIMIT, 'the event reaching the socket')
      if (frame.socket !== socket) throw new Error('the event came on another socket')
      if (ws.ids.size !== sockets) throw new Error('a new socket was opened')
      // The bell reads its list again, answered once the expired token is refreshed (by this
      // read or by another request of the page's that went first).
      await waitFor(
        () => responses.some((r) => r.at >= since && r.path === '/api/v1/notifications/inbox/' && r.status === 200),
        10000,
        'the bell reading its list again',
      )
      await sleep(1000)
      if (ws.ids.size !== sockets || liveSocket() !== socket) throw new Error('the socket was replaced')
      console.log(`        delivered ${frame.at - since} ms after the publish began, on the socket opened before the token expired`)
    }, { expect: [{ status: 401, path: '/api/v1/notifications/inbox/' }, { status: 401, path: '/api/v1/leads/list-view/' }] })
  } finally {
    await step(`remove the test records; ${me}'s unread notifications are as they were`, async () => {
      try {
        await runOwnCleanups(forgets)
        // A session of its own: the one from the set-up may have outlived its access token.
        const fresh = await apiSession(BASE, userFor(user.key))
        const after = ((await fresh.request('GET', '/api/v1/notifications/inbox/').finally(() => fresh.close())) ?? []).filter((n) => !n.read).length
        if (after !== records.unreadBefore) throw new Error(`${me} has ${after} unread, not ${records.unreadBefore}`)
      } finally {
        page.off('request', onRequest)
        page.off('response', onResponse)
        await cdp.detach().catch(() => {})
        await mine?.close()
        await from?.close()
      }
    })
  }
}
