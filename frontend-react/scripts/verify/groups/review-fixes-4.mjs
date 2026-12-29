/**
 * The findings of the 26 Dec review the owner decided on 29 Dec (docs/react/REVIEW_2.md), per user
 * (`react/review-fixes-4`): one function per finding below, each with steps that failed before the
 * finding's fix.
 *
 * Every record is named `ZZ verify review4 <user> …`, made through the API as Administrator; the
 * group removes them at the start, at the end and on a signal, and the start-of-run sweep
 * (`cleanup.mjs`) knows them.
 */
import { refusalBody } from '../calls-data.mjs'
import { addCleanup, runOwnCleanups } from '../cleanup.mjs'
import { apiSession } from '../leads-data.mjs'
import { intercept, until } from './review-fixes-3.mjs'

export const name = 'review-fixes-4'
export const signedIn = true

const PREFIX = 'ZZ verify review4'
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const q = (value) => encodeURIComponent(JSON.stringify(value))

export async function run(ctx) {
  const { page, BASE, step, user, userFor } = ctx
  const tag = `${PREFIX} ${user.key}`
  const forgets = []

  const asAdmin = async (work) => {
    const session = await apiSession(BASE, userFor('administrator'))
    try {
      return await work(session)
    } finally {
      await session.close()
    }
  }
  const removeOwn = async (session) => {
    for (const [resource, field] of [['leads', 'first_name'], ['contacts', 'first_name'], ['organizations', 'organization_name']]) {
      const rows = await session.request('GET', `/api/v1/${resource}/?filters=${q({ [field]: ['like', `${tag}%`] })}&fields=${q(['name'])}&limit_page_length=0`)
      if (!rows?.length) continue
      const result = await session.request('POST', `/api/v1/${resource}/bulk-delete/`, { items: rows.map((row) => row.name), delete_linked: true })
      if (result?.failed?.length) throw new Error(`${resource} not deleted: ${result.failed.map((f) => `${f.name} (${f.message})`).join(', ')}`)
    }
  }

  const t = {
    ...ctx,
    tag,
    asAdmin,
    me: user.key === 'administrator' ? 'Administrator' : user.username,
    open: (to) => page.goto(`${BASE}${to}`, { waitUntil: 'domcontentloaded' }),
  }

  await step('set up: a lead, an organization and contacts (API)', () =>
    asAdmin(async (api) => {
      await removeOwn(api)
      forgets.push(addCleanup('the review-fixes-4 test records', () => asAdmin(removeOwn)))
      for (const [index, word] of ['null', '1e5', 'plain'].entries()) {
        const contact = await api.request('POST', '/api/v1/contacts/', {
          first_name: `${tag} ${word}`,
          email_ids: [{ email_id: `zz-review4-${index}-${user.key}@example.com`, is_primary: 1 }],
        })
        if (word === 'plain') t.contact = contact.name
      }
      t.organization = (await api.request('POST', '/api/v1/organizations/', { organization_name: `${tag} org` })).name
      t.lead = (await api.request('POST', '/api/v1/leads/', { first_name: `${tag} lead`, status: 'New', lead_owner: t.me, email: `zz-review4-lead-${user.key}@example.com` })).name
    }))
  try {
    if (t.lead) for (const finding of FINDINGS) await finding(t)
  } finally {
    await step('remove the test records', () => runOwnCleanups(forgets))
  }
}

// ------------------------------------------------------------------ 1.4

/** Text that reads as JSON is searched as it was typed: in an email's To box and in a link picker. */
async function searchAsTyped(t) {
  const { page, step, shot } = t
  await step('1.4 "null" and "1e5" typed into an email’s To box find the contacts so named, and no others', async () => {
    await t.open(`/leads/${t.lead}`)
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.innerText.trim() === 'Reply'), { timeout: 20000 })
    await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === 'Reply').click())
    await page.waitForSelector('#email-to', { visible: true, timeout: 15000 })
    // The box moves the focus as it opens, and a blur closes the list a moment later.
    await sleep(1000)
    const offered = () => page.$$eval('[data-testid="recipient-options"] [role="option"]', (options) => options.map((o) => o.innerText.replace(/\s+/g, ' ').trim()))
    for (const word of ['1e5', 'null']) {
      await page.focus('#email-to')
      await page.$eval('#email-to', (el) => el.select())
      await page.keyboard.type(word)
      // Only what was typed is searched: every contact offered holds it, this group's own among them.
      let options = []
      await until('the search', async () => {
        options = await offered()
        return options.some((o) => o.includes(`${t.tag} ${word}`)) && options.every((o) => o.toLowerCase().includes(word))
      }, 5000).catch(() => { throw new Error(`"${word}" offers ${JSON.stringify(options)}`) })
    }
    await shot(page, 'review4-1-4-recipients')
  })
  await step('1.4 "false" typed into the Source picker finds nothing, not every source', async () => {
    await t.open(`/leads/${t.lead}`)
    const trigger = '[data-field="source"] button'
    await page.waitForSelector(trigger, { timeout: 20000 })
    await page.click(trigger)
    const search = 'input[placeholder="Search CRM Lead Source…"]'
    await page.waitForSelector(search, { timeout: 5000 })
    await page.waitForFunction((sel) => document.querySelector(sel).parentElement.parentElement.querySelectorAll('li button').length > 0, { timeout: 10000 }, search)
    await page.type(search, 'false')
    await page
      .waitForFunction((sel) => document.querySelector(sel).parentElement.parentElement.innerText.includes('No matches.'), { timeout: 5000 }, search)
      .catch(() => { throw new Error('sources are still listed') })
    await shot(page, 'review4-1-4-link')
  })
}

// ------------------------------------------------------------------ 2.12

/** A contact's or an organization's list that could not be read says so. */
async function tabsRefused(t) {
  const { page, step, shot } = t
  const sentence = 'ZZ verify review4: the backend refuses this'
  for (const [screen, tab, pattern] of [
    [`/contacts/${encodeURIComponent(t.contact)}`, 'deals', '*/linked-deals/*'],
    [`/organizations/${encodeURIComponent(t.organization)}`, 'deals', '*/api/v1/deals/?*'],
    [`/organizations/${encodeURIComponent(t.organization)}`, 'contacts', '*/api/v1/contacts/?*'],
  ]) {
    const kind = screen.split('/')[1]
    await step(`2.12 the refused ${tab} of a record in ${kind} show the refusal, not "No … Found"`, async () => {
      const refused = await intercept(page, pattern, () => ({ status: 403, body: refusalBody(sentence) }))
      try {
        await t.open(screen)
        await page.waitForSelector(`[data-testid="record-lists"] [data-tab="${tab}"]`, { timeout: 20000 })
        await page.click(`[data-testid="record-lists"] [data-tab="${tab}"]`)
        await until('the refused read', () => refused.seen.length)
        const panel = () => page.$eval('[data-testid="record-lists"] [role="tabpanel"]', (el) => el.innerText.trim())
        await until('an answer in the tab', panel)
        const shown = await panel()
        if (shown !== sentence) throw new Error(`the tab shows ${JSON.stringify(shown)}`)
        await shot(page, `review4-2-12-${kind}-${tab}`)
      } finally {
        await refused.stop()
      }
    }, { expect: [{ status: 403, path: kind === 'contacts' ? `/api/v1/contacts/${encodeURIComponent(t.contact)}/linked-deals/` : `/api/v1/${tab}/` }] })
  }
}

const FINDINGS = [searchAsTyped, tabsRefused]
