/**
 * The Contact and Organization record screens on backend_v2, per user (`react/records-3`):
 * `pages/Contact.vue` and `pages/Organization.vue`.
 *
 * Each user gets their own `ZZ verify CO …` data, made through the API as Administrator: an
 * organization with two contacts (its `company_name`) and two deals (owned by the user, the first
 * contact on both), and a second organization to delete, with a deal of the user's and, for a
 * Sales User, one of Administrator's that a Sales User may not see. A contact to delete is made by
 * the user themselves: a contact's delete is its owner's or an administrator's.
 *
 * Steps: the contact opens with the API's values; Salutation, Gender (searched) and Designation
 * save and survive a reload; an email is refused by Vue's check, added, made primary, edited and
 * deleted, each in the API; the same for a mobile number; the Deals tab lists the API's linked
 * deals with the count and a row opens its deal; an image is uploaded, shown and removed; the
 * organization opens; Website and No. of Employees save; the Deals and Contacts tabs match the
 * API with their counts and open their rows; a logo is uploaded; an address is created through
 * the Address field and edited through its pencil; the organization is renamed through its name
 * field; the organization with a deal lists it in the delete dialog, the user unlinks it and
 * deletes the organization (a Sales User, who cannot see the other deal, gets the backend's
 * refusal instead); the user's own contact is deleted.
 */
import { writeFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { VERIFY_USERS } from '../config.mjs'
import { addCleanup } from '../cleanup.mjs'
import { LEAD_PREFIX, apiSession } from '../leads-data.mjs'

export const name = 'records-contact-org'
export const signedIn = true

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const q = (value) => encodeURIComponent(typeof value === 'string' ? value : JSON.stringify(value))
const enc = (value) => String(value).split('/').map(encodeURIComponent).join('/')
const CO = `${LEAD_PREFIX} CO`
/** The deals' Next Step, which finds them after a delete has cleared their organization. */
const DEAL_TAG = `${CO} deal`

/** A 2×2 red PNG. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==',
  'base64',
)

const listNames = async (api, resource, filters) =>
  ((await api.request('GET', `/api/v1/${resource}/?filters=${q(filters)}&fields=${q(['name'])}&limit_page_length=0`)) ?? []).map(
    (row) => row.name,
  )

/** Remove this group's own records only (`ZZ verify CO …`): deals, contacts, organizations, addresses. */
async function removeOwnRecords(api) {
  const like = (field) => ({ [field]: ['like', `${CO}%`] })
  for (const [resource, filters] of [
    ['deals', { next_step: DEAL_TAG }],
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
  for (const address of await listNames(api, 'addresses', like('address_title'))) {
    await api.request('DELETE', `/api/v1/addresses/${enc(address)}/`)
  }
}

export async function run(ctx) {
  const { page, BASE, step, shot, user, userFor } = ctx
  const admin = userFor('administrator')
  const isAdmin = user.key === 'administrator'
  const isSalesUser = user.key === 'sales-user'
  const me = isAdmin ? 'Administrator' : VERIFY_USERS[user.key].username
  const tag = (label) => `${CO} ${label} ${user.key}`
  const imageFile = path.join(os.tmpdir(), `zz-verify-co-${user.key}-${process.pid}.png`)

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
  const contactOf = async (contact) => (await asUser('GET', `/api/v1/contacts/${enc(contact)}/`)).message
  const orgOf = async (org) => (await asUser('GET', `/api/v1/organizations/${enc(org)}/`)).message
  const waitForToast = (fragment, timeout = 15000) =>
    page.waitForFunction(
      (text) => [...document.querySelectorAll('[data-sonner-toast]')].some((t) => t.innerText.includes(text)),
      { timeout },
      fragment,
    )
  const dismissToasts = () =>
    page.evaluate(() => document.querySelectorAll('[data-sonner-toast] button[aria-label="Close toast"]').forEach((b) => b.click()))
  const waitFor = (method, fragment) =>
    page.waitForResponse((r) => r.request().method() === method && decodeURIComponent(r.url()).includes(fragment), { timeout: 20000 })
  /** The record has drawn: its profile, its side panel and its lists. */
  const settled = async () => {
    await page.waitForSelector('[data-testid="record-profile"]', { timeout: 20000 })
    await page.waitForSelector('[data-testid="side-panel"] [data-field]', { timeout: 20000 })
    await page.waitForFunction(
      () =>
        [...document.querySelectorAll('[data-testid^="tab-count-"]')].every((badge) => badge.innerText.trim() !== '') &&
        !document.body.innerText.includes('Loading'),
      { timeout: 20000 },
    )
    await sleep(400)
  }
  const openContact = async (contact) => {
    await page.goto(`${BASE}/contacts/${enc(contact)}`, { waitUntil: 'domcontentloaded' })
    await settled()
  }
  const openOrg = async (org) => {
    await page.goto(`${BASE}/organizations/${enc(org)}`, { waitUntil: 'domcontentloaded' })
    await settled()
  }
  const text = (selector) => page.$eval(selector, (el) => el.innerText.trim())
  const inputValue = (field) => page.$eval(`[data-testid="side-panel"] [data-field="${field}"] input`, (input) => input.value)
  const setInput = async (selector, value) => {
    const input = await page.$(selector)
    await input.click()
    await page.keyboard.down('Control')
    await page.keyboard.press('KeyA')
    await page.keyboard.up('Control')
    await page.keyboard.press('Backspace')
    if (value) await input.type(value)
    await page.keyboard.press('Enter')
  }
  /** Replace what an input holds without leaving it (no Enter, no blur). */
  const retype = async (selector, value) => {
    await page.focus(selector)
    await page.keyboard.down('Control')
    await page.keyboard.press('KeyA')
    await page.keyboard.up('Control')
    await page.keyboard.press('Backspace')
    await page.type(selector, value)
  }
  const setPanelInput = (field, value) => setInput(`[data-testid="side-panel"] [data-field="${field}"] input`, value)
  /** Search a Link's list (opened from `trigger`) and pick the result reading `label`. */
  const pickFromSearch = async (trigger, typed, label) => {
    await page.click(trigger)
    await page.waitForSelector('[data-radix-popper-content-wrapper] input', { timeout: 5000 })
    await page.type('[data-radix-popper-content-wrapper] input', typed)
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
  const clickButton = (scope, label) =>
    page.evaluate(
      (where, wanted) => {
        const buttons = [...document.querySelectorAll(`${where} button`)].filter((b) => b.innerText.trim() === wanted)
        if (!buttons.length) throw new Error(`no ${wanted} in ${where}`)
        buttons.pop().click()
      },
      scope,
      label,
    )
  const rowName = (rows, column, value) => rows.find((row) => row[column] === value)?.name

  /**
   * One kind of a contact's rows through its dropdown: Vue's check refuses a bad value; a row is
   * added, made primary, edited and deleted, each saved as the API shows.
   */
  const exerciseRows = async ({ contact, kind, table, column, primary, primaryAfterDelete, bad, refusal, added, edited, words, screenshot }) => {
    const list = `[data-testid="contact-${kind}-list"]`
    const before = await contactOf(contact)
    const original = before[primary]
    await page.click(`[data-testid="contact-${kind}"]`)
    await page.waitForSelector(list, { timeout: 5000 })
    await clickButton(list, 'Create New')
    await page.waitForSelector(`${list} [data-row="new"] input`, { timeout: 5000 })
    await page.type(`${list} [data-row="new"] input`, bad)
    await clickButton(list, 'Save')
    await page.waitForFunction((where, message) => document.querySelector(where)?.innerText.includes(message), { timeout: 5000 }, list, refusal)
    await retype(`${list} [data-row="new"] input`, added)
    const created = waitFor('POST', `/api/v1/contacts/${contact}/create-new-email-or-phone/`)
    await clickButton(list, 'Save')
    await created
    await waitForToast(words.added)
    let doc = await contactOf(contact)
    const row = rowName(doc[table], column, added)
    if (!row || doc[table].length !== before[table].length + 1) throw new Error(`after adding: ${JSON.stringify(doc[table].map((r) => r[column]))}`)
    if (doc[primary] !== original) throw new Error(`a new ${kind} became primary: ${doc[primary]}`)
    await page.waitForSelector(`${list} [data-row="${row}"]`, { timeout: 10000 })

    const made = waitFor('POST', `/api/v1/contacts/${contact}/set-as-primary/`)
    await page.click(`${list} [data-row="${row}"] [role="button"]`)
    await made
    await waitForToast(words.primary)
    doc = await contactOf(contact)
    if (doc[primary] !== added) throw new Error(`the API's primary ${kind} is ${doc[primary]}`)
    await page.waitForFunction(
      (where, id) => document.querySelector(`${where} [data-row="${id}"] [aria-selected="true"]`),
      { timeout: 10000 },
      list,
      row,
    )
    await page.waitForFunction((value, testId) => document.querySelector(`[data-testid="${testId}"]`).innerText.trim() === value, { timeout: 10000 }, added, `contact-${kind}`)
    if (screenshot) await shot(page, screenshot)

    await page.$eval(`${list} [data-row="${row}"] button[aria-label="Edit"]`, (b) => b.click())
    await page.waitForSelector(`${list} [data-row="${row}"] input`, { timeout: 5000 })
    await retype(`${list} [data-row="${row}"] input`, edited)
    const patched = waitFor('PATCH', `/api/v1/contacts/${contact}/${table.replace('_', '-')}/${row}/`)
    await page.keyboard.press('Enter')
    await patched
    await waitForToast(words.updated)
    doc = await contactOf(contact)
    if (doc[table].find((r) => r.name === row)?.[column] !== edited || doc[primary] !== edited) {
      throw new Error(`after editing: ${JSON.stringify(doc[table].map((r) => r[column]))}, primary ${doc[primary]}`)
    }

    const removed = waitFor('DELETE', `/api/v1/contacts/${contact}/${table.replace('_', '-')}/${row}/`)
    await page.$eval(`${list} [data-row="${row}"] button[aria-label="Delete"]`, (b) => b.click())
    await removed
    await waitForToast(words.removed)
    await page.waitForFunction((where, id) => !document.querySelector(`${where} [data-row="${id}"]`), { timeout: 10000 }, list, row)
    doc = await contactOf(contact)
    if (doc[table].length !== before[table].length || doc[table].some((r) => r.name === row)) {
      throw new Error(`after deleting: ${JSON.stringify(doc[table].map((r) => r[column]))}`)
    }
    // The contact's save re-derives its primary value (upstream `contact.py`): a lone email row
    // is made primary again, a lone phone row is not.
    if (doc[primary] !== primaryAfterDelete(original)) throw new Error(`the primary ${kind} is now "${doc[primary]}", was ${original}`)
    await page.keyboard.press('Escape')
    await dismissToasts()
  }

  /** Upload the generated PNG through the profile's image, and check it is shown and saved. */
  const uploadImage = async (path_, field, read) => {
    writeFileSync(imageFile, PNG)
    const input = await page.$('[data-testid="profile-image"] input[type="file"]')
    const uploaded = waitFor('POST', '/api/v1/files/upload/')
    const saved = waitFor('PATCH', path_)
    await input.uploadFile(imageFile)
    const upload = await (await uploaded).json()
    await saved
    const url = upload.message.file_url
    if (!url || upload.message.is_private !== 1 && upload.message.is_private !== true) {
      throw new Error(`uploaded ${JSON.stringify(upload.message)}`)
    }
    await page.waitForFunction(
      (src) => {
        const img = document.querySelector('[data-testid="profile-image"] img')
        return img && img.getAttribute('src') === src && img.complete && img.naturalWidth > 0
      },
      { timeout: 15000 },
      url,
    )
    const fromApi = (await read())[field]
    if (fromApi !== url) throw new Error(`the API's ${field} is ${fromApi}, uploaded ${url}`)
    return url
  }

  // ------------------------------------------------------------------ data
  let api = null
  const forgets = []
  const orgs = { main: tag('Org'), gone: tag('Gone Org'), renamed: tag('Org renamed') }
  const contacts = {}
  const deals = {}
  let ownContact = null

  await step('set up ZZ verify CO organizations, contacts and deals (API, Administrator)', async () => {
    api = await apiSession(BASE, admin)
    await removeOwnRecords(api)
    forgets.push(
      addCleanup('the records-contact-org test records', async () => {
        const cleaner = await apiSession(BASE, admin)
        try {
          await removeOwnRecords(cleaner)
        } finally {
          await cleaner.close()
        }
      }),
    )
    await api.request('POST', '/api/v1/organizations/', { organization_name: orgs.main, website: 'https://www.zz-verify-co.example.com' })
    await api.request('POST', '/api/v1/organizations/', { organization_name: orgs.gone })
    for (const key of ['C1', 'C2']) {
      contacts[key] = (
        await api.request('POST', '/api/v1/contacts/', {
          first_name: CO,
          last_name: `${key} ${user.key}`,
          company_name: orgs.main,
          email_ids: [{ email_id: `zz-verify-co-${key.toLowerCase()}-${user.key}@example.com`, is_primary: 1 }],
          phone_nos: [{ phone: `+1 555 03${key.slice(1)}0`, is_primary_mobile_no: 1 }],
        })
      ).name
    }
    const make = async (key, owner, organization, value) => {
      deals[key] = (
        await api.request('POST', '/api/v1/deals/', {
          status: 'Qualification',
          deal_owner: owner,
          organization,
          deal_value: value,
          next_step: DEAL_TAG,
        })
      ).name
    }
    await make('D1', me, orgs.main, 1000)
    await make('D2', me, orgs.main, 2500)
    await make('gone', me, orgs.gone, 300)
    if (isSalesUser) await make('hidden', 'Administrator', orgs.gone, 400)
    for (const key of ['D1', 'D2']) {
      await api.request('POST', `/api/v1/deals/${deals[key]}/add-contact/`, { contact: contacts.C1 })
    }
    console.log(`        contacts ${Object.values(contacts).join(', ')}; deals ${Object.values(deals).join(', ')}`)
  })

  try {
    await step('the contact opens: title, organization, panel and the Deals count are the API’s', async () => {
      await openContact(contacts.C1)
      const doc = await contactOf(contacts.C1)
      if ((await text('[data-testid="record-title"]')) !== doc.full_name) throw new Error(`title ${await text('[data-testid="record-title"]')}`)
      if ((await text('[data-testid="record-subtitle"]')) !== orgs.main) throw new Error('the organization line is wrong')
      const crumb = (await text('[data-testid="breadcrumbs"]')).replace(/\s+/g, ' ')
      if (crumb !== `Contacts / ${contacts.C1}`) throw new Error(`breadcrumb "${crumb}"`)
      if ((await text('[data-testid="contact-email"]')) !== doc.email_id) throw new Error('the email shown is not the API’s')
      if ((await text('[data-testid="contact-phone"]')) !== doc.mobile_no) throw new Error('the mobile number shown is not the API’s')
      if ((await inputValue('company_name')) !== orgs.main) throw new Error('Organization is not the API’s')
      const labels = await page.$$eval('[data-testid="side-panel"] label', (ls) => ls.map((l) => l.innerText.trim()))
      for (const label of ['Mobile Number', 'Organization', 'Address']) if (!labels.includes(label)) throw new Error(`no ${label}: ${labels.join(', ')}`)
      const linked = (await asUser('GET', `/api/v1/contacts/${enc(contacts.C1)}/linked-deals/`)).message
      if (linked.length !== 2 || (await text('[data-testid="tab-count-deals"]')) !== '2') throw new Error(`API ${linked.length} deals, badge ${await text('[data-testid="tab-count-deals"]')}`)
      for (const absent of ['[data-testid="assign-to"]', '[data-testid="status-button"]']) {
        if (await page.$(absent)) throw new Error(`the header shows ${absent}, which Contact.vue has not`)
      }
      const permissions = (await asUser('GET', `/api/v1/contacts/${enc(contacts.C1)}/permissions/`)).message.permissions
      if (Boolean(await page.$('[data-testid="delete-record"]')) !== Boolean(permissions.delete)) {
        throw new Error(`Delete shown: ${Boolean(await page.$('[data-testid="delete-record"]'))}, permitted: ${permissions.delete}`)
      }
      await shot(page, 'contact-record')
    })

    await step('Salutation, Gender (searched) and Designation save and survive a reload', async () => {
      await openContact(contacts.C1)
      const path_ = `/api/v1/contacts/${contacts.C1}/`
      let saved = waitFor('PATCH', path_)
      await pickFromSearch('[data-testid="side-panel"] [data-field="salutation"] button', 'D', 'Dr')
      await saved
      saved = waitFor('PATCH', path_)
      await pickFromSearch('[data-testid="side-panel"] [data-field="gender"] button', 'Fem', 'Female')
      await saved
      saved = waitFor('PATCH', path_)
      await setPanelInput('designation', `Buyer ${user.key}`)
      await saved
      await waitForToast('Document updated successfully')
      await sleep(500)
      await page.reload({ waitUntil: 'domcontentloaded' })
      await settled()
      const doc = await contactOf(contacts.C1)
      const shown = {
        salutation: await text('[data-testid="side-panel"] [data-field="salutation"] button'),
        gender: await text('[data-testid="side-panel"] [data-field="gender"] button'),
        designation: await inputValue('designation'),
      }
      const expected = { salutation: 'Dr', gender: 'Female', designation: `Buyer ${user.key}` }
      for (const [field, value] of Object.entries(expected)) {
        if (doc[field] !== value || shown[field] !== value) throw new Error(`${field}: API ${doc[field]}, shown ${shown[field]}`)
      }
      if (!(await text('[data-testid="record-title"]')).startsWith('Dr ')) throw new Error('the title does not lead with the salutation')
      await dismissToasts()
    })

    await step('an email is refused by Vue’s check, then added, made primary, edited and deleted', async () => {
      await openContact(contacts.C1)
      await exerciseRows({
        contact: contacts.C1,
        kind: 'email',
        table: 'email_ids',
        column: 'email_id',
        primary: 'email_id',
        primaryAfterDelete: (original) => original,
        bad: 'not-an-email',
        refusal: 'Please enter a valid email address',
        added: `zz-verify-co-second-${user.key}@example.com`,
        edited: `zz-verify-co-edited-${user.key}@example.com`,
        words: {
          added: 'Email address added',
          primary: 'Primary email address updated',
          updated: 'Email address updated',
          removed: 'Email address removed',
        },
        screenshot: 'contact-emails',
      })
    })

    await step('a mobile number is refused by Vue’s check, then added, made primary, edited and deleted', async () => {
      await openContact(contacts.C1)
      await exerciseRows({
        contact: contacts.C1,
        kind: 'phone',
        table: 'phone_nos',
        column: 'phone',
        primary: 'mobile_no',
        primaryAfterDelete: () => '',
        bad: 'call me',
        refusal: 'Please enter a valid phone number',
        added: '+1 555 0399',
        edited: '+1 (555) 0398',
        words: {
          added: 'Mobile number added',
          primary: 'Primary mobile number updated',
          updated: 'Mobile number updated',
          removed: 'Mobile number removed',
        },
      })
    })

    await step('the Deals tab lists the contact’s deals with their count; a row opens its deal', async () => {
      await openContact(contacts.C1)
      const linked = (await asUser('GET', `/api/v1/contacts/${enc(contacts.C1)}/linked-deals/`)).message
      const rows = await page.$$eval('[data-testid="deals-table"] tbody tr', (trs) => trs.map((tr) => tr.getAttribute('data-row')))
      if (JSON.stringify([...rows].sort()) !== JSON.stringify(linked.map((d) => d.name).sort())) throw new Error(`rows ${rows.join(', ')}`)
      const amounts = await page.$$eval('[data-testid="deals-table"] tbody tr', (trs) => trs.map((tr) => tr.children[1].innerText.trim()))
      if (!amounts.includes('$1,000.00') || !amounts.includes('$2,500.00')) throw new Error(`amounts ${amounts.join(', ')}`)
      await shot(page, 'contact-deals')
      await page.click(`[data-testid="deals-table"] tbody tr[data-row="${deals.D2}"]`)
      await page.waitForFunction((deal) => location.pathname === `/deals/${deal}`, { timeout: 10000 }, deals.D2)
    })

    await step('an image is uploaded (private, as Vue’s uploader sends it), shown, then removed', async () => {
      await openContact(contacts.C1)
      await uploadImage(`/api/v1/contacts/${contacts.C1}/`, 'image', () => contactOf(contacts.C1))
      await waitForToast('Contact image updated')
      await dismissToasts()
      await page.click('[data-testid="profile-image"] button[aria-label="Change image"]')
      await page.waitForSelector('[role="menuitem"]', { timeout: 5000 })
      const removed = waitFor('PATCH', `/api/v1/contacts/${contacts.C1}/`)
      await page.evaluate(() => [...document.querySelectorAll('[role="menuitem"]')].find((m) => m.innerText.includes('Remove Image')).click())
      await removed
      await waitForToast('Contact image updated')
      await page.waitForFunction(() => !document.querySelector('[data-testid="profile-image"] img'), { timeout: 10000 })
      if ((await contactOf(contacts.C1)).image) throw new Error('the API still has an image')
      await dismissToasts()
    })

    await step('the organization opens: title, website and panel are the API’s', async () => {
      await openOrg(orgs.main)
      const doc = await orgOf(orgs.main)
      if ((await text('[data-testid="record-title"]')) !== doc.name) throw new Error('title')
      if ((await text('[data-testid="record-subtitle"]')) !== 'zz-verify-co.example.com') throw new Error(`website line ${await text('[data-testid="record-subtitle"]')}`)
      if ((await inputValue('website')) !== doc.website) throw new Error('Website is not the API’s')
      if ((await inputValue('organization_name')) !== doc.organization_name) throw new Error('Organization Name is not the API’s')
      if (!(await page.$('[data-testid="delete-record"]'))) throw new Error('no Delete for a CRM role')
      await shot(page, 'organization-record')
    })

    await step('Website and No. of Employees save and survive a reload', async () => {
      await openOrg(orgs.main)
      const path_ = `/api/v1/organizations/${orgs.main}/`
      let saved = waitFor('PATCH', path_)
      await setPanelInput('website', `https://zz-verify-co-${user.key}.example.org`)
      await saved
      saved = waitFor('PATCH', path_)
      await page.select('[data-testid="side-panel"] [data-field="no_of_employees"] select', '51-200')
      await saved
      await sleep(500)
      await page.reload({ waitUntil: 'domcontentloaded' })
      await settled()
      const doc = await orgOf(orgs.main)
      const employees = await page.$eval('[data-testid="side-panel"] [data-field="no_of_employees"] select', (el) => el.value)
      if (doc.website !== `https://zz-verify-co-${user.key}.example.org` || (await inputValue('website')) !== doc.website) throw new Error(`website ${doc.website}`)
      if (doc.no_of_employees !== '51-200' || employees !== '51-200') throw new Error(`employees API ${doc.no_of_employees}, shown ${employees}`)
      await dismissToasts()
    })

    await step('the Deals and Contacts tabs list the API’s rows with their counts; rows open', async () => {
      await openOrg(orgs.main)
      const apiDeals = await listNames({ request: async (m, r) => (await asUser(m, r)).message }, 'deals', { organization: orgs.main })
      const apiContacts = await listNames({ request: async (m, r) => (await asUser(m, r)).message }, 'contacts', { company_name: orgs.main })
      if ((await text('[data-testid="tab-count-deals"]')) !== String(apiDeals.length) || apiDeals.length !== 2) throw new Error(`deals: API ${apiDeals.length}`)
      if ((await text('[data-testid="tab-count-contacts"]')) !== String(apiContacts.length) || apiContacts.length !== 2) throw new Error(`contacts: API ${apiContacts.length}`)
      let rows = await page.$$eval('[data-testid="deals-table"] tbody tr', (trs) => trs.map((tr) => tr.getAttribute('data-row')))
      if (JSON.stringify([...rows].sort()) !== JSON.stringify([...apiDeals].sort())) throw new Error(`deal rows ${rows.join(', ')}`)
      await shot(page, 'organization-deals')
      await page.click('[role="tab"][data-tab="contacts"]')
      await page.waitForSelector('[data-testid="contacts-table"]', { timeout: 10000 })
      rows = await page.$$eval('[data-testid="contacts-table"] tbody tr', (trs) => trs.map((tr) => tr.getAttribute('data-row')))
      if (JSON.stringify([...rows].sort()) !== JSON.stringify([...apiContacts].sort())) throw new Error(`contact rows ${rows.join(', ')}`)
      await shot(page, 'organization-contacts')
      await page.click(`[data-testid="contacts-table"] tbody tr[data-row="${contacts.C2}"]`)
      await page.waitForFunction((contact) => decodeURIComponent(location.pathname) === `/contacts/${contact}`, { timeout: 10000 }, contacts.C2)
      await openOrg(orgs.main)
      await page.click(`[data-testid="deals-table"] tbody tr[data-row="${deals.D1}"]`)
      await page.waitForFunction((deal) => location.pathname === `/deals/${deal}`, { timeout: 10000 }, deals.D1)
    })

    await step('a logo is uploaded and shown', async () => {
      await openOrg(orgs.main)
      await uploadImage(`/api/v1/organizations/${orgs.main}/`, 'organization_logo', () => orgOf(orgs.main))
      await waitForToast('Document updated successfully')
      await dismissToasts()
    })

    const addressTitle = tag('Addr')
    await step('an address is created through the Address field and edited through its pencil', async () => {
      await openOrg(orgs.main)
      await page.click('[data-testid="side-panel"] [data-field="address"] button')
      await page.waitForSelector('[data-radix-popper-content-wrapper] input', { timeout: 5000 })
      await page.evaluate(() =>
        [...document.querySelectorAll('[data-radix-popper-content-wrapper] button')].find((b) => b.innerText.trim() === 'Create New').click(),
      )
      await page.waitForSelector('[data-testid="address-modal"] [data-field="address_title"] input', { timeout: 10000 })
      if (!(await text('[data-testid="address-modal"]')).startsWith('Create Address')) throw new Error('the dialog is not Create Address')
      const modal = '[data-testid="address-modal"]'
      await setInput(`${modal} [data-field="address_title"] input`, addressTitle)
      await page.select(`${modal} [data-field="address_type"] select`, 'Office')
      await setInput(`${modal} [data-field="address_line1"] input`, '1 Verify Street')
      await setInput(`${modal} [data-field="city"] input`, 'Testville')
      await pickFromSearch(`${modal} [data-field="country"] button`, 'Ind', 'India')
      await sleep(300)
      await shot(page, 'address-modal')
      const created = waitFor('POST', '/api/v1/addresses/')
      const saved = waitFor('PATCH', `/api/v1/organizations/${orgs.main}/`)
      await clickButton(modal, 'Create')
      const address = (await (await created).json()).message.name
      await saved
      await page.waitForFunction(() => !document.querySelector('[data-testid="address-modal"]'), { timeout: 10000 })
      if ((await orgOf(orgs.main)).address !== address) throw new Error(`the organization's address is not ${address}`)
      await page.waitForFunction(
        (value) => document.querySelector('[data-testid="side-panel"] [data-field="address"] button')?.innerText.trim() === value,
        { timeout: 10000 },
        address,
      )

      await page.click('[data-testid="edit-address"]')
      await page.waitForFunction(
        (where, title) => document.querySelector(`${where} [data-field="address_title"] input`)?.value === title,
        { timeout: 10000 },
        modal,
        addressTitle,
      )
      if (!(await text(modal)).startsWith('Edit Address')) throw new Error('the dialog is not Edit Address')
      await setInput(`${modal} [data-field="city"] input`, 'Verifyburg')
      const updated = waitFor('PATCH', `/api/v1/addresses/${address}/`)
      await clickButton(modal, 'Update')
      await updated
      await waitForToast('Document updated successfully')
      const after = (await asUser('GET', `/api/v1/addresses/${enc(address)}/`)).message
      if (after.city !== 'Verifyburg' || after.address_line1 !== '1 Verify Street' || after.country !== 'India') {
        throw new Error(`the API's address: ${after.city}, ${after.address_line1}, ${after.country}`)
      }
      await dismissToasts()
    })

    await step('the organization is renamed through Organization Name and opens under the new name', async () => {
      await openOrg(orgs.main)
      const renamed = waitFor('POST', `/api/v1/organizations/${orgs.main}/rename/`)
      await setPanelInput('organization_name', orgs.renamed)
      await renamed
      await page.waitForFunction((org) => decodeURIComponent(location.pathname) === `/organizations/${org}`, { timeout: 10000 }, orgs.renamed)
      await settled()
      if ((await text('[data-testid="record-title"]')) !== orgs.renamed) throw new Error('the title did not follow')
      const old = await asUser('GET', `/api/v1/organizations/${enc(orgs.main)}/`)
      const fresh = await orgOf(orgs.renamed)
      if (old.status !== 404 || fresh.organization_name !== orgs.renamed) throw new Error(`old ${old.status}, new ${fresh.organization_name}`)
      const dealOrg = (await asUser('GET', `/api/v1/deals/${deals.D1}/`)).message.organization
      if (dealOrg !== orgs.renamed) throw new Error(`the deal's organization is ${dealOrg}`)
      if ((await text('[data-testid="tab-count-deals"]')) !== '2') throw new Error('the deals did not follow the rename')
    }, { expect: [{ status: 404, path: `/api/v1/organizations/${enc(orgs.main)}/` }] })

    const goneOrg = `/api/v1/organizations/${enc(orgs.gone)}/`
    await step(
      isSalesUser
        ? 'Delete lists the organization’s deal; after Unlink All the backend refuses: a deal this user cannot see links to it'
        : 'Delete lists the organization’s deal; Unlink All, then the organization is deleted',
      async () => {
        await openOrg(orgs.gone)
        await page.click('[data-testid="delete-record"]')
        await page.waitForSelector('[data-testid="delete-dialog"] [data-testid="linked-docs"]', { timeout: 15000 })
        const listed = await page.$$eval('[data-testid="delete-dialog"] [data-linked-doc]', (rows) => rows.map((row) => row.getAttribute('data-linked-doc')))
        if (!listed.includes(deals.gone) || (deals.hidden && listed.includes(deals.hidden))) throw new Error(`listed: ${listed.join(', ')}`)
        await shot(page, 'organization-delete-linked')
        await clickButton('[data-testid="delete-dialog"]', 'Unlink All')
        await page.waitForFunction(() => document.querySelector('[data-testid="delete-dialog"]').innerText.includes('Unlink Linked Item'), { timeout: 5000 })
        const unlinked = waitFor('POST', `/api/v1/organizations/${orgs.gone}/linked-documents/`)
        await clickButton('[data-testid="delete-dialog"]', 'Unlink Linked Item')
        await unlinked
        await page.waitForFunction(
          (org) => document.querySelector('[data-testid="delete-dialog"]')?.innerText.includes(`Are you sure you want to delete CRM Organization - ${org}?`),
          { timeout: 15000 },
          orgs.gone,
        )
        if ((await asUser('GET', `/api/v1/deals/${deals.gone}/`)).message.organization) throw new Error('the deal still names the organization')
        await page.waitForFunction(
          () => [...document.querySelectorAll('[data-testid="delete-dialog"] button')].some((b) => b.innerText.trim() === 'Delete' && !b.disabled),
          { timeout: 15000 },
        )
        const deleted = waitFor('DELETE', `/api/v1/organizations/${orgs.gone}/`)
        await clickButton('[data-testid="delete-dialog"]', 'Delete')
        const answer = await deleted
        if (isSalesUser) {
          if (answer.status() !== 417) throw new Error(`the delete answered ${answer.status()}`)
          await waitForToast(`Cannot delete or cancel because CRM Organization ${orgs.gone} is linked with CRM Deal ${deals.hidden}`)
          await sleep(400)
          await shot(page, 'organization-delete-refused')
          if ((await asUser('GET', goneOrg)).status !== 200) throw new Error('the organization is gone')
          await page.keyboard.press('Escape')
          await dismissToasts()
        } else {
          await page.waitForFunction(() => location.pathname.startsWith('/organizations/view'), { timeout: 15000 })
          if ((await asUser('GET', goneOrg)).status !== 404) throw new Error('the organization is still there')
        }
      },
      { expect: isSalesUser ? [{ status: 417, path: goneOrg }] : [{ status: 404, path: goneOrg }] },
    )

    await step('the user’s own contact is deleted through the dialog', async () => {
      const made = await asUser('POST', '/api/v1/contacts/', { first_name: CO, last_name: `Own ${user.key}` })
      if (made.status !== 200) throw new Error(`creating the contact answered ${made.status}`)
      ownContact = made.message.name
      await openContact(ownContact)
      await page.waitForSelector('[data-testid="delete-record"]', { timeout: 10000 })
      await page.click('[data-testid="delete-record"]')
      await page.waitForFunction(
        (contact) => document.querySelector('[data-testid="delete-dialog"]')?.innerText.includes(`Are you sure you want to delete Contact - ${contact}?`),
        { timeout: 15000 },
        ownContact,
      )
      // Delete waits for the linked documents to be read (it is disabled until then).
      await page.waitForFunction(
        () => [...document.querySelectorAll('[data-testid="delete-dialog"] button')].some((b) => b.innerText.trim() === 'Delete' && !b.disabled),
        { timeout: 15000 },
      )
      const deleted = waitFor('DELETE', `/api/v1/contacts/${ownContact}/`)
      await clickButton('[data-testid="delete-dialog"]', 'Delete')
      await deleted
      await page.waitForFunction(() => location.pathname.startsWith('/contacts/view'), { timeout: 15000 })
      if ((await asUser('GET', `/api/v1/contacts/${enc(ownContact)}/`)).status !== 404) throw new Error('the contact is still there')
    }, { expect: [{ status: 404, path: `/api/v1/contacts/${enc(`${CO} Own ${user.key}`)}/` }] })
  } finally {
    await step('remove the test records', async () => {
      rmSync(imageFile, { force: true })
      if (!api) return
      await removeOwnRecords(api)
      for (const forget of forgets) forget()
      await api.close()
    })
  }
}
