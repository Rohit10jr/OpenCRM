/**
 * The Emails tab on a lead and a deal, per user (`react/activities-1`): `Activities/EmailArea.vue`,
 * `EmailContent.vue`, `CommunicationArea.vue`, `EmailEditor.vue`, `MultiSelectEmailInput.vue`,
 * `Modals/EmailTemplateSelectorModal.vue`.
 *
 * Mail goes to the script's own catcher (`mail-catcher.mjs`) through a temporary default
 * outgoing Email Account made through the API as Administrator (`Verify mail catcher …`, with a
 * signature, which backend_v2 offers as the user's when the user has none). Nothing leaves the
 * machine; every address is an example.com or example.org one. What the catcher received is
 * read back: headers, envelope (Bcc is only there), HTML body and attachment names.
 *
 * Per user, on a `ZZ verify Mail …` lead owned by the user and a deal owned by the user, made
 * through the API as Administrator, and a contact made by the user (so the user's contact
 * search finds it): the Emails tab's empty state; a composed email (To: the lead's address,
 * one typed, one picked from the search; Cc; Bcc; a subject; bold text; a small file) sent,
 * in the thread and received; an invalid address refused; a `ZZ verify Mail` template rendered
 * for the lead, sent and received; a received email (stored through the API, as no inbox is
 * fetched) in the thread and in the Activity feed; Reply and Reply All prefilled, sent and
 * received; a hostile received email inert in its frame, and the sanitiser on hostile samples;
 * an email from the deal; with no outgoing account, Send shows the backend's sentence.
 */
import { randomBytes } from 'node:crypto'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { addCleanup, PREFIX, runOwnCleanups } from '../cleanup.mjs'
import { apiSession } from '../leads-data.mjs'
import { startMailCatcher } from '../mail-catcher.mjs'
import { MAIL_PREFIX, removeTestMail } from '../mail-data.mjs'
import { addressesOf, emailsInLog } from '../mail.mjs'

export const name = 'activities-emails'
export const signedIn = true

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const q = (value) => encodeURIComponent(typeof value === 'string' ? value : JSON.stringify(value))
const NO_ACCOUNT =
  'Unable to send mail because of a missing email account. Please setup default Email Account from Settings > Email Account'

/** Each is passed through the thread's sanitiser and fold in the browser; none may keep a way to run. */
export const EMAIL_HOSTILE_SAMPLES = [
  '<script>window.__zzMailXss=1</script><p>x</p>',
  '<img src="x" onerror="window.__zzMailXss=1">',
  '<a href="javascript:window.__zzMailXss=1">x</a>',
  '<a href="JaVaScRiPt:window.__zzMailXss=1">x</a>',
  '<a href="&#106;avascript:window.__zzMailXss=1">x</a>',
  '<a href=" javascript:window.__zzMailXss=1">x</a>',
  '<a href="data:text/html,<script>window.__zzMailXss=1</script>">x</a>',
  '<svg onload="window.__zzMailXss=1"><script>window.__zzMailXss=1</script></svg>',
  '<svg><a xlink:href="javascript:window.__zzMailXss=1"><text>x</text></a></svg>',
  '<svg><a xlink:href="https://evil.example.org/"><text>x</text></a><a href="https://evil.example.org/"><text>y</text></a></svg>',
  '<iframe src="javascript:window.__zzMailXss=1"></iframe><iframe srcdoc="<script>parent.__zzMailXss=1</script>"></iframe>',
  '<object data="javascript:window.__zzMailXss=1"></object><embed src="javascript:window.__zzMailXss=1">',
  '<form action="https://evil.example.org/"><input name="p" type="password"><button formaction="https://evil.example.org/">Go</button></form>',
  '<meta http-equiv="refresh" content="0;url=https://evil.example.org/"><base href="https://evil.example.org/">',
  '<link rel="stylesheet" href="https://evil.example.org/x.css"><p>x</p>',
  '<details open ontoggle="window.__zzMailXss=1"><summary>x</summary></details>',
  '<body onload="window.__zzMailXss=1"><p>x</p></body>',
  '<math><mtext><table><mglyph><style><img src=x onerror="window.__zzMailXss=1">',
  '<noscript><p title="</noscript><img src=x onerror=window.__zzMailXss=1>"></p></noscript>',
  '<p class="reply-to-content"></p><div id="appendonsend"></div>',
  '<div class="gmail_quote"><a href="javascript:window.__zzMailXss=1" onclick="window.__zzMailXss=1">q</a></div>',
]

export async function run(ctx) {
  const { page, BASE, step, shot, user, userFor } = ctx
  const admin = userFor('administrator')
  const isAdmin = user.key === 'administrator'
  const me = isAdmin ? 'Administrator' : user.username
  const tag = `${MAIL_PREFIX} ${user.key}`
  const addr = (local, domain = 'example.org') => `zz-verify-mail-${local}-${user.key}@${domain}`

  const waitForToast = (fragment, timeout = 15000) =>
    page.waitForFunction(
      (text) => [...document.querySelectorAll('[data-sonner-toast]')].some((t) => t.innerText.includes(text)),
      { timeout },
      fragment,
    )
  const dismissToasts = () =>
    page.evaluate(() => document.querySelectorAll('[data-sonner-toast] button[aria-label="Close toast"]').forEach((b) => b.click()))
  const settled = async () => {
    await page.waitForSelector('[data-testid="side-panel"] [data-field]', { timeout: 20000 })
    await page.waitForFunction(
      () => document.querySelector('[data-testid="timeline"], [data-testid="timeline-empty"]') && !document.body.innerText.includes('Loading...'),
      { timeout: 20000 },
    )
    await sleep(400)
  }
  const openRecord = async (kind, record) => {
    await page.goto(`${BASE}/${kind}/${record}`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('[data-tab="emails"]', { timeout: 20000 })
    await page.click('[data-tab="emails"]')
    await settled()
  }
  const boxOpen = () => page.waitForSelector('[data-testid="email-box"] .ProseMirror', { visible: true, timeout: 10000 })
  const newEmail = async () => {
    await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === 'New Email').click())
    await boxOpen()
  }
  /** Type into a recipient field and take the option whose address is `value`. */
  const addRecipient = async (field, text, value) => {
    await page.click(`#${field}`)
    await page.type(`#${field}`, text)
    await page.waitForFunction(
      (address) => [...document.querySelectorAll('[data-testid="recipient-options"] [role="option"]')].some((o) => o.dataset.value === address),
      { timeout: 10000 },
      value,
    )
    await page.evaluate((address) => {
      const option = [...document.querySelectorAll('[data-testid="recipient-options"] [role="option"]')].find((o) => o.dataset.value === address)
      option.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    }, value)
  }
  const chips = (field) =>
    page.$$eval(`[data-testid="recipients-${field}"] [data-testid="recipient-chip"]`, (items) => items.map((i) => i.innerText.trim()))
  /** Empty a field the way a user would: select all of it, then delete. */
  const clearField = async (selector) => {
    await page.click(selector)
    await page.keyboard.down('Control')
    await page.keyboard.press('KeyA')
    await page.keyboard.up('Control')
    await page.keyboard.press('Backspace')
  }
  const setSubject = async (text) => {
    await clearField('#email-subject')
    await page.type('#email-subject', text)
  }
  const send = async () => {
    await page.click('[data-testid="email-send"]')
    await page.waitForFunction(() => document.querySelector('[data-testid="email-box"]').offsetParent === null, { timeout: 5000 })
  }
  const entryWith = (subject) =>
    page.waitForFunction(
      (text) => [...document.querySelectorAll('[data-testid="email-entry"]')].some((e) => e.querySelector('[data-testid="email-subject"]')?.innerText.trim() === text),
      { timeout: 20000 },
      subject,
    )
  const clickInEntry = (subject, label) =>
    page.evaluate(
      (text, aria) => {
        const entry = [...document.querySelectorAll('[data-testid="email-entry"]')].find(
          (e) => e.querySelector('[data-testid="email-subject"]')?.innerText.trim() === text,
        )
        entry.querySelector(`button[aria-label="${aria}"]`).click()
      },
      subject,
      label,
    )

  // ------------------------------------------------------------------ data
  let api = null
  let mine = null
  let catcher = null
  let logFile = null
  let account = null
  let attachment = null
  const forgets = []
  const records = {}

  /** The newest email the catcher received with this subject. */
  const received = async (subject, timeout = 30000) => {
    const deadline = Date.now() + timeout
    while (Date.now() < deadline) {
      const found = emailsInLog(readFileSync(logFile, 'utf8')).filter((email) => email.headers.subject === subject)
      if (found.length) return found[found.length - 1]
      await sleep(500)
    }
    throw new Error(`the catcher received no email "${subject}"`)
  }
  const html = (email) => email.parts.find((part) => part.type === 'text/html')?.text ?? ''
  let composedHtml = ''

  const removeAccount = async (session) => {
    const rows = await session.request('GET', `/api/v1/email-accounts/?filters=${q({ name: account })}&fields=${q(['name'])}`)
    if (rows?.length) await session.request('DELETE', `/api/v1/email-accounts/${encodeURIComponent(account)}/`)
  }
  const removeOwn = async (session) => {
    const like = (field) => ({ [field]: ['like', `${tag}%`] })
    const names = async (resource, filters) =>
      ((await session.request('GET', `/api/v1/${resource}/?filters=${q(filters)}&fields=${q(['name'])}&limit_page_length=0`)) ?? []).map((r) => r.name)
    const leads = await names('leads', like('first_name'))
    const deals = await names('deals', like('organization'))
    await removeTestMail(session, [...leads, ...deals])
    for (const [resource, items] of [
      ['deals', deals],
      ['leads', leads],
      ['contacts', await names('contacts', like('first_name'))],
      ['organizations', await names('organizations', like('organization_name'))],
    ]) {
      if (!items.length) continue
      const result = await session.request('POST', `/api/v1/${resource}/bulk-delete/`, { items, delete_linked: true })
      if (result?.failed?.length) throw new Error(`${resource} not deleted: ${result.failed.map((f) => f.name).join(', ')}`)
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

  await step('set up: the mail catcher and its account, ZZ verify Mail lead, deal, contact and template (API)', async () => {
    api = await apiSession(BASE, admin)
    mine = await apiSession(BASE, userFor(user.key))
    await removeOwn(api)
    forgets.push(addCleanup('the activities-emails test records', () => asAdmin(removeOwn)))

    logFile = path.join(os.tmpdir(), `${PREFIX.mailLog}${randomBytes(4).toString('hex')}.log`)
    catcher = await startMailCatcher(logFile)
    account = `${PREFIX.catcherAccount} mail ${randomBytes(4).toString('hex')}`
    await api.request('POST', '/api/v1/email-accounts/', {
      email_account_name: account,
      email_id: 'verify-mail-catcher@example.com',
      enable_outgoing: 1,
      default_outgoing: 1,
      smtp_server: '127.0.0.1',
      smtp_port: catcher.port,
      use_tls: 0,
      use_imap: 0,
      no_smtp_authentication: 1,
      add_signature: 1,
      signature: `${tag} signature`,
    })
    forgets.push(
      addCleanup('the activities-emails mail catcher and its account', async () => {
        await asAdmin(removeAccount)
        await catcher.close()
        rmSync(logFile, { force: true })
      }),
    )

    records.lead = await api.request('POST', '/api/v1/leads/', {
      first_name: `${tag} lead`,
      last_name: 'Doe',
      email: addr('lead', 'example.com'),
      status: 'New',
      lead_owner: me,
    })
    await api.request('POST', '/api/v1/organizations/', { organization_name: `${tag} Org` })
    records.deal = await api.request('POST', '/api/v1/deals/', { organization: `${tag} Org`, status: 'Qualification', deal_owner: me })
    records.contact = await mine.request('POST', '/api/v1/contacts/', {
      first_name: `${tag} Contact`,
      email_ids: [{ email_id: addr('contact'), is_primary: 1 }],
    })
    records.template = `${tag} template`
    await api.request('POST', '/api/v1/email-templates/', {
      name: records.template,
      subject: `${tag} tpl {{ lead_name }}`,
      response: `<p>Hello {{ first_name }}, ${tag} template body</p>`,
      reference_doctype: 'CRM Lead',
      enabled: 1,
    })
    records.meEmail = isAdmin ? (await api.request('GET', '/api/v1/users/Administrator/')).email : user.username
    attachment = path.join(os.tmpdir(), `zz-verify-mail-${user.key}.txt`)
    writeFileSync(attachment, `${tag} attached text\n`)
    forgets.push(addCleanup('the activities-emails attachment file', async () => rmSync(attachment, { force: true })))
    console.log(`        lead ${records.lead.name}, deal ${records.deal.name}, catcher port ${catcher.port}`)
  })
  if (!records.template) {
    await step('remove the test records and the mail catcher', () => runOwnCleanups(forgets))
    return
  }
  const lead = records.lead
  const meEmail = records.meEmail
  const subjects = {
    compose: `${tag} compose`,
    template: `${tag} tpl ${lead.lead_name}`,
    received: `${tag} received`,
    hostile: `${tag} hostile`,
    deal: `${tag} deal`,
    noAccount: `${tag} no account`,
  }

  try {
    await step('the Emails tab of a lead with no email shows the empty state', async () => {
      await openRecord('leads', lead.name)
      const empty = await page.$eval('[data-testid="timeline-empty"]', (el) => el.innerText)
      if (!empty.includes('No Emails Found')) throw new Error(`empty state "${empty}"`)
      await shot(page, 'lead-emails-empty')
    })

    await step('compose: To (the lead, typed, searched), Cc, Bcc, subject, bold text and a file; an invalid address is refused', async () => {
      await openRecord('leads', lead.name)
      await newEmail()
      const to = await chips('email-to')
      if (to.join() !== lead.email) throw new Error(`To starts as ${to.join()}`)
      const subject = await page.$eval('#email-subject', (el) => el.value)
      if (subject !== `${lead.lead_name} (#${lead.name})`) throw new Error(`subject starts as "${subject}"`)
      const body = await page.$eval('[data-testid="email-box"] .ProseMirror', (el) => el.innerText)
      if (!body.includes(`${tag} signature`)) throw new Error(`no signature in "${body}"`)

      await page.click('#email-to')
      await page.type('#email-to', 'not-an-email')
      await page.waitForFunction(() => document.querySelector('[data-testid="recipient-options"] [data-value="not-an-email"]'), { timeout: 10000 })
      await page.keyboard.press('Enter')
      await page.waitForFunction(
        () => document.querySelector('[data-testid="recipients-email-to"] [role="alert"]')?.innerText.includes('not-an-email is an invalid email address'),
        { timeout: 5000 },
      )
      await clearField('#email-to')

      await addRecipient('email-to', addr('typed'), addr('typed'))
      await addRecipient('email-to', `${tag} Contact`, addr('contact'))
      await page.evaluate(() => [...document.querySelectorAll('[data-testid="email-box"] button')].find((b) => b.innerText.trim() === 'CC').click())
      await page.waitForSelector('#email-cc', { visible: true, timeout: 5000 })
      await addRecipient('email-cc', addr('cc'), addr('cc'))
      await page.evaluate(() => [...document.querySelectorAll('[data-testid="email-box"] button')].find((b) => b.innerText.trim() === 'BCC').click())
      await page.waitForSelector('#email-bcc', { visible: true, timeout: 5000 })
      await addRecipient('email-bcc', addr('bcc'), addr('bcc'))
      const all = [...(await chips('email-to')), ...(await chips('email-cc')), ...(await chips('email-bcc'))]
      const want = [lead.email, addr('typed'), addr('contact'), addr('cc'), addr('bcc')]
      if (all.join() !== want.join()) throw new Error(`recipients ${all.join(', ')}`)

      await setSubject(subjects.compose)
      await page.click('[data-testid="email-box"] .ProseMirror')
      await page.keyboard.down('Control')
      await page.keyboard.press('Home')
      await page.keyboard.up('Control')
      // Typed plain, then the two words selected and made bold with the toolbar's Bold. Turning
      // bold on with Ctrl+B after a typed trailing space sometimes put that space inside the mark
      // (the editor's own HTML read `body<strong> bold part</strong>`).
      await page.keyboard.type(`${tag} body bold part`)
      await page.keyboard.down('Shift')
      for (let n = 0; n < 'bold part'.length; n++) await page.keyboard.press('ArrowLeft')
      await page.keyboard.up('Shift')
      await page.waitForFunction(() => window.getSelection()?.toString() === 'bold part', { timeout: 5000 })
      await sleep(100)
      await page.click('[data-testid="email-box"] button[aria-label="Bold"]')
      await page.waitForFunction(
        () => document.querySelector('[data-testid="email-box"] button[aria-label="Bold"]')?.getAttribute('aria-pressed') === 'true',
        { timeout: 5000 },
      )
      await page.keyboard.press('End')
      await page
        .waitForFunction(
          () => document.querySelector('[data-testid="email-box"] .ProseMirror')?.innerHTML.includes('body <strong>bold part</strong>'),
          { timeout: 5000 },
        )
        .catch(async () => {
          const held = await page.$eval('[data-testid="email-box"] .ProseMirror', (el) => el.innerHTML)
          throw new Error(`the editor holds ${JSON.stringify(held)}`)
        })

      // The same file twice: both uploads share one stored file, and each is a chip of its own
      // that can be removed alone.
      const fileChips = (count) =>
        page.waitForFunction(
          (file, n) =>
            [...document.querySelectorAll('[data-testid="email-box"] [data-testid="attachment-item"]')].filter((a) => a.innerText.includes(file)).length === n,
          { timeout: 15000 },
          path.basename(attachment),
          count,
        )
      for (const count of [1, 2]) {
        await (await page.$('[data-testid="email-file"]')).uploadFile(attachment)
        await fileChips(count)
      }
      const removers = await page.$$(`[data-testid="email-box"] [data-testid="attachment-item"] [aria-label="Remove ${path.basename(attachment)}"]`)
      if (removers.length !== 2) throw new Error(`${removers.length} remove buttons`)
      await removers[1].click()
      await fileChips(1)
      composedHtml = await page.$eval('[data-testid="email-box"] .ProseMirror', (el) => el.innerHTML)
      await shot(page, 'lead-email-compose')
    })

    await step('Send: the box closes, "Email sent", the email is in the thread, and the catcher received it as written', async () => {
      await send()
      await waitForToast('Email sent')
      await entryWith(subjects.compose)
      const text = await page.evaluate(
        (subject) =>
          [...document.querySelectorAll('[data-testid="email-entry"]')]
            .find((e) => e.querySelector('[data-testid="email-subject"]').innerText.trim() === subject)
            .innerText.replace(/\s+/g, ' '),
        subjects.compose,
      )
      for (const part of [`To: ${lead.email}, ${addr('typed')}, ${addr('contact')}`, `CC: ${addr('cc')}`, `BCC: ${addr('bcc')}`, path.basename(attachment)]) {
        if (!text.replace(/\s/g, '').includes(part.replace(/\s/g, ''))) throw new Error(`the thread's entry lacks "${part}": ${text}`)
      }
      const email = await received(subjects.compose)
      const to = addressesOf(email.headers.to)
      if (to.join() !== [lead.email, addr('typed'), addr('contact')].join()) throw new Error(`To header ${email.headers.to}`)
      if (addressesOf(email.headers.cc).join() !== addr('cc')) throw new Error(`Cc header ${email.headers.cc}`)
      if (email.headers.bcc) throw new Error('a Bcc header went out')
      if (!addressesOf(email.headers['x-verify-envelope-to']).includes(addr('bcc'))) throw new Error('the Bcc address was not sent to')
      const body = html(email)
      for (const part of [`${tag} body`, '<strong>bold part</strong>', `${tag} signature`]) {
        if (!body.includes(part)) {
          // What left and what the editor held, so an intermittent miss can be read, not guessed.
          const at = body.indexOf('bold')
          const sent = at === -1 ? body.slice(0, 400) : body.slice(Math.max(0, at - 150), at + 150)
          throw new Error(`the sent body lacks "${part}"; sent: ${JSON.stringify(sent)}; the editor held: ${JSON.stringify(composedHtml)}`)
        }
      }
      if (!email.parts.some((part) => part.filename === path.basename(attachment) && part.text.includes(`${tag} attached text`))) {
        throw new Error('the file was not attached')
      }
      await dismissToasts()
      await shot(page, 'lead-email-sent')
    })

    await step('a saved template: the picker lists it, applying it renders subject and body for the lead, sent and received', async () => {
      await newEmail()
      await page.click('[data-testid="email-box"] button[aria-label="Insert Email Template"]')
      await page.waitForSelector('[data-testid="email-template-picker"]', { visible: true, timeout: 10000 })
      await page.type('[data-testid="email-template-picker"] input', tag)
      await page.waitForFunction(
        (name) => [...document.querySelectorAll('[data-testid="email-template-card"]')].some((c) => c.innerText.includes(name)),
        { timeout: 10000 },
        records.template,
      )
      await shot(page, 'lead-email-template-picker')
      await page.evaluate(
        (name) => [...document.querySelectorAll('[data-testid="email-template-card"]')].find((c) => c.innerText.includes(name)).click(),
        records.template,
      )
      await page.waitForFunction((subject) => document.querySelector('#email-subject').value === subject, { timeout: 10000 }, subjects.template)
      await page.waitForFunction(
        (text) => document.querySelector('[data-testid="email-box"] .ProseMirror').innerText.includes(text),
        { timeout: 5000 },
        `Hello ${lead.first_name}, ${tag} template body`,
      )
      if (await page.$('[data-testid="email-template-picker"]')) throw new Error('the picker stayed open')
      await send()
      await waitForToast('Email sent')
      await entryWith(subjects.template)
      const email = await received(subjects.template)
      if (!html(email).includes(`Hello ${lead.first_name}, ${tag} template body`)) throw new Error('the template body did not go out')
      await dismissToasts()
    })

    await step('a received email shows in the thread (sender, To, CC) and in the Activity feed', async () => {
      await api.request('POST', '/api/v1/communications/', {
        communication_type: 'Communication',
        communication_medium: 'Email',
        sent_or_received: 'Received',
        reference_doctype: 'CRM Lead',
        reference_name: lead.name,
        subject: subjects.received,
        content: `<p>${tag} received body</p><div class="gmail_quote"><p>${tag} older quoted text</p></div>`,
        sender: addr('sender'),
        sender_full_name: `${tag} Sender`,
        recipients: `${meEmail}, ${addr('other')}`,
        cc: addr('cc2'),
      })
      await openRecord('leads', lead.name)
      await entryWith(subjects.received)
      const text = await page.evaluate(
        (subject) =>
          [...document.querySelectorAll('[data-testid="email-entry"]')]
            .find((e) => e.querySelector('[data-testid="email-subject"]').innerText.trim() === subject)
            .innerText.replace(/\s+/g, ' '),
        subjects.received,
      )
      for (const part of [`${tag} Sender`, `<${addr('sender')}>`, `To: ${meEmail}, ${addr('other')}`, `CC: ${addr('cc2')}`]) {
        if (!text.replace(/\s/g, '').includes(part.replace(/\s/g, ''))) throw new Error(`the entry lacks "${part}": ${text}`)
      }
      const frame = await page.evaluate((subject) => {
        const entry = [...document.querySelectorAll('[data-testid="email-entry"]')].find(
          (e) => e.querySelector('[data-testid="email-subject"]').innerText.trim() === subject,
        )
        const doc = entry.querySelector('iframe').contentDocument
        return { text: doc.body.innerText, folds: doc.querySelectorAll('.replied-content .collapse').length }
      }, subjects.received)
      if (!frame.text.includes(`${tag} received body`) || frame.folds !== 1 || frame.text.includes('older quoted text')) {
        throw new Error(`the body frame shows ${JSON.stringify(frame)}`)
      }
      await shot(page, 'lead-email-received')
      await page.click('[data-tab="activity"]')
      await entryWith(subjects.received)
      await page.click('[data-tab="emails"]')
      await entryWith(subjects.received)
    })

    await step('Reply: To the sender, "Re:" subject and the quote prefilled; sent and received', async () => {
      await clickInEntry(subjects.received, 'Reply')
      await boxOpen()
      const to = await chips('email-to')
      if (to.join() !== addr('sender')) throw new Error(`To ${to.join()}`)
      const subject = await page.$eval('#email-subject', (el) => el.value)
      if (subject !== `Re: ${subjects.received}`) throw new Error(`subject "${subject}"`)
      const quote = await page.$eval('[data-testid="email-box"] .ProseMirror blockquote', (el) => el.innerText)
      if (!quote.includes(`${tag} received body`)) throw new Error(`quote "${quote}"`)
      await page.keyboard.type(`${tag} my reply`)
      await shot(page, 'lead-email-reply')
      await send()
      await waitForToast('Email sent')
      const email = await received(`Re: ${subjects.received}`)
      if (addressesOf(email.headers.to).join() !== addr('sender')) throw new Error(`To header ${email.headers.to}`)
      const body = html(email)
      if (!body.includes(`${tag} my reply`) || !/<blockquote>[\s\S]*received body/.test(body)) throw new Error('the reply body is not as written')
      await dismissToasts()
    })

    await step('Reply All: To the sender, Cc the original Cc and the other recipients; sent and received', async () => {
      await page.reload({ waitUntil: 'domcontentloaded' })
      await settled()
      await entryWith(subjects.received)
      await clickInEntry(subjects.received, 'Reply All')
      await boxOpen()
      const cc = await chips('email-cc')
      if (cc.join() !== [addr('cc2'), meEmail, addr('other')].join()) throw new Error(`Cc ${cc.join()}`)
      if ((await chips('email-to')).join() !== addr('sender')) throw new Error('To is not the sender')
      await page.keyboard.type(`${tag} reply all`)
      await send()
      await waitForToast('Email sent')
      const deadline = Date.now() + 30000
      let email = null
      while (!email && Date.now() < deadline) {
        email = emailsInLog(readFileSync(logFile, 'utf8')).find((e) => html(e).includes(`${tag} reply all`)) ?? null
        if (!email) await sleep(500)
      }
      if (!email) throw new Error('the catcher received no reply-all')
      const ccSent = addressesOf(email.headers.cc)
      for (const address of [addr('cc2'), addr('other')]) {
        if (!ccSent.includes(address)) throw new Error(`Cc header ${email.headers.cc}`)
      }
      await dismissToasts()
    })

    await step('a hostile received email renders inert in a sandboxed frame; the sanitiser refuses every hostile sample', async () => {
      let dialogs = 0
      const onDialog = async (dialog) => {
        dialogs++
        await dialog.dismiss()
      }
      page.on('dialog', onDialog)
      try {
        await api.request('POST', '/api/v1/communications/', {
          communication_type: 'Communication',
          communication_medium: 'Email',
          sent_or_received: 'Received',
          reference_doctype: 'CRM Lead',
          reference_name: lead.name,
          subject: subjects.hostile,
          content:
            `<p>${tag} hostile body</p><script>window.__zzMailXss=1;parent.__zzMailXss=1</script>` +
            '<img src="x" onerror="parent.__zzMailXss=2"><svg onload="parent.__zzMailXss=3"></svg>' +
            `<a id="zz-js" href="javascript:parent.__zzMailXss=4">${tag} js link</a>` +
            '<form action="https://evil.example.org/"><input name="p"></form>',
          sender: addr('hostile'),
          sender_full_name: `${tag} Hostile`,
          recipients: meEmail,
        })
        await openRecord('leads', lead.name)
        await entryWith(subjects.hostile)
        await sleep(800)
        const frame = await page.evaluate((subject) => {
          const entry = [...document.querySelectorAll('[data-testid="email-entry"]')].find(
            (e) => e.querySelector('[data-testid="email-subject"]').innerText.trim() === subject,
          )
          const iframe = entry.querySelector('iframe')
          const doc = iframe.contentDocument
          const all = [...doc.querySelectorAll('*')]
          return {
            sandbox: iframe.getAttribute('sandbox'),
            csp: doc.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content') ?? '',
            scripts: doc.querySelectorAll('script').length,
            handlers: all.filter((el) => [...el.attributes].some((a) => a.name.toLowerCase().startsWith('on'))).length,
            jsLinks: all.filter((el) => /^\s*javascript:/i.test(el.getAttribute('href') ?? '')).length,
            forms: doc.querySelectorAll('form, input:not(.replyCollapser)').length,
            text: doc.body.innerText,
          }
        }, subjects.hostile)
        if (/allow-scripts/.test(frame.sandbox ?? 'missing') || frame.sandbox === null) throw new Error(`sandbox "${frame.sandbox}"`)
        if (!frame.csp.includes("default-src 'none'")) throw new Error(`policy "${frame.csp}"`)
        if (frame.scripts || frame.handlers || frame.jsLinks || frame.forms) throw new Error(`not inert: ${JSON.stringify(frame)}`)
        if (!frame.text.includes(`${tag} hostile body`)) throw new Error('the hostile email did not render')
        const iframe = await page.evaluateHandle((subject) => {
          const entry = [...document.querySelectorAll('[data-testid="email-entry"]')].find(
            (e) => e.querySelector('[data-testid="email-subject"]').innerText.trim() === subject,
          )
          return entry.querySelector('iframe')
        }, subjects.hostile)
        const inner = await iframe.asElement().contentFrame()
        await inner.click('#zz-js')
        await sleep(500)
        const flag = await page.evaluate(() => window.__zzMailXss ?? null)
        if (flag !== null || dialogs) throw new Error(`something ran: flag ${flag}, dialogs ${dialogs}`)

        const samples = await page.evaluate(async (list) => {
          const { sanitizeEmailHtml, foldQuotedReplies } = await import('/src/components/emailHtml.ts')
          return list.map((sample) => {
            const out = foldQuotedReplies(sanitizeEmailHtml(sample))
            const holder = document.createElement('template')
            holder.innerHTML = out
            const all = [...holder.content.querySelectorAll('*')]
            const bad = []
            if (holder.content.querySelector('script, iframe, frame, object, embed, form, button, select, textarea, base, link, meta')) bad.push('tag')
            if (holder.content.querySelector('input:not(.replyCollapser)')) bad.push('input')
            for (const el of all) {
              for (const attribute of el.attributes) {
                const name = attribute.name.toLowerCase()
                const value = attribute.value.replace(/[\s\u0000-\u001f]/g, '').toLowerCase()
                if (name.startsWith('on')) bad.push(name)
                if (['href', 'src', 'xlink:href', 'action', 'formaction', 'data'].includes(name) && /^(javascript|vbscript|data:text\/html)/.test(value)) bad.push(`${name}=${value}`)
              }
              const link = el.hasAttribute('href') || el.hasAttribute('xlink:href')
              if (link && (el.getAttribute('target') !== '_blank' || !/noopener/.test(el.getAttribute('rel') ?? ''))) bad.push(`link opens in the frame: ${el.outerHTML}`)
            }
            return { sample, bad }
          })
        }, EMAIL_HOSTILE_SAMPLES)
        const failed = samples.filter((sample) => sample.bad.length)
        if (failed.length) throw new Error(`the sanitiser kept: ${JSON.stringify(failed)}`)
        if ((await page.evaluate(() => window.__zzMailXss ?? null)) !== null) throw new Error('a sample ran while being sanitised')
      } finally {
        page.off('dialog', onDialog)
      }
    })

    await step('an email from the deal: sent, in the deal\'s thread, received', async () => {
      await openRecord('deals', records.deal.name)
      await newEmail()
      await addRecipient('email-to', addr('dealto'), addr('dealto'))
      await setSubject(subjects.deal)
      await page.click('[data-testid="email-box"] .ProseMirror')
      await page.keyboard.type(`${tag} deal body`)
      await send()
      await waitForToast('Email sent')
      await entryWith(subjects.deal)
      const email = await received(subjects.deal)
      if (addressesOf(email.headers.to).join() !== addr('dealto')) throw new Error(`To header ${email.headers.to}`)
      await dismissToasts()
      await shot(page, 'deal-email-sent')
    })

    await step('with no outgoing account, Send shows the backend\'s sentence', async () => {
      await removeAccount(api)
      await openRecord('leads', lead.name)
      await newEmail()
      await setSubject(subjects.noAccount)
      await page.click('[data-testid="email-box"] .ProseMirror')
      await page.keyboard.type(`${tag} not sent`)
      await send()
      await waitForToast(NO_ACCOUNT)
      // The toast turns from "Sending email..." into the refusal; the picture waits for it to settle.
      await sleep(800)
      await shot(page, 'lead-email-no-account')
      await dismissToasts()
    }, { expect: [{ status: 417, path: `/api/v1/leads/${lead.name}/send-email/` }] })
  } finally {
    await step('remove the test records, the templates, the emails and the mail catcher', async () => {
      try {
        await runOwnCleanups(forgets)
      } finally {
        await api?.close()
        await mine?.close()
      }
    })
  }
}
