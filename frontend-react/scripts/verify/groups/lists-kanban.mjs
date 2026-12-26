/**
 * Kanban on backend_v2, per user (`react/lists-4`), on Leads and Deals.
 *
 * The board shows the status columns with the cards the API answers the user, and a record
 * another user owns only where the user may see it (a Sales User sees their own; a Sales
 * Manager and Administrator every one). A card dragged to another column with the mouse is
 * there after a reload and the record's status changed; two cards reordered in a column keep
 * their order after a reload (the order is stored on the user's standard kanban view, as Vue
 * stores it); Kanban Settings changes the title field and adds a card field, the cards show
 * them after a reload, and the settings are put back through the same dialog; a card opens
 * its record. On Leads, Deals and Tasks the view picker switches a list to the board and back
 * (and on Leads a group-by to the board and back) with no page error: the board and the list
 * draw from their own answers. On a saved kanban view a reorder waits for Save Changes, which writes it. A deal
 * moved to Lost is refused by the server for want of a lost reason: Vue's board opens no lost
 * reason dialog, and React shows the server's message and puts the card back.
 *
 * Leads, an organization and deals are made through the API as Administrator and removed at
 * the end. The user's views are noted first and put back at the end (`views-data.mjs`).
 */
import { VERIFY_USERS } from '../config.mjs'
import { addCleanup } from '../cleanup.mjs'
import { LEAD_PREFIX, apiSession, removeTestLeads } from '../leads-data.mjs'
import { removeTestRecords } from '../pages-data.mjs'
import { VIEW_PREFIX, clearStandardFilters, restoreViews, snapshotViews } from '../views-data.mjs'

export const name = 'lists-kanban'
export const signedIn = true

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const q = (value) => encodeURIComponent(typeof value === 'string' ? value : JSON.stringify(value))
const ORG = `${LEAD_PREFIX} Kanban Org`
const LOST_MESSAGE = 'Please specify a reason for losing the deal.'

export async function run(ctx) {
  const { page, BASE, step, shot, user, userFor } = ctx
  const admin = userFor('administrator')
  const isSalesUser = user.key === 'sales-user'
  const owner = user.key === 'administrator' ? 'Administrator' : VERIFY_USERS[user.key].username

  /** A call with the page's own token: what this user's API answers. */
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

  /** The board has drawn and nothing is loading. */
  const settled = async () => {
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="kanban-board"]') &&
        !document.body.innerText.includes('Loading…') &&
        !document.querySelector('button[aria-label="Refresh"][disabled]'),
      { timeout: 20000 },
    )
    await sleep(500)
  }
  const open = async (path) => {
    await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' })
    await settled()
  }
  const reload = async () => {
    await page.reload({ waitUntil: 'domcontentloaded' })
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
  const pickField = async (fieldname) => {
    const option = `[data-field-picker] [data-value="${fieldname}"]`
    await page.waitForSelector(option, { timeout: 5000 })
    await page.click(option)
  }

  /** The drawn columns, in order, each with its cards' names. */
  const board = () =>
    page.$$eval('[data-kanban-column]', (columns) =>
      columns.map((column) => ({
        name: column.dataset.kanbanColumn,
        cards: [...column.querySelectorAll('[data-kanban-card]')].map((card) => card.dataset.kanbanCard),
        loadMore: [...column.querySelectorAll('button')].some((b) => b.innerText.trim() === 'Load More'),
      })),
    )
  const cardsOf = async (column) => (await board()).find((c) => c.name === column)?.cards ?? []
  const columnOf = async (card) => (await board()).find((c) => c.cards.includes(card))?.name

  /** Scroll the board so a column is at its left edge. */
  const scrollTo = async (column) => {
    await page.evaluate((name) => {
      const scroller = document.querySelector('[data-testid="kanban-board"]')
      const element = document.querySelector(`[data-kanban-column="${name}"]`)
      scroller.scrollLeft += element.getBoundingClientRect().left - scroller.getBoundingClientRect().left - 8
    }, column)
    await sleep(200)
  }

  /**
   * Drag a card with the mouse, as a user does: press on it, move, release over the target —
   * before another card, or at the end of a column.
   */
  const dragCard = async (card, { column, before }) => {
    const from = await columnOf(card)
    await scrollTo(from)
    const source = await page.$(`[data-kanban-card="${card}"]`)
    // A column's lower cards can be below the window.
    await source.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await sleep(200)
    const box = await source.boundingBox()
    let point
    if (before) {
      const target = await (await page.$(`[data-kanban-card="${before}"]`)).boundingBox()
      point = { x: target.x + target.width / 2, y: target.y + 4 }
    } else {
      const target = await (await page.$(`[data-kanban-column="${column}"]`)).boundingBox()
      if (target.x + target.width > 1440) throw new Error(`column ${column} is off screen`)
      // Low in the column, inside the window: where in another column does not matter.
      point = { x: target.x + target.width / 2, y: Math.min(target.y + target.height - 24, 860) }
    }
    const start = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    await page.mouse.move(start.x, start.y)
    await page.mouse.down()
    await page.mouse.move(start.x, start.y - 12, { steps: 4 })
    await page.mouse.move(point.x, point.y, { steps: 15 })
    await page.mouse.up()
  }
  const waitFor = (method, fragment) =>
    page.waitForResponse((r) => r.request().method() === method && r.url().includes(fragment), { timeout: 15000 })

  /** The board as the API answers it to this user. */
  const apiBoard = async (resource, extra = {}) => {
    const answer = await asUser(
      'GET',
      `/api/v1/${resource}/list-view/?view=${q({ view_type: 'kanban', custom_view_name: '', group_by_field: 'owner' })}` +
        `&column_field=status&order_by=${q('modified desc')}&filters=${q({})}&page_length=20&page_length_count=20` +
        Object.entries(extra).map(([key, value]) => `&${key}=${q(value)}`).join(''),
    )
    return answer.data
      .filter((group) => !group.column.delete)
      .map((group) => ({
        name: group.column.name,
        cards: group.data.map((row) => row.name),
        loadMore: group.column.count < group.column.all_count,
      }))
  }

  /** The board on screen is the API's, and holds the other owner's record only where it may. */
  const boardMatchesApi = async (resource, extra, othersRecord) => {
    const want = await apiBoard(resource, extra)
    const got = await board()
    if (JSON.stringify(got) !== JSON.stringify(want)) {
      throw new Error(`the board ${JSON.stringify(got)}; the API ${JSON.stringify(want)}`)
    }
    const seen = got.some((column) => column.cards.includes(othersRecord))
    if (seen === isSalesUser) throw new Error(`${othersRecord}, another user's, is ${seen ? '' : 'not '}on the board`)
    console.log(`        ${got.map((c) => `${c.name} ${c.cards.length}`).join(', ')}`)
  }

  /** Kanban Settings: a new title field and an added card field, applied. */
  const changeSettings = async ({ title, add, remove }) => {
    await clickText('button', 'Kanban settings')
    await page.waitForSelector('[data-testid="kanban-settings"]', { timeout: 5000 })
    if (title) {
      await page.click('[data-testid="kanban-title-field"]')
      await pickField(title)
    }
    if (add) {
      await page.click('[data-testid="kanban-add-field"]')
      await pickField(add)
    }
    if (remove) await page.click(`[data-card-field="${remove}"] button`)
    return async () => {
      const write = waitFor('POST', '/view-settings/')
      await clickText('[role="dialog"] button', 'Apply')
      if ((await write).status() >= 400) throw new Error('the settings write was refused')
      await settled()
    }
  }
  const titlesOf = (cards) =>
    page.evaluate(
      (names) => names.map((n) => document.querySelector(`[data-kanban-card="${n}"] [data-kanban-title]`)?.innerText.trim()),
      cards,
    )
  const fieldOf = (card, field) =>
    page.evaluate(
      (n, f) => document.querySelector(`[data-kanban-card="${n}"] [data-kanban-field="${f}"]`)?.innerText.trim() ?? null,
      card,
      field,
    )

  // ------------------------------------------------------------------ data
  let api = null
  let before = null
  const forgets = []
  const leads = {}
  const deals = {}
  await step('set up ZZ verify leads and deals (API, Administrator); note the user’s views; their standard views start unfiltered', async () => {
    api = await apiSession(BASE, admin)
    await removeTestLeads(api)
    await removeTestRecords(api)
    forgets.push(
      addCleanup('the lists-kanban test records', async () => {
        const cleaner = await apiSession(BASE, admin)
        try {
          await removeTestLeads(cleaner)
          await removeTestRecords(cleaner)
        } finally {
          await cleaner.close()
        }
      }),
    )
    const lead = async (key, status, leadOwner) => {
      leads[key] = (
        await api.request('POST', '/api/v1/leads/', {
          first_name: `${LEAD_PREFIX} Kanban ${key}`,
          last_name: user.key,
          email: `zz-verify-kanban-${key}@example.com`,
          organization: ORG,
          status,
          no_of_employees: '11-50',
          lead_owner: leadOwner,
        })
      ).name
    }
    // Made oldest first: the board shows the newest first.
    await lead('c', 'New', owner)
    await lead('b', 'New', owner)
    await lead('a', 'New', owner)
    await lead('other', 'New', isSalesUser ? 'Administrator' : VERIFY_USERS['sales-user'].username)
    await api.request('POST', '/api/v1/organizations/', { organization_name: ORG })
    const deal = async (key, status, dealOwner) => {
      deals[key] = (
        await api.request('POST', '/api/v1/deals/', {
          organization: ORG,
          status,
          deal_owner: dealOwner,
          no_of_employees: '11-50',
          email: `zz-verify-kanban-deal-${key}@example.com`,
        })
      ).name
    }
    await deal('c', 'Qualification', owner)
    await deal('b', 'Qualification', owner)
    await deal('a', 'Qualification', owner)
    await deal('lost', 'Negotiation', owner)
    await deal('other', 'Qualification', isSalesUser ? 'Administrator' : VERIFY_USERS['sales-user'].username)
    // A task, so the Tasks list and board have something to draw when switched between.
    await api.request('POST', '/api/v1/tasks/', { title: `${LEAD_PREFIX} Kanban task ${user.key}`, status: 'Todo', priority: 'Low' })
    await open('/leads/view/kanban')
    before = await snapshotViews((method, route, body) => asUser(method, route, body), user.username)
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
    const cleared = await clearStandardFilters((method, route, body) => asUser(method, route, body), user.username, ['CRM Lead', 'CRM Deal', 'CRM Task'])
    console.log(`        leads ${Object.values(leads).join(', ')}; deals ${Object.values(deals).join(', ')}; filters cleared on the standard views of ${cleared.length ? cleared.join(', ') : 'none (none had any)'}`)
  })

  try {
    // ---------------------------------------------------------------- leads
    await step('Leads: the board shows the status columns with the cards the API answers', async () => {
      await open('/leads/view/kanban')
      await boardMatchesApi('leads', { default_filters: { converted: 0 } }, leads.other)
      const [title] = await titlesOf([leads.a])
      if (!title?.endsWith(`${LEAD_PREFIX} Kanban a ${user.key}`)) throw new Error(`the card's title reads ${title}`)
      await shot(page, 'leads-kanban')
    })

    await step('Leads: a card dragged to another column is there after a reload, and the lead’s status changed', async () => {
      await open('/leads/view/kanban')
      const write = waitFor('PATCH', `/api/v1/leads/${leads.c}/`)
      await dragCard(leads.c, { column: 'Contacted' })
      if ((await write).status() !== 200) throw new Error('the move was refused')
      await reload()
      if ((await columnOf(leads.c)) !== 'Contacted') throw new Error(`the card is in ${await columnOf(leads.c)}`)
      const record = await asUser('GET', `/api/v1/leads/${leads.c}/`)
      if (record.status !== 'Contacted') throw new Error(`the lead's status is ${record.status}`)
      await shot(page, 'leads-kanban-after-drag')
    })

    await step('Leads: two cards reordered in a column keep their order after a reload', async () => {
      const ours = (await cardsOf('New')).filter((n) => n === leads.a || n === leads.b)
      if (ours.join() !== [leads.a, leads.b].join()) throw new Error(`New starts ${ours.join(', ')}`)
      const write = waitFor('POST', '/view-settings/standard-view/')
      await dragCard(leads.b, { before: leads.a })
      if ((await write).status() !== 200) throw new Error('the order was not written')
      await reload()
      const after = (await cardsOf('New')).filter((n) => n === leads.a || n === leads.b)
      if (after.join() !== [leads.b, leads.a].join()) throw new Error(`after a reload New holds ${after.join(', ')}`)
      const standard = (await asUser('GET', `/api/v1/views/?doctype=${q('CRM Lead')}`)).find(
        (view) => view.user_id === user.username && view.is_standard && view.type === 'kanban',
      )
      const stored = JSON.parse(standard.kanban_columns).find((column) => column.name === 'New')
      if (stored.order.indexOf(leads.b) > stored.order.indexOf(leads.a)) throw new Error(`stored order ${stored.order.join(', ')}`)
    })

    await step('Leads: Kanban Settings changes the title field and adds a card field; cards show them after a reload', async () => {
      const apply = await changeSettings({ title: 'first_name', add: 'no_of_employees' })
      await shot(page, 'leads-kanban-settings')
      await apply()
      await reload()
      const [title] = await titlesOf([leads.a])
      if (title !== `${LEAD_PREFIX} Kanban a`) throw new Error(`the title reads ${title}`)
      if ((await fieldOf(leads.a, 'no_of_employees')) !== '11-50') throw new Error('the card has no No. of Employees')
      const restore = await changeSettings({ title: 'lead_name', remove: 'no_of_employees' })
      await restore()
      await reload()
      const [back] = await titlesOf([leads.a])
      if (!back?.endsWith(`${LEAD_PREFIX} Kanban a ${user.key}`)) throw new Error(`the title reads ${back} after restoring`)
      if ((await fieldOf(leads.a, 'no_of_employees')) !== null) throw new Error('the card still has No. of Employees')
    })

    await step('Leads: on a saved kanban view a reorder waits for Save Changes, which writes it', async () => {
      const view = await asUser('POST', '/api/v1/view-settings/create-view/', {
        view: {
          label: `${VIEW_PREFIX} kanban ${user.key}`,
          type: 'kanban',
          doctype: 'CRM Lead',
          route_name: 'Leads',
          column_field: 'status',
        },
      })
      await open(`/leads/view/kanban?view=${view.name}`)
      const order = (await cardsOf('New')).filter((n) => n === leads.a || n === leads.b)
      const writes = []
      const onResponse = (r) => r.request().method() !== 'GET' && r.url().includes('/view-settings/') && writes.push(r.url())
      page.on('response', onResponse)
      try {
        await dragCard(order[1], { before: order[0] })
        await page.waitForSelector('[data-testid="view-changed"]', { timeout: 8000 })
        await sleep(500)
        if (writes.length) throw new Error(`the reorder wrote at once: ${writes.join(', ')}`)
      } finally {
        page.off('response', onResponse)
      }
      await clickText('[data-testid="view-changed"] button', 'Save Changes')
      await page.waitForSelector('[data-testid="view-modal"]', { timeout: 5000 })
      const write = waitFor('POST', '/view-settings/update-view/')
      await clickText('[data-testid="view-modal"] button', 'Save Changes')
      if ((await write).status() !== 200) throw new Error('Save Changes was refused')
      await page.waitForFunction(() => !document.querySelector('[data-testid="view-changed"]'), { timeout: 8000 })
      await reload()
      const after = (await cardsOf('New')).filter((n) => n === leads.a || n === leads.b)
      if (after.join() !== [order[1], order[0]].join()) throw new Error(`after a reload New holds ${after.join(', ')}`)
    })

    await step('Leads: a card opens its lead', async () => {
      await open('/leads/view/kanban')
      await page.click(`[data-kanban-card="${leads.a}"] [data-kanban-title]`)
      await page.waitForFunction((n) => location.pathname === `/leads/${n}`, { timeout: 8000 }, leads.a)
    })

    // ---------------------------------------------------------------- deals
    await step('Deals: the board shows the status columns with the cards the API answers', async () => {
      await open('/deals/view/kanban')
      await boardMatchesApi('deals', {}, deals.other)
      await shot(page, 'deals-kanban')
    })

    await step('Deals: a card dragged to another column is there after a reload, and the deal’s status changed', async () => {
      const write = waitFor('PATCH', `/api/v1/deals/${deals.b}/`)
      await dragCard(deals.b, { column: 'Demo/Making' })
      if ((await write).status() !== 200) throw new Error('the move was refused')
      await reload()
      if ((await columnOf(deals.b)) !== 'Demo/Making') throw new Error(`the card is in ${await columnOf(deals.b)}`)
      const record = await asUser('GET', `/api/v1/deals/${deals.b}/`)
      if (record.status !== 'Demo/Making') throw new Error(`the deal's status is ${record.status}`)
    })

    await step(
      'Deals: a deal moved to Lost is refused for want of a lost reason; the message shows and the card goes back',
      async () => {
        const write = waitFor('PATCH', `/api/v1/deals/${deals.lost}/`)
        await dragCard(deals.lost, { column: 'Lost' })
        if ((await write).status() !== 417) throw new Error('the move to Lost was not refused')
        await page.waitForFunction(
          (text) => [...document.querySelectorAll('[data-sonner-toast]')].some((el) => el.innerText.includes(text)),
          { timeout: 8000 },
          LOST_MESSAGE,
        )
        if (await page.$('[role="dialog"]')) throw new Error('a dialog opened; Vue’s board opens none')
        await page.waitForFunction(
          (n) => document.querySelector(`[data-kanban-column="Negotiation"] [data-kanban-card="${n}"]`),
          { timeout: 8000 },
          deals.lost,
        )
        await page.mouse.move(5, 5)
        await sleep(800)
        await shot(page, 'deals-kanban-lost-refused')
        await reload()
        if ((await columnOf(deals.lost)) !== 'Negotiation') throw new Error(`after a reload it is in ${await columnOf(deals.lost)}`)
        const record = await asUser('GET', `/api/v1/deals/${deals.lost}/`)
        if (record.status !== 'Negotiation') throw new Error(`the deal's status is ${record.status}`)
      },
      { expect: [{ status: 417, path: `/api/v1/deals/${deals.lost}/` }] },
    )

    await step('Deals: two cards reordered in a column keep their order after a reload', async () => {
      await open('/deals/view/kanban')
      const pair = [deals.a, deals.c]
      const current = (await cardsOf('Qualification')).filter((n) => pair.includes(n))
      if (current.length !== 2) throw new Error(`Qualification holds ${current.join(', ')}`)
      const write = waitFor('POST', '/view-settings/standard-view/')
      await dragCard(current[1], { before: current[0] })
      if ((await write).status() !== 200) throw new Error('the order was not written')
      await reload()
      const after = (await cardsOf('Qualification')).filter((n) => pair.includes(n))
      if (after.join() !== [current[1], current[0]].join()) throw new Error(`after a reload Qualification holds ${after.join(', ')}`)
    })

    await step('Deals: Kanban Settings changes the title field and adds a card field; cards show them after a reload', async () => {
      const apply = await changeSettings({ title: 'status', add: 'no_of_employees' })
      await apply()
      await reload()
      const [title] = await titlesOf([deals.a])
      if (title !== 'Qualification') throw new Error(`the title reads ${title}`)
      if ((await fieldOf(deals.a, 'no_of_employees')) !== '11-50') throw new Error('the card has no No. of Employees')
      const restore = await changeSettings({ title: 'organization', remove: 'no_of_employees' })
      await restore()
      await reload()
      const [back] = await titlesOf([deals.a])
      if (!back?.endsWith(ORG)) throw new Error(`the title reads ${back} after restoring`)
    })

    await step('Deals: a card opens its deal', async () => {
      await page.click(`[data-kanban-card="${deals.a}"] [data-kanban-title]`)
      await page.waitForFunction((n) => location.pathname === `/deals/${n}`, { timeout: 8000 }, deals.a)
    })

    // ---------------------------------------------------------------- the view picker
    // Every other step opens a board by its address; switching from the picker keeps the
    // previous view's answer on screen while the next loads, which once crashed the board.
    const BOARD = '[data-testid="kanban-board"] [data-kanban-card]'
    const ROWS = 'table tbody tr'
    const throughPicker = async (start, hops) => {
      const errors = []
      const onError = (error) => errors.push(error.message)
      page.on('pageerror', onError)
      try {
        await page.goto(`${BASE}${start}`, { waitUntil: 'domcontentloaded' })
        await page.waitForSelector(ROWS, { timeout: 20000 })
        for (const [label, path, ready] of hops) {
          await page.click('[data-testid="view-picker"]')
          await page.waitForSelector('[data-testid="view-menu"]', { visible: true, timeout: 5000 })
          await page.evaluate((l) => {
            const item = [...document.querySelectorAll('[data-view-group="Standard Views"] [role="menuitem"]')].find((el) => el.innerText.trim() === l)
            if (!item) throw new Error(`the picker offers no ${l}`)
            item.click()
          }, label)
          await page.waitForFunction((p) => location.pathname === p, { timeout: 10000 }, path)
          await page
            .waitForFunction((sel) => document.querySelector(sel) && !document.body.innerText.includes('Loading…'), { timeout: 20000 }, ready)
            .catch(() => {
              throw new Error(`${label}: ${path} drew no ${ready === BOARD ? 'board' : 'rows'}${errors.length ? ` (page error: ${errors.join('; ')})` : ''}`)
            })
          if (errors.length) throw new Error(`${label}: page error: ${errors.join('; ')}`)
          if (await page.evaluate(() => document.body.innerText.includes('Something went wrong'))) throw new Error(`${label}: the page shows its error screen`)
          await sleep(300)
        }
      } finally {
        page.off('pageerror', onError)
      }
    }

    for (const [title, base] of [['Leads', '/leads/view'], ['Deals', '/deals/view'], ['Tasks', '/tasks/view']]) {
      await step(`${title}: the view picker switches the list to Kanban and back, each drawing its own`, async () => {
        await throughPicker(`${base}/list`, [
          ['Kanban', `${base}/kanban`, BOARD],
          ['List', `${base}/list`, ROWS],
        ])
      })
    }

    await step('Leads: the view picker switches Group By to Kanban and back, each drawing its own', async () => {
      await throughPicker('/leads/view/group_by', [
        ['Kanban', '/leads/view/kanban', BOARD],
        ['Group By', '/leads/view/group_by', ROWS],
      ])
    })
  } finally {
    // ---------------------------------------------------------------- clean up
    await step('put the user’s views back, and remove the test records', async () => {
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
      forgets.forEach((forget) => forget())
    })
  }
}
