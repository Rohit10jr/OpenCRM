/**
 * The other six lists on backend_v2, per user (`react/lists-2`): Deals, Contacts,
 * Organizations, Tasks, Notes and Call Logs. For each: the rows this user may see (counted
 * against the API as this user, and for deals checked against the security model), the
 * default column headers (Notes: its cards), one sort, one filter in the URL that survives a
 * reload, opening a row, and creating a record through the list's modal, with one refusal in
 * the backend's words.
 *
 * Its data is made through the API as Administrator (`pages-data.mjs`) and removed at the
 * end, and at the start of the next run when this one stops early. A sort or filter chosen on a
 * list is saved on the user's standard view of it: each step that chooses one clears it again,
 * and the user's views are put back at the end as they were (`views-data.mjs`).
 */
import { VERIFY_USERS } from '../config.mjs'
import { addCleanup } from '../cleanup.mjs'
import { apiSession } from '../leads-data.mjs'
import { clearStandardFilters, restoreViews, snapshotViews } from '../views-data.mjs'
import {
  CALL_PREFIX,
  PREFIX,
  countTestRecords,
  createTestRecords,
  removeTestRecords,
} from '../pages-data.mjs'

export const name = 'lists-pages'
export const signedIn = true

const OWNERS = {
  salesUser: VERIFY_USERS['sales-user'].username,
  salesManager: VERIFY_USERS['sales-manager'].username,
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const filterParam = (filters) => `filters=${encodeURIComponent(JSON.stringify(filters))}`
/** The list filter (as the URL carries it) and the API filter that find one list's test records. */
const like = (fieldname, value) => [{ fieldname, operator: 'like', value }]
const apiLike = (fieldname, value) => ({ [fieldname]: ['like', `%${value}%`] })

/**
 * Each list: its address, resource, default headers (`null`: a card grid), the filter that
 * finds the test records, the sort and the narrowing filter the steps use, and where a row
 * goes.
 */
/** The record types of `LISTS`, whose standard views the set-up starts unfiltered. */
const LIST_DOCTYPES = ['CRM Deal', 'Contact', 'CRM Organization', 'CRM Task', 'FCRM Note', 'CRM Call Log']

const LISTS = [
  {
    key: 'deals',
    title: 'Deals',
    path: '/deals/view',
    resource: 'deals',
    headers: ['Organization', 'Amount', 'Status', 'Email', 'Mobile No.', 'Assigned To', 'Last Modified'],
    ours: ['organization', PREFIX],
    sort: 'annual_revenue',
    narrow: ['email', 'zz-verify-contact-1'],
    opens: /^\/deals\/CRM-DEAL-/,
  },
  {
    key: 'contacts',
    title: 'Contacts',
    path: '/contacts/view',
    resource: 'contacts',
    headers: ['Name', 'Email', 'Phone', 'Organization', 'Last Modified'],
    ours: ['first_name', PREFIX],
    sort: 'first_name',
    narrow: ['email_id', 'zz-verify-contact-1'],
    opens: /^\/contacts\/(?!view)./,
  },
  {
    key: 'organizations',
    title: 'Organizations',
    path: '/organizations/view',
    resource: 'organizations',
    headers: ['Organization', 'Website', 'Industry', 'Annual Revenue', 'Last Modified'],
    ours: ['organization_name', PREFIX],
    sort: 'annual_revenue',
    narrow: ['website', 'zz-verify-1'],
    opens: /^\/organizations\/(?!view)./,
  },
  {
    key: 'tasks',
    title: 'Tasks',
    path: '/tasks/view',
    resource: 'tasks',
    headers: ['Title', 'Status', 'Priority', 'Due Date', 'Assigned To', 'Last Modified'],
    ours: ['title', PREFIX],
    sort: 'due_date',
    narrow: ['title', `${PREFIX} Task 1`],
    opens: null,
  },
  {
    key: 'notes',
    title: 'Notes',
    path: '/notes/view',
    resource: 'notes',
    headers: null,
    ours: ['title', PREFIX],
    sort: 'title',
    narrow: ['title', `${PREFIX} Note 1`],
    opens: null,
  },
  {
    key: 'call-logs',
    title: 'Call Logs',
    path: '/call-logs/view',
    resource: 'call-logs',
    headers: ['Caller', 'Receiver', 'Type', 'Status', 'Duration', 'From (number)', 'To (number)', 'Created On'],
    ours: ['from', CALL_PREFIX],
    sort: 'duration',
    narrow: ['from', `${CALL_PREFIX}1`],
    opens: 'dialog',
  },
]

export async function run(ctx) {
  const { page, BASE, step, shot, user, userFor } = ctx
  const admin = userFor('administrator')
  const isSalesUser = user.key === 'sales-user'

  /** A read with the page's own token: what this user's API answers. */
  const apiAsUser = (method, route, body) =>
    page.evaluate(
      async (verb, url, payload) => {
        const token = localStorage.getItem('crm:access_token')
        const response = await fetch(url, {
          method: verb,
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: payload === null ? undefined : JSON.stringify(payload),
        })
        return (await response.json()).message
      },
      method,
      route,
      body ?? null,
    )

  /** The list has drawn and nothing is loading: no "Loading…", Refresh enabled. */
  const settled = async () => {
    await page.waitForFunction(
      () =>
        (document.querySelector('[data-testid="list-footer"]') ||
          document.querySelector('[data-testid="list-empty"]')) &&
        !document.body.innerText.includes('Loading…') &&
        !document.querySelector('button[aria-label="Refresh"][disabled]'),
      { timeout: 20000 },
    )
    await sleep(300)
  }
  const open = async (path) => {
    await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' })
    await settled()
  }
  const total = () =>
    page.$eval('[data-testid="total-count"]', (el) => Number(el.innerText)).catch(() => 0)
  const headers = () =>
    page.$$eval('table thead th:not([data-filler])', (ths) => ths.slice(1).map((th) => th.innerText.trim()))
  /** The document names of the rows shown, in order: each row's checkbox names it; a note's card. */
  const shownNames = () =>
    page.evaluate(() => {
      const cards = [...document.querySelectorAll('[data-note]')]
      if (cards.length) return cards.map((card) => card.dataset.note)
      return [...document.querySelectorAll('table tbody [role="checkbox"][aria-label^="Select "]')].map((box) =>
        box.getAttribute('aria-label').slice('Select '.length),
      )
    })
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
  const pickField = async (fieldname) => {
    const option = `[data-field-picker] [data-value="${fieldname}"]`
    await page.waitForSelector(option, { timeout: 5000 })
    await page.click(option)
  }
  /**
   * Clear the filters and the sort the user's standard view of a list holds, through the
   * toolbar (each clearing is saved), so the list opens as it did.
   */
  const resetList = async (path) => {
    await open(path)
    const saved = () =>
      page.waitForResponse((r) => r.url().includes('/view-settings/standard-view/') && r.request().method() === 'POST', { timeout: 10000 })
    if (await page.$('button[aria-label="Clear All Filters"]')) {
      const done = saved()
      await page.click('button[aria-label="Clear All Filters"]')
      await done
      await settled()
    }
    if (await page.$('button[aria-label="Ascending"], button[aria-label="Descending"]')) {
      await page.click('[data-testid="sort-button"]')
      const done = saved()
      await clickText('[data-testid="sort-popover"] button', 'Clear Sort')
      await done
      await settled()
    }
  }

  /** `list-view` as this user, as the list asks for it. */
  const listView = (list, filters, orderBy) =>
    apiAsUser(
      'GET',
      `/api/v1/${list.resource}/list-view/?filters=${encodeURIComponent(JSON.stringify(filters))}` +
        (orderBy ? `&order_by=${encodeURIComponent(orderBy)}` : ''),
    )

  // ------------------------------------------------------------------ data
  let api = null
  let made = null
  let forget = () => {}
  await step('set up ZZ verify deals, contacts, organizations, tasks, notes and call logs (API, Administrator)', async () => {
    api = await apiSession(BASE, admin)
    await removeTestRecords(api)
    forget = addCleanup('the lists-pages test records', async () => {
      const cleaner = await apiSession(BASE, admin)
      try {
        await removeTestRecords(cleaner)
      } finally {
        await cleaner.close()
      }
    })
    made = await createTestRecords(api, OWNERS)
    console.log(`        ${Object.entries(made).map(([kind, rows]) => `${rows.length} ${kind}`).join(', ')}`)
  })

  let viewsBefore = null
  await step('note the user’s views and start from their standard views unfiltered', async () => {
    await open('/deals/view/list')
    const request = async (method, route, body) => apiAsUser(method, route, body)
    viewsBefore = await snapshotViews(request, user.username)
    const cleared = await clearStandardFilters(request, user.username, LIST_DOCTYPES)
    console.log(`        ${viewsBefore.size} views; filters cleared on the standard views of ${cleared.length ? cleared.join(', ') : 'none (none had any)'}`)
  })

  try {
    for (const list of LISTS) {
      const ours = like(...list.ours)
      const oursApi = apiLike(...list.ours)
      console.log(`  ${list.title}`)

      // -------------------------------------------------------------- rows
      await step(`${list.title}: the rows this user may see, as the API counts them`, async () => {
        await open(list.path)
        const shown = await total()
        const counted = (await listView(list, {})).total_count
        if (shown !== counted) throw new Error(`the list shows ${shown}, the API counts ${counted} for this user`)

        await open(`${list.path}?${filterParam(ours)}`)
        const names = (await shownNames()).sort()
        const answer = await listView(list, oursApi)
        const apiNames = answer.data.map((row) => String(row.name)).sort()
        if (JSON.stringify(names) !== JSON.stringify(apiNames)) {
          throw new Error(`rows ${names.join(', ')}; the API lists ${apiNames.join(', ')}`)
        }
        // The security model: a Sales User lists the deals they own or are assigned; a
        // manager outside the hierarchy and Administrator all. Every CRM user lists every
        // contact, organization, task, note and call log (`crm_role_list_rule`).
        const expected = (list.key === 'deals' && isSalesUser
          ? made.deals.filter((deal) => deal.deal_owner === user.username)
          : made[list.key]
        ).map((row) => String(row.name)).sort()
        if (JSON.stringify(names) !== JSON.stringify(expected)) {
          throw new Error(`rows differ from the security model: ${names.length} shown, ${expected.length} expected`)
        }
        if (list.key === 'deals' && isSalesUser) {
          const withheld = made.deals.filter((deal) => deal.deal_owner !== user.username).map((deal) => deal.name)
          if (names.some((n) => withheld.includes(n))) throw new Error('a Sales User sees a deal another user owns')
          console.log(`        ${names.length} of ${made.deals.length} test deals; the ${withheld.length} owned by others are absent`)
        } else {
          console.log(`        ${shown} rows in all; the ${names.length} test rows are the ones the model allows`)
        }
        await shot(page, `${list.key}-list`)
      })

      // -------------------------------------------------------------- columns
      await step(
        list.headers ? `${list.title}: the default column headers` : `${list.title}: a card per note, with its title, author and time`,
        async () => {
          await open(`${list.path}?${filterParam(ours)}`)
          if (list.headers) {
            const got = await headers()
            if (JSON.stringify(got) !== JSON.stringify(list.headers)) throw new Error(`headers ${JSON.stringify(got)}`)
            return
          }
          if (await page.$('table')) throw new Error('Notes is drawn as a table')
          if (await page.$('[data-testid="columns-button"]')) throw new Error('Notes offers Columns')
          const cards = await page.$$eval('[data-note]', (els) => els.map((el) => el.innerText))
          if (cards.length !== made.notes.length) throw new Error(`${cards.length} cards`)
          if (!cards.every((card) => card.includes(PREFIX) && card.includes('Administrator') && /ago|now/.test(card))) {
            throw new Error(`a card lacks its title, author or time: ${JSON.stringify(cards[0])}`)
          }
        },
      )

      // -------------------------------------------------------------- sort
      await step(`${list.title}: sorting by ${list.sort} orders the rows as the API does, in the URL`, async () => {
        await open(`${list.path}?${filterParam(ours)}`)
        await page.click('[data-testid="sort-button"]')
        await pickField(list.sort)
        await page.waitForFunction((field) => new URLSearchParams(location.search).get('order_by') === `${field} asc`, { timeout: 8000 }, list.sort)
        await page.keyboard.press('Escape')
        await settled()
        const names = await shownNames()
        const answer = await listView(list, oursApi, `${list.sort} asc`)
        const want = answer.data.map((row) => String(row.name))
        if (JSON.stringify(names) !== JSON.stringify(want)) throw new Error(`order ${names.join(', ')}; the API: ${want.join(', ')}`)
        console.log(`        first row ${names[0]}`)
        await resetList(list.path)
      })

      // -------------------------------------------------------------- filter
      await step(`${list.title}: a filter narrows the rows, sits in the URL and survives a reload`, async () => {
        // From the whole list: the editor offers no second filter on a field already filtered.
        await open(list.path)
        const before = await total()
        const [field, value] = list.narrow
        await page.click('[data-testid="filter-button"]')
        await clickText('[data-testid="filter-popover"] button', 'Add Filter')
        await pickField(field)
        const input = `[data-filter-row="${field}"] input[aria-label="Value"]`
        await page.waitForSelector(input, { timeout: 5000 })
        await page.type(input, value)
        await page.keyboard.press('Enter')
        await page.waitForFunction((f) => (new URLSearchParams(location.search).get('filters') || '').includes(`"${f}"`), { timeout: 8000 }, field)
        await page.keyboard.press('Escape')
        await settled()
        const after = await total()
        const want = (await listView(list, apiLike(field, value))).total_count
        console.log(`        ${before} rows; ${field} like "${value}": ${after} (the API: ${want})`)
        // A filter that matches nothing would pass the two checks below on 0 = 0.
        if (!(want > 0)) throw new Error(`${field} like "${value}" matches no row; the step proves nothing`)
        if (after !== want) throw new Error(`${after} rows, the API counts ${want}`)
        if (!(after < before)) throw new Error('the filter did not narrow the list')
        if (list.key === 'deals') await shot(page, 'deals-list-filtered')
        const url = await page.evaluate(() => location.search)
        await page.reload({ waitUntil: 'domcontentloaded' })
        await settled()
        if ((await page.evaluate(() => location.search)) !== url) throw new Error('the URL changed on reload')
        if ((await total()) !== after) throw new Error(`after a reload: ${await total()} rows`)
        await resetList(list.path)
      })

      // -------------------------------------------------------------- open
      if (list.opens) {
        await step(`${list.title}: clicking a row opens ${list.opens === 'dialog' ? 'the call' : 'the record'}`, async () => {
          await open(`${list.path}?${filterParam(ours)}`)
          // The first column: a click there opens the row (a value elsewhere filters on it).
          await page.click('table tbody tr:first-child td:nth-child(2)')
          if (list.opens === 'dialog') {
            await page.waitForFunction(
              () => {
                const dialog = document.querySelector('[role="dialog"]')
                return dialog && dialog.innerText.includes('Status') && !dialog.innerText.includes('Loading…')
              },
              { timeout: 10000 },
            )
            const text = await page.$eval('[role="dialog"]', (el) => el.innerText)
            if (text.includes('Could not read this call')) throw new Error('the call did not load')
            await page.keyboard.press('Escape')
            console.log('        the call opened in its dialog')
          } else {
            await page.waitForFunction((pattern) => new RegExp(pattern).test(location.pathname), { timeout: 10000 }, list.opens.source)
            await page.waitForFunction(() => !document.body.innerText.includes('Loading…'), { timeout: 15000 })
            console.log(`        ${await page.evaluate(() => decodeURIComponent(location.pathname))}`)
          }
        })
      }
    }

    // ---------------------------------------------------------------- create
    const tag = user.key
    const field = (fieldname, tagName = 'input') => `[role="dialog"] [data-field="${fieldname}"] ${tagName}`
    const typeInto = async (fieldname, value) => {
      const selector = field(fieldname)
      await page.waitForSelector(selector, { timeout: 5000 })
      await page.click(selector, { count: 3 })
      await page.type(selector, value)
      await page.keyboard.press('Tab')
    }
    const errorText = () => page.$eval('[role="dialog"] [role="alert"]', (el) => el.innerText).catch(() => '')
    const waitForError = (text) =>
      page.waitForFunction((want) => document.querySelector('[role="dialog"] [role="alert"]')?.innerText.includes(want), { timeout: 10000 }, text)
    const openCreate = async (path, heading) => {
      await open(path)
      await clickText('header button', 'Create')
      await page.waitForFunction((h) => document.querySelector('[role="dialog"] h2')?.innerText === h, { timeout: 10000 }, heading)
      await page.waitForFunction(() => !document.querySelector('[role="dialog"]').innerText.includes('Loading…'), { timeout: 10000 })
    }
    const submit = () => clickText('[role="dialog"] button', 'Create')

    await step('Create Deal: the switches, the backend’s refusal, then the deal opens', async () => {
      await openCreate('/deals/view', 'Create Deal')
      // Vue's switches: off, the organization and contact details; on, the pickers.
      const has = (fieldname) => page.$(`[role="dialog"] [data-field="${fieldname}"]`).then(Boolean)
      if (!(await has('organization_name')) || (await has('organization'))) throw new Error('the organization details are not what shows first')
      await shot(page, 'deals-create-modal')
      await page.click('[role="dialog"] button[aria-label="Choose Existing Organization"]')
      await page.waitForSelector('[role="dialog"] [data-field="organization"]', { timeout: 5000 })
      if (await has('organization_name')) throw new Error('the details stay with an existing organization chosen')
      await page.click('[role="dialog"] button[aria-label="Choose Existing Contact"]')
      await page.waitForSelector('[role="dialog"] [data-field="contact"]', { timeout: 5000 })
      await page.click('[role="dialog"] button[aria-label="Choose Existing Organization"]')
      await page.click('[role="dialog"] button[aria-label="Choose Existing Contact"]')
      await page.waitForSelector('[role="dialog"] [data-field="first_name"]', { timeout: 5000 })

      await typeInto('organization_name', `${PREFIX} Created Org ${tag}`)
      await typeInto('first_name', `${PREFIX} Created ${tag}`)
      await typeInto('email', 'x@')
      await submit()
      await waitForError('not a valid Email Address')
      console.log(`        the backend said: ${await errorText()}`)
      await typeInto('email', `zz-created-deal-${tag}@example.com`)
      await submit()
      await page.waitForFunction(() => /^\/deals\/CRM-DEAL-/.test(location.pathname), { timeout: 15000 }).catch(async () => {
        throw new Error(`the deal did not open; the form says "${await errorText()}"`)
      })
      console.log(`        created and opened ${await page.evaluate(() => location.pathname)}`)
      const deals = await listView(LISTS[0], apiLike('organization', `${PREFIX} Created Org ${tag}`))
      if (deals.total_count !== 1) throw new Error(`${deals.total_count} deals on the new organization`)
    }, { expect: [{ status: 417, path: '/api/v1/deals/create-with-contact/' }] })

    await step('New Contact: Vue’s check, the backend’s refusal, then the contact opens', async () => {
      await openCreate('/contacts/view', 'New Contact')
      await submit()
      await waitForError('First Name is required')
      await typeInto('first_name', `${PREFIX} New ${tag}`)
      await typeInto('email_id', 'x@')
      await submit()
      await waitForError('not a valid Email Address')
      console.log(`        Vue's check, then the backend: ${await errorText()}`)
      await typeInto('email_id', `zz-created-contact-${tag}@example.com`)
      await submit()
      await page.waitForFunction(() => /^\/contacts\/(?!view)./.test(location.pathname), { timeout: 15000 }).catch(async () => {
        throw new Error(`the contact did not open; the form says "${await errorText()}"`)
      })
      console.log(`        created and opened ${await page.evaluate(() => decodeURIComponent(location.pathname))}`)
    }, { expect: [{ status: 417, path: '/api/v1/contacts/' }] })

    await step('New Organization: the backend’s refusal of a taken name, then the organization opens', async () => {
      await openCreate('/organizations/view', 'New Organization')
      await typeInto('organization_name', `${PREFIX} Org 0`)
      await submit()
      await waitForError('already exists')
      const said = await errorText()
      console.log(`        the backend said: ${said}`)
      if (said.includes('<')) throw new Error('the message shows its markup')
      await typeInto('organization_name', `${PREFIX} New Org ${tag}`)
      await submit()
      await page.waitForFunction(() => /^\/organizations\/(?!view)./.test(location.pathname), { timeout: 15000 }).catch(async () => {
        throw new Error(`the organization did not open; the form says "${await errorText()}"`)
      })
      console.log(`        created and opened ${await page.evaluate(() => decodeURIComponent(location.pathname))}`)
    }, { expect: [{ status: 409, path: '/api/v1/organizations/' }] })

    await step('Create Task: Backlog and Low to start, the backend’s refusal, then the list has it', async () => {
      await openCreate(`/tasks/view?${filterParam(like('title', PREFIX))}`, 'Create Task')
      const before = await total()
      const start = await page.evaluate(() => ({
        status: document.querySelector('[role="dialog"] [data-field="status"] select')?.value,
        priority: document.querySelector('[role="dialog"] [data-field="priority"] select')?.value,
      }))
      if (start.status !== 'Backlog' || start.priority !== 'Low') throw new Error(`starts as ${JSON.stringify(start)}`)
      await submit()
      await waitForError('title: This field is required.')
      console.log(`        the backend said: ${await errorText()}`)
      await typeInto('title', `${PREFIX} Created Task ${tag}`)
      await submit()
      await page.waitForFunction(() => !document.querySelector('[role="dialog"]'), { timeout: 10000 })
      await page.waitForFunction((n) => Number(document.querySelector('[data-testid="total-count"]')?.innerText) === n, { timeout: 10000 }, before + 1)
      console.log(`        ${before} -> ${before + 1} rows`)
    }, { expect: [{ status: 417, path: '/api/v1/tasks/' }] })

    await step('Create Note: the backend’s refusal, then the card; Delete removes it', async () => {
      await openCreate(`/notes/view?${filterParam(like('title', PREFIX))}`, 'Create Note')
      const before = await total()
      await submit()
      await waitForError('title: This field is required.')
      console.log(`        the backend said: ${await errorText()}`)
      const title = `${PREFIX} Created Note ${tag}`
      await typeInto('title', title)
      await submit()
      await page.waitForFunction(() => !document.querySelector('[role="dialog"]'), { timeout: 10000 })
      await page.waitForFunction((t) => [...document.querySelectorAll('[data-note-title]')].some((el) => el.innerText === t), { timeout: 10000 }, title)
      const created = await page.evaluate(
        (t) => [...document.querySelectorAll('[data-note]')].find((card) => card.querySelector('[data-note-title]').innerText === t).dataset.note,
        title,
      )
      await page.click(`[data-note="${created}"] button[aria-label="Note options"]`)
      await clickText('[role="menuitem"]', 'Delete')
      await page.waitForFunction((n) => !document.querySelector(`[data-note="${n}"]`), { timeout: 10000 }, created)
      await settled()
      if ((await total()) !== before) throw new Error(`${await total()} cards after the delete, expected ${before}`)
      console.log(`        made ${created}, then deleted it from its card`)
    }, { expect: [{ status: 417, path: '/api/v1/notes/' }] })

    await step('Create Call Log: the backend’s refusal, the type decides Caller or Receiver, then the list has it', async () => {
      await openCreate(`/call-logs/view?${filterParam(like('from', CALL_PREFIX))}`, 'Create Call Log')
      const before = await total()
      await submit()
      await waitForError('This field is required.')
      console.log(`        the backend said: ${await errorText()}`)
      const has = (fieldname) => page.$(`[role="dialog"] [data-field="${fieldname}"]`).then(Boolean)
      if ((await has('caller')) || (await has('receiver'))) throw new Error('Caller or Receiver shows before a type is chosen')
      await page.select(field('type', 'select'), 'Incoming')
      await page.waitForSelector('[role="dialog"] [data-field="receiver"]', { timeout: 5000 })
      if (await has('caller')) throw new Error('Caller shows on an incoming call')
      await typeInto('from', `${CALL_PREFIX}9${tag.length}1`)
      await typeInto('to', `${CALL_PREFIX}9${tag.length}2`)
      await page.select(field('status', 'select'), 'Completed')
      await submit()
      await page.waitForFunction(() => !document.querySelector('[role="dialog"]'), { timeout: 10000 }).catch(async () => {
        throw new Error(`the call log was not made; the form says "${await errorText()}"`)
      })
      await page.waitForFunction((n) => Number(document.querySelector('[data-testid="total-count"]')?.innerText) === n, { timeout: 10000 }, before + 1)
      console.log(`        ${before} -> ${before + 1} rows`)
    }, { expect: [{ status: 417, path: '/api/v1/call-logs/' }] })
  } finally {
    // ---------------------------------------------------------------- clean up
    await step('put the user’s views back', async () => {
      if (!viewsBefore) return
      const request = async (method, route, body) => apiAsUser(method, route, body)
      const done = await restoreViews(request, user.username, viewsBefore)
      console.log(`        ${done.length ? done.join('; ') : 'nothing to put back'}`)
    })
    await step('remove the lists-pages test records (API, Administrator)', async () => {
      const cleaner = api ?? (await apiSession(BASE, admin))
      try {
        const removed = await removeTestRecords(cleaner)
        const left = Object.entries(await countTestRecords(cleaner)).filter(([, count]) => count)
        console.log(`        removed ${Object.entries(removed).map(([kind, n]) => `${n} ${kind}`).join(', ')}`)
        if (left.length) throw new Error(`left: ${left.map(([kind, n]) => `${n} ${kind}`).join(', ')}`)
        forget()
      } finally {
        await cleaner.close()
      }
    })
  }
}
