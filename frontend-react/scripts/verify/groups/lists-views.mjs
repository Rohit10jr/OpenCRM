/**
 * Saved views, group by and the per-user list settings on backend_v2, per user
 * (`react/lists-3`).
 *
 * On Leads: a view made from a filter and a sort is in the dropdown and opens with its rows
 * after a reload; a change shows Save Changes and Cancel, Cancel drops it, and Save Changes
 * (the Edit View dialog, as Vue's) writes it with one call, leaving the address naming the view
 * alone; Edit renames it; Duplicate copies it; Pin puts it in the sidebar's Pinned
 * Views and Unpin takes it out; Set As Default on a standard view makes `/` land on it, and the
 * List is made the default again; Delete asks first, as Vue does. Make Public is offered to
 * managers only (`isManager()`): a manager makes their view public and private again, and in
 * the Sales User's run a view Administrator made public (through the API) is in their Public
 * Views with Duplicate alone, while the server refuses them `public/`. A sort chosen on the
 * standard list is the user's: it is there when the list opens again and not on another
 * user's list. As the Sales Manager, on a public view a column change waits for Save Changes,
 * which writes it with a filter. Group By groups the rows by status, with sections as the API's rows give them,
 * and a section collapses. On Deals: a view made from a filter and a sort.
 *
 * Leads and deals are made through the API as Administrator and removed at the end. The user's
 * views are noted first and put back at the end (`views-data.mjs`): the views made are deleted
 * and a standard view changed is written back.
 */
import { VERIFY_USERS } from '../config.mjs'
import { addCleanup } from '../cleanup.mjs'
import { LEAD_PREFIX, apiSession, createTestLeads, removeTestLeads } from '../leads-data.mjs'
import { createTestRecords, removeTestRecords } from '../pages-data.mjs'
import { VIEW_PREFIX, restoreViews, snapshotViews } from '../views-data.mjs'

export const name = 'lists-views'
export const signedIn = true

const OWNERS = {
  salesUser: VERIFY_USERS['sales-user'].username,
  salesManager: VERIFY_USERS['sales-manager'].username,
}
const LEADS = '/leads/view'
const DEALS = '/deals/view'
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const q = (value) => encodeURIComponent(typeof value === 'string' ? value : JSON.stringify(value))

export async function run(ctx) {
  const { page, BASE, step, shot, user, userFor } = ctx
  const admin = userFor('administrator')
  const isSalesUser = user.key === 'sales-user'
  const isManager = !isSalesUser
  const viewLabel = `${VIEW_PREFIX} view ${user.key}`

  /** A call with the page's own token: what this user's API answers. */
  const apiAsUser = (method, route, body) =>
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
  const asUser = async (method, route, body) => {
    const answer = await apiAsUser(method, route, body)
    if (answer.status >= 400) throw new Error(`${method} ${route} answered ${answer.status}`)
    return answer.message
  }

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
    await sleep(400)
  }
  const open = async (path) => {
    await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' })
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
  /** The document names of the rows shown, in order (each row's checkbox names it). */
  const shownNames = () =>
    page.$$eval('table tbody [role="checkbox"][aria-label^="Select "]', (boxes) =>
      boxes.map((box) => box.getAttribute('aria-label').slice('Select '.length)),
    )
  const total = () => page.$eval('[data-testid="total-count"]', (el) => Number(el.innerText)).catch(() => 0)
  const pickerLabel = () => page.$eval('[data-testid="view-picker"]', (el) => el.innerText.trim())
  /** The `?view=` of the address, however the router wrote it (`16` or `"16"`). */
  const currentView = () =>
    page.evaluate(() => {
      const raw = new URLSearchParams(location.search).get('view')
      if (!raw) return null
      try {
        return String(JSON.parse(raw))
      } catch {
        return raw
      }
    })
  const sidebarSection = (section) =>
    page.evaluate((title) => {
      const button = [...document.querySelectorAll('aside button')].find((el) => el.innerText.trim() === title)
      if (!button) return null
      return [...button.parentElement.querySelectorAll('nav a')].map((a) => a.innerText.trim())
    }, section)
  const openMenu = async () => {
    if (!(await page.$('[data-testid="view-menu"]'))) await page.click('[data-testid="view-picker"]')
    await page.waitForSelector('[data-testid="view-menu"]', { timeout: 5000 })
  }
  const closeMenu = async () => {
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => !document.querySelector('[data-testid="view-menu"]'), { timeout: 5000 })
  }
  /** The labels of a group of the dropdown (`Saved Views`, …). */
  const menuGroup = async (group) => {
    await openMenu()
    return page.$$eval(`[data-view-group="${group}"] [data-view] [role="menuitem"]`, (items) =>
      items.map((item) => item.innerText.trim()),
    )
  }
  /** Open a view's actions in the dropdown; answers their labels. */
  const openActions = async (group, key) => {
    await openMenu()
    await page.click(`[data-view-group="${group}"] [data-view="${key}"] [aria-label^="View actions"]`)
    await page.waitForSelector('[data-testid="view-actions"]', { timeout: 5000 })
    return page.$$eval('[data-testid="view-actions"] [role="menuitem"]', (items) => items.map((item) => item.innerText.trim()))
  }
  const runAction = async (group, key, action) => {
    const actions = await openActions(group, key)
    if (!actions.includes(action)) throw new Error(`no ${action} among ${actions.join(', ')}`)
    await clickText('[data-testid="view-actions"] [role="menuitem"]', action)
  }
  const fillModal = async (label) => {
    await page.waitForSelector('[data-testid="view-modal"] input[aria-label="View Name"]', { timeout: 5000 })
    const input = await page.$('[data-testid="view-modal"] input[aria-label="View Name"]')
    await input.evaluate((el) => el.select())
    await input.type(label)
  }
  const modalTitle = () => page.$eval('[data-testid="view-modal"] h2', (el) => el.innerText.trim())
  const myViews = async (doctype) =>
    ((await asUser('GET', `/api/v1/views/?doctype=${q(doctype)}`)) ?? []).filter((view) => view.user_id === user.username)
  /** Filter on a field like a value and sort ascending on another, through the toolbar. */
  const filterAndSort = async (field, value, sort) => {
    await page.click('[data-testid="filter-button"]')
    await clickText('[data-testid="filter-popover"] button', 'Add Filter')
    await pickField(field)
    const input = `[data-filter-row="${field}"] input[aria-label="Value"]`
    await page.waitForSelector(input, { timeout: 5000 })
    await page.type(input, value)
    await page.keyboard.press('Enter')
    await page.waitForFunction((f) => (new URLSearchParams(location.search).get('filters') || '').includes(f), { timeout: 8000 }, field)
    await page.keyboard.press('Escape')
    await settled()
    await page.click('[data-testid="sort-button"]')
    await pickField(sort)
    await page.waitForFunction((s) => new URLSearchParams(location.search).get('order_by') === `${s} asc`, { timeout: 8000 }, sort)
    await page.keyboard.press('Escape')
    await settled()
  }
  /** Set the Status quick filter (a Link picker) to a status. */
  const quickStatus = async (status) => {
    await page.click('[data-quick-filter="status"] button')
    await page.waitForFunction((value) => [...document.querySelectorAll('li button')].some((b) => b.innerText.trim() === value), { timeout: 8000 }, status)
    await clickText('li button', status)
    await page.waitForFunction((value) => (new URLSearchParams(location.search).get('filters') || '').includes(value), { timeout: 8000 }, status)
    await settled()
  }
  /**
   * Save Changes, as Vue's `saveView`: the bar's button opens the Edit View dialog with what is
   * on screen, and its Save Changes writes the view. Answers the writes made meanwhile.
   */
  const saveChanges = async () => {
    const writes = []
    const onResponse = (response) => {
      const url = new URL(response.url())
      if (url.pathname.startsWith('/api/') && response.request().method() !== 'GET' && !url.pathname.startsWith('/api/v1/auth/')) {
        writes.push({ method: response.request().method(), path: url.pathname, status: response.status() })
      }
    }
    page.on('response', onResponse)
    try {
      await clickText('[data-testid="view-changed"] button', 'Save Changes')
      await page.waitForSelector('[data-testid="view-modal"]', { timeout: 5000 })
      if ((await modalTitle()) !== 'Edit View') throw new Error(`the dialog reads ${await modalTitle()}`)
      if (writes.length) throw new Error(`the bar's button wrote: ${JSON.stringify(writes)}`)
      await clickText('[data-testid="view-modal"] button', 'Save Changes')
      await page.waitForFunction(() => !document.querySelector('[data-testid="view-modal"]') && !document.querySelector('[data-testid="view-changed"]'), { timeout: 10000 })
      await settled()
    } finally {
      page.off('response', onResponse)
    }
    return writes
  }
  const onlyViewInAddress = () =>
    page.evaluate(() => [...new URLSearchParams(location.search).keys()].join(','))

  /** Create View from the dropdown; answers the new view's name. */
  const createView = async (label) => {
    await openMenu()
    await clickText('[data-testid="view-menu"] [role="menuitem"]', 'Create View')
    await fillModal(label)
    if ((await modalTitle()) !== 'Create View') throw new Error(`the modal reads ${await modalTitle()}`)
    await clickText('[data-testid="view-modal"] button', 'Create')
    await page.waitForFunction(() => new URLSearchParams(location.search).get('view'), { timeout: 10000 })
    await settled()
    return currentView()
  }

  // ------------------------------------------------------------------ data
  let api = null
  let before = null
  const forgets = []
  await step('set up ZZ verify leads and deals (API, Administrator); note the user’s views', async () => {
    api = await apiSession(BASE, admin)
    await removeTestLeads(api)
    await removeTestRecords(api)
    forgets.push(
      addCleanup('the lists-views test records', async () => {
        const cleaner = await apiSession(BASE, admin)
        try {
          await removeTestLeads(cleaner)
          await removeTestRecords(cleaner)
        } finally {
          await cleaner.close()
        }
      }),
    )
    await createTestLeads(api, OWNERS)
    await createTestRecords(api, OWNERS)
    await open(`${LEADS}/list`)
    const request = (method, route, body) => asUser(method, route, body)
    before = await snapshotViews(request, user.username)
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
    console.log(`        ${before.size} views of this user noted`)
    // The steps read the leads list as the doctype gives it: a filter or sort an earlier session
    // left on the user's standard list is set aside here and written back at the end.
    const standard = [...before.values()].find(
      (view) => view.is_standard && view.dt === 'CRM Lead' && (view.type || 'list') === 'list',
    )
    if (standard && (standard.filters !== '{}' || standard.order_by !== 'modified desc')) {
      await asUser('POST', '/api/v1/view-settings/standard-view/', {
        view: { ...standard, name: undefined, doctype: 'CRM Lead', filters: {}, order_by: '' },
      })
      await open(`${LEADS}/list`)
      console.log('        the standard leads list started without its stored filter and sort')
    }
  })

  let publicView = null
  /** The Sales Manager's public view for Save Changes; public, so owned by no one. */
  let publicSaved = null
  try {
    // ---------------------------------------------------------------- create, reload
    let made = null
    await step('a view made from a filter and a sort is in the dropdown, and opens with its rows', async () => {
      await open(`${LEADS}/list`)
      await filterAndSort('lead_name', LEAD_PREFIX, 'lead_name')
      made = await createView(viewLabel)
      if ((await pickerLabel()) !== viewLabel) throw new Error(`the picker reads ${await pickerLabel()}`)
      const saved = (await myViews('CRM Lead')).find((view) => String(view.name) === made)
      if (!saved) throw new Error(`view ${made} is not the user’s`)
      const filters = JSON.parse(saved.filters)
      if (!filters.lead_name || saved.order_by !== 'lead_name asc') {
        throw new Error(`stored filters ${saved.filters}, sort ${saved.order_by}`)
      }
      const answer = await asUser(
        'GET',
        `/api/v1/leads/list-view/?filters=${q(filters)}&order_by=${q('lead_name asc')}&default_filters=${q({ converted: 0 })}`,
      )
      const want = answer.data.map((row) => row.name)
      const got = await shownNames()
      if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`rows ${got.join(', ')}; the API: ${want.join(', ')}`)
      console.log(`        view ${made}: ${await total()} rows, first ${got[0]}`)
      await shot(page, 'leads-view-created')
      const saved_ = await menuGroup('Saved Views')
      if (!saved_.includes(viewLabel)) throw new Error(`Saved Views: ${saved_.join(', ')}`)
      await shot(page, 'leads-view-picker')
      await closeMenu()
    })

    await step('after a reload the view is still selected, with its rows', async () => {
      if (!made) throw new Error('no view was made')
      const rows = await shownNames()
      const url = await page.evaluate(() => location.pathname)
      // The address the sidebar and Vue write: `?view=<name>`.
      await open(`${url}?view=${made}`)
      if ((await currentView()) !== made) throw new Error(`the address names view ${await currentView()}`)
      if ((await pickerLabel()) !== viewLabel) throw new Error(`the picker reads ${await pickerLabel()}`)
      const again = await shownNames()
      if (JSON.stringify(again) !== JSON.stringify(rows)) throw new Error('the rows changed')
      if (await page.$('[data-testid="view-changed"]')) throw new Error('Save Changes is offered for an unchanged view')
    })

    // ---------------------------------------------------------------- save changes, cancel
    await step('a change to the view offers Save Changes and Cancel; Cancel drops it', async () => {
      await page.click('[data-testid="sort-button"]')
      await page.click('button[aria-label="Ascending"]')
      await page.waitForSelector('[data-testid="view-changed"]', { timeout: 8000 })
      await page.keyboard.press('Escape')
      await clickText('[data-testid="view-changed"] button', 'Cancel')
      await page.waitForFunction(() => !document.querySelector('[data-testid="view-changed"]'), { timeout: 8000 })
      await settled()
      const stored = (await myViews('CRM Lead')).find((view) => String(view.name) === made)
      if (stored.order_by !== 'lead_name asc') throw new Error(`the view's sort became ${stored.order_by}`)
    })

    await step('Save Changes writes a changed filter to the view, which then opens with it', async () => {
      await quickStatus('New')
      await page.waitForSelector('[data-testid="view-changed"]', { timeout: 8000 })
      const writes = await saveChanges()
      console.log(`        writes: ${writes.map((w) => `${w.method} ${w.path} ${w.status}`).join('; ')}`)
      if (writes.length !== 1 || writes[0].path !== '/api/v1/view-settings/update-view/' || writes[0].status !== 200) {
        throw new Error(`expected one update-view answered 200, saw ${JSON.stringify(writes)}`)
      }
      // Vue's address names the view alone; the changes are the view's now.
      if ((await onlyViewInAddress()) !== 'view') throw new Error(`the address keeps ${await onlyViewInAddress()}`)
      const stored = (await myViews('CRM Lead')).find((view) => String(view.name) === made)
      const filters = JSON.parse(stored.filters)
      if (filters.status !== 'New' || !filters.lead_name || stored.order_by !== 'lead_name asc') {
        throw new Error(`stored filters ${stored.filters}, sort ${stored.order_by}`)
      }
      await open(`${LEADS}/list?view=${made}`)
      const answer = await asUser(
        'GET',
        `/api/v1/leads/list-view/?filters=${q(filters)}&order_by=${q('lead_name asc')}&default_filters=${q({ converted: 0 })}`,
      )
      const got = await shownNames()
      if (JSON.stringify(got) !== JSON.stringify(answer.data.map((row) => row.name))) throw new Error(`rows ${got.join(', ')}`)
      if (await page.$('[data-testid="view-changed"]')) throw new Error('the reopened view shows the bar')
      console.log(`        reopened from ?view= alone: ${got.length} rows, all New`)
    })

    // ---------------------------------------------------------------- rename, duplicate
    const renamed = `${viewLabel} renamed`
    await step('Edit renames the view', async () => {
      await runAction('Saved Views', made, 'Edit')
      if ((await modalTitle()) !== 'Edit View') throw new Error(`the modal reads ${await modalTitle()}`)
      await fillModal(renamed)
      await clickText('[data-testid="view-modal"] button', 'Save Changes')
      await page.waitForFunction((label) => document.querySelector('[data-testid="view-picker"]')?.innerText.trim() === label, { timeout: 10000 }, renamed)
    })

    await step('Duplicate copies the view and opens the copy', async () => {
      await runAction('Saved Views', made, 'Duplicate')
      if ((await modalTitle()) !== 'Duplicate View') throw new Error(`the modal reads ${await modalTitle()}`)
      const proposed = await page.$eval('[data-testid="view-modal"] input[aria-label="View Name"]', (el) => el.value)
      if (proposed !== `${renamed} (New)`) throw new Error(`the copy is proposed as ${proposed}`)
      await clickText('[data-testid="view-modal"] button', 'Duplicate')
      await page.waitForFunction((was) => {
        const raw = new URLSearchParams(location.search).get('view')
        return raw && raw.replace(/"/g, '') !== was
      }, { timeout: 10000 }, made)
      await settled()
      const copy = await currentView()
      const views = await myViews('CRM Lead')
      const original = views.find((view) => String(view.name) === made)
      const duplicate = views.find((view) => String(view.name) === copy)
      if (!duplicate || duplicate.filters !== original.filters || duplicate.order_by !== original.order_by) {
        throw new Error('the copy does not hold the view’s filters and sort')
      }
      console.log(`        view ${copy}: ${duplicate.label}`)
      await closeMenu().catch(() => {})
    })

    // ---------------------------------------------------------------- pin
    await step('Pin puts the view in the sidebar’s Pinned Views; Unpin takes it out', async () => {
      await runAction('Saved Views', made, 'Pin View')
      await page.waitForFunction((label) => [...document.querySelectorAll('aside a')].some((a) => a.innerText.trim() === label), { timeout: 10000 }, renamed)
      const pinned = await sidebarSection('Pinned Views')
      if (!pinned?.includes(renamed)) throw new Error(`Pinned Views: ${JSON.stringify(pinned)}`)
      if (!(await menuGroup('Pinned Views')).includes(renamed)) throw new Error('not in the dropdown’s Pinned Views')
      await closeMenu()
      await shot(page, 'leads-view-pinned-sidebar')
      await runAction('Pinned Views', made, 'Unpin View')
      await page.waitForFunction((label) => ![...document.querySelectorAll('aside a')].some((a) => a.innerText.trim() === label), { timeout: 10000 }, renamed)
    })

    // ---------------------------------------------------------------- public
    if (isManager) {
      await step('Make Public puts the view in everyone’s Public Views; Make Private takes it back', async () => {
        await runAction('Saved Views', made, 'Make Public')
        await page.waitForFunction((label) => [...document.querySelectorAll('aside a')].some((a) => a.innerText.trim() === label), { timeout: 10000 }, renamed)
        const shown = await sidebarSection('Public Views')
        if (!shown?.includes(renamed)) throw new Error(`Public Views: ${JSON.stringify(shown)}`)
        // Another user's list of views: the Sales User reads it too.
        const other = await apiSession(BASE, userFor('sales-user'))
        try {
          const theirs = await other.request('GET', '/api/v1/views/?doctype=')
          if (!theirs.some((view) => String(view.name) === made && view.public)) throw new Error('the Sales User does not see it')
        } finally {
          await other.close()
        }
        await shot(page, 'leads-view-public-sidebar')
        await runAction('Public Views', made, 'Make Private')
        await page.waitForFunction((label) => ![...document.querySelectorAll('aside a')].some((a) => a.innerText.trim() === label), { timeout: 10000 }, renamed)
        const back = (await myViews('CRM Lead')).find((view) => String(view.name) === made)
        if (!back || back.public) throw new Error('the view is not this user’s private view again')
      })
    } else {
      await step('a view Administrator made public is in the Sales User’s Public Views, with Duplicate alone', async () => {
        const created = await api.request('POST', '/api/v1/view-settings/create-view/', {
          view: { doctype: 'CRM Lead', label: `${VIEW_PREFIX} public view`, type: 'list', route_name: 'Leads', filters: { lead_name: ['like', `%${LEAD_PREFIX}%`] } },
        })
        publicView = String(created.name)
        await api.request('POST', `/api/v1/view-settings/${publicView}/public/`, { value: true })
        await open(`${LEADS}/list`)
        await page.waitForFunction(() => [...document.querySelectorAll('aside button')].some((b) => b.innerText.trim() === 'Public Views'), { timeout: 10000 })
        const shown = await sidebarSection('Public Views')
        if (!shown?.includes(`${VIEW_PREFIX} public view`)) throw new Error(`Public Views: ${JSON.stringify(shown)}`)
        await shot(page, 'leads-view-public-sidebar')
        const actions = await openActions('Public Views', publicView)
        if (JSON.stringify(actions) !== JSON.stringify(['Duplicate'])) throw new Error(`actions: ${actions.join(', ')}`)
        await closeMenu()
      })

      await step('Make Public is not offered to a Sales User, and the server refuses it', async () => {
        const actions = await openActions('Saved Views', made)
        await closeMenu()
        if (actions.includes('Make Public')) throw new Error(`actions: ${actions.join(', ')}`)
        const answer = await apiAsUser('POST', `/api/v1/view-settings/${made}/public/`, { value: true })
        console.log(`        actions: ${actions.join(', ')}; public/ answered ${answer.status}`)
        if (answer.status !== 403) throw new Error(`public/ answered ${answer.status}`)
      }, { expect: [{ status: 403, path: `/api/v1/view-settings/${made}/public/` }] })
    }

    if (user.key === 'sales-manager') {
      await step('on a public view, a column change and a filter wait for Save Changes, which writes both', async () => {
        const created = await asUser('POST', '/api/v1/view-settings/create-view/', {
          view: { doctype: 'CRM Lead', label: `${VIEW_PREFIX} public save ${user.key}`, type: 'list', route_name: 'Leads', filters: { lead_name: ['like', `%${LEAD_PREFIX}%`] } },
        })
        publicSaved = String(created.name)
        await asUser('POST', `/api/v1/view-settings/${publicSaved}/public/`, { value: true })
        await open(`${LEADS}/list?view=${publicSaved}`)
        const before = []
        const onResponse = (response) => {
          if (response.request().method() !== 'GET' && response.url().includes('/view-settings/')) before.push(new URL(response.url()).pathname)
        }
        page.on('response', onResponse)
        try {
          await page.click('[data-testid="columns-button"]')
          await clickText('[data-testid="columns-popover"] button', 'Add Column')
          await pickField('website')
          await page.waitForFunction(() => [...document.querySelectorAll('table thead th')].some((th) => th.innerText.trim() === 'Website'), { timeout: 10000 })
          await page.keyboard.press('Escape')
          await page.waitForSelector('[data-testid="view-changed"]', { timeout: 8000 })
          await sleep(800)
        } finally {
          page.off('response', onResponse)
        }
        if (before.length) throw new Error(`the column change wrote at once: ${before.join(', ')}`)
        await quickStatus('New')
        const writes = await saveChanges()
        console.log(`        writes: ${writes.map((w) => `${w.method} ${w.path} ${w.status}`).join('; ')}`)
        if (writes.length !== 1 || writes[0].path !== '/api/v1/view-settings/update-view/' || writes[0].status !== 200) {
          throw new Error(`expected one update-view answered 200, saw ${JSON.stringify(writes)}`)
        }
        if ((await onlyViewInAddress()) !== 'view') throw new Error(`the address keeps ${await onlyViewInAddress()}`)
        const stored = (await asUser('GET', '/api/v1/views/?doctype=CRM%20Lead')).find((view) => String(view.name) === publicSaved)
        const columns = JSON.parse(stored.columns).map((column) => column.key)
        if (!stored.public || JSON.parse(stored.filters).status !== 'New' || !columns.includes('website')) {
          throw new Error(`stored: public ${stored.public}, filters ${stored.filters}, columns ${columns.join(', ')}`)
        }
        await open(`${LEADS}/list?view=${publicSaved}`)
        const headers = await page.$$eval('table thead th', (ths) => ths.map((th) => th.innerText.trim()))
        if (!headers.includes('Website')) throw new Error('the reopened view has no Website column')
        await shot(page, 'leads-public-view-saved')
      })
    }

    // ---------------------------------------------------------------- default
    await step('Set As Default on Group By makes `/` land on it; the List is made the default again', async () => {
      await open(`${LEADS}/list`)
      const set = page.waitForResponse((r) => r.url().includes('/view-settings/set-as-default/'), { timeout: 10000 })
      await runAction('Standard Views', 'group_by', 'Set As Default')
      await set
      await sleep(500)
      await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' })
      await page.waitForFunction(() => location.pathname !== '/', { timeout: 15000 })
      const landed = await page.evaluate(() => location.pathname)
      if (landed !== `${LEADS}/group_by`) throw new Error(`/ landed on ${landed}`)
      await settled()
      // The default is the standard view's own: it has no Set As Default any more.
      const actions = await openActions('Standard Views', 'group_by')
      if (actions.includes('Set As Default')) throw new Error('the default view still offers Set As Default')
      await closeMenu()
      const reset = page.waitForResponse((r) => r.url().includes('/view-settings/set-as-default/'), { timeout: 10000 })
      await runAction('Standard Views', 'list', 'Set As Default')
      await reset
      await sleep(500)
      await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' })
      await page.waitForFunction(() => location.pathname !== '/', { timeout: 15000 })
      const back = await page.evaluate(() => location.pathname)
      console.log(`        / landed on ${landed}, then ${back}`)
      if (back !== `${LEADS}/list`) throw new Error(`/ landed on ${back}`)
      await settled()
    })

    // ---------------------------------------------------------------- delete
    await step('Delete asks first, then removes the view and opens the list', async () => {
      await open(`${LEADS}/list?view=${made}`)
      await runAction('Saved Views', made, 'Delete')
      await page.waitForSelector('[role="dialog"]', { timeout: 5000 })
      const text = await page.$eval('[role="dialog"]', (el) => el.innerText.replace(/\s+/g, ' ').trim())
      if (!text.includes('Delete View') || !text.includes(`Are you sure you want to delete "${renamed}" view?`)) {
        throw new Error(`the dialog reads ${text}`)
      }
      await clickText('[role="dialog"] button', 'Delete')
      await page.waitForFunction(() => location.pathname.endsWith('/list') && !new URLSearchParams(location.search).get('view'), { timeout: 10000 })
      await settled()
      if ((await myViews('CRM Lead')).some((view) => String(view.name) === made)) throw new Error('the view is still there')
      if ((await menuGroup('Saved Views')).includes(renamed)) throw new Error('the dropdown still lists it')
      await closeMenu()
    })

    // ---------------------------------------------------------------- per-user settings
    await step('a sort on the standard list is the user’s: it is there when the list opens again, and not for another user', async () => {
      // The first step's filter and sort were made on this user's standard list, and stay.
      await open(`${LEADS}/list`)
      if (!(await page.$('button[aria-label="Ascending"]'))) throw new Error('the list did not reopen sorted ascending')
      const saved = page.waitForResponse((r) => r.url().includes('/view-settings/standard-view/') && r.request().method() === 'POST', { timeout: 10000 })
      await page.click('button[aria-label="Ascending"]')
      await saved
      await open(`${LEADS}/list`)
      if (await page.evaluate(() => new URLSearchParams(location.search).get('order_by'))) throw new Error('the address carries the sort')
      const label = await page.$eval('[data-testid="sort-button"]', (el) => el.innerText.trim())
      const descending = Boolean(await page.$('button[aria-label="Descending"]'))
      const filtered = await page.$eval('[data-testid="filter-button"]', (el) => el.innerText.replace(/\s+/g, ' ').trim())
      const stored = (await myViews('CRM Lead')).find((view) => view.is_standard && view.type === 'list')
      console.log(`        reopened: sort "${label}" ${descending ? 'descending' : 'ascending'}, "${filtered}"; stored ${stored?.order_by}`)
      if (stored?.order_by !== 'lead_name desc' || !descending || label !== 'Full Name') throw new Error(`stored sort ${stored?.order_by}`)
      const names = await shownNames()
      const answer = await asUser(
        'GET',
        `/api/v1/leads/list-view/?filters=${q(JSON.parse(stored.filters))}&order_by=${q('lead_name desc')}&default_filters=${q({ converted: 0 })}`,
      )
      if (JSON.stringify(names) !== JSON.stringify(answer.data.map((row) => row.name))) throw new Error('the rows are not the stored view’s')
      const otherKey = isSalesUser ? 'sales-manager' : 'sales-user'
      const other = await apiSession(BASE, userFor(otherKey))
      try {
        const theirs = (await other.request('GET', `/api/v1/views/?doctype=${q('CRM Lead')}`)).find(
          (view) => view.is_standard && view.type === 'list' && view.user_id === VERIFY_USERS[otherKey].username,
        )
        if (theirs?.order_by === 'lead_name desc') throw new Error(`${otherKey}'s list has the sort`)
        console.log(`        ${otherKey}'s list: ${theirs ? theirs.order_by : 'no standard view'}`)
      } finally {
        await other.close()
      }
    })

    // ---------------------------------------------------------------- group by
    await step('Group By on Leads by status: sections as the API’s rows give them; a section collapses', async () => {
      await open(`${LEADS}/group_by`)
      await page.click('[data-testid="group-by-button"]')
      await pickField('status')
      await page.waitForFunction(() => document.querySelector('[data-testid="group-by-button"]')?.innerText.includes('Status'), { timeout: 10000 })
      await settled()
      const sections = await page.$$eval('section[data-group]', (els) =>
        els.map((el) => ({ value: el.dataset.group, header: el.querySelector('h2').innerText.replace(/\s+/g, ' ').trim(), rows: el.querySelectorAll('tbody tr').length })),
      )
      const filters = (await myViews('CRM Lead')).find((view) => view.is_standard && view.type === 'group_by')?.filters ?? '{}'
      const answer = await asUser(
        'GET',
        `/api/v1/leads/list-view/?filters=${q(filters)}&order_by=${q('modified desc')}&default_filters=${q({ converted: 0 })}` +
          `&view=${q({ view_type: 'group_by', group_by_field: 'status' })}`,
      )
      const want = answer.group_by_field.options.map((option) => ({
        value: option,
        rows: answer.data.filter((row) => (option ? row.status === option : !row.status)).length,
      }))
      const got = sections.map(({ value, rows }) => ({ value, rows }))
      console.log(`        ${sections.map((s) => `${s.header} (${s.rows})`).join('; ')}`)
      if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`sections ${JSON.stringify(got)}; the API ${JSON.stringify(want)}`)
      if (!sections.every((s) => s.header.startsWith('Status - '))) throw new Error('a header is not "Status - <value>"')
      await shot(page, 'leads-group-by')
      const first = sections[0].value
      await page.click(`section[data-group="${first}"] button[aria-label="Collapse group"]`)
      const hidden = await page.$eval(`section[data-group="${first}"]`, (el) => el.querySelectorAll('tbody tr').length)
      if (hidden !== 0) throw new Error(`a collapsed section shows ${hidden} rows`)
      await page.click(`section[data-group="${first}"] button[aria-label="Expand group"]`)
    })

    // ---------------------------------------------------------------- deals
    await step('Deals: a view made from a filter and a sort is in the dropdown, and opens with its rows', async () => {
      await open(`${DEALS}/list`)
      await filterAndSort('organization', LEAD_PREFIX, 'annual_revenue')
      const label = `${VIEW_PREFIX} deals view ${user.key}`
      const deal = await createView(label)
      await page.goto(`${BASE}${DEALS}/list?view=${deal}`, { waitUntil: 'domcontentloaded' })
      await settled()
      if ((await pickerLabel()) !== label) throw new Error(`the picker reads ${await pickerLabel()}`)
      const saved = (await myViews('CRM Deal')).find((view) => String(view.name) === deal)
      const answer = await asUser('GET', `/api/v1/deals/list-view/?filters=${q(JSON.parse(saved.filters))}&order_by=${q(saved.order_by)}`)
      const want = answer.data.map((row) => row.name)
      const got = await shownNames()
      console.log(`        view ${deal}: ${got.length} rows; sort ${saved.order_by}`)
      if (!got.length || JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`rows ${got.join(', ')}; the API: ${want.join(', ')}`)
      if (!(await menuGroup('Saved Views')).includes(label)) throw new Error('not in Saved Views')
      await closeMenu()
      await shot(page, 'deals-view-created')
    })
  } finally {
    // ---------------------------------------------------------------- clean up
    await step('put the user’s views back, and remove the test records', async () => {
      for (const name of [publicView, publicSaved]) {
        if (name) await api.request('DELETE', `/api/v1/view-settings/${name}/`).catch(() => {})
      }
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
