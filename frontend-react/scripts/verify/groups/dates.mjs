/**
 * Dates by the system's Date Format and Time Format and in the user's Time Zone, per user
 * (`react/dates-1`): a task's due Datetime in the Tasks list and its dialog, saved untouched,
 * picked in the calendar and typed; a deal's Closed Date in the side panel, the Data tab and a
 * list column; a filter between two dates, one on a date, and the quick filter on a datetime; Bulk Edit of a due date;
 * and, for Administrator, a format changed in Settings and followed without a reload.
 *
 * The page's browser is in one zone (`BROWSER_ZONE`), the user's Time Zone is another
 * (`USER_ZONE`) and the server's is UTC, so a date read in the wrong one shows. The system's
 * formats and the user's zone are set through the API as Administrator, with a snapshot and a
 * registered clean-up that puts them back (`account-data.mjs`); the last steps put them back
 * and look at the same screens again. Every instant and wall clock expected is written out
 * here or worked out by `dates-data.mjs`, not by the app's module.
 */
import { addCleanup, runOwnCleanups } from '../cleanup.mjs'
import { restoreSystemSettings, restoreUser, snapshotSystemSettings, snapshotUser } from '../account-data.mjs'
import { bootDates, instantIn } from '../dates-data.mjs'
import { apiSession } from '../leads-data.mjs'
import { clearStandardFilters, restoreViews, snapshotViews } from '../views-data.mjs'

export const name = 'dates'
export const signedIn = true

const BROWSER_ZONE = 'Asia/Kolkata'
const USER_ZONE = 'America/New_York'
const PREFIX = 'ZZ verify dates'
/** 28 February, half past ten in the evening in New York; 1 March in UTC and in Kolkata. */
const DUE = '2027-03-01T03:30:42Z'

const q = (value) => encodeURIComponent(typeof value === 'string' ? value : JSON.stringify(value))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export async function run(ctx) {
  const { page, BASE, step, shot, user, userFor } = ctx
  const admin = userFor('administrator')
  const isAdmin = user.key === 'administrator'
  const me = isAdmin ? 'Administrator' : user.username
  const tag = `${PREFIX} ${user.key}`
  const forgets = []
  const tasks = {}
  const deals = {}
  let api = null
  let mine = null
  let systemBefore = null
  let userBefore = null

  // ---------------------------------------------------------------- helpers
  const fail = (what, got, want) => {
    if (got !== want) throw new Error(`${what}: "${got}", not "${want}"`)
  }
  const dialogInput = (field) => `[role="dialog"] [data-field="${field}"] input`
  const valueOf = (selector) => page.$eval(selector, (el) => el.value)
  const waitValue = (selector, want) =>
    page
      .waitForFunction((s, v) => document.querySelector(s)?.value === v, { timeout: 10000 }, selector, want)
      .catch(async () => fail(selector, await valueOf(selector).catch(() => 'no such box'), want))
  /** The box's text replaced by typing, as a person does, then Enter. */
  const typeOver = async (selector, text) => {
    await page.click(selector)
    await page.keyboard.down('Control')
    await page.keyboard.press('KeyA')
    await page.keyboard.up('Control')
    await page.keyboard.press('Backspace')
    await page.keyboard.type(text)
    await page.keyboard.press('Enter')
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
  const panelClosed = () => page.waitForFunction(() => !document.querySelector('[data-date-panel]'), { timeout: 5000 })
  const waitFor = (method, path) =>
    page.waitForResponse((r) => r.request().method() === method && new URL(r.url()).pathname === path, { timeout: 15000 })
  const settled = async () => {
    await page.waitForFunction(
      () =>
        (document.querySelector('[data-testid="list-footer"]') || document.querySelector('[data-testid="list-empty"]')) &&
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
  const rowTexts = () => page.$$eval('table tbody tr', (rows) => rows.map((row) => row.innerText.replace(/\s+/g, ' ').trim()))
  const taskList = `/tasks/view/list?filters=${q([{ fieldname: 'title', operator: 'like', value: tag }])}`
  const dealList = `/deals/view/list?filters=${q([{ fieldname: 'organization', operator: 'like', value: tag }])}`
  const task = async () => api.request('GET', `/api/v1/tasks/${tasks.due}/`)
  const deal = async () => api.request('GET', `/api/v1/deals/${deals.b}/`)
  const openTask = async () => {
    await page.goto(`${BASE}/tasks/view?open=${tasks.due}`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector(dialogInput('due_date'), { timeout: 20000 })
    await page.waitForFunction((s) => document.querySelector(s)?.value, { timeout: 10000 }, dialogInput('title'))
  }
  const updateTask = async () => {
    const saved = waitFor('PATCH', `/api/v1/tasks/${tasks.due}/`)
    await clickText('[role="dialog"] button', 'Update')
    const answer = await saved
    if (!answer.ok()) throw new Error(`the update answered ${answer.status()}`)
    await page.waitForFunction(() => !document.querySelector('[role="dialog"]'), { timeout: 10000 })
  }
  const closedDate = '[data-testid="side-panel"] [data-field="closed_date"] input'
  const openDeal = async (tab) => {
    await page.goto(`${BASE}/deals/${deals.b}`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector(closedDate, { timeout: 20000 })
    if (!tab) return
    await page.click(`[data-tab="${tab}"]`)
    await page.waitForSelector(`[data-testid="data-tab"] [data-field="closed_date"] input`, { timeout: 15000 })
  }
  const asAdmin = async (work) => {
    const session = await apiSession(BASE, admin)
    try {
      return await work(session)
    } finally {
      await session.close()
    }
  }
  const removeOwn = async (session) => {
    const names = async (resource, filters) =>
      ((await session.request('GET', `/api/v1/${resource}/?filters=${q(filters)}&fields=${q(['name'])}&limit_page_length=0`)) ?? []).map((r) => String(r.name))
    const own = await names('tasks', { title: ['like', `${tag}%`] })
    if (own.length) {
      for (const notification of await names('notifications', { notification_type_doctype: 'CRM Task', notification_type_doc: ['in', own] })) {
        await session.request('DELETE', `/api/v1/notifications/${q(notification)}/`)
      }
    }
    for (const [resource, items] of [
      ['tasks', own],
      ['deals', await names('deals', { organization: ['like', `${tag}%`] })],
      ['organizations', await names('organizations', { organization_name: ['like', `${tag}%`] })],
    ]) {
      if (!items.length) continue
      const result = await session.request('POST', `/api/v1/${resource}/bulk-delete/`, { items, delete_linked: true })
      if (result?.failed?.length) throw new Error(`${resource} not deleted: ${result.failed.map((f) => `${f.name} (${f.message})`).join(', ')}`)
    }
  }

  await step(`set up: formats dd/mm/yyyy and HH:mm, the user's zone ${USER_ZONE}, the browser's ${BROWSER_ZONE}; tasks and deals (API, Administrator)`, async () => {
    api = await apiSession(BASE, admin)
    mine = await apiSession(BASE, userFor(user.key))
    systemBefore = await snapshotSystemSettings(api)
    userBefore = await snapshotUser(api, me)
    const viewsBefore = await snapshotViews(mine.request, me)
    forgets.push(addCleanup('the ZZ verify dates records', () => asAdmin(removeOwn)))
    forgets.push(
      addCleanup("the system's formats and the user's time zone", () =>
        asAdmin(async (session) => {
          await restoreSystemSettings(session, systemBefore)
          await restoreUser(session, me, userBefore)
        }),
      ),
    )
    forgets.push(
      addCleanup('the user’s views', async () => {
        const session = await apiSession(BASE, userFor(user.key))
        try {
          await restoreViews(session.request, me, viewsBefore)
        } finally {
          await session.close()
        }
      }),
    )
    await removeOwn(api)
    await clearStandardFilters(mine.request, me, ['CRM Task', 'CRM Deal'])
    await api.request('PATCH', '/api/v1/system-settings/', { date_format: 'dd/mm/yyyy', time_format: 'HH:mm' })
    await api.request('PATCH', `/api/v1/users/${q(me)}/`, { time_zone: USER_ZONE })
    await page.emulateTimezone(BROWSER_ZONE)

    const boot = await bootDates(mine)
    fail('the boot values', [boot.system, boot.user, boot.dateFormat, boot.timeFormat].join(' '), `UTC ${USER_ZONE} dd/mm/yyyy HH:mm`)
    for (const [key, due] of [['due', DUE], ['other', '2027-03-05T15:00:00Z']]) {
      tasks[key] = (await api.request('POST', '/api/v1/tasks/', { title: `${tag} ${key}`, due_date: due, assigned_to: me, status: 'Todo' })).name
    }
    await api.request('POST', '/api/v1/organizations/', { organization_name: tag })
    for (const [key, closed] of [['a', '2027-02-27'], ['b', '2027-02-28'], ['c', '2027-03-01']]) {
      deals[key] = (await api.request('POST', '/api/v1/deals/', { organization: tag, status: 'Qualification', deal_owner: me, closed_date: closed })).name
    }
    console.log(`        tasks ${Object.values(tasks).join(', ')}; deals ${Object.values(deals).join(', ')}`)
  })

  try {
    // ---------------------------------------------------------------- a Datetime
    await step("the task's due time is the user's wall clock in the Tasks list and, in the system's formats, in its dialog", async () => {
      await open(taskList)
      const row = (await rowTexts()).find((text) => text.includes(`${tag} due`))
      if (!row?.includes('28 Feb, 10:30 pm')) throw new Error(`the row reads "${row}"`)
      await shot(page, 'dates-tasks-list')
      await openTask()
      await waitValue(dialogInput('due_date'), '28/02/2027 22:30')
      await shot(page, 'dates-task-dialog')
    })

    await step('the dialog saved with the date looked at and not changed: the stored instant is the same', async () => {
      const before = (await task()).due_date
      await page.click(dialogInput('due_date'))
      await page.waitForSelector('[data-date-panel] [data-value="2027-02-28"][aria-selected="true"]', { timeout: 5000 })
      await page.click(dialogInput('title'))
      await panelClosed()
      await typeOver(dialogInput('title'), `${tag} due kept`)
      await updateTask()
      const after = await task()
      fail('the title', after.title, `${tag} due kept`)
      fail('the due date', after.due_date, before)
      fail('the instant', Date.parse(after.due_date), Date.parse(DUE))
    })

    await step('a day and a time picked in the popover (five months on, over the clock change) store the right instant', async () => {
      await openTask()
      await page.click(dialogInput('due_date'))
      await page.waitForSelector('[data-date-panel]', { timeout: 5000 })
      for (let i = 0; i < 5; i++) await page.click('[data-date-panel] button[aria-label="Next month"]')
      await page.click('[data-date-panel] [data-value="2027-07-20"]')
      await waitValue(dialogInput('due_date'), '20/07/2027 22:30')
      await page.click('[data-testid="calendar-time"]')
      await page.waitForSelector('[data-testid="time-options"] [data-value="09:15"]', { timeout: 5000 })
      await shot(page, 'dates-picker')
      await page.click('[data-testid="time-options"] [data-value="09:15"]')
      await waitValue(dialogInput('due_date'), '20/07/2027 09:15')
      // Esc closes the popover and leaves the dialog.
      await page.keyboard.press('Escape')
      await panelClosed()
      await updateTask()
      const stored = Date.parse((await task()).due_date)
      fail('the instant', stored, Date.parse('2027-07-20T13:15:00Z'))
      fail('the instant, worked out', stored, instantIn(USER_ZONE, '2027-07-20 09:15'))
    })

    await step('a date and time typed store the right instant; text that is no date goes back; the box emptied clears it', async () => {
      await openTask()
      await typeOver(dialogInput('due_date'), 'next week')
      await waitValue(dialogInput('due_date'), '20/07/2027 09:15')
      await typeOver(dialogInput('due_date'), '8/11/2027 8.05 pm')
      await waitValue(dialogInput('due_date'), '08/11/2027 20:05')
      await updateTask()
      fail('the instant', Date.parse((await task()).due_date), Date.parse('2027-11-09T01:05:00Z'))
      await openTask()
      await page.click(dialogInput('due_date'))
      await page.click('[data-testid="calendar-clear"]')
      await waitValue(dialogInput('due_date'), '')
      await updateTask()
      fail('the due date', (await task()).due_date, null)
      await api.request('PATCH', `/api/v1/tasks/${tasks.due}/`, { due_date: DUE })
    })

    // ---------------------------------------------------------------- a Date
    await step("the deal's Closed Date is the same day in the system's format, moved by the keyboard in the side panel", async () => {
      await openDeal()
      await waitValue(closedDate, '28/02/2027')
      await shot(page, 'dates-deal-side-panel')
      await page.focus(closedDate)
      await page.keyboard.press('ArrowDown')
      await page.waitForFunction(() => document.activeElement?.getAttribute('data-value') === '2027-02-28', { timeout: 5000 })
      await page.keyboard.press('ArrowRight')
      await page.waitForFunction(() => document.activeElement?.getAttribute('data-value') === '2027-03-01', { timeout: 5000 })
      const saved = waitFor('PATCH', `/api/v1/deals/${deals.b}/`)
      await page.keyboard.press('Enter')
      await saved
      await panelClosed()
      await waitValue(closedDate, '01/03/2027')
      fail('stored', (await deal()).closed_date, '2027-03-01')
    })

    await step('the Data tab shows the same day; one typed there and saved is that day in both places after a reload', async () => {
      const inTab = '[data-testid="data-tab"] [data-field="closed_date"] input'
      await openDeal('data')
      await waitValue(inTab, '01/03/2027')
      await typeOver(inTab, '28/02/2027')
      await waitValue(inTab, '28/02/2027')
      const saved = waitFor('PATCH', `/api/v1/deals/${deals.b}/`)
      await clickText('[data-testid="data-tab"] button', 'Save')
      await saved
      fail('stored', (await deal()).closed_date, '2027-02-28')
      await openDeal('data')
      await waitValue(inTab, '28/02/2027')
      await waitValue(closedDate, '28/02/2027')
      await shot(page, 'dates-deal-data-tab')
    })

    // ---------------------------------------------------------------- lists
    await step('the deals list with a Closed Date column shows the days in the system’s format, and when each was made in words', async () => {
      await mine.request('POST', '/api/v1/view-settings/standard-view/', {
        view: {
          doctype: 'CRM Deal',
          type: 'list',
          label: 'List',
          route_name: 'Deals',
          filters: {},
          order_by: 'closed_date asc',
          columns: [
            { label: 'Organization', type: 'Link', key: 'organization', options: 'CRM Organization', width: '16rem' },
            { label: 'Closed Date', type: 'Date', key: 'closed_date', width: '10rem' },
            { label: 'Created On', type: 'Datetime', key: 'creation', width: '12rem' },
          ],
          rows: ['name', 'organization', 'closed_date', 'creation'],
          load_default_columns: false,
        },
      })
      await open(dealList)
      const rows = await rowTexts()
      for (const shown of ['27/02/2027', '28/02/2027', '01/03/2027']) {
        if (rows.filter((row) => row.includes(shown)).length !== 1) throw new Error(`${shown} in ${JSON.stringify(rows)}`)
      }
      if (!rows.every((row) => row.includes('just now') || /minutes? ago/.test(row))) throw new Error(`Created On in ${JSON.stringify(rows)}`)
    })

    await step('a filter between two dates and one on a date keep the right deals, picked and typed, through a reload', async () => {
      const box = '[data-filter-row="closed_date"] input[aria-label="Value"]'
      await page.click('[data-testid="filter-button"]')
      await clickText('[data-testid="filter-popover"] button', 'Add Filter')
      const option = '[data-field-picker] [data-value="closed_date"]'
      await page.waitForSelector(option, { timeout: 5000 })
      await page.click(option)
      await page.waitForSelector(box, { timeout: 5000 })
      await typeOver(box, '27/02/2027 to 28/02/2027')
      await page.waitForFunction(() => (new URLSearchParams(location.search).get('filters') || '').includes('2027-02-27,2027-02-28'), { timeout: 8000 })
      await settled()
      const between = await rowTexts()
      if (between.length !== 2 || between.some((row) => row.includes('01/03/2027'))) throw new Error(`between: ${JSON.stringify(between)}`)
      await waitValue(box, '27/02/2027 to 28/02/2027')
      await shot(page, 'dates-filter-between')

      await page.select('[data-filter-row="closed_date"] select[aria-label="Operator"]', '=')
      await page.waitForFunction((s) => document.querySelector(s)?.value === '', { timeout: 5000 }, box)
      await settled()
      await page.click(box)
      await page.waitForSelector('[data-date-panel]', { timeout: 5000 })
      await page.keyboard.type('28.2.2027')
      await page.keyboard.press('Enter')
      await page.waitForFunction(() => (new URLSearchParams(location.search).get('filters') || '').includes('"2027-02-28"'), { timeout: 8000 })
      await settled()
      const equal = await rowTexts()
      if (equal.length !== 1 || !equal[0].includes('28/02/2027')) throw new Error(`equals: ${JSON.stringify(equal)}`)
      await page.reload({ waitUntil: 'domcontentloaded' })
      await settled()
      if ((await rowTexts()).length !== 1) throw new Error('the reload shows other rows')
    })

    await step("the quick filter on Due Date finds the task due at the user's wall clock and sends the server's", async () => {
      await open(taskList)
      const box = '[data-quick-filter="due_date"] input'
      await page.waitForSelector(box, { timeout: 10000 })
      await typeOver(box, '05/03/2027 10:00')
      await page.waitForFunction(() => (new URLSearchParams(location.search).get('filters') || '').includes('2027-03-05 15:00:00'), { timeout: 8000 })
      await settled()
      const rows = await rowTexts()
      if (rows.length !== 1 || !rows[0].includes(`${tag} other`) || !rows[0].includes('5 Mar, 10:00 am')) throw new Error(JSON.stringify(rows))
      await waitValue(box, '05/03/2027 10:00')
      await shot(page, 'dates-quick-filter')
      await typeOver(box, '')
      await page.waitForFunction(() => !(new URLSearchParams(location.search).get('filters') || '').includes('due_date'), { timeout: 8000 })
    })

    await step("Bulk Edit sets a task's Due Date to the picked day's midnight in the user's zone", async () => {
      await open(taskList)
      await page.click(`button[role="checkbox"][aria-label="Select ${tasks.other}"]`)
      await page.waitForSelector('button[aria-label="Bulk actions"]', { timeout: 5000 })
      await page.click('button[aria-label="Bulk actions"]')
      await page.waitForSelector('[data-testid="bulk-actions-menu"]', { timeout: 5000 })
      await clickText('[data-testid="bulk-actions-menu"] [role="menuitem"]', 'Edit')
      await page.waitForSelector('[data-testid="bulk-edit-field"]', { timeout: 5000 })
      await page.click('[data-testid="bulk-edit-field"]')
      const option = '[data-field-picker] [data-value="due_date"]'
      await page.waitForSelector(option, { timeout: 5000 })
      await page.click(option)
      await page.waitForSelector('input[data-testid="bulk-edit-value"]', { timeout: 5000 })
      await typeOver('input[data-testid="bulk-edit-value"]', '20/07/2027')
      const write = waitFor('POST', '/api/v1/tasks/bulk-update/')
      await clickText('[data-testid="bulk-edit-dialog"] button', 'Update 1 Records')
      await write
      const stored = await api.request('GET', `/api/v1/tasks/${tasks.other}/`)
      fail('the instant', Date.parse(stored.due_date), Date.parse('2027-07-20T04:00:00Z'))
    })

    if (isAdmin) {
      await step('Settings → Defaults: a Date Format changed there shows on the deals without a page load', async () => {
        await page.goto(`${BASE}/settings/defaults`, { waitUntil: 'domcontentloaded' })
        // The select is drawn before its options have been read.
        await page.waitForSelector('[data-testid="setting-date_format"] select option[value="mm-dd-yyyy"]', { timeout: 15000 })
        await page.evaluate(() => (window.sameLoad = true))
        await page.select('[data-testid="setting-date_format"] select', 'mm-dd-yyyy')
        const reread = waitFor('POST', '/api/v1/boot/')
        await clickText('button', 'Update')
        await reread
        // In the app, as its own links move: no page load.
        await page.evaluate((path) => {
          history.pushState({}, '', path)
          window.dispatchEvent(new PopStateEvent('popstate'))
        }, dealList)
        await page.waitForFunction(() => document.querySelector('table')?.innerText.includes('02-28-2027'), { timeout: 15000 })
        if (!(await page.evaluate(() => window.sameLoad))) throw new Error('the page loaded again')
      })
    }

    // ---------------------------------------------------------------- the defaults again
    await step("the formats and the user's zone put back: the same screens show the defaults", async () => {
      await restoreSystemSettings(api, systemBefore)
      await restoreUser(api, me, userBefore)
      const boot = await bootDates(mine)
      if (boot.dateFormat !== 'yyyy-mm-dd' || boot.timeFormat !== 'HH:mm:ss' || boot.user !== 'UTC') {
        throw new Error(`the instance's own settings are ${JSON.stringify(boot)}; the seed's are expected here`)
      }
      await open(taskList)
      const row = (await rowTexts()).find((text) => text.includes(`${tag} due`))
      if (!row?.includes('1 Mar, 03:30 am')) throw new Error(`the row reads "${row}"`)
      await openTask()
      await waitValue(dialogInput('due_date'), '2027-03-01 03:30:42')
      await openDeal('data')
      await waitValue(closedDate, '2027-02-28')
      await waitValue('[data-testid="data-tab"] [data-field="closed_date"] input', '2027-02-28')
      await shot(page, 'dates-defaults')
    })
  } finally {
    await step("remove the test records; the formats, the user's zone and views as they were", async () => {
      await page.emulateTimezone(null)
      await runOwnCleanups(forgets)
      await api?.close()
      await mine?.close()
    })
  }
}
