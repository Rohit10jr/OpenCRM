/**
 * The Deal record screen on backend_v2, per user (`react/records-2`): `pages/Deal.vue`, and
 * `SLASection.vue` on a lead.
 *
 * Each user gets their own `ZZ verify Deal …` data, made through the API as Administrator: two
 * organizations, three contacts, a territory, a deal to work on (owned by the user, with the
 * first organization and two contacts, the first primary), a deal to delete, a deal owned by
 * Administrator alone, which a Sales User may not see (`backend_v2/sales/permissions.py`), and
 * a lead. The seed has no SLA, so the group adds one for deals and one for leads, each applying
 * only to a record whose Next Step (deal) or Job Title (lead) is `ZZ verify Deal SLA`; the
 * working deal and the lead are made under them.
 *
 * The stock deal side panel holds no Select, no Lost Reason and no Status; the group adds No. of
 * Employees, Lost Reason and Status to it for its run and writes the stored layout back at the
 * end (DEVIATIONS 18).
 *
 * Steps: the deal opens; the header, the panel and the contacts show the API's values; a text,
 * a Select, a Link (searched), a Currency, a Percent and a Date field save and survive a
 * reload, equal in the API; the status changed in the side panel brings its probability, and a
 * Lost status chosen there asks for a reason (cancelled: nothing changes); the status moves to
 * Won; then to Lost: the Lost Reason dialog
 * refuses to save without a reason (Vue's own check), saves with one, and clearing the reason
 * afterwards is refused by the backend with its message; contacts: add an existing one, add a
 * new one through New Contact, set the primary, remove one; the organization changes by search
 * and through New Organization, the title following it (a deal has no rename in Vue), and its
 * arrow opens the organization; the SLA section shows what the API's fields imply and follows
 * the communication status; another user is assigned and removed; a comment is posted; Delete
 * lists the deal's task and note (for a user other than Administrator also the notification
 * that Administrator's making the deal theirs left on it), unlinks them, deletes the deal, and
 * the task and note remain, unlinked; a
 * lead shows its SLA section; a missing deal, and the other user's deal for a Sales User.
 */
import { VERIFY_USERS } from '../config.mjs'
import { addCleanup, runOwnCleanups } from '../cleanup.mjs'
import { LEAD_PREFIX, apiSession } from '../leads-data.mjs'
import { describeSla, formatTime } from '../../../src/record/sla.ts'

export const name = 'records-deal'
export const signedIn = true

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const q = (value) => encodeURIComponent(typeof value === 'string' ? value : JSON.stringify(value))
const enc = encodeURIComponent
const DEAL = `${LEAD_PREFIX} Deal`
const SLA_TAG = `${DEAL} SLA`
const TERRITORY = `${DEAL} Territory`
const LAYOUT = '/api/v1/fields-layouts/CRM%20Deal-Side%20Panel/'
const SLAS = [
  { sla_name: `${DEAL} SLA for deals`, apply_on: 'CRM Deal', field: 'next_step' },
  { sla_name: `${DEAL} SLA for leads`, apply_on: 'CRM Lead', field: 'job_title' },
]
const WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

const listNames = async (api, resource, filters) =>
  ((await api.request('GET', `/api/v1/${resource}/?filters=${q(filters)}&fields=${q(['name'])}&limit_page_length=0`)) ?? []).map(
    (row) => row.name,
  )

/**
 * Remove this group's own records only (`ZZ verify Deal …`): the deals and leads with what
 * links to them, the tasks and notes a delete left unlinked, the contacts, the organizations,
 * the two SLAs and the territory.
 */
async function removeOwnRecords(api) {
  const like = (field) => ({ [field]: ['like', `${DEAL}%`] })
  for (const [resource, filters] of [
    ['deals', like('organization')],
    ['deals', { next_step: SLA_TAG }],
    ['leads', like('first_name')],
    ['tasks', like('title')],
    ['contacts', like('first_name')],
    ['organizations', like('organization_name')],
  ]) {
    const names = await listNames(api, resource, filters)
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
  for (const note of await listNames(api, 'notes', like('title'))) await api.request('DELETE', `/api/v1/notes/${enc(note)}/`)
  for (const sla of await listNames(api, 'service-level-agreements', like('sla_name'))) {
    await api.request('DELETE', `/api/v1/service-level-agreements/${enc(sla)}/`)
  }
  for (const territory of await listNames(api, 'territories', like('territory_name'))) {
    await api.request('DELETE', `/api/v1/territories/${enc(territory)}/`)
  }
}

/** Another user to assign: never the user running. */
const OTHER = { administrator: 'grace@example.com', 'sales-manager': 'ada@example.com', 'sales-user': 'grace@example.com' }

export async function run(ctx) {
  const { page, BASE, step, shot, user, userFor } = ctx
  const admin = userFor('administrator')
  const isAdmin = user.key === 'administrator'
  const isSalesUser = user.key === 'sales-user'
  const me = isAdmin ? 'Administrator' : VERIFY_USERS[user.key].username
  const other = OTHER[user.key]
  const tag = (label) => `${DEAL} ${label} ${user.key}`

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
  const dealOf = async (deal) => (await asUser('GET', `/api/v1/deals/${deal}/`)).message
  const contactsOf = async (deal) => (await asUser('GET', `/api/v1/deals/${deal}/contacts/`)).message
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
  /** The record has drawn: its side panel, its contacts, and the timeline (or its empty state). */
  const settled = async () => {
    await page.waitForSelector('[data-testid="side-panel"] [data-field]', { timeout: 20000 })
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="timeline"], [data-testid="timeline-empty"]') &&
        document.querySelector('[data-testid="deal-contacts"], [data-testid="deal-contacts-empty"], [data-testid="record-title"]') &&
        !document.body.innerText.includes('Loading...'),
      { timeout: 20000 },
    )
    await sleep(400)
  }
  const openDeal = async (deal) => {
    await page.goto(`${BASE}/deals/${deal}`, { waitUntil: 'domcontentloaded' })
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
  /** A date input takes its value as the browser's picker would set it, then loses focus. */
  const setDate = (field, value) =>
    page.$eval(
      `[data-field="${field}"] input`,
      (input, next) => {
        input.focus()
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, next)
        input.dispatchEvent(new Event('input', { bubbles: true }))
        input.blur()
      },
      value,
    )
  /** Search a Link's list (opened from `trigger`) and pick the result reading `label`. */
  const pickFromSearch = async (trigger, text, label) => {
    await page.click(trigger)
    await page.waitForSelector('[data-radix-popper-content-wrapper] input', { timeout: 5000 })
    await page.type('[data-radix-popper-content-wrapper] input', text)
    await page.waitForFunction(
      (wanted) => [...document.querySelectorAll('[data-radix-popper-content-wrapper] li button')].some((b) => b.innerText.includes(wanted)),
      { timeout: 10000 },
      label,
    )
    await page.evaluate(
      (wanted) => [...document.querySelectorAll('[data-radix-popper-content-wrapper] li button')].find((b) => b.innerText.includes(wanted)).click(),
      label,
    )
  }
  /** Type into a Link's search and choose Create New. */
  const createFromSearch = async (trigger, text) => {
    await page.click(trigger)
    await page.waitForSelector('[data-radix-popper-content-wrapper] input', { timeout: 5000 })
    await page.type('[data-radix-popper-content-wrapper] input', text)
    await page.evaluate(() =>
      [...document.querySelectorAll('[data-radix-popper-content-wrapper] button')].find((b) => b.innerText.trim() === 'Create New').click(),
    )
  }
  const clickDialogButton = (label) =>
    page.evaluate((text) => {
      const buttons = [...document.querySelectorAll('[role="dialog"] button')].filter((b) => b.innerText.trim() === text)
      if (!buttons.length) throw new Error(`no ${text} in the dialog`)
      buttons.pop().click()
    }, label)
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
  const contactMenu = async (contact, label) => {
    await page.click(`[data-deal-contact="${contact}"] button[aria-label="Contact options"]`)
    await page.waitForSelector('[role="menuitem"]', { timeout: 5000 })
    await page.evaluate((text) => [...document.querySelectorAll('[role="menuitem"]')].find((m) => m.innerText.includes(text)).click(), label)
  }
  const shownContacts = () => page.$$eval('[data-deal-contact]', (rows) => rows.map((row) => row.getAttribute('data-deal-contact')))

  // ------------------------------------------------------------------ data
  let api = null
  let layoutBefore = null
  const forgets = []
  const deals = {}
  const contacts = {}
  let lead = null
  const orgs = { a: tag('Org A'), b: tag('Org B'), created: tag('Org New') }

  await step('set up ZZ verify Deal records, two SLAs and the side-panel fields (API, Administrator)', async () => {
    api = await apiSession(BASE, admin)
    await removeOwnRecords(api)
    forgets.push(
      addCleanup('the records-deal test records', async () => {
        const cleaner = await apiSession(BASE, admin)
        try {
          await removeOwnRecords(cleaner)
        } finally {
          await cleaner.close()
        }
      }),
    )
    for (const sla of SLAS) {
      await api.request('POST', '/api/v1/service-level-agreements/', {
        sla_name: sla.sla_name,
        enabled: 1,
        apply_on: sla.apply_on,
        condition_json: JSON.stringify([[sla.field, '==', SLA_TAG]]),
        priorities: [
          { priority: 'Open', default_priority: 1, first_response_time: 3600 },
          { priority: 'Replied', first_response_time: 3600 },
        ],
        working_hours: WEEK.map((workday) => ({ workday, start_time: '00:00:00', end_time: '23:59:59' })),
      })
    }
    await api.request('POST', '/api/v1/territories/', { territory_name: TERRITORY })
    for (const org of [orgs.a, orgs.b]) {
      await api.request('POST', '/api/v1/organizations/', { organization_name: org, website: 'zz-verify.example.com' })
    }
    for (const key of ['C1', 'C2', 'C3']) {
      contacts[key] = (
        await api.request('POST', '/api/v1/contacts/', {
          first_name: DEAL,
          last_name: `${key} ${user.key}`,
          email_ids: [{ email_id: `zz-verify-deal-${key.toLowerCase()}-${user.key}@example.com`, is_primary: 1 }],
          phone_nos: [{ phone: `+1 555 02${key.slice(1)}0`, is_primary_mobile_no: 1 }],
        })
      ).name
    }
    const make = async (key, owner, extra = {}) => {
      deals[key] = (await api.request('POST', '/api/v1/deals/', { status: 'Qualification', deal_owner: owner, ...extra })).name
    }
    await make('work', me, { organization: orgs.a, next_step: SLA_TAG, website: 'zz-verify.example.com' })
    await make('delete', me, { organization: tag('Org A') })
    await make('hidden', 'Administrator', { organization: tag('Org B') })
    for (const key of ['C1', 'C2']) {
      await api.request('POST', `/api/v1/deals/${deals.work}/add-contact/`, { contact: contacts[key] })
    }
    await api.request('POST', `/api/v1/deals/${deals.work}/set-primary-contact/`, { contact: contacts.C1 })
    lead = (
      await api.request('POST', '/api/v1/leads/', {
        first_name: `${DEAL} SLA lead`,
        last_name: user.key,
        job_title: SLA_TAG,
        status: 'New',
        lead_owner: me,
      })
    ).name

    const layout = await api.request('GET', LAYOUT)
    const sections = JSON.parse(layout.layout)
    const details = sections.find((section) => section.name === 'organization_section')
    const missing = ['no_of_employees', 'lost_reason', 'status'].filter((field) => !details.columns[0].fields.includes(field))
    if (missing.length) {
      layoutBefore = layout.layout
      details.columns[0].fields.push(...missing)
      await api.request('PATCH', LAYOUT, { layout: JSON.stringify(sections) })
      forgets.push(
        addCleanup('the deal side-panel layout', async () => {
          const cleaner = await apiSession(BASE, admin)
          try {
            await cleaner.request('PATCH', LAYOUT, { layout: layoutBefore })
          } finally {
            await cleaner.close()
          }
        }),
      )
    }
    console.log(`        deals ${Object.values(deals).join(', ')}; lead ${lead}`)
  })

  try {
    await step('the deal opens; header, side panel and contacts show the API’s values', async () => {
      await openDeal(deals.work)
      const deal = await dealOf(deals.work)
      const title = await page.$eval('[data-testid="record-title"]', (el) => el.innerText.trim())
      const crumb = await page.$eval('[data-testid="breadcrumbs"]', (el) => el.innerText.replace(/\s+/g, ' ').trim())
      const nameBar = await page.$eval('[data-testid="record-name"]', (el) => el.innerText.trim())
      if (title !== deal.organization || title !== orgs.a) throw new Error(`title "${title}", API "${deal.organization}"`)
      if (crumb !== `Deals / ${orgs.a}`) throw new Error(`breadcrumb "${crumb}"`)
      if (nameBar !== deals.work) throw new Error(`name bar "${nameBar}"`)
      if ((await statusText()) !== deal.status) throw new Error(`status "${await statusText()}", API "${deal.status}"`)
      for (const field of ['website', 'next_step']) {
        const shown = await inputValue(field)
        if (shown !== (deal[field] ?? '')) throw new Error(`${field} shows "${shown}", API "${deal[field]}"`)
      }
      const organization = await page.$eval('[data-field="organization"] button', (el) => el.innerText.trim())
      if (organization !== orgs.a) throw new Error(`Organization shows "${organization}"`)
      const listed = await contactsOf(deals.work)
      await page.waitForFunction((n) => document.querySelectorAll('[data-deal-contact]').length === n, { timeout: 10000 }, listed.length)
      const primary = await page.$$eval('[data-deal-contact]', (rows) =>
        rows.filter((row) => row.innerText.includes('Primary')).map((row) => row.getAttribute('data-deal-contact')),
      )
      const apiPrimary = listed.filter((c) => c.is_primary).map((c) => c.name)
      if (JSON.stringify(primary) !== JSON.stringify(apiPrimary) || apiPrimary[0] !== contacts.C1) {
        throw new Error(`primary shown ${primary.join(', ')}, API ${apiPrimary.join(', ')}`)
      }
      await page.click(`[data-deal-contact="${contacts.C1}"] button[aria-label="Expand"]`)
      await page.waitForFunction(
        (email) => document.querySelector('[data-testid="deal-contacts"]').innerText.includes(email),
        { timeout: 5000 },
        listed.find((c) => c.name === contacts.C1).email,
      )
      if (await page.$('[data-testid="convert-to-deal"]')) throw new Error('a deal offers Convert to Deal')
      const timeline = await page.$eval('[data-testid="timeline"]', (el) => el.innerText)
      if (!timeline.includes('created this deal')) throw new Error('the timeline has no creation entry')
      await shot(page, 'deal-record')
    })

    await step('text, Select, Link (searched), Currency (shown formatted), Percent and Date fields save and survive a reload', async () => {
      await openDeal(deals.work)
      const path = `/api/v1/deals/${deals.work}/`
      const website = `zz-verify-deal-${user.key}.example.org`
      let saved = waitFor('PATCH', path)
      await setInput('website', website)
      await saved
      await waitForToast('Document updated successfully')
      await dismissToasts()
      saved = waitFor('PATCH', path)
      await page.select('[data-field="no_of_employees"] select', '51-200')
      await saved
      saved = waitFor('PATCH', path)
      await pickFromSearch('[data-field="territory"] button', 'ZZ verify Deal', TERRITORY)
      await saved
      saved = waitFor('PATCH', path)
      await setInput('annual_revenue', '125000')
      await saved
      saved = waitFor('PATCH', path)
      await setInput('probability', '35')
      await saved
      saved = waitFor('PATCH', path)
      await setDate('closed_date', '2027-01-15')
      await saved
      await sleep(600)

      await page.reload({ waitUntil: 'domcontentloaded' })
      await settled()
      const deal = await dealOf(deals.work)
      const shown = {
        website: await inputValue('website'),
        no_of_employees: await page.$eval('[data-field="no_of_employees"] select', (el) => el.value),
        territory: await page.$eval('[data-field="territory"] button', (el) => el.innerText.trim()),
        annual_revenue: await inputValue('annual_revenue'),
        probability: await inputValue('probability'),
        closed_date: await inputValue('closed_date'),
      }
      const expected = {
        website,
        no_of_employees: '51-200',
        territory: TERRITORY,
        annual_revenue: 125000,
        probability: 35,
        closed_date: '2027-01-15',
      }
      // Shown as `SidePanelLayout.vue`'s `FormattedInput` shows them (seed: USD, `#,###.##`,
      // float precision 3).
      const formatted = { annual_revenue: '$ 125,000.00', probability: '35.000%' }
      for (const [field, value] of Object.entries(expected)) {
        const fromApi = typeof value === 'number' ? Number(deal[field]) : deal[field]
        if (fromApi !== value || shown[field] !== (formatted[field] ?? value)) {
          throw new Error(`${field}: API ${JSON.stringify(deal[field])}, shown ${JSON.stringify(shown[field])}`)
        }
      }
    })

    await step('a status changed in the side panel brings its probability; Lost there asks for a reason', async () => {
      await openDeal(deals.work)
      const path = `/api/v1/deals/${deals.work}/`
      const status = 'Proposal/Quotation'
      const expected = Number(
        (await asUser('GET', `/api/v1/deal-statuses/value/?fieldname=probability&filters=${q({ name: status })}`)).message.probability,
      )
      // Status is a Link to CRM Deal Status: chosen from its search, as in the side panel of Vue.
      const panelStatus = '[data-testid="side-panel"] [data-field="status"] button'
      // The field sits at the panel's foot, where the toasts stack: shown, and clicked in the DOM.
      const pickStatus = async (text, label) => {
        await dismissToasts()
        await page.$eval(panelStatus, (button) => button.scrollIntoView({ block: 'center' }))
        await page.$eval(panelStatus, (button) => button.click())
        await page.waitForSelector('[data-radix-popper-content-wrapper] input', { timeout: 5000 })
        await page.type('[data-radix-popper-content-wrapper] input', text)
        await page.waitForFunction(
          (wanted) => [...document.querySelectorAll('[data-radix-popper-content-wrapper] li button')].some((b) => b.innerText.trim() === wanted),
          { timeout: 10000 },
          label,
        )
        await page.evaluate(
          (wanted) => [...document.querySelectorAll('[data-radix-popper-content-wrapper] li button')].find((b) => b.innerText.trim() === wanted).click(),
          label,
        )
      }
      const saved = waitFor('PATCH', path)
      await pickStatus('Proposal', status)
      const response = await saved
      if (!response.ok()) throw new Error(`the save answered ${response.status()}`)
      const sent = JSON.parse(response.request().postData() ?? '{}')
      if (Number(sent.probability) !== expected) throw new Error(`sent ${JSON.stringify(sent)}, expected probability ${expected}`)
      await page.waitForFunction(
        (want) => document.querySelector('[data-testid="side-panel"] [data-field="probability"] input')?.value === want,
        { timeout: 10000 },
        `${expected.toFixed(3)}%`,
      )
      if ((await statusText()) !== status) throw new Error(`the header shows ${await statusText()}`)
      let deal = await dealOf(deals.work)
      if (deal.status !== status || Number(deal.probability) !== expected) throw new Error(`API: ${deal.status}, ${deal.probability}`)
      await dismissToasts()

      let patches = 0
      const onRequest = (request) => {
        if (request.method() === 'PATCH' && request.url().includes(path)) patches++
      }
      page.on('request', onRequest)
      try {
        await pickStatus('Lost', 'Lost')
        await page.waitForSelector('[data-testid="lost-reason-dialog"]', { timeout: 10000 })
        await sleep(300)
        await shot(page, 'deal-side-panel-lost-reason')
        await clickDialogButton('Cancel')
        await page.waitForFunction(() => !document.querySelector('[data-testid="lost-reason-dialog"]'), { timeout: 5000 })
        await sleep(500)
      } finally {
        page.off('request', onRequest)
      }
      if (patches) throw new Error('a cancelled Lost status was saved')
      const shown = await page.$eval(panelStatus, (button) => button.innerText.trim())
      if (shown !== status || (await statusText()) !== status) throw new Error(`after Cancel the panel shows ${shown}, the header ${await statusText()}`)
      deal = await dealOf(deals.work)
      if (deal.status !== status) throw new Error(`API status ${deal.status}`)
    })

    await step('the status moves to Won', async () => {
      await openDeal(deals.work)
      const saved = waitFor('PATCH', `/api/v1/deals/${deals.work}/`)
      await chooseStatus('Won')
      await saved
      await page.waitForFunction(() => document.querySelector('[data-testid="status-button"]').innerText.includes('Won'), { timeout: 10000 })
      const deal = await dealOf(deals.work)
      if (deal.status !== 'Won' || !deal.closed_date) throw new Error(`API: ${deal.status}, closed ${deal.closed_date}`)
    })

    await step('Lost asks for a reason: refused without one, saved with one; clearing it is refused by the backend', async () => {
      await openDeal(deals.work)
      await chooseStatus('Lost')
      await page.waitForSelector('[data-testid="lost-reason-dialog"]', { timeout: 5000 })
      const dialogText = await page.$eval('[data-testid="lost-reason-dialog"]', (el) => el.innerText)
      if (!dialogText.includes('Please provide a reason for marking this deal as lost')) throw new Error(dialogText)
      await clickDialogButton('Save')
      await page.waitForFunction(
        () => document.querySelector('[data-testid="lost-reason-dialog"]')?.innerText.includes('Lost Reason is required'),
        { timeout: 5000 },
      )
      await shot(page, 'deal-lost-reason')
      if ((await dealOf(deals.work)).status !== 'Won') throw new Error('the status changed without a reason')

      await pickFromSearch('[data-testid="lost-reason-dialog"] .rounded.border button', 'Pric', 'Pricing')
      const saved = waitFor('PATCH', `/api/v1/deals/${deals.work}/`)
      await clickDialogButton('Save')
      await saved
      await page.waitForFunction(() => !document.querySelector('[data-testid="lost-reason-dialog"]'), { timeout: 5000 })
      await page.waitForFunction(() => document.querySelector('[data-testid="status-button"]').innerText.includes('Lost'), { timeout: 10000 })
      let deal = await dealOf(deals.work)
      if (deal.status !== 'Lost' || deal.lost_reason !== 'Pricing') throw new Error(`API: ${deal.status}, ${deal.lost_reason}`)
      await dismissToasts()
      await page.waitForFunction(() => !document.querySelector('[data-sonner-toast]'), { timeout: 15000 })

      const refused = waitFor('PATCH', `/api/v1/deals/${deals.work}/`)
      // A DOM click: the field sits at the panel's foot, under where the toasts stack.
      await page.$eval('[data-field="lost_reason"] button[aria-label="Clear"]', (button) => button.click())
      const answer = await refused
      if (answer.status() !== 417) throw new Error(`clearing the reason answered ${answer.status()}`)
      await waitForToast('Please specify a reason for losing the deal.')
      await sleep(500)
      await shot(page, 'deal-lost-reason-error')
      await page.waitForFunction(
        () => document.querySelector('[data-field="lost_reason"] button')?.innerText.includes('Pricing'),
        { timeout: 5000 },
      )
      deal = await dealOf(deals.work)
      if (deal.lost_reason !== 'Pricing') throw new Error(`the refused change stuck: ${deal.lost_reason}`)
      await dismissToasts()
    }, { expect: [{ status: 417, path: `/api/v1/deals/${deals.work}/` }] })

    await step('contacts: add an existing one, add a new one, set the primary, remove one', async () => {
      await openDeal(deals.work)
      let added = waitFor('POST', `/api/v1/deals/${deals.work}/add-contact/`)
      await pickFromSearch('[data-testid="add-deal-contact"]', `C3 ${user.key}`, contacts.C3)
      await added
      await waitForToast('Contact Added')
      await page.waitForSelector(`[data-deal-contact="${contacts.C3}"]`, { timeout: 10000 })

      const newName = `${DEAL} New ${user.key}`
      await createFromSearch('[data-testid="add-deal-contact"]', newName)
      await page.waitForFunction(() => [...document.querySelectorAll('[role="dialog"]')].some((d) => d.innerText.includes('New Contact')), { timeout: 10000 })
      await page.waitForFunction(
        (text) => [...document.querySelectorAll('[role="dialog"] input')].some((input) => input.value === text),
        { timeout: 10000 },
        newName,
      )
      const created = waitFor('POST', '/api/v1/contacts/')
      added = waitFor('POST', `/api/v1/deals/${deals.work}/add-contact/`)
      await clickDialogButton('Create')
      const newContact = (await (await created).json()).message.name
      await added
      await page.waitForSelector(`[data-deal-contact="${newContact}"]`, { timeout: 10000 })

      const primary = waitFor('POST', `/api/v1/deals/${deals.work}/set-primary-contact/`)
      await contactMenu(contacts.C2, 'Set as Primary Contact')
      await primary
      await waitForToast('Primary Contact Set')
      await page.waitForFunction(
        (c2) => document.querySelector(`[data-deal-contact="${c2}"]`)?.innerText.includes('Primary'),
        { timeout: 10000 },
        contacts.C2,
      )
      const removed = waitFor('POST', `/api/v1/deals/${deals.work}/remove-contact/`)
      await contactMenu(contacts.C1, 'Remove')
      await removed
      await waitForToast('Contact Removed')
      await page.waitForFunction((c1) => !document.querySelector(`[data-deal-contact="${c1}"]`), { timeout: 10000 }, contacts.C1)
      await sleep(400)
      await shot(page, 'deal-contacts')

      const listed = await contactsOf(deals.work)
      const names = listed.map((c) => c.name).sort()
      const expected = [contacts.C2, contacts.C3, newContact].sort()
      if (JSON.stringify(names) !== JSON.stringify(expected)) throw new Error(`API contacts: ${names.join(', ')}`)
      if (listed.find((c) => c.is_primary)?.name !== contacts.C2) throw new Error('the API primary is not C2')
      const shown = (await shownContacts()).sort()
      if (JSON.stringify(shown) !== JSON.stringify(expected)) throw new Error(`shown: ${shown.join(', ')}`)
      const deal = await dealOf(deals.work)
      if (deal.email !== listed.find((c) => c.name === contacts.C2).email) throw new Error(`the deal's email is ${deal.email}`)
    })

    await step('the organization changes by search and through New Organization; the title follows', async () => {
      await openDeal(deals.work)
      let saved = waitFor('PATCH', `/api/v1/deals/${deals.work}/`)
      await pickFromSearch('[data-field="organization"] button', `Org B ${user.key}`, orgs.b)
      await saved
      await page.waitForFunction((org) => document.querySelector('[data-testid="record-title"]').innerText.trim() === org, { timeout: 10000 }, orgs.b)
      if ((await dealOf(deals.work)).organization !== orgs.b) throw new Error('the API organization is not Org B')

      await createFromSearch('[data-field="organization"] button', orgs.created)
      await page.waitForFunction(() => [...document.querySelectorAll('[role="dialog"]')].some((d) => d.innerText.includes('New Organization')), { timeout: 10000 })
      await page.waitForFunction(
        (text) => [...document.querySelectorAll('[role="dialog"] input')].some((input) => input.value === text),
        { timeout: 10000 },
        orgs.created,
      )
      const created = waitFor('POST', '/api/v1/organizations/')
      saved = waitFor('PATCH', `/api/v1/deals/${deals.work}/`)
      await clickDialogButton('Create')
      await created
      await saved
      await page.waitForFunction(
        (org) =>
          document.querySelector('[data-testid="record-title"]').innerText.trim() === org &&
          document.querySelector('[data-testid="breadcrumbs"]').innerText.includes(org),
        { timeout: 10000 },
        orgs.created,
      )
      if ((await dealOf(deals.work)).organization !== orgs.created) throw new Error('the API organization is not the new one')
      await page.click('[data-testid="open-organization"]')
      await page.waitForFunction((org) => decodeURIComponent(location.pathname) === `/organizations/${org}`, { timeout: 10000 }, orgs.created)
    })

    await step('the SLA section shows what the API’s fields imply, and follows the communication status', async () => {
      await openDeal(deals.work)
      await page.waitForSelector('[data-testid="sla-section"]', { timeout: 10000 })
      const before = await dealOf(deals.work)
      if (before.sla !== SLAS[0].sla_name || before.sla_status !== 'First Response Due') {
        throw new Error(`API SLA ${before.sla}, ${before.sla_status}`)
      }
      const shown = async () => ({
        label: await page.$eval('[data-testid="sla-label"]', (el) => el.innerText.trim()),
        text: await page.$eval('[data-testid="sla-badge"]', (el) => el.innerText.trim()),
        theme: await page.$eval('[data-testid="sla-badge"]', (el) => el.dataset.theme),
      })
      // Worked out on either side of reading the screen, so a minute turning over between the
      // two does not fail the step.
      const dueBefore = describeSla(before)
      let seen = await shown()
      const due = describeSla(before)
      if (![dueBefore, due].some((d) => seen.label === d.label && seen.text === d.text && seen.theme === d.theme)) {
        throw new Error(`shown ${JSON.stringify(seen)}, the API implies ${JSON.stringify(due)}`)
      }
      if (!/^in \d+ minutes$/.test(seen.text) || seen.theme !== 'amber') throw new Error(`a fresh SLA reads "${seen.text}"`)
      const statusShown = await page.$eval('[data-testid="sla-status"]', (el) => el.innerText.trim())
      if (statusShown !== before.communication_status) throw new Error(`Status shows "${statusShown}"`)
      await shot(page, 'deal-sla')

      const saved = waitFor('PATCH', `/api/v1/deals/${deals.work}/`)
      await page.click('[data-testid="sla-status"]')
      await page.waitForSelector('[data-testid="sla-status-menu"] [role="menuitem"]', { timeout: 5000 })
      await page.evaluate(() => [...document.querySelectorAll('[data-testid="sla-status-menu"] [role="menuitem"]')].find((m) => m.innerText.trim() === 'Replied').click())
      await saved
      await page.waitForFunction(() => document.querySelector('[data-testid="sla-badge"]')?.innerText.startsWith('Fulfilled in'), { timeout: 10000 })
      const after = await dealOf(deals.work)
      seen = await shown()
      const expected = `Fulfilled in ${formatTime(Number(after.first_response_time))}`
      if (after.sla_status !== 'Fulfilled' || seen.text !== expected || seen.theme !== 'green' || seen.label !== 'First Response') {
        throw new Error(`API ${after.sla_status}, shown ${JSON.stringify(seen)}, expected "${expected}"`)
      }
      console.log(`        ${due.text} → ${seen.text}`)
    })

    await step(`assigning ${other} and removing them again`, async () => {
      await openDeal(deals.work)
      await page.click('[data-testid="assign-to"]')
      await page.waitForSelector('[data-testid="assign-to-panel"]', { timeout: 5000 })
      await page.click('[data-testid="assignees"]')
      await page.waitForSelector(`[data-testid="assign-picker"] button[data-user="${other}"]`, { timeout: 15000 })
      await page.click(`[data-testid="assign-picker"] button[data-user="${other}"]`)
      await page.waitForSelector(`[data-testid="assign-to-panel"] [data-assignee="${other}"]`, { timeout: 5000 })
      const assigned = waitFor('POST', `/api/v1/deals/${deals.work}/assign/`)
      await page.keyboard.press('Escape')
      await assigned
      await sleep(800)
      let users = (await asUser('GET', `/api/v1/deals/${deals.work}/assigned-users/`)).message
      if (!users.includes(other) || !users.includes(me)) throw new Error(`assigned: ${users.join(', ')}`)
      await page.waitForFunction(() => document.querySelectorAll('[data-testid="assign-to"] [data-name]').length === 2, { timeout: 10000 })

      await page.click('[data-testid="assign-to"]')
      await page.waitForSelector(`[data-testid="assign-to-panel"] [data-assignee="${other}"]`, { timeout: 5000 })
      await page.click(`[data-testid="assign-to-panel"] button[aria-label="Remove ${other}"]`)
      const removed = waitFor('POST', `/api/v1/deals/${deals.work}/remove-assignments/`)
      await page.keyboard.press('Escape')
      await removed
      await sleep(1500)
      users = (await asUser('GET', `/api/v1/deals/${deals.work}/assigned-users/`)).message
      if (users.includes(other) || !users.includes(me)) throw new Error(`after removing: ${users.join(', ')}`)
    })

    await step('a comment appears in the timeline', async () => {
      await openDeal(deals.work)
      const stamp = `${DEAL} comment ${Date.now() % 100000}`
      await page.click('[data-testid="open-comment-box"]')
      await page.waitForSelector('[data-testid="comment-box"] .ProseMirror', { timeout: 15000 })
      await page.click('[data-testid="comment-box"] .ProseMirror')
      await page.keyboard.type(stamp)
      const sent = waitFor('POST', `/api/v1/deals/${deals.work}/comments/`)
      await page.click('[data-testid="comment-submit"]')
      await sent
      await waitForToast('Comment sent')
      await page.waitForFunction(
        (text) => [...document.querySelectorAll('[data-testid="comment"]')].some((c) => c.innerText.includes(text)),
        { timeout: 15000 },
        stamp,
      )
    })

    await step('Delete lists the deal’s task and note, unlinks them and deletes the deal; both stay, unlinked', async () => {
      const task = await asUser('POST', '/api/v1/tasks/', {
        title: tag('task'),
        status: 'Backlog',
        priority: 'Low',
        reference_doctype: 'CRM Deal',
        reference_docname: deals.delete,
      })
      const note = await asUser('POST', '/api/v1/notes/', {
        title: tag('note'),
        content: '<p>ZZ verify</p>',
        reference_doctype: 'CRM Deal',
        reference_docname: deals.delete,
      })
      if (task.status !== 200 || note.status !== 200) throw new Error(`task ${task.status}, note ${note.status}`)
      const taskName = String(task.message.name)
      const noteName = String(note.message.name)

      await openDeal(deals.delete)
      await page.click('[data-testid="delete-record"]')
      await page.waitForSelector('[data-testid="delete-dialog"] [data-testid="linked-docs"]', { timeout: 15000 })
      const listed = await page.$$eval('[data-testid="delete-dialog"] [data-linked-doc]', (rows) =>
        rows.map((row) => `${row.getAttribute('data-linked-doc')} (${row.lastElementChild.innerText.trim()})`),
      )
      const linkedNames = listed.map((row) => row.split(' (')[0])
      if (!linkedNames.includes(taskName) || !linkedNames.includes(noteName)) throw new Error(`listed: ${listed.join(', ')}`)
      console.log(`        linked: ${listed.join(', ')}`)
      await shot(page, 'deal-delete-linked')
      const clickIn = (label) =>
        page.evaluate((text) => {
          const button = [...document.querySelectorAll('[data-testid="delete-dialog"] button')].find((b) => b.innerText.trim() === text)
          if (!button) throw new Error(`no ${text}`)
          button.click()
        }, label)
      await clickIn('Unlink All')
      await page.waitForFunction(() => document.querySelector('[data-testid="delete-dialog"]').innerText.includes('Unlink Linked Item'), { timeout: 5000 })
      const unlinked = waitFor('POST', `/api/v1/deals/${deals.delete}/linked-documents/`)
      await clickIn('Unlink Linked Item')
      await unlinked
      await page.waitForFunction(
        (deal) => document.querySelector('[data-testid="delete-dialog"]')?.innerText.includes(`Are you sure you want to delete CRM Deal - ${deal}?`),
        { timeout: 15000 },
        deals.delete,
      )
      const deleted = waitFor('DELETE', `/api/v1/deals/${deals.delete}/`)
      await clickIn('Delete')
      await deleted
      await page.waitForFunction(() => location.pathname.startsWith('/deals/view'), { timeout: 15000 })
      const gone = await asUser('GET', `/api/v1/deals/${deals.delete}/`)
      if (gone.status !== 404) throw new Error(`the deleted deal answers ${gone.status}`)
      const taskAfter = (await asUser('GET', `/api/v1/tasks/${taskName}/`)).message
      const noteAfter = (await asUser('GET', `/api/v1/notes/${noteName}/`)).message
      if (!taskAfter || taskAfter.reference_docname || !noteAfter || noteAfter.reference_docname) {
        throw new Error(`after the delete: task ${JSON.stringify(taskAfter?.reference_docname)}, note ${JSON.stringify(noteAfter?.reference_docname)}`)
      }
    }, { expect: [{ status: 404, path: `/api/v1/deals/${deals.delete}/` }] })

    await step('a lead with an SLA shows its section as the API’s fields imply', async () => {
      await page.goto(`${BASE}/leads/${lead}`, { waitUntil: 'domcontentloaded' })
      await page.waitForSelector('[data-testid="sla-section"]', { timeout: 20000 })
      await page.waitForSelector('[data-testid="side-panel"] [data-field]', { timeout: 20000 })
      await sleep(400)
      const fromApi = (await asUser('GET', `/api/v1/leads/${lead}/`)).message
      if (fromApi.sla !== SLAS[1].sla_name || fromApi.sla_status !== 'First Response Due') throw new Error(`API SLA ${fromApi.sla}, ${fromApi.sla_status}`)
      const before = describeSla(fromApi)
      const text = await page.$eval('[data-testid="sla-badge"]', (el) => el.innerText.trim())
      const label = await page.$eval('[data-testid="sla-label"]', (el) => el.innerText.trim())
      const expected = describeSla(fromApi)
      if (![before, expected].some((d) => text === d.text && label === d.label)) {
        throw new Error(`shown ${label} "${text}", expected ${expected.label} "${expected.text}"`)
      }
      await shot(page, 'lead-sla')
    })

    const missing = 'CRM-DEAL-0000-00000'
    await step('a deal that does not exist shows “Document not found”', async () => {
      // The permissions route is asked with the record and answers the same refusal.
      const permissionsRead = page.waitForResponse((r) => r.url().includes(`/api/v1/deals/${missing}/permissions/`), { timeout: 15000 })
      await page.goto(`${BASE}/deals/${missing}`, { waitUntil: 'domcontentloaded' })
      await page.waitForSelector('[data-testid="error-page"]', { timeout: 15000 })
      const text = await page.$eval('[data-testid="error-page"]', (el) => el.innerText)
      if (!text.includes('Document not found') || !text.includes(`CRM Deal ${missing} not found`)) throw new Error(text)
      await permissionsRead
    }, {
      expect: [
        { status: 404, path: `/api/v1/deals/${missing}/` },
        { status: 404, path: `/api/v1/deals/${missing}/permissions/` },
      ],
    })

    if (isSalesUser) {
      await step('another user’s deal is refused to a Sales User (“Error occurred”)', async () => {
        // The permissions route is asked with the record and answers the same refusal.
        const permissionsRead = page.waitForResponse((r) => r.url().includes(`/api/v1/deals/${deals.hidden}/permissions/`), { timeout: 15000 })
        await page.goto(`${BASE}/deals/${deals.hidden}`, { waitUntil: 'domcontentloaded' })
        await page.waitForSelector('[data-testid="error-page"]', { timeout: 15000 })
        const text = await page.$eval('[data-testid="error-page"]', (el) => el.innerText)
        if (!text.includes('Error occurred') || !text.includes(`No permission for CRM Deal ${deals.hidden}`)) throw new Error(text)
        if (await page.$('[data-testid="status-button"]')) throw new Error('the header offers actions on a refused deal')
        await permissionsRead
      }, {
        expect: [
          { status: 403, path: `/api/v1/deals/${deals.hidden}/` },
          { status: 403, path: `/api/v1/deals/${deals.hidden}/permissions/` },
        ],
      })
    } else {
      await step('another user’s deal opens for this role', async () => {
        await openDeal(deals.hidden)
        const title = await page.$eval('[data-testid="record-title"]', (el) => el.innerText.trim())
        if (title !== orgs.b) throw new Error(`title "${title}"`)
      })
    }
  } finally {
    await step('remove the test records, the SLAs and the territory, and put the side panel back', async () => {
      try {
        await runOwnCleanups(forgets)
      } finally {
        await api?.close()
      }
    })
  }
}
