/**
 * The products table on a lead and a deal, and the probability that follows a deal's status,
 * on backend_v2, per user (`react/records-4`): `Controls/Grid.vue` and `GridRowModal.vue` in the
 * Data tab (`Activities/DataFields.vue`), with the shipped Product Details Script and
 * Forecasting Script built in (`src/record/products.ts`, `src/record/forecasting.ts`).
 *
 * Each user gets their own `ZZ verify Prod …` data, made through the API as Administrator: two
 * products, an organization, a deal and a lead owned by the user. The stock lead's Data Fields
 * layout has no products; the group adds the products table and the two totals to it for its
 * run and writes the stored layout back at the end (as `records-lead` does with the side panel,
 * DEVIATIONS 17). Forecasting is turned on through the API for its own step and set back to what
 * it was, also when a step fails.
 *
 * backend_v2 serves no product rate lookup (`get_product_rate_details`, which the script calls
 * when a product is chosen), so a row's Product Name and Rate are typed, as they would have to
 * be in Vue on this backend. And a row whose Discount % was never touched is sent with `''`,
 * which backend_v2 answers with a 500: each row here gets a discount, 0 included.
 *
 * Steps: the lead's like button is named Like and Unlike; an .ico is refused as the lead's image
 * and nothing is uploaded; the lead's image is uploaded private; the Data tab's Lead Owner shows
 * the person, as the side panel does;
 * on the lead, two rows with product, quantity, rate and discount: each row's amounts and the
 * totals on screen equal the built-in arithmetic before the save, and after a save and a
 * reload equal the API's stored numbers, which equal the arithmetic to the cent; a quantity
 * changed moves the totals before saving; a row deleted; a row with no Product Name is refused
 * with the backend's message and nothing is lost; a row with no product saves; on the deal the
 * same rows, a drag that reorders them, saved in that order; the status moves with forecasting
 * off and the probability follows; with forecasting on a deal with no expected value or date is
 * refused with the backend's message, and with them the probability follows again.
 */
import { writeFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { VERIFY_USERS } from '../config.mjs'
import { addCleanup, runOwnCleanups } from '../cleanup.mjs'
import { LEAD_PREFIX, apiSession } from '../leads-data.mjs'
import { productTotals, rowAmounts } from '../../../src/record/products.ts'
import { formatCurrency } from '../../../src/lib/numberFormat.ts'

export const name = 'records-products'
export const signedIn = true

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const q = (value) => encodeURIComponent(typeof value === 'string' ? value : JSON.stringify(value))
const enc = encodeURIComponent
const PROD = `${LEAD_PREFIX} Prod`
const LEAD_LAYOUT = '/api/v1/fields-layouts/CRM%20Lead-Data%20Fields/'
const SETTINGS = '/api/v1/crm-settings/'

/** A 2×2 red PNG. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==',
  'base64',
)

const listNames = async (api, resource, filters) =>
  ((await api.request('GET', `/api/v1/${resource}/?filters=${q(filters)}&fields=${q(['name'])}&limit_page_length=0`)) ?? []).map(
    (row) => row.name,
  )

/** Remove this group's own records only (`ZZ verify Prod …`): deals, leads, products, organizations. */
async function removeOwnRecords(api) {
  const like = (field) => ({ [field]: ['like', `${PROD}%`] })
  for (const [resource, filters] of [
    ['deals', like('organization')],
    ['leads', like('first_name')],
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
  for (const product of await listNames(api, 'products', like('product_code'))) {
    await api.request('DELETE', `/api/v1/products/${enc(product)}/`)
  }
  for (const org of await listNames(api, 'organizations', like('organization_name'))) {
    await api.request('DELETE', `/api/v1/organizations/${enc(org)}/`)
  }
}

export async function run(ctx) {
  const { page, BASE, step, shot, user, userFor } = ctx
  const admin = userFor('administrator')
  const isAdmin = user.key === 'administrator'
  const me = isAdmin ? 'Administrator' : VERIFY_USERS[user.key].username
  const tag = (label) => `${PROD} ${label} ${user.key}`
  const imageFile = path.join(os.tmpdir(), `zz-verify-prod-${user.key}-${process.pid}.png`)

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
  const waitForToast = (fragment, timeout = 15000) =>
    page.waitForFunction(
      (text) => [...document.querySelectorAll('[data-sonner-toast]')].some((t) => t.innerText.includes(text)),
      { timeout },
      fragment,
    )
  const dismissToasts = () =>
    page.evaluate(() => document.querySelectorAll('[data-sonner-toast] button[aria-label="Close toast"]').forEach((b) => b.click()))
  /** A response to wait for; one a failed step never awaits does not end the run. */
  const waitFor = (method, fragment) => {
    const response = page.waitForResponse((r) => r.request().method() === method && r.url().includes(fragment), {
      timeout: 20000,
    })
    response.catch(() => {})
    return response
  }
  const settled = async () => {
    await page.waitForSelector('[data-testid="side-panel"] [data-field]', { timeout: 20000 })
    await page.waitForFunction(() => !document.body.innerText.includes('Loading...'), { timeout: 20000 })
    await sleep(400)
  }
  /** The record's Data tab, with its grid drawn. */
  const openData = async (route) => {
    // A load of its own: a change of the address's hash alone would not reload the screen.
    await page.goto(`${BASE}${route}`, { waitUntil: 'domcontentloaded' })
    await page.reload({ waitUntil: 'domcontentloaded' })
    await settled()
    await page.click('[data-tab="data"]')
    await page.waitForSelector('[data-testid="data-tab"] [data-testid="grid-products"]', { timeout: 20000 })
    await sleep(300)
  }
  const grid = '[data-testid="data-tab"] [data-testid="grid-products"]'
  const rowSel = (n) => `${grid} [data-row="${n}"]`
  const rowCount = () => page.$$eval(`${grid} [data-row]`, (rows) => rows.length)
  /** Click an input, select all of it, type the text and press Enter. */
  const typeInto = async (selector, text) => {
    const input = await page.waitForSelector(selector, { timeout: 5000 })
    await input.click()
    await page.keyboard.down('Control')
    await page.keyboard.press('KeyA')
    await page.keyboard.up('Control')
    await page.keyboard.press('Backspace')
    if (text) await input.type(text)
    await page.keyboard.press('Enter')
    await sleep(150)
  }
  const clickButton = (scope, label) =>
    page.evaluate(
      (root, text) => {
        const button = [...document.querySelectorAll(`${root} button`)].find((b) => b.innerText.trim() === text)
        if (!button) throw new Error(`no ${text} button`)
        button.click()
      },
      scope,
      label,
    )
  const pickProduct = async (n, product) => {
    await page.click(`${rowSel(n)} [data-cell="product_code"] button`)
    await page.waitForSelector('[data-radix-popper-content-wrapper] input', { timeout: 5000 })
    await page.type('[data-radix-popper-content-wrapper] input', product)
    await page.waitForFunction(
      (wanted) => [...document.querySelectorAll('[data-radix-popper-content-wrapper] li button')].some((b) => b.innerText.includes(wanted)),
      { timeout: 10000 },
      product,
    )
    await page.evaluate(
      (wanted) => [...document.querySelectorAll('[data-radix-popper-content-wrapper] li button')].find((b) => b.innerText.includes(wanted)).click(),
      product,
    )
    await page.waitForFunction(
      (sel, wanted) => document.querySelector(sel)?.innerText.includes(wanted),
      { timeout: 5000 },
      `${rowSel(n)} [data-cell="product_code"]`,
      product,
    )
  }
  const dialog = '[data-testid="grid-row-dialog"]'
  const openRow = async (n) => {
    await page.click(`${rowSel(n)} button[aria-label="Edit Row"]`)
    await page.waitForSelector(`${dialog} [data-field="product_name"] input`, { timeout: 10000 })
    await sleep(200)
  }
  const closeRow = async () => {
    await page.keyboard.press('Escape')
    await page.waitForFunction((sel) => !document.querySelector(sel), { timeout: 5000 }, dialog)
  }
  const dialogValue = (field) => page.$eval(`${dialog} [data-field="${field}"] input`, (input) => input.value)
  const totalsShown = async () => ({
    total: await page.$eval('[data-testid="data-tab"] [data-field="total"] input', (i) => i.value),
    net_total: await page.$eval('[data-testid="data-tab"] [data-field="net_total"] input', (i) => i.value),
  })
  const notSaved = () => page.$eval('[data-testid="data-tab"]', (el) => el.innerText.includes('Not Saved'))

  let defaults = {}
  const money = (value) => formatCurrency(value, defaults, 'USD')

  /** Fill row `n`: product chosen, rate in its cell, then name, quantity and discount in Editing Row. */
  const fillRow = async (n, row) => {
    if (row.product) await pickProduct(n, row.product)
    await typeInto(`${rowSel(n)} [data-cell="rate"] input`, String(row.rate))
    await openRow(n)
    await typeInto(`${dialog} [data-field="product_name"] input`, row.product_name)
    await typeInto(`${dialog} [data-field="qty"] input`, String(row.qty))
    await typeInto(`${dialog} [data-field="discount_percentage"] input`, String(row.discount_percentage))
    await sleep(200)
    const expected = rowAmounts(row)
    const amount = await dialogValue('amount')
    if (amount !== money(expected.amount)) throw new Error(`row ${n} Amount shows "${amount}", expected "${money(expected.amount)}"`)
    if (row.discount_percentage) {
      const net = await dialogValue('net_amount')
      const discount = await dialogValue('discount_amount')
      if (net !== money(expected.net_amount)) throw new Error(`row ${n} Net Amount shows "${net}", expected "${money(expected.net_amount)}"`)
      if (discount !== money(expected.discount_amount)) {
        throw new Error(`row ${n} Discount Amount shows "${discount}", expected "${money(expected.discount_amount)}"`)
      }
    }
    await closeRow()
  }
  const expectTotals = async (rows, label) => {
    const totals = productTotals(rows.map((row) => ({ ...row, ...rowAmounts(row) })))
    const shown = await totalsShown()
    if (shown.total !== money(totals.total) || shown.net_total !== money(totals.net_total)) {
      throw new Error(`${label}: totals shown ${shown.total} / ${shown.net_total}, expected ${money(totals.total)} / ${money(totals.net_total)}`)
    }
    return totals
  }
  const saveData = async (route) => {
    const saved = waitFor('PATCH', route)
    await clickButton('[data-testid="data-tab"]', 'Save')
    const response = await saved
    if (!response.ok()) throw new Error(`the save answered ${response.status()}`)
    await waitForToast('Document updated successfully')
    await dismissToasts()
    await page.waitForFunction(() => !document.querySelector('[data-testid="data-tab"]').innerText.includes('Not Saved'), { timeout: 10000 })
  }
  /** After a reload: each row's numbers and the totals on screen equal the API's, and those equal the arithmetic to the cent. */
  const compareWithApi = async (route, rows, label) => {
    const record = (await asUser('GET', route)).message
    const stored = record.products
    if (stored.length !== rows.length) throw new Error(`${label}: the API has ${stored.length} rows, expected ${rows.length}`)
    for (const [i, row] of rows.entries()) {
      const saved = stored[i]
      const expected = rowAmounts(row)
      for (const key of ['amount', 'discount_amount', 'net_amount']) {
        // Six decimals, as the server stores them: a cent compared with toFixed(2) would read a
        // float's 69.96499999999999 as 69.96 where both show 69.97.
        if (Number(saved[key]).toFixed(6) !== expected[key].toFixed(6) || money(saved[key]) !== money(expected[key])) {
          throw new Error(`${label} row ${i + 1} ${key}: API ${saved[key]}, arithmetic ${expected[key]}`)
        }
      }
      if (saved.product_name !== row.product_name || Number(saved.qty) !== row.qty || Number(saved.rate) !== row.rate) {
        throw new Error(`${label} row ${i + 1}: API ${saved.product_name} ${saved.qty} × ${saved.rate}`)
      }
      const rate = await page.$eval(`${rowSel(i + 1)} [data-cell="rate"] input`, (input) => input.value)
      if (rate !== money(saved.rate)) throw new Error(`${label} row ${i + 1} Rate shows "${rate}", API ${saved.rate}`)
      await openRow(i + 1)
      for (const key of ['amount', 'net_amount']) {
        if (key === 'net_amount' && !row.discount_percentage) continue
        const shown = await dialogValue(key)
        if (shown !== money(saved[key])) throw new Error(`${label} row ${i + 1} ${key} shows "${shown}", API ${saved[key]}`)
      }
      await closeRow()
    }
    const totals = productTotals(rows.map((row) => ({ ...row, ...rowAmounts(row) })))
    const shown = await totalsShown()
    if (shown.total !== money(record.total) || shown.net_total !== money(record.net_total)) {
      throw new Error(`${label}: totals shown ${shown.total} / ${shown.net_total}, API ${record.total} / ${record.net_total}`)
    }
    if (
      Number(record.total).toFixed(6) !== totals.total.toFixed(6) ||
      Number(record.net_total).toFixed(6) !== totals.net_total.toFixed(6) ||
      money(record.total) !== money(totals.total) ||
      money(record.net_total) !== money(totals.net_total)
    ) {
      throw new Error(`${label}: API totals ${record.total} / ${record.net_total}, arithmetic ${totals.total} / ${totals.net_total}`)
    }
    return record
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
  const probabilityOf = async (status) =>
    Number((await asUser('GET', `/api/v1/deal-statuses/value/?fieldname=probability&filters=${q({ name: status })}`)).message.probability)
  const panelProbability = () => page.$eval('[data-testid="side-panel"] [data-field="probability"] input', (input) => input.value)

  // ------------------------------------------------------------------ data
  let api = null
  let layoutBefore = null
  let forecastingBefore = null
  const forgets = []
  const products = { a: tag('A'), b: tag('B') }
  let deal = null
  let lead = null

  await step('set up ZZ verify Prod products, a deal and a lead, and the lead’s Data layout (API, Administrator)', async () => {
    api = await apiSession(BASE, admin)
    await removeOwnRecords(api)
    forgets.push(
      addCleanup('the records-products test records', async () => {
        const cleaner = await apiSession(BASE, admin)
        try {
          await removeOwnRecords(cleaner)
        } finally {
          await cleaner.close()
        }
      }),
    )
    defaults = (await api.request('POST', '/api/v1/boot/', {}))?.sysdefaults ?? {}
    for (const [key, rate] of [['a', 19.99], ['b', 1234.56]]) {
      await api.request('POST', '/api/v1/products/', { product_code: products[key], product_name: products[key], standard_rate: rate })
    }
    const org = tag('Org')
    await api.request('POST', '/api/v1/organizations/', { organization_name: org })
    deal = (await api.request('POST', '/api/v1/deals/', { organization: org, status: 'Qualification', deal_owner: me })).name
    lead = (await api.request('POST', '/api/v1/leads/', { first_name: tag('Lead'), status: 'New', lead_owner: me })).name

    const layout = await api.request('GET', LEAD_LAYOUT)
    const sections = JSON.parse(layout.layout)
    const has = (field) => sections.some((section) => section.columns?.some((column) => column.fields.includes(field)))
    if (!has('products')) {
      layoutBefore = layout.layout
      sections.push(
        { label: 'Products', name: 'zz_verify_products', opened: true, hideLabel: true, columns: [{ name: 'zz_verify_products_col', fields: ['products'] }] },
        {
          label: 'Totals',
          name: 'zz_verify_totals',
          opened: true,
          hideLabel: true,
          hideBorder: true,
          columns: [
            { name: 'zz_verify_total', fields: ['total'] },
            { name: 'zz_verify_net_total', fields: ['net_total'] },
          ],
        },
      )
      await api.request('PATCH', LEAD_LAYOUT, { layout: JSON.stringify(sections) })
      forgets.push(
        addCleanup('the lead Data Fields layout', async () => {
          const cleaner = await apiSession(BASE, admin)
          try {
            await cleaner.request('PATCH', LEAD_LAYOUT, { layout: layoutBefore })
          } finally {
            await cleaner.close()
          }
        }),
      )
    }
    forecastingBefore = Boolean((await api.request('GET', SETTINGS)).enable_forecasting)
    if (forecastingBefore) await api.request('PATCH', SETTINGS, { enable_forecasting: 0 })
    forgets.push(
      addCleanup('the forecasting setting', async () => {
        const cleaner = await apiSession(BASE, admin)
        try {
          await cleaner.request('PATCH', SETTINGS, { enable_forecasting: forecastingBefore ? 1 : 0 })
        } finally {
          await cleaner.close()
        }
      }),
    )
    console.log(`        deal ${deal}; lead ${lead}; products ${products.a}, ${products.b}`)
  })

  const leadRoute = () => `/api/v1/leads/${lead}/`
  const dealRoute = () => `/api/v1/deals/${deal}/`
  const ROWS = () => [
    { product: products.a, product_name: products.a, qty: 3, rate: 19.99, discount_percentage: 12.5 },
    { product: products.b, product_name: products.b, qty: 0.5, rate: 1234.56, discount_percentage: 0 },
  ]

  try {
    await step('the lead’s like button is named Like, then Unlike, and the API follows', async () => {
      await page.goto(`${BASE}/leads/${lead}`, { waitUntil: 'domcontentloaded' })
      await settled()
      const liked = waitFor('POST', '/toggle-like/')
      await page.click('button[aria-label="Like"]')
      await liked
      await page.waitForSelector('button[aria-label="Unlike"][aria-pressed="true"]', { timeout: 10000 })
      const likedBy = JSON.parse((await asUser('GET', leadRoute())).message._liked_by || '[]')
      if (!likedBy.includes(me)) throw new Error(`_liked_by ${JSON.stringify(likedBy)}`)
      const unliked = waitFor('POST', '/toggle-like/')
      await page.click('button[aria-label="Unlike"]')
      await unliked
      await page.waitForSelector('button[aria-label="Like"][aria-pressed="false"]', { timeout: 10000 })
    })

    await step('the lead’s image refuses what Vue’s validateIsImageFile refuses (an .ico): nothing is uploaded', async () => {
      const icoFile = imageFile.replace(/\.png$/, '.ico')
      writeFileSync(icoFile, PNG)
      let uploads = 0
      const onRequest = (request) => {
        if (request.url().includes('/api/v1/files/upload/')) uploads++
      }
      page.on('request', onRequest)
      try {
        await dismissToasts()
        const input = await page.$('[data-testid="image-file"]')
        await input.uploadFile(icoFile)
        await waitForToast('Only image files are allowed')
        await sleep(500)
        if (uploads) throw new Error('the .ico was uploaded')
        if ((await asUser('GET', leadRoute())).message.image) throw new Error('the lead has an image')
        await dismissToasts()
      } finally {
        page.off('request', onRequest)
        rmSync(icoFile, { force: true })
      }
    })

    await step('the lead’s image is uploaded private, as Lead.vue’s FileUploader sends it', async () => {
      writeFileSync(imageFile, PNG)
      const input = await page.$('[data-testid="image-file"]')
      const uploaded = waitFor('POST', '/api/v1/files/upload/')
      const saved = waitFor('PATCH', leadRoute())
      await input.uploadFile(imageFile)
      const upload = await (await uploaded).json()
      await saved
      const file = upload.message
      if (!file?.file_url || !(file.is_private === 1 || file.is_private === true) || file.folder !== 'Home') {
        throw new Error(`uploaded ${JSON.stringify({ url: file?.file_url, is_private: file?.is_private, folder: file?.folder })}`)
      }
      const fromApi = (await asUser('GET', leadRoute())).message.image
      if (fromApi !== file.file_url) throw new Error(`the lead's image is ${fromApi}, uploaded ${file.file_url}`)
    })

    await step('the Data tab’s Lead Owner shows the person, as the side panel does (Field.vue’s User)', async () => {
      await openData(`/leads/${lead}`)
      const shown = (scope) =>
        page.$eval(`[data-testid="${scope}"] [data-field="lead_owner"]`, (el) => el.innerText.trim())
      const [inData, inPanel] = [await shown('data-tab'), await shown('side-panel')]
      if (!inData || inData !== inPanel) throw new Error(`Data tab "${inData}", side panel "${inPanel}"`)
      if (!isAdmin && inData.includes(me)) throw new Error(`the Data tab shows the login "${inData}"`)
    })

    await step('lead: two product rows; each row’s amounts and the totals on screen equal the arithmetic', async () => {
      await openData(`/leads/${lead}`)
      if ((await rowCount()) !== 0) throw new Error('the lead starts with rows')
      const rows = ROWS()
      for (const [i, row] of rows.entries()) {
        await clickButton(grid, 'Add Row')
        await page.waitForSelector(rowSel(i + 1), { timeout: 5000 })
        await fillRow(i + 1, row)
      }
      if (!(await notSaved())) throw new Error('no Not Saved badge')
      await expectTotals(rows, 'before the save')
    })

    await step('lead: saved, reloaded, the rows and totals equal the API’s stored numbers', async () => {
      await saveData(leadRoute())
      await openData(`/leads/${lead}`)
      await compareWithApi(leadRoute(), ROWS(), 'lead')
    })

    await step('lead: a quantity changed moves the totals before the save; a row deleted', async () => {
      const rows = ROWS()
      await openRow(1)
      await typeInto(`${dialog} [data-field="qty"] input`, '4')
      await closeRow()
      rows[0].qty = 4
      if (!(await notSaved())) throw new Error('no Not Saved badge after the quantity')
      await expectTotals(rows, 'after the quantity')
      await page.click(`${rowSel(2)} button[aria-label="Select row 2"]`)
      await clickButton(grid, 'Delete')
      await page.waitForFunction((sel) => document.querySelectorAll(`${sel} [data-row]`).length === 1, { timeout: 5000 }, grid)
      await expectTotals(rows.slice(0, 1), 'after the delete')
      await saveData(leadRoute())
      await openData(`/leads/${lead}`)
      await compareWithApi(leadRoute(), rows.slice(0, 1), 'lead after the delete')
      await shot(page, 'lead-products')
    })

    await step('lead: a row with no Product Name is refused with the backend’s message, and nothing is lost', async () => {
      await clickButton(grid, 'Add Row')
      await page.waitForSelector(rowSel(2), { timeout: 5000 })
      await typeInto(`${rowSel(2)} [data-cell="rate"] input`, '5')
      await openRow(2)
      await typeInto(`${dialog} [data-field="discount_percentage"] input`, '0')
      await closeRow()
      const refused = waitFor('PATCH', leadRoute())
      await clickButton('[data-testid="data-tab"]', 'Save')
      const response = await refused
      if (response.status() !== 417) throw new Error(`the save answered ${response.status()}`)
      await waitForToast('Mandatory field error: Product Name')
      await dismissToasts()
      if (!(await notSaved()) || (await rowCount()) !== 2) throw new Error('the typed row was lost after the refusal')
      const stored = (await asUser('GET', leadRoute())).message.products
      if (stored.length !== 1) throw new Error(`the API has ${stored.length} rows after a refused save`)
    }, { expect: [{ status: 417, path: `/api/v1/leads/${lead}/` }] })

    await step('lead: a row with no product, only a name, saves (backend_v2 does not refuse it)', async () => {
      await openRow(2)
      await typeInto(`${dialog} [data-field="product_name"] input`, tag('no product'))
      await closeRow()
      await saveData(leadRoute())
      const stored = (await asUser('GET', leadRoute())).message.products
      if (stored.length !== 2 || stored[1].product_code !== null || stored[1].product_name !== tag('no product')) {
        throw new Error(`API rows ${JSON.stringify(stored.map((row) => [row.product_code, row.product_name]))}`)
      }
    })

    await step('deal: two product rows; amounts and totals equal the arithmetic before the save', async () => {
      await openData(`/deals/${deal}`)
      const rows = ROWS()
      for (const [i, row] of rows.entries()) {
        await clickButton(grid, 'Add Row')
        await page.waitForSelector(rowSel(i + 1), { timeout: 5000 })
        await fillRow(i + 1, row)
      }
      await expectTotals(rows, 'before the save')
    })

    await step('deal: saved, reloaded, equal to the API’s stored numbers', async () => {
      await saveData(dealRoute())
      await openData(`/deals/${deal}`)
      await compareWithApi(dealRoute(), ROWS(), 'deal')
      await shot(page, 'deal-products')
    })

    await step('deal: a quantity changed moves the totals before the save', async () => {
      const rows = ROWS()
      await openRow(2)
      await typeInto(`${dialog} [data-field="qty"] input`, '2.25')
      await closeRow()
      rows[1].qty = 2.25
      if (!(await notSaved())) throw new Error('no Not Saved badge')
      await expectTotals(rows, 'after the quantity')
      await shot(page, 'deal-products-totals')
      await saveData(dealRoute())
      await openData(`/deals/${deal}`)
      await compareWithApi(dealRoute(), rows, 'deal after the quantity')
    })

    await step('deal: a row dragged by its number to the top is saved in that order', async () => {
      await page.evaluate((sel) => {
        const handle = document.querySelector(`${sel} [data-row="2"] [draggable="true"]`)
        const target = document.querySelector(`${sel} [data-row="1"]`)
        const data = new DataTransfer()
        handle.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: data }))
        target.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: data }))
        target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data }))
        handle.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: data }))
      }, grid)
      await page.waitForFunction(
        (sel, wanted) => document.querySelector(`${sel} [data-row="1"] [data-cell="product_code"]`)?.innerText.includes(wanted),
        { timeout: 5000 },
        grid,
        products.b,
      )
      await saveData(dealRoute())
      const stored = (await asUser('GET', dealRoute())).message.products
      const order = stored.map((row) => [row.idx, row.product_code])
      if (JSON.stringify(order) !== JSON.stringify([[1, products.b], [2, products.a]])) throw new Error(`API order ${JSON.stringify(order)}`)
    })

    await step('forecasting off: the status moves and the probability follows it, on screen and in the API', async () => {
      await page.goto(`${BASE}/deals/${deal}`, { waitUntil: 'domcontentloaded' })
      await page.reload({ waitUntil: 'domcontentloaded' })
      await settled()
      const saved = waitFor('PATCH', dealRoute())
      await chooseStatus('Negotiation')
      const request = (await saved).request()
      const sent = JSON.parse(request.postData() || '{}')
      const expected = await probabilityOf('Negotiation')
      if (sent.status !== 'Negotiation' || sent.probability !== expected) throw new Error(`sent ${request.postData()}`)
      await page.waitForFunction(
        (want) => document.querySelector('[data-testid="side-panel"] [data-field="probability"] input')?.value === want,
        { timeout: 10000 },
        `${expected.toFixed(3)}%`,
      )
      const fromApi = (await asUser('GET', dealRoute())).message
      if (fromApi.status !== 'Negotiation' || Number(fromApi.probability) !== expected) {
        throw new Error(`API ${fromApi.status} ${fromApi.probability}, expected ${expected}`)
      }
    })

    await step('forecasting on: a deal with no expected value or date is refused with the backend’s message', async () => {
      await api.request('PATCH', SETTINGS, { enable_forecasting: 1 })
      const refused = waitFor('PATCH', dealRoute())
      await chooseStatus('Proposal/Quotation')
      const response = await refused
      if (response.status() !== 417) throw new Error(`the save answered ${response.status()}`)
      await waitForToast('Mandatory field error: Expected deal value is required.')
      await dismissToasts()
      await page.waitForFunction(() => document.querySelector('[data-testid="status-button"]').innerText.includes('Negotiation'), { timeout: 10000 })
      const fromApi = (await asUser('GET', dealRoute())).message
      if (fromApi.status !== 'Negotiation') throw new Error(`API status ${fromApi.status}`)
    }, { expect: [{ status: 417, path: `/api/v1/deals/${deal}/` }] })

    await step('forecasting on: with an expected value and date the probability follows the status', async () => {
      await api.request('PATCH', dealRoute(), { expected_deal_value: 5000, expected_closure_date: '2027-03-31' })
      await page.reload({ waitUntil: 'domcontentloaded' })
      await settled()
      const saved = waitFor('PATCH', dealRoute())
      await chooseStatus('Ready to Close')
      const response = await saved
      if (!response.ok()) throw new Error(`the save answered ${response.status()}`)
      const expected = await probabilityOf('Ready to Close')
      await page.waitForFunction(
        (want) => document.querySelector('[data-testid="side-panel"] [data-field="probability"] input')?.value === want,
        { timeout: 10000 },
        `${expected.toFixed(3)}%`,
      )
      const fromApi = (await asUser('GET', dealRoute())).message
      if (fromApi.status !== 'Ready to Close' || Number(fromApi.probability) !== expected) {
        throw new Error(`API ${fromApi.status} ${fromApi.probability}, expected ${expected}`)
      }
      if ((await statusText()) !== 'Ready to Close') throw new Error(`status shows ${await statusText()}`)
      if ((await panelProbability()) !== `${expected.toFixed(3)}%`) throw new Error(`probability shows ${await panelProbability()}`)
      await shot(page, 'deal-probability')
    })
  } finally {
    await step('remove the test records, put the lead’s Data layout and the forecasting setting back', async () => {
      rmSync(imageFile, { force: true })
      try {
        await runOwnCleanups(forgets)
      } finally {
        await api?.close()
      }
    })
  }
}
