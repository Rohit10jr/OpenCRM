/**
 * The dashboard, per user (`react/pages-3`): `pages/Dashboard.vue` and `components/Dashboard/*`.
 *
 * Every figure on the screen is compared with what `GET /api/v1/dashboard/` answers the same
 * user for the same filters, never with a fixed total (other data in the database moves
 * them). Before that, the set-up checks that the test records count where they should: as
 * Administrator it makes five `ZZ verify Dash …` leads and five deals on `ZZ verify Dash Org`,
 * split between the Sales User and the Sales Manager (`dashboard-data.mjs`), and the user's
 * last-30-days total leads rises by the leads they may see (all five, or the Sales User's
 * three) while a period ending yesterday does not move.
 *
 * Then: the sidebar's entry opens the dashboard with every item's title and every number as
 * the payload says; Last 7 Days and a custom range send their dates and the numbers follow;
 * Refresh with Custom Range chosen and not set sends no dates, as Vue's reload; a
 * manager picks the Sales User in the user filter and the numbers follow, while a Sales User
 * has no filter and the backend gives their own figures whatever `user` asks; Administrator
 * changes the stored layout through the API, and Edit → Reset to Default puts the default back,
 * while the Sales Manager and Sales User have no Edit and the backend refuses them the reset.
 * At 1024x768 and 600x900 every chart stays inside its card, the page does not scroll sideways
 * and no number card's value is cut.
 * At the end the records are removed and the stored layout is put back exactly as it was.
 */
import { addCleanup, runOwnCleanups } from '../cleanup.mjs'
import { apiSession } from '../leads-data.mjs'
import { createDashboardRecords, removeDashboardRecords } from '../dashboard-data.mjs'

export const name = 'pages-dashboard'
export const signedIn = true

const MANAGER_DASHBOARD = '/api/v1/dashboards/Manager%20Dashboard/'
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const day = (offset = 0) => {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
/** frappe-ui's `formatValue(value, 1, true)`. */
const short = (value) => new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(value)

/** What each item should show, from the payload: titles, the number card's value and delta, marks per chart. */
function expectedItems(payload) {
  return payload.map((item) => {
    const data = item.data
    const want = { name: item.name, type: item.type }
    if (!data) return want
    want.title = data.title ?? null
    if (item.type === 'number_chart') {
      want.value = `${data.prefix ?? ''}${short(data.value)}${data.suffix ?? ''}`
      want.delta = data.delta ? `${data.delta >= 0 ? '↑' : '↓'}${data.deltaPrefix ?? ''}${short(data.delta)}${data.deltaSuffix ?? ''}` : null
    }
    if (item.type === 'donut_chart') want.slices = (data.data ?? []).filter((row) => Number(row[data.valueColumn]) > 0).length
    if (item.type === 'axis_chart') {
      const rows = data.data ?? []
      want.bars = (data.series ?? []).filter((s) => s.type === 'bar').reduce((n, s) => n + rows.filter((row) => row[s.name] !== '' && row[s.name] != null).length, 0)
    }
    return want
  })
}

export async function run(ctx) {
  const { page, BASE, step, shot, user, userFor } = ctx
  const salesUser = userFor('sales-user').username
  const salesManager = userFor('sales-manager').username
  const isSalesUser = user.key === 'sales-user'
  const mayFilter = !isSalesUser
  /** The leads of the five this user's figures count. */
  const visibleLeads = isSalesUser ? 3 : 5

  let mine = null
  let admin = null
  const forgets = []
  const records = {}
  const requests = []
  const onRequest = (request) => {
    const url = request.url()
    if (url.includes('/api/v1/dashboard/')) requests.push({ method: request.method(), path: url.replace(/^https?:\/\/[^/]+/, '') })
  }

  const dashboardFor = (params) => {
    const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString()
    return mine.request('GET', `/api/v1/dashboard/${query ? `?${query}` : ''}`)
  }
  const totalLeads = (payload) => payload.find((item) => item.name === 'total_leads')?.data?.value

  /** The screen's items, read the way `expectedItems` describes them. */
  const screenItems = () =>
    page.$$eval('[data-testid="dashboard-item"]', (items) =>
      items.map((item) => ({
        name: item.dataset.name,
        type: item.dataset.type,
        title: item.querySelector('[data-testid="chart-title"]')?.textContent.trim() ?? null,
        value: item.querySelector('[data-testid="number-value"]')?.textContent.trim() ?? null,
        delta: item.querySelector('[data-testid="number-delta"]')?.textContent.replace(/\s+/g, '') ?? null,
        slices: item.querySelectorAll('[data-testid="donut-slice"]').length,
        bars: item.querySelectorAll('[data-testid="axis-bar"]').length,
      })),
    )
  const settled = async () => {
    await page.waitForFunction(() => !document.querySelector('[data-testid="dashboard-loading"]') && document.querySelector('[data-testid="dashboard-item"]'), { timeout: 20000 })
    await sleep(300)
  }
  /** Every item on the screen against the payload the same user gets for `params`. */
  const matchPayload = async (params) => {
    await settled()
    const payload = await dashboardFor(params)
    const want = expectedItems(payload)
    const got = await screenItems()
    if (got.length !== want.length) throw new Error(`${got.length} items drawn, the payload has ${want.length}`)
    want.forEach((w, index) => {
      const g = got[index]
      const label = `item ${index + 1} (${w.name})`
      if (g.name !== w.name || g.type !== w.type) throw new Error(`${label} is ${g.name} ${g.type}`)
      if (w.title !== undefined && g.title !== w.title) throw new Error(`${label}'s title reads "${g.title}", not "${w.title}"`)
      if (w.value !== undefined && g.value !== w.value) throw new Error(`${label} reads "${g.value}", not "${w.value}"`)
      if (w.delta !== undefined && g.delta !== w.delta) throw new Error(`${label}'s delta reads "${g.delta}", not "${w.delta}"`)
      if (w.slices !== undefined && g.slices !== w.slices) throw new Error(`${label} has ${g.slices} slices, not ${w.slices}`)
      if (w.bars !== undefined && g.bars !== w.bars) throw new Error(`${label} has ${g.bars} bars, not ${w.bars}`)
    })
    return payload
  }
  /** The last dashboard read's inputs. */
  const lastRead = () => {
    const read = [...requests].reverse().find((r) => r.method === 'GET' && /\/api\/v1\/dashboard\/(\?|$)/.test(r.path))
    if (!read) throw new Error('the page made no dashboard read')
    return Object.fromEntries(new URL(read.path, 'http://x').searchParams)
  }
  const expectRead = (want) => {
    const got = lastRead()
    for (const key of ['from_date', 'to_date', 'user']) {
      if ((got[key] ?? '') !== (want[key] ?? '')) throw new Error(`the read sent ${key}=${got[key] ?? ''}, not ${want[key] ?? ''} (${JSON.stringify(got)})`)
    }
  }
  /**
   * The whole dashboard in one picture: the window as tall as the scroll container's content, so
   * every item is drawn at the current width; then the window as it was.
   */
  const fullShot = async (screen) => {
    const view = page.viewport()
    const height = await page.evaluate(() => {
      const scroll = document.querySelector('[data-testid="dashboard-scroll"]')
      return Math.ceil(scroll.getBoundingClientRect().top + scroll.scrollHeight)
    })
    await page.setViewport({ ...view, height: Math.max(view.height, height) })
    try {
      await sleep(800)
      await shot(page, screen)
    } finally {
      await page.setViewport(view)
      await sleep(300)
    }
  }
  const setDate = (selector, value) =>
    page.$eval(
      selector,
      (el, v) => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v)
        el.dispatchEvent(new Event('input', { bubbles: true }))
      },
      value,
    )

  const last30 = { from_date: day(-30), to_date: day(0) }
  const last7 = { from_date: day(-7), to_date: day(0) }
  const custom = { from_date: day(-60), to_date: day(-1) }

  await step(`set up: snapshot the stored layout; ${visibleLeads} of five ZZ verify Dash leads count for ${user.username} in the last 30 days, none in a period ending yesterday (API)`, async () => {
    mine = await apiSession(BASE, userFor(user.key))
    admin = await apiSession(BASE, userFor('administrator'))
    records.layout = (await admin.request('GET', MANAGER_DASHBOARD)).layout
    forgets.push(
      addCleanup('the dashboard layout put back', async () => {
        const session = await apiSession(BASE, userFor('administrator'))
        try {
          await session.request('PATCH', MANAGER_DASHBOARD, { layout: records.layout })
          const now = (await session.request('GET', MANAGER_DASHBOARD)).layout
          if (now !== records.layout) throw new Error('the stored layout differs from the snapshot')
        } finally {
          await session.close()
        }
      }),
    )
    forgets.push(
      addCleanup('the pages-dashboard test records', async () => {
        const session = await apiSession(BASE, userFor('administrator'))
        try {
          await removeDashboardRecords(session)
        } finally {
          await session.close()
        }
      }),
    )
    await removeDashboardRecords(admin)
    const before30 = totalLeads(await dashboardFor(last30))
    const beforeCustom = totalLeads(await dashboardFor(custom))
    records.made = await createDashboardRecords(admin, { salesUser, salesManager })
    const after30 = totalLeads(await dashboardFor(last30))
    const afterCustom = totalLeads(await dashboardFor(custom))
    if (after30 - before30 !== visibleLeads) throw new Error(`the last 30 days' total leads went ${before30} → ${after30}, not +${visibleLeads}`)
    if (afterCustom !== beforeCustom) throw new Error(`a period ending yesterday moved ${beforeCustom} → ${afterCustom}`)
    if (mayFilter) {
      const filtered = await dashboardFor({ ...last30, user: salesUser })
      const won = filtered.find((item) => item.name === 'won_deals').data.value
      if (won < 1) throw new Error(`the Sales User's won deals read ${won}`)
    }
    console.log(`        total leads, last 30 days: ${before30} → ${after30}; ending yesterday: ${beforeCustom} → ${afterCustom}`)
    page.on('request', onRequest)
  })

  try {
    await step('the sidebar entry opens the dashboard: Last 30 Days sent, every title and number as the payload', async () => {
      // The list's own address, loaded: `/leads/view` moves on to it, and that move would race the click.
      await page.goto(`${BASE}/leads/view/list`, { waitUntil: 'domcontentloaded' })
      await page.waitForFunction(() => document.querySelector('[data-testid="list-body"], [data-testid="list-empty"]'), { timeout: 20000 })
      await page.waitForSelector('[data-sidebar-entry="Dashboard"]', { visible: true, timeout: 15000 })
      requests.length = 0
      await page.click('[data-sidebar-entry="Dashboard"]')
      await page.waitForFunction(() => location.pathname === '/dashboard', { timeout: 10000 })
      const payload = await matchPayload(last30)
      expectRead(last30)
      const label = await page.$eval('[data-testid="dashboard-period"]', (el) => el.textContent.trim())
      if (label !== 'Last 30 Days') throw new Error(`the period reads "${label}"`)
      const charts = payload.filter((item) => item.type !== 'number_chart' && item.data).length
      console.log(`        ${payload.length} items, ${charts} charts; total leads ${totalLeads(payload)}`)
      await fullShot('dashboard')
    })

    await step('Last 7 Days, then a custom range ending yesterday: each read sends its dates and the numbers follow', async () => {
      await page.click('[data-testid="dashboard-period"]')
      await page.waitForSelector('[role="menuitem"]', { visible: true, timeout: 5000 })
      await clickMenuItem(page, 'Last 7 Days')
      await page.waitForFunction(() => document.querySelector('[data-testid="dashboard-period"]')?.textContent.includes('Last 7 Days'), { timeout: 5000 })
      await matchPayload(last7)
      expectRead(last7)

      await page.click('[data-testid="dashboard-period"]')
      await page.waitForSelector('[role="menuitem"]', { visible: true, timeout: 5000 })
      await clickMenuItem(page, 'Custom Range')
      await page.waitForSelector('[data-testid="dashboard-custom-range-picker"]', { visible: true, timeout: 5000 })
      await setDate('[data-testid="dashboard-custom-range-picker"] input[aria-label="From"]', custom.from_date)
      await setDate('[data-testid="dashboard-custom-range-picker"] input[aria-label="To"]', custom.to_date)
      await page.waitForSelector('[data-testid="dashboard-period"]', { visible: true, timeout: 5000 })
      const payload = await matchPayload(custom)
      expectRead(custom)
      const label = await page.$eval('[data-testid="dashboard-period"]', (el) => el.textContent.trim())
      if (!/ to /.test(label)) throw new Error(`the period reads "${label}"`)
      console.log(`        "${label}": total leads ${totalLeads(payload)}`)
      await fullShot('dashboard-date-range')
    })

    await step("Custom Range chosen and not set, then Refresh: the read sends no dates, as Vue's reload with the period cleared, and the numbers follow", async () => {
      await page.click('[data-testid="dashboard-period"]')
      await page.waitForSelector('[role="menuitem"]', { visible: true, timeout: 5000 })
      await clickMenuItem(page, 'Custom Range')
      await page.waitForSelector('[data-testid="dashboard-custom-range-picker"]', { visible: true, timeout: 5000 })
      await page.keyboard.press('Escape')
      await page.waitForFunction(() => !document.querySelector('[data-testid="dashboard-custom-range-picker"]'), { timeout: 5000 })
      requests.length = 0
      await page.click('[data-testid="dashboard-refresh"]')
      const deadline = Date.now() + 10000
      while (!requests.some((r) => r.method === 'GET' && /\/api\/v1\/dashboard\/(\?|$)/.test(r.path)) && Date.now() < deadline) await sleep(50)
      expectRead({})
      const payload = await matchPayload({})
      console.log(`        no dates sent: total leads ${totalLeads(payload)} (the backend's current month)`)
      // The custom range again, for the steps that follow.
      await page.click('[data-testid="dashboard-custom-range"]')
      await page.waitForSelector('[data-testid="dashboard-custom-range-picker"]', { visible: true, timeout: 5000 })
      await setDate('[data-testid="dashboard-custom-range-picker"] input[aria-label="From"]', custom.from_date)
      await setDate('[data-testid="dashboard-custom-range-picker"] input[aria-label="To"]', custom.to_date)
      await page.waitForSelector('[data-testid="dashboard-period"]', { visible: true, timeout: 5000 })
      // The range was read a moment ago, so the cache answers it without a request.
      await matchPayload(custom)
      const label = await page.$eval('[data-testid="dashboard-period"]', (el) => el.textContent.trim())
      if (!/ to /.test(label)) throw new Error(`the period reads "${label}"`)
    })

    if (mayFilter) {
      await step('the user filter: picking the Sales User sends user and the numbers are theirs', async () => {
        await page.click('[data-testid="dashboard-user-filter"] button')
        await page.waitForFunction(
          (who) => [...document.querySelectorAll('[role="dialog"] li button')].some((b) => b.querySelector(`[title="${who}"]`)),
          { timeout: 10000 },
          salesUser,
        )
        await page.$$eval(
          '[role="dialog"] li button',
          (buttons, who) => buttons.find((b) => b.querySelector(`[title="${who}"]`)).click(),
          salesUser,
        )
        const payload = await matchPayload({ ...custom, user: salesUser })
        expectRead({ ...custom, user: salesUser })
        // Back to a period holding the test records, so the user's own figures show.
        await page.click('[data-testid="dashboard-period"]')
        await page.waitForSelector('[role="menuitem"]', { visible: true, timeout: 5000 })
        await clickMenuItem(page, 'Last 30 Days')
        const filtered = await matchPayload({ ...last30, user: salesUser })
        expectRead({ ...last30, user: salesUser })
        const everyone = await dashboardFor(last30)
        const salesperson = filtered.find((item) => item.name === 'deals_by_salesperson').data.data.map((row) => row.salesperson)
        if (salesperson.length !== 1) throw new Error(`deals by salesperson names ${JSON.stringify(salesperson)}`)
        console.log(`        custom range: ${totalLeads(payload)} leads; last 30 days: ${totalLeads(filtered)} of everyone's ${totalLeads(everyone)}`)
        const shown = await page.$eval('[data-testid="dashboard-user-filter"]', (el) => el.textContent.trim())
        if (!shown) throw new Error('the filter shows no user')
        await fullShot('dashboard-user-filter')
      })
    } else {
      await step("a Sales User has no user filter, and the backend answers their own figures whatever user asks", async () => {
        if (await page.$('[data-testid="dashboard-user-filter"]')) throw new Error('the user filter is offered')
        const own = await dashboardFor(last30)
        const asked = await dashboardFor({ ...last30, user: salesManager })
        if (JSON.stringify(own) !== JSON.stringify(asked)) throw new Error("asking for the Sales Manager's figures changed the answer")
        console.log(`        user=${salesManager} is ignored: the answer is ${user.username}'s own (total leads ${totalLeads(own)})`)
        await fullShot('dashboard-user-filter')
      })
    }

    for (const [width, height] of [[1024, 768], [600, 900]]) {
      await step(`at ${width}x${height}: every chart inside its card, no sideways scroll, every number whole`, async () => {
        await page.setViewport({ width, height, deviceScaleFactor: 2 })
        try {
          // The grid and each chart measure themselves on resize; give the observers a moment.
          await sleep(800)
          await settled()
          const faults = await page.evaluate(() => {
            const out = []
            const scroll = document.querySelector('[data-testid="dashboard-scroll"]')
            if (scroll.scrollWidth > scroll.clientWidth) out.push(`the page scrolls sideways (${scroll.scrollWidth} > ${scroll.clientWidth})`)
            for (const item of document.querySelectorAll('[data-testid="dashboard-item"]')) {
              const box = item.getBoundingClientRect()
              const parts = item.querySelectorAll('svg *, [data-testid="chart-title"], [data-testid="chart-subtitle"], [data-testid="chart-legend"]')
              for (const part of parts) {
                const r = part.getBoundingClientRect()
                if (!r.width && !r.height) continue
                if (r.left < box.left - 1 || r.right > box.right + 1 || r.top < box.top - 1 || r.bottom > box.bottom + 1) {
                  out.push(`${item.dataset.name}: a <${part.tagName.toLowerCase()}> "${(part.textContent || '').slice(0, 20)}" reaches ${Math.round(r.left)}..${Math.round(r.right)} outside ${Math.round(box.left)}..${Math.round(box.right)}`)
                  break
                }
              }
              // Within a chart: the two axis titles apart, and no two labels of one kind on each other.
              const overlap = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5
              for (const kind of ['[data-testid="axis-y-title"], [data-testid="axis-y2-title"]', '[data-testid="axis-x-label"]', '[data-testid="axis-y-label"]']) {
                const texts = [...item.querySelectorAll(kind)].map((el) => ({ text: el.textContent, box: el.getBoundingClientRect() }))
                const clash = texts.flatMap((a, i) => texts.slice(i + 1).filter((b) => overlap(a.box, b.box)).map((b) => `"${a.text}" and "${b.text}"`))
                if (clash.length) out.push(`${item.dataset.name}: ${clash[0]} overlap`)
              }
              const value = item.querySelector('[data-testid="number-value"]')
              if (value && value.scrollWidth > value.clientWidth) out.push(`${item.dataset.name}: "${value.textContent}" is cut (${value.scrollWidth} > ${value.clientWidth})`)
            }
            return out
          })
          await fullShot(`dashboard-${width}x${height}`)
          if (faults.length) throw new Error(faults.slice(0, 6).join('; '))
        } finally {
          await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 })
        }
      })
    }

    if (user.key === 'administrator') {
      await step('Edit → Reset to Default: the layout changed through the API comes back to the default', async () => {
        const stored = JSON.parse(records.layout)
        const shortened = stored.filter((item) => item.type === 'number_chart').slice(0, 3)
        await admin.request('PATCH', MANAGER_DASHBOARD, { layout: JSON.stringify(shortened) })
        await page.click('[data-testid="dashboard-refresh"]')
        await page.waitForFunction((n) => document.querySelectorAll('[data-testid="dashboard-item"]').length === n, { timeout: 15000 }, shortened.length)
        if (await page.$('[data-testid="dashboard-reset"]')) throw new Error('Reset to Default shows before Edit')
        await page.click('[data-testid="dashboard-edit"]')
        await page.waitForSelector('[data-testid="dashboard-reset"]', { visible: true, timeout: 5000 })
        if (await page.$('[data-testid="dashboard-edit"]')) throw new Error('Edit still shows while editing')
        await sleep(300)
        await fullShot('dashboard-edit')
        requests.length = 0
        await page.click('[data-testid="dashboard-reset"]')
        await page.waitForFunction(() => !document.querySelector('[data-testid="dashboard-reset"]') && document.querySelector('[data-testid="dashboard-edit"]'), { timeout: 15000 })
        if (!requests.some((r) => r.method === 'POST' && r.path.startsWith('/api/v1/dashboard/reset-to-default/'))) throw new Error('no reset request was sent')
        const layout = JSON.parse((await admin.request('GET', MANAGER_DASHBOARD)).layout)
        // The user filter still names the Sales User: Refresh and Reset keep the filters.
        const payload = await matchPayload({ ...last30, user: salesUser })
        expectRead({ ...last30, user: salesUser })
        if (payload.length !== layout.length || layout.length <= shortened.length) throw new Error(`after the reset ${payload.length} items, ${layout.length} stored`)
        console.log(`        ${shortened.length} items → ${payload.length} after the reset`)
      })
    } else {
      await step(`no Edit and no Reset to Default for ${user.username}, and the backend refuses them the reset`, async () => {
        for (const id of ['dashboard-edit', 'dashboard-reset']) {
          if (await page.$(`[data-testid="${id}"]`)) throw new Error(`${id} is offered`)
        }
        const answer = await mine.request('POST', '/api/v1/dashboard/reset-to-default/').then(
          () => 'allowed',
          (error) => error.message,
        )
        if (!/ 403:/.test(answer)) throw new Error(`the reset answered: ${answer}`)
        console.log(`        the reset: ${answer.replace(/<[^>]+>/g, '')}`)
      })
    }
  } finally {
    page.off('request', onRequest)
    await step('remove the test records and put the stored layout back as it was', async () => {
      try {
        await runOwnCleanups(forgets)
      } finally {
        await mine?.close()
        await admin?.close()
      }
    })
  }
}

async function clickMenuItem(page, label) {
  await page.$$eval(
    '[role="menuitem"]',
    (items, text) => {
      const item = items.find((el) => el.textContent.trim() === text)
      if (!item) throw new Error(`no menu item ${text}`)
      item.click()
    },
    label,
  )
}
