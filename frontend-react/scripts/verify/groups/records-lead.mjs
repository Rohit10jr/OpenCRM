/**
 * The Lead record screen on backend_v2, per user (`react/records-1`): `pages/Lead.vue`.
 *
 * Each user gets their own `ZZ verify Rec …` leads, owned by them, made through the API as
 * Administrator: one to work on, one to convert and one to delete; and one owned by
 * Administrator alone, which a Sales User may not see (`backend_v2/sales/permissions.py`: a
 * Sales User reads the leads they own or are assigned; a Sales Manager outside the hierarchy
 * and Administrator read every lead). A comment with hostile HTML is posted on the working
 * lead through the API, as any client could store it.
 *
 * Steps: the lead opens from the list; the header and the side panel show the API's values;
 * a text field, a Select and a Link (by search) are edited and survive a reload, equal in the
 * API; an empty mandatory field and an invalid email show their messages and change nothing;
 * the status changes, and a Lost status asks for a reason (cancelled: nothing changes);
 * another user is assigned and removed; like and unlike; a comment with a mention appears in
 * the timeline, the box closing as it is sent, and the mentioned user has a Mention notification;
 * a refused comment closes the box and its text is there when the box is opened again; the
 * hostile comment is inert; the title follows First Name (a lead has no rename in Vue); Convert to Deal lands on
 * the new deal and the lead is converted; Delete goes through the linked documents and back
 * to the list, the lead gone in the API; a lead that does not exist shows "Document not
 * found"; the other user's lead is refused to a Sales User and opens for the others.
 *
 * The stock lead layouts hold no Select and no editable Date. For the Select step the group
 * adds No. of Employees to the lead's side-panel layout through the API and puts the layout
 * back at the end (DEVIATIONS 17); a lead has no editable Date at all.
 */
import { VERIFY_USERS } from '../config.mjs'
import { addCleanup, runOwnCleanups } from '../cleanup.mjs'
import { LEAD_PREFIX, apiSession } from '../leads-data.mjs'

export const name = 'records-lead'
export const signedIn = true

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const q = (value) => encodeURIComponent(typeof value === 'string' ? value : JSON.stringify(value))
const REC = `${LEAD_PREFIX} Rec`
const LAYOUT = '/api/v1/fields-layouts/CRM%20Lead-Side%20Panel/'
/**
 * Remove this group's own records only (`ZZ verify Rec …`), never another group's: another run
 * may be working on its own `ZZ verify` records at the same time. The deals a conversion made
 * first (they name the contacts and organizations), then the leads with what links to them
 * (assignment and mention notifications), the contacts and the organizations.
 */
async function removeOwnRecords(api) {
  const like = (field) => ({ [field]: ['like', `${REC}%`] })
  const targets = [
    ['deals', like('organization')],
    ['leads', like('first_name')],
    ['contacts', like('first_name')],
    ['organizations', like('organization_name')],
  ]
  for (const [resource, filters] of targets) {
    const rows = (await api.request('GET', `/api/v1/${resource}/?filters=${q(filters)}&fields=${q(['name'])}&limit_page_length=0`)) ?? []
    const names = rows.map((row) => row.name)
    for (let start = 0; start < names.length; start += 10) {
      const result = await api.request('POST', `/api/v1/${resource}/bulk-delete/`, {
        items: names.slice(start, start + 10),
        delete_linked: true,
      })
      if (result?.failed?.length) {
        throw new Error(`${resource} not deleted: ${result.failed.map((f) => `${f.name} (${f.message})`).join(', ')}`)
      }
    }
  }
}

/** Another user to assign and to mention: never the user running. */
const OTHER = { administrator: 'grace@example.com', 'sales-manager': 'ada@example.com', 'sales-user': 'grace@example.com' }

export async function run(ctx) {
  const { page, BASE, step, shot, user, userFor } = ctx
  const admin = userFor('administrator')
  const isAdmin = user.key === 'administrator'
  const isSalesUser = user.key === 'sales-user'
  const me = isAdmin ? 'Administrator' : VERIFY_USERS[user.key].username
  const other = OTHER[user.key]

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
  const leadOf = async (lead) => (await asUser('GET', `/api/v1/leads/${lead}/`)).message
  const waitForToast = (fragment, timeout = 15000) =>
    page.waitForFunction(
      (text) => [...document.querySelectorAll('[data-sonner-toast]')].some((t) => t.innerText.includes(text)),
      { timeout },
      fragment,
    )
  const dismissToasts = () =>
    page.evaluate(() => document.querySelectorAll('[data-sonner-toast] button[aria-label="Close toast"]').forEach((b) => b.click()))
  const waitFor = (method, fragment) =>
    page.waitForResponse((r) => r.request().method() === method && r.url().includes(fragment), { timeout: 20000 })
  /** The record has drawn: its side panel, and the timeline (or its empty state) settled. */
  const settled = async () => {
    await page.waitForSelector('[data-testid="side-panel"] [data-field]', { timeout: 20000 })
    await page.waitForFunction(
      () => document.querySelector('[data-testid="timeline"], [data-testid="timeline-empty"]') && !document.body.innerText.includes('Loading...'),
      { timeout: 20000 },
    )
    await sleep(400)
  }
  // No hash: going to the same address with a hash would only scroll, not load the page afresh.
  const openLead = async (lead) => {
    await page.goto(`${BASE}/leads/${lead}`, { waitUntil: 'domcontentloaded' })
    await settled()
  }
  const inputValue = (field) => page.$eval(`[data-field="${field}"] input`, (input) => input.value)
  const setInput = async (field, text) => {
    const input = await page.$(`[data-field="${field}"] input`)
    await input.click()
    await page.keyboard.down('Control')
    await page.keyboard.press('KeyA')
    await page.keyboard.up('Control')
    await page.keyboard.press('Backspace')
    if (text) await input.type(text)
    await page.keyboard.press('Enter')
  }
  const statusText = () => page.$eval('[data-testid="status-button"]', (b) => b.innerText.trim())
  const chooseStatus = async (label) => {
    await page.click('[data-testid="status-button"]')
    await page.waitForSelector('[data-testid="status-menu"] [role="menuitem"]', { timeout: 5000 })
    await page.evaluate((text) => {
      const item = [...document.querySelectorAll('[data-testid="status-menu"] [role="menuitem"]')].find((el) => el.innerText.trim() === text)
      if (!item) throw new Error(`no status ${text}`)
      item.click()
    }, label)
  }

  // ------------------------------------------------------------------ data
  let api = null
  let layoutBefore = null
  const forgets = []
  const leads = {}
  const deals = []

  await step('set up ZZ verify Rec leads and the side-panel Select (API, Administrator)', async () => {
    api = await apiSession(BASE, admin)
    await removeOwnRecords(api)
    forgets.push(
      addCleanup('the records-lead test records', async () => {
        const cleaner = await apiSession(BASE, admin)
        try {
          await removeOwnRecords(cleaner)
        } finally {
          await cleaner.close()
        }
      }),
    )
    const make = async (key, owner, extra = {}) => {
      leads[key] = (
        await api.request('POST', '/api/v1/leads/', {
          first_name: `${REC} ${key}`,
          last_name: user.key,
          email: `zz-verify-rec-${key}-${user.key}@example.com`,
          organization: `${REC} Org ${user.key}`,
          status: 'New',
          lead_owner: owner,
          ...extra,
        })
      ).name
    }
    await make('work', me, { website: 'zz-verify.example.com', no_of_employees: '1-10' })
    await make('convert', me)
    await make('delete', me)
    await make('gone', me)
    await make('hidden', 'Administrator')
    // Stored as any client could store it: the screen must render it inert.
    await api.request('POST', `/api/v1/leads/${leads.work}/comments/`, {
      content: `<p>${REC} hostile <img src="x" onerror="window.__zzXss=1"><script>window.__zzXss=2</script></p>`,
    })
    const layout = await api.request('GET', LAYOUT)
    const sections = JSON.parse(layout.layout)
    const details = sections.find((section) => section.name === 'details_section')
    if (!details.columns[0].fields.includes('no_of_employees')) {
      layoutBefore = layout.layout
      details.columns[0].fields.push('no_of_employees')
      await api.request('PATCH', LAYOUT, { layout: JSON.stringify(sections) })
      forgets.push(
        addCleanup('the lead side-panel layout', async () => {
          const cleaner = await apiSession(BASE, admin)
          try {
            await cleaner.request('PATCH', LAYOUT, { layout: layoutBefore })
          } finally {
            await cleaner.close()
          }
        }),
      )
    }
    console.log(`        leads ${Object.values(leads).join(', ')}`)
  })

  try {
    await step('the lead opens from the list; header and side panel show the API’s values', async () => {
      const filters = q([{ fieldname: 'lead_name', operator: 'like', value: `${REC} work ${user.key}` }])
      await page.goto(`${BASE}/leads/view/list?filters=${filters}`, { waitUntil: 'domcontentloaded' })
      await page.waitForSelector('table tbody tr', { timeout: 20000 })
      await page.click('table tbody tr:first-child td:nth-child(2)')
      await page.waitForFunction((lead) => location.pathname === `/leads/${lead}`, { timeout: 15000 }, leads.work)
      await settled()
      const lead = await leadOf(leads.work)
      const title = await page.$eval('[data-testid="record-title"]', (el) => el.innerText.trim())
      const crumb = await page.$eval('[data-testid="breadcrumbs"]', (el) => el.innerText.replace(/\s+/g, ' ').trim())
      if (title !== lead.lead_name) throw new Error(`title "${title}", API "${lead.lead_name}"`)
      if (crumb !== `Leads / ${lead.lead_name}`) throw new Error(`breadcrumb "${crumb}"`)
      if ((await statusText()) !== lead.status) throw new Error(`status "${await statusText()}", API "${lead.status}"`)
      for (const field of ['first_name', 'last_name', 'email', 'website', 'organization']) {
        const shown = await inputValue(field)
        if (shown !== (lead[field] ?? '')) throw new Error(`${field} shows "${shown}", API "${lead[field]}"`)
      }
      const select = await page.$eval('[data-field="no_of_employees"] select', (el) => el.value)
      if (select !== lead.no_of_employees) throw new Error(`No. of Employees shows "${select}"`)
      const tabs = await page.$$eval('[role="tab"]', (items) => items.map((t) => t.innerText.trim()))
      if (tabs.slice(0, 8).join(',') !== 'Activity,Emails,Comments,Data,Calls,Tasks,Notes,Attachments') {
        throw new Error(`tabs ${tabs.join(', ')}`)
      }
      const timeline = await page.$eval('[data-testid="timeline"]', (el) => el.innerText)
      if (!timeline.includes('created this lead')) throw new Error('the timeline has no creation entry')
      await shot(page, 'lead-record')
    })

    await step('a text field, a Select and a Link (searched) save and survive a reload, equal in the API', async () => {
      await openLead(leads.work)
      const website = `zz-verify-${user.key}.example.org`
      const saved = waitFor('PATCH', `/api/v1/leads/${leads.work}/`)
      await setInput('website', website)
      await saved
      await waitForToast('Document updated successfully')
      await dismissToasts()

      const select = waitFor('PATCH', `/api/v1/leads/${leads.work}/`)
      await page.select('[data-field="no_of_employees"] select', '51-200')
      await select

      await page.click('[data-field="source"] button')
      await page.waitForSelector('[data-radix-popper-content-wrapper] input', { timeout: 5000 })
      await page.type('[data-radix-popper-content-wrapper] input', 'Camp')
      await page.waitForFunction(
        () => [...document.querySelectorAll('[data-radix-popper-content-wrapper] li button')].some((b) => b.innerText.includes('Campaign')),
        { timeout: 10000 },
      )
      const link = waitFor('PATCH', `/api/v1/leads/${leads.work}/`)
      await page.evaluate(() =>
        [...document.querySelectorAll('[data-radix-popper-content-wrapper] li button')].find((b) => b.innerText.includes('Campaign')).click(),
      )
      await link
      await shot(page, 'lead-side-panel-edit')

      await page.reload({ waitUntil: 'domcontentloaded' })
      await settled()
      const lead = await leadOf(leads.work)
      if (lead.website !== website || (await inputValue('website')) !== website) throw new Error(`website is "${lead.website}"`)
      const shown = await page.$eval('[data-field="no_of_employees"] select', (el) => el.value)
      if (lead.no_of_employees !== '51-200' || shown !== '51-200') throw new Error(`No. of Employees is "${lead.no_of_employees}"`)
      const source = await page.$eval('[data-field="source"] button', (el) => el.innerText.trim())
      if (lead.source !== 'Campaign' || source !== 'Campaign') throw new Error(`source is "${lead.source}", shown "${source}"`)
    })

    await step('an empty mandatory field and an invalid email show their messages; nothing changes', async () => {
      await openLead(leads.work)
      await setInput('first_name', '')
      await waitForToast('Mandatory fields required: First Name')
      await dismissToasts()
      const refused = waitFor('PATCH', `/api/v1/leads/${leads.work}/`)
      await setInput('email', 'not-an-email')
      const answer = await refused
      if (answer.status() !== 417) throw new Error(`an invalid email answered ${answer.status()}`)
      await waitForToast('not-an-email is not a valid Email Address')
      await page.waitForFunction(() => document.querySelector('[data-field="email"] input').value !== 'not-an-email', { timeout: 5000 })
      const lead = await leadOf(leads.work)
      if (lead.first_name !== `${REC} work` || lead.email !== `zz-verify-rec-work-${user.key}@example.com`) {
        throw new Error(`the lead changed: ${lead.first_name}, ${lead.email}`)
      }
      await dismissToasts()
    }, { expect: [{ status: 417, path: `/api/v1/leads/${leads.work}/` }] })

    await step('the status changes; a Lost status asks for a reason and Cancel leaves it', async () => {
      await openLead(leads.work)
      const saved = waitFor('PATCH', `/api/v1/leads/${leads.work}/`)
      await chooseStatus('Contacted')
      await saved
      await page.waitForFunction(() => document.querySelector('[data-testid="status-button"]').innerText.includes('Contacted'), { timeout: 10000 })
      if ((await leadOf(leads.work)).status !== 'Contacted') throw new Error('the API status is not Contacted')
      await chooseStatus('Junk')
      await page.waitForSelector('[data-testid="lost-reason-dialog"]', { timeout: 5000 })
      await shot(page, 'lead-status')
      await page.keyboard.press('Escape')
      await page.waitForFunction(() => !document.querySelector('[data-testid="lost-reason-dialog"]'), { timeout: 5000 })
      if ((await statusText()) !== 'Contacted' || (await leadOf(leads.work)).status !== 'Contacted') {
        throw new Error('cancelling the lost reason changed the status')
      }
    })

    await step(`assigning ${other} and removing them again`, async () => {
      await openLead(leads.work)
      await page.click('[data-testid="assign-to"]')
      await page.waitForSelector('[data-testid="assign-to-panel"]', { timeout: 5000 })
      await page.click('[data-testid="assignees"]')
      await page.waitForSelector('[data-testid="assign-picker"] input', { timeout: 5000 })
      await page.waitForSelector(`[data-testid="assign-picker"] button[data-user="${other}"]`, { timeout: 15000 })
      await page.click(`[data-testid="assign-picker"] button[data-user="${other}"]`)
      await page.waitForSelector(`[data-testid="assign-to-panel"] [data-assignee="${other}"]`, { timeout: 5000 })
      await shot(page, 'lead-assign')
      const assigned = waitFor('POST', `/api/v1/leads/${leads.work}/assign/`)
      await page.keyboard.press('Escape')
      await assigned
      await sleep(800)
      let users = (await asUser('GET', `/api/v1/leads/${leads.work}/assigned-users/`)).message
      if (!users.includes(other) || !users.includes(me)) throw new Error(`assigned: ${users.join(', ')}`)
      await page.waitForFunction(() => document.querySelectorAll('[data-testid="assign-to"] [data-name]').length === 2, { timeout: 10000 })

      await page.click('[data-testid="assign-to"]')
      await page.waitForSelector(`[data-testid="assign-to-panel"] [data-assignee="${other}"]`, { timeout: 5000 })
      await page.click(`[data-testid="assign-to-panel"] button[aria-label="Remove ${other}"]`)
      const removed = waitFor('POST', `/api/v1/leads/${leads.work}/remove-assignments/`)
      await page.keyboard.press('Escape')
      await removed
      await sleep(1500)
      users = (await asUser('GET', `/api/v1/leads/${leads.work}/assigned-users/`)).message
      if (users.includes(other) || !users.includes(me)) throw new Error(`after removing: ${users.join(', ')}`)
      console.log(`        assigned ${other}, then removed; still assigned: ${users.join(', ')}`)
    })

    await step('like, then unlike', async () => {
      await openLead(leads.work)
      const liked = waitFor('POST', `/api/v1/leads/${leads.work}/toggle-like/`)
      await page.click('header button[title="Like"]')
      await liked
      await page.waitForSelector('header button[title="Unlike"]', { timeout: 10000 })
      if (!JSON.parse((await leadOf(leads.work))._liked_by || '[]').includes(me)) throw new Error('the API does not list the like')
      const unliked = waitFor('POST', `/api/v1/leads/${leads.work}/toggle-like/`)
      await page.click('header button[title="Unlike"]')
      await unliked
      await page.waitForSelector('header button[title="Like"]', { timeout: 10000 })
      if (JSON.parse((await leadOf(leads.work))._liked_by || '[]').includes(me)) throw new Error('the like stayed in the API')
    })

    await step(`a comment mentioning ${other} appears in the timeline; ${other} is notified`, async () => {
      await openLead(leads.work)
      const stamp = `${REC} comment ${Date.now() % 100000}`
      await page.click('[data-testid="open-comment-box"]')
      await page.waitForSelector('[data-testid="comment-box"] .ProseMirror', { timeout: 15000 })
      await page.click('[data-testid="comment-box"] .ProseMirror')
      await page.keyboard.type(`${stamp} for @`)
      await page.waitForSelector(`[data-testid="mention-list"] [data-mention="${other}"]`, { timeout: 10000 })
      await page.click(`[data-testid="mention-list"] [data-mention="${other}"]`)
      await page.waitForSelector(`[data-testid="comment-box"] span[data-type="mention"][data-id="${other}"]`, { timeout: 5000 })
      const sent = waitFor('POST', `/api/v1/leads/${leads.work}/comments/`)
      await page.click('[data-testid="comment-submit"]')
      // `submitComment` closes the box before the comment is sent.
      if (await page.$eval('[data-testid="comment-box"]', (box) => box.offsetParent !== null)) {
        throw new Error('the comment box is still open after Comment')
      }
      await sent
      await waitForToast('Comment sent')
      await page.waitForFunction(
        (text) => [...document.querySelectorAll('[data-testid="comment"]')].some((c) => c.innerText.includes(text)),
        { timeout: 15000 },
        stamp,
      )
      await shot(page, 'lead-comment')
      const notifications = await api.request(
        'GET',
        `/api/v1/notifications/?filters=${q({ reference_name: leads.work, type: 'Mention', to_user: other })}&fields=${q(['name'])}`,
      )
      if (!notifications?.length) throw new Error(`${other} has no Mention notification`)
    })

    await step('a refused comment closes the box and keeps its text for when it is opened again', async () => {
      await openLead(leads.gone)
      const text = `${REC} refused comment`
      await page.click('[data-testid="open-comment-box"]')
      await page.waitForSelector('[data-testid="comment-box"] .ProseMirror', { visible: true, timeout: 15000 })
      await page.click('[data-testid="comment-box"] .ProseMirror')
      await page.keyboard.type(text)
      // The lead goes away under the open screen, so the backend refuses the comment.
      await api.request('POST', '/api/v1/leads/bulk-delete/', { items: [leads.gone], delete_linked: true })
      const refused = waitFor('POST', `/api/v1/leads/${leads.gone}/comments/`)
      await page.click('[data-testid="comment-submit"]')
      const answer = await refused
      if (answer.ok()) throw new Error(`the comment answered ${answer.status()}`)
      await page.waitForFunction(
        () => [...document.querySelectorAll('[data-sonner-toast]')].some((t) => !t.innerText.includes('Sending comment')),
        { timeout: 15000 },
      )
      if (await page.$eval('[data-testid="comment-box"]', (box) => box.offsetParent !== null)) {
        throw new Error('the comment box stayed open')
      }
      await page.click('[data-testid="open-comment-box"]')
      await page.waitForSelector('[data-testid="comment-box"] .ProseMirror', { visible: true, timeout: 5000 })
      const kept = await page.$eval('[data-testid="comment-box"] .ProseMirror', (el) => el.innerText.trim())
      if (kept !== text) throw new Error(`the box holds "${kept}"`)
      await shot(page, 'lead-comment-refused')
      await page.evaluate(() =>
        [...document.querySelectorAll('[data-testid="comment-box"] button')].find((b) => b.innerText.trim() === 'Discard').click(),
      )
      await page.waitForFunction(() => document.querySelector('[data-testid="comment-box"]').offsetParent === null, { timeout: 5000 })
    }, { expect: [{ status: 404, path: `/api/v1/leads/${leads.gone}/comments/` }] })

    await step('a stored comment with <img onerror> and <script> renders inert', async () => {
      let dialogs = 0
      const onDialog = async (dialog) => {
        dialogs++
        await dialog.dismiss()
      }
      page.on('dialog', onDialog)
      try {
        await openLead(leads.work)
        await page.waitForFunction(
          (text) => [...document.querySelectorAll('[data-testid="comment"]')].some((c) => c.innerText.includes(text)),
          { timeout: 15000 },
          `${REC} hostile`,
        )
        await sleep(800)
        const found = await page.evaluate(() => ({
          flag: window.__zzXss ?? null,
          handlers: document.querySelectorAll('[data-testid="timeline"] [onerror]').length,
          scripts: document.querySelectorAll('[data-testid="timeline"] script').length,
        }))
        if (found.flag !== null || found.handlers || found.scripts || dialogs) {
          throw new Error(`not inert: ${JSON.stringify({ ...found, dialogs })}`)
        }
      } finally {
        page.off('dialog', onDialog)
      }
    })

    await step('the title follows First Name (Vue offers no rename on a lead)', async () => {
      await openLead(leads.work)
      const saved = waitFor('PATCH', `/api/v1/leads/${leads.work}/`)
      await setInput('first_name', `${REC} renamed`)
      await saved
      const expected = `${REC} renamed ${user.key}`
      await page.waitForFunction(
        (text) => document.querySelector('[data-testid="record-title"]')?.innerText.trim() === text,
        { timeout: 10000 },
        expected,
      )
      if ((await leadOf(leads.work)).lead_name !== expected) throw new Error('the API lead_name did not follow')
    })

    await step('Convert to Deal lands on the new deal; the lead is converted', async () => {
      await openLead(leads.convert)
      await page.click('[data-testid="convert-to-deal"]')
      await page.waitForSelector('[data-testid="convert-dialog"]', { timeout: 5000 })
      await page.waitForFunction(() => document.querySelector('[data-testid="convert-dialog"]').innerText.includes('Status'), { timeout: 10000 })
      await shot(page, 'lead-convert-modal')
      const converted = waitFor('POST', `/api/v1/leads/${leads.convert}/convert-to-deal/`)
      await page.evaluate(() =>
        [...document.querySelectorAll('[data-testid="convert-dialog"] button')].find((b) => b.innerText.trim() === 'Convert').click(),
      )
      const deal = (await (await converted).json()).message
      deals.push(deal)
      await page.waitForFunction((name) => location.pathname === `/deals/${name}`, { timeout: 15000 }, deal)
      await page.waitForFunction(() => document.body.innerText.includes('converted the lead to this deal'), { timeout: 20000 })
      await shot(page, 'lead-converted-deal')
      const lead = await leadOf(leads.convert)
      if (!lead.converted) throw new Error('the lead is not marked converted')
      console.log(`        ${leads.convert} → ${deal}`)
    })

    await step('Delete goes through the linked documents and back to the list; the lead is gone', async () => {
      await openLead(leads.delete)
      await page.click('[data-testid="delete-record"]')
      await page.waitForSelector('[data-testid="delete-dialog"]', { timeout: 5000 })
      await page.waitForFunction(
        () => {
          const text = document.querySelector('[data-testid="delete-dialog"]')?.innerText ?? ''
          return text.includes('Delete All') || text.includes('Are you sure you want to delete CRM Lead')
        },
        { timeout: 15000 },
      )
      await shot(page, 'lead-delete-confirm')
      const clickIn = (label) =>
        page.evaluate((text) => {
          const button = [...document.querySelectorAll('[data-testid="delete-dialog"] button')].find((b) => b.innerText.trim() === text)
          if (!button) throw new Error(`no ${text}`)
          button.click()
        }, label)
      if ((await page.$eval('[data-testid="delete-dialog"]', (el) => el.innerText)).includes('Delete All')) {
        await clickIn('Delete All')
        await page.waitForFunction(() => document.querySelector('[data-testid="delete-dialog"]').innerText.includes('Delete Linked Item'), { timeout: 5000 })
        await clickIn('Delete Linked Item')
        await page.waitForFunction(
          () => document.querySelector('[data-testid="delete-dialog"]')?.innerText.includes('Are you sure you want to delete CRM Lead'),
          { timeout: 15000 },
        )
      }
      const deleted = waitFor('DELETE', `/api/v1/leads/${leads.delete}/`)
      await clickIn('Delete')
      await deleted
      await page.waitForFunction(() => location.pathname.startsWith('/leads/view'), { timeout: 15000 })
      const answer = await asUser('GET', `/api/v1/leads/${leads.delete}/`)
      if (answer.status !== 404) throw new Error(`the deleted lead answers ${answer.status}`)
    }, { expect: [{ status: 404, path: `/api/v1/leads/${leads.delete}/` }] })

    const missing = 'CRM-LEAD-0000-00000'
    await step('a lead that does not exist shows “Document not found”', async () => {
      // The permissions route is asked with the record and answers the same refusal.
      const permissionsRead = page.waitForResponse((r) => r.url().includes(`/api/v1/leads/${missing}/permissions/`), { timeout: 15000 })
      await page.goto(`${BASE}/leads/${missing}`, { waitUntil: 'domcontentloaded' })
      await page.waitForSelector('[data-testid="error-page"]', { timeout: 15000 })
      const text = await page.$eval('[data-testid="error-page"]', (el) => el.innerText)
      if (!text.includes('Document not found') || !text.includes(`CRM Lead ${missing} not found`)) throw new Error(text)
      await shot(page, 'lead-not-found')
      await permissionsRead
    }, {
      expect: [
        { status: 404, path: `/api/v1/leads/${missing}/` },
        { status: 404, path: `/api/v1/leads/${missing}/permissions/` },
      ],
    })

    if (isSalesUser) {
      await step('another user’s lead is refused to a Sales User (“Error occurred”)', async () => {
        // The permissions route is asked with the record and answers the same refusal.
        const permissionsRead = page.waitForResponse((r) => r.url().includes(`/api/v1/leads/${leads.hidden}/permissions/`), { timeout: 15000 })
        await page.goto(`${BASE}/leads/${leads.hidden}`, { waitUntil: 'domcontentloaded' })
        await page.waitForSelector('[data-testid="error-page"]', { timeout: 15000 })
        const text = await page.$eval('[data-testid="error-page"]', (el) => el.innerText)
        if (!text.includes('Error occurred') || !text.includes(`No permission for CRM Lead ${leads.hidden}`)) throw new Error(text)
        if (await page.$('[data-testid="status-button"]')) throw new Error('the header offers actions on a refused lead')
        await shot(page, 'lead-not-permitted')
        await permissionsRead
      }, {
        expect: [
          { status: 403, path: `/api/v1/leads/${leads.hidden}/` },
          { status: 403, path: `/api/v1/leads/${leads.hidden}/permissions/` },
        ],
      })
    } else {
      await step('another user’s lead opens for this role', async () => {
        await openLead(leads.hidden)
        const title = await page.$eval('[data-testid="record-title"]', (el) => el.innerText.trim())
        if (title !== `${REC} hidden ${user.key}`) throw new Error(`title "${title}"`)
      })
    }
  } finally {
    await step('remove the test records and put the side panel back', async () => {
      try {
        await runOwnCleanups(forgets)
      } finally {
        await api?.close()
      }
    })
  }
}
