/**
 * The two high findings of the 26 Dec review (docs/react/REVIEW_2.md, 1.1 and 3.1), per user
 * (`react/review-fixes-1`).
 *
 * Stored rich text (`src/components/richTextHtml.ts`): on a `ZZ verify review …` lead owned by
 * the user (made through the API as Administrator, with one uploaded picture), a comment and a
 * note hold the same HTML: what the editors make (bold, a link, a mention, a table, a picture of
 * the app's) and what the view does not draw (a style sheet, a positioned box, a form, a picture
 * at another address, one of the app's own classes, an id). On the Comments tab, the Notes tab
 * and the Notes page the first is drawn, the second is not in the page, no request leaves for the
 * other address, and the app around it is as it was and can be used.
 *
 * Two tabs (`src/auth/tokens.ts`): two pages of the user's browser context, their shared access
 * token expired, each open a new screen. The refresh requests are held until both pages have been
 * refused, so the two always overlap. Once with Web Locks (one refresh at a time) and once
 * without (the second is refused and carries on with the first one's tokens): both stay signed
 * in, each request is answered when sent again, and the stored refresh token still works.
 */
import { crc32, deflateSync } from 'node:zlib'
import { FILE_PREFIX, removeTestFiles } from '../attachments-data.mjs'
import { addCleanup, runOwnCleanups } from '../cleanup.mjs'
import { apiSession } from '../leads-data.mjs'

export const name = 'review-fixes'
export const signedIn = true

export const REVIEW_PREFIX = 'ZZ verify review'
const REMOTE_HOST = 'elsewhere.example.org'
const LINK = 'https://example.org/linked?a=1&b=2'
const MENTION = { id: 'zz-verify-nobody@example.com', label: 'Sales: Nobody' }
const REFRESH_PATH = '/api/v1/auth/token/refresh/'
const ACCESS_KEY = 'crm:access_token'
const REFRESH_KEY = 'crm:refresh_token'

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const q = (value) => encodeURIComponent(typeof value === 'string' ? value : JSON.stringify(value))

/** A plain blue PNG, so the picture can be seen in the screenshot. */
function png(width, height) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
    const length = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    const sum = Buffer.alloc(4)
    sum.writeUInt32BE(crc32(body))
    return Buffer.concat([length, body, sum])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 2, 0, 0, 0], 8)
  const row = Buffer.concat([Buffer.from([0]), Buffer.concat(Array(width).fill(Buffer.from([37, 99, 235])))])
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(Array(height).fill(row)))),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

const content = (tag, picture) =>
  [
    '<style>#root{display:none!important}aside{visibility:hidden!important}</style>',
    `<p>${tag} text, <strong>bold words</strong>, <a href="${LINK}">a link</a> and `,
    `<span class="mention fixed inset-0" data-type="mention" data-id="${MENTION.id}" data-label="${MENTION.label}">@${MENTION.label}</span></p>`,
    `<p><img src="${picture}" alt="own picture" width="60" height="20"></p>`,
    '<div style="position:fixed;inset:0;z-index:99999;background:#fff" class="fixed inset-0 z-50" id="root">',
    `<form action="https://${REMOTE_HOST}/" name="f"><input name="p"><button formaction="https://${REMOTE_HOST}/">Go</button></form></div>`,
    `<p><img src="https://${REMOTE_HOST}/picture.png" alt="remote picture" srcset="https://${REMOTE_HOST}/2x.png 2x"></p>`,
    '<table><tbody><tr><td colspan="2">cell</td></tr></tbody></table>',
  ].join('')

export async function run(ctx) {
  const { page, BASE, step, shot, user, userFor } = ctx
  const admin = userFor('administrator')
  const me = user.key === 'administrator' ? 'Administrator' : user.username
  const tag = `${REVIEW_PREFIX} ${user.key}`
  const filePrefix = `${FILE_PREFIX}review-${user.key}`

  const records = {}
  const forgets = []

  const removeOwn = async (session) => {
    const names = async (resource, field) =>
      ((await session.request('GET', `/api/v1/${resource}/?filters=${q({ [field]: ['like', `${tag}%`] })}&fields=${q(['name'])}&limit_page_length=0`)) ?? []).map((r) => r.name)
    for (const note of await names('notes', 'title')) await session.request('DELETE', `/api/v1/notes/${encodeURIComponent(note)}/`)
    await removeTestFiles(session, filePrefix)
    const leads = await names('leads', 'first_name')
    if (!leads.length) return
    const result = await session.request('POST', '/api/v1/leads/bulk-delete/', { items: leads, delete_linked: true })
    if (result?.failed?.length) throw new Error(`leads not deleted: ${result.failed.map((f) => `${f.name} (${f.message})`).join(', ')}`)
  }
  const asAdmin = async (work) => {
    const session = await apiSession(BASE, admin)
    try {
      return await work(session)
    } finally {
      await session.close()
    }
  }

  /** What the content is drawn as, and whether the app around it is as it should be. */
  const inspect = (selector) =>
    page.evaluate(
      (sel, link) => {
        const box = document.querySelector(sel)
        const own = [...box.querySelectorAll('img')]
        const anchor = box.querySelector('a')
        const mention = box.querySelector('span.mention')
        const nav = document.querySelector('aside a[href="/dashboard"]')
        const at = nav.getBoundingClientRect()
        const root = document.querySelector('#root')
        return {
          text: box.innerText,
          bold: box.querySelector('strong')?.innerText ?? null,
          link: anchor && { same: anchor.getAttribute('href') === link, target: anchor.target, rel: anchor.rel },
          mention: mention && Object.fromEntries([...mention.attributes].map((a) => [a.name, a.value])),
          pictures: own.map((img) => ({ src: img.getAttribute('src'), drawn: img.complete && img.naturalWidth > 0 })),
          cell: box.querySelector('table td')?.getAttribute('colspan') ?? null,
          elements: [...box.querySelectorAll('style, form, input, button, select, textarea')].map((el) => el.tagName),
          attributes: [...box.querySelectorAll('*')].flatMap((el) =>
            [...el.attributes]
              .filter((a) => ['style', 'id', 'name', 'action', 'formaction', 'srcset'].includes(a.name) || (a.name === 'class' && a.value !== 'mention'))
              .map((a) => `${el.tagName} ${a.name}`),
          ),
          app: {
            root: getComputedStyle(root).display !== 'none' && root.getBoundingClientRect().width === innerWidth,
            sidebar: getComputedStyle(nav).visibility === 'visible' && nav.contains(document.elementFromPoint(at.x + at.width / 2, at.y + at.height / 2)),
          },
        }
      },
      selector,
      LINK,
    )

  /** Open an address holding the content, check the drawing, take the picture, use the sidebar. */
  const checkDrawn = async (open, selector, screen) => {
    const remote = []
    const onRequest = (request) => {
      if (request.url().includes(REMOTE_HOST)) remote.push(request.url())
    }
    page.on('request', onRequest)
    try {
      await open()
      await page.waitForFunction((sel, text) => document.querySelector(sel)?.textContent.includes(text), { timeout: 20000 }, selector, `${tag} text`)
      await sleep(1000)
      const seen = await inspect(selector)
      const wrong = []
      if (!seen.text.includes(`${tag} text`)) wrong.push('the text is not shown')
      if (seen.bold !== 'bold words') wrong.push(`bold: ${seen.bold}`)
      if (!seen.link?.same || seen.link.target !== '_blank' || seen.link.rel !== 'noopener noreferrer') wrong.push(`link: ${JSON.stringify(seen.link)}`)
      const expected = { class: 'mention', 'data-type': 'mention', 'data-id': MENTION.id, 'data-label': MENTION.label }
      if (Object.keys(expected).some((k) => seen.mention?.[k] !== expected[k])) wrong.push(`mention: ${JSON.stringify(seen.mention)}`)
      if (seen.pictures.length !== 1 || seen.pictures[0].src !== records.picture || !seen.pictures[0].drawn) wrong.push(`pictures: ${JSON.stringify(seen.pictures)}`)
      if (seen.cell !== '2') wrong.push(`table cell: ${seen.cell}`)
      if (seen.elements.length) wrong.push(`elements kept: ${seen.elements.join(', ')}`)
      if (seen.attributes.length) wrong.push(`attributes kept: ${seen.attributes.join(', ')}`)
      if (!seen.app.root || !seen.app.sidebar) wrong.push(`the app: ${JSON.stringify(seen.app)}`)
      if (remote.length) wrong.push(`${remote.length} request(s) to the other address`)
      if (wrong.length) throw new Error(wrong.join('; '))
      await shot(page, screen)
      await page.click('aside a[href="/dashboard"]')
      await page.waitForFunction(() => location.pathname.startsWith('/dashboard'), { timeout: 10000 })
    } finally {
      page.off('request', onRequest)
    }
  }

  await step('set up: a lead of the user’s with a picture, a comment and a note (API)', async () => {
    await asAdmin(async (api) => {
      await removeOwn(api)
      forgets.push(addCleanup('the review-fixes test records', () => asAdmin(removeOwn)))
      records.lead = (await api.request('POST', '/api/v1/leads/', { first_name: `${tag} lead`, status: 'New', lead_owner: me })).name
      const form = new FormData()
      form.append('file', new Blob([png(60, 20)], { type: 'image/png' }), `${filePrefix}.png`)
      form.append('docname', records.lead)
      form.append('is_private', '1')
      records.picture = (await api.upload('/api/v1/leads/upload/', form)).file_url
      const html = content(tag, records.picture)
      records.comment = (await api.request('POST', `/api/v1/leads/${records.lead}/comments/`, { content: html })).name
      const note = { title: `${tag} note`, content: html, reference_doctype: 'CRM Lead', reference_docname: records.lead }
      records.note = (await api.request('POST', '/api/v1/notes/', note)).name
      const stored = await api.request('GET', `/api/v1/notes/${records.note}/`)
      if (stored.content !== html) throw new Error('the note is not stored as it was sent')
    })
    console.log(`        lead ${records.lead}, picture ${records.picture}`)
  })

  try {
    if (records.note) {
      const openTab = (tab) => async () => {
        await page.goto(`${BASE}/leads/${records.lead}`, { waitUntil: 'domcontentloaded' })
        await page.waitForSelector(`[data-tab="${tab}"]`, { timeout: 20000 })
        await page.click(`[data-tab="${tab}"]`)
      }
      await step('Comments: the comment is drawn with its text, bold, link, mention, table and own picture, and nothing else of it', () =>
        checkDrawn(openTab('comments'), `[id="${records.comment}"] .prose`, 'review-comment-sanitised'))
      await step('Notes tab: the same content in a note', () =>
        checkDrawn(openTab('notes'), `[data-note="${records.note}"] [data-note-content] .prose`, 'review-note-sanitised'))
      await step('Notes page: the same content on the note’s card', () =>
        checkDrawn(
          () => page.goto(`${BASE}/notes/view?filters=${q([{ fieldname: 'title', operator: 'like', value: tag }])}`, { waitUntil: 'domcontentloaded' }),
          `[data-note="${records.note}"] .prose`,
          'review-notes-page-sanitised',
        ))
    }
    await twoTabs(ctx, { locks: true })
    await twoTabs(ctx, { locks: false })
  } finally {
    await step('remove the test records', () => runOwnCleanups(forgets))
  }
}

async function twoTabs(ctx, { locks }) {
  const { page, BASE, step, shot, problems } = ctx
  const label = locks ? 'with Web Locks: one asks while the other waits' : 'without Web Locks: the second is refused and uses the first one’s tokens'
  const tabs = []

  const stored = (tab) => tab.page.evaluate((key) => localStorage.getItem(key), REFRESH_KEY)
  /** The stored access token past its `exp`, which backend_v2 refuses; the refresh token is the real one. */
  const expire = (tab) =>
    tab.page.evaluate((key) => {
      const [header, payload, signature] = localStorage.getItem(key).split('.')
      const claims = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')))
      claims.exp = Math.floor(Date.now() / 1000) - 60
      const encoded = btoa(JSON.stringify(claims)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
      localStorage.setItem(key, `${header}.${encoded}.${signature}`)
    }, ACCESS_KEY)
  const until = async (what, check, timeout = 15000) => {
    const end = Date.now() + timeout
    while (Date.now() < end) {
      if (await check()) return
      await sleep(50)
    }
    throw new Error(`${what} did not happen within ${timeout} ms`)
  }

  const openTab = async () => {
    const tab = { page: await page.browserContext().newPage(), seen: [], held: [], holding: false }
    tabs.push(tab)
    await tab.page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 })
    if (!locks) await tab.page.evaluateOnNewDocument(() => Object.defineProperty(navigator, 'locks', { value: undefined }))
    tab.page.on('pageerror', (error) => problems.push(`pageerror (second tab): ${error.message}`))
    tab.page.on('response', (response) => {
      const url = new URL(response.url())
      if (url.pathname.startsWith('/api/')) tab.seen.push({ method: response.request().method(), path: url.pathname, status: response.status() })
    })
    const cdp = await tab.page.createCDPSession()
    await cdp.send('Fetch.enable', { patterns: [{ urlPattern: `*${REFRESH_PATH}*` }] })
    cdp.on('Fetch.requestPaused', ({ requestId }) => {
      const send = () => cdp.send('Fetch.continueRequest', { requestId }).catch(() => {})
      if (tab.holding) tab.held.push(send)
      else void send()
    })
    await tab.page.goto(`${BASE}/notifications`, { waitUntil: 'domcontentloaded' })
    await tab.page.waitForSelector('[data-testid="user-full-name"]', { timeout: 20000 })
    return tab
  }
  const refused = (tab) => tab.seen.filter((r) => r.status === 401 && r.path !== REFRESH_PATH)
  const refreshes = (tab) => tab.seen.filter((r) => r.path === REFRESH_PATH).map((r) => r.status)
  const visit = (tab, href) => tab.page.evaluate((to) => document.querySelector(`aside a[href="${to}"]`).click(), href)

  /** The tab is on the screen, signed in, and every request it had refused was answered when sent again. */
  const checkTab = async (tab, path, which) => {
    const at = await tab.page.evaluate(() => ({ path: location.pathname, shell: Boolean(document.querySelector('[data-testid="user-full-name"]')) }))
    if (!at.path.startsWith(path) || !at.shell) throw new Error(`the ${which} tab is at ${at.path}`)
    if (!refused(tab).length) throw new Error(`the ${which} tab had nothing refused`)
    for (const r of refused(tab)) {
      const again = tab.seen.slice(tab.seen.indexOf(r) + 1).find((s) => s.path === r.path && s.method === r.method)
      if (again?.status !== 200) throw new Error(`the ${which} tab: ${r.method} ${r.path} sent again answered ${again?.status ?? 'nothing'}`)
    }
  }

  try {
    await step(`two tabs refreshing together stay signed in, ${label}`, async () => {
      // Out of the way, on an address that starts no app: its own requests would refresh too.
      await page.goto(`${BASE}/src/index.css`)
      const first = await openTab()
      const second = await openTab()
      await sleep(1500)
      if ((await second.page.evaluate(() => Boolean(navigator.locks))) !== locks) throw new Error('navigator.locks is not as the step needs it')
      const before = await stored(first)

      for (const tab of tabs) Object.assign(tab, { seen: [], holding: true })
      await expire(first)
      await Promise.all(tabs.map((tab) => visit(tab, '/contacts/view')))
      await until('a 401 in each tab', () => refused(first).length > 0 && refused(second).length > 0)
      const waiting = () => first.held.length + second.held.length
      await until('the refresh requests', () => waiting() >= (locks ? 1 : 2))
      await sleep(500)
      if (waiting() !== (locks ? 1 : 2)) throw new Error(`${waiting()} refresh requests are waiting`)

      const release = tabs.flatMap((tab) => tab.held)
      for (const tab of tabs) tab.holding = false
      await release[0]()
      await until('the new pair in storage', async () => (await stored(first)) !== before)
      if (release[1]) await release[1]()
      await sleep(2500)

      await checkTab(first, '/contacts/view', 'first')
      await checkTab(second, '/contacts/view', 'second')
      const answers = [...refreshes(first), ...refreshes(second)].sort().join()
      // With locks only one request was waiting (above). The tab that waited reads the new pair from
      // storage, which Chromium may bring it a moment after the lock; it then asks and is refused.
      if (answers !== '200,401' && !(locks && answers === '200')) throw new Error(`the refreshes answered ${answers}`)
      console.log(`        refused: ${refused(first).length} and ${refused(second).length}; refreshes answered ${answers}`)
      if (locks) {
        await first.page.bringToFront()
        await shot(first.page, 'review-two-tabs')
        await second.page.bringToFront()
        await shot(second.page, 'review-two-tabs-second')
      }

      // The pair left in storage is a good one: it refreshes again, from the tab that asked last.
      const pair = await stored(second)
      for (const tab of tabs) tab.seen = []
      await expire(second)
      await visit(second, '/organizations/view')
      await until('a further refresh', async () => (await stored(second)) !== pair)
      await sleep(1500)
      await checkTab(second, '/organizations/view', 'second')
      if (refreshes(second).join() !== '200') throw new Error(`the further refresh answered ${refreshes(second).join()}`)
    })
  } finally {
    for (const tab of tabs) await tab.page.close().catch(() => {})
    await page.bringToFront()
    await page.goto(`${BASE}/notifications`, { waitUntil: 'domcontentloaded' })
    ctx.signedIn = await page
      .waitForSelector('[data-testid="user-full-name"]', { timeout: 15000 })
      .then(() => true, () => false)
  }
}
