/**
 * The Attachments tab, the upload dialog and the other uploads, per user (`react/activities-3`):
 * `Activities/AttachmentArea.vue`, `FilesUploader/FilesUploader.vue`, `FilesUploaderArea.vue`,
 * `ActivityHeader.vue`, `CommentBox.vue` (a pasted picture, an attached file) and
 * `Settings/Profile/ProfileSettings.vue` (the photo).
 *
 * Per user, on a `ZZ verify Att …` lead and deal owned by the user (made through the API as
 * Administrator): four files chosen in the dialog (a PNG, a text file left public, a ~1 MB
 * binary and an SVG carrying script), attached with their progress; the list's badges, sizes and
 * previews (the SVG an `<img>` whose script never runs); the private file loads signed in and is
 * refused without the file cookie, the public one loads without it; a file made public; one
 * deleted; files the defaults skip (a blocked type, one over 25 MB) with Vue's warnings; a link
 * the backend refuses, with its sentence; a web link stored (never fetched: every browser request
 * to example.com is failed by the script, and the backend never fetches a link); the dialog from
 * the New menu and from Attach a File; a comment with a pasted picture and an attached text file,
 * opened from the feed; the profile photo set, shown in the settings list, and removed; on the
 * deal, a file attached and deleted. Every record and file is removed at the end.
 */
import { mkdtempSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import { addCleanup, runOwnCleanups } from '../cleanup.mjs'
import { apiSession } from '../leads-data.mjs'
import { FILE_PREFIX, listTestFiles, removeTestFiles } from '../attachments-data.mjs'

export const name = 'activities-attachments'
export const signedIn = true

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const q = (value) => encodeURIComponent(typeof value === 'string' ? value : JSON.stringify(value))
export const ATT_PREFIX = 'ZZ verify Att'

/** A 2×2 red PNG; each copy gets bytes of its own after the end, so no two share a stored file. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==',
  'base64',
)
const png = () => Buffer.concat([PNG, randomBytes(16)])

export async function run(ctx) {
  const { page, BASE, step, shot, user, userFor } = ctx
  const admin = userFor('administrator')
  const isAdmin = user.key === 'administrator'
  const me = isAdmin ? 'Administrator' : user.username
  const tag = `${ATT_PREFIX} ${user.key}`
  const filePrefix = `${FILE_PREFIX}${user.key}-`

  // ---------------------------------------------------------------- page helpers
  const waitForToast = (fragment, timeout = 15000) =>
    page.waitForFunction(
      (text) => [...document.querySelectorAll('[data-sonner-toast]')].some((t) => t.innerText.includes(text)),
      { timeout },
      fragment,
    )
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
  const openTab = async (kind, record, tab) => {
    await page.goto(`${BASE}/${kind}/${record}`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector(`[data-tab="${tab}"]`, { timeout: 20000 })
    await page.click(`[data-tab="${tab}"]`)
    await tabSettled(tab)
  }
  const tabSettled = async (tab) => {
    const body = { attachments: '[data-testid="attachment-area"]', activity: '[data-testid="timeline"]' }[tab]
    await page.waitForFunction(
      (selector) => (document.querySelector(selector) || document.querySelector('[data-testid="timeline-empty"]')) && !document.body.innerText.includes('Loading...'),
      { timeout: 20000 },
      body,
    )
    await sleep(400)
  }
  const dialogOpen = () => page.waitForSelector('[data-testid="files-uploader"]', { visible: true, timeout: 10000 })
  const dialogClosed = () => page.waitForFunction(() => !document.querySelector('[data-testid="files-uploader"]'), { timeout: 20000 })
  const closeDialog = async () => {
    await page.keyboard.press('Escape')
    await dialogClosed()
  }
  const chooseFiles = async (...files) => {
    const input = await page.$('[data-testid="files-uploader"] [data-testid="uploader-input"]')
    await input.uploadFile(...files)
  }
  const uploadRows = () =>
    page.$$eval('[data-testid="files-uploader"] [data-upload-file]', (rows) =>
      rows.map((row) => ({ name: row.dataset.uploadFile, private: row.querySelector('[data-testid="upload-private"]')?.getAttribute('data-state') === 'checked' })),
    )
  /** The tab's rows: name, the private badge, the size, and what its thumbnail is. */
  const listRows = () =>
    page.$$eval('[data-attachment]', (rows) =>
      rows.map((row) => {
        const thumb = row.querySelector('[data-testid="attachment-thumb"]')
        const img = thumb?.querySelector('img')
        return {
          name: row.querySelector('[data-testid="attachment-name"]')?.innerText ?? '',
          file: row.dataset.attachment,
          private: row.dataset.private === '1',
          size: row.querySelector('[data-testid="attachment-size"]')?.innerText ?? '',
          image: img ? { src: img.getAttribute('src'), loaded: img.complete && img.naturalWidth > 0 } : null,
          other: thumb ? thumb.querySelectorAll('iframe, object, embed').length : 0,
        }
      }),
    )
  const waitRow = (fileName, present = true) =>
    page.waitForFunction(
      (n, p) => [...document.querySelectorAll('[data-testid="attachment-name"]')].some((r) => r.innerText === n) === p,
      { timeout: 15000 },
      fileName,
      present,
    )
  const rowFor = async (fileName) => (await listRows()).find((row) => row.name === fileName)
  /** A Make Public/Private or Delete Attachment confirmed in its dialog. */
  const confirmOn = async (fileName, button, heading, action) => {
    const row = await rowFor(fileName)
    if (!row) throw new Error(`no row for ${fileName}`)
    await page.click(`[data-attachment="${row.file}"] [data-testid="${button}"]`)
    await page.waitForSelector('[data-testid="attachment-confirm"]', { visible: true, timeout: 5000 })
    const shown = await page.$eval('[data-testid="attachment-confirm"]', (d) => ({ title: d.querySelector('h2')?.innerText, text: d.innerText }))
    if (shown.title !== heading) throw new Error(`the confirmation is titled "${shown.title}"`)
    const label = await page.$eval('[data-testid="attachment-confirm-button"]', (b) => b.innerText.trim())
    if (label !== action) throw new Error(`the confirmation's button reads "${label}"`)
    await page.click('[data-testid="attachment-confirm-button"]')
    await page.waitForFunction(() => !document.querySelector('[data-testid="attachment-confirm"]'), { timeout: 15000 })
    return row
  }
  /** A GET of an address in a browser context with no file cookie: its status and body. */
  const fetchSignedOut = async (url) => {
    const context = await page.browser().createBrowserContext()
    try {
      const other = await context.newPage()
      const response = await other.goto(`${BASE}${url}`, { waitUntil: 'domcontentloaded' })
      return { status: response.status(), text: await response.text().catch(() => '') }
    } finally {
      await context.close()
    }
  }
  const fetchSignedIn = (url) =>
    page.evaluate(async (u) => {
      const response = await fetch(u)
      return { status: response.status, text: await response.text() }
    }, url)

  // ---------------------------------------------------------------- data
  let api = null
  let mine = null
  const forgets = []
  const records = {}
  const dir = mkdtempSync(path.join(os.tmpdir(), 'zz-verify-att-'))
  const files = {
    png: path.join(dir, `${filePrefix}image.png`),
    txt: path.join(dir, `${filePrefix}notes.txt`),
    zip: path.join(dir, `${filePrefix}bundle.zip`),
    svg: path.join(dir, `${filePrefix}drawing.svg`),
    exe: path.join(dir, `${filePrefix}tool.exe`),
    big: path.join(dir, `${filePrefix}huge.pdf`),
    photo: path.join(dir, `${filePrefix}photo.png`),
    comment: path.join(dir, `${filePrefix}comment.txt`),
    deal: path.join(dir, `${filePrefix}deal.png`),
    fromLead: path.join(dir, `${filePrefix}from-lead.txt`),
  }
  const base = (file) => path.basename(file)
  // An image by its name, so the row would draw a preview if it fetched a web link.
  const linkName = `${filePrefix}link.png`
  const textBody = `${tag} public notes ${randomBytes(4).toString('hex')}`
  const commentText = `${tag} comment file ${randomBytes(4).toString('hex')}`
  /** Browser requests to example.com: none may leave (a link is stored, never opened). */
  const outside = []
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

  await step('set up: a ZZ verify Att lead and deal owned by the user, the files to upload, outside requests stopped', async () => {
    api = await apiSession(BASE, admin)
    mine = await apiSession(BASE, userFor(user.key))
    await removeOwn(api)
    forgets.push(addCleanup('the activities-attachments test records and files', () => asAdmin(removeOwn)))
    forgets.push(addCleanup('the activities-attachments temporary folder', async () => rmSync(dir, { recursive: true, force: true })))
    records.photoBefore = (await api.request('GET', `/api/v1/users/${encodeURIComponent(me)}/`))?.user_image ?? ''
    if (records.photoBefore) {
      forgets.push(addCleanup(`${me}'s profile photo`, () => asAdmin((s) => s.request('PATCH', `/api/v1/users/${encodeURIComponent(me)}/`, { user_image: records.photoBefore }))))
    }
    records.lead = await api.request('POST', '/api/v1/leads/', { first_name: `${tag} lead`, status: 'New', lead_owner: me })
    await api.request('POST', '/api/v1/organizations/', { organization_name: `${tag} Org` })
    records.deal = await api.request('POST', '/api/v1/deals/', { organization: `${tag} Org`, status: 'Qualification', deal_owner: me })

    writeFileSync(files.png, png())
    writeFileSync(files.txt, `${textBody}\n<script>window.top.__txtRan = 1</script>\n`)
    writeFileSync(files.zip, randomBytes(1024 * 1024))
    writeFileSync(
      files.svg,
      `<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2" onload="window.top.__svgRan=1"><script>window.top.__svgRan=1</script><rect width="2" height="2" fill="red"/><!-- ${randomBytes(4).toString('hex')} --></svg>`,
    )
    writeFileSync(files.exe, 'MZ')
    writeFileSync(files.big, '')
    truncateSync(files.big, 26 * 1024 * 1024)
    writeFileSync(files.photo, png())
    writeFileSync(files.comment, `${commentText}\n<b>not bold</b>\n`)
    writeFileSync(files.deal, png())
    writeFileSync(files.fromLead, `${tag} the lead's file ${randomBytes(4).toString('hex')}\n`)

    cdp = await page.createCDPSession()
    // The host only: the seed users' own addresses (`ada@example.com`) are in API paths.
    await cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*://example.com/*' }, { urlPattern: '*://*.example.com/*' }] })
    const session = cdp
    session.on('Fetch.requestPaused', ({ requestId, request }) => {
      outside.push(request.url)
      session.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }).catch(() => {})
    })
    console.log(`        lead ${records.lead.name}, deal ${records.deal.name}`)
  })
  if (!records.deal) {
    await step('remove the test records', async () => {
      await stopInterception()
      await runOwnCleanups(forgets)
    })
    return
  }
  const lead = records.lead.name

  try {
    // -------------------------------------------------------------- the dialog
    await step('Attachments: the empty state; Upload Attachment opens Attach with Device, Link and Camera', async () => {
      await openTab('leads', lead, 'attachments')
      const empty = await page.$eval('[data-testid="timeline-empty"]', (el) => el.innerText)
      if (!empty.includes('No Attachments Found') || !empty.includes('No files have been attached yet. Upload files to see them here.')) {
        throw new Error(`empty state "${empty}"`)
      }
      await clickText('[data-testid="tab-new"]', 'Upload Attachment')
      await dialogOpen()
      // The uploader's defaults arrive after the dialog opens.
      await page.waitForFunction(() => document.querySelector('[data-testid="uploader-input"]')?.getAttribute('accept'), { timeout: 10000 })
      const shown = await page.$eval('[data-testid="files-uploader"]', (d) => ({
        title: d.querySelector('h2')?.innerText,
        text: d.innerText,
        sources: [...d.querySelectorAll('[data-testid^="uploader-"][aria-label]')].map((b) => b.getAttribute('aria-label')),
        accept: d.querySelector('[data-testid="uploader-input"]')?.getAttribute('accept'),
      }))
      if (shown.title !== 'Attach' || !shown.text.includes('Drag & Drop files here or upload from')) throw new Error(`the dialog shows ${JSON.stringify(shown)}`)
      if (shown.sources.join(',') !== 'Device,Link,Camera') throw new Error(`the sources are ${shown.sources.join(',')}`)
      // The uploader's defaults (backend_v2's list) limit what the picker offers.
      if (!shown.accept?.includes('.PNG') || !shown.accept.includes('.ZIP') || shown.accept.includes('.EXE')) throw new Error(`accept "${shown.accept}"`)
    })

    await step('Attach: four files chosen from the device, each private; the text file set public', async () => {
      await chooseFiles(files.png, files.txt, files.zip, files.svg)
      await page.waitForFunction(() => document.querySelectorAll('[data-testid="files-uploader"] [data-upload-file]').length === 4, { timeout: 10000 })
      const rows = await uploadRows()
      if (rows.some((row) => !row.private)) throw new Error(`not every file starts private: ${JSON.stringify(rows)}`)
      const buttons = await page.$$eval('[data-testid="files-uploader"] button', (b) => b.map((x) => x.innerText.trim()).filter(Boolean))
      for (const label of ['Remove All', 'Set all as public', 'Attach']) {
        if (!buttons.includes(label)) throw new Error(`the dialog's buttons are ${buttons.join(', ')}`)
      }
      await page.click(`[data-upload-file="${base(files.txt)}"] [data-testid="upload-private"]`)
      await page.waitForFunction(
        (n) => document.querySelector(`[data-upload-file="${n}"] [data-testid="upload-private"]`)?.getAttribute('data-state') === 'unchecked',
        { timeout: 5000 },
        base(files.txt),
      )
      const after = await page.$$eval('[data-testid="files-uploader"] button', (b) => b.map((x) => x.innerText.trim()))
      if (!after.includes('Set all as private')) throw new Error('"Set all as private" is not offered once one file is public')
      await sleep(300)
      await shot(page, 'lead-attachment-upload-dialog')
    })

    await step('Attach: each file shows its progress, the dialog closes, and the tab lists the four with their badges', async () => {
      await page.evaluate(() => {
        window.__sawProgress = false
        new MutationObserver(() => {
          if (document.querySelector('[data-testid="upload-progress"]')) window.__sawProgress = true
        }).observe(document.body, { childList: true, subtree: true })
      })
      await page.click('[data-testid="uploader-attach"]')
      await dialogClosed()
      if (!(await page.evaluate(() => window.__sawProgress))) throw new Error('no progress was shown')
      for (const file of [files.png, files.txt, files.zip, files.svg]) await waitRow(base(file))
      const rows = await listRows()
      const want = { [base(files.png)]: true, [base(files.txt)]: false, [base(files.zip)]: true, [base(files.svg)]: true }
      for (const [fileName, isPrivate] of Object.entries(want)) {
        const row = rows.find((r) => r.name === fileName)
        if (!row || row.private !== isPrivate) throw new Error(`${fileName}: ${JSON.stringify(row)}`)
      }
      if (!rows.find((r) => r.name === base(files.zip)).size.startsWith('1024.00 KB')) throw new Error(`the zip's size reads ${rows.find((r) => r.name === base(files.zip)).size}`)
      const [, , , , stored] = await mine.request('GET', `/api/v1/leads/${lead}/activities/`)
      for (const [fileName, isPrivate] of Object.entries(want)) {
        const row = stored.find((f) => f.file_name === fileName)
        if (!row || Boolean(row.is_private) !== isPrivate) throw new Error(`stored ${fileName}: ${JSON.stringify(row)}`)
        if (!row.file_url.startsWith(isPrivate ? '/private/files/' : '/files/')) throw new Error(`${fileName} stored at ${row.file_url}`)
      }
      records.stored = Object.fromEntries(stored.map((f) => [f.file_name, f]))
      const tab = await page.$eval('[data-tab="attachments"]', (t) => t.getAttribute('aria-selected'))
      if (tab !== 'true') throw new Error('the Attachments tab is not shown')
    })

    await step('the image previews through the file cookie; the SVG is an <img> whose script never runs; the others show icons', async () => {
      await page.waitForFunction(
        (n) => {
          const row = [...document.querySelectorAll('[data-attachment]')].find((r) => r.querySelector('[data-testid="attachment-name"]')?.innerText === n)
          const img = row?.querySelector('[data-testid="attachment-thumb"] img')
          return img && img.complete && img.naturalWidth > 0
        },
        { timeout: 15000 },
        base(files.png),
      )
      const rows = await listRows()
      const image = rows.find((r) => r.name === base(files.png))
      if (!image.image?.loaded || image.image.src !== records.stored[base(files.png)].file_url) throw new Error(`the PNG's preview ${JSON.stringify(image.image)}`)
      const svg = rows.find((r) => r.name === base(files.svg))
      if (!svg.image || svg.other) throw new Error(`the SVG is drawn as ${JSON.stringify(svg)}`)
      for (const fileName of [base(files.txt), base(files.zip)]) {
        const row = rows.find((r) => r.name === fileName)
        if (row.image) throw new Error(`${fileName} has an image preview`)
      }
      await sleep(500)
      const ran = await page.evaluate(() => ({ svg: window.__svgRan, txt: window.__txtRan }))
      if (ran.svg || ran.txt) throw new Error(`a file's script ran: ${JSON.stringify(ran)}`)
      await dismissToasts()
      await sleep(300)
      await shot(page, 'lead-attachments')
    })

    await step('the private file loads signed in and is refused without the file cookie; the public one loads without it', async () => {
      const privateUrl = records.stored[base(files.png)].file_url
      const signedIn = await fetchSignedIn(privateUrl)
      if (signedIn.status !== 200) throw new Error(`signed in, ${privateUrl} answered ${signedIn.status}`)
      const signedOut = await fetchSignedOut(privateUrl)
      if (signedOut.status < 400) throw new Error(`without the cookie, ${privateUrl} answered ${signedOut.status}`)
      const publicUrl = records.stored[base(files.txt)].file_url
      const open = await fetchSignedOut(publicUrl)
      if (open.status !== 200 || !open.text.includes(textBody)) throw new Error(`without the cookie, ${publicUrl} answered ${open.status}`)
      console.log(`        ${privateUrl}: ${signedIn.status} signed in, ${signedOut.status} without the cookie; ${publicUrl}: ${open.status}`)
    })

    await step('a click opens the file in a new tab (window.open, as AttachmentArea.vue)', async () => {
      await page.evaluate(() => {
        window.__opened = []
        window.open = (url, target) => {
          window.__opened.push([url, target])
          return null
        }
      })
      const row = await rowFor(base(files.png))
      await page.click(`[data-attachment="${row.file}"] [data-testid="attachment-name"]`)
      const opened = await page.evaluate(() => window.__opened)
      if (opened.length !== 1 || opened[0][0] !== records.stored[base(files.png)].file_url || opened[0][1] !== '_blank') throw new Error(`opened ${JSON.stringify(opened)}`)
    })

    await step('Make Public: confirmed, the badge and the address follow, and it loads without the cookie', async () => {
      await confirmOn(base(files.png), 'attachment-privacy', 'Make attachment public', 'Make public')
      await page.waitForFunction(
        (n) => [...document.querySelectorAll('[data-attachment]')].find((r) => r.querySelector('[data-testid="attachment-name"]')?.innerText === n)?.dataset.private === '0',
        { timeout: 15000 },
        base(files.png),
      )
      const stored = (await mine.request('GET', `/api/v1/leads/${lead}/activities/`))[4].find((f) => f.file_name === base(files.png))
      if (stored.is_private || !stored.file_url.startsWith('/files/')) throw new Error(`stored ${JSON.stringify(stored)}`)
      const open = await fetchSignedOut(stored.file_url)
      if (open.status !== 200) throw new Error(`without the cookie, ${stored.file_url} answered ${open.status}`)
    })

    await step('Delete Attachment: confirmed, the file leaves the list and the backend', async () => {
      const row = await confirmOn(base(files.zip), 'attachment-delete', 'Delete Attachment', 'Delete')
      await waitRow(base(files.zip), false)
      const stored = (await mine.request('GET', `/api/v1/leads/${lead}/activities/`))[4]
      if (stored.some((f) => f.file_name === base(files.zip))) throw new Error('the backend still lists it')
      const left = ((await listTestFiles(api, filePrefix)) ?? []).filter((f) => f.name === row.file)
      if (left.length) throw new Error(`the File row ${row.file} is still there`)
    })

    // -------------------------------------------------------------- refusals
    await step('files the defaults skip: a blocked type and one over 25 MB, each with Vue\'s warning', async () => {
      await clickText('[data-testid="tab-new"]', 'Upload Attachment')
      await dialogOpen()
      await chooseFiles(files.exe, files.big)
      await waitForToast(`File "${base(files.exe)}" was skipped because of invalid file type`)
      await waitForToast(`File "${base(files.big)}" was skipped because size exceeds 25 MB`)
      if ((await uploadRows()).length) throw new Error('a skipped file was listed')
    })

    await step('Link: an address the backend refuses shows its sentence under the field', async () => {
      await page.click('[data-testid="uploader-link"]')
      await page.waitForSelector('[data-testid="uploader-web-link"]', { visible: true, timeout: 5000 })
      await page.type('[data-testid="uploader-web-link"]', `ftp://example.com/${linkName}`)
      await page.click('[data-testid="uploader-attach"]')
      await page.waitForFunction(() => document.querySelector('[data-testid="files-uploader"] [role="alert"]')?.innerText, { timeout: 15000 })
      const error = await page.$eval('[data-testid="files-uploader"] [role="alert"]', (e) => e.innerText)
      if (error !== 'URL must start with http:// or https://') throw new Error(`the dialog says "${error}"`)
      // The previous step's warnings close on their own; the screenshot shows the refusal alone.
      await page.waitForFunction(() => !document.querySelector('[data-sonner-toast]'), { timeout: 15000 }).catch(() => {})
      await sleep(400)
      await shot(page, 'lead-attachment-refused')
    }, { expect: [{ status: 417, path: `/api/v1/leads/upload/` }] })

    await step('Link: a web address is stored as the file, public, and nothing fetches it', async () => {
      const field = await page.$('[data-testid="uploader-web-link"]')
      await field.click({ count: 3 })
      await field.type(`https://example.com/${linkName}`)
      await page.click('[data-testid="uploader-attach"]')
      await dialogClosed()
      await waitRow(linkName)
      const row = await rowFor(linkName)
      if (row.private || row.image) throw new Error(`the link's row ${JSON.stringify(row)}`)
      const stored = (await mine.request('GET', `/api/v1/leads/${lead}/activities/`))[4].find((f) => f.file_name === linkName)
      if (stored?.file_url !== `https://example.com/${linkName}`) throw new Error(`stored ${JSON.stringify(stored)}`)
      if (outside.length) throw new Error(`the browser asked for ${outside.join(', ')}`)
    })

    await step('the Activity tab\'s New menu and the side panel\'s Attach a File open the same dialog', async () => {
      await page.click('[data-tab="activity"]')
      await tabSettled('activity')
      await page.click('[data-testid="new-activity"]')
      await page.waitForSelector('[role="menu"]', { visible: true, timeout: 5000 })
      await clickText('[role="menuitem"]', 'Upload Attachment')
      await dialogOpen()
      await closeDialog()
      await page.click('[data-testid="record-aside"] button[aria-label="Attach a File"]')
      await dialogOpen()
      await closeDialog()
    })

    // -------------------------------------------------------------- the comment box
    await step('Comment: a pasted picture is uploaded into the text, a text file attached; both open from the feed', async () => {
      await page.click('[data-testid="open-comment-box"]')
      await page.waitForSelector('[data-testid="comment-box"] .ProseMirror', { timeout: 15000 })
      await page.click('[data-testid="comment-box"] .ProseMirror')
      await page.keyboard.type(`${tag} pasted `)
      const bytes = png().toString('base64')
      await page.evaluate(
        (b64, fileName) => {
          const data = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
          const transfer = new DataTransfer()
          transfer.items.add(new File([data], fileName, { type: 'image/png' }))
          const event = new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true })
          document.querySelector('[data-testid="comment-box"] .ProseMirror').dispatchEvent(event)
        },
        bytes,
        `${filePrefix}pasted.png`,
      )
      await page.waitForSelector('[data-testid="comment-box"] .ProseMirror img[src^="/private/files/"]', { timeout: 15000 })
      const input = await page.$('[data-testid="comment-file"]')
      await input.uploadFile(files.comment)
      await page.waitForFunction((n) => document.querySelector('[data-testid="comment-box"]')?.innerText.includes(n), { timeout: 15000 }, base(files.comment))
      await page.click('[data-testid="comment-submit"]')
      await page.waitForFunction(
        (text) => [...document.querySelectorAll('[data-testid="comment"]')].some((c) => c.innerText.includes(text) && c.querySelector('img')?.naturalWidth > 0),
        { timeout: 20000 },
        `${tag} pasted`,
      )
      const comment = await page.evaluate((text) => {
        const c = [...document.querySelectorAll('[data-testid="comment"]')].find((x) => x.innerText.includes(text))
        return { src: c.querySelector('img')?.getAttribute('src'), files: [...c.querySelectorAll('[data-testid="attachment-item"]')].map((a) => a.innerText.trim()) }
      }, `${tag} pasted`)
      if (!comment.src.startsWith('/private/files/') || !comment.files.includes(base(files.comment))) throw new Error(`the comment shows ${JSON.stringify(comment)}`)
      await page.evaluate((n) => {
        const item = [...document.querySelectorAll('[data-testid="comment"] [data-testid="attachment-item"]')].find((a) => a.innerText.includes(n))
        item.querySelector('button').click()
      }, base(files.comment))
      await page.waitForFunction((t) => [...document.querySelectorAll('[role="dialog"]')].some((d) => d.innerText.includes(t)), { timeout: 15000 }, commentText)
      const dialog = await page.evaluate(() => {
        const d = [...document.querySelectorAll('[role="dialog"]')].pop()
        return { text: d.innerText, bold: d.querySelectorAll('b').length }
      })
      if (!dialog.text.includes('<b>not bold</b>') || dialog.bold) throw new Error(`the text file shows as ${JSON.stringify(dialog)}`)
      await page.keyboard.press('Escape')
      await sleep(300)
    })

    // -------------------------------------------------------------- the profile photo
    await step('Profile: a photo uploaded is saved, and the settings list\'s Profile item shows it', async () => {
      await page.goto(`${BASE}/settings/profile`, { waitUntil: 'domcontentloaded' })
      await page.waitForSelector('[data-testid="profile-photo-file"]', { timeout: 20000 })
      const input = await page.$('[data-testid="profile-photo-file"]')
      await input.uploadFile(files.photo)
      await waitForToast('Profile updated successfully')
      const stored = (await mine.request('GET', `/api/v1/users/${encodeURIComponent(me)}/`))?.user_image
      if (!stored?.includes(base(files.photo).replace('.png', ''))) throw new Error(`user_image stored as ${stored}`)
      records.photo = stored
      await page.waitForFunction(
        (src) => {
          const img = document.querySelector('[data-testid="settings-profile-item"] img')
          return img && img.getAttribute('src') === src && img.naturalWidth > 0
        },
        { timeout: 20000 },
        stored,
      )
      await page.waitForFunction((src) => document.querySelector(`[data-testid="profile-photo"] img[src="${src}"]`)?.naturalWidth > 0, { timeout: 15000 }, stored)
      await dismissToasts()
      await sleep(400)
      await shot(page, 'profile-photo')
    })

    await step('Profile: Remove Photo clears it, here and in the settings list', async () => {
      await page.hover('[data-testid="profile-photo"] button[aria-label="Change Photo"]')
      await page.click('[data-testid="profile-photo-remove"]')
      await waitForToast('Profile updated successfully')
      await page.waitForFunction(() => !document.querySelector('[data-testid="settings-profile-item"] img') && !document.querySelector('[data-testid="profile-photo"] img'), { timeout: 15000 })
      const stored = (await mine.request('GET', `/api/v1/users/${encodeURIComponent(me)}/`))?.user_image
      if (stored) throw new Error(`user_image stored as ${stored}`)
    })

    // -------------------------------------------------------------- the deal
    await step('Deal: a file of the lead it was made from is listed, and Delete removes it from the list and the backend', async () => {
      // A deal made from a lead lists the lead's files too (`activities/timeline.py`); the
      // record's `delete-attachment/` would delete only the deal's own, so Delete acts on the File.
      const source = await api.request('POST', '/api/v1/leads/', { first_name: `${tag} source lead`, status: 'New', lead_owner: me })
      const form = new FormData()
      form.append('file', new Blob([readFileSync(files.fromLead)], { type: 'text/plain' }), base(files.fromLead))
      form.append('docname', source.name)
      form.append('is_private', '1')
      await api.upload('/api/v1/leads/upload/', form)
      const converted = await api.request('POST', '/api/v1/deals/', { organization: `${tag} Org`, status: 'Qualification', deal_owner: me, lead: source.name })
      await openTab('deals', converted.name, 'attachments')
      await waitRow(base(files.fromLead))
      await confirmOn(base(files.fromLead), 'attachment-delete', 'Delete Attachment', 'Delete')
      await waitRow(base(files.fromLead), false)
      const listed = (await mine.request('GET', `/api/v1/deals/${converted.name}/activities/`))[4]
      if (listed.some((f) => f.file_name === base(files.fromLead))) throw new Error('the deal still lists it')
      const left = ((await listTestFiles(api, filePrefix)) ?? []).filter((f) => f.file_name === base(files.fromLead))
      if (left.length) throw new Error(`the File row is still there: ${JSON.stringify(left)}`)
    })

    await step('Deal: a file attached from the Attachments tab, then deleted', async () => {
      await openTab('deals', records.deal.name, 'attachments')
      await clickText('[data-testid="tab-new"]', 'Upload Attachment')
      await dialogOpen()
      await chooseFiles(files.deal)
      await page.waitForSelector(`[data-upload-file="${base(files.deal)}"]`, { timeout: 10000 })
      await page.click('[data-testid="uploader-attach"]')
      await dialogClosed()
      await waitRow(base(files.deal))
      const row = await rowFor(base(files.deal))
      if (!row.private) throw new Error('the file is not private')
      const stored = (await mine.request('GET', `/api/v1/deals/${records.deal.name}/activities/`))[4].find((f) => f.file_name === base(files.deal))
      if (!stored?.is_private) throw new Error(`stored ${JSON.stringify(stored)}`)
      await confirmOn(base(files.deal), 'attachment-delete', 'Delete Attachment', 'Delete')
      await waitRow(base(files.deal), false)
      const after = (await mine.request('GET', `/api/v1/deals/${records.deal.name}/activities/`))[4]
      if (after.some((f) => f.file_name === base(files.deal))) throw new Error('the backend still lists it')
    })
  } finally {
    await step('remove the test records and files; none is left', async () => {
      try {
        await stopInterception()
        await runOwnCleanups(forgets)
        const left = await asAdmin((s) => listTestFiles(s, filePrefix))
        if (left?.length) throw new Error(`files left: ${left.map((f) => `${f.file_name} (${f.attached_to_doctype} ${f.attached_to_name})`).join(', ')}`)
      } finally {
        await api?.close()
        await mine?.close()
      }
    })
  }
}
