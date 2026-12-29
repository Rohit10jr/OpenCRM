/**
 * The small findings of the 26 Dec review (docs/react/REVIEW_2.md, "small fixes, together"), per
 * user (`react/review-fixes-3`): one function per finding below, each with steps that failed before
 * the finding's fix. The keyboard of the getting-started panel (6.3) is in `pages-welcome-errors`,
 * which puts the stored checklist back.
 *
 * Every record is named `ZZ verify review3 <user> …` (`TEMPLATE_PREFIX` for the template), made
 * through the API as Administrator; the group removes them at the end and on a signal, and the
 * start-of-run sweep (`cleanup.mjs`) knows them all.
 *
 * A comment, an email, an upload, an invitation or a hierarchy node a step needs only to be under
 * way or refused is answered inside the browser (`intercept`) and never reaches the backend.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { restoreUser, snapshotUser } from '../account-data.mjs'
import { refusalBody } from '../calls-data.mjs'
import { removeTestFiles } from '../attachments-data.mjs'
import { backendShell } from '../backend-shell.mjs'
import { addCleanup, runOwnCleanups } from '../cleanup.mjs'
import { TEMPLATE_PREFIX, removeTestTemplates } from '../email-telephony-data.mjs'
import { apiSession } from '../leads-data.mjs'
import { CALL_PREFIX } from '../pages-data.mjs'
import { TINY_PNG } from '../settings-data.mjs'
import { closeUserMenu, openUserMenu } from '../shell-ui.mjs'

const FILE = 'zz-verify-att-review3'
const REMOVE_FILE_LINES = `
from activities.models import Comment
Comment.objects.filter(reference_doctype="Comment", content__contains="${FILE}").delete()
`

export const name = 'review-fixes-3'
export const signedIn = true

const PREFIX = 'ZZ verify review3'
const REFUSED = 'ZZ verify review3: the backend refuses this'
const refusal = { status: 417, body: refusalBody(REFUSED) }

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const q = (value) => encodeURIComponent(typeof value === 'string' ? value : JSON.stringify(value))

export async function until(what, check, timeout = 15000) {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    const answer = await check()
    if (answer) return answer
    await sleep(50)
  }
  throw new Error(`${what} did not happen within ${timeout} ms`)
}

/**
 * Requests matching `pattern`, answered in the browser: `answer(request)` gives `{status, body}`
 * (or a promise of one), or nothing to let the request go on. `seen` holds each request. With
 * `stage` `Response` the server has done its work and its answer is what waits.
 */
export async function intercept(page, pattern, answer, stage = 'Request') {
  const cdp = await page.createCDPSession()
  const seen = []
  await cdp.send('Fetch.enable', { patterns: [{ urlPattern: pattern, requestStage: stage }] })
  cdp.on('Fetch.requestPaused', async ({ requestId, request }) => {
    seen.push(request)
    const reply = await answer(request, seen.length)
    if (!reply) return void cdp.send('Fetch.continueRequest', { requestId }).catch(() => {})
    await cdp
      .send('Fetch.fulfillRequest', {
        requestId,
        responseCode: reply.status,
        responseHeaders: [{ name: 'Content-Type', value: 'application/json' }],
        body: Buffer.from(JSON.stringify(reply.body ?? {})).toString('base64'),
      })
      .catch(() => {})
  })
  return {
    seen,
    stop: async () => {
      await cdp.send('Fetch.disable').catch(() => {})
      await cdp.detach().catch(() => {})
    },
  }
}


/**
 * An `intercept` whose requests wait until `release(reply)`; a reply of null lets them go on. One
 * still waiting at `stop`, a failed step's, is refused: let go on, it would be stored.
 */
async function hold(page, pattern, wanted = () => true) {
  let release
  const answer = new Promise((resolve) => (release = resolve))
  const held = await intercept(page, pattern, (request) => (wanted(request) ? answer : null))
  return {
    count: () => held.seen.filter(wanted).length,
    release,
    stop: async () => {
      release(refusal)
      await sleep(100)
      await held.stop()
    },
  }
}
const isPost = (request) => request.method === 'POST'

export async function run(ctx) {
  const { page, BASE, step, user, userFor } = ctx
  const admin = userFor('administrator')
  const tag = `${PREFIX} ${user.key}`
  const forgets = []
  const number = `${CALL_PREFIX}93${['administrator', 'sales-manager', 'sales-user'].indexOf(user.key)}`
  const folder = mkdtempSync(path.join(os.tmpdir(), 'verify-downloads-review3-'))

  const removeOwn = async (session) => {
    const rows = async (resource, field, prefix = tag) =>
      ((await session.request('GET', `/api/v1/${resource}/?filters=${q({ [field]: ['like', `${prefix}%`] })}&fields=${q(['name'])}&limit_page_length=0`)) ?? []).map((r) => r.name)
    for (const view of await rows('view-settings', 'label')) await session.request('DELETE', `/api/v1/view-settings/${view}/`)
    await removeTestTemplates(session, `${TEMPLATE_PREFIX} review3 ${user.key}`)
    for (const [resource, field, prefix] of [['call-logs', 'from', number], ['leads', 'first_name'], ['notes', 'title'], ['tasks', 'title'], ['contacts', 'first_name']]) {
      const items = await rows(resource, field, prefix)
      if (!items.length) continue
      const result = await session.request('POST', `/api/v1/${resource}/bulk-delete/`, { items, delete_linked: true })
      if (result?.failed?.length) throw new Error(`${resource} not deleted: ${result.failed.map((f) => `${f.name} (${f.message})`).join(', ')}`)
    }
    // The comment's file outlives the comment, and so does the line the timeline keeps for it.
    await removeTestFiles(session, FILE)
    // A photo the Profile step sent, had it been let through: `settings-shell` uploads the same picture.
    await removeTestFiles(session, 'zz-review3')
    backendShell(REMOVE_FILE_LINES)
  }
  const asAdmin = async (work) => {
    const session = await apiSession(BASE, admin)
    try {
      return await work(session)
    } finally {
      await session.close()
    }
  }

  const t = {
    ...ctx,
    tag,
    folder,
    isAdmin: user.key === 'administrator',
    isManager: user.key !== 'sales-user',
    me: user.key === 'administrator' ? 'Administrator' : user.username,
    asAdmin,
    open: (to) => page.goto(`${BASE}${to}`, { waitUntil: 'domcontentloaded' }),
    openLead: async (tab) => {
      await page.goto(`${BASE}/leads/${t.lead}`, { waitUntil: 'domcontentloaded' })
      await page.waitForSelector(`[data-tab="${tab}"]`, { timeout: 20000 })
      await page.click(`[data-tab="${tab}"]`)
    },
    /** Click the first element of `selector` whose text starts with `label`. */
    clickText: async (selector, label) => {
      const find = (sel, text) => [...document.querySelectorAll(sel)].find((el) => el.innerText.trim().startsWith(text))
      await page.waitForFunction(find, { timeout: 15000 }, selector, label)
      await page.evaluate(`(${find})(${JSON.stringify(selector)}, ${JSON.stringify(label)}).click()`)
    },
    /** Put the focus on `selector` and press `key`, as a keyboard user who tabbed there. */
    press: async (selector, key = 'Enter') => {
      await page.waitForSelector(selector, { timeout: 15000 })
      await page.focus(selector)
      await page.keyboard.press(key)
    },
    see: (text, selector = 'body') =>
      page.waitForFunction((sel, wanted) => [...document.querySelectorAll(sel)].some((el) => el.innerText.includes(wanted)), { timeout: 15000 }, selector, text),
    dialogs: () => page.$$eval('[role="dialog"]', (els) => els.map((el) => el.querySelector('h2')?.innerText.trim())),
    file: (fileName, content) => {
      const target = path.join(folder, fileName)
      writeFileSync(target, content)
      return target
    },
  }

  await step('set up: a lead with a task, a note, a file and a recorded call; a contact with two emails; a template (API)', () =>
    asAdmin(async (api) => {
      await removeOwn(api)
      forgets.push(addCleanup('the review-fixes-3 test records', () => asAdmin(removeOwn)))
      const lead = (await api.request('POST', '/api/v1/leads/', { first_name: `${tag} lead`, status: 'New', lead_owner: t.me, email: `zz-verify-review3-${user.key}@example.com`, mobile_no: number })).name
      const about = { reference_doctype: 'CRM Lead', reference_docname: lead }
      t.task = String((await api.request('POST', '/api/v1/tasks/', { title: `${tag} task`, status: 'Todo', priority: 'Low', assigned_to: t.me, ...about })).name)
      t.note = String((await api.request('POST', '/api/v1/notes/', { title: `${tag} note`, content: '<p>words</p>', ...about })).name)
      t.call = (
        await api.request('POST', '/api/v1/call-logs/', {
          type: 'Incoming',
          from: number,
          to: `${number}9`,
          status: 'Completed',
          duration: 30,
          receiver: t.me,
          recording_url: 'https://example.com/zz-verify-recording.mp3',
          ...about,
        })
      ).name
      const form = new FormData()
      form.append('file', new Blob(['words']), `${FILE}.txt`)
      form.append('doctype', 'CRM Lead')
      form.append('docname', lead)
      form.append('is_private', '1')
      const file = await api.upload('/api/v1/leads/upload/', form)
      t.attachment = file.name
      t.attachmentUrl = file.file_url
      t.contact = (
        await api.request('POST', '/api/v1/contacts/', {
          first_name: `${tag} person`,
          email_ids: [
            { email_id: `zz-review3-${user.key}-first@example.com`, is_primary: 1 },
            { email_id: `zz-review3-${user.key}-second@example.com`, is_primary: 0 },
          ],
        })
      ).name
      t.template = `${TEMPLATE_PREFIX} review3 ${user.key}`
      await api.request('POST', '/api/v1/email-templates/', { name: t.template, subject: t.template, response: `<p>${tag} text</p>`, enabled: 1, reference_doctype: 'CRM Lead' })
      const before = await snapshotUser(api, t.me)
      forgets.push(addCleanup(`${t.me}'s own row`, () => asAdmin((session) => restoreUser(session, t.me, before))))
      t.lead = lead
    }))
  try {
    if (t.lead) for (const finding of FINDINGS) await finding(t)
  } finally {
    await step('remove the test records', () => runOwnCleanups(forgets))
    rmSync(folder, { recursive: true, force: true })
  }
}
/** CRM Settings as stored, with the hierarchy on, answered in the browser: nothing is changed. */
async function hierarchyOn(t) {
  const settings = await t.asAdmin((api) => api.request('GET', '/api/v1/crm-settings/'))
  return intercept(t.page, '*/api/v1/crm-settings/*', (request) =>
    request.method === 'GET' ? { status: 200, body: { message: { ...settings, enable_sales_hierarchy: 1 }, data: { ...settings, enable_sales_hierarchy: 1 } } } : null,
  )
}


// ------------------------------------------------------------------ 2.6

/** The buttons inside a contact's email row, and the assignees box, from the keyboard. */
async function rowKeys(t) {
  const { page, step, shot } = t
  await step('2.6 Enter on Edit in a contact’s email row edits it, and does not make it the primary one', async () => {
    const list = '[data-testid="contact-email-list"]'
    const writes = await intercept(page, '*/api/v1/contacts/*', (request) => (request.method === 'GET' ? null : refusal))
    try {
      await t.open(`/contacts/${encodeURIComponent(t.contact)}`)
      await page.waitForSelector('[data-testid="contact-email"]', { timeout: 20000 })
      await page.click('[data-testid="contact-email"]')
      const second = `${list} [data-value="zz-review3-${t.user.key}-second@example.com"]`
      await t.press(`${second} button[aria-label="Edit"]`)
      await page.waitForSelector(`${second} input`, { timeout: 5000 })
      const written = writes.seen.filter((request) => request.method !== 'GET').length
      if (written) throw new Error(`${written} write(s) sent`)
      await shot(page, 'review3-2-6-edit')
    } finally {
      await writes.stop()
    }
  })
  await step('2.6 Enter on the assignees box opens its search, Enter again closes it', async () => {
    await t.openLead('comments')
    await page.waitForFunction(() => document.querySelector('[data-testid="assign-to"]')?.innerText.trim() !== 'Assign To', { timeout: 15000 })
    await page.click('[data-testid="assign-to"]')
    await t.press('[data-testid="assignees"]')
    await page.waitForSelector('[data-testid="assign-picker"]', { timeout: 5000 })
    await shot(page, 'review3-2-6-assignees')
    await t.press('[data-testid="assignees"]', 'Space')
    await page.waitForSelector('[data-testid="assign-picker"]', { hidden: true, timeout: 5000 })
    await page.keyboard.press('Escape')
  })
}

// ------------------------------------------------------------------ 3.4

/** A button inside a task, note, attachment or call does its own thing from the keyboard; the row still opens. */
async function activityKeys(t) {
  const { page, step, shot } = t
  const noDialog = async (what) => {
    await sleep(500)
    const open = await t.dialogs()
    if (open.length) throw new Error(`${what} also opened ${open.join(', ')}`)
  }
  await step('3.4 Enter on a task’s status button and on a status opens no task; on the row it does', async () => {
    await t.openLead('tasks')
    const row = `[data-task="${t.task}"]`
    await t.press(`${row} [role="button"]`)
    await page.waitForSelector('[role="dialog"]', { visible: true, timeout: 5000 })
    await page.keyboard.press('Escape')
    await page.waitForSelector('[role="dialog"]', { hidden: true, timeout: 5000 })
    await t.press(`${row} [data-task-status-button]`)
    await page.waitForSelector('[role="menuitem"]', { visible: true, timeout: 5000 })
    await noDialog('the status button')
    await shot(page, 'review3-3-4-task')
    // The first status is the focused one: the change is refused in the browser, the menu's key is the point.
    const writes = await intercept(page, `*/api/v1/tasks/${t.task}/*`, (request) => (request.method === 'GET' ? null : { status: 200, body: { message: {} } }))
    try {
      await page.keyboard.press('ArrowDown')
      await page.keyboard.press('Enter')
      await noDialog('a status')
    } finally {
      await writes.stop()
    }
  })
  await step('3.4 Enter on a note’s menu opens no note; on the row it does', async () => {
    await t.openLead('notes')
    await t.press(`[data-note="${t.note}"] button[aria-haspopup="menu"]`)
    await page.waitForSelector('[role="menuitem"]', { visible: true, timeout: 5000 })
    await noDialog('the menu button')
    await page.keyboard.press('Escape')
    await page.waitForSelector('[role="menu"]', { hidden: true, timeout: 5000 })
    await t.press(`[role="button"]:has([data-note="${t.note}"])`)
    await page.waitForSelector('[role="dialog"]', { visible: true, timeout: 5000 })
  })
  await step('3.4 Enter on an attachment’s privacy button asks, and does not open the file', async () => {
    await t.openLead('attachments')
    await page.evaluate(() => {
      window.zzOpened = []
      window.open = (url) => (window.zzOpened.push(String(url)), null)
    })
    await t.press(`[data-attachment="${t.attachment}"] [data-testid="attachment-privacy"]`)
    await page.waitForSelector('[role="dialog"]', { visible: true, timeout: 5000 })
    const opened = await page.evaluate(() => window.zzOpened)
    if (opened.length) throw new Error(`${opened.length} tab(s) opened`)
    await page.keyboard.press('Escape')
    await page.waitForSelector('[role="dialog"]', { hidden: true, timeout: 5000 })
    await t.press(`[data-attachment="${t.attachment}"]`)
    if ((await page.evaluate(() => window.zzOpened.length)) !== 1) throw new Error('Enter on the row did not open the file')
  })
  await step('3.4 Enter on a call’s Listen opens no call; on the card it does', async () => {
    const recording = await intercept(page, '*call-recordings*', () => ({ status: 404 }))
    try {
      await t.openLead('calls')
      const details = await intercept(page, `*/api/v1/call-logs/${t.call}/details/*`, () => new Promise(() => {}))
      try {
        await t.press(`[data-call="${t.call}"] [data-testid="call-listen"]`)
        await t.see('Hide Recording', `[data-call="${t.call}"]`)
        await noDialog('Listen')
        await t.press(`[data-call="${t.call}"] [data-testid="call-card"]`)
        await page.waitForSelector('[role="dialog"]', { visible: true, timeout: 5000 })
      } finally {
        await details.stop()
      }
    } finally {
      await recording.stop()
    }
  })
}

// ------------------------------------------------------------------ 6.3

/** A card on the Notes page is reached and opened from the keyboard. */
async function noteCard(t) {
  const { page, step, shot } = t
  await step('6.3 a note card on the Notes page takes the focus, and Enter opens it', async () => {
    await t.open('/notes/view')
    await t.press(`[data-testid="note-cards"] [data-note="${t.note}"]`)
    await page.waitForSelector('[role="dialog"]', { visible: true, timeout: 5000 })
    await shot(page, 'review3-6-3-note')
  })
}

// ------------------------------------------------------------ 3.6, 3.11

/** Send waits for a file on its way and is sent once; what is written meanwhile stays. */
async function sendOnce(t) {
  const { page, step, shot, tag } = t
  const uploaded = { status: 200, body: { message: { name: 'zz-review3', file_name: 'zz-review3.txt', file_url: '/private/files/zz-review3.txt' } } }
  const boxes = [
    { what: 'comment', box: '[data-testid="comment-box"]', open: '[data-testid="open-comment-box"]', send: '[data-testid="comment-submit"]', file: '[data-testid="comment-file"]', route: `*/api/v1/leads/${t.lead}/comments/*` },
    { what: 'email', box: '[data-testid="email-box"]', label: 'Reply', send: '[data-testid="email-send"]', file: '[data-testid="email-file"]', route: `*/api/v1/leads/${t.lead}/send-email/*` },
  ]
  for (const b of boxes) {
    const editor = `${b.box} .ProseMirror`
    const disabled = (selector) => page.$eval(selector, (el) => el.disabled)
    const reopen = async () => {
      if (!(await page.$eval(editor, (el) => Boolean(el.offsetParent)).catch(() => false))) await (b.open ? page.click(b.open) : t.clickText('button', b.label))
      await page.waitForSelector(editor, { visible: true, timeout: 15000 })
    }
    await step(`3.6 the ${b.what} waits for a file still uploading, and is sent once; a line written while it is sent stays`, async () => {
      await t.openLead('comments')
      await reopen()
      await page.click(editor)
      await page.keyboard.type(`${tag} first`)
      const upload = await hold(page, '*/upload/*', isPost)
      const sent = await hold(page, b.route, isPost)
      try {
        await (await page.$(b.file)).uploadFile(t.file('zz-review3.txt', 'words'))
        await until('the upload', () => upload.count())
        if (!(await disabled(b.send))) throw new Error('Send is offered while the file is on its way')
        await shot(page, `review3-3-6-${b.what}-uploading`)
        upload.release(uploaded)
        await page.waitForFunction((sel) => !document.querySelector(sel).disabled, { timeout: 10000 }, b.send)
        await page.click(b.send)
        await until('the send', sent.count)
        await reopen()
        if (!(await disabled(b.send))) throw new Error('Send is offered again before the first is answered')
        await page.click(editor)
        await page.keyboard.press('End')
        await page.keyboard.type(' and more')
        await sleep(300)
        sent.release({ status: 200, body: { message: { name: 'zz-review3' } } })
        await page.waitForFunction((box) => !document.querySelector(`${box} [data-testid="attachment-item"]`), { timeout: 10000 }, b.box)
        await sleep(300)
        const text = await page.$eval(editor, (el) => el.innerText)
        if (!text.includes('and more')) throw new Error(`the box holds ${JSON.stringify(text)}`)
        if (sent.count() !== 1) throw new Error(`${sent.count()} sent`)
      } finally {
        await upload.stop()
        await sent.stop()
      }
    })
  }
}

// ------------------------------------------------------------------ 3.7

/** What is typed in the WhatsApp box while a message is on its way is not lost: the box does not take it. */
async function whatsappTyping(t) {
  const { page, step, shot } = t
  const input = '[data-testid="whatsapp-input"]'
  await step('3.7 the WhatsApp box takes no text while a message is on its way, keeps the focus, and is empty after', async () => {
    const enabled = await intercept(page, '*/api/v1/whatsapp/enabled/*', () => ({ status: 200, body: { message: true } }))
    const sent = await hold(page, '*/api/v1/*whatsapp*', isPost)
    try {
      await t.openLead('whatsapp')
      await page.waitForSelector(input, { visible: true, timeout: 15000 })
      await page.click(input)
      await page.keyboard.type('one')
      await page.keyboard.press('Enter')
      await until('the message', sent.count)
      await page.keyboard.type('two')
      const during = await page.$eval(input, (el) => ({ text: el.value, focused: document.activeElement === el }))
      if (during.text !== 'one' || !during.focused) throw new Error(`while sending: ${JSON.stringify(during)}`)
      await shot(page, 'review3-3-7-sending')
      sent.release({ status: 200, body: { message: 'zz-review3' } })
      await page.waitForFunction((sel) => document.querySelector(sel).value === '', { timeout: 10000 }, input)
      // A sent message takes the focus from the box, as in Vue.
      await page.click(input)
      await page.keyboard.type('two')
      if ((await page.$eval(input, (el) => el.value)) !== 'two') throw new Error('the box takes no text after the answer')
    } finally {
      await sent.stop()
      await enabled.stop()
    }
  })
}

// ------------------------------------------------------------------ 4.5

/** Two quick Enters in Create View make one view. */
async function viewOnce(t) {
  const { page, step, shot, tag } = t
  await step('4.5 Enter twice in Create View sends one view', async () => {
    const made = await hold(page, '*/api/v1/view-settings/create-view/*', isPost)
    try {
      await t.open('/leads/view/list')
      await page.waitForSelector('[data-testid="view-picker"]', { timeout: 20000 })
      await page.waitForNetworkIdle({ idleTime: 600, timeout: 15000 }).catch(() => {})
      await page.click('[data-testid="view-picker"]')
      await t.clickText('[data-testid="view-menu"] [role="menuitem"]', 'Create View')
      await page.waitForSelector('[data-testid="view-modal"] input[aria-label="View Name"]', { visible: true, timeout: 5000 })
      await page.click('[data-testid="view-modal"] input[aria-label="View Name"]', { count: 3 })
      await page.keyboard.type(`${tag} once`)
      await page.keyboard.press('Enter')
      await until('the view', made.count)
      await page.keyboard.press('Enter')
      await sleep(400)
      if (made.count() !== 1) throw new Error(`${made.count()} views sent`)
      await shot(page, 'review3-4-5-saving')
      made.release(null)
      await page.waitForSelector('[data-testid="view-modal"]', { hidden: true, timeout: 10000 })
    } finally {
      await made.stop()
    }
  })
}

// ------------------------------------------------------------- 5.7, 5.8

const PROFILE_NAME = '[data-testid="profile-name-input"]'

/** Ctrl+S twice sends one save; nothing is stored, the answer being a refusal. */
async function saveOnce(t) {
  const { page, step, shot } = t
  const route = `/api/v1/users/${encodeURIComponent(t.me)}/`
  const pages = [
    {
      what: 'Profile',
      to: '/settings/profile',
      change: async () => {
        await page.waitForSelector('[data-testid="profile-name-edit"]', { timeout: 20000 })
        await page.click('[data-testid="profile-name-edit"]')
        await page.waitForSelector(PROFILE_NAME, { visible: true, timeout: 5000 })
        await page.click(PROFILE_NAME, { count: 3 })
        await page.keyboard.type('Zz Review Three')
      },
    },
    {
      what: 'Preferences',
      to: '/settings/preferences',
      change: async () => {
        await page.waitForSelector('[data-testid="preference-time_zone"] button', { timeout: 20000 })
        await page.click('[data-testid="preference-time_zone"] button')
        await page.waitForSelector('[data-field-picker] [data-value="Asia/Tokyo"]', { timeout: 10000 })
        await page.click('[data-field-picker] [data-value="Asia/Tokyo"]')
      },
    },
    {
      what: 'Emails & Signature',
      to: '/settings/profile/email',
      change: async () => {
        await page.waitForSelector('[data-testid="email-signature"] .ProseMirror', { visible: true, timeout: 20000 })
        await page.click('[data-testid="email-signature"] .ProseMirror')
        await page.keyboard.type('zz')
      },
    },
  ]
  for (const p of pages) {
    await step(
      `5.7 ${p.what}: Ctrl+S twice sends one save`,
      async () => {
        const saves = await hold(page, `*${route}*`, (request) => request.method === 'PATCH')
        try {
          await t.open(p.to)
          await p.change()
          await sleep(300)
          const save = async () => {
            await page.keyboard.down('Control')
            await page.keyboard.press('KeyS')
            await page.keyboard.up('Control')
          }
          await save()
          await until('the save', saves.count)
          await save()
          await sleep(400)
          if (saves.count() !== 1) throw new Error(`${saves.count()} saves sent`)
          if (p.what === 'Profile') await shot(page, 'review3-5-7-saving')
          saves.release(refusal)
          await t.see(REFUSED, '[data-sonner-toast]')
        } finally {
          await saves.stop()
        }
      },
      { expect: [{ status: 417, path: route }] },
    )
  }
}

/** The name box takes no text the photo's save would drop. */
async function nameDuringUpload(t) {
  const { page, step, shot } = t
  await step(
    '5.8 Profile: the name box takes no text while the photo uploads',
    async () => {
      const upload = await hold(page, '*/upload/*', isPost)
      try {
        await t.open('/settings/profile')
        await page.waitForSelector('[data-testid="profile-name-edit"]', { timeout: 20000 })
        const before = await page.$eval('[data-testid="profile-name"]', (el) => el.innerText.trim())
        await page.click('[data-testid="profile-name-edit"]')
        await page.waitForSelector(PROFILE_NAME, { visible: true, timeout: 5000 })
        await (await page.$('[data-testid="profile-photo-file"]')).uploadFile(t.file('zz-review3.png', TINY_PNG))
        await until('the upload', upload.count)
        await page.click(PROFILE_NAME)
        await page.keyboard.type('lost')
        const text = await page.$eval(PROFILE_NAME, (el) => el.value)
        if (text !== before) throw new Error(`the box took ${JSON.stringify(text)}`)
        await shot(page, 'review3-5-8-uploading')
        upload.release(refusal)
        await page.waitForFunction((sel) => !document.querySelector(sel).readOnly, { timeout: 10000 }, PROFILE_NAME)
      } finally {
        await upload.stop()
      }
    },
    { expect: [{ status: 417, path: '/api/v1/users/upload/' }, { status: 417, path: '/api/v1/files/upload/' }] },
  )
}

// ------------------------------------------------------------------ 5.10

/** Two invitations deleted one after the other both stay disabled until each is gone. */
async function invitesDeleting(t) {
  const { page, step, shot } = t
  if (!t.isManager) return
  await step('5.10 two pending invitations deleted together: both rows stay disabled until they are gone', async () => {
    let rows = ['a', 'b'].map((key) => ({ name: `zz-review3-${key}`, email: `zz-review3-${key}@example.com`, role: 'Sales User' }))
    let release
    const answer = new Promise((resolve) => (release = resolve))
    const invitations = await intercept(page, '*/api/v1/invitations/*', (request) =>
      request.method === 'DELETE' ? answer : { status: 200, body: { message: rows, data: rows } },
    )
    const button = (key) => `[data-invite="zz-review3-${key}@example.com"] button`
    try {
      await t.open('/settings/invite')
      await page.waitForSelector(button('a'), { timeout: 20000 })
      await page.click(button('a'))
      await page.click(button('b'))
      await until('both deletes', () => invitations.seen.filter((r) => r.method === 'DELETE').length === 2)
      const states = await Promise.all(['a', 'b'].map((key) => page.$eval(button(key), (el) => el.disabled)))
      if (states.includes(false)) throw new Error(`disabled: ${states.join(', ')}`)
      await shot(page, 'review3-5-10-deleting')
      rows = []
      release({ status: 200, body: { message: 'ok' } })
      await page.waitForSelector('[data-testid="pending-invites"]', { hidden: true, timeout: 10000 })
    } finally {
      release(refusal)
      await sleep(100)
      await invitations.stop()
    }
  })
}

// ------------------------------------------------------------------ 4.8

/** A linked-documents read that is refused says so, and Delete stays closed. */
async function linkedDocsRefused(t) {
  const { page, step, shot } = t
  const path = `/api/v1/leads/${t.lead}/linked-documents/`
  await step(
    '4.8 Delete says why the linked documents could not be read, and is not offered',
    async () => {
      const read = await intercept(page, `*${path}*`, () => refusal)
      try {
        await t.openLead('comments')
        await page.waitForSelector('[data-testid="delete-record"]', { visible: true, timeout: 15000 })
        await page.click('[data-testid="delete-record"]')
        await t.see(REFUSED, '[data-testid="delete-dialog"]')
        const offered = await page.$$eval('[data-testid="delete-dialog"] button', (all) => all.some((b) => b.innerText.trim() === 'Delete' && !b.disabled))
        if (offered) throw new Error('Delete is offered')
        await shot(page, 'review3-4-8-refused')
      } finally {
        await read.stop()
      }
    },
    { expect: [{ status: 417, path }] },
  )
}

// ------------------------------------------------------------------ 5.6

/** A settings list that could not be read says so, instead of "No … Found". */
async function listsRefused(t) {
  const { page, step, shot } = t
  const pages = [
    ['email-templates', '/settings/email-templates', true],
    ['email-accounts', '/settings/email-accounts', t.isManager],
    ['invitations', '/settings/invite', t.isManager],
    ['sales-hierarchies', '/settings/hierarchy', t.isManager],
  ]
  for (const [resource, to, shown] of pages) {
    if (!shown) continue
    await step(
      `5.6 ${to} says that its list could not be read`,
      async () => {
        const on = resource === 'sales-hierarchies' ? await hierarchyOn(t) : null
        const read = await intercept(page, `*/api/v1/${resource}/*`, () => refusal)
        try {
          await t.open(to)
          await t.see(REFUSED, '[role="alert"]')
          const text = await page.evaluate(() => document.body.innerText)
          if (/No .* Found|Add one to get started/.test(text)) throw new Error('the page also says that there is nothing')
          await shot(page, `review3-5-6-${resource}`)
        } finally {
          await read.stop()
          await on?.stop()
        }
      },
      { expect: [{ status: 417, path: `/api/v1/${resource}/` }] },
    )
  }
}

// ------------------------------------------------------------------ 3.8

/** Listen says what it waits for, and that there is nothing to play. */
async function recordingStates(t) {
  const { page, step, shot } = t
  const path = `/api/v1/call-logs/${t.call}/details/`
  await step(
    '3.8 Listen says Loading… while the call is read, and Recording not available when it is refused',
    async () => {
      const details = await hold(page, `*${path}*`)
      try {
        await t.openLead('calls')
        const call = `[data-call="${t.call}"]`
        await page.waitForSelector(`${call} [data-testid="call-listen"]`, { timeout: 15000 })
        await page.click(`${call} [data-testid="call-listen"]`)
        await t.see('Loading…', call)
        details.release(refusal)
        await t.see('Recording not available', call)
        await shot(page, 'review3-3-8-unavailable')
      } finally {
        await details.stop()
      }
    },
    { expect: [{ status: 417, path }] },
  )
}

// ------------------------------------------------------------------ 3.9

/** A text attachment that cannot be read says so; the answer's body is not the file. */
async function textPreview(t) {
  const { page, step, shot } = t
  await step(
    '3.9 a text attachment the server does not give says so, instead of showing the answer as the file',
    async () => {
      await t.asAdmin((api) => api.request('POST', `/api/v1/leads/${t.lead}/comments/`, { content: '<p>with a file</p>', attachments: [t.attachment] }))
      const read = await intercept(page, `*${t.attachmentUrl}*`, () => ({ status: 404, body: { answer: 'not the file' } }))
      try {
        await t.openLead('comments')
        await t.clickText('[data-testid="comment"] [data-testid="attachment-item"] button', FILE)
        await page.waitForSelector('[role="dialog"]', { visible: true, timeout: 5000 })
        await until('the file read', () => read.seen.length)
        await sleep(500)
        const text = await page.$eval('[role="dialog"]', (el) => el.innerText)
        if (text.includes('not the file') || !text.includes('The file could not be opened')) throw new Error(`the dialog reads ${JSON.stringify(text)}`)
        await shot(page, 'review3-3-9-text')
      } finally {
        await read.stop()
      }
    },
    { expect: [{ status: 404, path: t.attachmentUrl }] },
  )
}

// ------------------------------------------------------------------ 5.2

/** The backend adds one address at a time: a refusal reads the list again too. */
async function addRefused(t) {
  const { page, step, shot } = t
  if (!t.isManager) return
  await step(
    '5.2 Add Existing User: a refusal reads the users again',
    async () => {
      const add = await intercept(page, '*/api/v1/users/add-existing/*', () => refusal)
      try {
        await t.open('/settings/users')
        await page.waitForSelector('[data-testid="users-list"]', { timeout: 20000 })
        await page.click('[data-testid="users-new"]')
        await t.clickText('[role="menuitem"]', 'Add Existing User')
        await page.waitForSelector('[data-testid="add-existing-input"]', { visible: true, timeout: 5000 })
        await page.type('[data-testid="add-existing-input"]', 'zz-review3@example.com')
        await page.keyboard.press('Enter')
        const again = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/v1/users/directory/', { timeout: 8000 })
        again.catch(() => {})
        await t.clickText('[data-testid="add-existing-dialog"] button', 'Add')
        await until('the add', () => add.seen.length)
        await again
        await t.see(REFUSED, '[data-sonner-toast]')
        await shot(page, 'review3-5-2-refused')
      } finally {
        await add.stop()
      }
    },
    { expect: [{ status: 417, path: '/api/v1/users/add-existing/' }] },
  )
}

// ------------------------------------------------------------- 5.4, 5.5

const node = (userName, reportsTo = null) => ({ name: `zz-review3-${userName}`, user: userName, full_name: userName, reports_to: reportsTo, is_group: reportsTo ? 0 : 1 })

/** Two nodes answered in the browser: Grace, and Ada under Grace. The stored tree is not touched. */
async function hierarchyRows(page, write) {
  const top = node('grace@example.com')
  const rows = [top, node('ada@example.com', top.name)]
  return intercept(page, '*/api/v1/sales-hierarchies/*', (request) => (request.method === 'GET' ? { status: 200, body: { message: rows, data: rows } } : write(request)))
}

/** A removal that stops half way reads the tree again, and offers neither button while it runs. */
async function hierarchyRemoval(t) {
  const { page, step, shot } = t
  if (!t.isAdmin) return
  await step(
    '5.4 Sales Hierarchy: neither delete button is offered while one runs, and a refused removal reads the tree again',
    async () => {
      let release
      const answer = new Promise((resolve) => (release = resolve))
      const on = await hierarchyOn(t)
      const nodes = await hierarchyRows(page, () => answer)
      const reads = () => nodes.seen.filter((r) => r.method === 'GET').length
      try {
        await t.open('/settings/hierarchy')
        await page.waitForSelector('[data-row="grace@example.com"]', { timeout: 20000 })
        await page.hover('[data-row="grace@example.com"]')
        await page.click('[data-row="grace@example.com"] button[aria-label^="More for"]')
        await page.waitForSelector('[role="menuitem"]', { visible: true, timeout: 5000 })
        await t.clickText('[role="menuitem"]', 'Delete')
        await page.waitForSelector('[data-testid="hierarchy-remove-dialog"]', { visible: true, timeout: 5000 })
        const before = reads()
        await t.clickText('[data-testid="hierarchy-remove-dialog"] button', 'Unlink')
        await until('the removal', () => nodes.seen.some((r) => r.method !== 'GET'))
        const open = await page.$$eval('[data-testid="hierarchy-remove-dialog"] button', (all) => all.filter((b) => !b.disabled && /Delete/.test(b.innerText)).map((b) => b.innerText.trim()))
        if (open.length) throw new Error(`still offered: ${open.join(', ')}`)
        await shot(page, 'review3-5-4-removing')
        release(refusal)
        await t.see(REFUSED, '[data-sonner-toast]')
        await until('the tree read again', () => reads() > before, 8000)
      } finally {
        release(refusal)
        await sleep(100)
        await nodes.stop()
        await on.stop()
      }
    },
    { expect: ['grace@example.com', 'ada@example.com'].map((who) => ({ status: 417, path: `/api/v1/sales-hierarchies/${encodeURIComponent(`zz-review3-${who}`)}/` })) },
  )
}

/** A user removed from the CRM leaves the hierarchy with it: the tree read before is read again. */
async function treeAfterUserRemoved(t) {
  const { page, step } = t
  if (!t.isAdmin) return
  await step('5.5 a user removed on the Users page is asked for again on the Sales Hierarchy page', async () => {
    const on = await hierarchyOn(t)
    const nodes = await hierarchyRows(page, () => null)
    const removal = await intercept(page, '*/api/v1/users/*/remove-crm-roles/*', () => ({ status: 200, body: { message: null } }))
    const go = (to) => page.evaluate((target) => window.history.pushState({}, '', target), to)
    try {
      await t.open('/settings/hierarchy')
      await page.waitForSelector('[data-row="grace@example.com"]', { timeout: 20000 })
      await go('/settings/users')
      const more = '[data-user-row="grace@example.com"] button[aria-label^="More"]'
      await page.waitForSelector(more, { timeout: 15000 })
      const before = nodes.seen.length
      await page.click(more)
      await page.waitForSelector('[role="menuitem"]', { visible: true, timeout: 5000 })
      for (let i = 0; i < 2 && !removal.seen.length; i++) {
        await page.evaluate(() => [...document.querySelectorAll('[role="menuitem"]')].find((el) => /Remove/.test(el.innerText))?.click())
        await sleep(500)
      }
      await until('the removal', () => removal.seen.length)
      await sleep(500)
      await go('/settings/hierarchy')
      await until('the tree read again', () => nodes.seen.length > before, 8000)
    } finally {
      await removal.stop()
      await nodes.stop()
      await on.stop()
    }
  })
}

// ------------------------------------------------------------- 6.5, 6.7

/** The custom range: Escape saves nothing typed, and a calendar closed without a range brings the presets back. */
async function customRange(t) {
  const { page, step, shot } = t
  const openRange = async () => {
    await t.open('/dashboard')
    await page.waitForSelector('[data-testid="dashboard-period"]', { visible: true, timeout: 20000 })
    await page.click('[data-testid="dashboard-period"]')
    await page.waitForSelector('[role="menuitem"]', { visible: true, timeout: 5000 })
    await t.clickText('[role="menuitem"]', 'Custom Range')
    await page.waitForSelector('[data-testid="dashboard-custom-range-panel"]', { visible: true, timeout: 5000 })
  }
  await step('6.5 Escape in a picker’s box drops what was typed', async () => {
    const reads = await intercept(page, '*/api/v1/dashboard/*', () => null)
    try {
      await openRange()
      await page.click('[data-testid="dashboard-custom-range"]')
      await page.keyboard.type('2026-01-05 to 2026-01-09')
      await page.keyboard.press('Escape')
      await page.waitForSelector('[data-testid="dashboard-custom-range-panel"]', { hidden: true, timeout: 5000 })
      await sleep(500)
      const sent = reads.seen.filter((r) => r.url.includes('2026-01-05'))
      if (sent.length) throw new Error('the range was sent')
    } finally {
      await reads.stop()
    }
  })
}

/** Closed without a range, the custom range gives way to the presets. */
async function customRangeDismissed(t) {
  const { page, step, shot } = t
  await step('6.7 Custom Range closed without a range: the presets are back, on Last 30 Days', async () => {
    await t.open('/dashboard')
    await page.waitForSelector('[data-testid="dashboard-period"]', { visible: true, timeout: 20000 })
    await page.click('[data-testid="dashboard-period"]')
    await t.clickText('[role="menuitem"]', 'Custom Range')
    await page.waitForSelector('[data-testid="dashboard-custom-range-panel"]', { visible: true, timeout: 5000 })
    await page.keyboard.press('Escape')
    await t.see('Last 30 Days', '[data-testid="dashboard-period"]')
    await shot(page, 'review3-6-7-presets')
  })
}

// ------------------------------------------------------------------ 1.6

/** A session that ended comes back, after signing in, to the page it ended on. */
async function backAfterLogin(t) {
  const { step, shot, problems } = t
  await step('1.6 a session that ends sends the user to a login page that remembers where they were', async () => {
    // A tab of its own: its refused requests are on purpose, which the run's watch would count.
    await t.page.goto(`${t.BASE}/src/index.css`)
    const tab = await t.page.browserContext().newPage()
    let refresh = null
    let data = null
    try {
      await tab.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 })
      tab.on('pageerror', (error) => problems.push(`pageerror (1.6): ${error.message}`))
      await tab.goto(`${t.BASE}/notifications`, { waitUntil: 'domcontentloaded' })
      await tab.waitForSelector('[data-testid="user-full-name"]', { timeout: 20000 })
      await sleep(1000)
      // The pair is kept in the tab itself and put back below: the backend was never asked.
      await tab.evaluate(() => {
        for (const key of ['crm:access_token', 'crm:refresh_token']) sessionStorage.setItem(`zz:${key}`, localStorage.getItem(key))
      })
      const ended = { status: 401, body: { exc_type: 'AuthenticationError', message: 'expired' } }
      refresh = await intercept(tab, '*/api/v1/auth/token/refresh/*', () => ended)
      data = await intercept(tab, '*/api/v1/contacts/*', () => ended)
      await tab.evaluate(() => window.history.pushState({}, '', '/contacts/view/list?order_by=creation+desc'))
      await tab.waitForFunction(() => location.pathname === '/login', { timeout: 15000 })
      const back = await tab.evaluate(() => new URLSearchParams(location.search).get('redirect'))
      if (!back?.startsWith('/contacts/view/list?') || !back.includes('order_by')) throw new Error(`the login page remembers ${JSON.stringify(back)}`)
      await tab.waitForSelector('form', { timeout: 10000 })
      await tab.bringToFront()
      await shot(tab, 'review3-1-6-login')
    } finally {
      await refresh?.stop()
      await data?.stop()
      await tab
        .evaluate(() => {
          for (const key of ['crm:access_token', 'crm:refresh_token']) if (sessionStorage.getItem(`zz:${key}`)) localStorage.setItem(key, sessionStorage.getItem(`zz:${key}`))
        })
        .catch(() => {})
      await tab.close().catch(() => {})
      await t.page.bringToFront()
      await t.page.goto(`${t.BASE}/notifications`, { waitUntil: 'domcontentloaded' })
      await t.page.waitForSelector('[data-testid="user-full-name"]', { timeout: 15000 })
    }
  })
}

// ------------------------------------------------------------------ 1.7

/** A link of the user menu opens without a handle on this window. */
async function menuLinks(t) {
  const { page, step } = t
  await step('1.7 a link of the user menu opens with noopener and noreferrer', async () => {
    const settings = await t.asAdmin((api) => api.request('GET', '/api/v1/crm-settings/'))
    const link = { doctype: 'CRM Dropdown Item', idx: 1, name1: 'zz-review3', label: 'ZZ review3 link', type: 'Route', route: 'https://example.com/zz-review3', open_in_new_window: 1, is_standard: 0, hidden: 0 }
    const answer = { ...settings, dropdown_items: [link, ...(settings.dropdown_items ?? [])] }
    const read = await intercept(page, '*/api/v1/crm-settings/*', (request) => (request.method === 'GET' ? { status: 200, body: { message: answer, data: answer } } : null))
    try {
      await t.open('/notifications')
      await page.waitForSelector('[data-testid="user-full-name"]', { timeout: 20000 })
      await page.evaluate(() => {
        window.zzOpened = []
        window.open = (...args) => (window.zzOpened.push(args), null)
      })
      await openUserMenu(page)
      await t.clickText('[role="menu"] [role="menuitem"]', 'ZZ review3 link')
      await until('the link', () => page.evaluate(() => window.zzOpened.length))
      const [[url, target, features]] = await page.evaluate(() => window.zzOpened)
      if (url !== link.route || target !== '_blank' || !/noopener/.test(features) || !/noreferrer/.test(features)) throw new Error(`opened with ${JSON.stringify([url, target, features])}`)
      if (await page.$('[role="menu"]')) await closeUserMenu(page)
    } finally {
      await read.stop()
    }
  })
}

// ------------------------------------------------------------------ 3.5

/** The camera allowed after its view was left is stopped at once. */
async function cameraLeft(t) {
  const { page, step } = t
  await step('3.5 a camera allowed after the camera view was left does not stay on', async () => {
    await t.openLead('attachments')
    await page.waitForSelector(`[data-attachment="${t.attachment}"]`, { timeout: 15000 })
    await page.evaluate(() => {
      window.zzStopped = 0
      const stream = new MediaStream()
      stream.getTracks = () => [{ stop: () => (window.zzStopped += 1) }]
      navigator.mediaDevices.getUserMedia = () => new Promise((resolve) => (window.zzAllow = () => resolve(stream)))
    })
    await t.clickText('button', 'Upload Attachment')
    await page.waitForSelector('[data-testid="uploader-camera"]', { visible: true, timeout: 10000 })
    await page.click('[data-testid="uploader-camera"]')
    await until('the camera asked for', () => page.evaluate(() => Boolean(window.zzAllow)))
    await page.keyboard.press('Escape')
    await page.waitForSelector('[data-testid="files-uploader"]', { hidden: true, timeout: 5000 })
    await page.evaluate(() => window.zzAllow())
    await until('the camera stopped', () => page.evaluate(() => window.zzStopped === 1), 3000)
  })
}

// ------------------------------------------------------------------ 4.6

/** Two quick filters typed one after the other both apply. */
async function twoQuickFilters(t) {
  const { page, step, shot, tag } = t
  await step('4.6 two quick filters typed within half a second both apply', async () => {
    // On a saved view, where a filter stays in the address and is not stored.
    const { name: view } = await t.asAdmin((api) =>
      api.request('POST', '/api/v1/view-settings/create-view/', { view: { doctype: 'CRM Lead', label: `${tag} filters`, type: 'list', route_name: 'Leads', filters: {} } }),
    )
    await t.asAdmin((api) => api.request('POST', `/api/v1/view-settings/${view}/public/`, { value: true }))
    const fields = [{ fieldname: 'lead_name', fieldtype: 'Data', label: 'ZZ Name' }, { fieldname: 'email', fieldtype: 'Data', label: 'ZZ Email' }]
    const quick = await intercept(page, '*/api/v1/meta/quick-filters/*', () => ({ status: 200, body: { message: fields } }))
    try {
      await t.open(`/leads/view/list?view=${view}`)
      await page.waitForSelector('[data-quick-filter="lead_name"] input', { visible: true, timeout: 20000 })
      await page.waitForNetworkIdle({ idleTime: 600, timeout: 15000 }).catch(() => {})
      await page.click('[data-quick-filter="lead_name"] input')
      await page.keyboard.type('zz')
      await page.click('[data-quick-filter="email"] input')
      await page.keyboard.type('zz')
      await sleep(1500)
      const applied = await page.evaluate(() => decodeURIComponent(new URL(location.href).searchParams.get('filters') ?? ''))
      if (!applied.includes('lead_name') || !applied.includes('email')) throw new Error(`applied: ${applied}`)
      await shot(page, 'review3-4-6-both')
    } finally {
      await quick.stop()
    }
  })
}

// ------------------------------------------------------------------ 5.3

/** Who may change `user_emails` is offered it; anyone else sees the rows. */
async function sendFromRows(t) {
  const { page, step, shot } = t
  const route = `/api/v1/users/${encodeURIComponent(t.me)}/`
  await step(`5.3 a send-from row ${t.isAdmin ? 'has' : 'has no'} Remove, and Add Email is ${t.isAdmin ? '' : 'not '}offered`, async () => {
    const doc = await t.asAdmin((api) => api.request('GET', route))
    const answer = { ...doc, user_emails: [{ name: 'zz-review3', idx: 1, email_account: 'ZZ review3', email_id: 'zz-review3@example.com' }] }
    const read = await intercept(page, `*${route}*`, (request) => (request.method === 'GET' ? { status: 200, body: { message: answer, data: answer } } : null))
    try {
      await t.open('/settings/profile/email')
      const row = '[data-user-email="zz-review3@example.com"]'
      await page.waitForSelector(row, { timeout: 20000 })
      const offered = await page.evaluate((r) => [`${r} button[aria-label="Remove"]`, '[data-testid="add-email"]'].map((s) => Boolean(document.querySelector(s))), row)
      if (offered.some((shown) => shown !== t.isAdmin)) throw new Error(`Remove, Add Email shown: ${offered.join(', ')}`)
      await shot(page, 'review3-5-3-send-from')
    } finally {
      await read.stop()
    }
  })
}

// ------------------------------------------------------------------ 3.15

/** The composer's hint is gone once a template fills it. */
async function placeholder(t) {
  const { page, step, shot, tag } = t
  const editor = '[data-testid="email-box"] .ProseMirror'
  const hint = () => page.$eval('[data-testid="email-box"]', (el) => el.innerText.includes('Hi John'))
  // A user with a signature opens on it, and has no hint to see.
  const signature = await intercept(page, '*/api/v1/users/signature/*', () => ({ status: 200, body: { message: null } }))
  await step('3.15 a picked template replaces the email box’s hint, which comes back when the box is emptied', async () => {
    await t.openLead('comments')
    await t.clickText('button', 'Reply')
    await page.waitForSelector(editor, { visible: true, timeout: 15000 })
    await until('the hint of an empty box', hint)
    await page.click('[data-testid="email-box"] button[aria-label="Insert Email Template"]')
    await page.waitForSelector('[data-testid="email-template-picker"] input', { visible: true, timeout: 10000 })
    await page.type('[data-testid="email-template-picker"] input', t.template)
    await t.clickText('[data-testid="email-template-card"]', t.template)
    await t.see(`${tag} text`, editor)
    await sleep(500)
    if (await hint()) throw new Error('the hint is still drawn')
    await shot(page, 'review3-3-15-template')
    await page.click(editor)
    await page.keyboard.down('Control')
    await page.keyboard.press('KeyA')
    await page.keyboard.up('Control')
    await page.keyboard.press('Backspace')
    await until('the hint again', hint, 5000)
  })
  await signature.stop()
}

// ------------------------------------------------- the signature, late

/** A signature the backend gives after the email box was opened. */
async function lateSignature(t) {
  const { page, step, tag } = t
  const editor = '[data-testid="email-box"] .ProseMirror'
  await step('a signature that arrives after the email box was opened goes in, above what was typed, which goes on where it was', async () => {
    for (const typed of ['', `${tag} typed`]) {
      const signature = await hold(page, '*/api/v1/users/signature/*')
      try {
        await t.openLead('comments')
        await t.clickText('button', 'Reply')
        await page.waitForSelector(editor, { visible: true, timeout: 15000 })
        await until('the signature read', signature.count)
        await page.click(editor)
        if (typed) await page.keyboard.type(typed)
        signature.release({ status: 200, body: { message: '<p>ZZ review3 signature</p>' } })
        await t.see('ZZ review3 signature', editor)
        await page.keyboard.type('!')
        const text = (await page.$eval(editor, (el) => el.innerText)).replace(/\s*\n\s*/g, '|')
        const want = typed ? `ZZ review3 signature|${typed}!` : '!ZZ review3 signature'
        if (text.replace(/^\||\|$/g, '') !== want) throw new Error(`the box holds ${JSON.stringify(text)}`)
      } finally {
        await signature.stop()
      }
    }
  })
}

const FINDINGS = [rowKeys, activityKeys, noteCard, sendOnce, whatsappTyping, viewOnce, saveOnce, nameDuringUpload, invitesDeleting, linkedDocsRefused, listsRefused, recordingStates, textPreview, addRefused, hierarchyRemoval, treeAfterUserRemoved, customRange, customRangeDismissed, backAfterLogin, menuLinks, cameraLeft, twoQuickFilters, sendFromRows, placeholder, lateSignature]
