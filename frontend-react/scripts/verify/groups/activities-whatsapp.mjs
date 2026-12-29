/**
 * The WhatsApp tab on a lead and a deal, per user (`react/activities-4`): `Activities/WhatsAppArea.vue`,
 * `WhatsAppBox.vue`, `Modals/WhatsappTemplateSelectorModal.vue`, and `Activities.vue` /
 * `ActivityHeader.vue` around them.
 *
 * **Nothing is sent to WhatsApp, from anywhere.** backend_v2 has no provider: a message written in
 * the tab is only stored (`integrations/whatsapp.py`, `WhatsAppMessage.save`, INTEGRATIONS §3.5),
 * and with `ENABLE_WHATSAPP` off, which it is here, the three routes that write refuse before
 * anything else (`check_enabled`). The browser is let reach this machine alone: every request to
 * another host is recorded and failed, and the group fails if there was one.
 *
 * Per user, on a `ZZ verify WA …` lead and deal owned by the user (made through the API as
 * Administrator), with messages stored through the `whatsapp-messages/` resource as the user
 * (incoming and outgoing text, an image, a document, an audio, a video, a template, a reply, a
 * reaction, a failed message and a hostile one): with WhatsApp reported disabled, as backend_v2
 * reports it, the tab and the New menu's WhatsApp Message are absent. Then, with that one answer
 * replaced in the browser (the backend stays off: DEVIATIONS 24), the conversation in order with
 * each kind, the reply quote that scrolls to its original, the reaction, the ticks and the failed
 * badge, the hostile text drawn inert; a text, a reply, a reaction and an image sent, each with
 * its payload checked and the backend's refusal shown; the template picker, which has nothing to
 * list (neither backend serves WhatsApp Templates); New Message, and WhatsApp Message in the
 * Activity tab's New menu; on the deal, the lead's messages first and a send that names the deal.
 * Every record, message and file is removed at the end.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import { addCleanup, runOwnCleanups } from '../cleanup.mjs'
import { apiSession } from '../leads-data.mjs'
import { removeTestFiles, listTestFiles } from '../attachments-data.mjs'
import { WA_FILE_PREFIX, WA_NUMBER_PREFIX, WA_PREFIX, listTestMessages, removeTestMessages } from '../whatsapp-data.mjs'

export const name = 'activities-whatsapp'
export const signedIn = true

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const q = (value) => encodeURIComponent(typeof value === 'string' ? value : JSON.stringify(value))
/** Each user's numbers: `+15550998` (the sweep's) then a digit of the user's own. */
const NUMBER_DIGIT = { administrator: '5', 'sales-manager': '6', 'sales-user': '7' }
const REFUSED = 'WhatsApp is not enabled for this deployment.'

/** Each is formatted and sanitised in the browser as the tab draws a message; none may keep a way to run. */
export const WHATSAPP_HOSTILE_SAMPLES = [
  '<script>window.__zzWaXss=1</script>x',
  '<img src="x" onerror="window.__zzWaXss=1">',
  '<a href="javascript:window.__zzWaXss=1">x</a>',
  '<a href="JaVaScRiPt:window.__zzWaXss=1">x</a>',
  '<a href="&#106;avascript:window.__zzWaXss=1">x</a>',
  '<a href="data:text/html,<script>window.__zzWaXss=1</script>">x</a>',
  '<svg onload="window.__zzWaXss=1"><script>window.__zzWaXss=1</script></svg>',
  '<iframe src="javascript:window.__zzWaXss=1"></iframe>',
  '<form action="https://evil.example.org/"><input name="p"><button>Go</button></form>',
  '<details open ontoggle="window.__zzWaXss=1"><summary>x</summary></details>',
  '<b onclick="window.__zzWaXss=1" style="background:url(https://evil.example.org/)">*x*</b>',
  '_<img src=x onerror=window.__zzWaXss=1>_ *<svg/onload=window.__zzWaXss=1>*',
  '<math><mtext><table><mglyph><style><img src=x onerror="window.__zzWaXss=1">',
  '<noscript><p title="</noscript><img src=x onerror=window.__zzWaXss=1>"></p></noscript>',
  '<link rel="stylesheet" href="https://evil.example.org/x.css"><meta http-equiv="refresh" content="0;url=https://evil.example.org/">',
]

/** A 2×2 red PNG, with bytes of its own after the end so no two runs share a stored file. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==',
  'base64',
)
const png = () => Buffer.concat([PNG, randomBytes(16)])

/** A tenth of a second of 8 kHz silence, a WAV the player can read. */
function wav() {
  const samples = 800
  const header = Buffer.alloc(44)
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + samples, 4)
  header.write('WAVEfmt ', 8)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(8000, 24)
  header.writeUInt32LE(8000, 28)
  header.writeUInt16LE(1, 32)
  header.writeUInt16LE(8, 34)
  header.write('data', 36)
  header.writeUInt32LE(samples, 40)
  return Buffer.concat([header, Buffer.alloc(samples, 128)])
}

export async function run(ctx) {
  const { page, BASE, step, shot, user, userFor } = ctx
  const admin = userFor('administrator')
  const isAdmin = user.key === 'administrator'
  const me = isAdmin ? 'Administrator' : user.username
  const tag = `${WA_PREFIX} ${user.key}`
  const number = `${WA_NUMBER_PREFIX}${NUMBER_DIGIT[user.key]}`
  const mobile = `${number}00`
  const filePrefix = `${WA_FILE_PREFIX}${user.key}-`

  // ---------------------------------------------------------------- page helpers
  const waitForToast = (fragment, timeout = 15000) =>
    page.waitForFunction(
      (text) => [...document.querySelectorAll('[data-sonner-toast]')].some((t) => t.innerText.includes(text)),
      { timeout },
      fragment,
    )
  const dismissToasts = async () => {
    await page.evaluate(() => document.querySelectorAll('[data-sonner-toast] button[aria-label="Close toast"]').forEach((b) => b.click()))
    await page.waitForFunction(() => !document.querySelector('[data-sonner-toast]'), { timeout: 10000 }).catch(() => {})
  }
  const openTab = async (kind, record, tab) => {
    await page.goto(`${BASE}/${kind}/${record}`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('[data-tab="activity"]', { timeout: 20000 })
    if (tab) {
      await page.waitForSelector(`[data-tab="${tab}"]`, { timeout: 20000 })
      await page.click(`[data-tab="${tab}"]`)
    }
  }
  const conversationShown = () =>
    page.waitForFunction(
      () => (document.querySelector('[data-testid="whatsapp-area"]') || document.querySelector('[data-testid="timeline-empty"]')) && !document.body.innerText.includes('Loading...'),
      { timeout: 20000 },
    )
  /** The bubbles as drawn: name, kind, direction, text, and what each carries. */
  const drawn = () =>
    page.$$eval('[data-testid="whatsapp-message"]', (rows) =>
      rows.map((row) => {
        const image = row.querySelector('[data-testid="whatsapp-image"]')
        return {
          name: row.dataset.message,
          kind: row.dataset.kind,
          direction: row.dataset.direction,
          body: row.querySelector('[data-testid="whatsapp-body"]')?.innerText ?? '',
          bodyHtml: row.querySelector('[data-testid="whatsapp-body"]')?.innerHTML ?? '',
          time: row.querySelector('[data-testid="whatsapp-time"]')?.innerText ?? '',
          tick: row.querySelector('[data-testid="whatsapp-tick"]')?.dataset.tick ?? null,
          failed: Boolean(row.querySelector('[data-testid="whatsapp-failed"]')),
          options: Boolean(row.querySelector('[data-testid="whatsapp-options"]')),
          reactButton: Boolean(row.querySelector('[data-testid="whatsapp-react"]')),
          reaction: row.querySelector('[data-testid="whatsapp-reaction"]')?.innerText ?? '',
          quote: row.querySelector('[data-testid="whatsapp-reply-quote"]')?.innerText ?? null,
          quoteTo: row.querySelector('[data-testid="whatsapp-reply-quote"]')?.dataset.replyTo ?? null,
          caption: row.querySelector('[data-testid="whatsapp-caption"]')?.innerText ?? null,
          image: image ? { src: image.getAttribute('src'), loaded: image.complete && image.naturalWidth > 0 } : null,
          document: Boolean(row.querySelector('[data-testid="whatsapp-document"]')),
          audio: row.querySelector('[data-testid="whatsapp-audio"]')?.getAttribute('src') ?? null,
          video: row.querySelector('[data-testid="whatsapp-video"]')?.getAttribute('src') ?? null,
        }
      }),
    )
  const typeAndEnter = async (text) => {
    await page.click('[data-testid="whatsapp-input"]')
    await page.keyboard.type(text)
    await page.keyboard.press('Enter')
  }
  /** The POSTs to a WhatsApp route since `mark`, as `{path, body}`. */
  let posts = []
  const sentSince = (mark) => posts.slice(mark)
  const waitPost = (mark, fragment) =>
    (async () => {
      const until = Date.now() + 15000
      while (Date.now() < until) {
        const found = sentSince(mark).find((p) => p.path.includes(fragment))
        if (found) return found
        await sleep(100)
      }
      throw new Error(`no POST to …${fragment} was sent`)
    })()

  // ---------------------------------------------------------------- data
  let api = null
  let mine = null
  let cdp = null
  const forgets = []
  const records = {}
  const messages = {}
  const dir = mkdtempSync(path.join(os.tmpdir(), WA_FILE_PREFIX))
  const boxImage = path.join(dir, `${filePrefix}box.png`)
  /** Browser requests to any host but this machine: none may leave. */
  const outside = []
  const onRequest = (request) => {
    const url = request.url()
    if (/^(data|blob):/.test(url)) return
    const host = new URL(url).hostname
    if (host !== '127.0.0.1' && host !== 'localhost') outside.push(url)
    if (request.method() === 'POST' && url.includes('/api/v1/') && /whatsapp|\/upload\//.test(url)) {
      posts.push({ path: url.replace(/^https?:\/\/[^/]+/, ''), body: request.postData() ?? '' })
    }
  }

  const removeOwn = async (session) => {
    await removeTestMessages(session, number)
    const names = async (resource, filters) =>
      ((await session.request('GET', `/api/v1/${resource}/?filters=${q(filters)}&fields=${q(['name'])}&limit_page_length=0`)) ?? []).map((r) => r.name)
    for (const [resource, items] of [
      ['deals', await names('deals', { organization: ['like', `${tag}%`] })],
      ['leads', await names('leads', { first_name: ['like', `${tag}%`] })],
      ['organizations', await names('organizations', { organization_name: ['like', `${tag}%`] })],
    ]) {
      if (!items.length) continue
      const result = await session.request('POST', `/api/v1/${resource}/bulk-delete/`, { items, delete_linked: true })
      if (result?.failed?.length) throw new Error(`${resource} not deleted: ${result.failed.map((f) => `${f.name} (${f.message})`).join(', ')}`)
    }
    await removeTestFiles(session, filePrefix)
  }
  const asAdmin = async (work) => {
    const session = await apiSession(BASE, admin)
    try {
      return await work(session)
    } finally {
      await session.close()
    }
  }
  const uploadAs = async (session, fileName, bytes, type) => {
    const form = new FormData()
    form.append('file', new Blob([bytes], { type }), fileName)
    form.append('is_private', '1')
    form.append('folder', 'Home')
    return session.upload('/api/v1/files/upload/', form)
  }
  const store = (fields) =>
    mine.request('POST', '/api/v1/whatsapp-messages/', { reference_doctype: 'CRM Lead', reference_name: records.lead.name, ...fields })

  await step('set up: a ZZ verify WA lead and deal owned by the user, its messages stored as the user, other hosts stopped', async () => {
    api = await apiSession(BASE, admin)
    mine = await apiSession(BASE, userFor(user.key))
    await removeOwn(api)
    forgets.push(addCleanup('the activities-whatsapp test records, messages and files', () => asAdmin(removeOwn)))
    forgets.push(addCleanup('the activities-whatsapp temporary folder', async () => rmSync(dir, { recursive: true, force: true })))
    records.lead = await api.request('POST', '/api/v1/leads/', {
      first_name: `${tag} lead`,
      last_name: 'Contact',
      status: 'New',
      lead_owner: me,
      mobile_no: mobile,
    })
    await api.request('POST', '/api/v1/organizations/', { organization_name: `${tag} Org` })
    records.deal = await api.request('POST', '/api/v1/deals/', {
      organization: `${tag} Org`,
      status: 'Qualification',
      deal_owner: me,
      lead: records.lead.name,
      mobile_no: mobile,
    })

    const files = {
      image: await uploadAs(mine, `${filePrefix}picture.png`, png(), 'image/png'),
      document: await uploadAs(mine, `${filePrefix}terms.pdf`, Buffer.from(`%PDF-1.4\n% ${randomBytes(4).toString('hex')}\n`), 'application/pdf'),
      audio: await uploadAs(mine, `${filePrefix}voice.wav`, wav(), 'audio/wav'),
      video: await uploadAs(mine, `${filePrefix}clip.mp4`, randomBytes(64), 'video/mp4'),
    }
    records.files = files
    // Stored in this order, so the conversation shows them in it (a reaction is not a bubble).
    messages.hello = await store({ type: 'Incoming', from: mobile, content_type: 'text', message: `${tag} hello *bold* _italic_` })
    messages.answer = await store({ type: 'Outgoing', to: mobile, content_type: 'text', message: `${tag} answer`, status: 'Read' })
    messages.image = await store({ type: 'Incoming', from: mobile, content_type: 'image', attach: files.image.file_url, message: `${tag} picture caption` })
    messages.document = await store({ type: 'Incoming', from: mobile, content_type: 'document', attach: files.document.file_url, message: files.document.file_url })
    messages.audio = await store({ type: 'Incoming', from: mobile, content_type: 'audio', attach: files.audio.file_url, message: files.audio.file_url })
    messages.video = await store({ type: 'Outgoing', to: mobile, content_type: 'video', attach: files.video.file_url, message: `${tag} clip caption`, status: 'Sent' })
    messages.template = await store({
      type: 'Outgoing',
      to: mobile,
      message_type: 'Template',
      use_template: true,
      template: `${tag} template body`,
      message: 'Template message',
      status: 'Delivered',
    })
    messages.reply = await store({ type: 'Outgoing', to: mobile, content_type: 'text', message: `${tag} replying`, is_reply: true, reply_to_message_id: messages.hello.name })
    await store({ type: 'Outgoing', to: mobile, content_type: 'reaction', message: '👍', reply_to_message_id: messages.hello.name })
    messages.failed = await store({ type: 'Outgoing', to: mobile, content_type: 'text', message: `${tag} not delivered`, status: 'Failed' })
    messages.hostile = await store({
      type: 'Incoming',
      from: mobile,
      content_type: 'text',
      message: `${tag} hostile <img src=x onerror="window.__zzWaXss=1"><a href="javascript:window.__zzWaXss=1" id="zz-wa-js">zz-js</a><script>window.__zzWaXss=1</script><iframe src="https://evil.example.org/"></iframe>`,
    })
    messages.deal = await mine.request('POST', '/api/v1/whatsapp-messages/', {
      reference_doctype: 'CRM Deal',
      reference_name: records.deal.name,
      type: 'Outgoing',
      to: mobile,
      content_type: 'text',
      message: `${tag} on the deal`,
    })
    writeFileSync(boxImage, png())

    page.on('request', onRequest)
    cdp = await page.createCDPSession()
    // Everything that is not this machine is failed before it leaves.
    await cdp.send('Fetch.enable', { patterns: [{ urlPattern: 'http*://*' }] })
    cdp.on('Fetch.requestPaused', ({ requestId, request }) => {
      const host = new URL(request.url).hostname
      if (host === '127.0.0.1' || host === 'localhost') {
        if (records.stubEnabled && /\/api\/v1\/whatsapp\/enabled\/?(\?|$)/.test(new URL(request.url).pathname + new URL(request.url).search)) {
          cdp
            .send('Fetch.fulfillRequest', {
              requestId,
              responseCode: 200,
              responseHeaders: [{ name: 'Content-Type', value: 'application/json' }],
              body: Buffer.from(JSON.stringify({ message: true })).toString('base64'),
            })
            .catch(() => {})
          return
        }
        cdp.send('Fetch.continueRequest', { requestId }).catch(() => {})
        return
      }
      cdp.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }).catch(() => {})
    })
    console.log(`        lead ${records.lead.name}, deal ${records.deal.name}`)
  })
  if (!records.deal || !messages.deal) {
    await step('remove the test records', () => runOwnCleanups(forgets))
    return
  }
  const lead = records.lead.name
  const deal = records.deal.name
  const conversationNames = [messages.hello, messages.answer, messages.image, messages.document, messages.audio, messages.video, messages.template, messages.reply, messages.failed, messages.hostile].map((m) => m.name)
  const stored = async (doctype, record) => (await mine.request('GET', `/api/v1/${doctype}/${record}/whatsapp-messages/`)).length

  try {
    // -------------------------------------------------------------- disabled, as backend_v2 reports it
    await step('WhatsApp reported disabled: no WhatsApp tab on the lead or the deal, and no WhatsApp Message in the New menu', async () => {
      const enabled = await mine.request('GET', '/api/v1/whatsapp/enabled/')
      if (enabled !== false) throw new Error(`backend_v2 reports WhatsApp enabled: ${JSON.stringify(enabled)}`)
      await openTab('deals', deal)
      await sleep(800)
      if (await page.$('[data-tab="whatsapp"]')) throw new Error('the deal has a WhatsApp tab')
      await openTab('leads', lead, 'activity')
      await page.waitForSelector('[data-testid="new-activity"]', { timeout: 10000 })
      await sleep(800)
      if (await page.$('[data-tab="whatsapp"]')) throw new Error('the lead has a WhatsApp tab')
      const tabs = await page.$$eval('[role="tab"]', (t) => t.map((x) => x.innerText.trim()))
      if (tabs.join(',') !== 'Activity,Emails,Comments,Data,Calls,Tasks,Notes,Attachments') throw new Error(`the tabs are ${tabs.join(',')}`)
      await page.click('[data-testid="new-activity"]')
      await page.waitForSelector('[role="menu"]', { visible: true, timeout: 5000 })
      const items = await page.$$eval('[role="menuitem"]', (m) => m.map((x) => x.innerText.trim()))
      if (items.includes('WhatsApp Message')) throw new Error(`the New menu offers ${items.join(', ')}`)
      await page.keyboard.press('Escape')
      await sleep(300)
      await shot(page, 'lead-whatsapp-absent')
    })

    // -------------------------------------------------------------- the conversation
    records.stubEnabled = true
    await step('with the enabled answer replaced in the browser only: the tab, its header and the conversation in order', async () => {
      await openTab('leads', lead, 'whatsapp')
      await conversationShown()
      const header = await page.evaluate(() => ({
        title: [...document.querySelectorAll('div')].some((d) => d.innerText === 'WhatsApp' && d.className.includes('text-2xl')),
        buttons: [document.querySelector('[data-testid="whatsapp-send-template"]')?.innerText.trim(), document.querySelector('[data-testid="tab-new"]')?.innerText.trim()],
        placeholder: document.querySelector('[data-testid="whatsapp-input"]')?.getAttribute('placeholder'),
      }))
      if (!header.title || header.buttons.join(',') !== 'Send Template,New Message' || header.placeholder !== 'Type your message here...') {
        throw new Error(`the header shows ${JSON.stringify(header)}`)
      }
      const rows = await drawn()
      const names = rows.map((r) => r.name)
      if (names.join(',') !== conversationNames.join(',')) throw new Error(`the order is ${names.join(',')}, stored ${conversationNames.join(',')}`)
      const kinds = rows.map((r) => `${r.kind}/${r.direction}`).join(',')
      const expected = 'text/incoming,text/outgoing,image/incoming,document/incoming,audio/incoming,video/outgoing,template/outgoing,text/outgoing,text/outgoing,text/incoming'
      if (kinds !== expected) throw new Error(`the kinds are ${kinds}`)
      if (rows.some((r) => !/^\d\d:\d\d [ap]m$/.test(r.time))) throw new Error(`the times are ${rows.map((r) => r.time).join(', ')}`)
      // The deal's own message is not in the lead's conversation.
      if (await page.$(`[data-message="${messages.deal.name}"]`)) throw new Error("the deal's message shows on the lead")
    })

    await step('each kind as Vue draws it: formatted text, image with caption, document, audio, video, template, ticks, failed badge', async () => {
      await page.waitForFunction(() => {
        const img = document.querySelector('[data-testid="whatsapp-image"]')
        return img && img.complete && img.naturalWidth > 0
      }, { timeout: 15000 })
      const byName = Object.fromEntries((await drawn()).map((r) => [r.name, r]))
      const hello = byName[messages.hello.name]
      if (!hello.bodyHtml.includes('<b>bold</b>') || !hello.bodyHtml.includes('<i>italic</i>')) throw new Error(`the text is drawn ${hello.bodyHtml}`)
      const image = byName[messages.image.name]
      if (!image.image?.loaded || image.image.src !== records.files.image.file_url || image.caption !== `${tag} picture caption`) throw new Error(`the image ${JSON.stringify(image)}`)
      const doc = byName[messages.document.name]
      if (!doc.document || !doc.body.includes('Document') || doc.caption !== null) throw new Error(`the document ${JSON.stringify(doc)}`)
      if (byName[messages.audio.name].audio !== records.files.audio.file_url) throw new Error('the audio has no player for its file')
      const video = byName[messages.video.name]
      if (video.video !== records.files.video.file_url || video.caption !== `${tag} clip caption`) throw new Error(`the video ${JSON.stringify(video)}`)
      const template = byName[messages.template.name]
      if (template.body.trim() !== `${tag} template body`) throw new Error(`the template shows "${template.body}"`)
      const ticks = [messages.answer, messages.video, messages.template, messages.hello].map((m) => byName[m.name].tick)
      if (ticks.join(',') !== 'read,sent,delivered,') throw new Error(`the ticks are ${ticks.join(',')}`)
      const failed = byName[messages.failed.name]
      if (!failed.failed || failed.options || failed.reactButton) throw new Error(`the failed message ${JSON.stringify(failed)}`)
      if (!hello.options || !hello.reactButton) throw new Error('a message offers no Reply or reaction')
      // The document opens in a new tab, as a safe link with no opener.
      const opened = await page.evaluate((n) => {
        const calls = []
        const original = window.open
        window.open = (...args) => {
          calls.push(args)
          return null
        }
        document.querySelector(`[data-message="${n}"] [data-testid="whatsapp-document"]`).click()
        window.open = original
        return calls
      }, messages.document.name)
      if (opened.length !== 1 || opened[0][0] !== records.files.document.file_url || opened[0][1] !== '_blank' || !String(opened[0][2]).includes('noopener')) {
        throw new Error(`the document opens with ${JSON.stringify(opened)}`)
      }
    })

    await step('a reply quotes its original, which a click scrolls to and lights up; the reaction sits under the message reacted to', async () => {
      const byName = Object.fromEntries((await drawn()).map((r) => [r.name, r]))
      const reply = byName[messages.reply.name]
      if (reply.quoteTo !== messages.hello.name || !reply.quote?.includes('ZZ verify WA') || !reply.quote.includes('lead Contact') || !reply.quote.includes('hello')) {
        throw new Error(`the quote reads ${JSON.stringify(reply.quote)} to ${reply.quoteTo}`)
      }
      if (byName[messages.hello.name].reaction !== '👍') throw new Error(`the reaction is "${byName[messages.hello.name].reaction}"`)
      if (Object.values(byName).some((r) => r.body === '👍')) throw new Error('the reaction is drawn as a message')
      await page.click(`[data-message="${messages.reply.name}"] [data-testid="whatsapp-reply-quote"]`)
      await page.waitForFunction((n) => document.getElementById(`whatsapp-message-${n}`)?.className.includes('bg-yellow-100'), { timeout: 3000 }, messages.hello.name)
      await page.waitForFunction((n) => !document.getElementById(`whatsapp-message-${n}`)?.className.includes('bg-yellow-100'), { timeout: 4000 }, messages.hello.name)
    })

    await step('a hostile message is drawn inert: no script, no handler, no javascript: link, no frame', async () => {
      const shown = await page.$eval(`[data-message="${messages.hostile.name}"] [data-testid="whatsapp-body"]`, (el) => ({
        text: el.innerText,
        bad: [...el.querySelectorAll('*')].flatMap((node) => [
          ...(['SCRIPT', 'IMG', 'IFRAME'].includes(node.tagName) ? [node.tagName] : []),
          ...[...node.attributes].filter((a) => a.name.startsWith('on') || /^\s*javascript:/i.test(a.value)).map((a) => `${a.name}=${a.value}`),
        ]),
      }))
      if (!shown.text.includes('zz-js') || shown.bad.length) throw new Error(`the hostile message keeps ${JSON.stringify(shown)}`)
      const link = await page.$(`[data-message="${messages.hostile.name}"] a`)
      if (link) await link.click()
      await sleep(400)
      if ((await page.evaluate(() => window.__zzWaXss ?? null)) !== null) throw new Error('something in the message ran')

      const samples = await page.evaluate(async (list) => {
        const { formatWhatsAppMessage, sanitizeWhatsAppHtml } = await import('/src/record/whatsapp.ts')
        const allowed = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'S', 'DEL', 'CODE', 'PRE', 'BLOCKQUOTE', 'BR', 'P', 'SPAN', 'UL', 'OL', 'LI', 'A'])
        return list.map((sample) => {
          const holder = document.createElement('template')
          holder.innerHTML = sanitizeWhatsAppHtml(formatWhatsAppMessage(sample))
          const bad = []
          for (const el of holder.content.querySelectorAll('*')) {
            if (!allowed.has(el.tagName)) bad.push(el.tagName)
            for (const attribute of el.attributes) {
              const value = attribute.value.replace(/[\s\u0000-\u001f]/g, '').toLowerCase()
              if (!['href', 'target', 'rel'].includes(attribute.name)) bad.push(attribute.name)
              if (attribute.name === 'href' && /^(javascript|vbscript|data:)/.test(value)) bad.push(`href=${value}`)
            }
            if (el.hasAttribute('href') && (el.getAttribute('target') !== '_blank' || !/noopener/.test(el.getAttribute('rel') ?? ''))) bad.push('link without a new tab')
          }
          return { sample, bad }
        })
      }, WHATSAPP_HOSTILE_SAMPLES)
      const failed = samples.filter((sample) => sample.bad.length)
      if (failed.length) throw new Error(`the sanitiser kept: ${JSON.stringify(failed)}`)
      if ((await page.evaluate(() => window.__zzWaXss ?? null)) !== null) throw new Error('a sample ran while being sanitised')
      await page.evaluate(() => document.querySelector('[data-testid="whatsapp-area"]')?.parentElement?.scrollTo(0, 0))
      await sleep(300)
      await page.hover(`[data-message="${messages.hello.name}"] [data-testid="whatsapp-bubble"]`)
      await sleep(300)
      await shot(page, 'lead-whatsapp-conversation')
    })

    // -------------------------------------------------------------- sending, refused by backend_v2
    const leadMessages = `/api/v1/leads/${lead}/whatsapp-messages/`
    await step('a text typed and sent with Enter: the lead, the number and "text" sent; the backend\'s refusal shown; the text kept', async () => {
      const before = await stored('leads', lead)
      const mark = posts.length
      await typeAndEnter(`${tag} typed`)
      const sent = await waitPost(mark, leadMessages)
      const body = JSON.parse(sent.body)
      const want = { message: `${tag} typed`, to: mobile, attach: '', reply_to: '', content_type: 'text' }
      if (JSON.stringify(body) !== JSON.stringify(want)) throw new Error(`sent ${sent.body}`)
      await waitForToast(REFUSED)
      const kept = await page.$eval('[data-testid="whatsapp-input"]', (t) => t.value)
      if (kept !== `${tag} typed`) throw new Error(`the box holds "${kept}"`)
      if ((await stored('leads', lead)) !== before) throw new Error('a message was stored')
      await sleep(300)
      await shot(page, 'lead-whatsapp-send-refused')
      await dismissToasts()
      // Shift+Enter is a new line, and sends nothing.
      const mark2 = posts.length
      await page.click('[data-testid="whatsapp-input"]')
      await page.keyboard.down('Shift')
      await page.keyboard.press('Enter')
      await page.keyboard.up('Shift')
      await sleep(500)
      if (sentSince(mark2).length) throw new Error('Shift+Enter sent')
      if (!(await page.$eval('[data-testid="whatsapp-input"]', (t) => t.value.endsWith('\n')))) throw new Error('Shift+Enter made no new line')
      await page.$eval('[data-testid="whatsapp-input"]', (t) => t.blur())
    }, { expect: [{ status: 403, path: leadMessages }] })

    await step('Reply: the quote over the box, the reply names its original, refused; X drops the quote', async () => {
      await page.evaluate(() => {
        const box = document.querySelector('[data-testid="whatsapp-input"]')
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(box, '')
        box.dispatchEvent(new Event('input', { bubbles: true }))
      })
      await page.hover(`[data-message="${messages.answer.name}"] [data-testid="whatsapp-bubble"]`)
      await page.click(`[data-message="${messages.answer.name}"] [data-testid="whatsapp-options"]`)
      await page.waitForSelector('[data-testid="whatsapp-reply"]', { visible: true, timeout: 5000 })
      await page.click('[data-testid="whatsapp-reply"]')
      await page.waitForSelector('[data-testid="whatsapp-replying"]', { visible: true, timeout: 5000 })
      const quote = await page.$eval('[data-testid="whatsapp-replying"]', (q) => q.innerText)
      if (!quote.includes('You') || !quote.includes(`${tag} answer`)) throw new Error(`the quote reads "${quote}"`)
      const focused = await page.evaluate(() => document.activeElement?.dataset?.testid)
      if (focused !== 'whatsapp-input') throw new Error(`the focus is on ${focused}`)
      const mark = posts.length
      await page.keyboard.type(`${tag} reply`)
      await page.keyboard.press('Enter')
      const body = JSON.parse((await waitPost(mark, leadMessages)).body)
      if (body.reply_to !== messages.answer.name || body.message !== `${tag} reply`) throw new Error(`sent ${JSON.stringify(body)}`)
      await waitForToast(REFUSED)
      if (!(await page.$('[data-testid="whatsapp-replying"]'))) throw new Error('the quote went with the refusal')
      await page.click('[data-testid="whatsapp-reply-cancel"]')
      await page.waitForFunction(() => !document.querySelector('[data-testid="whatsapp-replying"]'), { timeout: 5000 })
      await dismissToasts()
    }, { expect: [{ status: 403, path: leadMessages }] })

    await step('a reaction: the six quick emojis, the message in the route and the emoji sent; refused', async () => {
      const route = `/api/v1/whatsapp-messages/${messages.image.name}/react/`
      await page.hover(`[data-message="${messages.image.name}"] [data-testid="whatsapp-bubble"]`)
      await page.click(`[data-message="${messages.image.name}"] [data-testid="whatsapp-react"]`)
      await page.waitForSelector('[data-testid="whatsapp-reactions"]', { visible: true, timeout: 5000 })
      const emojis = await page.$$eval('[data-testid="whatsapp-reactions"] [data-emoji]', (b) => b.map((x) => x.dataset.emoji))
      if (emojis.join('') !== '👍❤️😂😮😢🙏') throw new Error(`the reactions are ${emojis.join('')}`)
      const mark = posts.length
      await page.click('[data-testid="whatsapp-reactions"] [data-emoji="❤️"]')
      const sent = await waitPost(mark, route)
      if (sent.body !== JSON.stringify({ emoji: '❤️' })) throw new Error(`sent ${sent.body}`)
      await waitForToast(REFUSED)
      if (await page.$('[data-testid="whatsapp-reactions"]')) throw new Error('the reactions stayed open')
      await dismissToasts()
    }, { expect: [{ status: 403, path: `/api/v1/whatsapp-messages/${messages.image.name}/react/` }] })

    await step('Upload Image: the picker offers images, the file is uploaded private against the lead and sent with its kind; refused', async () => {
      const mark = posts.length
      await page.click('[data-testid="whatsapp-attach"]')
      await page.waitForSelector('[data-upload="image"]', { visible: true, timeout: 5000 })
      const options = await page.$$eval('[data-upload]', (o) => o.map((x) => x.innerText.trim()))
      if (options.join(',') !== 'Upload Document,Upload Image,Upload Video') throw new Error(`the + menu offers ${options.join(',')}`)
      const [chooser] = await Promise.all([page.waitForFileChooser({ timeout: 5000 }), page.click('[data-upload="image"]')])
      const accept = await page.$eval('[data-testid="whatsapp-file-input"]', (i) => i.accept)
      if (accept !== 'image/*') throw new Error(`the picker accepts "${accept}"`)
      await chooser.accept([boxImage])
      await waitPost(mark, '/api/v1/leads/upload/')
      const body = JSON.parse((await waitPost(mark, leadMessages)).body)
      const uploaded = ((await listTestFiles(api, `${filePrefix}box`)) ?? [])[0]
      if (!uploaded?.is_private || uploaded.attached_to_doctype !== 'CRM Lead' || uploaded.attached_to_name !== lead) throw new Error(`the file is stored ${JSON.stringify(uploaded)}`)
      if (body.attach !== uploaded.file_url || body.content_type !== 'image' || body.to !== mobile) throw new Error(`sent ${JSON.stringify(body)}`)
      await waitForToast(REFUSED)
      await dismissToasts()
    }, { expect: [{ status: 403, path: leadMessages }] })

    await step('Send Template: the picker with its search, and nothing to list (neither backend serves WhatsApp Templates)', async () => {
      const mark = posts.length
      const asked = []
      const watch = (request) => request.url().includes('whatsapp-template') && asked.push(request.url())
      page.on('request', watch)
      try {
        await page.click('[data-testid="whatsapp-send-template"]')
        await page.waitForSelector('[data-testid="whatsapp-template-picker"]', { visible: true, timeout: 5000 })
        await page.waitForSelector('[data-testid="whatsapp-templates-empty"]', { timeout: 5000 })
        await page.waitForFunction(() => document.querySelector('[data-testid="whatsapp-templates-empty"]')?.innerText.includes('No Templates Found'), { timeout: 5000 })
        const shown = await page.$eval('[data-testid="whatsapp-template-picker"]', (d) => ({
          title: d.querySelector('h2')?.innerText,
          placeholder: d.querySelector('[data-testid="whatsapp-template-search"]')?.getAttribute('placeholder'),
          focused: document.activeElement === d.querySelector('[data-testid="whatsapp-template-search"]'),
        }))
        if (shown.title !== 'WhatsApp Templates' || shown.placeholder !== 'Welcome Message' || !shown.focused) throw new Error(`the picker shows ${JSON.stringify(shown)}`)
        await page.keyboard.type('welcome')
        await sleep(300)
        await shot(page, 'lead-whatsapp-template-picker')
        await page.keyboard.press('Escape')
        await page.waitForFunction(() => !document.querySelector('[data-testid="whatsapp-template-picker"]'), { timeout: 5000 })
      } finally {
        page.off('request', watch)
      }
      if (asked.length || sentSince(mark).length) throw new Error(`requests were made: ${asked.join(', ')}`)
    })

    await step('New Message focuses the box at six rows; WhatsApp Message in the Activity tab\'s New menu opens the tab', async () => {
      await page.click('[data-testid="tab-new"]')
      const box = await page.evaluate(() => ({ focused: document.activeElement?.dataset?.testid, rows: document.querySelector('[data-testid="whatsapp-input"]')?.rows }))
      if (box.focused !== 'whatsapp-input' || box.rows !== 6) throw new Error(`the box ${JSON.stringify(box)}`)
      await page.click('[data-tab="activity"]')
      await page.waitForSelector('[data-testid="new-activity"]', { timeout: 10000 })
      await page.click('[data-testid="new-activity"]')
      await page.waitForSelector('[data-testid="new-whatsapp"]', { visible: true, timeout: 5000 })
      await page.click('[data-testid="new-whatsapp"]')
      await page.waitForFunction(() => document.querySelector('[data-tab="whatsapp"]')?.getAttribute('aria-selected') === 'true', { timeout: 5000 })
      await conversationShown()
    })

    // -------------------------------------------------------------- the deal
    const dealMessages = `/api/v1/deals/${deal}/whatsapp-messages/`
    await step('the deal: the lead\'s messages first, then its own; a send names the deal, not the lead; refused', async () => {
      await openTab('deals', deal, 'whatsapp')
      await conversationShown()
      const names = (await drawn()).map((r) => r.name)
      if (names.join(',') !== [...conversationNames, messages.deal.name].join(',')) throw new Error(`the deal shows ${names.join(',')}`)
      const mark = posts.length
      await typeAndEnter(`${tag} from the deal`)
      const sent = await waitPost(mark, '/whatsapp-messages/')
      if (sent.path !== dealMessages) throw new Error(`sent to ${sent.path}`)
      if (JSON.parse(sent.body).to !== mobile) throw new Error(`sent ${sent.body}`)
      await waitForToast(REFUSED)
      await dismissToasts()
      await sleep(300)
      await shot(page, 'deal-whatsapp-conversation')
    }, { expect: [{ status: 403, path: dealMessages }] })

    await step('nothing reached any host but this machine, and nothing was stored by the sends', async () => {
      if (outside.length) throw new Error(`requests to other hosts: ${[...new Set(outside)].join(', ')}`)
      const left = await listTestMessages(api, number)
      // The eleven stored in the set-up and the deal's: no send, reply, reaction or file was kept.
      if (left.length !== 12) throw new Error(`${left.length} messages are stored`)
    })
  } finally {
    await step('remove the test records, messages and files; none is left', async () => {
      try {
        records.stubEnabled = false
        page.off('request', onRequest)
        await cdp?.send('Fetch.disable').catch(() => {})
        await cdp?.detach().catch(() => {})
        await runOwnCleanups(forgets)
        const files = await asAdmin((s) => listTestFiles(s, filePrefix))
        if (files?.length) throw new Error(`files left: ${files.map((f) => f.file_name).join(', ')}`)
        const left = await asAdmin((s) => listTestMessages(s, number))
        if (left.length) throw new Error(`messages left: ${left.map((m) => m.name).join(', ')}`)
      } finally {
        await api?.close()
        await mine?.close()
      }
    })
  }
}
