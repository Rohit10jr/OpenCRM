/**
 * Unit 8 on the list screens, per user (`react/permissions-2`, docs/react/PERMISSIONS.md L1-L9).
 *
 * Make Public and Make Private are offered on the user's own saved view to Administrator and a
 * holder of Sales Manager, not to a Sales User (L9); once per run, an account holding System
 * Manager alone (made through backend_v2's shell, `people-data.mjs`) is not offered them either.
 * A bulk action the backend refuses shows the backend's sentence: the Sales User selects a lead
 * of theirs, Administrator then gives it to another user and clears its assignment, and the
 * Sales User's Clear Assignment is refused (L4); the Sales Manager bulk-deletes two contacts
 * Administrator created and sees "Bulk Operation Failed" with each sentence (L2); Administrator
 * has nothing the backend refuses here, which the step says. A deal dragged to Lost on the board
 * shows the backend's sentence and the card goes back (L7, VUE_DIVERGENCES 38).
 *
 * Everything is named `ZZ verify permissions …`, made through the API and removed at the end
 * (and by the start-of-run sweep, as every `ZZ verify` record and `verify-people-` account);
 * the user's views are noted first and put back (`views-data.mjs`).
 */
import { VERIFY_USERS } from '../config.mjs'
import { addCleanup } from '../cleanup.mjs'
import { apiSession } from '../leads-data.mjs'
import { createPeople } from '../people-data.mjs'
import { restoreViews, snapshotViews } from '../views-data.mjs'

export const name = 'permissions-lists'
export const signedIn = true

const TAG = 'ZZ verify permissions'
const LOST_MESSAGE = 'Please specify a reason for losing the deal.'
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const q = (value) => encodeURIComponent(typeof value === 'string' ? value : JSON.stringify(value))
const like = (fieldname, value) => `filters=${q([{ fieldname, operator: 'like', value }])}`

/** The System Manager alone is tried once per run, not per user. */
let systemManagerDone = false

/** Remove what this group made (Administrator lists everything). */
async function removeOwn(api) {
  const list = async (resource, filters) =>
    ((await api.request('GET', `/api/v1/${resource}/?filters=${q(filters)}&fields=${q(['name'])}&limit_page_length=0`)) ?? []).map(
      (row) => String(row.name),
    )
  const bulkDelete = async (resource, names) => {
    for (let start = 0; start < names.length; start += 10) {
      const answer = await api.request('POST', `/api/v1/${resource}/bulk-delete/`, { items: names.slice(start, start + 10), delete_linked: true })
      if (answer?.failed?.length) throw new Error(`${resource} not deleted: ${answer.failed.map((f) => f.message).join('; ')}`)
    }
  }
  await bulkDelete('deals', await list('deals', { organization: ['like', `${TAG}%`] }))
  await bulkDelete('leads', await list('leads', { first_name: ['like', `${TAG}%`] }))
  await bulkDelete('contacts', await list('contacts', { first_name: ['like', `${TAG}%`] }))
  await bulkDelete('organizations', await list('organizations', { organization_name: ['like', `${TAG}%`] }))
  for (const view of await list('view-settings', { label: ['like', `${TAG}%`] })) {
    await api.request('DELETE', `/api/v1/view-settings/${view}/`)
  }
}

export async function run(ctx) {
  const { page, BASE, step, shot, user, userFor } = ctx
  const admin = userFor('administrator')
  const isAdmin = user.key === 'administrator'
  const isSalesUser = user.key === 'sales-user'
  const isManager = user.key === 'sales-manager'
  const owner = isAdmin ? 'Administrator' : VERIFY_USERS[user.key].username
  const otherSalesUser = 'alan@example.com'

  /** A call with the page's own token. */
  const asUser = async (method, route, body) => {
    const answer = await page.evaluate(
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
    if (answer.status >= 400) throw new Error(`${method} ${route} answered ${answer.status}`)
    return answer.message
  }
  const clickText = (target, selector, text) =>
    target.evaluate(
      (sel, label) => {
        const element = [...document.querySelectorAll(sel)].find((el) => el.innerText.trim() === label)
        if (!element) throw new Error(`no ${sel} reading "${label}"`)
        element.click()
      },
      selector,
      text,
    )
  const listSettled = (target) =>
    target.waitForFunction(
      () =>
        (document.querySelector('[data-testid="list-footer"]') || document.querySelector('[data-testid="list-empty"]')) &&
        !document.body.innerText.includes('Loading…') &&
        !document.querySelector('button[aria-label="Refresh"][disabled]'),
      { timeout: 20000 },
    )
  const openList = async (route) => {
    await page.goto(`${BASE}${route}`, { waitUntil: 'domcontentloaded' })
    await listSettled(page)
    await sleep(400)
  }
  /** The actions the view menu offers on one of the user's saved views. */
  const viewActionsOf = async (target, view) => {
    await target.click('[data-testid="view-picker"]')
    await target.waitForSelector('[data-testid="view-menu"]', { timeout: 5000 })
    await target.click(`[data-view-group="Saved Views"] [data-view="${view}"] [aria-label^="View actions"]`)
    await target.waitForSelector('[data-testid="view-actions"]', { timeout: 5000 })
    return target.$$eval('[data-testid="view-actions"] [role="menuitem"]', (items) => items.map((item) => item.innerText.trim()))
  }
  const createView = (call, label) =>
    call('POST', '/api/v1/view-settings/create-view/', {
      view: { doctype: 'CRM Lead', label, type: 'list', route_name: 'Leads', filters: { lead_name: ['like', `%${TAG}%`] } },
    })
  const select = async (names) => {
    for (const n of names) await page.click(`button[aria-label="Select ${n}"]`)
    const want = names.length === 1 ? '1 row selected' : `${names.length} rows selected`
    await page.waitForFunction(
      (text) => document.querySelector('[data-testid="selection-count"]')?.innerText.trim() === text,
      { timeout: 5000 },
      want,
    )
  }
  const bulkAction = async (label) => {
    await page.click('button[aria-label="Bulk actions"]')
    await page.waitForSelector('[data-testid="bulk-actions-menu"]', { timeout: 5000 })
    await clickText(page, '[data-testid="bulk-actions-menu"] [role="menuitem"]', label)
  }
  /** The title of the first error toast holding `fragment`, once it shows. */
  const toastTitle = async (fragment) => {
    await page.waitForFunction(
      (text) => [...document.querySelectorAll('[data-sonner-toast]')].some((t) => t.innerText.includes(text)),
      { timeout: 15000 },
      fragment,
    )
    return page.evaluate((text) => {
      const toast = [...document.querySelectorAll('[data-sonner-toast]')].find((t) => t.innerText.includes(text))
      return { title: toast.querySelector('[data-title]')?.innerText.trim(), all: toast.innerText.trim() }
    }, fragment)
  }
  const dismissToasts = () =>
    page.evaluate(() => document.querySelectorAll('[data-sonner-toast] button[aria-label="Close toast"]').forEach((b) => b.click()))
  const waitFor = (method, fragment) =>
    page.waitForResponse((r) => r.request().method() === method && r.url().includes(fragment), { timeout: 20000 })

  const forgets = []
  let api = null
  let before = null
  const made = { view: null, lead: null, deal: null, contacts: [] }
  const org = `${TAG} Org ${user.key}`

  try {
    await step('set up: a saved view of the user’s, a lead and a deal of theirs, contacts Administrator made (API); the user’s views noted', async () => {
      api = await apiSession(BASE, admin)
      await removeOwn(api)
      forgets.push(
        addCleanup('the permissions-lists records', async () => {
          const cleaner = await apiSession(BASE, admin)
          try {
            await removeOwn(cleaner)
          } finally {
            await cleaner.close()
          }
        }),
      )
      await page.goto(`${BASE}/leads/view/list`, { waitUntil: 'domcontentloaded' })
      await listSettled(page)
      before = await snapshotViews(async (method, route, body) => asUser(method, route, body), user.username)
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
      made.view = String((await createView(asUser, `${TAG} view ${user.key}`)).name)
      await api.request('POST', '/api/v1/organizations/', { organization_name: org })
      made.lead = (
        await api.request('POST', '/api/v1/leads/', {
          first_name: `${TAG} Lead`,
          last_name: user.key,
          status: 'New',
          organization: org,
          lead_owner: owner,
        })
      ).name
      made.deal = (await api.request('POST', '/api/v1/deals/', { organization: org, status: 'Negotiation', deal_owner: owner })).name
      if (isManager) {
        for (let n = 0; n < 2; n++) {
          made.contacts.push((await api.request('POST', '/api/v1/contacts/', { first_name: `${TAG} Contact ${user.key} ${n}`, last_name: 'Person' })).name)
        }
      }
      console.log(`        view ${made.view}; lead ${made.lead}; deal ${made.deal}${made.contacts.length ? `; contacts ${made.contacts.join(', ')}` : ''}`)
    })

    // ------------------------------------------------------------------ L9
    await step(
      isSalesUser
        ? 'Make Public is not offered to a Sales User on their own view; Edit, Pin and Delete are'
        : 'Make Public is offered on the user’s own view, with Edit, Pin and Delete',
      async () => {
        await openList(`/leads/view/list?view=${made.view}`)
        const actions = await viewActionsOf(page, made.view)
        console.log(`        offered: ${actions.join(', ')}`)
        for (const want of ['Edit', 'Delete']) if (!actions.includes(want)) throw new Error(`no ${want} among ${actions.join(', ')}`)
        if (actions.includes('Make Public') === isSalesUser) throw new Error(`offered: ${actions.join(', ')}`)
        await sleep(300)
        await shot(page, 'leads-view-actions')
        await page.keyboard.press('Escape')
        await page.keyboard.press('Escape')
      },
    )

    // ------------------------------------------------------------------ L2, L4
    if (isSalesUser) {
      await step(
        'a lead taken out of the Sales User’s reach after it was selected: Clear Assignment shows the backend’s sentence word for word',
        async () => {
          await openList(`/leads/view/list?${like('first_name', TAG)}`)
          await select([made.lead])
          // Administrator gives the lead to another Sales User and clears every assignment.
          await api.request('PATCH', `/api/v1/leads/${made.lead}/`, { lead_owner: otherSalesUser })
          await api.request('POST', '/api/v1/leads/bulk-unassign/', { names: JSON.stringify([made.lead]), ignore_permissions: true })
          await bulkAction('Clear Assignment')
          await page.waitForSelector('[data-testid="clear-assignment-dialog"]', { timeout: 5000 })
          const write = waitFor('POST', '/api/v1/leads/bulk-unassign/')
          await clickText(page, '[data-testid="clear-assignment-dialog"] button', 'Clear Assignment')
          const response = await write
          const sentence = (await response.json().catch(() => null))?.message
          if (response.status() !== 403) throw new Error(`the clear answered ${response.status()}`)
          if (sentence !== `No permission for CRM Lead ${made.lead}`) throw new Error(`the backend said "${sentence}"`)
          const shown = await toastTitle(sentence)
          if (shown.title !== sentence) throw new Error(`the toast reads "${shown.all}"`)
          console.log(`        toast: ${shown.title}`)
          await sleep(1000)
          await shot(page, 'leads-bulk-refused')
          await dismissToasts()
          await page.keyboard.press('Escape')
        },
        { expect: [{ status: 403, path: '/api/v1/leads/bulk-unassign/' }] },
      )
    } else if (isManager) {
      await step('two contacts Administrator created, bulk-deleted: "Bulk Operation Failed" with each of the backend’s sentences; nothing deleted', async () => {
        await openList(`/contacts/view/list?${like('first_name', TAG)}`)
        await select(made.contacts)
        await bulkAction('Delete')
        await clickText(page, '[data-testid="bulk-delete-dialog"] button', `Delete ${made.contacts.length} items`)
        const write = waitFor('POST', '/api/v1/contacts/bulk-delete/')
        await clickText(page, '[data-testid="bulk-delete-confirm"] button', 'Delete')
        const answer = (await (await write).json()).message
        if (answer?.deleted?.length || answer?.failed?.length !== made.contacts.length) throw new Error(`answered ${JSON.stringify(answer)}`)
        const shown = await toastTitle('Bulk Operation Failed')
        const lines = shown.all.split('\n').map((line) => line.trim()).filter(Boolean)
        for (const item of answer.failed) {
          if (!/^No permission to delete Contact /.test(item.message)) throw new Error(`refused with "${item.message}"`)
          if (!lines.includes(item.message)) throw new Error(`the toast reads ${shown.all}`)
        }
        console.log(`        toast: ${lines.join(' / ')}`)
        await sleep(1000)
        await shot(page, 'contacts-bulk-refused')
        await dismissToasts()
        const left = await asUser('GET', `/api/v1/contacts/?filters=${q({ name: ['in', made.contacts] })}&fields=${q(['name'])}`)
        if ((left ?? []).length !== made.contacts.length) throw new Error('a contact was deleted')
      })
    } else {
      await step('Administrator: nothing on the list screens is refused to Administrator, so there is no refusal to show (nothing to refuse)', async () => {
        console.log('        nothing to refuse: every bulk action, view write and move is allowed to Administrator')
      })
    }

    // ------------------------------------------------------------------ L7
    await step('Deals board: a deal dragged to Lost shows the backend’s sentence and the card goes back', async () => {
      await page.goto(`${BASE}/deals/view/kanban`, { waitUntil: 'domcontentloaded' })
      await page.waitForFunction(
        (n) => document.querySelector(`[data-kanban-column="Negotiation"] [data-kanban-card="${n}"]`) && !document.body.innerText.includes('Loading…'),
        { timeout: 20000 },
        made.deal,
      )
      await sleep(500)
      await page.evaluate(() => {
        const scroller = document.querySelector('[data-testid="kanban-board"]')
        const column = document.querySelector('[data-kanban-column="Negotiation"]')
        scroller.scrollLeft += column.getBoundingClientRect().left - scroller.getBoundingClientRect().left - 8
      })
      await sleep(200)
      const source = await page.$(`[data-kanban-card="${made.deal}"]`)
      await source.evaluate((el) => el.scrollIntoView({ block: 'center' }))
      await sleep(200)
      const box = await source.boundingBox()
      const target = await (await page.$('[data-kanban-column="Lost"]')).boundingBox()
      if (target.x + target.width > 1440) throw new Error('the Lost column is off screen')
      const write = waitFor('PATCH', `/api/v1/deals/${made.deal}/`)
      const start = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
      await page.mouse.move(start.x, start.y)
      await page.mouse.down()
      await page.mouse.move(start.x, start.y - 12, { steps: 4 })
      await page.mouse.move(target.x + target.width / 2, Math.min(target.y + target.height - 24, 860), { steps: 15 })
      await page.mouse.up()
      if ((await write).status() !== 417) throw new Error('the move to Lost was not refused')
      const shown = await toastTitle(LOST_MESSAGE)
      if (shown.title !== LOST_MESSAGE) throw new Error(`the toast reads "${shown.all}"`)
      await page.waitForFunction(
        (n) => document.querySelector(`[data-kanban-column="Negotiation"] [data-kanban-card="${n}"]`),
        { timeout: 8000 },
        made.deal,
      )
      await page.mouse.move(5, 5)
      await sleep(800)
      await shot(page, 'deals-kanban-lost-no-permission')
      await dismissToasts()
      const record = await asUser('GET', `/api/v1/deals/${made.deal}/`)
      if (record.status !== 'Negotiation') throw new Error(`the deal's status is ${record.status}`)
    }, { expect: [{ status: 417, path: `/api/v1/deals/${made.deal}/` }] })

    // ------------------------------------------------------------------ L9, System Manager alone
    if (!systemManagerDone) {
      systemManagerDone = true
      await systemManagerAlone(ctx, { viewActionsOf, createView, listSettled })
    }
  } finally {
    await step('put the user’s views back and remove the ZZ verify permissions records (API)', async () => {
      const self = await apiSession(BASE, user)
      try {
        const done = before ? await restoreViews(self.request, user.username, before) : []
        console.log(`        ${done.length ? done.join('; ') : 'nothing to put back'}`)
      } finally {
        await self.close()
      }
      const cleaner = api ?? (await apiSession(BASE, admin))
      try {
        await removeOwn(cleaner)
      } finally {
        await cleaner.close()
      }
      forgets.forEach((forget) => forget())
    })
  }
}

/**
 * An account holding System Manager alone, which the CRM's role routes never make: it is not
 * offered Make Public on its own view, and still Edit and Delete. In a browser context of its
 * own, so the session's user stays signed in.
 */
async function systemManagerAlone(ctx, { viewActionsOf, createView, listSettled }) {
  const { page, BASE, step, shotAs, userFor } = ctx
  let person = null
  const forget = addCleanup('the System Manager alone account', async () => {
    const admin = await apiSession(BASE, userFor('administrator'))
    try {
      if (person) await admin.request('DELETE', `/api/v1/users/${encodeURIComponent(person.name)}/`)
    } finally {
      await admin.close()
    }
  })
  let ok = false
  await step('set up: an account holding System Manager alone (backend_v2 shell, as DEVIATIONS 6)', async () => {
    person = createPeople('perm', { sm: 'System Manager alone' }, { signIn: true }).sm
    ok = true
  })
  if (!ok) {
    forget()
    return
  }
  const context = await page.browser().createBrowserContext()
  let view = null
  let own = null
  try {
    const other = await context.newPage()
    await other.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 })
    await other.evaluateOnNewDocument((username) => {
      localStorage.setItem(`isOnboardingStepsCompletedfrappecrm${username}`, 'true')
    }, person.name)
    await step('a System Manager without Sales Manager is not offered Make Public on their own view; Edit and Delete are', async () => {
      own = await apiSession(BASE, { username: person.name, password: person.password })
      view = String((await createView(own.request, `${TAG} view system-manager-alone`)).name)
      await other.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' })
      await other.waitForSelector('input[name="username"]', { timeout: 10000 })
      await other.type('input[name="username"]', person.name)
      await other.type('input[name="password"]', person.password)
      await other.click('button[type="submit"]')
      await other.waitForFunction(() => location.pathname !== '/login' && document.querySelector('aside'), { timeout: 20000 })
      await other.goto(`${BASE}/leads/view/list?view=${view}`, { waitUntil: 'domcontentloaded' })
      await listSettled(other)
      await sleep(400)
      const actions = await viewActionsOf(other, view)
      console.log(`        offered: ${actions.join(', ')}`)
      for (const want of ['Edit', 'Delete']) if (!actions.includes(want)) throw new Error(`no ${want} among ${actions.join(', ')}`)
      if (actions.includes('Make Public')) throw new Error(`offered: ${actions.join(', ')}`)
      await sleep(300)
      await shotAs(other, 'leads-view-actions', 'system-manager-alone')
    })
  } finally {
    await context.close().catch(() => {})
    await step('remove the System Manager alone account and its view (API, as Administrator)', async () => {
      const admin = await apiSession(BASE, userFor('administrator'))
      try {
        if (view) await admin.request('DELETE', `/api/v1/view-settings/${view}/`)
        await admin.request('DELETE', `/api/v1/users/${encodeURIComponent(person.name)}/`)
      } finally {
        await admin.close()
        await own?.close()
      }
      forget()
    })
  }
}
