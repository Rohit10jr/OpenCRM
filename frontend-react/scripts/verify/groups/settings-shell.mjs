/**
 * The settings shell and the FCRM Settings screens, per user (`react/settings-1`):
 * `Settings.vue`, `GeneralSettings.vue`, `DashboardSettings.vue`, `BrandSettings.vue`,
 * `HomeActions.vue`.
 *
 * Every user: the user menu's Settings opens the first page of their list; the list is exactly
 * Vue's groups and items for their role, with no ERPNext, WhatsApp or Lead Syncing; `/settings`
 * lands on the first page; a page their list does not show sends them to that first page, and
 * `/settings/erpnext`, which is no page, is the invalid page. Settings is a dialog
 * (`react/settings-look-1`): the close button, Escape and a click on the overlay go back to the
 * screen it was opened from however many of its pages were opened, a menu or dialog open over it
 * takes its own Escape, and after a typed address closing lands on the home screen.
 *
 * It opens over the screen the user is on (`react/settings-look-2`), the open page in the
 * address's `settings`: over a filtered leads list and a lead's Tasks tab, which stay drawn behind
 * it, with their address unchanged but for that parameter; a reload keeps both; a page the user's
 * list does not show opens their first one, and neither its code nor its data is asked for; the old
 * `/settings/...` addresses redirect, through sign-in too; on a phone it fills the screen.
 *
 * Administrator and the Sales Manager change each screen through the browser and check the
 * stored value through the API: a General switch and select with Vue's toasts; on Dashboard the
 * currency's confirmation (closed once, then saved), the provider whose key is missing refused
 * with Vue's sentence, and the switches saved by Update; on Brand the name and an uploaded logo
 * shown in the sidebar, then the logo removed; on Home Actions a row added in Editing Row,
 * shown in the user menu once saved, then deleted. The Sales User's PATCH is refused by the
 * backend, checked through the API.
 *
 * FCRM Settings is snapshotted as Administrator first and put back exactly at the end (every
 * field and every menu row, checked; `settings-data.mjs`); the uploaded file is removed.
 * The provider's access key is never typed, printed or shown unmasked.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { addCleanup, runOwnCleanups } from '../cleanup.mjs'
import { apiSession } from '../leads-data.mjs'
import { removeTestFiles } from '../attachments-data.mjs'
import { addressOf, closeUserMenu, openUserMenu, waitForAddress } from '../shell-ui.mjs'
import {
  SETTINGS_FILE_PREFIX,
  TINY_PNG,
  crmSettingsDifferences,
  restoreCrmSettings,
  snapshotCrmSettings,
} from '../settings-data.mjs'

export const name = 'settings-shell'
export const signedIn = true

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** `Settings.vue`'s list for each role, group by group. */
const EXPECTED = {
  'System Manager': [
    ['User Configuration', ['Profile', 'Preferences']],
    ['System Configuration', ['General', 'Dashboard', 'Defaults', 'Brand']],
    ['User Management', ['Users', 'Invite User', 'Sales Hierarchy']],
    ['Email', ['Accounts', 'Templates']],
    ['Automation & Rules', ['Assignment Rules', 'SLA Policies']],
    ['Customization', ['Home Actions']],
    ['Integrations', ['Telephony']],
  ],
  'Sales Manager': [
    ['User Configuration', ['Profile', 'Preferences']],
    ['System Configuration', ['General', 'Dashboard', 'Brand']],
    ['User Management', ['Users', 'Invite User', 'Sales Hierarchy']],
    ['Email', ['Accounts', 'Templates']],
    ['Automation & Rules', ['Assignment Rules', 'SLA Policies']],
    ['Customization', ['Home Actions']],
    ['Integrations', ['Telephony']],
  ],
  'Sales User': [
    ['User Configuration', ['Profile', 'Preferences']],
    ['Email', ['Templates']],
    ['Integrations', ['Telephony']],
  ],
}
const ROLE = { administrator: 'System Manager', 'sales-manager': 'Sales Manager', 'sales-user': 'Sales User' }

export async function run(ctx) {
  const { page, BASE, step, shot, user, userFor } = ctx
  const role = ROLE[user.key]
  const mayChange = role !== 'Sales User'
  const tag = `ZZ verify Settings ${user.key}`
  const forgets = []
  let admin = null
  let snapshot = null
  let tmp = null
  let lead = null

  // ---------------------------------------------------------------- helpers
  const waitForPath = (want, timeout) => waitForAddress(page, want, timeout)
  const navGroups = () =>
    page.$$eval('[data-testid="settings-nav"] [data-settings-group]', (groups) =>
      groups.map((group) => [
        group.dataset.settingsGroup,
        [...group.querySelectorAll('[data-settings-item]')].map((item) => item.dataset.settingsItem),
      ]),
    )
  const waitForNav = () => page.waitForSelector('[data-testid="settings-nav"] [data-settings-item]', { timeout: 15000 })
  const waitForToast = (fragment, timeout = 15000) =>
    page
      .waitForFunction(
        (text) => [...document.querySelectorAll('[data-sonner-toast]')].some((t) => t.innerText.includes(text)),
        { timeout },
        fragment,
      )
      .catch(() => {
        throw new Error(`no toast "${fragment}"`)
      })
  const dismissToasts = async () => {
    await page.evaluate(() =>
      document.querySelectorAll('[data-sonner-toast] button[aria-label="Close toast"]').forEach((b) => b.click()),
    )
    await page.waitForFunction(() => !document.querySelector('[data-sonner-toast]'), { timeout: 15000 }).catch(() => {})
  }
  const clickButton = async (text, scope = 'body') => {
    const clicked = await page.evaluate(
      (label, sel) => {
        const button = [...document.querySelector(sel).querySelectorAll('button')].find(
          (b) => b.innerText.trim() === label && !b.disabled,
        )
        button?.click()
        return Boolean(button)
      },
      text,
      scope,
    )
    if (!clicked) throw new Error(`no "${text}" button`)
  }
  const hasButton = (text) =>
    page.evaluate((label) => [...document.querySelectorAll('main button, button')].some((b) => b.innerText.trim() === label), text)
  const settings = () => admin.request('GET', '/api/v1/crm-settings/')
  /** Wait until the stored record answers `check`, read as Administrator. */
  const waitForStored = async (check, what) => {
    for (let i = 0; i < 30; i++) {
      if (check(await settings())) return
      await sleep(300)
    }
    throw new Error(`the stored record never showed ${what}`)
  }
  const DIALOG = '[role="dialog"][data-settings-dialog]'
  const settingsClosed = () =>
    page.waitForFunction((sel) => !document.querySelector(sel), { timeout: 10000 }, DIALOG).catch(() => {
      throw new Error('the Settings dialog is still open')
    })
  const clickClose = () => page.click(`${DIALOG} > button[aria-label="Close"]`)
  /** Settings from the user menu of the screen that is open. */
  const openFromMenu = async () => {
    await openUserMenu(page)
    await page.evaluate(() =>
      [...document.querySelectorAll('[role="menu"] [role="menuitem"]')].find((i) => i.innerText.trim() === 'Settings').click(),
    )
    await waitForPath('/settings/profile')
    await page.waitForSelector(DIALOG, { visible: true, timeout: 15000 })
    await waitForNav()
    await page.waitForFunction(() => !document.querySelector('[role="menu"]'), { timeout: 5000 })
  }
  const openPage = async (label, to) => {
    await page.click(`[data-settings-item="${label}"]`)
    await waitForPath(to)
    await page.waitForFunction(
      (name) => document.querySelector(`[data-settings-item="${name}"]`)?.getAttribute('aria-current') === 'page',
      { timeout: 10000 },
      label,
    )
  }
  const open = async (to, testId) => {
    await page.goto(`${BASE}${to}`, { waitUntil: 'domcontentloaded' })
    await waitForPath(to)
    await page.waitForSelector(`[data-testid="${testId}"]`, { timeout: 15000 })
    await sleep(300)
  }
  /** The screen at 600 px wide, then the window as it was. */
  const narrowShot = async (screen) => {
    const view = page.viewport()
    await page.setViewport({ width: 600, height: 900, deviceScaleFactor: 2 })
    try {
      await sleep(600)
      const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
      if (wide) throw new Error(`${screen} scrolls sideways at 600 px`)
      await shot(page, `${screen}-600`)
    } finally {
      await page.setViewport(view)
      await sleep(300)
    }
  }

  await step('set up: snapshot FCRM Settings as Administrator (API)', async () => {
    admin = await apiSession(BASE, userFor('administrator'))
    snapshot = await snapshotCrmSettings(admin)
    forgets.push(
      addCleanup('FCRM Settings put back from the snapshot, and the settings files and the test lead removed', async () => {
        const session = await apiSession(BASE, userFor('administrator'))
        try {
          await restoreCrmSettings(session, snapshot)
          await removeTestFiles(session, SETTINGS_FILE_PREFIX)
          if (lead) await session.request('POST', '/api/v1/leads/bulk-delete/', { items: [lead], delete_linked: true })
        } finally {
          await session.close()
        }
      }),
    )
    tmp = mkdtempSync(path.join(os.tmpdir(), 'verify-settings-'))
    forgets.push(addCleanup('the settings group\'s temporary folder', async () => rmSync(tmp, { recursive: true, force: true })))
  })

  try {
    await step(`the user menu's Settings opens the first page; the list is Vue's for a ${role}`, async () => {
      await page.goto(`${BASE}/leads/view/list`, { waitUntil: 'domcontentloaded' })
      const rows = await openUserMenu(page)
      if (!rows.includes('Settings')) throw new Error(`the user menu has no Settings (${rows.join(', ')})`)
      await page.evaluate(() =>
        [...document.querySelectorAll('[role="menu"] [role="menuitem"]')].find((i) => i.innerText.trim() === 'Settings').click(),
      )
      await waitForPath('/settings/profile')
      await waitForNav()
      const got = await navGroups()
      if (JSON.stringify(got) !== JSON.stringify(EXPECTED[role])) {
        throw new Error(`the list is ${JSON.stringify(got)}`)
      }
      const labels = got.flatMap(([, items]) => items)
      for (const hidden of ['ERPNext', 'WhatsApp', 'Lead Syncing']) {
        if (labels.includes(hidden)) throw new Error(`the list shows ${hidden}`)
      }
      console.log(`        ${got.map(([group, items]) => `${group}: ${items.join(', ')}`).join(' | ')}`)
      await shot(page, 'settings-menu')
      await narrowShot('settings-menu')
    })

    await step('Settings is a dialog; the close button goes back to the screen it was opened from', async () => {
      await page.goto(`${BASE}/deals/view/list`, { waitUntil: 'domcontentloaded' })
      await openFromMenu()
      const dialog = await page.$eval(DIALOG, (el) => {
        const title = document.getElementById(el.getAttribute('aria-labelledby'))
        const { width, height } = el.getBoundingClientRect()
        return { title: title?.innerText, width, height, view: [innerWidth, innerHeight], focused: el.contains(document.activeElement) }
      })
      if (dialog.title !== 'Settings') throw new Error(`the dialog is named "${dialog.title}"`)
      if (!dialog.focused) throw new Error('the focus is not in the dialog')
      const want = [Math.min(1024, dialog.view[0] - 32), dialog.view[1] - 128]
      if (Math.abs(dialog.width - want[0]) > 1 || Math.abs(dialog.height - want[1]) > 1) {
        throw new Error(`the dialog is ${dialog.width}x${dialog.height}, not ${want.join('x')}`)
      }
      // Two more pages, and still one close.
      await openPage('Preferences', '/settings/preferences')
      await openPage('Templates', '/settings/email-templates')
      await clickClose()
      await waitForPath('/deals/view/list')
      await settingsClosed()
    })

    await step('Escape and a click on the overlay close it too; a menu open over it takes its own Escape', async () => {
      await openFromMenu()
      await page.keyboard.press('Escape')
      await waitForPath('/deals/view/list')
      await settingsClosed()

      await openFromMenu()
      await page.mouse.click(Math.round(page.viewport().width / 2), 20)
      await waitForPath('/deals/view/list')
      await settingsClosed()

      await openFromMenu()
      await clickButton('Change Password', DIALOG)
      await page.waitForSelector('[role="dialog"]:not([data-settings-dialog])', { visible: true, timeout: 5000 })
      await page.keyboard.press('Escape')
      await page.waitForFunction(() => !document.querySelector('[role="dialog"]:not([data-settings-dialog])'), { timeout: 5000 })
      if (!(await page.$(DIALOG))) throw new Error('Escape in the password dialog closed Settings as well')
      // The browser's Back leaves Settings in one step, whatever was opened in it.
      await openPage('Preferences', '/settings/preferences')
      await page.goBack()
      await waitForPath('/deals/view/list')
      await settingsClosed()
    })

    await step('a long list in a picker over the dialog scrolls with the wheel', async () => {
      await page.goto(`${BASE}/settings/preferences`, { waitUntil: 'domcontentloaded' })
      await page.waitForSelector('button[aria-label="Timezone"]', { timeout: 15000 })
      await page.click('button[aria-label="Timezone"]')
      const list = await page.waitForFunction(
        () =>
          [...document.querySelectorAll('[data-radix-popper-content-wrapper] *')].find(
            (el) => el.clientHeight > 60 && el.scrollHeight > el.clientHeight && getComputedStyle(el).overflowY === 'auto',
          ),
        { timeout: 10000 },
      )
      const box = await list.asElement().boundingBox()
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      await page.mouse.wheel({ deltaY: 120 })
      await page.waitForFunction((el) => el.scrollTop > 0, { timeout: 5000 }, list).catch(() => {
        throw new Error('the list did not scroll')
      })
      await page.keyboard.press('Escape')
      await page.waitForFunction(() => !document.querySelector('[data-radix-popper-content-wrapper]'), { timeout: 5000 })
      if (!(await page.$(DIALOG))) throw new Error('Escape in the picker closed Settings as well')
      await page.goto(`${BASE}/deals/view/list`, { waitUntil: 'domcontentloaded' })
    })

    await step('an unsaved name holds the dialog open against the overlay; the close button still closes it', async () => {
      await openFromMenu()
      await page.waitForSelector('[data-testid="profile-name-edit"]', { timeout: 15000 })
      await page.click('[data-testid="profile-name-edit"]')
      await page.type('[data-testid="profile-name-input"]', ' zz')
      await page.mouse.click(Math.round(page.viewport().width / 2), 20)
      await sleep(400)
      if (!(await page.$(DIALOG))) throw new Error('a click on the overlay closed Settings over an unsaved name')
      await clickClose()
      await waitForPath('/deals/view/list')
      await settingsClosed()
    })

    await step('a typed settings address, closed, lands on the home screen', async () => {
      await page.goto(`${BASE}/settings/email-templates`, { waitUntil: 'domcontentloaded' })
      await page.waitForSelector(DIALOG, { visible: true, timeout: 15000 })
      await waitForPath('/settings/email-templates')
      await clickClose()
      await settingsClosed()
      await page.waitForFunction(
        () =>
          location.pathname !== '/' &&
          !location.pathname.startsWith('/settings') &&
          !new URLSearchParams(location.search).has('settings') &&
          document.querySelector('nav[aria-label="Main"]'),
        { timeout: 15000 },
      )
      const landed = await addressOf(page)
      await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' })
      await waitForPath(landed)
      console.log(`        home is ${landed}`)
    })

    // ------------------------------------------------------------ over the screen behind
    const here = () => page.evaluate(() => location.pathname + location.search + location.hash)
    /** The address without `settings`, everything else as written. */
    const hereWithoutSettings = () =>
      page.evaluate(() => {
        const rest = location.search.slice(1).split('&').filter((part) => part && !part.startsWith('settings='))
        return location.pathname + (rest.length ? `?${rest.join('&')}` : '') + location.hash
      })
    const waitForHere = async (want) => {
      await page.waitForFunction((w) => location.pathname + location.search + location.hash === w, { timeout: 10000 }, want).catch(async () => {
        throw new Error(`the address is ${await here()}, not ${want}`)
      })
    }
    /** Settings opened, two of its pages visited, and closed by `close`: the address never changes but for `settings`. */
    const openAndClose = async (behind, address, close, how) => {
      await openFromMenu()
      for (const [label, to] of [['Preferences', '/settings/preferences'], ['Templates', '/settings/email-templates']]) {
        await openPage(label, to)
        if ((await hereWithoutSettings()) !== address) throw new Error(`${label} changed the address to ${await here()}`)
        if (!(await page.$(behind))) throw new Error(`the screen behind is gone on ${label}`)
      }
      await close()
      await settingsClosed()
      await waitForHere(address)
      if (!(await page.$(behind))) throw new Error(`the screen is gone after ${how}`)
    }
    const CLOSES = [
      ['the close button', clickClose],
      ['Escape', () => page.keyboard.press('Escape')],
      ['the overlay', () => page.mouse.click(Math.round(page.viewport().width / 2), 20)],
      ['Back', () => page.goBack()],
    ]

    await step('set up: a lead of the user\'s (API)', async () => {
      const { username } = userFor(user.key)
      const made = await admin.request('POST', '/api/v1/leads/', {
        first_name: `${tag} lead`,
        status: 'New',
        lead_owner: username,
      })
      lead = made.name
    })

    await step('over a filtered leads list: the list stays behind, the address changes only in settings=, every way of closing returns to it', async () => {
      const filters = JSON.stringify([{ fieldname: 'first_name', operator: 'like', value: `%${tag}%` }])
      const query = new URLSearchParams({ filters, order_by: 'creation asc' })
      await page.goto(`${BASE}/leads/view/list?${query}`, { waitUntil: 'domcontentloaded' })
      const row = await page.waitForFunction(
        (text) => [...document.querySelectorAll('main tbody tr')].find((tr) => tr.innerText.includes(text)),
        { timeout: 15000 },
        `${tag} lead`,
      )
      // Marked, so a list drawn again is told from the one that stayed.
      await row.asElement().evaluate((el) => el.closest('table').setAttribute('data-verify-behind', ''))
      const address = await here()
      if (!address.includes('filters=') || !address.includes('order_by=')) throw new Error(`the list's address is ${address}`)
      const entries = await page.evaluate(() => history.length)
      for (const [how, close] of CLOSES) await openAndClose('table[data-verify-behind]', address, close, how)
      const added = (await page.evaluate(() => history.length)) - entries
      if (added > 1) throw new Error(`four openings added ${added} history entries`)

      await openFromMenu()
      await openPage('Templates', '/settings/email-templates')
      await sleep(500)
      await shot(page, 'settings-over-leads')
      await page.reload({ waitUntil: 'domcontentloaded' })
      await waitForPath('/settings/email-templates')
      await page.waitForSelector(DIALOG, { visible: true, timeout: 15000 })
      await page.waitForFunction(
        (text) => [...document.querySelectorAll('main tbody tr')].some((tr) => tr.innerText.includes(text)),
        { timeout: 15000 },
        `${tag} lead`,
      )
      if ((await hereWithoutSettings()) !== address) throw new Error(`the reload changed the address to ${await here()}`)
      await clickClose()
      await settingsClosed()
      await waitForHere(address)
    })

    await step('over a lead\'s Tasks tab: the record and its tab stay behind, and every way of closing returns to them', async () => {
      await page.goto(`${BASE}/leads/${lead}`, { waitUntil: 'domcontentloaded' })
      await page.waitForFunction(() => [...document.querySelectorAll('[role="tab"]')].some((t) => t.innerText.includes('Tasks')), { timeout: 15000 })
      await page.evaluate(() => [...document.querySelectorAll('[role="tab"]')].find((t) => t.innerText.includes('Tasks')).click())
      const address = `/leads/${lead}#tasks`
      await waitForHere(address)
      const behind = '[role="tab"][aria-selected="true"]'
      const tabIsTasks = async () => {
        const text = await page.$eval(behind, (el) => el.innerText)
        if (!text.includes('Tasks')) throw new Error(`the open tab is ${text}`)
      }
      for (const [how, close] of CLOSES) {
        await openAndClose(behind, address, close, how)
        await tabIsTasks()
      }
      await openFromMenu()
      await tabIsTasks()
      await shot(page, 'settings-over-lead')
      await page.reload({ waitUntil: 'domcontentloaded' })
      await page.waitForSelector(DIALOG, { visible: true, timeout: 15000 })
      await page.waitForSelector(behind, { timeout: 15000 })
      await tabIsTasks()
      await clickClose()
      await settingsClosed()
      await waitForHere(address)
    })

    const refused = { 'Sales User': 'users', 'Sales Manager': 'defaults' }[role]
    if (refused) {
      await step(`?settings=${refused} over a list opens a ${role}'s first page, and asks for nothing of the refused one`, async () => {
        const asked = []
        const watch = (request) => asked.push(new URL(request.url()).pathname)
        page.on('request', watch)
        try {
          await page.goto(`${BASE}/deals/view/list?settings=${refused}`, { waitUntil: 'domcontentloaded' })
          await waitForPath('/settings/profile')
          await waitForNav()
          await page.waitForSelector('[data-testid="profile-name"]', { timeout: 15000 })
          await sleep(1000)
        } finally {
          page.off('request', watch)
        }
        if (!(await here()).startsWith('/deals/view/list?')) throw new Error(`the address is ${await here()}`)
        // The page's own code (a dev-server module or a built chunk), and the System Settings only Defaults reads.
        const wrong = asked.filter((p) => /\/(Users|Defaults)[-.]/.test(p) || p.startsWith('/api/v1/system-settings'))
        if (wrong.length) throw new Error(`asked for ${wrong.join(', ')}`)
        if (!asked.some((p) => /\/Profile[-.]/.test(p))) throw new Error('the watch did not see the Profile page load')
      })
    }

    await step('a bare ?settings opens the first page; a value that names no page is the invalid page', async () => {
      await page.goto(`${BASE}/leads/view/list?settings`, { waitUntil: 'domcontentloaded' })
      await waitForPath('/settings/profile')
      await waitForNav()
      for (const value of ['nonsense', 'lead-syncing']) {
        await page.goto(`${BASE}/leads/view/list?settings=${value}`, { waitUntil: 'domcontentloaded' })
        await page.waitForSelector('[data-testid="invalid-page"]', { timeout: 15000 })
        if (await page.$(DIALOG)) throw new Error(`${value} opened the dialog`)
      }
    })

    await step('an old address redirects to the home screen with the page open; signed out, through sign-in', async () => {
      await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' })
      await page.waitForFunction(() => location.pathname !== '/' && document.querySelector('nav[aria-label="Main"]'), { timeout: 15000 })
      const home = await here()
      await page.goto(`${BASE}/settings/profile/email`, { waitUntil: 'domcontentloaded' })
      await waitForPath('/settings/profile/email')
      await page.waitForSelector('[data-testid="email-settings"]', { timeout: 15000 })
      await page.waitForFunction(() => location.pathname !== '/', { timeout: 15000 })
      if ((await hereWithoutSettings()) !== home) throw new Error(`it landed on ${await here()}, not over ${home}`)

      const context = await page.browser().createBrowserContext()
      try {
        const { username, password } = userFor(user.key)
        const other = await context.newPage()
        await other.setViewport({ width: 1440, height: 900 })
        for (const address of ['/settings/telephony', '/deals/view/list?settings=telephony']) {
          await other.goto(`${BASE}${address}`, { waitUntil: 'domcontentloaded' })
          await other.waitForFunction(() => location.pathname === '/login', { timeout: 15000 })
          await other.waitForSelector('input[name="username"]', { timeout: 10000 })
          await other.type('input[name="username"]', username)
          await other.type('input[name="password"]', password)
          await other.click('button[type="submit"]')
          await waitForAddress(other, '/settings/telephony', 20000)
          await other.waitForSelector('[data-testid="telephony-settings"]', { timeout: 15000 })
          await other.waitForFunction(() => location.pathname !== '/', { timeout: 15000 })
          const at = await other.evaluate(() => location.pathname)
          const want = address.startsWith('/deals') ? '/deals/view/list' : home.split('?')[0]
          if (at !== want) throw new Error(`signing in for ${address} landed over ${at}, not ${want}`)
          await other.evaluate(() => localStorage.clear())
        }
      } finally {
        await context.close()
      }
    })

    // The narrow user menu has no Settings, as in Vue: on a phone it opens by its address.
    await step('at 390 px it fills the screen, changes page, and closing returns to the list behind', async () => {
      const view = page.viewport()
      await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 })
      try {
        await page.goto(`${BASE}/deals/view/list?settings=profile`, { waitUntil: 'domcontentloaded' })
        await page.waitForSelector(DIALOG, { visible: true, timeout: 15000 })
        await page.waitForSelector('[data-testid="view-breadcrumbs"]', { timeout: 15000 })
        const size = await page.$eval(DIALOG, (el) => [el.getBoundingClientRect().width, el.getBoundingClientRect().height])
        if (size.join('x') !== '390x844') throw new Error(`the sheet is ${size.join('x')}`)
        await openPage('Preferences', '/settings/preferences')
        await page.waitForSelector('[data-testid="preferences-settings"]', { timeout: 15000 })
        await shot(page, 'settings-sheet-390')
        await clickClose()
        await settingsClosed()
        await waitForHere('/deals/view/list')
        if (!(await page.$('[data-testid="view-breadcrumbs"]'))) throw new Error('the list is not there after closing')
      } finally {
        await page.setViewport(view)
      }
    })

    await step('/settings lands on the first page of the list', async () => {
      await page.goto(`${BASE}/settings`, { waitUntil: 'domcontentloaded' })
      await waitForPath('/settings/profile')
      await waitForNav()
    })

    const hidden = role === 'Sales User' ? '/settings/users' : role === 'Sales Manager' ? '/settings/defaults' : null
    if (hidden) {
      await step(`a typed ${hidden}, not in a ${role}'s list, goes to the first page`, async () => {
        await page.goto(`${BASE}${hidden}`, { waitUntil: 'domcontentloaded' })
        await waitForPath('/settings/profile')
        await waitForNav()
      })
    } else {
      await step('a typed /settings/defaults opens Defaults: it is in an administrator\'s list', async () => {
        await page.goto(`${BASE}/settings/defaults`, { waitUntil: 'domcontentloaded' })
        await page.waitForFunction(() => document.body.innerText.includes('System Defaults'), { timeout: 15000 })
        if ((await addressOf(page)) !== '?settings=defaults') throw new Error(`the address is ${await addressOf(page)}`)
      })
    }

    await step('/settings/erpnext is no page: the invalid page', async () => {
      await page.goto(`${BASE}/settings/erpnext`, { waitUntil: 'domcontentloaded' })
      await page.waitForFunction(() => document.body.innerText.includes('Invalid page or not permitted to access'), {
        timeout: 15000,
      })
      if ((await addressOf(page)) !== '/settings/erpnext') throw new Error(`the address is ${await addressOf(page)}`)
    })

    if (!mayChange) {
      await step('the backend refuses a Sales User\'s change to FCRM Settings, and does not send them the key (API)', async () => {
        const { username, password } = userFor(user.key)
        const login = await fetch(`${BASE}/api/v1/auth/login/`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ usr: username, pwd: password }),
        })
        const { access } = (await login.json()).message
        const auth = { 'Content-Type': 'application/json', Authorization: `Bearer ${access}` }
        const read = await (await fetch(`${BASE}/api/v1/crm-settings/`, { headers: auth })).json()
        if ('access_key' in read.message) throw new Error('the read includes the access key')
        const response = await fetch(`${BASE}/api/v1/crm-settings/`, {
          method: 'PATCH',
          headers: auth,
          body: JSON.stringify({ brand_name: tag }),
        })
        const body = await response.json()
        if (response.status !== 403) throw new Error(`the PATCH answered ${response.status}`)
        if (body.message !== 'No permission for FCRM Settings FCRM Settings') {
          throw new Error(`the refusal reads "${body.message}"`)
        }
        console.log(`        PATCH crm-settings/: ${response.status} "${body.message}"`)
        const differing = await crmSettingsDifferences(admin, snapshot)
        if (differing.length) throw new Error(`FCRM Settings changed: ${differing.join(', ')}`)
      })
    } else {
      // -------------------------------------------------------------- General
      await step('General: a switch saves at once with Vue\'s toast, and back; a select likewise (API)', async () => {
        await open('/settings/general', 'general-settings')
        const field = 'auto_mark_replied_on_response'
        const before = Boolean((await settings())[field])
        const toggle = `[data-testid="setting-${field}"] button[role="switch"]`
        await page.click(toggle)
        await waitForToast(before ? 'Setting disabled successfully' : 'Setting enabled successfully')
        await waitForStored((doc) => Boolean(doc[field]) === !before, `${field} ${!before}`)
        await dismissToasts()
        await page.click(toggle)
        await waitForToast(before ? 'Setting enabled successfully' : 'Setting disabled successfully')
        await waitForStored((doc) => Boolean(doc[field]) === before, `${field} ${before}`)
        await dismissToasts()

        const select = '[data-testid="setting-crm_timeline_timestamp_format"] select'
        const was = (await settings()).crm_timeline_timestamp_format
        const other = was === 'Exact' ? 'Relative' : 'Exact'
        await page.select(select, other)
        await waitForToast('Setting updated successfully')
        await waitForStored((doc) => doc.crm_timeline_timestamp_format === other, `the timestamp format ${other}`)
        await shot(page, 'settings-general')
        await dismissToasts()
        await page.select(select, was)
        await waitForToast('Setting updated successfully')
        await waitForStored((doc) => doc.crm_timeline_timestamp_format === was, `the timestamp format ${was}`)
        await dismissToasts()
        await narrowShot('settings-general')
      })

      // -------------------------------------------------------------- Dashboard
      await step('Dashboard: the currency is confirmed first (closed once: nothing saved), then set (API)', async () => {
        await open('/settings/dashboard', 'dashboard-settings')
        if ((await settings()).currency) {
          console.log('        the currency was already set: the confirmation is not exercised')
          return
        }
        const choose = async () => {
          await page.click('[data-testid="dashboard-currency-link"] button')
          await page.waitForSelector('[role="dialog"] input, [data-radix-popper-content-wrapper] input', { timeout: 5000 })
          await page.type('[data-radix-popper-content-wrapper] input', 'USD')
          await page.waitForFunction(
            () => [...document.querySelectorAll('[data-radix-popper-content-wrapper] li button')].some((b) => b.innerText.trim().startsWith('USD')),
            { timeout: 10000 },
          )
          await page.evaluate(() =>
            [...document.querySelectorAll('[data-radix-popper-content-wrapper] li button')].find((b) => b.innerText.trim().startsWith('USD')).click(),
          )
          await page.waitForSelector('[data-testid="set-currency-dialog"]', { visible: true, timeout: 5000 })
          const text = await page.$eval('[data-testid="set-currency-dialog"]', (el) => el.innerText)
          for (const part of ['Set Currency', 'Are you sure you want to set the currency as USD? This cannot be changed later.']) {
            if (!text.includes(part)) throw new Error(`the confirmation reads "${text}"`)
          }
        }
        await choose()
        await page.keyboard.press('Escape')
        await page.waitForFunction(() => !document.querySelector('[data-testid="set-currency-dialog"]'), { timeout: 5000 })
        await sleep(500)
        if ((await settings()).currency) throw new Error('closing the confirmation saved the currency')
        await choose()
        await clickButton('Save', '[data-testid="set-currency-dialog"]')
        await waitForToast('Currency set as USD successfully')
        await waitForStored((doc) => doc.currency === 'USD', 'the currency USD')
        await page.waitForSelector('[data-testid="dashboard-currency"]', { timeout: 5000 })
        await dismissToasts()
      })

      await step('Dashboard: a provider that needs a key is refused with Vue\'s sentence; the switches save by Update (API)', async () => {
        await open('/settings/dashboard', 'dashboard-settings')
        if (!(await settings()).currency) throw new Error('no currency: Update cannot save')
        const before = await settings()
        await page.click('[data-testid="setting-enable_forecasting"] button[role="switch"]')
        await page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.innerText.trim() === 'Update'), { timeout: 5000 })
        await page.select('[data-testid="setting-service_provider"] select', 'exchangerate.host')
        await page.waitForSelector('[data-testid="setting-access_key"] input[type="password"]', { timeout: 5000 })
        await clickButton('Update')
        await page.waitForFunction(
          () => document.querySelector('[role="alert"]')?.innerText.includes('Please enter the Exchangerate Host access key.'),
          { timeout: 5000 },
        )
        const stored = await settings()
        if (stored.enable_forecasting !== before.enable_forecasting) throw new Error('the refused Update saved')
        await shot(page, 'settings-dashboard')
        await narrowShot('settings-dashboard')

        await page.select('[data-testid="setting-service_provider"] select', 'frankfurter.app')
        await page.waitForFunction(() => !document.querySelector('[data-testid="setting-access_key"]'), { timeout: 5000 })
        await clickButton('Update')
        await waitForToast('Dashboard settings updated successfully')
        await waitForStored((doc) => doc.enable_forecasting === !before.enable_forecasting, 'forecasting switched')
        if (await hasButton('Update')) throw new Error('Update is still offered after the save')
        await dismissToasts()
      })

      // -------------------------------------------------------------- Brand
      await step('Brand: a new name and an uploaded logo show in the sidebar once updated (API)', async () => {
        await open('/settings/brand', 'brand-settings')
        await page.click('input[aria-label="Brand Name"]', { clickCount: 3 })
        await page.type('input[aria-label="Brand Name"]', tag)
        const file = path.join(tmp, `${SETTINGS_FILE_PREFIX}${user.key}-logo.png`)
        writeFileSync(file, TINY_PNG)
        const input = await page.$('[data-testid="brand-logo"] input[type="file"]')
        await input.uploadFile(file)
        await page.waitForSelector('[data-testid="brand-logo-preview"]', { timeout: 15000 })
        const logo = await page.$eval('[data-testid="brand-logo-preview"]', (img) => img.getAttribute('src'))
        if (!logo.includes(SETTINGS_FILE_PREFIX)) throw new Error(`the preview shows ${logo}`)
        await clickButton('Update')
        await waitForStored((doc) => doc.brand_name === tag && doc.brand_logo === logo, 'the name and logo')
        await page.waitForFunction(
          (name, src) => {
            const menu = document.querySelector('button[aria-label="User menu"]')
            return menu?.innerText.includes(name) && menu.querySelector('img')?.getAttribute('src') === src
          },
          { timeout: 10000 },
          tag,
          logo,
        )
        const drawn = await page.$eval('button[aria-label="User menu"] img', (img) => img.complete && img.naturalWidth > 0)
        if (!drawn) throw new Error('the sidebar logo did not load')
        await shot(page, 'settings-brand')
        await narrowShot('settings-brand')
        console.log(`        logo ${logo}`)
      })

      await step('Brand: Remove clears the logo, here and in the sidebar, once updated (API)', async () => {
        await clickButton('Remove', '[data-testid="brand-logo"]')
        await page.waitForFunction(() => !document.querySelector('[data-testid="brand-logo-preview"]'), { timeout: 5000 })
        await clickButton('Update')
        await waitForStored((doc) => !doc.brand_logo, 'no logo')
        await page.waitForFunction(() => !document.querySelector('button[aria-label="User menu"] img'), { timeout: 10000 })
        const removed = await removeTestFiles(admin, SETTINGS_FILE_PREFIX)
        if (removed < 1) throw new Error('the uploaded file was not found to remove')
      })

      // -------------------------------------------------------------- Home Actions
      const rowLabel = `${tag} link`
      await step('Home Actions: a row added in Editing Row is saved by Update and shows in the user menu (API)', async () => {
        await open('/settings/home-actions', 'home-actions')
        const count = await page.$$eval('[data-testid="grid-dropdown_items"] [data-row]', (rows) => rows.length)
        await clickButton('Add Row')
        await page.waitForSelector(`[data-testid="grid-dropdown_items"] [data-row="${count + 1}"]`, { timeout: 5000 })
        await page.click(`[data-testid="grid-dropdown_items"] [data-row="${count + 1}"] [data-cell="label"]`)
        await page.waitForSelector('[data-testid="grid-row-dialog"]', { visible: true, timeout: 5000 })
        const title = await page.$eval('[data-testid="grid-row-dialog"]', (el) => el.innerText)
        if (!title.includes(`Editing Row ${count + 1}`)) throw new Error(`the dialog reads "${title.slice(0, 60)}"`)
        // The dialog draws the child doctype's Grid Row layout once it is read.
        await page.waitForSelector('[data-testid="grid-row-dialog"] [data-field="label"] input', { visible: true, timeout: 15000 })
        await page.type('[data-testid="grid-row-dialog"] [data-field="label"] input', rowLabel)
        await page.keyboard.press('Tab')
        await page.select('[data-testid="grid-row-dialog"] [data-field="type"] select', 'Route')
        await page.waitForSelector('[data-testid="grid-row-dialog"] [data-field="route"] input', { timeout: 5000 })
        await page.type('[data-testid="grid-row-dialog"] [data-field="route"] input', 'https://example.com/zz-verify')
        await page.keyboard.press('Tab')
        await sleep(200)
        await page.keyboard.press('Escape')
        await page.waitForFunction(() => !document.querySelector('[data-testid="grid-row-dialog"]'), { timeout: 5000 })
        await clickButton('Update')
        await waitForStored(
          (doc) => doc.dropdown_items?.some((row) => row.label === rowLabel && row.type === 'Route' && row.route === 'https://example.com/zz-verify'),
          'the new row',
        )
        await shot(page, 'settings-home-actions')
        await narrowShot('settings-home-actions')
        // The user menu is behind the dialog: close it first, and open the page again after.
        await clickClose()
        await settingsClosed()
        const rows = await openUserMenu(page)
        if (!rows.includes(rowLabel)) throw new Error(`the user menu has ${rows.join(', ')}`)
        await closeUserMenu(page)
        await open('/settings/home-actions', 'home-actions')
      })

      await step('Home Actions: the row deleted and updated is gone from the record and the user menu (API)', async () => {
        const index = await page.$$eval(
          '[data-testid="grid-dropdown_items"] [data-row]',
          (rows, label) => rows.findIndex((row) => row.querySelector('[data-cell="label"] input')?.value === label),
          rowLabel,
        )
        if (index < 0) throw new Error('the new row is not in the grid')
        await page.click(`[data-testid="grid-dropdown_items"] [data-row="${index + 1}"] button[role="checkbox"]`)
        await clickButton('Delete')
        await clickButton('Update')
        await waitForStored((doc) => !doc.dropdown_items?.some((row) => row.label === rowLabel), 'the row gone')
        await clickClose()
        await settingsClosed()
        const rows = await openUserMenu(page)
        if (rows.includes(rowLabel)) throw new Error('the user menu still has the row')
        await closeUserMenu(page)
      })
    }
  } finally {
    await step('FCRM Settings is as it was, and no settings file or test lead is left (API)', async () => {
      try {
        await runOwnCleanups(forgets)
      } finally {
        await admin?.close()
      }
      const session = await apiSession(BASE, userFor('administrator'))
      try {
        const differing = await crmSettingsDifferences(session, snapshot)
        if (differing.length) throw new Error(`FCRM Settings differs in ${differing.join(', ')}`)
        const files = await removeTestFiles(session, SETTINGS_FILE_PREFIX)
        if (files) throw new Error(`${files} settings files were left`)
        if (lead) {
          const left = await session.request('GET', `/api/v1/leads/${encodeURIComponent(lead)}/`).then(() => true, () => false)
          if (left) throw new Error(`the lead ${lead} was left`)
        }
      } finally {
        await session.close()
      }
    })
  }
}
