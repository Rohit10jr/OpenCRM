/**
 * The leads list on backend_v2, per user (`react/lists-1`): the rows the user may see, the
 * default columns, a status's colour, sort, filters (in the URL, through a reload), a quick
 * filter, adding, removing and resizing a column (through a reload), the Like column, Load
 * More and the page sizes, opening a lead, and Create Lead with its errors.
 *
 * Its data is made through the API as Administrator (`leads-data.mjs`) and removed at the
 * end, and at the start of the next run when this one stops early. Columns, and a filter or
 * sort chosen on the list (not one the address carries), are saved on the user's own standard
 * view; the group starts it from no filter, the default sort and the default columns, leaves it
 * so after each step, and puts it back as it found it.
 */
import { VERIFY_USERS } from '../config.mjs'
import { addCleanup } from '../cleanup.mjs'
import {
  LEAD_PREFIX,
  apiSession,
  createTestLeads,
  listTestLeads,
  removeTestLeads,
} from '../leads-data.mjs'

export const name = 'lists-leads'
export const signedIn = true

const LIST = '/leads/view'
const DEFAULT_HEADERS = [
  'Full Name',
  'Organization',
  'Status',
  'Email',
  'Mobile No.',
  'Assigned To',
  'Last Modified',
]
/** `lead-statuses`' colours for the statuses the data uses. */
const STATUS_COLOURS = { New: 'gray', Contacted: 'orange', Nurture: 'blue', Qualified: 'green' }
const OWNERS = {
  salesUser: VERIFY_USERS['sales-user'].username,
  salesManager: VERIFY_USERS['sales-manager'].username,
}
const STANDARD_VIEW_ROUTE = '/api/v1/view-settings/standard-view/'
const CREATE_ROUTE = '/api/v1/leads/'

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const filterParam = (filters) => `filters=${encodeURIComponent(JSON.stringify(filters))}`
const OUR_LEADS = [{ fieldname: 'lead_name', operator: 'like', value: LEAD_PREFIX }]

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
  const total = () =>
    page.$eval('[data-testid="total-count"]', (el) => Number(el.innerText)).catch(() => 0)
  const shownNames = () =>
    page.$$eval('table tbody tr td:nth-child(2)', (tds) => tds.map((td) => td.innerText.trim().split('\n').pop().trim()))
  const headers = () =>
    page.$$eval('table thead th:not([data-filler])', (ths) => ths.slice(1).map((th) => th.innerText.trim()))
  const open = async (path) => {
    await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' })
    await settled()
  }
  const clickText = (selector, text) =>
    page.evaluate(
      (sel, label) => {
        const element = [...document.querySelectorAll(sel)].find(
          (el) => el.innerText.trim() === label,
        )
        if (!element) throw new Error(`no ${sel} reading "${label}"`)
        element.click()
      },
      selector,
      text,
    )
  /** Pick a field from the open field picker (`FieldPicker`). */
  const pickField = async (fieldname) => {
    const option = `[data-field-picker] [data-value="${fieldname}"]`
    await page.waitForSelector(option, { timeout: 5000 })
    await page.click(option)
  }
  const listCount = async (filters) => {
    const answer = await apiAsUser(
      'GET',
      `/api/v1/leads/list-view/?${filterParam(filters)}&default_filters=${encodeURIComponent('{"converted":0}')}`,
    )
    return answer.total_count
  }

  // ------------------------------------------------------------------ data
  let expected = []
  let api = null
  let forget = () => {}
  await step('set up 40 ZZ verify leads for three owners (API, Administrator)', async () => {
    api = await apiSession(BASE, admin)
    await removeTestLeads(api)
    forget = addCleanup('the ZZ verify leads', async () => {
      const cleaner = await apiSession(BASE, admin)
      try {
        await removeTestLeads(cleaner)
      } finally {
        await cleaner.close()
      }
    })
    await createTestLeads(api, OWNERS)
    const all = await listTestLeads(api)
    // The security model (`backend_v2/sales/permissions.py`): a Sales User lists the leads
    // they own or are assigned; a Sales Manager outside the hierarchy and Administrator all.
    expected = isSalesUser ? all.filter((lead) => lead.lead_owner === user.username) : all
    console.log(`        ${all.length} leads made; this user should see ${expected.length}`)
  })

  // The user's standard view of the leads list, which the filter, sort and column steps write;
  // put back at the end (or removed, when there was none).
  let standardBefore = null
  await step('note the user’s own standard view of the leads list and start it unfiltered', async () => {
    await open(LIST)
    const views = await apiAsUser('GET', `/api/v1/views/?doctype=${encodeURIComponent('CRM Lead')}`)
    standardBefore =
      views.find(
        (view) => view.user_id === user.username && view.is_standard && view.dt === 'CRM Lead' && (view.type || 'list') === 'list',
      ) ?? null
    if (standardBefore) {
      // Start from the default columns, no filter and the default sort, so the steps read what
      // the doctype gives.
      await apiAsUser('POST', STANDARD_VIEW_ROUTE, {
        view: {
          ...standardBefore,
          name: undefined,
          doctype: 'CRM Lead',
          columns: '',
          rows: '',
          load_default_columns: true,
          filters: {},
          order_by: '',
        },
      })
    }
    console.log(
      `        ${standardBefore ? `view ${standardBefore.name}: its filters, sort and columns cleared for the run` : 'none, so no stored filter'}`,
    )
  })

  try {
    // ---------------------------------------------------------------- rows
    await step('the list shows the rows this user may see, as the API counts them', async () => {
      await open(LIST)
      const shown = await total()
      const counted = await listCount({})
      console.log(`        ${shown} rows shown, the API counts ${counted} for this user`)
      if (shown !== counted) throw new Error(`the list shows ${shown}, the API counts ${counted}`)
      await shot(page, 'leads-list')

      await open(`${LIST}?${filterParam(OUR_LEADS)}`)
      await clickText('[data-testid="list-footer"] button', '100')
      await settled()
      const names = await shownNames()
      const want = expected.map((lead) => lead.lead_name).sort()
      const got = [...names].sort()
      if (JSON.stringify(got) !== JSON.stringify(want)) {
        const extra = got.filter((n) => !want.includes(n))
        throw new Error(`rows differ from the security model: ${got.length} shown, ${want.length} expected; not expected: ${extra.join(', ')}`)
      }
      if (isSalesUser && got.some((n) => !n.endsWith(user.username.split('@')[0]))) {
        throw new Error('a Sales User sees a lead another user owns')
      }
      console.log(`        the ${got.length} ZZ verify rows are exactly the ones the model allows`)
    })

    await step('every default column header is present', async () => {
      await open(LIST)
      const got = await headers()
      if (JSON.stringify(got) !== JSON.stringify(DEFAULT_HEADERS)) {
        throw new Error(`headers ${JSON.stringify(got)}`)
      }
    })

    await step('a status cell shows its status’s colour', async () => {
      await open(`${LIST}?${filterParam(OUR_LEADS)}`)
      const dots = await page.$$eval('[data-status-color]', (els) =>
        els.map((el) => ({ status: el.nextElementSibling?.innerText.trim(), colour: el.dataset.statusColor, bg: getComputedStyle(el).backgroundColor })),
      )
      if (!dots.length) throw new Error('no status cell')
      for (const dot of dots) {
        if (STATUS_COLOURS[dot.status] && STATUS_COLOURS[dot.status] !== dot.colour) {
          throw new Error(`${dot.status} drawn ${dot.colour}`)
        }
      }
      const contacted = dots.find((dot) => dot.status === 'Contacted')
      if (!contacted || contacted.bg === 'rgba(0, 0, 0, 0)') throw new Error('Contacted has no coloured dot')
      console.log(`        Contacted: ${contacted.colour} (${contacted.bg})`)
    })

    // ---------------------------------------------------------------- sort
    await step('sorting by a field changes the first row and the URL', async () => {
      await open(`${LIST}?${filterParam(OUR_LEADS)}`)
      const before = (await shownNames())[0]
      await page.click('[data-testid="sort-button"]')
      await pickField('lead_name')
      await page.waitForFunction(() => new URLSearchParams(location.search).get('order_by') === 'lead_name asc', { timeout: 8000 })
      await settled()
      const ascending = await shownNames()
      if (ascending[0] === before) throw new Error(`the first row stayed ${before}`)
      if ([...ascending].sort().join() !== ascending.join()) throw new Error('rows are not in name order')
      // The direction toggle beside the sorted field's label.
      await page.click('button[aria-label="Ascending"]')
      await page.waitForFunction(() => new URLSearchParams(location.search).get('order_by') === 'lead_name desc', { timeout: 8000 })
      await settled()
      const descending = await shownNames()
      console.log(`        first row ${before} -> ${ascending[0]} (asc) -> ${descending[0]} (desc)`)
      if (descending[0] === ascending[0]) throw new Error('descending did not change the first row')
      await shot(page, 'leads-list-sorted')
      await page.click('[data-testid="sort-button"]')
      const saved = (holds) =>
        page.waitForResponse(
          (r) => r.url().includes(STANDARD_VIEW_ROUTE) && r.request().method() === 'POST' && holds(JSON.parse(r.request().postData()).view),
          { timeout: 10000 },
        )
      await Promise.all([
        saved((view) => !view.order_by),
        clickText('[data-testid="sort-popover"] button', 'Clear Sort'),
      ])
      await page.waitForFunction(() => !new URLSearchParams(location.search).get('order_by'), { timeout: 8000 })
      // Without a sort the Sort button is narrower, and the filter buttons beside it move: a click
      // aimed before that lands on Filter.
      await page.waitForFunction(() => !document.querySelector('button[aria-label="Ascending"], button[aria-label="Descending"]'), { timeout: 8000 })
      await settled()
      // The sort was saved with the filters on screen, the address's among them: clear those
      // too, so the list opens as it did.
      await Promise.all([
        saved((view) => !Object.keys(view.filters).length),
        page.click('button[aria-label="Clear All Filters"]'),
      ])
      await page.waitForFunction(() => !new URLSearchParams(location.search).get('filters'), { timeout: 8000 })
      await settled()
    })

    // ---------------------------------------------------------------- filters
    await step('filters (text like, select equals) narrow the rows, sit in the URL and survive a reload', async () => {
      await open(LIST)
      const unfiltered = await total()
      await page.click('[data-testid="filter-button"]')
      await clickText('[data-testid="filter-popover"] button', 'Add Filter')
      await pickField('lead_name')
      await page.waitForSelector('[data-filter-row="lead_name"] input[aria-label="Value"]', { timeout: 5000 })
      await page.type('[data-filter-row="lead_name"] input[aria-label="Value"]', LEAD_PREFIX)
      await page.keyboard.press('Enter')
      await page.waitForFunction(() => (new URLSearchParams(location.search).get('filters') || '').includes('lead_name'), { timeout: 8000 })
      await settled()
      const byName = await total()
      if (byName !== expected.length) throw new Error(`name like: ${byName} rows, expected ${expected.length}`)

      await clickText('[data-testid="filter-popover"] button', 'Add Filter')
      await pickField('no_of_employees')
      await page.waitForSelector('[data-filter-row="no_of_employees"] select[aria-label="Value"]', { timeout: 5000 })
      await page.select('[data-filter-row="no_of_employees"] select[aria-label="Value"]', '51-200')
      await page.waitForFunction(() => (new URLSearchParams(location.search).get('filters') || '').includes('51-200'), { timeout: 8000 })
      await settled()
      const both = await total()
      const want = expected.filter((lead) => lead.no_of_employees === '51-200').length
      console.log(`        ${unfiltered} rows; name like "${LEAD_PREFIX}": ${byName}; and 51-200 employees: ${both}`)
      if (both !== want) throw new Error(`with 51-200 employees: ${both} rows, expected ${want}`)
      await shot(page, 'leads-list-filtered')
      await page.keyboard.press('Escape')

      const url = await page.evaluate(() => location.search)
      await page.reload({ waitUntil: 'domcontentloaded' })
      await settled()
      if ((await page.evaluate(() => location.search)) !== url) throw new Error('the URL changed on reload')
      if ((await total()) !== both) throw new Error(`after a reload: ${await total()} rows`)

      await page.click('button[aria-label="Clear All Filters"]')
      await page.waitForFunction(() => !new URLSearchParams(location.search).get('filters'), { timeout: 8000 })
      await settled()
      if ((await total()) !== unfiltered) throw new Error(`cleared: ${await total()} rows, expected ${unfiltered}`)
    })

    await step('a quick filter narrows the rows', async () => {
      await open(LIST)
      const lead = expected[5]
      await page.waitForSelector('[data-quick-filter="email"] input', { timeout: 10000 })
      await page.type('[data-quick-filter="email"] input', lead.email)
      // Applied 500 ms after typing stops.
      await page.waitForFunction(() => (new URLSearchParams(location.search).get('filters') || '').includes('email'), { timeout: 8000 })
      await settled()
      const names = await shownNames()
      if (names.length !== 1 || names[0] !== lead.lead_name) throw new Error(`rows: ${names.join(', ')}`)
      const input = await page.$('[data-quick-filter="email"] input')
      await input.evaluate((el) => el.select())
      await page.keyboard.press('Backspace')
      await page.waitForFunction(() => !new URLSearchParams(location.search).get('filters'), { timeout: 8000 })
    })

    await step(`Customize Quick Filters is ${isSalesUser ? 'not ' : ''}offered (managers only, as Vue)`, async () => {
      await open(LIST)
      // More Options is everyone's since it holds Export (`react/lists-5`); the item is not.
      const more = await page.$('button[aria-label="More Options"]')
      if (!more) throw new Error('no More Options')
      await more.click()
      await page.waitForSelector('[role="menuitem"]', { timeout: 5000 })
      const items = await page.$$eval('[role="menuitem"]', (els) => els.map((el) => el.innerText.trim()))
      if (isSalesUser) {
        if (items.includes('Customize Quick Filters')) throw new Error(`a Sales User is offered ${items.join(', ')}`)
        await page.keyboard.press('Escape')
        return
      }
      await clickText('[role="menuitem"]', 'Customize Quick Filters')
      await page.waitForSelector('[data-testid="quick-filter-editor"] [data-quick-filter-chip]', { timeout: 5000 })
      const chips = await page.$$eval('[data-quick-filter-chip]', (els) => els.map((el) => el.dataset.quickFilterChip))
      console.log(`        editor shows ${chips.join(', ')}; closed without saving`)
      await page.click('[data-testid="quick-filter-editor"] button[aria-label="Close"]')
      await page.waitForSelector('[data-testid="quick-filters"]', { timeout: 5000 })
    })

    // ---------------------------------------------------------------- columns
    await step('add a column, see it after a reload, remove it', async () => {
      await open(LIST)
      await page.click('[data-testid="columns-button"]')
      await clickText('[data-testid="columns-popover"] button', 'Add Column')
      await pickField('website')
      await page.waitForFunction(() => [...document.querySelectorAll('table thead th')].some((th) => th.innerText.trim() === 'Website'), { timeout: 10000 })
      await page.keyboard.press('Escape')
      await page.reload({ waitUntil: 'domcontentloaded' })
      await settled()
      if (!(await headers()).includes('Website')) throw new Error('Website is gone after a reload')
      // The added column is the last one, past the right edge at 1440px as in Vue: scroll the
      // list sideways until its header is in view, then take the picture.
      await page.evaluate(() => {
        const th = [...document.querySelectorAll('table thead th')].find((el) => el.innerText.trim() === 'Website')
        th.scrollIntoView({ block: 'nearest', inline: 'end' })
      })
      await sleep(300)
      const inView = await page.evaluate(() => {
        const th = [...document.querySelectorAll('table thead th')].find((el) => el.innerText.trim() === 'Website')
        const box = th.getBoundingClientRect()
        const body = document.querySelector('[data-testid="list-body"]').getBoundingClientRect()
        return box.left >= body.left && box.right <= body.right + 1
      })
      if (!inView) throw new Error('the Website header is not in view')
      await shot(page, 'leads-list-columns')
      await page.click('[data-testid="columns-button"]')
      await page.click('button[aria-label="Remove Website"]')
      await page.waitForFunction(() => ![...document.querySelectorAll('table thead th')].some((th) => th.innerText.trim() === 'Website'), { timeout: 10000 })
      await page.keyboard.press('Escape')
      await page.reload({ waitUntil: 'domcontentloaded' })
      await settled()
      if ((await headers()).includes('Website')) throw new Error('Website is back after a reload')
    })

    await step('drag a column to another place in Columns, see the order after a reload, drag it back', async () => {
      await open(LIST)
      /** `ColumnSettings.vue`'s drag: the second column dropped on the third's row, and back. */
      const drag = async (from, to) => {
        await page.click('[data-testid="columns-button"]')
        await page.waitForSelector('[data-column-row]', { timeout: 5000 })
        // In two parts: the row remembers what is dragged on a render, before the drop reads it.
        const fire = (index, types) =>
          page.evaluate(
            (i, kinds) => {
              const row = document.querySelectorAll('[data-column-row]')[i]
              window.__dragTransfer ??= new DataTransfer()
              for (const type of kinds) {
                row.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: window.__dragTransfer }))
              }
            },
            index,
            types,
          )
        await fire(from, ['dragstart'])
        await sleep(200)
        await fire(to, ['dragover', 'drop'])
        await fire(from, ['dragend'])
        await sleep(200)
        await page.keyboard.press('Escape')
      }
      const was = await headers()
      await drag(1, 2)
      const moved = [was[0], was[2], was[1], ...was.slice(3)]
      await page.waitForFunction((want) => [...document.querySelectorAll('table thead th:not([data-filler])')].slice(1).map((th) => th.innerText.trim()).join('|') === want, { timeout: 10000 }, moved.join('|'))
      await page.reload({ waitUntil: 'domcontentloaded' })
      await settled()
      if ((await headers()).join('|') !== moved.join('|')) throw new Error(`after a reload: ${(await headers()).join(', ')}`)
      console.log(`        ${was[1]} after ${was[2]}, kept after a reload`)
      await drag(2, 1)
      await page.waitForFunction((want) => [...document.querySelectorAll('table thead th:not([data-filler])')].slice(1).map((th) => th.innerText.trim()).join('|') === want, { timeout: 10000 }, was.join('|'))
      await settled()
    })

    await step('the Like column likes a lead, and its header shows only liked leads', async () => {
      await open(`${LIST}?${filterParam(OUR_LEADS)}`)
      await page.click('[data-testid="columns-button"]')
      await clickText('[data-testid="columns-popover"] button', 'Add Column')
      await pickField('_liked_by')
      await page.waitForSelector('table tbody tr:first-child button[aria-label="Like"]', { timeout: 10000 })
      await page.keyboard.press('Escape')
      // The column shows as it is chosen; the rows are drawn again when the list has answered.
      await settled()
      const liked = (await shownNames())[0]
      await page.click('table tbody tr:first-child button[aria-label="Like"]')
      await page.waitForSelector('table tbody tr:first-child button[aria-label="Unlike"]', { timeout: 10000 })
      await page.click('button[aria-label="Liked by me"]')
      await page.waitForFunction(() => (new URLSearchParams(location.search).get('filters') || '').includes('_liked_by'), { timeout: 8000 })
      await settled()
      const names = await shownNames()
      if (names.length !== 1 || names[0] !== liked) throw new Error(`liked by me: ${names.join(', ')}`)
      console.log(`        liked ${liked}; the heart filter shows it alone`)
      await page.click('table tbody tr:first-child button[aria-label="Unlike"]')
      await page.waitForSelector('[data-testid="list-empty"]', { timeout: 10000 })
      await page.click('button[aria-label="Clear All Filters"]')
      await settled()
      await page.click('[data-testid="columns-button"]')
      await page.click('button[aria-label="Remove Like"]')
      await page.waitForFunction(() => !document.querySelector('button[aria-label="Liked by me"]'), { timeout: 10000 })
      await page.keyboard.press('Escape')
    })

    await step('resize a column and see the width after a reload; Reset to Default', async () => {
      await open(LIST)
      const widthOf = () => page.$eval('table thead th:nth-child(2)', (th) => th.getBoundingClientRect().width)
      const before = await widthOf()
      const handle = await page.$('table thead th:nth-child(2) [aria-label="Resize column"]')
      const box = await handle.boundingBox()
      const saved = page.waitForResponse((r) => r.url().includes(STANDARD_VIEW_ROUTE) && r.request().method() === 'POST', { timeout: 10000 })
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      await page.mouse.down()
      await page.mouse.move(box.x + 80, box.y + box.height / 2, { steps: 8 })
      await page.mouse.up()
      await saved
      await page.reload({ waitUntil: 'domcontentloaded' })
      await settled()
      const after = await widthOf()
      console.log(`        ${Math.round(before)}px -> ${Math.round(after)}px after a reload`)
      if (Math.abs(after - before - 80) > 6) throw new Error(`width ${before} -> ${after}`)
      await page.click('[data-testid="columns-button"]')
      await clickText('[data-testid="columns-popover"] button', 'Reset to Default')
      await page.waitForFunction((was) => Math.abs(document.querySelector('table thead th:nth-child(2)').getBoundingClientRect().width - was) < 2, { timeout: 10000 }, before)
      await page.keyboard.press('Escape')
    })

    // ---------------------------------------------------------------- paging
    await step('Load More and the page sizes page as Vue does', async () => {
      await open(`${LIST}?${filterParam(OUR_LEADS)}`)
      const rows = () => page.$$eval('table tbody tr', (trs) => trs.length)
      const footer = () => page.$eval('[data-testid="list-count"]', (el) => el.innerText.replace(/\s+/g, ' '))
      if ((await rows()) !== 20) throw new Error(`${await rows()} rows on the first page`)
      if ((await footer()) !== `20 of ${expected.length}`) throw new Error(`footer "${await footer()}"`)
      await clickText('[data-testid="list-footer"] button', 'Load More')
      await page.waitForFunction((n) => document.querySelectorAll('table tbody tr').length === n, { timeout: 10000 }, Math.min(40, expected.length))
      await settled()
      console.log(`        20 -> ${await rows()} rows (${await footer()})`)
      if (await page.$('xpath/.//button[normalize-space()="Load More"]')) throw new Error('Load More still offered')
      // A page size sets both lengths; choosing the one already chosen does nothing, as
      // frappe-ui's TabButtons emit no change for it.
      await clickText('[data-testid="list-footer"] button', '50')
      await page.waitForFunction((n) => document.querySelectorAll('table tbody tr').length === n, { timeout: 10000 }, Math.min(50, expected.length))
      await clickText('[data-testid="list-footer"] button', '20')
      await page.waitForFunction(() => document.querySelectorAll('table tbody tr').length === 20, { timeout: 10000 })
    })

    await step('clicking a row opens the lead', async () => {
      await open(`${LIST}?${filterParam(OUR_LEADS)}`)
      await page.click('table tbody tr:first-child td:nth-child(2)')
      await page.waitForFunction(() => /^\/leads\/CRM-LEAD-/.test(location.pathname), { timeout: 10000 })
      console.log(`        ${await page.evaluate(() => location.pathname)}`)
    })

    // ---------------------------------------------------------------- create
    const createdName = `${LEAD_PREFIX} Created ${user.key}`
    await step('Create Lead shows its errors, then makes the lead and opens it', async () => {
      await open(LIST)
      const before = await total()
      await clickText('header button', 'Create')
      await page.waitForFunction(() => document.querySelector('[role="dialog"] h2')?.innerText === 'Create Lead', { timeout: 10000 })
      await page.waitForFunction(() => !document.querySelector('[role="dialog"]').innerText.includes('Loading…'), { timeout: 10000 })
      await shot(page, 'leads-create-modal')

      const input = async (label) => {
        const [element] = await page.$$(`xpath/.//div[@role="dialog"]//label[normalize-space(text())="${label}"]/following::input[1]`)
        if (!element) throw new Error(`no ${label} input`)
        return element
      }
      const submit = () => clickText('[role="dialog"] button', 'Create')
      const errorText = () => page.$eval('[role="dialog"] p.text-red-600', (el) => el.innerText).catch(() => '')

      // Vue's own check, before anything is sent.
      await submit()
      await page.waitForFunction(() => document.querySelector('[role="dialog"] p.text-red-600')?.innerText === 'First Name is mandatory', { timeout: 5000 })

      // The backend's refusal, in its words: an address Vue's check lets through.
      await (await input('First Name')).type(createdName)
      const email = await input('Email')
      await email.type('x@')
      await page.keyboard.press('Tab')
      await submit()
      await page.waitForFunction(() => document.querySelector('[role="dialog"] p.text-red-600')?.innerText.includes('not a valid Email Address'), { timeout: 10000 })
      console.log(`        the backend said: ${await errorText()}`)
      await shot(page, 'leads-create-error')

      await email.evaluate((el) => el.select())
      await email.type(`zz-created-${user.key}@example.com`)
      await page.keyboard.press('Tab')
      await submit()
      await page
        .waitForFunction(() => /^\/leads\/CRM-LEAD-/.test(location.pathname), { timeout: 15000 })
        .catch(async () => {
          throw new Error(`the lead did not open; the form says "${await errorText()}"`)
        })
      console.log(`        created and opened ${await page.evaluate(() => location.pathname)}`)

      await open(LIST)
      if ((await total()) !== before + 1) throw new Error(`${await total()} rows, expected ${before + 1}`)
      await open(`${LIST}?${filterParam([{ fieldname: 'lead_name', operator: 'like', value: createdName }])}`)
      const names = await shownNames()
      if (names.length !== 1 || !names[0].startsWith(createdName)) throw new Error(`rows: ${names.join(', ')}`)
      await shot(page, 'leads-list-after-create')
    }, { expect: [{ status: 417, path: CREATE_ROUTE }] })
  } finally {
    // ---------------------------------------------------------------- clean up
    await step('put the user’s standard view back', async () => {
      const views = await apiAsUser('GET', `/api/v1/views/?doctype=${encodeURIComponent('CRM Lead')}`)
      const now = views.find(
        (view) => view.user_id === user.username && view.is_standard && view.dt === 'CRM Lead' && (view.type || 'list') === 'list',
      )
      if (standardBefore) {
        await apiAsUser('POST', STANDARD_VIEW_ROUTE, { view: { ...standardBefore, name: undefined, doctype: 'CRM Lead' } })
      } else if (now) {
        await apiAsUser('DELETE', `/api/v1/view-settings/${now.name}/`)
      }
    })
    await step('remove the ZZ verify leads (API, Administrator)', async () => {
      const cleaner = api ?? (await apiSession(BASE, admin))
      try {
        const removed = await removeTestLeads(cleaner)
        const left = (await listTestLeads(cleaner)).length
        console.log(`        removed ${removed}; ${left} left`)
        if (left) throw new Error(`${left} ZZ verify leads left`)
        forget()
      } finally {
        await cleaner.close()
      }
    })
  }
}
