/**
 * The Exotel call panel, per user (`react/realtime-2`): `ExotelCallUI.vue` and `TaskPanel.vue`,
 * set up as `CallUI.vue` does for an enabled Exotel.
 *
 * No request may reach Exotel or Twilio, so the providers stay off (asserted first; if either is
 * on, or realtime is off, that is a failed step and nothing else runs) and the browser's own
 * requests to `telephony/integrations/` are answered inside the browser with Exotel enabled (CDP
 * `Fetch`, switched off at the end). The `exotel_call` events are published from backend_v2's shell through
 * `core.realtime`, with the payloads `integrations/exotel.py` publishes as Exotel sends them,
 * and the call log the note and task go to is made through `integrations.calls.record_call`,
 * which writes only the row. Made-up call ids start `ZZverify`.
 *
 * Steps: with the backend's own answer (Exotel off) this user's incoming call opens nothing;
 * with Exotel answered on, another user's incoming call opens nothing; this user's opens the
 * panel (Incoming call, the number, then the `ZZ verify` contact's name); ringing → in progress
 * (the timer moves) → ended (the duration, the X), with another call's event meanwhile changing
 * nothing; minimise to the pill and restore; a note and a task saved with one Save (two
 * requests, both linked to the call log), edited and saved with Update (still one of each); X
 * closes and the next call starts with an empty note; the unanswered variant; with an ended call
 * minimised to the pill, a new incoming call for this user shows the popup with its number. No
 * socket address is printed: it carries the access token.
 */
import { addCleanup, runOwnCleanups } from '../cleanup.mjs'
import { bootDates, instantIn } from '../dates-data.mjs'
import { backendShell, backendShellAsync } from '../backend-shell.mjs'
import { CALL_PREFIX } from '../pages-data.mjs'
import { apiSession } from '../leads-data.mjs'
import { FLAGS, PUBLISH, RECORD_CALL, answerTelephony, sleep, waitFor, watchRealtimeSocket, wrongFlags } from '../calls-data.mjs'

export const name = 'realtime-call-panel'
export const signedIn = true

/** In the note's text, so a run's leftovers can be found (`cleanup.mjs`). */
export const CALL_PANEL_PREFIX = 'ZZ verify CP'
/** The other user whose call this user must not see. */
const OTHER = { administrator: 'grace@example.com', 'sales-manager': 'Administrator', 'sales-user': 'Administrator' }
const NUMBER_SUFFIX = { administrator: '30', 'sales-manager': '31', 'sales-user': '32' }
/** How long an event may take to show, from the moment the shell has published it. */
const ARRIVAL_LIMIT = 5000
/** How long to watch for something that must not happen. */
const QUIET = 3000

/** The group's own leftovers: its call logs (and what they link), its contact, its notes. */
const REMOVE_OWN = `
import os
from activities.models import CRMCallLog, CRMTask, FCRMNote
from contacts.models import Contact, DynamicLink
from notifications.models import CRMNotification
from activities.models import ToDo
calls = [str(n) for n in CRMCallLog.objects.filter(name__startswith=os.environ["CP_SID_PREFIX"]).values_list("name", flat=True)]
links = DynamicLink.objects.filter(parenttype="CRM Call Log", parent__in=calls)
tasks = [l.link_name for l in links if l.link_doctype == "CRM Task"]
notes = [l.link_name for l in links if l.link_doctype == "FCRM Note"]
tasks += [str(n) for n in CRMTask.objects.filter(title__startswith=os.environ["CP_PREFIX"]).values_list("name", flat=True)]
CRMNotification.objects.filter(notification_type_doctype="CRM Task", notification_type_doc__in=tasks).delete()
ToDo.objects.filter(reference_type="CRM Task", reference_name__in=tasks).delete()
CRMTask.objects.filter(name__in=tasks).delete()
FCRMNote.objects.filter(name__in=notes).delete()
FCRMNote.objects.filter(content__contains=os.environ["CP_PREFIX"]).delete()
links.delete()
CRMCallLog.objects.filter(name__in=calls).delete()
Contact.objects.filter(first_name=os.environ["CP_PREFIX"], last_name=os.environ["CP_USER"]).delete()
print(len(calls))
`

export async function run(ctx) {
  const { page, BASE, step, shot, user, userFor } = ctx
  const me = user.key === 'administrator' ? 'Administrator' : user.username
  const other = OTHER[user.key]
  const number = `${CALL_PREFIX}${NUMBER_SUFFIX[user.key]}`
  const sidPrefix = `ZZverify-CP-${user.key}-`
  const sid = { main: `${sidPrefix}1`, missed: `${sidPrefix}2`, ended: `${sidPrefix}3`, next: `${sidPrefix}4`, other: `${sidPrefix}other`, elsewhere: `${sidPrefix}elsewhere` }
  /** The caller of the call that arrives while an ended one is minimised. */
  const nextNumber = `${number}9`
  const contactName = `${CALL_PANEL_PREFIX} ${user.key}`
  const noteText = `${CALL_PANEL_PREFIX} note ${user.key}`
  const taskTitle = `${CALL_PANEL_PREFIX} task ${user.key}`

  // ---------------------------------------------------------------- the socket, through CDP
  // Which sockets are the app's (`/ws/realtime`), by request id; their URLs are never kept.
  const socket = await watchRealtimeSocket(page)
  const ws = { frames: socket.frames }
  const liveSocket = socket.liveSocket

  // Requests the page makes, by path.
  const requests = []
  const onRequest = (request) => {
    const url = new URL(request.url())
    if (url.pathname.startsWith('/api/')) requests.push({ at: Date.now(), method: request.method(), path: url.pathname })
  }
  page.on('request', onRequest)
  const responses = []
  const onResponse = (response) => {
    const url = new URL(response.url())
    if (url.pathname.startsWith('/api/')) responses.push({ at: Date.now(), method: response.request().method(), path: url.pathname, status: response.status() })
  }
  page.on('response', onResponse)

  // ---------------------------------------------------------------- the answers in the browser
  // `telephony/integrations/` answers Exotel on once `telephony.exotel` is set; the call route is
  // answered with a refusal whatever happens, and counted: nothing here may place a call.
  const telephony = await answerTelephony(page)

  const publish = (message) =>
    backendShellAsync(PUBLISH, { CP_MESSAGE: JSON.stringify(message) }).then((out) => {
      if (!out.endsWith('published')) throw new Error(`core.realtime answered "${out}" for exotel_call`)
    })
  /** Publishes and waits for the frame to reach this tab's socket; answers when it did. */
  const deliver = async (message) => {
    const since = Date.now()
    await publish(message)
    const frame = await waitFor(
      () => ws.frames.find((f) => f.at >= since && f.event === 'exotel_call' && f.message?.CallSid === message.CallSid),
      ARRIVAL_LIMIT,
      `the exotel_call event for ${message.CallSid} reaching the socket`,
    )
    return frame.at
  }

  // ---------------------------------------------------------------- the events
  const incoming = (callSid, agent = me, from = number) => ({
    CallSid: callSid,
    EventType: 'Dial',
    Direction: 'incoming',
    Status: 'busy',
    CallFrom: from,
    From: from,
    AgentEmail: agent,
  })
  const ringing = (callSid) => ({
    CallSid: callSid,
    EventType: 'answered',
    Direction: 'outbound-api',
    Status: 'in-progress',
    'Legs[0][Status]': 'in-progress',
    'Legs[1][Status]': '',
    To: number,
  })
  const inProgress = (callSid) => ({ ...ringing(callSid), 'Legs[1][Status]': 'in-progress' })
  const completed = (callSid, seconds) => ({
    CallSid: callSid,
    EventType: 'terminal',
    Direction: 'outbound-api',
    Status: 'completed',
    'Legs[0][OnCallDuration]': String(seconds),
    To: number,
  })
  const missed = (callSid, from = number) => ({
    CallSid: callSid,
    Direction: 'incoming',
    CallType: 'incomplete',
    DialCallStatus: 'no-answer',
    CallFrom: from,
    AgentEmail: me,
  })

  // ---------------------------------------------------------------- page helpers
  const POPUP = '[data-testid="call-popup"]'
  const PILL = '[data-testid="call-pill"]'
  const panelText = (selector = POPUP) => page.$eval(selector, (el) => el.innerText.replace(/\s+/g, ' ').trim()).catch(() => '')
  const status = () => page.$eval(`${POPUP} [data-testid="call-status"]`, (el) => el.innerText.replace(/\s+/g, ' ').trim()).catch(() => '')
  const waitStatus = (want, timeout = ARRIVAL_LIMIT) =>
    waitFor(async () => (await status()).startsWith(want), timeout, `the panel reading "${want}"`).catch(async () => {
      throw new Error(`the panel reads "${await status()}", not "${want}", ${timeout} ms after the event reached the socket`)
    })
  const openApp = async (route = '/leads/view') => {
    const since = Date.now()
    await page.goto(`${BASE}${route}`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('aside', { timeout: 20000 })
    await waitFor(liveSocket, 15000, 'a /ws/realtime handshake answered 101')
    // A request: one answered inside the browser may report no response to the page.
    await waitFor(
      () => requests.find((r) => r.at >= since && r.path === '/api/v1/telephony/integrations/'),
      15000,
      'the integrations request',
    )
    return since
  }
  const nothingShown = async () => {
    await sleep(QUIET)
    if (await page.$(POPUP)) throw new Error(`the panel opened: "${await panelText()}"`)
    if (await page.$(PILL)) throw new Error('the pill is shown')
  }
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
  /** Types into the open pane's editor once it has loaded, and waits for the text to be there. */
  const typeInEditor = async (container, words) => {
    const editor = `${container} .ProseMirror`
    await page.waitForSelector(editor, { visible: true, timeout: 15000 })
    await page.click(editor)
    await page.keyboard.press('End')
    await page.keyboard.type(words, { delay: 20 })
    await page.waitForFunction((sel, w) => document.querySelector(sel)?.innerText.includes(w), { timeout: 5000 }, editor, words)
  }
  const saveButton = () => page.$eval('[data-testid="call-save"]', (el) => el.innerText.trim()).catch(() => '')
  const details = () => mine.request('GET', `/api/v1/call-logs/${encodeURIComponent(sid.main)}/details/`)

  // ---------------------------------------------------------------- set-up
  let mine = null
  let admin = null
  let contactId = null
  const forgets = []
  let ready = false
  const removeOwn = () =>
    backendShellAsync(REMOVE_OWN, { CP_SID_PREFIX: sidPrefix, CP_PREFIX: CALL_PANEL_PREFIX, CP_USER: user.key })

  const finish = async () => {
    await step('remove the call log, its note and task, and the contact; switch the answers in the browser off', async () => {
      try {
        await runOwnCleanups(forgets)
        const left = backendShell(
          `from activities.models import CRMCallLog; from contacts.models import Contact; print(CRMCallLog.objects.filter(name__startswith="${sidPrefix}").count() + Contact.objects.filter(first_name="${CALL_PANEL_PREFIX}", last_name="${user.key}").count())`,
        ).split('\n').pop()
        if (left !== '0') throw new Error(`${left} of the group's records are left`)
        if (telephony.calls.length) throw new Error(`the call route was asked ${telephony.calls.length} times`)
      } finally {
        page.off('request', onRequest)
        page.off('response', onResponse)
        await telephony.stop()
        await socket.detach()
        await mine?.close()
        await admin?.close()
      }
    })
  }

  // A provider on, or realtime off: a failed step, not a skip, so the run cannot end green with
  // nothing tested. Nothing is published and no request is made.
  const wrong = wrongFlags(backendShell(FLAGS).split('\n').pop())
  if (wrong) {
    await step('the provider switches: Exotel and Twilio off, realtime on', async () => {
      try {
        throw new Error(`${wrong}; the group's steps did not run (no step may run with a provider on)`)
      } finally {
        await telephony.stop()
        await socket.detach()
        page.off('request', onRequest)
        page.off('response', onResponse)
      }
    })
    return
  }

  await step(`set up: Exotel and Twilio off, realtime on; a contact "${contactName}" with ${number} (API) and a call log ${sid.main} from it (backend shell, record_call)`, async () => {
    mine = await apiSession(BASE, userFor(user.key))
    admin = await apiSession(BASE, userFor('administrator'))
    await removeOwn()
    forgets.push(addCleanup('the realtime-call-panel test records', removeOwn))
    contactId = (await admin.request('POST', '/api/v1/contacts/', {
      first_name: CALL_PANEL_PREFIX,
      last_name: user.key,
      phone_nos: [{ phone: number, is_primary_mobile_no: 1 }],
    })).name
    const made = (await backendShellAsync(RECORD_CALL, { CP_SID: sid.main, CP_NUMBER: number })).split('\n').pop()
    if (made !== sid.main) throw new Error(`record_call answered "${made}"`)
    const found = await mine.request('GET', `/api/v1/telephony/contact-by-number/?phone_number=${encodeURIComponent(number)}`)
    if (found?.full_name !== contactName) throw new Error(`the lookup of ${number} answers "${found?.full_name ?? JSON.stringify(found)}"`)
    ready = true
  })
  if (!ready) {
    await finish()
    return
  }

  await step(`with the backend's own answer (Exotel off, received before the event is published), this user's incoming call opens nothing (watched ${QUIET} ms after the event reached the socket)`, async () => {
    const since = await openApp()
    const answer = await waitFor(() => responses.find((r) => r.at >= since && r.path === '/api/v1/telephony/integrations/'), 5000, "the backend's integrations answer")
    if (answer.status !== 200) throw new Error(`the integrations answer is ${answer.status}`)
    // The answer's body has arrived, not only its status line.
    await waitFor(
      () => page.evaluate(() => performance.getEntriesByType('resource').some((e) => e.name.includes('/api/v1/telephony/integrations/') && e.responseEnd > 0)),
      5000,
      'the integrations answer reaching the page',
    )
    await deliver(incoming(sid.elsewhere))
    await nothingShown()
  })

  await step(`with Exotel answered on in the browser (the contact's Make Call shown first, so the page has drawn with the answer): another user's (${other}) incoming call opens nothing (watched ${QUIET} ms)`, async () => {
    telephony.exotel = true
    await openApp(`/contacts/${encodeURIComponent(contactId)}`)
    await page.waitForSelector('[data-testid="contact-make-call"]', { visible: true, timeout: 10000 })
    await deliver(incoming(sid.other, other))
    await nothingShown()
  })

  await step(`this user's incoming call opens the panel within ${ARRIVAL_LIMIT} ms: "Incoming call", the number, then the contact's name; no X`, async () => {
    const arrived = await deliver(incoming(sid.main))
    await page.waitForSelector(POPUP, { visible: true, timeout: ARRIVAL_LIMIT })
    const took = Date.now() - arrived
    await waitStatus('Incoming call')
    await page.waitForFunction(
      (sel, n) => document.querySelector(sel)?.innerText.includes(n),
      { timeout: 10000 },
      POPUP,
      contactName,
    )
    const shown = await panelText()
    if (!shown.includes(number)) throw new Error(`the number is not shown: "${shown}"`)
    if (await page.$('[data-testid="call-close"]')) throw new Error('the X is shown while the call rings')
    await shot(page, 'call-panel-incoming')
    console.log(`        shown ${took} ms after the event reached the socket: "${shown}"`)
  })

  await step(`ringing → in progress (the timer moves) → another call's end changes nothing (watched ${QUIET} ms) → ended: the duration 00:42 and the X`, async () => {
    await deliver(ringing(sid.main))
    await waitStatus('Ringing...')
    await deliver(inProgress(sid.main))
    await page.waitForSelector(`${POPUP} [data-testid="call-timer"]`, { timeout: ARRIVAL_LIMIT })
    const first = await page.$eval(`${POPUP} [data-testid="call-timer"]`, (el) => el.innerText.trim())
    await sleep(2200)
    const second = await page.$eval(`${POPUP} [data-testid="call-timer"]`, (el) => el.innerText.trim())
    if (first === second) throw new Error(`the timer stayed at ${first}`)
    await shot(page, 'call-panel-in-progress')
    await deliver(completed(sid.other, 5))
    await sleep(QUIET)
    if (!(await page.$(`${POPUP} [data-testid="call-timer"]`))) throw new Error(`another call's end changed the panel: "${await status()}"`)
    await deliver(completed(sid.main, 42))
    await waitStatus('Call ended · 00:42')
    const red = await page.$eval(`${POPUP} [data-testid="call-status"]`, (el) => el.classList.contains('text-red-500') && el.classList.contains('call-blink'))
    if (!red) throw new Error('the ended status is not red and blinking')
    await page.waitForSelector('[data-testid="call-close"]', { timeout: 2000 })
    await shot(page, 'call-panel-ended')
    console.log(`        timer ${first} → ${second}`)
  })

  await step('Minimize shows the pill above the page (name · status); clicking it restores the popup where it was', async () => {
    const before = await page.$eval(POPUP, (el) => el.getBoundingClientRect().toJSON())
    await page.click('[data-testid="call-minimise"]')
    await page.waitForSelector(PILL, { visible: true, timeout: 3000 })
    if (await page.$(POPUP)) throw new Error('the popup is still shown')
    const pill = await panelText(PILL)
    if (pill !== `${contactName} · Call ended · 00:42`) throw new Error(`the pill reads "${pill}"`)
    await shot(page, 'call-panel-pill')
    await page.click(PILL)
    await page.waitForSelector(POPUP, { visible: true, timeout: 3000 })
    if (await page.$(PILL)) throw new Error('the pill is still shown')
    const after = await page.$eval(POPUP, (el) => el.getBoundingClientRect().toJSON())
    if (Math.round(after.x) !== Math.round(before.x) || Math.round(after.y) !== Math.round(before.y)) throw new Error('the popup came back somewhere else')
  })

  await step('dragging the header moves the popup with the pointer', async () => {
    const box = await page.$eval('[data-testid="call-popup-header"]', (el) => el.getBoundingClientRect().toJSON())
    const before = await page.$eval(POPUP, (el) => el.getBoundingClientRect().toJSON())
    // A point of the header that is not a button: the status, left of the buttons.
    const x = box.x + 20
    const y = box.y + box.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x - 120, y - 60, { steps: 6 })
    await page.mouse.up()
    const after = await page.$eval(POPUP, (el) => el.getBoundingClientRect().toJSON())
    if (Math.round(before.x - after.x) !== 120 || Math.round(before.y - after.y) !== 60) {
      throw new Error(`the popup moved by ${Math.round(before.x - after.x)}, ${Math.round(before.y - after.y)}`)
    }
  })

  await step('a note and a task (title, priority Medium, a due date; status Backlog as Vue starts it) saved with one Save: two requests, both linked to the call log (API)', async () => {
    await page.click('[data-testid="call-note-button"]')
    await page.waitForSelector('[data-testid="call-note"]', { timeout: 3000 })
    if (await saveButton()) throw new Error('Save is offered with nothing written')
    await typeInEditor('[data-testid="call-note"]', noteText)
    await page.click('[data-testid="call-task-button"]')
    await page.waitForSelector('[data-testid="call-task-title"]', { timeout: 3000 })
    await page.type('[data-testid="call-task-title"]', taskTitle)
    await page.waitForFunction((t) => document.querySelector('[data-testid="call-task-title"]')?.value === t, { timeout: 3000 }, taskTitle)
    const statusShown = await page.$eval('[data-testid="call-task-status"]', (el) => el.innerText.trim())
    const priorityShown = await page.$eval('[data-testid="call-task-priority"]', (el) => el.innerText.trim())
    if (statusShown !== 'Backlog' || priorityShown !== 'Low') throw new Error(`the task starts ${statusShown}, ${priorityShown}`)
    await page.click('[data-testid="call-task-priority"]')
    await page.waitForSelector('[role="menuitem"]', { timeout: 3000 })
    await clickText('[role="menuitem"]', 'Medium')
    await page.waitForFunction(() => document.querySelector('[data-testid="call-task-priority"]')?.innerText.trim() === 'Medium', { timeout: 3000 })
    await page.click('[data-testid="call-task-due"]')
    await page.keyboard.type('2027-01-15 10:30')
    await page.keyboard.press('Enter')
    if ((await saveButton()) !== 'Save') throw new Error(`the footer offers "${await saveButton()}"`)
    await shot(page, 'call-panel-note-task')
    const since = Date.now()
    await page.click('[data-testid="call-save"]')
    const note = `/api/v1/call-logs/${sid.main}/add-note/`
    const task = `/api/v1/call-logs/${sid.main}/add-task/`
    await waitFor(
      () => responses.filter((r) => r.at >= since && (r.path === note || r.path === task)).length === 2,
      10000,
      'both answers',
    )
    await waitFor(async () => !(await saveButton()), 3000, 'the Save button going away')
    const sent = requests.filter((r) => r.at >= since && r.path.startsWith('/api/v1/call-logs/'))
    if (sent.length !== 2) throw new Error(`requests: ${sent.map((r) => `${r.method} ${r.path}`).join(', ')}`)
    const failed = responses.filter((r) => r.at >= since && r.path.startsWith('/api/v1/call-logs/') && r.status !== 200)
    if (failed.length) throw new Error(`answers: ${failed.map((r) => `${r.status} ${r.path}`).join(', ')}`)
    const linked = await details()
    if (linked._notes?.length !== 1 || !String(linked._notes[0].content).includes(noteText)) throw new Error(`the call's notes: ${JSON.stringify(linked._notes?.map((n) => n.content))}`)
    if (linked._tasks?.length !== 1 || linked._tasks[0].title !== taskTitle) throw new Error(`the call's tasks: ${JSON.stringify(linked._tasks?.map((t) => t.title))}`)
    const saved = linked._tasks[0]
    if (saved.status !== 'Backlog' || saved.priority !== 'Medium' || !saved.due_date) throw new Error(`the task saved as ${saved.status}, ${saved.priority}, due ${saved.due_date}`)
    if (Date.parse(saved.due_date) !== instantIn((await bootDates(mine)).user, '2027-01-15 10:30')) throw new Error(`due stored as ${saved.due_date}`)
    console.log(`        note ${linked._notes[0].name}, task ${saved.name}, due ${saved.due_date}`)
  })

  await step('an edit offers Update, which changes the same note and task (still one of each, the new text saved)', async () => {
    const before = await details()
    await page.type('[data-testid="call-task-title"]', ' edited')
    await waitFor(async () => (await saveButton()) === 'Update', 3000, 'the Update button')
    await page.click('[data-testid="call-note-button"]')
    await typeInEditor('[data-testid="call-note"]', ' edited')
    const since = Date.now()
    await page.click('[data-testid="call-save"]')
    await waitFor(
      () => responses.filter((r) => r.at >= since && r.path.startsWith(`/api/v1/call-logs/${sid.main}/add-`)).length === 2,
      10000,
      'both answers',
    )
    await waitFor(async () => !(await saveButton()), 3000, 'the Update button going away')
    const after = await details()
    if (after._notes?.length !== 1 || after._tasks?.length !== 1) throw new Error(`${after._notes?.length} notes, ${after._tasks?.length} tasks`)
    if (after._notes[0].name !== before._notes[0].name || after._tasks[0].name !== before._tasks[0].name) throw new Error('a new note or task was made')
    if (after._tasks[0].title !== `${taskTitle} edited`) throw new Error(`the task reads "${after._tasks[0].title}"`)
    if (!String(after._notes[0].content).includes(`${noteText} edited`)) throw new Error(`the note reads "${after._notes[0].content}"`)
  })

  await step('the task\'s assignee: picking this user shows their name, light on the dark panel; Update saves it (API: assigned_to)', async () => {
    await page.click('[data-testid="call-task-button"]')
    await page.waitForSelector('[data-testid="call-task-assignee"]', { visible: true, timeout: 3000 })
    await page.click('[data-testid="call-task-assignee"]')
    const search = '[data-radix-popper-content-wrapper] input'
    await page.waitForSelector(search, { visible: true, timeout: 3000 })
    // The directory's full name for this user, as the picker draws it.
    const [, crmUsers] = await mine.request('GET', '/api/v1/users/directory/')
    const fullName = crmUsers.find((u) => (u.name || u.email) === me || u.email === me)?.full_name?.trim() || me
    await page.type(search, me.split('@')[0])
    const option = '[data-radix-popper-content-wrapper] ul li button'
    await waitFor(
      () => page.$$eval(option, (els, n) => els.some((el) => el.innerText.includes(n)), fullName),
      10000,
      `"${fullName}" among the results`,
    )
    await page.$$eval(option, (els, n) => els.find((el) => el.innerText.includes(n)).click(), fullName)
    await page.waitForFunction(() => !document.querySelector('[data-radix-popper-content-wrapper] input'), { timeout: 3000 })
    const shown = await page.$eval('[data-testid="call-task-assignee-name"]', (box) => {
      const luminance = (css) => {
        const [r, g, b] = css.match(/[\d.]+/g).slice(0, 3).map((v) => {
          const c = Number(v) / 255
          return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
        })
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
      }
      // The innermost element holding the name's text.
      const holder = [...box.querySelectorAll('*')].reverse().find((el) => el.childElementCount === 0 && el.textContent.trim().length > 1) ?? box
      const text = luminance(getComputedStyle(holder).color)
      const panel = luminance(getComputedStyle(document.querySelector('[data-testid="call-popup"]')).backgroundColor)
      return { name: holder.textContent.trim(), contrast: (Math.max(text, panel) + 0.05) / (Math.min(text, panel) + 0.05), lighter: text > panel }
    })
    if (shown.name !== fullName) throw new Error(`the picked assignee reads "${shown.name}", not "${fullName}"`)
    if (!shown.lighter || shown.contrast < 4.5) throw new Error(`the name "${shown.name}" is not light on the panel (contrast ${shown.contrast.toFixed(2)})`)
    await shot(page, 'call-panel-task-assignee')
    if ((await saveButton()) !== 'Update') throw new Error(`the footer offers "${await saveButton()}"`)
    const since = Date.now()
    await page.click('[data-testid="call-save"]')
    await waitFor(() => responses.some((r) => r.at >= since && r.path === `/api/v1/call-logs/${sid.main}/add-task/`), 10000, 'the task\'s answer')
    const saved = (await details())._tasks
    if (saved?.length !== 1 || saved[0].assigned_to !== me) throw new Error(`the task's assigned_to is ${JSON.stringify(saved?.map((t) => t.assigned_to))}`)
    console.log(`        "${shown.name}", contrast ${shown.contrast.toFixed(1)}:1`)
  })

  await step('X closes the panel; the next call for this user opens with an empty note and no Save', async () => {
    await page.click('[data-testid="call-close"]')
    await waitFor(async () => !(await page.$(POPUP)) && !(await page.$(PILL)), 3000, 'the panel closing')
    await deliver(incoming(sid.missed))
    await page.waitForSelector(POPUP, { visible: true, timeout: ARRIVAL_LIMIT })
    await waitStatus('Incoming call')
    await page.click('[data-testid="call-note-button"]')
    await page.waitForSelector('[data-testid="call-note"] .ProseMirror', { visible: true, timeout: 15000 })
    const left = await page.$eval('[data-testid="call-note"] .ProseMirror', (el) => el.innerText.trim())
    if (left) throw new Error(`the note still reads "${left}"`)
    if (await saveButton()) throw new Error(`the footer offers "${await saveButton()}"`)
    await page.click('[data-testid="call-task-button"]')
    const title = await page.$eval('[data-testid="call-task-title"]', (el) => el.value)
    if (title) throw new Error(`the task title still reads "${title}"`)
    await page.click('[data-testid="call-task-button"]')
  })

  await step('the unanswered variant: "No answer" in red with the X, which closes it', async () => {
    await deliver(missed(sid.missed))
    await waitStatus('No answer')
    const red = await page.$eval(`${POPUP} [data-testid="call-status"]`, (el) => el.classList.contains('text-red-500'))
    if (!red) throw new Error('"No answer" is not red')
    await page.click('[data-testid="call-close"]')
    await waitFor(async () => !(await page.$(POPUP)), 3000, 'the panel closing')
  })

  await step(`with an ended call minimised to the pill, a new incoming call for this user from ${nextNumber} shows the popup within ${ARRIVAL_LIMIT} ms: "Incoming call" with the new number, an empty note`, async () => {
    await deliver(incoming(sid.ended))
    await page.waitForSelector(POPUP, { visible: true, timeout: ARRIVAL_LIMIT })
    await deliver(missed(sid.ended))
    await waitStatus('No answer')
    await page.click('[data-testid="call-minimise"]')
    await page.waitForSelector(PILL, { visible: true, timeout: 3000 })
    const arrived = await deliver(incoming(sid.next, me, nextNumber))
    await page.waitForSelector(POPUP, { visible: true, timeout: ARRIVAL_LIMIT })
    const took = Date.now() - arrived
    await waitStatus('Incoming call')
    if (await page.$(PILL)) throw new Error('the pill is still shown')
    const shown = await panelText()
    if (!shown.includes(nextNumber)) throw new Error(`the new number is not shown: "${shown}"`)
    await page.click('[data-testid="call-note-button"]')
    await page.waitForSelector('[data-testid="call-note"] .ProseMirror', { visible: true, timeout: 15000 })
    const left = await page.$eval('[data-testid="call-note"] .ProseMirror', (el) => el.innerText.trim())
    if (left) throw new Error(`the note reads "${left}"`)
    await page.click('[data-testid="call-note-button"]')
    await shot(page, 'call-panel-incoming-over-pill')
    await deliver(missed(sid.next, nextNumber))
    await waitStatus('No answer')
    await page.click('[data-testid="call-close"]')
    await waitFor(async () => !(await page.$(POPUP)), 3000, 'the panel closing')
    console.log(`        shown ${took} ms after the event reached the socket: "${shown}"`)
  })

  await finish()
}
