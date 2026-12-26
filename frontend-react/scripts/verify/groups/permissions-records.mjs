/**
 * Unit 8 on the record screens, per user (`react/permissions-3`, docs/react/PERMISSIONS.md
 * R2, R4, R6, R11, R12, R14, T4).
 *
 * A contact Administrator made offers Delete to Administrator only; the Sales User's own
 * contact offers it to her (R2). A deal of the user's with a contact and a product row, opened
 * while the browser answers its permissions route with `write: false`, shows the Data tab,
 * grid, side panel and status read-only and offers no contacts +, Remove, Set as Primary
 * Contact or Attach a File, nor the email composer's and comment box's paperclips; opened again with the backend's real answer, they are back (R4, R6,
 * R14, T4), and the header status is never drawn disabled while the answer is awaited (the
 * owner's decision 9, "enabled while loading"). A refusal: the Sales User opens her lead, Administrator takes it out of her reach,
 * and her status change shows the backend's sentence word for word; a bulk Assign To on a lead
 * taken out of her reach likewise, and its dialog closes as Vue's does. Administrator and the
 * Sales Manager (the sales hierarchy is off, so she reaches every lead) meet no refusal here,
 * which the step says.
 *
 * Everything is named `ZZ verify permissions …`, made through the API and removed at the end
 * (and by the start-of-run sweep, as every `ZZ verify` record).
 */
import { addCleanup } from '../cleanup.mjs'
import { apiSession } from '../leads-data.mjs'

export const name = 'permissions-records'
export const signedIn = true

const TAG = 'ZZ verify permissions rec'
const OTHER_SALES_USER = 'alan@example.com'
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const q = (value) => encodeURIComponent(typeof value === 'string' ? value : JSON.stringify(value))
const like = (fieldname, value) => `filters=${q([{ fieldname, operator: 'like', value }])}`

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
  for (const product of await list('products', { product_code: ['like', `${TAG}%`] })) {
    await api.request('DELETE', `/api/v1/products/${encodeURIComponent(product)}/`)
  }
  await bulkDelete('organizations', await list('organizations', { organization_name: ['like', `${TAG}%`] }))
}

export async function run(ctx) {
  const { page, BASE, step, shot, user, userFor } = ctx
  const admin = userFor('administrator')
  const isAdmin = user.key === 'administrator'
  const isSalesUser = user.key === 'sales-user'
  const owner = isAdmin ? 'Administrator' : user.username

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
  const permissionsAnswer = (resource, record) =>
    page.waitForResponse(
      (r) => r.request().method() === 'GET' && r.url().includes(`/api/v1/${resource}/${encodeURIComponent(record)}/permissions/`),
      { timeout: 20000 },
    )
  /** Opens a record and waits for its side panel and its permissions answer. */
  const openRecord = async (path, resource, record) => {
    const answered = permissionsAnswer(resource, record)
    // A full load each time: going to the same address again would only move to its hash.
    if (page.url() === `${BASE}${path}`) await page.reload({ waitUntil: 'domcontentloaded' })
    else await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('[data-testid="record-aside"]', { timeout: 20000 })
    const response = await answered
    await sleep(500)
    return response
  }

  const forgets = []
  let api = null
  let self = null
  const made = {}
  const org = `${TAG} Org ${user.key}`

  try {
    await step('set up: a contact Administrator made, a contact of the user’s, a deal of the user’s with that contact and a product row, a lead of the user’s (API)', async () => {
      api = await apiSession(BASE, admin)
      self = await apiSession(BASE, user)
      await removeOwn(api)
      forgets.push(
        addCleanup('the permissions-records records', async () => {
          const cleaner = await apiSession(BASE, admin)
          try {
            await removeOwn(cleaner)
          } finally {
            await cleaner.close()
          }
        }),
      )
      await api.request('POST', '/api/v1/organizations/', { organization_name: org })
      const product = `${TAG} Product ${user.key}`
      await api.request('POST', '/api/v1/products/', { product_code: product, product_name: product, standard_rate: 10 })
      made.adminContact = (await api.request('POST', '/api/v1/contacts/', { first_name: `${TAG} Admin Contact ${user.key}`, last_name: 'Person' })).name
      made.ownContact = (await self.request('POST', '/api/v1/contacts/', { first_name: `${TAG} Own Contact ${user.key}`, last_name: 'Person' })).name
      made.deal = (await api.request('POST', '/api/v1/deals/', { organization: org, status: 'Qualification', deal_owner: owner })).name
      await api.request('PATCH', `/api/v1/deals/${made.deal}/`, {
        products: [{ product_code: product, product_name: product, qty: 2, rate: 10, amount: 20, net_amount: 20 }],
        total: 20,
        net_total: 20,
      })
      await api.request('POST', `/api/v1/deals/${made.deal}/add-contact/`, { contact: made.adminContact })
      const lead = (first) =>
        api.request('POST', '/api/v1/leads/', { first_name: `${TAG} ${first}`, last_name: user.key, status: 'New', organization: org, lead_owner: owner })
      made.lead = (await lead('Lead')).name
      made.bulkLead = (await lead('Bulk Lead')).name
      console.log(`        contacts ${made.adminContact}, ${made.ownContact}; deal ${made.deal}; leads ${made.lead}, ${made.bulkLead}`)
    })

    // ------------------------------------------------------------------ R2
    await step(
      isAdmin
        ? 'a contact Administrator made offers Delete to Administrator'
        : 'a contact Administrator made offers no Delete (the permissions route says delete false)',
      async () => {
        const response = await openRecord(`/contacts/${encodeURIComponent(made.adminContact)}`, 'contacts', made.adminContact)
        const said = (await response.json()).message?.permissions?.delete
        if (said !== isAdmin) throw new Error(`the route said delete ${said}`)
        const offered = Boolean(await page.$('[data-testid="delete-record"]'))
        console.log(`        route delete ${said}; Delete offered: ${offered}`)
        if (offered !== isAdmin) throw new Error(`Delete offered: ${offered}`)
        await shot(page, 'contact-by-admin-delete')
      },
    )
    if (isSalesUser) {
      await step('the Sales User’s own contact offers Delete', async () => {
        const response = await openRecord(`/contacts/${encodeURIComponent(made.ownContact)}`, 'contacts', made.ownContact)
        if ((await response.json()).message?.permissions?.delete !== true) throw new Error('the route did not allow delete')
        if (!(await page.$('[data-testid="delete-record"]'))) throw new Error('Delete is not offered')
        await shot(page, 'contact-own-delete')
      })
    }

    // ------------------------------------------------------------------ R4, R6, R14, T4
    const dealPath = `/deals/${made.deal}#data`
    const readControls = () =>
      page.evaluate(() => {
        // A field's own controls: inputs, and the buttons a link, user or select field is drawn
        // as; not a linked record's Open arrow nor a grid row's Edit Row, which only show.
        const enabled = (root) =>
          root
            ? root.querySelectorAll(
                [
                  'input:not([disabled])',
                  'textarea:not([disabled])',
                  'select:not([disabled])',
                  'button:not([disabled]):not([aria-label^="Open "]):not([aria-label="Edit Row"])',
                ]
                  .map((control) => `[data-field] ${control}, [data-cell] ${control}`)
                  .join(', '),
              ).length
            : -1
        const button = (root, text) => [...(root?.querySelectorAll('button') ?? [])].find((b) => b.innerText.trim() === text)
        const tab = document.querySelector('[data-testid="data-tab"]')
        const grid = tab?.querySelector('[data-testid="grid-products"]')
        return {
          dataInputs: enabled(tab),
          gridRows: grid ? grid.querySelectorAll('[data-row]').length : -1,
          gridInputs: enabled(grid),
          gridChecks: grid ? grid.querySelectorAll('button[role="checkbox"]:not([disabled])').length : -1,
          addRow: button(tab, 'Add Row')?.disabled ?? null,
          save: button(tab, 'Save')?.disabled ?? null,
          panelInputs: enabled(document.querySelector('[data-testid="side-panel"]')),
          status: document.querySelector('[data-testid="status-button"]')?.disabled ?? null,
          contacts: document.querySelectorAll('[data-deal-contact]').length,
          addContact: Boolean(document.querySelector('[data-testid="add-deal-contact"]')),
          contactOptions: Boolean(document.querySelector('button[aria-label="Contact options"]')),
          attach: Boolean(document.querySelector('button[aria-label="Attach a File"]')),
          assignTo: Boolean(document.querySelector('[data-testid="assign-to"]')),
        }
      })
    // Opens the Emails tab and the comment box, reads which paperclips are drawn, and goes back.
    const uploadControls = async () => {
      const lastTab = await page.evaluate(() => localStorage.getItem('lastDealTab'))
      await page.click('[data-tab="emails"]')
      await page.waitForSelector('[data-testid="open-comment-box"]', { timeout: 10000 })
      await page.click('[data-testid="open-comment-box"]')
      await page.waitForSelector('[data-testid="comment-box"] .ProseMirror', { timeout: 10000 })
      await sleep(300)
      const seen = await page.evaluate(() => ({
        comment: Boolean(document.querySelector('[data-testid="comment-box"]')),
        composer: Boolean(document.querySelector('[data-testid="email-editor"]')),
        emailFile: Boolean(document.querySelector('[data-testid="email-file"]')),
        commentFile: Boolean(document.querySelector('[data-testid="comment-file"]')),
        commentClip: Boolean(document.querySelector('[data-testid="comment-box"] button[aria-label="Attach a File"]')),
      }))
      // Back to the Data tab and the remembered tab put back: the tab is kept in the address and
      // per record type, and the next step and later groups open deals expecting them.
      await page.click('[data-tab="data"]')
      await page.waitForFunction(() => location.hash === '#data', { timeout: 5000 })
      await page.evaluate((last) => (last === null ? localStorage.removeItem('lastDealTab') : localStorage.setItem('lastDealTab', last)), lastTab)
      return seen
    }
    const waitForData = () =>
      page.waitForFunction(
        () => document.querySelector('[data-testid="data-tab"] [data-testid="grid-products"] [data-row]') && document.querySelector('[data-deal-contact]'),
        { timeout: 20000 },
      )

    await step('a deal whose permissions route answers write false (answered in the browser): Data tab, grid, side panel and status read-only; no contacts +, Remove, Set as Primary Contact, Attach a File, or paperclip in the composer and comment box', async () => {
      const fixture = { message: { permissions: { read: true, write: false, delete: true, create: true, share: true, print: true, email: true } } }
      const answer = (request) => {
        if (request.isInterceptResolutionHandled()) return
        if (request.method() === 'GET' && request.url().includes(`/api/v1/deals/${made.deal}/permissions/`)) {
          void request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(fixture) }).catch(() => {})
        } else {
          void request.continue().catch(() => {})
        }
      }
      await page.setRequestInterception(true)
      page.on('request', answer)
      try {
        await openRecord(dealPath, 'deals', made.deal)
        await waitForData()
        await sleep(500)
        const seen = await readControls()
        console.log(`        ${JSON.stringify(seen)}`)
        const wrong = []
        if (seen.dataInputs !== 0) wrong.push(`${seen.dataInputs} Data tab inputs enabled`)
        if (seen.gridRows < 1 || seen.gridInputs !== 0 || seen.gridChecks !== 0) wrong.push('the grid is not read-only')
        if (seen.addRow !== true) wrong.push('Add Row is not disabled')
        if (seen.save !== true) wrong.push('Save is not disabled')
        if (seen.panelInputs !== 0) wrong.push(`${seen.panelInputs} side-panel inputs enabled`)
        if (seen.status !== true) wrong.push('the status is not disabled')
        if (seen.contacts < 1 || seen.addContact || seen.contactOptions) wrong.push('the contacts can be changed')
        if (seen.attach) wrong.push('Attach a File is offered')
        if (!seen.assignTo) wrong.push('the assignee is not shown')
        if (wrong.length) throw new Error(wrong.join('; '))
        await page.click('[data-testid="assign-to"]')
        await sleep(400)
        if (await page.$('[data-testid="assign-to-panel"]')) throw new Error('Assign To opened')
        await shot(page, 'deal-write-false')
        // An upload needs write on the record: the composer's and the comment box's paperclips
        // are not drawn either (both boxes stay mounted, hidden, under the activity tabs).
        const boxes = await uploadControls()
        console.log(`        ${JSON.stringify(boxes)}`)
        if (!boxes.comment || !boxes.composer) throw new Error('the comment box or the composer is not there')
        if (boxes.emailFile || boxes.commentFile || boxes.commentClip) throw new Error('a paperclip is offered')
        await shot(page, 'deal-write-false-comment')
      } finally {
        page.off('request', answer)
        await page.setRequestInterception(false)
      }
    })

    await step('the same deal with the backend’s own answer (write true): the controls are back, and the header status is never drawn disabled on load (decision 9: enabled while loading)', async () => {
      const marker = await page.evaluateOnNewDocument(() => {
        // From the status's first draw, every frame for 600 ms: was it ever disabled?
        const marks = { disabledFrames: 0, frames: 0 }
        window.__zzMarks = marks
        const tick = () => {
          const status = document.querySelector('[data-testid="status-button"]')
          if (status && marks.statusShown === undefined) marks.statusShown = performance.now()
          if (status) {
            marks.frames += 1
            if (status.disabled) marks.disabledFrames += 1
          }
          if (marks.statusShown === undefined || performance.now() - marks.statusShown < 600) requestAnimationFrame(tick)
          else marks.done = true
        }
        requestAnimationFrame(tick)
      })
      let response
      try {
        response = await openRecord(dealPath, 'deals', made.deal)
      } finally {
        await page.removeScriptToEvaluateOnNewDocument(marker.identifier)
      }
      if ((await response.json()).message?.permissions?.write !== true) throw new Error('the route did not allow write')
      await waitForData()
      await page.waitForFunction(() => window.__zzMarks?.done, { timeout: 10000 })
      const seen = await readControls()
      console.log(`        ${JSON.stringify(seen)}`)
      const wrong = []
      if (seen.dataInputs < 1) wrong.push('no Data tab input is enabled')
      if (seen.gridInputs < 1 || seen.gridChecks < 1) wrong.push('the grid is read-only')
      if (seen.addRow !== false) wrong.push('Add Row is disabled')
      if (seen.panelInputs < 1) wrong.push('no side-panel input is enabled')
      if (seen.status !== false) wrong.push('the status is disabled')
      if (!seen.addContact || !seen.contactOptions) wrong.push('the contacts cannot be changed')
      if (!seen.attach) wrong.push('Attach a File is not offered')
      const marks = await page.evaluate(() => window.__zzMarks)
      console.log(`        the header status, polled for 600 ms from its first draw: disabled in ${marks.disabledFrames} of ${marks.frames} frames`)
      if (marks.frames < 1) wrong.push('the status was never drawn')
      if (marks.disabledFrames !== 0) wrong.push(`the status was drawn disabled in ${marks.disabledFrames} frames on load`)
      if (wrong.length) throw new Error(wrong.join('; '))
      await shot(page, 'deal-write-true')
      const boxes = await uploadControls()
      console.log(`        ${JSON.stringify(boxes)}`)
      if (!boxes.emailFile || !boxes.commentFile || !boxes.commentClip) throw new Error('a paperclip is not offered')
    })

    // ------------------------------------------------------------------ refusals
    if (isSalesUser) {
      await step('her lead taken out of her reach while open: her status change shows the backend’s sentence word for word', async () => {
        await openRecord(`/leads/${made.lead}`, 'leads', made.lead)
        await api.request('PATCH', `/api/v1/leads/${made.lead}/`, { lead_owner: OTHER_SALES_USER })
        await api.request('POST', '/api/v1/leads/bulk-unassign/', { names: JSON.stringify([made.lead]), ignore_permissions: true })
        await page.click('[data-testid="status-button"]')
        await page.waitForSelector('[data-testid="status-menu"]', { timeout: 5000 })
        const write = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.url().includes(`/api/v1/leads/${made.lead}/`), { timeout: 20000 })
        await clickText('[data-testid="status-menu"] [role="menuitem"]', 'Contacted')
        const response = await write
        const sentence = (await response.json().catch(() => null))?.message
        if (response.status() !== 403) throw new Error(`the save answered ${response.status()}`)
        const shown = await toastTitle(sentence)
        if (shown.title !== sentence) throw new Error(`the toast reads "${shown.all}"`)
        console.log(`        toast: ${shown.title}`)
        await sleep(800)
        await shot(page, 'lead-save-refused')
        await dismissToasts()
      }, {
        // The save's refusal, the record read again after it, and its timeline read again.
        expect: [
          { status: 403, path: `/api/v1/leads/${made.lead}/` },
          { status: 403, path: `/api/v1/leads/${made.lead}/activities/` },
        ],
      })

      await step('a lead taken out of her reach after she selected it: bulk Assign To shows the backend’s sentence and its dialog closes', async () => {
        await page.goto(`${BASE}/leads/view/list?${like('first_name', `${TAG} Bulk`)}`, { waitUntil: 'domcontentloaded' })
        await page.waitForSelector(`button[aria-label="Select ${made.bulkLead}"]`, { timeout: 20000 })
        await sleep(400)
        await page.click(`button[aria-label="Select ${made.bulkLead}"]`)
        await api.request('PATCH', `/api/v1/leads/${made.bulkLead}/`, { lead_owner: OTHER_SALES_USER })
        await api.request('POST', '/api/v1/leads/bulk-unassign/', { names: JSON.stringify([made.bulkLead]), ignore_permissions: true })
        await page.click('button[aria-label="Bulk actions"]')
        await page.waitForSelector('[data-testid="bulk-actions-menu"]', { timeout: 5000 })
        await clickText('[data-testid="bulk-actions-menu"] [role="menuitem"]', 'Assign To')
        await page.waitForSelector('[data-testid="bulk-assign-dialog"]', { timeout: 5000 })
        await page.click('[data-testid="bulk-assign-dialog"] [data-testid="assignees"]')
        await page.waitForSelector('[data-testid="assign-picker"] [data-user="grace@example.com"]', { timeout: 5000 })
        await page.click('[data-testid="assign-picker"] [data-user="grace@example.com"]')
        const write = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes('/api/v1/leads/bulk-assign/'), { timeout: 20000 })
        await clickText('[data-testid="bulk-assign-dialog"] button', 'Update')
        const response = await write
        const sentence = (await response.json().catch(() => null))?.message
        if (response.status() !== 403) throw new Error(`the assign answered ${response.status()}`)
        const shown = await toastTitle(sentence)
        if (shown.title !== sentence) throw new Error(`the toast reads "${shown.all}"`)
        await page.waitForFunction(() => !document.querySelector('[data-testid="bulk-assign-dialog"]'), { timeout: 5000 })
        console.log(`        toast: ${shown.title}; the dialog closed`)
        await sleep(800)
        await shot(page, 'leads-bulk-assign-refused')
        await dismissToasts()
      }, { expect: [{ status: 403, path: '/api/v1/leads/bulk-assign/' }] })
    } else {
      await step(`${isAdmin ? 'Administrator' : 'the Sales Manager'}: every lead and deal is in reach, so there is no refusal to show (nothing to refuse)`, async () => {
        console.log('        nothing to refuse: the record routes allow every change on these records to this user')
      })
    }
  } finally {
    await step('remove the ZZ verify permissions rec records (API)', async () => {
      const cleaner = api ?? (await apiSession(BASE, admin))
      try {
        await removeOwn(cleaner)
      } finally {
        await cleaner.close()
        await self?.close()
      }
      forgets.forEach((forget) => forget())
    })
  }
}
