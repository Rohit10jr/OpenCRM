/**
 * Unit 8 on the activities, per user (`react/permissions-4`, docs/react/PERMISSIONS.md T3, T5,
 * T8 and the refusals of T1-T9).
 *
 * The email template picker in a lead's composer offers Create to Administrator only, not to
 * the Sales Manager or the Sales User, who still open it (T3). A refusal on an activity: the
 * Sales User opens her lead's Comments tab, Administrator takes the lead out of her reach, and
 * her comment shows the backend's sentence word for word; on her lead's Attachments tab, a file
 * Administrator uploaded, the lead then taken out of her reach, Delete shows "No permission for
 * File …" word for word (T5). Administrator and the Sales Manager reach every lead and may
 * change every file on one (the sales hierarchy is off), which the steps say. The call panel's
 * Deal / Lead button (T8): with Exotel answered on and the number's lookup answered inside the
 * browser, an `exotel_call` event published from backend_v2's shell opens the panel; the button
 * shows for a lead of the user's, and not for a lead the user cannot open (the Sales User: a lead
 * of another user's, 403; Administrator and the Sales Manager: a lead name that does not exist,
 * 404). No request reaches Exotel or Twilio: the providers must be off (asserted), and the
 * telephony routes are answered in the browser (`calls-data.mjs`).
 *
 * Everything is named `ZZ verify permissions act …` (the file `zz-verify-att-permact-…`), made
 * through the API and removed at the end (and by the start-of-run sweep, as every `ZZ verify`
 * lead and `zz-verify-att-` file; a signal runs the group's own clean-up).
 */
import { addCleanup } from '../cleanup.mjs'
import { backendShell, backendShellAsync } from '../backend-shell.mjs'
import { apiSession } from '../leads-data.mjs'
import { FLAGS, PUBLISH, answerTelephony, sleep, waitFor, watchRealtimeSocket, wrongFlags } from '../calls-data.mjs'

export const name = 'permissions-activities'
export const signedIn = true

const TAG = 'ZZ verify permissions act'
const FILE_TAG = 'zz-verify-att-permact-'
const OTHER_SALES_USER = 'alan@example.com'
const NUMBER = { administrator: '+15550960001', 'sales-manager': '+15550960002', 'sales-user': '+15550960003' }
const MISSING_LEAD = 'CRM-LEAD-ZZ-VERIFY-NONE'
const q = (value) => encodeURIComponent(typeof value === 'string' ? value : JSON.stringify(value))

/** Remove what this group made (Administrator lists everything); a lead's files go with it. */
async function removeOwn(api) {
  const leads = ((await api.request('GET', `/api/v1/leads/?filters=${q({ first_name: ['like', `${TAG}%`] })}&fields=${q(['name'])}&limit_page_length=0`)) ?? []).map(
    (row) => String(row.name),
  )
  for (let start = 0; start < leads.length; start += 10) {
    const answer = await api.request('POST', '/api/v1/leads/bulk-delete/', { items: leads.slice(start, start + 10), delete_linked: true })
    if (answer?.failed?.length) throw new Error(`leads not deleted: ${answer.failed.map((f) => f.message).join('; ')}`)
  }
  const files = (await api.request('GET', `/api/v1/files/?filters=${q([['file_name', 'like', `${FILE_TAG}%`]])}&fields=${q(['name'])}&limit_page_length=0`)) ?? []
  for (const file of files) await api.request('DELETE', `/api/v1/files/${encodeURIComponent(file.name)}/`)
}

export async function run(ctx) {
  const { page, BASE, step, shot, user, userFor } = ctx
  const admin = userFor('administrator')
  const isAdmin = user.key === 'administrator'
  const isSalesUser = user.key === 'sales-user'
  const me = isAdmin ? 'Administrator' : user.username

  const toastTitle = async (fragment) => {
    await page.waitForFunction(
      (text) => [...document.querySelectorAll('[data-sonner-toast]')].some((t) => t.innerText.includes(text)),
      { timeout: 15000 },
      fragment,
    )
    return page.evaluate((text) => {
      const toast = [...document.querySelectorAll('[data-sonner-toast]')].find((t) => t.innerText.includes(text))
      return { title: toast.querySelector('[data-title]')?.innerText.trim(), all: toast.innerText.trim() }
    }, fragment)
  }
  const dismissToasts = () =>
    page.evaluate(() => document.querySelectorAll('[data-sonner-toast] button[aria-label="Close toast"]').forEach((b) => b.click()))
  const takeOutOfReach = async (lead) => {
    await api.request('PATCH', `/api/v1/leads/${lead}/`, { lead_owner: OTHER_SALES_USER })
    await api.request('POST', '/api/v1/leads/bulk-unassign/', { names: JSON.stringify([lead]), ignore_permissions: true })
  }
  const openLead = async (lead, tab) => {
    await page.goto(`${BASE}/leads/${lead}#${tab}`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('[data-testid="record-aside"]', { timeout: 20000 })
  }

  const forgets = []
  let api = null
  const made = {}

  try {
    await step('set up: leads of the user’s, one with a file Administrator uploaded (API)', async () => {
      api = await apiSession(BASE, admin)
      await removeOwn(api)
      forgets.push(
        addCleanup('the permissions-activities records', async () => {
          const cleaner = await apiSession(BASE, admin)
          try {
            await removeOwn(cleaner)
          } finally {
            await cleaner.close()
          }
        }),
      )
      const lead = async (first) =>
        (await api.request('POST', '/api/v1/leads/', { first_name: `${TAG} ${first}`, last_name: user.key, status: 'New', lead_owner: me })).name
      made.mail = await lead('Mail')
      made.comment = await lead('Comment')
      made.files = await lead('Files')
      made.call = await lead('Call')
      const form = new FormData()
      form.append('file', new Blob([`${TAG} file`], { type: 'text/plain' }), `${FILE_TAG}${user.key}.txt`)
      form.append('is_private', '1')
      form.append('folder', 'Home')
      form.append('doctype', 'CRM Lead')
      form.append('docname', made.files)
      made.file = (await api.upload('/api/v1/leads/upload/', form)).name
      if (isSalesUser) made.notHers = (await api.request('POST', '/api/v1/leads/', { first_name: `${TAG} Not Hers`, last_name: user.key, status: 'New', lead_owner: OTHER_SALES_USER })).name
      console.log(`        leads ${made.mail}, ${made.comment}, ${made.files} (file ${made.file}), ${made.call}${made.notHers ? `, ${made.notHers}` : ''}`)
    })

    // ------------------------------------------------------------------ T3
    await step(
      isAdmin
        ? 'the template picker in a lead’s composer offers Create to Administrator'
        : 'the template picker in a lead’s composer opens, and offers no Create (only a System Manager or Administrator may create a template)',
      async () => {
        await openLead(made.mail, 'emails')
        await page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.innerText.trim() === 'New Email'), { timeout: 15000 })
        await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === 'New Email').click())
        await page.waitForSelector('[data-testid="email-box"] .ProseMirror', { visible: true, timeout: 10000 })
        await page.click('[data-testid="email-box"] button[aria-label="Insert Email Template"]')
        await page.waitForSelector('[data-testid="email-template-picker"]', { visible: true, timeout: 10000 })
        await page.waitForFunction(() => !document.querySelector('[data-testid="email-template-picker"]').innerText.includes('Loading...'), { timeout: 15000 })
        const offered = await page.$eval('[data-testid="email-template-picker"]', (dialog) =>
          [...dialog.querySelectorAll('button')].filter((b) => ['Create', 'Create New'].includes(b.innerText.trim())).map((b) => b.innerText.trim()),
        )
        console.log(`        offered: ${JSON.stringify(offered)}`)
        if (isAdmin ? !offered.includes('Create') : offered.length) throw new Error(`the picker offers ${JSON.stringify(offered)}`)
        await shot(page, 'lead-email-template-picker-create')
        await page.keyboard.press('Escape')
      },
    )

    // ------------------------------------------------------------------ refusals
    if (isSalesUser) {
      await step('her lead taken out of her reach while its Comments tab is open: her comment shows the backend’s sentence word for word', async () => {
        await openLead(made.comment, 'comments')
        await page.waitForSelector('[data-testid="open-comment-box"]', { visible: true, timeout: 15000 })
        await takeOutOfReach(made.comment)
        await page.click('[data-testid="open-comment-box"]')
        await page.waitForSelector('[data-testid="comment-box"] .ProseMirror', { timeout: 15000 })
        await page.click('[data-testid="comment-box"] .ProseMirror')
        await page.keyboard.type(`${TAG} comment`, { delay: 10 })
        const write = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes(`/api/v1/leads/${made.comment}/comments/`), { timeout: 20000 })
        await page.click('[data-testid="comment-submit"]')
        const response = await write
        const sentence = (await response.json().catch(() => null))?.message
        if (response.status() !== 403) throw new Error(`the comment answered ${response.status()}`)
        const shown = await toastTitle(sentence)
        if (shown.title !== sentence) throw new Error(`the toast reads "${shown.all}"`)
        console.log(`        toast: ${shown.title}`)
        await sleep(600)
        await shot(page, 'lead-comment-no-permission')
        await dismissToasts()
      }, {
        expect: [
          { status: 403, path: `/api/v1/leads/${made.comment}/comments/` },
          { status: 403, path: `/api/v1/leads/${made.comment}/` },
          { status: 403, path: `/api/v1/leads/${made.comment}/activities/` },
          { status: 403, path: `/api/v1/leads/${made.comment}/permissions/` },
        ],
      })

      await step('a file Administrator uploaded to her lead, the lead then taken out of her reach: Delete on the Attachments tab shows the backend’s sentence word for word', async () => {
        await openLead(made.files, 'attachments')
        await page.waitForSelector(`[data-attachment="${made.file}"]`, { timeout: 15000 })
        await takeOutOfReach(made.files)
        await page.hover(`[data-attachment="${made.file}"]`)
        await page.click(`[data-attachment="${made.file}"] [data-testid="attachment-delete"]`)
        await page.waitForSelector('[data-testid="attachment-confirm"]', { visible: true, timeout: 5000 })
        const write = page.waitForResponse((r) => r.request().method() === 'DELETE' && r.url().includes(`/api/v1/files/${made.file}/`), { timeout: 20000 })
        await page.click('[data-testid="attachment-confirm-button"]')
        const response = await write
        const sentence = (await response.json().catch(() => null))?.message
        if (response.status() !== 403) throw new Error(`the delete answered ${response.status()}`)
        const shown = await toastTitle(sentence)
        if (shown.title !== sentence) throw new Error(`the toast reads "${shown.all}"`)
        console.log(`        toast: ${shown.title}`)
        await sleep(600)
        await shot(page, 'lead-attachment-delete-refused')
        await dismissToasts()
        await page.keyboard.press('Escape')
      }, {
        expect: [
          { status: 403, path: `/api/v1/files/${made.file}/` },
          { status: 403, path: `/api/v1/leads/${made.files}/` },
          { status: 403, path: `/api/v1/leads/${made.files}/activities/` },
          { status: 403, path: `/api/v1/leads/${made.files}/permissions/` },
        ],
      })
    } else {
      await step(`${isAdmin ? 'Administrator' : 'the Sales Manager'}: every lead is in reach and every file on one may be changed, so no activity control is refused here (nothing to refuse)`, async () => {
        console.log('        nothing to refuse: comments, files, tasks and notes on these leads are all allowed to this user')
      })
    }

    // ------------------------------------------------------------------ T8
    await callPanelSteps(ctx, made, me)
  } finally {
    await step('remove the ZZ verify permissions act records (API)', async () => {
      const cleaner = api ?? (await apiSession(BASE, admin))
      try {
        await removeOwn(cleaner)
      } finally {
        await cleaner.close()
      }
      forgets.forEach((forget) => forget())
    })
  }
}

/** The call panel's Deal / Lead button, with the lookup and the telephony routes answered in the browser. */
async function callPanelSteps(ctx, made, me) {
  const { page, BASE, step, shot, user } = ctx
  const isSalesUser = user.key === 'sales-user'
  const number = NUMBER[user.key]
  const unreachable = isSalesUser ? made.notHers : MISSING_LEAD
  const unreachableStatus = isSalesUser ? 403 : 404

  const wrong = wrongFlags(backendShell(FLAGS).split('\n').pop())
  if (wrong) {
    await step('the provider switches: Exotel and Twilio off, realtime on', async () => {
      throw new Error(`${wrong}; the call panel steps did not run (no step may run with a provider on)`)
    })
    return
  }

  const socket = await watchRealtimeSocket(page)
  const telephony = await answerTelephony(page)
  // `telephony/contact-by-number/` answered in the browser: the lead it names is what changes.
  const lookup = { lead: made.call, number }
  const fetcher = await page.createCDPSession()
  await fetcher.send('Fetch.enable', { patterns: [{ urlPattern: '*/api/v1/telephony/contact-by-number/*', requestStage: 'Request' }] })
  fetcher.on('Fetch.requestPaused', ({ requestId }) => {
    const body = { message: { full_name: `${TAG} Caller`, mobile_no: lookup.number, lead: lookup.lead } }
    fetcher
      .send('Fetch.fulfillRequest', {
        requestId,
        responseCode: 200,
        responseHeaders: [{ name: 'Content-Type', value: 'application/json' }],
        body: Buffer.from(JSON.stringify(body)).toString('base64'),
      })
      .catch(() => {})
  })

  const deliver = async (message) => {
    const since = Date.now()
    const out = await backendShellAsync(PUBLISH, { CP_MESSAGE: JSON.stringify(message) })
    if (!out.endsWith('published')) throw new Error(`core.realtime answered "${out}" for exotel_call`)
    await waitFor(() => socket.frames.find((f) => f.at >= since && f.event === 'exotel_call' && f.message?.CallSid === message.CallSid), 5000, `the event ${message.CallSid} reaching the socket`)
  }
  const incoming = (sid, from) => ({ CallSid: sid, EventType: 'Dial', Direction: 'incoming', Status: 'busy', CallFrom: from, From: from, AgentEmail: me })
  const missed = (sid, from) => ({ CallSid: sid, Direction: 'incoming', CallType: 'incomplete', DialCallStatus: 'no-answer', CallFrom: from, AgentEmail: me })
  const POPUP = '[data-testid="call-popup"]'

  /**
   * A call from `from` whose lookup names `lead`: answers when its permissions route has, with
   * the button's label or null. Each call has its own number: the panel keeps a number's lookup.
   */
  const callNaming = async (sid, from, lead) => {
    lookup.lead = lead
    lookup.number = from
    const answered = page.waitForResponse((r) => r.request().method() === 'GET' && r.url().includes(`/api/v1/leads/${encodeURIComponent(lead)}/permissions/`), { timeout: 20000 })
    await deliver(incoming(sid, from))
    await page.waitForSelector(POPUP, { visible: true, timeout: 5000 })
    await page.waitForFunction((sel, name) => document.querySelector(sel)?.innerText.includes(name), { timeout: 10000 }, POPUP, `${TAG} Caller`)
    const response = await answered
    await sleep(500)
    const label = await page.$eval('[data-testid="call-record-link"]', (b) => b.innerText.trim()).catch(() => null)
    return { status: response.status(), label }
  }
  const endCall = async (sid, from) => {
    await deliver(missed(sid, from))
    await page.waitForSelector('[data-testid="call-close"]', { timeout: 5000 })
    await page.click('[data-testid="call-close"]')
    await waitFor(async () => !(await page.$(POPUP)), 3000, 'the panel closing')
  }

  try {
    await step('the call panel, Exotel answered on in the browser: a call whose lookup names a lead of the user’s shows the Lead button', async () => {
      telephony.exotel = true
      await page.goto(`${BASE}/leads/view`, { waitUntil: 'domcontentloaded' })
      await page.waitForSelector('aside', { timeout: 20000 })
      await waitFor(socket.liveSocket, 15000, 'a /ws/realtime handshake answered 101')
      await sleep(1500)
      const seen = await callNaming(`ZZverify-PA-${user.key}-1`, `${number}1`, made.call)
      console.log(`        permissions route ${seen.status}; button: ${seen.label}`)
      if (seen.status !== 200 || seen.label !== 'Lead') throw new Error(`the route answered ${seen.status}, the button reads ${seen.label}`)
      await shot(page, 'call-panel-lead-button')
      await endCall(`ZZverify-PA-${user.key}-1`, `${number}1`)
    })

    await step(`a call whose lookup names a lead the user cannot open (${isSalesUser ? 'another user’s, 403' : 'one that does not exist, 404'}) shows no Lead button`, async () => {
      const seen = await callNaming(`ZZverify-PA-${user.key}-2`, `${number}2`, unreachable)
      console.log(`        permissions route ${seen.status}; button: ${seen.label}`)
      if (seen.status !== unreachableStatus || seen.label !== null) throw new Error(`the route answered ${seen.status}, the button reads ${seen.label}`)
      await shot(page, 'call-panel-no-lead-button')
      await endCall(`ZZverify-PA-${user.key}-2`, `${number}2`)
    }, { expect: [{ status: unreachableStatus, path: `/api/v1/leads/${unreachable}/permissions/` }] })
  } finally {
    await fetcher.send('Fetch.disable').catch(() => {})
    await fetcher.detach().catch(() => {})
    await telephony.stop()
    await socket.detach()
    if (telephony.calls.length) console.log(`        the call route was asked ${telephony.calls.length} times`)
  }
}
