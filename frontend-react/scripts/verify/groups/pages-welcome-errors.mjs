/**
 * The getting-started checklist and the error pages, per user (`react/pages-4`): Vue's
 * `AppSidebar.vue` (the steps, `GettingStartedBanner`, Help), the framework's onboarding
 * (`HelpModal`, `OnboardingSteps`, `HelpCenter`, `useOnboarding`), `InvalidPage.vue`,
 * `NotPermitted.vue` and `router.js`'s catch-all and aliases.
 *
 * The checklist is stored per user (`/api/v1/onboarding/status/`). Each user's stored value is
 * read first through backend_v2's shell, exactly as it is in the database (an unset value the
 * API cannot write back), and put back the same way at the end; the API then answers what it
 * answered before. The group starts the user from a known list (the password step done, the
 * rest open), with this browser's "finished" flag cleared (`LIVE_ONBOARDING`), and checks:
 * the panel opens on load with the stored state and the locked steps; the first-lead step's
 * click opens Create Lead on the leads list and a lead made there ticks it; a comment ticks
 * its step; the task step's click goes where Vue sends it and a task made on the Tasks page
 * ticks it; Skip ticks a step; the password, convert and (for a manager) invite steps open what
 * Vue opens; Reset all unticks everything; Skip all and the banner's X turn the footer to Help,
 * which opens the help centre, whose Reset onboarding steps starts over; the minimised panel is
 * not drawn on a settings page and is back, still minimised, on leaving it. Each tick is checked
 * on the screen and in the API.
 *
 * Error pages: `/zzz` draws Invalid Page inside the layout, `/leads/view/zzz` and `/leads` land
 * on the leads list; a Sales User opening a lead they may not read sees the record's error. Once
 * per run, a signed-in user without a CRM role (a throwaway account made with backend_v2's
 * shell, since no route sets a password, and removed through the API) sees Access Denied at
 * `/not-permitted`, whatever address they ask for.
 */
import { randomBytes } from 'node:crypto'
import { addCleanup, runOwnCleanups } from '../cleanup.mjs'
import { backendShell } from '../backend-shell.mjs'
import { LIVE_ONBOARDING } from '../harness.mjs'
import { apiSession } from '../leads-data.mjs'
import { openUserMenu } from '../shell-ui.mjs'

export const name = 'pages-welcome-errors'
export const signedIn = true

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const q = (value) => encodeURIComponent(typeof value === 'string' ? value : JSON.stringify(value))
export const WELCOME_PREFIX = 'ZZ verify Welcome'
const STATUS = '/api/v1/onboarding/status/'
const KEY = 'frappecrm_onboarding_status'

const STEPS = [
  'setup_your_password',
  'create_first_lead',
  'invite_your_team',
  'convert_lead_to_deal',
  'create_first_task',
  'create_first_note',
  'add_first_comment',
  'send_first_email',
  'change_deal_status',
]
const LOCKED_UNTIL_LEAD = ['convert_lead_to_deal', 'add_first_comment', 'send_first_email', 'change_deal_status']

const READ_RAW = `
import os, json
from accounts.models import User
print("RAW " + json.dumps(User.objects.get(name=os.environ["VERIFY_ONBOARDING_USER"]).onboarding_status))
`
/** The marked line alone: `manage.py shell` prints its own lines on stdout too. */
const readRaw = (username) => {
  const line = backendShell(READ_RAW, { VERIFY_ONBOARDING_USER: username })
    .split('\n')
    .find((l) => l.startsWith('RAW '))
  if (line === undefined) throw new Error('the stored value could not be read')
  return line.slice(4)
}
const WRITE_RAW = `
import os, json
from accounts.models import User
User.objects.filter(name=os.environ["VERIFY_ONBOARDING_USER"]).update(onboarding_status=json.loads(os.environ["VERIFY_ONBOARDING_RAW"]))
`
const CREATE_NO_ROLE = `
import os
from accounts.models import User
name = os.environ["VERIFY_THROWAWAY_USER"]
User.objects.filter(name=name).delete()
User.objects.create_user(name, os.environ["VERIFY_THROWAWAY_PWD"], first_name="Verify")
`
const REMOVE_NO_ROLE = `
import os
from accounts.models import User
User.objects.filter(name=os.environ["VERIFY_THROWAWAY_USER"]).delete()
`

/** The no-role check runs once per run, not per user. */
let noRoleDone = false

export async function run(ctx) {
  const { page, BASE, step, shot, shotAs, user, userFor } = ctx
  const admin = userFor('administrator')
  const isSalesUser = user.key === 'sales-user'
  const steps = STEPS.filter((s) => s !== 'invite_your_team' || !isSalesUser)
  const total = steps.length
  const tag = `${WELCOME_PREFIX} ${user.key}`

  // ---------------------------------------------------------------- page helpers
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
  const waitForToast = (text) =>
    page.waitForFunction((t) => [...document.querySelectorAll('[data-sonner-toast]')].some((el) => el.innerText.includes(t)), { timeout: 15000 }, text)
  const panel = '[data-testid="onboarding-panel"]'
  const waitPanel = () => page.waitForSelector(panel, { visible: true, timeout: 20000 })
  const panelRows = () =>
    page.$$eval(`${panel} li[data-step]`, (rows) =>
      rows.map((row) => ({ name: row.dataset.step, completed: row.dataset.completed === 'true', locked: row.dataset.locked === 'true' })),
    )
  const panelHeading = () => page.$eval(`${panel} .font-medium`, (el) => el.innerText.trim()).catch(() => '')
  const minimized = () => page.$eval(panel, (el) => el.dataset.minimized === 'true')
  const bannerCount = () => page.$eval('[data-testid="getting-started-count"]', (el) => el.innerText.trim()).catch(() => null)
  const sidebarEntries = () => page.$$eval('aside [data-sidebar-entry]', (rows) => rows.map((row) => row.dataset.sidebarEntry))
  const clickStep = (name) => page.click(`${panel} li[data-step="${name}"]`)
  const stepButton = async (name, label) => {
    const row = `${panel} li[data-step="${name}"]`
    await page.hover(row)
    await page.waitForFunction((r, l) => [...document.querySelectorAll(`${r} button`)].some((b) => b.innerText.trim() === l && b.offsetParent), { timeout: 5000 }, row, label)
    await page.evaluate((r, l) => [...document.querySelectorAll(`${r} button`)].find((b) => b.innerText.trim() === l).click(), row, label)
  }
  const dialogHeading = () => page.$$eval('[role="dialog"] h2', (items) => items.map((h) => h.innerText.trim()))
  const waitDialog = (heading) =>
    page.waitForFunction((h) => [...document.querySelectorAll('[role="dialog"] h2')].some((el) => el.innerText.trim() === h), { timeout: 15000 }, heading)
  const dialogGone = (heading) =>
    page.waitForFunction((h) => ![...document.querySelectorAll('[role="dialog"] h2')].some((el) => el.innerText.trim() === h), { timeout: 15000 }, heading)
  const path = () => page.evaluate(() => location.pathname)

  // ---------------------------------------------------------------- the stored checklist
  let mine = null
  let api = null
  let raw = null
  let before = null
  const forgets = []
  const records = { leads: [] }

  const stored = async () => {
    const list = (await mine.request('GET', STATUS))?.[KEY]
    return Array.isArray(list) ? list : []
  }
  const storedState = async () => Object.fromEntries((await stored()).map((s) => [s.name, Boolean(s.completed)]))
  const waitStored = async (name, value) => {
    const deadline = Date.now() + 10000
    for (;;) {
      const state = await storedState()
      if (state[name] === value) return state
      if (Date.now() > deadline) throw new Error(`the API holds ${name}=${state[name]}, not ${value}`)
      await sleep(300)
    }
  }
  const waitAllStored = async (value) => {
    const deadline = Date.now() + 10000
    for (;;) {
      const list = await stored()
      if (list.length === total && list.every((s) => Boolean(s.completed) === value)) return
      if (Date.now() > deadline) throw new Error(`the API holds ${JSON.stringify(list)}`)
      await sleep(300)
    }
  }
  const waitRow = (name, completed) =>
    page.waitForFunction(
      (p, n, c) => document.querySelector(`${p} li[data-step="${n}"]`)?.dataset.completed === String(c),
      { timeout: 10000 },
      panel,
      name,
      completed,
    )
  /** Back to the user's real stored value, exactly, and this browser's flag set again. */
  const restore = async () => {
    if (raw !== null) backendShell(WRITE_RAW, { VERIFY_ONBOARDING_USER: user.username, VERIFY_ONBOARDING_RAW: raw })
  }
  const removeOwn = async (session) => {
    const names = async (resource, filters) =>
      ((await session.request('GET', `/api/v1/${resource}/?filters=${q(filters)}&fields=${q(['name'])}&limit_page_length=0`)) ?? []).map((r) => String(r.name))
    const tasks = await names('tasks', { title: ['like', `${tag}%`] })
    if (tasks.length) await session.request('POST', '/api/v1/tasks/bulk-delete/', { items: tasks, delete_linked: true })
    const leads = await names('leads', { first_name: ['like', `${tag}%`] })
    if (leads.length) {
      const result = await session.request('POST', '/api/v1/leads/bulk-delete/', { items: leads, delete_linked: true })
      if (result?.failed?.length) throw new Error(`leads not deleted: ${result.failed.map((f) => `${f.name} (${f.message})`).join(', ')}`)
    }
  }
  const asAdmin = async (work) => {
    const session = await apiSession(BASE, admin)
    try {
      return await work(session)
    } finally {
      await session.close()
    }
  }

  await step('set up: the stored checklist read (backend_v2 shell and API), a known list stored, the live checklist on in this browser', async () => {
    mine = await apiSession(BASE, user)
    api = await apiSession(BASE, admin)
    await removeOwn(api)
    forgets.push(addCleanup(`the pages-welcome-errors records of ${user.key}`, () => asAdmin(removeOwn)))
    raw = readRaw(user.username)
    before = await mine.request('GET', STATUS)
    forgets.push(addCleanup(`the stored onboarding of ${user.username}`, restore))
    await mine.request('POST', STATUS, {
      appName: 'frappecrm',
      steps: JSON.stringify(steps.map((name) => ({ name, completed: name === 'setup_your_password' }))),
    })
    await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' })
    await page.evaluate(
      (live, username) => {
        sessionStorage.setItem(live, '1')
        for (const key of ['isOnboardingStepsCompletedfrappecrm', 'firstLead', 'firstDeal']) localStorage.removeItem(`${key}${username}`)
      },
      LIVE_ONBOARDING,
      user.username,
    )
    console.log(`        stored before: ${JSON.stringify(before)}`)
  })
  if (raw === null) {
    await step('remove the test records', () => runOwnCleanups(forgets))
    return
  }

  try {
    await step(`the panel opens on load with the stored state: 1/${total}, the steps that wait on the first lead locked`, async () => {
      await page.goto(`${BASE}/leads/view`, { waitUntil: 'domcontentloaded' })
      await waitPanel()
      await page.waitForFunction((p) => document.querySelectorAll(`${p} li[data-step]`).length > 0, { timeout: 10000 }, panel)
      const rows = await panelRows()
      if (JSON.stringify(rows.map((r) => r.name)) !== JSON.stringify(steps)) throw new Error(`steps: ${rows.map((r) => r.name).join(', ')}`)
      const state = await storedState()
      for (const row of rows) {
        if (row.completed !== Boolean(state[row.name])) throw new Error(`${row.name} shows completed=${row.completed}, the API ${state[row.name]}`)
        if (row.locked !== LOCKED_UNTIL_LEAD.includes(row.name)) throw new Error(`${row.name} locked=${row.locked}`)
      }
      if ((await panelHeading()) !== 'Getting started') throw new Error(`the panel's heading reads "${await panelHeading()}"`)
      const text = await page.$eval(panel, (el) => el.innerText)
      const percent = Math.floor((1 / total) * 100)
      for (const want of ['Welcome to OpenCRM', `1/${total} steps completed`, `${percent}% completed`, 'Reset all', 'Skip all', 'Help centre']) {
        if (!text.includes(want)) throw new Error(`the panel lacks "${want}": ${text}`)
      }
      if ((await bannerCount()) !== `1/${total} steps`) throw new Error(`the banner reads ${await bannerCount()}`)
      const entries = await sidebarEntries()
      if (!entries.includes('Getting started') || entries.includes('Help')) throw new Error(`sidebar: ${entries.join(', ')}`)
      await sleep(300)
      await shot(page, 'welcome-checklist')
    })

    await step('Create your first lead: the click opens Create Lead on the leads list; the new lead ticks it (screen and API)', async () => {
      await clickStep('create_first_lead')
      await waitDialog('Create Lead')
      if (!/^\/leads\/view/.test(await path())) throw new Error(`the step went to ${await path()}`)
      if (!(await minimized())) throw new Error('the panel did not minimise')
      await page.waitForFunction(() => !document.querySelector('[role="dialog"]').innerText.includes('Loading…'), { timeout: 10000 })
      const first = await page.waitForSelector('xpath/.//div[@role="dialog"]//label[normalize-space(text())="First Name"]/following::input[1]', { timeout: 15000 })
      await first.type(`${tag} lead`)
      await page.keyboard.press('Tab')
      await clickText('[role="dialog"] button', 'Create')
      await page.waitForFunction(() => /^\/leads\/CRM-LEAD-/.test(location.pathname), { timeout: 15000 })
      records.leads.push((await path()).split('/').pop())
      await waitStored('create_first_lead', true)
      await page.waitForFunction((p) => document.querySelector(p)?.dataset.minimized === 'false', { timeout: 10000 }, panel)
      await waitRow('create_first_lead', true)
      const rows = await panelRows()
      const unlocked = rows.filter((r) => LOCKED_UNTIL_LEAD.slice(0, 3).includes(r.name) && r.locked)
      if (unlocked.length) throw new Error(`still locked: ${unlocked.map((r) => r.name).join(', ')}`)
      if ((await bannerCount()) !== `2/${total} steps`) throw new Error(`the banner reads ${await bannerCount()}`)
      const remembered = await page.evaluate((u) => localStorage.getItem(`firstLead${u}`), user.username)
      if (remembered !== records.leads[0]) throw new Error(`firstLead is ${remembered}`)
      await sleep(400)
      await shot(page, 'welcome-step-ticked')
    })

    await step('a comment on the lead ticks Add your first comment (screen and API)', async () => {
      await page.goto(`${BASE}/leads/${records.leads[0]}#comments`, { waitUntil: 'domcontentloaded' })
      await waitPanel()
      await page.waitForSelector('[data-testid="open-comment-box"]', { visible: true, timeout: 15000 })
      await page.click('[data-testid="open-comment-box"]')
      await page.waitForSelector('[data-testid="comment-box"] .ProseMirror', { timeout: 15000 })
      await page.click('[data-testid="comment-box"] .ProseMirror')
      await page.keyboard.type(`${tag} comment`)
      await page.click('[data-testid="comment-submit"]')
      await waitForToast('Comment sent')
      await waitStored('add_first_comment', true)
      await waitRow('add_first_comment', true)
    })

    await step('Create your first task: the click goes where Vue sends it (the first deal’s Tasks tab, else the Tasks list); a task made on the Tasks page ticks it', async () => {
      const deal = await mine.request('GET', '/api/v1/onboarding/first-deal/')
      await clickStep('create_first_task')
      if (deal) {
        await page.waitForFunction((d) => location.pathname === `/deals/${d}` && location.hash === '#tasks', { timeout: 15000 }, deal)
        console.log(`        went to the first deal the user can read, ${deal}, on Tasks`)
      } else {
        await page.waitForFunction(() => location.pathname.startsWith('/tasks/view'), { timeout: 15000 })
      }
      await page.goto(`${BASE}/tasks/view/list`, { waitUntil: 'domcontentloaded' })
      await page.waitForFunction(() => document.querySelector('header button'), { timeout: 15000 })
      await clickText('header button', 'Create')
      await waitDialog('Create Task')
      await page.waitForFunction(() => [...document.querySelectorAll('[role="dialog"]')].pop().querySelector('[data-field="title"] input'), { timeout: 15000 })
      const input = await page.evaluateHandle(() => [...document.querySelectorAll('[role="dialog"]')].pop().querySelector('[data-field="title"] input'))
      await input.type(`${tag} task`)
      await page.keyboard.press('Tab')
      await clickText('[role="dialog"] button', 'Create')
      await dialogGone('Create Task')
      await waitStored('create_first_task', true)
      await waitPanel()
      await waitRow('create_first_task', true)
    })

    await step('the panel by keyboard: Tab from a step reaches its Skip, which Enter presses; Enter on a step opens it', async () => {
      const row = `${panel} li[data-step="create_first_note"]`
      const focused = () => page.evaluate((r) => (document.activeElement?.closest(r) ? document.activeElement.innerText.trim() : null), row)
      await page.waitForSelector(row, { timeout: 5000 })
      await page.focus(`${row} button`)
      await page.keyboard.press('Tab')
      if ((await focused()) !== 'Skip') throw new Error(`Tab went to ${await focused()}`)
      await sleep(300)
      const opacity = await page.evaluate(() => getComputedStyle(document.activeElement).opacity)
      if (opacity !== '1') throw new Error(`Skip has the focus and is drawn at ${opacity}`)
      await shot(page, 'review3-6-3-step')
      await page.keyboard.press('Enter')
      await waitStored('create_first_note', true)
      await waitRow('create_first_note', true)
      await page.focus(`${row} button:not([disabled])`)
      if ((await focused()) !== 'Reset') throw new Error('a completed step has no Reset to reach')
      await page.keyboard.press('Enter')
      await waitStored('create_first_note', false)
      await waitRow('create_first_note', false)
      await page.focus(`${row} button`)
      await page.keyboard.press('Enter')
      await page.waitForFunction((p) => document.querySelector(p)?.dataset.minimized === 'true', { timeout: 10000 }, panel)
      await page.goto(`${BASE}/tasks/view/list`, { waitUntil: 'domcontentloaded' })
      await waitPanel()
      await page.waitForSelector(row, { timeout: 10000 })
    })

    await step('Skip ticks a step without doing it (screen and API)', async () => {
      await stepButton('create_first_note', 'Skip')
      await waitStored('create_first_note', true)
      await waitRow('create_first_note', true)
    })

    await step('the password, convert and invite steps open what Vue opens', async () => {
      await clickStep('setup_your_password')
      // Completed, so the click does nothing; Reset reopens it, and then it opens the dialog.
      await sleep(400)
      if ((await dialogHeading()).includes('Change Password')) throw new Error('a completed step opened its dialog')
      await stepButton('setup_your_password', 'Reset')
      await waitStored('setup_your_password', false)
      await waitRow('setup_your_password', false)
      await clickStep('setup_your_password')
      await waitDialog('Change Password')
      if (!(await minimized())) throw new Error('the panel did not minimise')
      await page.keyboard.press('Escape')
      await dialogGone('Change Password')

      await page.click(`${panel} button[aria-label="Maximize"]`)
      await clickStep('convert_lead_to_deal')
      await waitDialog('Convert lead to deal')
      await clickText('[role="dialog"] button', 'Convert')
      await page.waitForFunction((l) => location.pathname === `/leads/${l}`, { timeout: 15000 }, records.leads[0])

      if (!isSalesUser) {
        await page.click(`${panel} button[aria-label="Maximize"]`)
        await clickStep('invite_your_team')
        // Vue opens Settings on Invite User; here that page has its own address.
        await page.waitForFunction(() => location.pathname === '/settings/invite', { timeout: 15000 }).catch(async () => {
          throw new Error(`the step went to ${await path()}`)
        })
        await page.waitForSelector('[data-testid="invite-user"]', { timeout: 15000 })
      }
    })

    await step('Reset all unticks every step (screen and API)', async () => {
      await page.goto(`${BASE}/leads/view`, { waitUntil: 'domcontentloaded' })
      await waitPanel()
      await page.waitForFunction((p) => document.querySelectorAll(`${p} li[data-step]`).length > 0, { timeout: 10000 }, panel)
      await clickText(`${panel} button`, 'Reset all')
      await waitAllStored(false)
      await page.waitForFunction((p) => [...document.querySelectorAll(`${p} li[data-step]`)].every((r) => r.dataset.completed === 'false'), { timeout: 10000 }, panel)
      if ((await bannerCount()) !== `0/${total} steps`) throw new Error(`the banner reads ${await bannerCount()}`)
      const banner = await page.$eval('[data-testid="getting-started-banner"]', (el) => el.innerText)
      if (!banner.includes('Start now')) throw new Error(`the banner reads ${banner}`)
    })

    await step('Skip all, then the banner’s X: the footer shows Help, which opens the help centre; its Reset onboarding steps starts over', async () => {
      await clickText(`${panel} button`, 'Skip all')
      await waitAllStored(true)
      await page.waitForFunction(() => document.querySelector('[data-testid="getting-started-banner"]')?.innerText.includes('You are all set'), { timeout: 10000 })
      await page.click('[data-testid="getting-started-banner"] button[aria-label="Close"]')
      await page.waitForFunction(() => document.querySelector('aside [data-sidebar-entry="Help"]'), { timeout: 10000 })
      const entries = await sidebarEntries()
      if (entries.includes('Getting started')) throw new Error(`sidebar: ${entries.join(', ')}`)
      await page.waitForFunction((p) => document.querySelector(`${p} [data-testid="help-articles"]`), { timeout: 10000 }, panel)
      if ((await panelHeading()) !== 'Help center') throw new Error(`the panel's heading reads "${await panelHeading()}"`)

      // A new page load: finished, so the panel stays shut until Help opens it.
      await page.goto(`${BASE}/leads/view`, { waitUntil: 'domcontentloaded' })
      await page.waitForSelector('aside [data-sidebar-entry="Help"]', { timeout: 20000 })
      await sleep(800)
      if (await page.$(panel)) throw new Error('the panel opened on load for a finished user')
      await page.click('aside [data-sidebar-entry="Help"]')
      await waitPanel()
      await page.type(`${panel} input[placeholder="Search articles..."]`, 'call')
      await page.waitForFunction((p) => document.querySelector(`${p} [data-testid="help-articles"]`).innerText.trim() === 'Activities', { timeout: 5000 }, panel)
      await clickText(`${panel} [data-testid="help-articles"] button`, 'Activities')
      await page.waitForFunction((p) => document.querySelector(`${p} [data-testid="help-articles"]`).innerText.includes('Call Logs'), { timeout: 5000 }, panel)
      await sleep(300)
      await shot(page, 'welcome-help')

      await page.click(`${panel} button[aria-label="More options"]`)
      await page.waitForSelector('[role="menu"]', { visible: true, timeout: 5000 })
      await clickText('[role="menuitem"]', 'Reset onboarding steps')
      await waitAllStored(false)
      await page.waitForFunction((p) => document.querySelectorAll(`${p} li[data-step]`).length > 0, { timeout: 10000 }, panel)
      if ((await panelHeading()) !== 'Getting started') throw new Error(`the panel's heading reads "${await panelHeading()}"`)
      await page.waitForSelector('[data-testid="getting-started-banner"]', { timeout: 10000 })
      if ((await sidebarEntries()).includes('Help')) throw new Error('Help still shows')
    })

    // Settings are pages here, where Vue's are a dialog over the panel: the panel is not drawn
    // on them, and comes back as it was on leaving (VUE_DIVERGENCES 18).
    const settingsPage = isSalesUser ? '/settings/profile' : '/settings/email-accounts'
    await step(`the minimised panel is not drawn on ${settingsPage}, and is back, still minimised, on leaving Settings`, async () => {
      await waitPanel()
      if (!(await minimized())) await page.click(`${panel} button[aria-label="Minimize"]`)
      await page.waitForFunction((p) => document.querySelector(p)?.dataset.minimized === 'true', { timeout: 5000 }, panel)

      // In-app navigation throughout: a page load would start the panel's state afresh.
      await openUserMenu(page)
      await page.evaluate(() =>
        [...document.querySelectorAll('[role="menu"] [role="menuitem"]')].find((i) => i.innerText.trim() === 'Settings').click(),
      )
      await page.waitForFunction(() => location.pathname === '/settings/profile', { timeout: 15000 })
      if (!isSalesUser) {
        await page.click('[data-testid="settings-nav"] [data-settings-item="Accounts"]')
        await page.waitForFunction((t) => location.pathname === t, { timeout: 15000 }, settingsPage)
      }
      await page.waitForSelector('[data-testid="settings-nav"]', { timeout: 15000 })
      await sleep(800)
      if (await page.$(panel)) throw new Error(`the panel is drawn on ${await path()}`)
      await shot(page, 'welcome-panel-off-settings')

      // Settings is a dialog over the sidebar: closed first.
      await page.click('[data-settings-dialog] > button[aria-label="Close"]')
      await page.waitForFunction(() => !document.querySelector('[data-settings-dialog]'), { timeout: 15000 })
      await page.click('aside [data-sidebar-entry="Leads"]')
      await page.waitForFunction(() => location.pathname.startsWith('/leads/view'), { timeout: 15000 })
      await waitPanel()
      if (!(await minimized())) throw new Error('the panel came back maximised')
    })

    // ---------------------------------------------------------------- error pages
    await step('/zzz draws Invalid Page inside the layout, at 600 px too (no banner, no panel); its Leads button opens the leads list', async () => {
      await page.goto(`${BASE}/zzz`, { waitUntil: 'domcontentloaded' })
      await page.waitForSelector('[data-testid="invalid-page"]', { timeout: 20000 })
      if (!(await page.$('aside'))) throw new Error('no sidebar')
      const text = await page.$eval('[data-testid="invalid-page"]', (el) => el.innerText)
      if (!text.includes('Invalid page or not permitted to access') || !text.includes('Leads')) throw new Error(`the page reads ${text}`)
      await page.click(`${panel} button[aria-label="Close"]`).catch(() => {})
      await sleep(300)
      await shot(page, 'invalid-page')
      // Narrow, Vue's mobile layout: the same page, and neither the banner nor the panel.
      const view = page.viewport()
      await page.setViewport({ ...view, width: 600, height: 900 })
      try {
        await page.goto(`${BASE}/zzz`, { waitUntil: 'domcontentloaded' })
        await page.waitForSelector('[data-testid="invalid-page"]', { visible: true, timeout: 20000 })
        await sleep(800)
        if (await page.$(panel)) throw new Error('the panel opened on a narrow screen')
        if (await page.$('[data-testid="getting-started-banner"]')) throw new Error('the banner shows on a narrow screen')
        if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) throw new Error('the page scrolls sideways')
        await shot(page, 'invalid-page-narrow')
      } finally {
        await page.setViewport(view)
      }
      await page.goto(`${BASE}/zzz`, { waitUntil: 'domcontentloaded' })
      await page.waitForSelector('[data-testid="invalid-page"]', { visible: true, timeout: 20000 })
      await clickText('[data-testid="invalid-page"] a', 'Leads')
      await page.waitForFunction(() => location.pathname === '/leads/view/list', { timeout: 15000 })
    })

    await step('/leads/view/zzz and /leads land on the leads list, as Vue’s guard and alias send them', async () => {
      for (const address of ['/leads/view/zzz', '/leads', '/deals']) {
        await page.goto(`${BASE}${address}`, { waitUntil: 'domcontentloaded' })
        const want = address === '/deals' ? '/deals/view/list' : '/leads/view/list'
        await page.waitForFunction((w) => location.pathname === w, { timeout: 15000 }, want).catch(async () => {
          throw new Error(`${address} landed on ${await path()}`)
        })
      }
    })

    if (isSalesUser) {
      let privateLead = null
      await step('set up: a lead the Sales User may not read (API, as Administrator)', async () => {
        privateLead = (await api.request('POST', '/api/v1/leads/', { first_name: `${tag} private`, status: 'New', lead_owner: 'Administrator' })).name
      })
      if (privateLead) {
        await step(
          'a lead the user may not read shows the record’s error with the backend’s sentence',
          async () => {
            await page.goto(`${BASE}/leads/${privateLead}`, { waitUntil: 'domcontentloaded' })
            await page.waitForFunction(() => document.body.innerText.includes('Error occurred'), { timeout: 20000 })
            const text = await page.evaluate(() => document.querySelector('main').innerText)
            if (!text.includes(`No permission for CRM Lead ${privateLead}`)) throw new Error(`the page reads ${text}`)
            await page.click(`${panel} button[aria-label="Close"]`).catch(() => {})
            await sleep(300)
            await shot(page, 'record-not-permitted')
          },
          {
            expect: [
              { status: 403, path: `/api/v1/leads/${privateLead}/` },
              // The permissions route is asked with the record and answers the same.
              { status: 403, path: `/api/v1/leads/${privateLead}/permissions/` },
            ],
          },
        )
      }
    }

    if (!noRoleDone) {
      noRoleDone = true
      await noCrmRole(ctx)
    }
  } finally {
    await step('remove the test records, put the stored checklist back exactly, the flag on again', async () => {
      try {
        await runOwnCleanups(forgets)
        const after = await mine.request('GET', STATUS)
        if (JSON.stringify(after) !== JSON.stringify(before)) throw new Error(`the API now answers ${JSON.stringify(after)}, before ${JSON.stringify(before)}`)
        const rawAfter = readRaw(user.username)
        if (rawAfter !== raw) throw new Error('the stored value differs from before')
        await page.evaluate(
          (live, username) => {
            sessionStorage.removeItem(live)
            localStorage.setItem(`isOnboardingStepsCompletedfrappecrm${username}`, 'true')
            localStorage.removeItem(`firstLead${username}`)
            localStorage.removeItem(`firstDeal${username}`)
          },
          LIVE_ONBOARDING,
          user.username,
        )
      } finally {
        await api?.close()
        await mine?.close()
      }
    })
  }
}

/**
 * A signed-in user without a CRM role: Access Denied at `/not-permitted`, outside the layout,
 * whatever address they ask for; its button signs out. In a context of its own, so the
 * session's user stays signed in.
 */
async function noCrmRole(ctx) {
  const { page, BASE, step, shotAs } = ctx
  const throwaway = {
    VERIFY_THROWAWAY_USER: `verify-disabled-norole-${randomBytes(4).toString('hex')}@example.com`,
    VERIFY_THROWAWAY_PWD: randomBytes(18).toString('base64url'),
  }
  const forget = addCleanup(`the account without a CRM role ${throwaway.VERIFY_THROWAWAY_USER}`, async () =>
    backendShell(REMOVE_NO_ROLE, throwaway),
  )
  let created = false
  await step('set up: an account with no CRM role (backend_v2 shell: no route sets a password)', async () => {
    backendShell(CREATE_NO_ROLE, throwaway)
    created = true
  })
  if (!created) {
    forget()
    return
  }
  const context = await page.browser().createBrowserContext()
  try {
    const other = await context.newPage()
    await other.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 })
    const errors = []
    other.on('pageerror', (error) => errors.push(error.message))
    await step('a user without a CRM role sees Access Denied at /not-permitted, and cannot reach the lists', async () => {
      await other.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' })
      await other.waitForSelector('input[name="username"]', { timeout: 10000 })
      await other.type('input[name="username"]', throwaway.VERIFY_THROWAWAY_USER)
      await other.type('input[name="password"]', throwaway.VERIFY_THROWAWAY_PWD)
      await other.click('button[type="submit"]')
      await other.waitForFunction(() => location.pathname === '/not-permitted' && document.body.innerText.includes('Access Denied'), { timeout: 20000 })
      const text = await other.evaluate(() => document.body.innerText)
      for (const want of ['You do not have enough permissions to access OpenCRM.', 'Login with Different Account']) {
        if (!text.includes(want)) throw new Error(`the page reads ${text}`)
      }
      if (await other.$('aside')) throw new Error('the sidebar is drawn')
      await shotAs(other, 'no-crm-role', 'no-role-user')
      for (const address of ['/leads/view/list', '/deals/view', '/zzz']) {
        await other.goto(`${BASE}${address}`, { waitUntil: 'domcontentloaded' })
        await other.waitForFunction(() => location.pathname === '/not-permitted' && document.body.innerText.includes('Access Denied'), { timeout: 20000 }).catch(async () => {
          throw new Error(`${address} landed on ${await other.evaluate(() => location.pathname)}`)
        })
        if (await other.$('aside')) throw new Error(`${address} drew the sidebar`)
      }
      await other.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === 'Login with Different Account').click())
      await other.waitForFunction(() => location.pathname === '/login', { timeout: 15000 })
      if (errors.length) throw new Error(`page errors: ${errors.join('; ')}`)
    })
  } finally {
    await context.close().catch(() => {})
    await step('remove the account without a CRM role (API, as Administrator)', async () => {
      const session = await apiSession(BASE, ctx.userFor('administrator'))
      try {
        await session.request('DELETE', `/api/v1/users/${encodeURIComponent(throwaway.VERIFY_THROWAWAY_USER)}/`)
      } finally {
        await session.close()
      }
      forget()
    })
  }
}
