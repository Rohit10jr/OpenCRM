/**
 * Row selection, the bulk actions and the export on backend_v2, per user (`react/lists-5`).
 *
 * On Leads: three rows selected show the banner's count and Vue's actions for leads; Bulk Edit
 * sets a field on all three (the API reads it back); Assign To assigns the Sales User and Clear
 * Assignment removes every assignee (the API reads both); Export downloads the selected rows
 * as CSV (parsed: exactly those three) and every row as Excel (an xlsx, by its content type
 * and its bytes); Convert to Deal converts a lead; a single selected lead opens the linked
 * documents dialog (its assignment notification), which deletes the link and then the lead;
 * three leads go through the bulk delete; twelve are queued to the worker and are gone, and the
 * list refreshed, once its outcome arrives over the socket. On Deals: three deals are deleted.
 * Refusals: a task an assignment notification names is refused to every user even with
 * "delete linked" (decided, `docs/UPSTREAM_BUGS.md` 62), and a contact someone else created is
 * refused to a Sales User and a Sales Manager (`specs/SECURITY_MODEL.md`, Contact); the
 * backend's item-by-item answer (PE-40) is shown and nothing is deleted.
 *
 * Everything is made through the API as Administrator, named `ZZ verify …`, owned by the user
 * where the user must see it, and removed at the end; the user's views are noted first and put
 * back (`views-data.mjs`). Downloads go to a folder of their own in the temp directory, removed
 * at the end.
 */
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { VERIFY_USERS } from '../config.mjs'
import { PREFIX, addCleanup } from '../cleanup.mjs'
import { LEAD_PREFIX, apiSession, removeTestLeads } from '../leads-data.mjs'
import { removeTestRecords } from '../pages-data.mjs'
import { clearStandardFilters, restoreViews, snapshotViews } from '../views-data.mjs'

export const name = 'lists-bulk'
export const signedIn = true

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const q = (value) => encodeURIComponent(typeof value === 'string' ? value : JSON.stringify(value))
const ORG = `${LEAD_PREFIX} Bulk Org`
const BULK = `${LEAD_PREFIX} Bulk`
const filtersOf = (fieldname, value) => `filters=${q([{ fieldname, operator: 'like', value }])}`

export async function run(ctx) {
  const { page, BASE, step, shot, user, userFor } = ctx
  const admin = userFor('administrator')
  const isAdmin = user.key === 'administrator'
  const isSalesUser = user.key === 'sales-user'
  const owner = isAdmin ? 'Administrator' : VERIFY_USERS[user.key].username
  const salesUser = VERIFY_USERS['sales-user'].username

  /** A call with the page's own token: what this user's API answers, with its status. */
  const asUser = (method, route, body) =>
    page.evaluate(
      async (verb, url, payload) => {
        const token = localStorage.getItem('crm:access_token')
        const response = await fetch(url, {
          method: verb,
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: payload === null ? undefined : JSON.stringify(payload),
        })
        const json = await response.json().catch(() => null)
        return { status: response.status, message: json?.message }
      },
      method,
      route,
      body ?? null,
    )

  /** The list has drawn and nothing is loading. */
  const settled = async () => {
    await page.waitForFunction(
      () =>
        (document.querySelector('[data-testid="list-footer"]') ||
          document.querySelector('[data-testid="list-empty"]')) &&
        !document.body.innerText.includes('Loading…') &&
        !document.querySelector('button[aria-label="Refresh"][disabled]'),
      { timeout: 20000 },
    )
    await sleep(400)
  }
  const open = async (route) => {
    await page.goto(`${BASE}${route}`, { waitUntil: 'domcontentloaded' })
    await settled()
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
  const rowNames = () =>
    page.$$eval('table tbody tr button[role="checkbox"]', (boxes) =>
      boxes.map((box) => box.getAttribute('aria-label').replace(/^Select /, '')),
    )
  /** Tick these rows, and see the banner count exactly them. */
  const select = async (names) => {
    for (const n of names) await page.click(`button[aria-label="Select ${n}"]`)
    const want = names.length === 1 ? '1 row selected' : `${names.length} rows selected`
    await page.waitForFunction(
      (text) => document.querySelector('[data-testid="selection-count"]')?.innerText.trim() === text,
      { timeout: 5000 },
      want,
    )
  }
  const bannerText = () => page.$eval('[data-testid="selection-count"]', (el) => el.innerText.trim()).catch(() => null)
  const openBulkMenu = async () => {
    await page.click('button[aria-label="Bulk actions"]')
    await page.waitForSelector('[data-testid="bulk-actions-menu"]', { timeout: 5000 })
  }
  const bulkAction = async (label) => {
    await openBulkMenu()
    await clickText('[data-testid="bulk-actions-menu"] [role="menuitem"]', label)
  }
  const toasts = () => page.$$eval('[data-sonner-toast]', (items) => items.map((t) => t.innerText.trim()))
  const waitForToast = (fragment, timeout = 15000) =>
    page.waitForFunction(
      (text) => [...document.querySelectorAll('[data-sonner-toast]')].some((t) => t.innerText.includes(text)),
      { timeout },
      fragment,
    )
  const dismissToasts = () => page.evaluate(() => document.querySelectorAll('[data-sonner-toast] button[aria-label="Close toast"]').forEach((b) => b.click()))
  const waitFor = (method, fragment) =>
    page.waitForResponse((r) => r.request().method() === method && r.url().includes(fragment), { timeout: 20000 })
  /** Which of these records the API still lists to this user. */
  const remaining = async (resource, names) => {
    const filters = q({ name: ['in', names.map(String)] })
    const { message } = await asUser('GET', `/api/v1/${resource}/?filters=${filters}&fields=${q(['name'])}&limit_page_length=0`)
    return (message ?? []).map((row) => String(row.name))
  }
  /** The list no longer shows any of these rows (it refetches after the action). */
  const goneFromList = (names) =>
    page.waitForFunction(
      (gone) => !gone.some((n) => document.querySelector(`button[aria-label="Select ${n}"]`)),
      { timeout: 20000 },
      names.map(String),
    )

  // ------------------------------------------------------------------ data
  let api = null
  let before = null
  let downloads = null
  /** The browser's download folder is set for this context below; put back when the group ends, as the page serves every later group. */
  let browserCdp = null
  const resetDownloads = async () => {
    await browserCdp?.send('Browser.setDownloadBehavior', { behavior: 'default', browserContextId: page.browserContext().id }).catch(() => {})
    await browserCdp?.detach().catch(() => {})
    browserCdp = null
  }
  const forgets = []
  const leads = {}
  const deals = []
  const tasks = []
  const contacts = []
  const LEADS_LIST = `/leads/view/list?${filtersOf('lead_name', BULK)}`

  await step('set up ZZ verify leads, deals, tasks and contacts (API, Administrator); note the user’s views; their standard views start unfiltered', async () => {
    api = await apiSession(BASE, admin)
    await removeTestLeads(api)
    await removeTestRecords(api)
    forgets.push(
      addCleanup('the lists-bulk test records', async () => {
        const cleaner = await apiSession(BASE, admin)
        try {
          await removeTestLeads(cleaner)
          await removeTestRecords(cleaner)
        } finally {
          await cleaner.close()
        }
      }),
    )
    await api.request('POST', '/api/v1/organizations/', { organization_name: ORG })
    const lead = async (key, leadOwner = owner) => {
      leads[key] = (
        await api.request('POST', '/api/v1/leads/', {
          first_name: `${BULK} ${key}`,
          last_name: user.key,
          email: `zz-verify-bulk-${key.replace(/ /g, "-")}@example.com`,
          organization: ORG,
          status: 'New',
          no_of_employees: '1-10',
          lead_owner: leadOwner,
        })
      ).name
    }
    for (const key of ['a', 'b', 'c', 'd', 'e', 'f', 'convert']) await lead(key)
    // Assigned to someone other than Administrator, who made it: the assignment notifies them,
    // and the notification links to the lead.
    await lead('single', isAdmin ? salesUser : owner)
    for (let n = 0; n < 12; n++) await lead(`queued ${String(n).padStart(2, '0')}`)
    for (let n = 0; n < 3; n++) {
      deals.push(
        (
          await api.request('POST', '/api/v1/deals/', {
            organization: ORG,
            status: 'Qualification',
            deal_owner: owner,
            email: `zz-verify-bulk-deal-${n}@example.com`,
          })
        ).name,
      )
    }
    // Assigned to the Sales User by Administrator: the notification names each task.
    for (let n = 0; n < 2; n++) {
      tasks.push(
        String(
          (await api.request('POST', '/api/v1/tasks/', { title: `${BULK} Task ${n}`, status: 'Todo', assigned_to: salesUser })).name,
        ),
      )
    }
    for (let n = 0; n < 2; n++) {
      contacts.push((await api.request('POST', '/api/v1/contacts/', { first_name: `${BULK} Contact ${n}`, last_name: 'Person' })).name)
    }

    downloads = mkdtempSync(path.join(os.tmpdir(), PREFIX.downloads))
    forgets.push(addCleanup('the lists-bulk downloads', () => rmSync(downloads, { recursive: true, force: true })))
    browserCdp = await page.browser().target().createCDPSession()
    await browserCdp.send('Browser.setDownloadBehavior', {
      behavior: 'allow',
      downloadPath: downloads,
      browserContextId: page.browserContext().id,
    })

    await open(LEADS_LIST)
    before = await snapshotViews(async (method, route, body) => (await asUser(method, route, body)).message, user.username)
    forgets.push(
      addCleanup(`${user.key}'s views`, async () => {
        const self = await apiSession(BASE, user)
        try {
          await restoreViews(self.request, user.username, before)
        } finally {
          await self.close()
        }
      }),
    )
    const cleared = await clearStandardFilters(async (method, route, body) => (await asUser(method, route, body)).message, user.username, ['CRM Lead', 'CRM Deal', 'CRM Task', 'Contact'])
    console.log(`        leads ${Object.values(leads).length}; deals ${deals.join(', ')}; tasks ${tasks.join(', ')}; filters cleared on the standard views of ${cleared.length ? cleared.join(', ') : 'none (none had any)'}`)
  })

  /** A file the browser saved, once it is complete. */
  const downloaded = async (fileName) => {
    const file = path.join(downloads, fileName)
    for (let i = 0; i < 50; i++) {
      if (existsSync(file) && !readdirSync(downloads).some((f) => f.endsWith('.crdownload'))) return file
      await sleep(200)
    }
    throw new Error(`no ${fileName} in the downloads (${readdirSync(downloads).join(', ') || 'empty'})`)
  }
  const exportAs = async ({ type, all }) => {
    await page.click('button[aria-label="More Options"]')
    await clickText('[role="menuitem"]', 'Export')
    await page.waitForSelector('[data-testid="export-dialog"]', { timeout: 5000 })
    await page.select('[data-testid="export-type"]', type)
    if (all) await page.click('[data-testid="export-all"]')
    for (const f of readdirSync(downloads)) rmSync(path.join(downloads, f), { force: true })
    const response = waitFor('GET', '/api/v1/leads/export/')
    await clickText('[data-testid="export-dialog"] button', 'Download')
    return response
  }

  try {
    const abc = () => [leads.a, leads.b, leads.c]

    await step('Leads: three rows selected show the banner’s count and Vue’s actions for leads', async () => {
      await open(LEADS_LIST)
      const shown = await rowNames()
      if (!abc().every((n) => shown.includes(n))) throw new Error(`the list shows ${shown.join(', ')}`)
      await select(abc())
      const text = await bannerText()
      if (text !== '3 rows selected') throw new Error(`the banner reads "${text}"`)
      await openBulkMenu()
      const items = await page.$$eval('[data-testid="bulk-actions-menu"] [role="menuitem"]', (els) => els.map((e) => e.innerText.trim()))
      const want = ['Edit', 'Delete', 'Assign To', 'Clear Assignment', 'Convert to Deal']
      if (items.join('|') !== want.join('|')) throw new Error(`the menu offers ${items.join(', ')}`)
      await shot(page, 'leads-bulk-selected')
      await page.keyboard.press('Escape')
    })

    await step('Leads: Bulk Edit sets the field on all three (API)', async () => {
      await bulkAction('Edit')
      await page.waitForSelector('[data-testid="bulk-edit-dialog"]', { timeout: 5000 })
      await page.click('[data-testid="bulk-edit-field"]')
      await page.waitForSelector('[data-field-picker] [data-value="no_of_employees"]', { timeout: 5000 })
      await page.click('[data-field-picker] [data-value="no_of_employees"]')
      await page.waitForSelector('select[data-testid="bulk-edit-value"]', { timeout: 5000 })
      await page.select('select[data-testid="bulk-edit-value"]', '201-500')
      await shot(page, 'leads-bulk-edit')
      const write = waitFor('POST', '/api/v1/leads/bulk-update/')
      await clickText('[data-testid="bulk-edit-dialog"] button', 'Update 3 Records')
      const answer = await (await write).json()
      if (answer.message?.length) throw new Error(`not updated: ${answer.message.join(', ')}`)
      await settled()
      if (await bannerText()) throw new Error('the rows are still selected')
      for (const n of abc()) {
        const { message } = await asUser('GET', `/api/v1/leads/${n}/`)
        if (message?.no_of_employees !== '201-500') throw new Error(`${n} has ${message?.no_of_employees}`)
      }
    })

    await step('Leads: Bulk Edit to a lost status without a reason names each record not updated; none changes', async () => {
      await open(LEADS_LIST)
      await select(abc())
      await bulkAction('Edit')
      await page.waitForSelector('[data-testid="bulk-edit-dialog"]', { timeout: 5000 })
      await page.click('[data-testid="bulk-edit-field"]')
      await page.waitForSelector('[data-field-picker] [data-value="status"]', { timeout: 5000 })
      await page.click('[data-field-picker] [data-value="status"]')
      // Status is a Link: search the statuses and pick Junk, a lost one.
      await page.waitForSelector('[data-testid="bulk-edit-value"] button', { timeout: 5000 })
      await page.click('[data-testid="bulk-edit-value"] button')
      await page.waitForSelector('input[placeholder="Search CRM Lead Status…"]', { timeout: 5000 })
      await page.type('input[placeholder="Search CRM Lead Status…"]', 'Junk')
      await page.waitForFunction(() => [...document.querySelectorAll('li button')].some((b) => b.innerText.trim().startsWith('Junk')), { timeout: 8000 })
      await page.evaluate(() => [...document.querySelectorAll('li button')].find((b) => b.innerText.trim().startsWith('Junk')).click())
      const write = waitFor('POST', '/api/v1/leads/bulk-update/')
      await clickText('[data-testid="bulk-edit-dialog"] button', 'Update 3 Records')
      const answer = (await (await write).json()).message
      if ([...(answer ?? [])].sort().join() !== [...abc()].sort().join()) throw new Error(`answered ${JSON.stringify(answer)}`)
      await waitForToast('Failed to update 3 documents')
      const shown = (await toasts()).find((t) => t.includes('Bulk Operation Failed')) ?? ''
      if (!abc().every((n) => shown.includes(n))) throw new Error(`the toast reads ${shown}`)
      console.log(`        ${shown.replace(/\n/g, ' / ')}`)
      for (const n of abc()) {
        const { message } = await asUser('GET', `/api/v1/leads/${n}/`)
        if (message?.status !== 'New') throw new Error(`${n} is ${message?.status}`)
      }
      await dismissToasts()
    })

    await step('Leads: Assign To assigns the Sales User to all three (API)', async () => {
      await open(LEADS_LIST)
      await select(abc())
      await bulkAction('Assign To')
      await page.waitForSelector('[data-testid="bulk-assign-dialog"]', { timeout: 5000 })
      await page.click('[data-testid="assignees"]')
      await page.waitForSelector(`[data-testid="assign-picker"] [data-user="${salesUser}"]`, { timeout: 5000 })
      await page.click(`[data-testid="assign-picker"] [data-user="${salesUser}"]`)
      await page.waitForFunction(
        (u) => document.querySelector(`[data-testid="assignees"] button[aria-label="Remove ${u}"]`),
        { timeout: 5000 },
        salesUser,
      )
      await shot(page, 'leads-bulk-assign')
      const write = waitFor('POST', '/api/v1/leads/bulk-assign/')
      await clickText('[data-testid="bulk-assign-dialog"] button', 'Update')
      const sent = await write
      if (sent.status() !== 200) throw new Error('the bulk assign was refused')
      const body = JSON.parse(sent.request().postData())
      if ([...JSON.parse(body.name)].sort().join() !== [...abc()].sort().join()) throw new Error(`sent ${body.name}`)
      await settled()
      for (const n of abc()) {
        const { message } = await asUser('GET', `/api/v1/leads/${n}/assigned-users/`)
        if (!message?.includes(salesUser)) throw new Error(`${n} is assigned to ${message?.join(', ')}`)
      }
    })

    await step('Leads: Export of the selected rows as CSV downloads exactly those three', async () => {
      await open(LEADS_LIST)
      await select(abc())
      await page.click('button[aria-label="More Options"]')
      await clickText('[role="menuitem"]', 'Export')
      await page.waitForSelector('[data-testid="export-dialog"]', { timeout: 5000 })
      await page.select('[data-testid="export-type"]', 'CSV')
      await shot(page, 'leads-export-dialog')
      await page.keyboard.press('Escape')
      const response = await exportAs({ type: 'CSV', all: false })
      if (response.status() !== 200) throw new Error(`the export answered ${response.status()}`)
      if (!response.headers()['content-type']?.startsWith('text/csv')) throw new Error(`content type ${response.headers()['content-type']}`)
      const lines = readFileSync(await downloaded('CRM Lead.csv'), 'utf8').trim().split('\n')
      // The list's columns, so the lead's name, not its ID: `<BULK> <key> <user>`.
      const names = lines.slice(1).map((line) => line.split(',')[1]?.replace(/"/g, ''))
      const want = ['a', 'b', 'c'].map((key) => `${BULK} ${key} ${user.key}`)
      console.log(`        header ${lines[0]}; rows ${names.join(', ')}`)
      if (lines.length !== 4 || [...names].sort().join() !== want.join()) {
        throw new Error(`the CSV holds ${lines.length - 1} rows: ${names.join(', ')}`)
      }
      await page.click('button[aria-label="Unselect all"]')
    })

    await step('Leads: Export of every row as Excel downloads an xlsx', async () => {
      const response = await exportAs({ type: 'Excel', all: true })
      const type = response.headers()['content-type']
      if (type !== 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') throw new Error(`content type ${type}`)
      const bytes = readFileSync(await downloaded('CRM Lead.xlsx'))
      if (bytes.length < 1000 || bytes.subarray(0, 2).toString() !== 'PK') throw new Error(`the file is ${bytes.length} bytes`)
      console.log(`        CRM Lead.xlsx, ${bytes.length} bytes`)
    })

    await step('Leads: Clear Assignment leaves all three with no assignee (API); a Sales User no longer sees them', async () => {
      await open(LEADS_LIST)
      await select(abc())
      await bulkAction('Clear Assignment')
      await page.waitForSelector('[data-testid="clear-assignment-dialog"]', { timeout: 5000 })
      const write = waitFor('POST', '/api/v1/leads/bulk-unassign/')
      await clickText('[data-testid="clear-assignment-dialog"] button', 'Clear Assignment')
      if ((await write).status() !== 200) throw new Error('the clear was refused')
      await waitForToast('Assignment Cleared Successfully')
      await settled()
      // Read as Administrator: clearing the owner's assignment also clears the lead's owner, so a
      // Sales User no longer sees these leads, and the list drops them.
      for (const n of abc()) {
        const assigned = await api.request('GET', `/api/v1/leads/${n}/assigned-users/`)
        if (assigned?.length) throw new Error(`${n} is still assigned to ${assigned.join(', ')}`)
      }
      if (isSalesUser) await goneFromList(abc())
      await dismissToasts()
    })

    await step('Leads: Convert to Deal converts the lead (API)', async () => {
      await open(LEADS_LIST)
      await select([leads.convert])
      await bulkAction('Convert to Deal')
      await page.waitForSelector('[data-testid="convert-dialog"]', { timeout: 5000 })
      const write = waitFor('POST', `/api/v1/leads/${leads.convert}/convert-to-deal/`)
      await clickText('[data-testid="convert-dialog"] button', 'Convert')
      if ((await write).status() !== 200) throw new Error('the conversion was refused')
      await waitForToast('Converted Successfully')
      await settled()
      const { message } = await asUser('GET', `/api/v1/leads/${leads.convert}/`)
      if (!message?.converted) throw new Error('the lead is not converted')
      if ((await rowNames()).includes(leads.convert)) throw new Error('the converted lead is still listed')
      await dismissToasts()
    })

    await step('Leads: one lead selected offers its linked notification; Delete All, then Delete removes it', async () => {
      await open(LEADS_LIST)
      await select([leads.single])
      await bulkAction('Delete')
      await page.waitForSelector('[data-testid="linked-docs"] [data-linked-doc]', { timeout: 8000 })
      const title = await page.$eval('[data-testid="delete-dialog"] h2', (el) => el.innerText.trim())
      if (title !== 'Delete or unlink linked documents') throw new Error(`the dialog is titled ${title}`)
      const masters = await page.$$eval('[data-testid="linked-docs"] tbody td:last-child', (tds) => tds.map((td) => td.innerText.trim()))
      if (!masters.includes('Notification')) throw new Error(`linked: ${masters.join(', ')}`)
      await clickText('[data-testid="delete-dialog"] button', 'Delete All')
      await page.waitForFunction(() => document.querySelector('[data-testid="delete-dialog"]')?.innerText.includes('Are you sure you want to delete all linked item(s)?'), { timeout: 5000 })
      const unlink = waitFor('POST', `/api/v1/leads/${leads.single}/linked-documents/`)
      await clickText('[data-testid="delete-dialog"] button', 'Delete Linked Item')
      if ((await unlink).status() !== 200) throw new Error('deleting the linked documents was refused')
      await page.waitForFunction(
        (n) => document.querySelector('[data-testid="delete-dialog"]')?.innerText.includes(`Are you sure you want to delete CRM Lead - ${n}?`),
        { timeout: 8000 },
        leads.single,
      )
      const remove = waitFor('DELETE', `/api/v1/leads/${leads.single}/`)
      await clickText('[data-testid="delete-dialog"] button', 'Delete')
      if ((await remove).status() !== 200) throw new Error('the delete was refused')
      await goneFromList([leads.single])
      if ((await remaining('leads', [leads.single])).length) throw new Error('the lead is still there')
    })

    // Not a, b and c: assigning them to the Sales User notified her, and a Sales Manager may not
    // remove her notification, so the server refuses those leads to him (the report has it).
    const def = () => [leads.d, leads.e, leads.f]
    await step('Leads: three leads deleted together are gone from the list and the API', async () => {
      await open(LEADS_LIST)
      await select(def())
      await bulkAction('Delete')
      await page.waitForSelector('[data-testid="bulk-delete-dialog"]', { timeout: 5000 })
      await clickText('[data-testid="bulk-delete-dialog"] button', 'Delete 3 items')
      await page.waitForSelector('[data-testid="bulk-delete-confirm"]', { timeout: 5000 })
      await shot(page, 'leads-bulk-delete-confirm')
      const write = waitFor('POST', '/api/v1/leads/bulk-delete/')
      await clickText('[data-testid="bulk-delete-confirm"] button', 'Delete')
      const answer = (await (await write).json()).message
      if (answer?.failed?.length || answer?.deleted?.length !== 3) throw new Error(`answered ${JSON.stringify(answer)}`)
      await goneFromList(def())
      const left = await remaining('leads', def())
      if (left.length) throw new Error(`${left.join(', ')} still there`)
    })

    await step('Leads: twelve leads are queued; the worker’s outcome arrives and the list is refreshed', async () => {
      await open(`/leads/view/list?${filtersOf('lead_name', `${BULK} queued`)}`)
      const queued = Object.entries(leads).filter(([key]) => key.startsWith('queued')).map(([, n]) => n)
      const shown = await rowNames()
      if ([...shown].sort().join() !== [...queued].sort().join()) throw new Error(`the list shows ${shown.join(', ')}`)
      await select([queued[0]])
      await clickText('[data-testid="selection-banner"] button', 'Select all')
      const text = await bannerText()
      if (text !== `${queued.length} rows selected`) throw new Error(`the banner reads "${text}"`)
      await bulkAction('Delete')
      await clickText('[data-testid="bulk-delete-dialog"] button', `Unlink & Delete ${queued.length} items`)
      await page.waitForSelector('[data-testid="bulk-delete-confirm"]', { timeout: 5000 })
      const write = waitFor('POST', '/api/v1/leads/bulk-delete/')
      await clickText('[data-testid="bulk-delete-confirm"] button', 'Unlink & Delete')
      const answer = (await (await write).json()).message
      if (answer !== 'success') throw new Error(`answered ${JSON.stringify(answer)}, not queued`)
      await waitForToast('Deleted all documents successfully', 60000)
      await page.waitForFunction(() => document.querySelector('[data-testid="list-empty"]'), { timeout: 20000 })
      const left = await remaining('leads', queued)
      if (left.length) throw new Error(`${left.join(', ')} still there`)
      console.log(`        ${queued.length} queued; toasts: ${(await toasts()).join(' | ')}`)
      await dismissToasts()
    })

    await step('Deals: three deals deleted together are gone from the list and the API', async () => {
      await open(`/deals/view/list?${filtersOf('organization', ORG)}`)
      const shown = await rowNames()
      if (!deals.every((n) => shown.includes(n))) throw new Error(`the list shows ${shown.join(', ')}`)
      await select(deals)
      await openBulkMenu()
      const items = await page.$$eval('[data-testid="bulk-actions-menu"] [role="menuitem"]', (els) => els.map((e) => e.innerText.trim()))
      if (items.join('|') !== 'Edit|Delete|Assign To|Clear Assignment') throw new Error(`the menu offers ${items.join(', ')}`)
      await clickText('[data-testid="bulk-actions-menu"] [role="menuitem"]', 'Delete')
      await clickText('[data-testid="bulk-delete-dialog"] button', 'Delete 3 items')
      const write = waitFor('POST', '/api/v1/deals/bulk-delete/')
      await clickText('[data-testid="bulk-delete-confirm"] button', 'Delete')
      const answer = (await (await write).json()).message
      if (answer?.deleted?.length !== 3) throw new Error(`answered ${JSON.stringify(answer)}`)
      await goneFromList(deals)
      const left = await remaining('deals', deals)
      if (left.length) throw new Error(`${left.join(', ')} still there`)
    })

    /** Delete two rows of a list together and expect each refused, as the backend says. */
    const refused = async ({ route, resource, names, sentence, screenshot }) => {
      await open(route)
      await select(names)
      await bulkAction('Delete')
      await clickText('[data-testid="bulk-delete-dialog"] button', `Delete ${names.length} items`)
      const write = waitFor('POST', `/api/v1/${resource}/bulk-delete/`)
      await clickText('[data-testid="bulk-delete-confirm"] button', 'Delete')
      const answer = (await (await write).json()).message
      if (answer?.deleted?.length || answer?.failed?.length !== names.length) throw new Error(`answered ${JSON.stringify(answer)}`)
      await waitForToast('Bulk Operation Failed')
      const shown = (await toasts()).find((t) => t.includes('Bulk Operation Failed'))
      for (const item of answer.failed) if (!shown.includes(item.message)) throw new Error(`the toast reads ${shown}`)
      if (!answer.failed.every((item) => sentence.test(item.message))) throw new Error(`refused with ${answer.failed.map((f) => f.message).join('; ')}`)
      console.log(`        ${shown.replace(/\n/g, ' / ')}`)
      // After the toast's entrance, which is still fading in when it first matches.
      await sleep(1000)
      if (screenshot) await shot(page, screenshot)
      await settled()
      const left = await remaining(resource, names)
      if (left.length !== names.length) throw new Error(`only ${left.join(', ')} left`)
      const listed = await rowNames()
      if (!names.every((n) => listed.includes(String(n)))) throw new Error(`the list shows ${listed.join(', ')}`)
      await dismissToasts()
    }

    await step('Tasks: a task its assignment notification names is refused, even with delete linked; nothing is deleted', async () => {
      await refused({
        route: `/tasks/view/list?${filtersOf('title', BULK)}`,
        resource: 'tasks',
        names: tasks,
        sentence: /^Cannot delete or cancel because CRM Task \S+ is linked with CRM Notification /,
        screenshot: 'tasks-bulk-delete-refused',
      })
    })

    if (!isAdmin) {
      await step('Contacts: a contact Administrator created is refused to this user; nothing is deleted', async () => {
        await refused({
          route: `/contacts/view/list?${filtersOf('first_name', BULK)}`,
          resource: 'contacts',
          names: contacts,
          sentence: /^No permission to delete Contact /,
          screenshot: 'contacts-bulk-delete-refused',
        })
      })
    }

    await step('More Options offers Export to this user off kanban', async () => {
      await open(LEADS_LIST)
      await page.click('button[aria-label="More Options"]')
      const items = await page.$$eval('[role="menuitem"]', (els) => els.map((e) => e.innerText.trim()))
      const want = isAdmin || user.key === 'sales-manager' ? ['Export', 'Customize Quick Filters'] : ['Export']
      if (items.join('|') !== want.join('|')) throw new Error(`More Options offers ${items.join(', ')}`)
      await page.keyboard.press('Escape')
    })
  } finally {
    // ---------------------------------------------------------------- clean up
    await step('put the user’s views back, and remove the test records and downloads', async () => {
      const self = await apiSession(BASE, user)
      try {
        const done = before ? await restoreViews(self.request, user.username, before) : []
        console.log(`        ${done.length ? done.join('; ') : 'nothing to put back'}`)
      } finally {
        await self.close()
      }
      const cleaner = api ?? (await apiSession(BASE, admin))
      try {
        await removeTestLeads(cleaner)
        await removeTestRecords(cleaner)
      } finally {
        await cleaner.close()
      }
      await resetDownloads()
      if (downloads) rmSync(downloads, { recursive: true, force: true })
      forgets.forEach((forget) => forget())
    })
  }
}
