/**
 * Placing a call, per user (`react/realtime-3`): `CallUI.vue` `makeCall`, `ExotelCallUI.vue`
 * `makeOutgoingCall`, and every button Vue offers a call from: the lead's and the deal's header
 * (`Lead.vue`, `Deal.vue` `triggerCall`), the contact's Make Call (`Contact.vue`), the kanban
 * card's "+" menu (`Leads.vue` `actions`), and the Activity tab's New menu and the Calls tab's
 * button (`ActivityHeader.vue`).
 *
 * No request may reach Exotel or Twilio, so the providers stay off (asserted first; if either is
 * on, or realtime is off, that is a failed step and nothing else runs). With the backend's own
 * answer (Exotel off) no call is offered anywhere. Then `telephony/integrations/` is answered
 * inside the browser with Exotel on, and the call route `telephony/exotel/calls/` is answered
 * inside the browser too, with a made-up `CallSid` (`ZZverify-CALL-…`) or with a refusal (CDP
 * `Fetch`, switched off at the end; UNIT7 decision 6): each button sends the right number, the
 * panel opens reading "Calling...", and the `exotel_call` events published from backend_v2's
 * shell for that `CallSid` move it. With Twilio also answered on and the default medium Twilio no
 * call is offered. The run's backend log is read at the end: no request to the call route reached
 * the backend at all.
 * Records are named `ZZ verify Calling …`; numbers start `+1555098`. No socket address is
 * printed: it carries the access token.
 */
import { addCleanup, runOwnCleanups } from '../cleanup.mjs'
import { backendShell, backendShellAsync } from '../backend-shell.mjs'
import { apiSession } from '../leads-data.mjs'
import {
  FLAGS,
  PUBLISH,
  answerTelephony,
  backendLogFiles,
  countLogLines,
  logOffsets,
  refusalBody,
  sleep,
  waitFor,
  watchRealtimeSocket,
  wrongFlags,
} from '../calls-data.mjs'

export const name = 'realtime-calling'
export const signedIn = true

export const CALLING_PREFIX = 'ZZ verify Calling'
const CALL_ROUTE = '/api/v1/telephony/exotel/calls/'
const USER_DIGIT = { administrator: '1', 'sales-manager': '2', 'sales-user': '3' }
/** How long the panel or a toast may take to show. */
const ARRIVAL_LIMIT = 5000
/** How long to watch for something that must not happen. */
const QUIET = 2500
/** A sentence `integrations/exotel.py` `make_a_call` refuses with. */
const REFUSAL = 'You do not have Exotel Number set in your Telephony Agent'

const query = (params) =>
  Object.entries(params)
    .map(([key, value]) => `${key}=${encodeURIComponent(JSON.stringify(value))}`)
    .join('&')

export async function run(ctx) {
  const { page, BASE, step, shot, user, userFor, mailLogs } = ctx
  const me = user.key === 'administrator' ? 'Administrator' : user.username
  const digit = USER_DIGIT[user.key]
  const leadMobile = `+1555098${digit}1`
  const contactMobile = `+1555098${digit}2`
  const org = `${CALLING_PREFIX} Org ${user.key}`
  let sidCount = 0
  const nextSid = () => `ZZverify-CALL-${user.key}-${Date.now()}-${++sidCount}`

  const socket = await watchRealtimeSocket(page)
  const telephony = await answerTelephony(page)
  const logFiles = backendLogFiles(mailLogs)
  const offsets = logFiles.length ? logOffsets(logFiles) : []

  const integrationsAnswers = []
  const onResponse = (response) => {
    if (new URL(response.url()).pathname === '/api/v1/telephony/integrations/') {
      integrationsAnswers.push({ at: Date.now(), response })
    }
  }
  page.on('response', onResponse)

  // ---------------------------------------------------------------- events from the shell
  const publish = (message) =>
    backendShellAsync(PUBLISH, { CP_MESSAGE: JSON.stringify(message) }).then((out) => {
      if (!out.endsWith('published')) throw new Error(`core.realtime answered "${out}" for exotel_call`)
    })
  const deliver = async (message) => {
    const since = Date.now()
    await publish(message)
    await waitFor(
      () => socket.frames.find((f) => f.at >= since && f.event === 'exotel_call' && f.message?.CallSid === message.CallSid),
      ARRIVAL_LIMIT,
      `the exotel_call event for ${message.CallSid} reaching the socket`,
    )
  }
  const ringing = (callSid, to) => ({
    CallSid: callSid,
    EventType: 'answered',
    Direction: 'outbound-api',
    Status: 'in-progress',
    'Legs[0][Status]': 'in-progress',
    'Legs[1][Status]': '',
    To: to,
  })
  const inProgress = (callSid, to) => ({ ...ringing(callSid, to), 'Legs[1][Status]': 'in-progress' })
  const completed = (callSid, to, seconds) => ({
    CallSid: callSid,
    EventType: 'terminal',
    Direction: 'outbound-api',
    Status: 'completed',
    'Legs[0][OnCallDuration]': String(seconds),
    To: to,
  })

  // ---------------------------------------------------------------- page helpers
  const POPUP = '[data-testid="call-popup"]'
  const PILL = '[data-testid="call-pill"]'
  const MENU_ITEM = '[role="menuitem"]'
  const panelText = () => page.$eval(POPUP, (el) => el.innerText.replace(/\s+/g, ' ').trim()).catch(() => '')
  const status = () => page.$eval(`${POPUP} [data-testid="call-status"]`, (el) => el.innerText.replace(/\s+/g, ' ').trim()).catch(() => '')
  const waitStatus = (want, timeout = ARRIVAL_LIMIT) =>
    waitFor(async () => (await status()).startsWith(want), timeout, `the panel reading "${want}"`).catch(async () => {
      throw new Error(`the panel reads "${await status()}", not "${want}", after ${timeout} ms`)
    })
  const open = async (route, ready) => {
    const since = Date.now()
    await page.goto(`${BASE}${route}`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('aside', { timeout: 20000 })
    await page.waitForSelector(ready, { visible: true, timeout: 20000 })
    // The integrations read is made once per page load; the buttons follow its answer.
    await waitFor(() => integrationsAnswers.find((a) => a.at >= since), 15000, 'the integrations answer')
    await sleep(500)
  }
  const openRecord = (kind, record) => open(`/${kind}/${record}`, '[data-testid="record-title"]')
  const openTab = async (kind, record, tab) => {
    await openRecord(kind, record)
    await page.click(`[data-tab="${tab}"]`)
    await page.waitForFunction(
      (t) => document.querySelector(`[data-tab="${t}"]`)?.getAttribute('aria-selected') === 'true' && !document.body.innerText.includes('Loading...'),
      { timeout: 20000 },
      tab,
    )
    await sleep(300)
  }
  const menuLabels = async () => {
    await page.waitForSelector('[role="menu"]', { visible: true, timeout: 5000 })
    return page.$$eval(MENU_ITEM, (els) => els.map((el) => el.innerText.trim()))
  }
  const closeMenu = async () => {
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => !document.querySelector('[role="menu"]'), { timeout: 3000 })
  }
  const clickMenuItem = (label) =>
    page.evaluate(
      (sel, text) => {
        const item = [...document.querySelectorAll(sel)].find((el) => el.innerText.trim() === text)
        if (!item) throw new Error(`no menu item reading "${text}"`)
        item.click()
      },
      MENU_ITEM,
      label,
    )
  const openKanbanMenu = async (lead) => {
    await open('/leads/view/kanban', `[data-kanban-card="${lead}"]`)
    const button = `[data-kanban-card="${lead}"] button[aria-label="Add activity"]`
    await page.$eval(`[data-kanban-card="${lead}"]`, (el) => el.scrollIntoView({ block: 'center' }))
    await page.click(button)
  }
  const toasts = () => page.$$eval('[data-sonner-toast]', (els) => els.map((el) => el.innerText.replace(/\s+/g, ' ').trim()))
  const waitToast = (text) =>
    waitFor(async () => (await toasts()).some((t) => t.includes(text)), ARRIVAL_LIMIT, `a toast reading "${text}"`)
  const dismissToasts = () =>
    page.evaluate(() => document.querySelectorAll('[data-sonner-toast] button[aria-label="Close toast"]').forEach((b) => b.click()))
  const noPanel = async () => {
    if (await page.$(POPUP)) throw new Error(`the panel opened: "${await panelText()}"`)
    if (await page.$(PILL)) throw new Error('the pill is shown')
  }

  /**
   * Clicks `trigger`, which must place one call to `number`: the request's body, then the panel
   * reading "Calling..." with the number. Answers the made-up `CallSid`.
   */
  const place = async (trigger, number) => {
    const sid = nextSid()
    telephony.callAnswer = () => ({ status: 200, body: { message: { Sid: sid, CallSid: sid, Status: 'in-progress', To: number } } })
    const before = telephony.calls.length
    await trigger()
    await waitFor(() => telephony.calls.length > before, ARRIVAL_LIMIT, 'the call request')
    await sleep(300)
    const sent = telephony.calls.slice(before)
    if (sent.length !== 1) throw new Error(`${sent.length} call requests were sent`)
    if (sent[0].method !== 'POST' || sent[0].body?.to_number !== number) {
      throw new Error(`the call request was ${sent[0].method} ${JSON.stringify(sent[0].body)}, not POST to_number ${number}`)
    }
    await page.waitForSelector(POPUP, { visible: true, timeout: ARRIVAL_LIMIT })
    await waitStatus('Calling...')
    const shown = await panelText()
    if (!shown.includes(number) && !shown.includes(CALLING_PREFIX)) throw new Error(`the panel shows neither the number nor the contact: "${shown}"`)
    if (await page.$('[data-testid="call-close"]')) throw new Error('the X is shown while calling')
    return sid
  }
  /** The call's end from the shell, then X closes the panel. */
  const endCall = async (sid, number) => {
    await deliver(completed(sid, number, 7))
    await waitStatus('Call ended · 00:07')
    await page.click('[data-testid="call-close"]')
    await waitFor(async () => !(await page.$(POPUP)), 3000, 'the panel closing')
  }
  const noRequestSince = (before, what) => {
    if (telephony.calls.length !== before) throw new Error(`${what} sent ${telephony.calls.length - before} call requests`)
  }

  // ---------------------------------------------------------------- set-up and clean-up
  let admin = null
  let ready = false
  const forgets = []
  const made = {}

  const listOf = async (api, resource, filters) =>
    ((await api.request('GET', `/api/v1/${resource}/?${query({ filters, fields: ['name'], limit_page_length: 0 })}`)) ?? []).map((row) => row.name)
  const bulkDelete = async (api, resource, names) => {
    for (let start = 0; start < names.length; start += 10) {
      const result = await api.request('POST', `/api/v1/${resource}/bulk-delete/`, { items: names.slice(start, start + 10), delete_linked: true })
      if (result?.failed?.length) throw new Error(`${resource} not deleted: ${result.failed.map((f) => `${f.name} (${f.message})`).join(', ')}`)
    }
  }
  const ownFilters = {
    leads: { first_name: CALLING_PREFIX, last_name: ['like', `${user.key} %`] },
    deals: { organization: org },
    contacts: { first_name: CALLING_PREFIX, last_name: ['like', `${user.key} %`] },
    organizations: { organization_name: org },
  }
  const removeOwn = async (api) => {
    for (const resource of ['deals', 'leads', 'contacts', 'organizations']) {
      await bulkDelete(api, resource, await listOf(api, resource, ownFilters[resource]))
    }
  }
  const countOwn = async (api) => {
    let left = 0
    for (const resource of Object.keys(ownFilters)) left += (await listOf(api, resource, ownFilters[resource])).length
    return left
  }

  const finish = async () => {
    await step('remove the leads, deals, contacts and organization; switch the answers in the browser off', async () => {
      try {
        await runOwnCleanups(forgets)
        const left = await countOwn(admin)
        if (left) throw new Error(`${left} of the group's records are left`)
      } finally {
        page.off('response', onResponse)
        await telephony.stop()
        await socket.detach()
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
        page.off('response', onResponse)
        await telephony.stop()
        await socket.detach()
      }
    })
    return
  }

  await step(`set up: Exotel and Twilio off, realtime on; for ${me}: lead A with ${leadMobile} and lead B with none, contacts C1 with ${contactMobile} and C2 with none, deals X (C1 primary), Y (no contact) and Z (C2 primary) (API, Administrator)`, async () => {
    if (!logFiles.length) throw new Error("backend_v2's log was not found: set CRM_VERIFY_BACKEND_LOG to the file runserver writes to")
    admin = await apiSession(BASE, userFor('administrator'))
    await removeOwn(admin)
    forgets.push(
      addCleanup('the realtime-calling test records', async () => {
        const cleaner = await apiSession(BASE, userFor('administrator'))
        try {
          await removeOwn(cleaner)
        } finally {
          await cleaner.close()
        }
      }),
    )
    const lead = (key, mobile) =>
      admin.request('POST', '/api/v1/leads/', {
        first_name: CALLING_PREFIX,
        last_name: `${user.key} ${key}`,
        status: 'New',
        lead_owner: me,
        ...(mobile ? { mobile_no: mobile } : {}),
      })
    made.leadA = (await lead('A', leadMobile)).name
    made.leadB = (await lead('B', '')).name
    const contact = (key, mobile) =>
      admin.request('POST', '/api/v1/contacts/', {
        first_name: CALLING_PREFIX,
        last_name: `${user.key} ${key}`,
        ...(mobile ? { phone_nos: [{ phone: mobile, is_primary_mobile_no: 1 }] } : {}),
      })
    made.c1 = (await contact('C1', contactMobile)).name
    made.c2 = (await contact('C2', '')).name
    await admin.request('POST', '/api/v1/organizations/', { organization_name: org })
    const deal = async (key, primary) => {
      const name = (await admin.request('POST', '/api/v1/deals/', { organization: org, status: 'Qualification', deal_owner: me })).name
      if (primary) {
        await admin.request('POST', `/api/v1/deals/${name}/add-contact/`, { contact: primary })
        await admin.request('POST', `/api/v1/deals/${name}/set-primary-contact/`, { contact: primary })
      }
      return name
    }
    made.dealX = await deal('X', made.c1)
    made.dealY = await deal('Y', null)
    made.dealZ = await deal('Z', made.c2)
    const leadA = await admin.request('GET', `/api/v1/leads/${made.leadA}/`)
    if (leadA?.mobile_no !== leadMobile) throw new Error(`lead A's mobile reads ${leadA?.mobile_no}`)
    console.log(`        leads ${made.leadA}, ${made.leadB}; contacts ${made.c1}, ${made.c2}; deals ${made.dealX}, ${made.dealY}, ${made.dealZ}`)
    ready = true
  })
  if (!ready) {
    await finish()
    return
  }

  await step("with the backend's own answer (Exotel off): no call button on the lead, the deal, the contact, the kanban card's menu, the Activity tab's New menu or the Calls tab", async () => {
    const before = telephony.calls.length
    await openRecord('leads', made.leadA)
    const answer = integrationsAnswers.at(-1).response
    const body = await answer.json().catch(() => null)
    if (answer.status() !== 200 || body?.message?.integrations?.exotel !== false) {
      throw new Error(`the integrations answer is ${answer.status()} ${JSON.stringify(body?.message?.integrations)}`)
    }
    if (await page.$('[aria-label="Make a Call"]')) throw new Error("the lead's header offers Make a Call")
    await page.click('[data-testid="new-activity"]')
    const items = await menuLabels()
    if (items.includes('Make a Call')) throw new Error(`the New menu offers ${items.join(', ')}`)
    if (!items.includes('Log a Call')) throw new Error(`the New menu reads ${items.join(', ')}`)
    await closeMenu()
    await page.click('[data-tab="calls"]')
    await page.waitForSelector('[data-testid="tab-new"]', { visible: true, timeout: 10000 })
    const callsButton = await page.$eval('[data-testid="tab-new"]', (el) => el.innerText.trim())
    if (callsButton !== 'Log a Call' || (await page.$('[data-testid="tab-new-more"]'))) throw new Error(`the Calls tab offers "${callsButton}" with a menu`)
    await openRecord('deals', made.dealX)
    if (await page.$('[aria-label="Make a Call"]')) throw new Error("the deal's header offers Make a Call")
    await openRecord('contacts', made.c1)
    if (await page.$('[data-testid="contact-make-call"]')) throw new Error('the contact offers Make Call')
    await openKanbanMenu(made.leadA)
    const cardItems = await menuLabels()
    if (cardItems.includes('Make a Call')) throw new Error(`the card's menu offers ${cardItems.join(', ')}`)
    await closeMenu()
    noRequestSince(before, 'Exotel off')
  })

  telephony.exotel = true

  await step(`integrations answered in the browser with Exotel and Twilio on and the default medium Twilio (Vue would place a Twilio call): no call button on lead A's header or Activity New menu (watched ${QUIET} ms) and no request; with the default Exotel the button shows`, async () => {
    const before = telephony.calls.length
    const usual = telephony.integrationsAnswer
    try {
      telephony.integrationsAnswer = { integrations: { twilio: true, exotel: true }, default_calling_medium: 'Twilio' }
      await openTab('leads', made.leadA, 'activity')
      const body = await integrationsAnswers.at(-1).response.json().catch(() => null)
      if (body?.message?.default_calling_medium !== 'Twilio' || body?.message?.integrations?.twilio !== true) {
        throw new Error(`the integrations answer read ${JSON.stringify(body?.message)}`)
      }
      await sleep(QUIET)
      if (await page.$('[aria-label="Make a Call"]')) throw new Error("the lead's header offers Make a Call")
      await page.click('[data-testid="new-activity"]')
      const items = await menuLabels()
      if (items.includes('Make a Call')) throw new Error(`the New menu offers ${items.join(', ')}`)
      await closeMenu()
      await shot(page, 'call-twilio-default-no-button')
      telephony.integrationsAnswer = { integrations: { twilio: true, exotel: true }, default_calling_medium: 'Exotel' }
      await openRecord('leads', made.leadA)
      await page.waitForSelector('[aria-label="Make a Call"]', { visible: true, timeout: 5000 })
      noRequestSince(before, 'opening the lead')
    } finally {
      telephony.integrationsAnswer = usual
    }
  })

  await step(`with Exotel answered on in the browser: the lead's call button sends lead A's ${leadMobile}; the panel reads "Calling..." within ${ARRIVAL_LIMIT} ms, then the shell's events for its CallSid move it to ringing, in progress (the timer moves) and ended`, async () => {
    await openRecord('leads', made.leadA)
    await page.waitForSelector('[aria-label="Make a Call"]', { visible: true, timeout: 5000 })
    await shot(page, 'call-button-lead')
    const sid = await place(() => page.click('[aria-label="Make a Call"]'), leadMobile)
    await shot(page, 'call-calling')
    await deliver(ringing(sid, leadMobile))
    await waitStatus('Ringing...')
    await deliver(inProgress(sid, leadMobile))
    await page.waitForSelector(`${POPUP} [data-testid="call-timer"]`, { timeout: ARRIVAL_LIMIT })
    const first = await page.$eval(`${POPUP} [data-testid="call-timer"]`, (el) => el.innerText.trim())
    await sleep(2200)
    const second = await page.$eval(`${POPUP} [data-testid="call-timer"]`, (el) => el.innerText.trim())
    if (first === second) throw new Error(`the timer stayed at ${first}`)
    await endCall(sid, leadMobile)
    console.log(`        ${sid}: Calling... → Ringing... → ${first} → ${second} → Call ended`)
  })

  await step(`lead B, with no mobile number: "Please set a mobile number to make calls", no request and no panel (watched ${QUIET} ms)`, async () => {
    const before = telephony.calls.length
    await openRecord('leads', made.leadB)
    await page.click('[aria-label="Make a Call"]')
    await waitToast('Please set a mobile number to make calls')
    await sleep(QUIET)
    noRequestSince(before, 'lead B')
    await noPanel()
    await dismissToasts()
  })

  await step('lead B\'s Activity New menu: Make a Call sends no to_number (as Vue\'s makeCall(doc.mobile_no) with none); the backend\'s "to_number is required", answered in the browser, shows as a toast and no panel opens', async () => {
    telephony.callAnswer = () => ({ status: 417, body: refusalBody('to_number is required') })
    await openTab('leads', made.leadB, 'activity')
    const before = telephony.calls.length
    await page.click('[data-testid="new-activity"]')
    await menuLabels()
    await clickMenuItem('Make a Call')
    await waitFor(() => telephony.calls.length > before, ARRIVAL_LIMIT, 'the call request')
    const sent = telephony.calls[before].body
    if (!sent || 'to_number' in sent) throw new Error(`the call request was ${JSON.stringify(sent)}`)
    await waitToast('to_number is required')
    await sleep(QUIET)
    await noPanel()
    await dismissToasts()
  }, { expect: [{ status: 417, path: CALL_ROUTE }] })

  await step(`deal X: the call button dials its primary contact's ${contactMobile} and the panel reads "Calling..."`, async () => {
    await openRecord('deals', made.dealX)
    await page.waitForSelector('[aria-label="Make a Call"]', { visible: true, timeout: 5000 })
    await shot(page, 'call-button-deal')
    const sid = await place(() => page.click('[aria-label="Make a Call"]'), contactMobile)
    await endCall(sid, contactMobile)
  })

  await step(`deal Y says "No Primary Contact Set", deal Z (primary contact with no mobile) "No Mobile Number Set"; neither sends a request nor opens the panel (watched ${QUIET} ms each)`, async () => {
    const before = telephony.calls.length
    for (const [deal, sentence] of [
      [made.dealY, 'No Primary Contact Set'],
      [made.dealZ, 'No Mobile Number Set'],
    ]) {
      await openRecord('deals', deal)
      // The deal's contacts are read after the deal; the sentence depends on them.
      await page.waitForFunction(() => !document.body.innerText.includes('Loading...'), { timeout: 10000 })
      await sleep(800)
      await page.click('[aria-label="Make a Call"]')
      await waitToast(sentence)
      await sleep(QUIET)
      await noPanel()
      await dismissToasts()
    }
    noRequestSince(before, 'deals Y and Z')
  })

  await step(`contact C1: Make Call dials ${contactMobile} and the panel reads "Calling..."; contact C2, with no mobile, offers no Make Call`, async () => {
    await openRecord('contacts', made.c1)
    await page.waitForSelector('[data-testid="contact-make-call"]', { visible: true, timeout: 5000 })
    await shot(page, 'call-button-contact')
    const sid = await place(() => page.click('[data-testid="contact-make-call"]'), contactMobile)
    await endCall(sid, contactMobile)
    await openRecord('contacts', made.c2)
    if (await page.$('[data-testid="contact-make-call"]')) throw new Error('contact C2 offers Make Call')
  })

  await step(`the kanban card's "+" menu offers Make a Call for lead A (not for lead B) and dials ${leadMobile}`, async () => {
    await openKanbanMenu(made.leadB)
    const forB = await menuLabels()
    if (forB.includes('Make a Call')) throw new Error(`lead B's card offers ${forB.join(', ')}`)
    await closeMenu()
    await openKanbanMenu(made.leadA)
    const items = await menuLabels()
    if (items[0] !== 'Make a Call') throw new Error(`lead A's card menu reads ${items.join(', ')}`)
    await shot(page, 'call-kanban-menu')
    const sid = await place(() => clickMenuItem('Make a Call'), leadMobile)
    await endCall(sid, leadMobile)
  })

  await step(`the Activity tab's New menu offers Make a Call after Log a Call, which dials lead A's ${leadMobile}`, async () => {
    await openTab('leads', made.leadA, 'activity')
    await page.click('[data-testid="new-activity"]')
    const items = await menuLabels()
    if (items.indexOf('Make a Call') !== items.indexOf('Log a Call') + 1) throw new Error(`the New menu reads ${items.join(', ')}`)
    const sid = await place(() => clickMenuItem('Make a Call'), leadMobile)
    await endCall(sid, leadMobile)
  })

  await step(`the Calls tab's button: Log a Call, with a menu of Log a Call and Make a Call; choosing Make a Call makes the button Make a Call, which dials ${leadMobile}`, async () => {
    await openTab('leads', made.leadA, 'calls')
    const label = () => page.$eval('[data-testid="tab-new"]', (el) => el.innerText.trim())
    if ((await label()) !== 'Log a Call') throw new Error(`the button reads "${await label()}"`)
    const before = telephony.calls.length
    await page.click('[data-testid="tab-new-more"]')
    const items = await menuLabels()
    if (items.join(', ') !== 'Log a Call, Make a Call') throw new Error(`the menu reads ${items.join(', ')}`)
    await clickMenuItem('Make a Call')
    await page.waitForFunction(() => document.querySelector('[data-testid="tab-new"]')?.innerText.trim() === 'Make a Call', { timeout: 3000 })
    // Choosing only changes what the button does.
    await sleep(500)
    noRequestSince(before, 'choosing from the menu')
    await shot(page, 'call-calls-tab')
    const sid = await place(() => page.click('[data-testid="tab-new"]'), leadMobile)
    await endCall(sid, leadMobile)
  })

  await step(`the call route answered 417 with make_a_call's sentence: that sentence as a toast and no panel (watched ${QUIET} ms)`, async () => {
    telephony.callAnswer = () => ({ status: 417, body: refusalBody(REFUSAL, 'Exotel Number Missing') })
    await openRecord('leads', made.leadA)
    const before = telephony.calls.length
    await page.click('[aria-label="Make a Call"]')
    await waitFor(() => telephony.calls.length > before, ARRIVAL_LIMIT, 'the call request')
    if (telephony.calls[before].body?.to_number !== leadMobile) throw new Error(`the call request was ${JSON.stringify(telephony.calls[before].body)}`)
    await waitToast(REFUSAL)
    // The toast fades in.
    await sleep(600)
    await shot(page, 'call-refused')
    await sleep(QUIET)
    await noPanel()
    await dismissToasts()
  }, { expect: [{ status: 417, path: CALL_ROUTE }] })

  await step(`backend_v2's log has no request to ${CALL_ROUTE} since the group started (${logFiles.length} file(s) read; each of the ${telephony.calls.length} calls was answered in the browser)`, async () => {
    // The log is being written: the integrations reads made with Exotel off reached the backend.
    if (!countLogLines(offsets, '/api/v1/telephony/integrations/')) throw new Error("backend_v2's log shows none of this group's requests")
    const reached = countLogLines(offsets, CALL_ROUTE)
    if (reached) throw new Error(`${reached} lines of backend_v2's log name ${CALL_ROUTE}`)
    if (telephony.calls.length !== 8) throw new Error(`${telephony.calls.length} call requests were answered in the browser, not 8`)
  })

  await finish()
}
