/**
 * Assignment Rules and SLA Policies, per user (`react/settings-5`): `AssignmentRules/*` and
 * `Sla/*`, their ordinary parts. The condition builder is not built, so neither screen offers New
 * and conditions are shown read-only; each save here is checked to leave the stored conditions
 * byte for byte as they were, and its request to carry none of them.
 *
 * An enabled rule or policy changes how every new lead and deal is assigned and timed. The group
 * works only on its own (`rules-data.mjs`): a `ZZ verify rule …`, a `ZZ verify sla …` with ten
 * fillers (so the list's search shows), and a `ZZ verify holidays …` list, made through the API as
 * Administrator, disabled, never default, with conditions that match nothing. A rule or policy is
 * enabled only for the one step that checks the switch and disabled again in the next. Every
 * other rule and policy is snapshotted first and compared at the end.
 *
 * Administrator: the rules list, a priority change, the enable switch's refusal with no users;
 * the rule: Vue's missing-field toast, description, a schedule day, routing, an assignee, Save
 * (conditions unchanged); enable and disable once it has users; a rename; Unsaved Changes from the
 * back button and from the settings menu; Duplicate (the copy opens) and Delete. SLA: the list and
 * its search; the policy: Rolling Responses, a start date, a priority row through its modal (its
 * reachable sentence), a working-hours row through its modal (each sentence), the holiday list,
 * Save (conditions unchanged); a rename; Unsaved Changes; enable and disable; Duplicate and
 * Delete.
 * Sales Manager: the rules list from `summary/`; a priority change and opening the rule are
 * refused with the backend's sentence; SLA as Administrator.
 * Sales User: neither page in the menu, a typed address goes to Profile asking nothing; the
 * backend refuses them a rule and a policy (status and sentence).
 */
import { addCleanup, runOwnCleanups } from '../cleanup.mjs'
import { apiSession } from '../leads-data.mjs'
import {
  HOLIDAYS_PREFIX,
  RULE_CONDITIONS,
  RULE_PREFIX,
  SLA_CONDITIONS,
  SLA_PREFIX,
  createHolidayList,
  createRule,
  createSla,
  othersChanged,
  removeTestRules,
  ruleRoute,
  slaRoute,
  snapshotOthers,
} from '../rules-data.mjs'
import { openUserMenu } from '../shell-ui.mjs'

export const name = 'settings-rules'
export const signedIn = true

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const ROLE = { administrator: 'System Manager', 'sales-manager': 'Sales Manager', 'sales-user': 'Sales User' }
const CONDITION_KEYS = ['assign_condition', 'assign_condition_json', 'unassign_condition', 'unassign_condition_json', 'condition', 'condition_json']

export async function run(ctx) {
  const { page, BASE, step, shot, user, userFor } = ctx
  const role = ROLE[user.key]
  const isAdmin = role === 'System Manager'
  const isManager = role !== 'Sales User'
  const forgets = []
  const ruleName = `${RULE_PREFIX} ${user.key}`
  const renamedRule = `${ruleName} renamed`
  const copyRule = `${ruleName} copy`
  const slaName = `${SLA_PREFIX} ${user.key}`
  const renamedSla = `${slaName} renamed`
  const copySla = `${slaName} copy`
  const holidays = `${HOLIDAYS_PREFIX} ${user.key}`
  const prefixes = { rule: ruleName, sla: slaName, holidays }
  let admin = null
  let others = null

  // ---------------------------------------------------------------- helpers
  const path_ = () => page.evaluate(() => location.pathname)
  const waitForPath = (want, timeout = 15000) =>
    page.waitForFunction((p) => location.pathname === p, { timeout }, want).catch(async () => {
      throw new Error(`the address is ${await path_()}, not ${want}`)
    })
  const waitForToast = (fragment, timeout = 15000) =>
    page
      .waitForFunction(
        (text) => [...document.querySelectorAll('[data-sonner-toast]')].some((t) => t.innerText.includes(text)),
        { timeout },
        fragment,
      )
      .catch(async () => {
        const seen = await page.evaluate(() => [...document.querySelectorAll('[data-sonner-toast]')].map((t) => t.innerText).join(' | '))
        throw new Error(`no toast "${fragment}" (toasts: ${seen || 'none'})`)
      })
  const dismissToasts = async () => {
    await page.evaluate(() =>
      document.querySelectorAll('[data-sonner-toast] button[aria-label="Close toast"]').forEach((b) => b.click()),
    )
    await page.waitForFunction(() => !document.querySelector('[data-sonner-toast]'), { timeout: 15000 }).catch(() => {})
  }
  const waitForText = (text, scope = 'body', timeout = 15000) =>
    page
      .waitForFunction((t, sel) => document.querySelector(sel)?.innerText.includes(t), { timeout }, text, scope)
      .catch(() => {
        throw new Error(`the page never read "${text}" in ${scope}`)
      })
  const clickButton = async (text, scope = 'body') => {
    await page
      .waitForFunction(
        (label, sel) =>
          [...(document.querySelector(sel)?.querySelectorAll('button, [role="menuitem"]') ?? [])].some(
            (b) => b.innerText.trim() === label && !b.disabled,
          ),
        { timeout: 10000 },
        text,
        scope,
      )
      .catch(() => {
        throw new Error(`no "${text}" button in ${scope}`)
      })
    await page.evaluate(
      (label, sel) =>
        [...document.querySelector(sel).querySelectorAll('button, [role="menuitem"]')]
          .find((b) => b.innerText.trim() === label && !b.disabled)
          .click(),
      text,
      scope,
    )
    await sleep(250)
  }
  const hasButton = (text, scope = 'body') =>
    page.evaluate(
      (label, sel) => [...(document.querySelector(sel)?.querySelectorAll('button') ?? [])].some((b) => b.innerText.trim() === label),
      text,
      scope,
    )
  const saveEnabled = (scope) =>
    page.evaluate(
      (sel) => [...(document.querySelector(sel)?.querySelectorAll('button') ?? [])].some((b) => b.innerText.trim() === 'Save' && !b.disabled),
      scope,
    )
  /**
   * Empties a box and types `value`; checks the box is empty first (a lost selection once appended
   * to the old text). A box that goes once emptied (the SLA list's search) counts as empty.
   */
  const typeInto = async (selector, value) => {
    const current = () => page.$eval(selector, (el) => el.value).catch(() => '')
    for (let attempt = 0; attempt < 3; attempt++) {
      await page.click(selector, { clickCount: 3 })
      await page.$eval(selector, (el) => el.select())
      await page.keyboard.press('Backspace')
      await sleep(100)
      if ((await current()) === '') break
    }
    if ((await current()) !== '') throw new Error(`${selector} would not empty`)
    if (value) await page.type(selector, value)
  }
  /** Sets a controlled input's value as typing would, then leaves the box. */
  const setValue = async (selector, value) => {
    await page.$eval(
      selector,
      (el, v) => {
        el.focus()
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
        setter.call(el, v)
        el.dispatchEvent(new Event('input', { bubbles: true }))
      },
      value,
    )
    await sleep(100)
    await page.$eval(selector, (el) => el.blur())
    await sleep(150)
  }
  const blur = async (selector) => {
    await page.$eval(selector, (el) => {
      el.focus()
      el.blur()
    })
    await sleep(150)
  }
  const alertsIn = (scope) => page.$$eval(`${scope} [role="alert"]`, (els) => els.map((e) => e.innerText.trim()))
  const expectAlert = async (scope, sentence) => {
    await page
      .waitForFunction(
        (sel, want) => [...document.querySelectorAll(`${sel} [role="alert"]`)].some((e) => e.innerText.trim() === want),
        { timeout: 5000 },
        scope,
        sentence,
      )
      .catch(async () => {
        throw new Error(`no "${sentence}" in ${scope} (it says ${JSON.stringify(await alertsIn(scope))})`)
      })
  }
  const open = async (to, testId) => {
    await page.goto(`${BASE}${to}`, { waitUntil: 'domcontentloaded' })
    await waitForPath(to)
    await page.waitForSelector(`[data-testid="${testId}"]`, { timeout: 15000 })
    await sleep(300)
  }
  const openMenu = async (selector) => {
    await page.waitForSelector(selector, { visible: true, timeout: 10000 })
    await page.click(selector)
    await page.waitForSelector('[role="menu"]', { visible: true, timeout: 5000 })
  }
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
  /** The API requests the page sends while `fn` runs: method, path and body. */
  const watchRequests = async (fn) => {
    const seen = []
    const onRequest = (request) => {
      const url = request.url()
      if (/\/api\/v1\//.test(url)) {
        seen.push({
          method: request.method(),
          path: decodeURIComponent(url.replace(/^https?:\/\/[^/]+/, '').split('?')[0]),
          body: request.postData() ?? '',
        })
      }
    }
    page.on('request', onRequest)
    try {
      await fn()
    } finally {
      page.off('request', onRequest)
    }
    return seen
  }
  const noConditionsSent = (requests) => {
    for (const request of requests.filter((r) => r.method === 'PATCH')) {
      const body = JSON.parse(request.body || '{}')
      const sent = CONDITION_KEYS.filter((key) => key in body)
      if (sent.length) throw new Error(`${request.path} sent ${sent.join(', ')}`)
    }
  }
  const lines = (requests) => requests.map((r) => `${r.method} ${r.path}`)
  /** A raw request as a seed user: the status and the message, for the backend's refusals. */
  const rawAs = async (key, method, route, body) => {
    const { username, password } = userFor(key)
    const login = await fetch(`${BASE}/api/v1/auth/login/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ usr: username, pwd: password }),
    })
    const { access, refresh } = (await login.json()).message
    try {
      const response = await fetch(`${BASE}${route}`, {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${access}` },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      const json = await response.json().catch(() => null)
      return { status: response.status, message: json?.message }
    } finally {
      await fetch(`${BASE}/api/v1/auth/logout/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${access}` },
        body: JSON.stringify({ refresh }),
      }).catch(() => {})
    }
  }
  const expectRefusal = async (key, method, route, status, sentence) => {
    const answer = await rawAs(key, method, route)
    console.log(`        ${method} ${route}: ${answer.status} "${answer.message}"`)
    if (answer.status !== status) throw new Error(`${method} ${route} answered ${answer.status}`)
    if (answer.message !== sentence) throw new Error(`the refusal reads "${answer.message}", not "${sentence}"`)
  }
  const ruleDoc = (n) => admin.request('GET', ruleRoute(n)).catch(() => null)
  const slaDoc = (n) => admin.request('GET', slaRoute(n)).catch(() => null)
  const sameConditions = (doc, stored, keys) => {
    const changed = keys.filter((key) => doc[key] !== stored[key])
    if (changed.length) throw new Error(`the stored ${changed.join(', ')} changed`)
  }
  const ruleRow = (n) => `[data-rule="${n}"]`
  const slaRow = (n) => `[data-sla="${n}"]`
  const encoded = (n) => encodeURIComponent(n)

  // ---------------------------------------------------------------- set up
  let ready = false
  await step('set up: snapshot every other rule and policy; the group\'s rule, policies and holiday list (API, as Administrator), clean-up registered', async () => {
    admin = await apiSession(BASE, userFor('administrator'))
    await removeTestRules(admin, prefixes)
    others = await snapshotOthers(admin)
    console.log(`        before: ${Object.keys(others.rules).length} other rules, ${Object.keys(others.policies).length} other policies`)
    forgets.push(
      addCleanup(`the ${user.key} rule, policies and holiday list removed`, async () => {
        const session = await apiSession(BASE, userFor('administrator'))
        try {
          await removeTestRules(session, prefixes)
        } finally {
          await session.close()
        }
      }),
    )
    await createRule(admin, ruleName)
    await createHolidayList(admin, holidays)
    await createSla(admin, slaName)
    for (let n = 1; n <= 10; n++) await createSla(admin, `${slaName} filler ${String(n).padStart(2, '0')}`)
    ready = true
  })
  if (!ready) {
    await step('clean up', () => runOwnCleanups(forgets))
    return
  }

  try {
    if (isAdmin) await adminRuleSteps()
    else if (isManager) await managerRuleSteps()
    if (isManager) await slaSteps()
    else await salesUserSteps()
  } finally {
    await step('clean up: the group\'s rules, policies and holiday list removed; every other rule and policy as it was', async () => {
      await runOwnCleanups(forgets)
      try {
        const left = await removeTestRules(admin, prefixes)
        if (left.rules || left.policies || left.holidayLists) throw new Error(`left behind: ${JSON.stringify(left)}`)
        const changed = await othersChanged(admin, others)
        if (changed.length) throw new Error(`changed: ${changed.join(', ')}`)
      } finally {
        await admin?.close()
      }
    })
  }

  // ================================================================ rules, Administrator
  async function adminRuleSteps() {
    await step('Assignment Rules: the list shows the rule with its description, priority and switch (from summary/)', async () => {
      await open('/settings/assignment-rules', 'assignment-rules')
      await page.waitForSelector(ruleRow(ruleName), { timeout: 10000 })
      await waitForText('Made by the browser check', ruleRow(ruleName))
      const priority = await page.$eval(`${ruleRow(ruleName)} select`, (s) => s.value)
      if (priority !== '1') throw new Error(`the priority reads ${priority}`)
      const on = await page.$eval(`${ruleRow(ruleName)} [role="switch"]`, (s) => s.getAttribute('aria-checked'))
      if (on !== 'false') throw new Error('the switch is on')
      if (await hasButton('New')) throw new Error('a New button shows')
      await shot(page, 'settings-assignment-rules')
      await narrowShot('settings-assignment-rules')
    })

    await step('the priority select stores the new priority → "Assignment rule priority updated" (API)', async () => {
      await page.select(`${ruleRow(ruleName)} select`, '3')
      await waitForToast('Assignment rule priority updated')
      const doc = await ruleDoc(ruleName)
      if (doc.priority !== 3) throw new Error(`stored priority ${doc.priority}`)
      sameConditions(doc, RULE_CONDITIONS, Object.keys(RULE_CONDITIONS))
      await dismissToasts()
    })

    await step('enabling a rule with no users → "Cannot enable rule without adding users in it", nothing sent', async () => {
      const sent = await watchRequests(async () => {
        await page.click(`${ruleRow(ruleName)} [role="switch"]`)
        await waitForToast('Cannot enable rule without adding users in it')
        await sleep(400)
      })
      if (sent.some((r) => r.method !== 'GET')) throw new Error(`sent ${lines(sent)}`)
      if (!(await ruleDoc(ruleName)).disabled) throw new Error('enabled')
      await dismissToasts()
    })

    await step('the rule opens: its fields, the conditions read-only with the line about the Vue app, the schedule and the assignees', async () => {
      await page.click(`${ruleRow(ruleName)} button`)
      await page.waitForSelector('[data-testid="assignment-rule"]', { timeout: 10000 })
      const name = await page.$eval('[data-testid="assignment-rule"] input[name="name"]', (i) => i.value)
      if (name !== ruleName) throw new Error(`the name reads ${name}`)
      await waitForText(RULE_CONDITIONS.assign_condition, '[data-testid="assign-condition"]')
      await waitForText(RULE_CONDITIONS.unassign_condition, '[data-testid="unassign-condition"]')
      await waitForText('Conditions are edited in the Vue app for now.', '[data-testid="assign-condition"]')
      if (await page.$('[data-testid="assign-condition"] input, [data-testid="assign-condition"] select')) throw new Error('the conditions are editable')
      const monday = await page.$eval('[aria-label="Active: Monday"]', (s) => s.getAttribute('aria-checked'))
      if (monday !== 'true') throw new Error('Monday is not active')
      await waitForText('Auto-rotate', '[data-testid="routing"]')
      if (await saveEnabled('[data-testid="rule-actions"]')) throw new Error('Save is enabled with nothing changed')
    })

    await step('Save with the description emptied and no users → "Missing mandatory fields: Description, Users", the sentences under both, nothing sent', async () => {
      await typeInto('[data-testid="assignment-rule"] textarea[name="description"]', '')
      await blur('[data-testid="assignment-rule"] textarea[name="description"]')
      await expectAlert('[data-testid="assignment-rule"]', 'Description is required')
      await waitForText('Not Saved')
      await dismissToasts()
      const sent = await watchRequests(async () => {
        await clickButton('Save', '[data-testid="rule-actions"]')
        await waitForToast('Missing mandatory fields: Description, Users')
      })
      if (sent.length) throw new Error(`sent ${lines(sent)}`)
      await expectAlert('[data-testid="assignee-rules"]', 'Users are required')
      await dismissToasts()
    })

    await step('description, a schedule day, routing and an assignee from the picker; Save → "Assignment rule updated", stored (API), conditions unchanged and not sent', async () => {
      await page.type('[data-testid="assignment-rule"] textarea[name="description"]', 'Checked by the browser.')
      await page.click('[aria-label="Active: Tuesday"]')
      await page.click('[data-testid="routing"]')
      await page.waitForSelector('[data-testid="routing-options"]', { visible: true, timeout: 5000 })
      await clickButton('Assign by workload', '[data-testid="routing-options"]')
      await clickButton('Add Assignee', '[data-testid="assignee-rules"]')
      await page.waitForSelector('[data-testid="assignee-search"]', { visible: true, timeout: 5000 })
      await page.type('[data-testid="assignee-search"] input', 'Ada')
      await page.waitForFunction(
        () => document.querySelectorAll('[data-testid="assignee-search"] [data-user]').length === 1,
        { timeout: 5000 },
      )
      const offered = await page.$$eval('[data-testid="assignee-search"] [data-user]', (els) => els.map((e) => e.dataset.user))
      if (offered[0] !== 'ada@example.com') throw new Error(`offered ${offered}`)
      await page.click('[data-testid="assignee-search"] [data-user="ada@example.com"]')
      await page.waitForSelector('[data-assignee="ada@example.com"]', { timeout: 5000 })
      await page.keyboard.press('Escape')
      await sleep(300)
      await dismissToasts()
      const sent = await watchRequests(async () => {
        await clickButton('Save', '[data-testid="rule-actions"]')
        await waitForToast('Assignment rule updated')
        await sleep(300)
      })
      noConditionsSent(sent)
      if (!lines(sent).includes(`PATCH /api/v1/assignment-rules/${ruleName}/`)) throw new Error(`sent ${lines(sent)}`)
      const doc = await ruleDoc(ruleName)
      if (doc.description !== 'Checked by the browser.') throw new Error(`description ${doc.description}`)
      if (doc.rule !== 'Load Balancing') throw new Error(`rule ${doc.rule}`)
      const days = doc.assignment_days.map((d) => d.day).sort()
      if (JSON.stringify(days) !== JSON.stringify(['Monday', 'Tuesday'])) throw new Error(`days ${days}`)
      if (JSON.stringify(doc.users.map((u) => u.user)) !== '["ada@example.com"]') throw new Error('the assignee is not stored')
      sameConditions(doc, RULE_CONDITIONS, Object.keys(RULE_CONDITIONS))
      await page.waitForFunction(() => !document.body.innerText.includes('Not Saved'), { timeout: 5000 })
      await page.evaluate(() => document.querySelectorAll('.overflow-y-auto').forEach((el) => el.scrollTo(0, 0)))
      await sleep(200)
      await shot(page, 'settings-assignment-rule')
      await narrowShot('settings-assignment-rule')
      await dismissToasts()
    })

    await step('back on the list, the switch enables the rule now it has users → "Assignment rule status updated", then disables it (API)', async () => {
      await page.click('[data-testid="rule-back"]')
      await page.waitForSelector(ruleRow(ruleName), { timeout: 10000 })
      // The list is read again after the save; a click while it re-renders can be lost.
      await page.waitForNetworkIdle({ idleTime: 500, timeout: 10000 }).catch(() => {})
      await page.click(`${ruleRow(ruleName)} [role="switch"]`)
      await waitForToast('Assignment rule status updated')
      if ((await ruleDoc(ruleName)).disabled) throw new Error('not enabled')
      await dismissToasts()
      await page.waitForFunction((sel) => document.querySelector(sel)?.getAttribute('aria-checked') === 'true', { timeout: 5000 }, `${ruleRow(ruleName)} [role="switch"]`)
      await page.click(`${ruleRow(ruleName)} [role="switch"]`)
      await waitForToast('Assignment rule status updated')
      if (!(await ruleDoc(ruleName)).disabled) throw new Error('not disabled again')
      await dismissToasts()
    })

    await step('Unsaved Changes: the back button with a change asks; Go Back leaves and nothing is stored', async () => {
      await page.click(`${ruleRow(ruleName)} button`)
      await page.waitForSelector('[data-testid="assignment-rule"]', { timeout: 10000 })
      await page.type('[data-testid="assignment-rule"] textarea[name="description"]', ' Not kept.')
      await page.click('[data-testid="rule-back"]')
      await page.waitForSelector('[data-testid="unsaved-changes"]', { visible: true, timeout: 5000 })
      await waitForText('Are you sure you want to go back? Unsaved changes will be lost.', '[data-testid="unsaved-changes"]')
      await clickButton('Go Back', '[data-testid="unsaved-changes"]')
      await page.waitForSelector(ruleRow(ruleName), { timeout: 10000 })
      if ((await ruleDoc(ruleName)).description !== 'Checked by the browser.') throw new Error('the change was stored')
    })

    await step('Unsaved Changes: leaving for another settings page with a change asks; Escape stays, Go Back goes', async () => {
      await page.click(`${ruleRow(ruleName)} button`)
      await page.waitForSelector('[data-testid="assignment-rule"]', { timeout: 10000 })
      await page.type('[data-testid="assignment-rule"] textarea[name="description"]', ' Not kept.')
      await page.click('[data-settings-item="Profile"]')
      await page.waitForSelector('[data-testid="unsaved-changes"]', { visible: true, timeout: 5000 })
      await page.keyboard.press('Escape')
      await page.waitForFunction(() => !document.querySelector('[data-testid="unsaved-changes"]'), { timeout: 5000 })
      if ((await path_()) !== '/settings/assignment-rules') throw new Error(`left for ${await path_()}`)
      await page.click('[data-settings-item="Profile"]')
      await page.waitForSelector('[data-testid="unsaved-changes"]', { visible: true, timeout: 5000 })
      await clickButton('Go Back', '[data-testid="unsaved-changes"]')
      await waitForPath('/settings/profile')
      if ((await ruleDoc(ruleName)).description !== 'Checked by the browser.') throw new Error('the change was stored')
    })

    await step('Unsaved Changes: Escape and the overlay do not close Settings over a change; the close button asks, stays, then goes', async () => {
      const close = '[data-settings-dialog] > button[aria-label="Close"]'
      await page.goto(`${BASE}/deals/view/list`, { waitUntil: 'domcontentloaded' })
      await openUserMenu(page)
      await page.evaluate(() =>
        [...document.querySelectorAll('[role="menu"] [role="menuitem"]')].find((i) => i.innerText.trim() === 'Settings').click(),
      )
      await waitForPath('/settings/profile')
      await page.waitForSelector('[data-settings-item="Assignment Rules"]', { visible: true, timeout: 15000 })
      await page.click('[data-settings-item="Assignment Rules"]')
      await page.waitForSelector(`${ruleRow(ruleName)} button`, { timeout: 10000 })
      await page.click(`${ruleRow(ruleName)} button`)
      await page.waitForSelector('[data-testid="assignment-rule"]', { timeout: 10000 })
      await page.type('[data-testid="assignment-rule"] textarea[name="description"]', ' Not kept.')
      await page.keyboard.press('Escape')
      await page.mouse.click(Math.round(page.viewport().width / 2), 20)
      await sleep(400)
      if (!(await page.$('[data-testid="assignment-rule"]'))) throw new Error('Settings closed over an unsaved change')
      if (await page.$('[data-testid="unsaved-changes"]')) throw new Error('Escape or the overlay asked')
      await page.click(close)
      await page.waitForSelector('[data-testid="unsaved-changes"]', { visible: true, timeout: 5000 })
      await page.keyboard.press('Escape')
      await page.waitForFunction(() => !document.querySelector('[data-testid="unsaved-changes"]'), { timeout: 5000 })
      await waitForPath('/settings/assignment-rules')
      if (!(await page.$('[data-testid="assignment-rule"]'))) throw new Error('staying left the rule')
      await page.click(close)
      await page.waitForSelector('[data-testid="unsaved-changes"]', { visible: true, timeout: 5000 })
      await clickButton('Go Back', '[data-testid="unsaved-changes"]')
      await waitForPath('/deals/view/list')
      await page.waitForFunction(() => !document.querySelector('[data-settings-dialog]'), { timeout: 5000 })
      if ((await ruleDoc(ruleName)).description !== 'Checked by the browser.') throw new Error('the change was stored')
    })

    await step('a rename: the name changed and saved → "Assignment rule updated", the rule under its new name (API), conditions unchanged', async () => {
      await open('/settings/assignment-rules', 'assignment-rules')
      await page.click(`${ruleRow(ruleName)} button`)
      await page.waitForSelector('[data-testid="assignment-rule"]', { timeout: 10000 })
      await typeInto('[data-testid="assignment-rule"] input[name="name"]', renamedRule)
      await dismissToasts()
      const sent = await watchRequests(async () => {
        await clickButton('Save', '[data-testid="rule-actions"]')
        await waitForToast('Assignment rule updated')
        await sleep(300)
      })
      if (!lines(sent).includes(`POST /api/v1/assignment-rules/${ruleName}/rename/`)) throw new Error(`sent ${lines(sent)}`)
      noConditionsSent(sent)
      if (await ruleDoc(ruleName)) throw new Error('the old name is still there')
      const doc = await ruleDoc(renamedRule)
      if (!doc) throw new Error('no rule under the new name')
      sameConditions(doc, RULE_CONDITIONS, Object.keys(RULE_CONDITIONS))
      await waitForText(renamedRule, '[data-testid="rule-back"]')
      await page.click('[data-testid="rule-back"]')
      await page.waitForSelector(ruleRow(renamedRule), { timeout: 10000 })
      await dismissToasts()
    })

    await step('Duplicate: the dialog offers "<name> (Copy)"; a new name → "Assignment rule duplicated", the copy opens with the same conditions (API)', async () => {
      await open('/settings/assignment-rules', 'assignment-rules')
      await openMenu(`${ruleRow(renamedRule)} [aria-label="More for ${renamedRule}"]`)
      await clickButton('Duplicate', '[role="menu"]')
      await page.waitForSelector('[data-testid="duplicate-rule"]', { visible: true, timeout: 5000 })
      const offered = await page.$eval('[data-testid="duplicate-rule"] input', (i) => i.value)
      if (offered !== `${renamedRule} (Copy)`) throw new Error(`the dialog offers "${offered}"`)
      await typeInto('[data-testid="duplicate-rule"] input', copyRule)
      const sent = await watchRequests(async () => {
        await clickButton('Duplicate', '[data-testid="duplicate-rule"]')
        await waitForToast('Assignment rule duplicated')
        await page.waitForSelector('[data-testid="assignment-rule"]', { timeout: 10000 })
      })
      if (!lines(sent).includes(`POST /api/v1/assignment-rules/${renamedRule}/duplicate/`)) throw new Error(`sent ${lines(sent)}`)
      const body = JSON.parse(sent.find((r) => r.path.endsWith('/duplicate/')).body)
      if (body.new_name !== copyRule || 'docname' in body) throw new Error(`the body is ${JSON.stringify(Object.keys(body))}`)
      const name = await page.$eval('[data-testid="assignment-rule"] input[name="name"]', (i) => i.value)
      if (name !== copyRule) throw new Error(`the copy opened as ${name}`)
      const doc = await ruleDoc(copyRule)
      if (!doc) throw new Error('no copy stored')
      sameConditions(doc, RULE_CONDITIONS, Object.keys(RULE_CONDITIONS))
      await dismissToasts()
    })

    await step('Delete: Delete turns into Confirm Delete; confirming → "Assignment rule deleted", the copy gone (API)', async () => {
      await page.click('[data-testid="rule-back"]')
      await page.waitForSelector(ruleRow(copyRule), { timeout: 10000 })
      await openMenu(`${ruleRow(copyRule)} [aria-label="More for ${copyRule}"]`)
      await clickButton('Delete', '[role="menu"]')
      await page.waitForFunction(() => [...document.querySelectorAll('[role="menu"] [role="menuitem"]')].some((i) => i.innerText.trim() === 'Confirm Delete'), { timeout: 5000 })
      await clickButton('Confirm Delete', '[role="menu"]')
      await waitForToast('Assignment rule deleted')
      await page.waitForFunction((sel) => !document.querySelector(sel), { timeout: 10000 }, ruleRow(copyRule))
      if (await ruleDoc(copyRule)) throw new Error('the copy is still stored')
      await dismissToasts()
    })
  }

  // ================================================================ rules, Sales Manager
  async function managerRuleSteps() {
    await step('Assignment Rules: a Sales Manager sees the list from summary/, read-only: the priority as text, the switch disabled, no row menu (Unit 8, S6)', async () => {
      await open('/settings/assignment-rules', 'assignment-rules')
      await page.waitForSelector(ruleRow(ruleName), { timeout: 10000 })
      const row = await page.$eval(ruleRow(ruleName), (li) => ({
        select: Boolean(li.querySelector('select')),
        priority: li.querySelector('[data-testid="rule-priority"]')?.innerText.trim(),
        switchDisabled: li.querySelector('[role="switch"]')?.disabled,
        menu: Boolean(li.querySelector('[aria-label^="More for"]')),
        opens: Boolean(li.querySelector('.truncate')?.closest('button')),
      }))
      if (row.select) throw new Error('the priority select shows')
      if (row.priority !== 'Low-Medium') throw new Error(`the priority reads "${row.priority}"`)
      if (!row.switchDisabled) throw new Error('the switch is enabled')
      if (row.menu) throw new Error('the row menu shows')
      if (row.opens) throw new Error('the rule is drawn as a button')
      await shot(page, 'settings-assignment-rules')
    })

    await step('the rule does not open and the switch sends nothing; the backend still refuses a priority change and reading the rule (API unchanged)', async () => {
      const sent = await watchRequests(async () => {
        await page.click(`${ruleRow(ruleName)} .truncate`)
        await page.click(`${ruleRow(ruleName)} [role="switch"]`).catch(() => {})
        await sleep(800)
      })
      const asked = sent.filter((r) => r.path.startsWith(decodeURIComponent(ruleRoute(ruleName))))
      if (asked.length) throw new Error(`asked ${lines(asked)}`)
      if (await page.$('[data-testid="assignment-rule"]')) throw new Error('the form shows')
      if (await page.$('[data-testid="rule-refused"]')) throw new Error('a refusal shows')
      const patched = await rawAs('sales-manager', 'PATCH', ruleRoute(ruleName), { priority: 3 })
      console.log(`        PATCH ${ruleRoute(ruleName)}: ${patched.status} "${patched.message}"`)
      if (patched.status !== 403 || patched.message !== `No permission for Assignment Rule ${ruleName}`) throw new Error(`the PATCH answered ${patched.status} "${patched.message}"`)
      await expectRefusal('sales-manager', 'GET', ruleRoute(ruleName), 403, `No permission for Assignment Rule ${ruleName}`)
      if ((await ruleDoc(ruleName)).priority !== 1) throw new Error('the priority changed')
    })
  }

  // ================================================================ SLA, Administrator and Sales Manager
  async function slaSteps() {
    await step('SLA Policies: the list (name, Apply On, switch), the search from ten policies, a search narrowing it', async () => {
      await open('/settings/sla', 'sla-policies')
      await page.waitForSelector(slaRow(slaName), { timeout: 10000 })
      await waitForText('Lead', slaRow(slaName))
      if (await hasButton('New')) throw new Error('a New button shows')
      const search = '[data-testid="sla-policies"] input[aria-label="Search"]'
      if (!(await page.$(search))) throw new Error('no search with more than nine policies')
      await shot(page, 'settings-sla')
      await narrowShot('settings-sla')
      await page.type(search, 'filler 07')
      await page.waitForFunction(
        (want) => {
          const rows = [...document.querySelectorAll('[data-sla]')].map((r) => r.dataset.sla)
          return rows.length === 1 && rows[0] === want
        },
        { timeout: 10000 },
        `${slaName} filler 07`,
      )
      await typeInto(search, '')
      await page.waitForSelector(slaRow(slaName), { timeout: 10000 })
    })

    await step('the policy opens: its fields, the conditions read-only, one priority and one workday', async () => {
      await page.click(`${slaRow(slaName)} button`)
      await page.waitForSelector('[data-testid="sla-policy"]', { timeout: 10000 })
      const name = await page.$eval('[data-testid="sla-policy"] input[name="sla_name"]', (i) => i.value)
      if (name !== slaName) throw new Error(`the name reads ${name}`)
      await waitForText(SLA_CONDITIONS.condition, '[data-testid="sla-condition"]')
      await waitForText('Conditions are edited in the Vue app for now.', '[data-testid="sla-condition"]')
      await waitForText('1 hour', '[data-priority="Open"]').catch(async () => {
        const value = await page.$eval('[data-priority="Open"] input', (i) => i.value)
        if (value !== '1 hour') throw new Error(`the response time reads "${value}"`)
      })
      await waitForText('09:00 AM', '[data-workday="Monday"]')
      await waitForText('05:00 PM', '[data-workday="Monday"]')
    })

    await step('Rolling Responses and a start date; a priority row added, its modal: an emptied response time → "Response time is required", then 2 hours', async () => {
      await page.click('[data-testid="sla-policy"] [aria-label="Rolling Responses"]')
      await setValue('#sla-start_date', '2026-12-01')
      await waitForText('Not Saved')
      await clickButton('Add Row', '[data-testid="sla-priorities"]')
      await page.waitForSelector('[data-priority="Replied"]', { timeout: 5000 })
      if (await hasButton('Add Row', '[data-testid="sla-priorities"]')) throw new Error('Add Row still shows with every priority added')
      await openMenu('[aria-label="More for Replied"]')
      await clickButton('Edit', '[role="menu"]')
      await page.waitForSelector('[data-testid="priority-modal"]', { visible: true, timeout: 5000 })
      await setValue('[data-testid="priority-modal"] input[aria-label="First Response Time"]', '')
      await clickButton('Save', '[data-testid="priority-modal"]')
      await waitForToast('Response time is required')
      await setValue('[data-testid="priority-modal"] input[aria-label="First Response Time"]', '2 hours')
      const shown = await page.$eval('[data-testid="priority-modal"] input[aria-label="First Response Time"]', (i) => i.value)
      if (shown !== '2 hours') throw new Error(`the box reads "${shown}"`)
      await shot(page, 'settings-sla-priority-modal')
      await clickButton('Save', '[data-testid="priority-modal"]')
      await page.waitForFunction(() => !document.querySelector('[data-testid="priority-modal"]'), { timeout: 5000 })
      const row = await page.$eval('[data-priority="Replied"] input', (i) => i.value)
      if (row !== '2 hours') throw new Error(`the row reads "${row}"`)
      await dismissToasts()
    })

    await step('a working-hours row added, its modal: "This field is required", "Start time is required", "End time is required", "End time must be after start time", then 10:00 to 18:00', async () => {
      await clickButton('Add Row', '[data-testid="sla-work-schedule"]')
      await page.waitForSelector('[data-workday="Tuesday"]', { timeout: 5000 })
      await openMenu('[aria-label="More for Tuesday"]')
      await clickButton('Edit', '[role="menu"]')
      const modal = '[data-testid="workday-modal"]'
      await page.waitForSelector(modal, { visible: true, timeout: 5000 })
      await setValue(`${modal} input[name="start_time"]`, '')
      await expectAlert(modal, 'This field is required')
      await clickButton('Save', modal)
      await waitForToast('Please fix the errors in the form')
      await expectAlert(modal, 'Start time is required')
      await setValue(`${modal} input[name="start_time"]`, '10:00:00')
      await setValue(`${modal} input[name="end_time"]`, '')
      await expectAlert(modal, 'End time is required')
      await setValue(`${modal} input[name="end_time"]`, '09:00:00')
      await expectAlert(modal, 'End time must be after start time')
      await setValue(`${modal} input[name="end_time"]`, '18:00:00')
      if ((await alertsIn(modal)).some((a) => a.startsWith('End'))) throw new Error('the end time sentence stayed')
      await clickButton('Save', modal)
      await page.waitForFunction((sel) => !document.querySelector(sel), { timeout: 5000 }, modal)
      await waitForText('10:00 AM', '[data-workday="Tuesday"]')
      await waitForText('06:00 PM', '[data-workday="Tuesday"]')
      await dismissToasts()
    })

    await step('the holiday list picker offers the existing lists; choosing one names it on the button', async () => {
      await page.click('[data-testid="holiday-list"]')
      await page.waitForSelector(`[data-holiday-list="${holidays}"]`, { visible: true, timeout: 5000 })
      if (await hasButton('Create New Holiday List')) throw new Error('a Desk link shows')
      await page.click(`[data-holiday-list="${holidays}"]`)
      await waitForText(holidays, '[data-testid="holiday-list"]')
      await page.keyboard.press('Escape')
      await sleep(300)
    })

    await step('Save → "SLA policy updated": every change stored (API), condition and condition_json unchanged and not sent', async () => {
      await dismissToasts()
      const sent = await watchRequests(async () => {
        await clickButton('Save', '[data-testid="sla-actions"]')
        await waitForToast('SLA policy updated')
        await sleep(300)
      })
      if (!lines(sent).includes(`PATCH /api/v1/service-level-agreements/${slaName}/`)) throw new Error(`sent ${lines(sent)}`)
      noConditionsSent(sent)
      const doc = await slaDoc(slaName)
      if (!doc.rolling_responses) throw new Error('Rolling Responses not stored')
      if (doc.start_date !== '2026-12-01') throw new Error(`start date ${doc.start_date}`)
      if (doc.holiday_list !== holidays) throw new Error(`holiday list ${doc.holiday_list}`)
      const priorities = doc.priorities.map((p) => `${p.priority} ${p.first_response_time} ${p.default_priority}`)
      if (JSON.stringify(priorities) !== JSON.stringify(['Open 3600 true', 'Replied 7200 false'])) throw new Error(`priorities ${priorities}`)
      const hours = doc.working_hours.map((w) => `${w.workday} ${w.start_time}-${w.end_time}`)
      if (JSON.stringify(hours) !== JSON.stringify(['Monday 09:00:00-17:00:00', 'Tuesday 10:00:00-18:00:00'])) throw new Error(`hours ${hours}`)
      if (doc.enabled || doc.default) throw new Error('enabled or default')
      sameConditions(doc, SLA_CONDITIONS, Object.keys(SLA_CONDITIONS))
      await page.waitForFunction(() => !document.body.innerText.includes('Not Saved'), { timeout: 5000 })
      await page.evaluate(() => document.querySelectorAll('.overflow-y-auto').forEach((el) => el.scrollTo(0, 0)))
      await sleep(200)
      await shot(page, 'settings-sla-policy')
      await narrowShot('settings-sla-policy')
      await dismissToasts()
    })

    await step('Unsaved Changes: the back button with a change asks; Cancel stays, Confirm leaves and nothing is stored', async () => {
      await page.click('[data-testid="sla-policy"] [aria-label="Rolling Responses"]')
      await page.click('[data-testid="sla-back"]')
      await page.waitForSelector('[data-testid="unsaved-changes"]', { visible: true, timeout: 5000 })
      await clickButton('Cancel', '[data-testid="unsaved-changes"]')
      await page.waitForFunction(() => !document.querySelector('[data-testid="unsaved-changes"]'), { timeout: 5000 })
      await page.waitForSelector('[data-testid="sla-policy"]', { timeout: 5000 })
      await page.click('[data-testid="sla-back"]')
      await page.waitForSelector('[data-testid="unsaved-changes"]', { visible: true, timeout: 5000 })
      await clickButton('Confirm', '[data-testid="unsaved-changes"]')
      await page.waitForSelector(slaRow(slaName), { timeout: 10000 })
      if (!(await slaDoc(slaName)).rolling_responses) throw new Error('the change was stored')
    })

    await step('the list\'s switch enables the policy → "SLA policy status updated", then disables it (API)', async () => {
      await page.click(`${slaRow(slaName)} [role="switch"]`)
      await waitForToast('SLA policy status updated')
      if (!(await slaDoc(slaName)).enabled) throw new Error('not enabled')
      await dismissToasts()
      await page.waitForFunction((sel) => document.querySelector(sel)?.getAttribute('aria-checked') === 'true', { timeout: 5000 }, `${slaRow(slaName)} [role="switch"]`)
      await page.click(`${slaRow(slaName)} [role="switch"]`)
      await waitForToast('SLA policy status updated')
      if ((await slaDoc(slaName)).enabled) throw new Error('not disabled again')
      await dismissToasts()
    })

    await step('a rename: the name changed and saved → "SLA policy updated", the policy under its new name (API), conditions unchanged', async () => {
      await open('/settings/sla', 'sla-policies')
      await page.click(`${slaRow(slaName)} button`)
      await page.waitForSelector('[data-testid="sla-policy"]', { timeout: 10000 })
      await typeInto('[data-testid="sla-policy"] input[name="sla_name"]', renamedSla)
      await dismissToasts()
      const sent = await watchRequests(async () => {
        await clickButton('Save', '[data-testid="sla-actions"]')
        await waitForToast('SLA policy updated')
        await sleep(300)
      })
      if (!lines(sent).includes(`POST /api/v1/service-level-agreements/${slaName}/rename/`)) throw new Error(`sent ${lines(sent)}`)
      if (sent.some((r) => r.method === 'PATCH')) throw new Error('a PATCH was sent for a rename alone')
      if (await slaDoc(slaName)) throw new Error('the old name is still there')
      const doc = await slaDoc(renamedSla)
      if (!doc || doc.sla_name !== renamedSla) {
        const body = sent.find((r) => r.path.endsWith('/rename/'))?.body
        throw new Error(`no policy under the new name (the rename sent ${body})`)
      }
      sameConditions(doc, SLA_CONDITIONS, Object.keys(SLA_CONDITIONS))
      await page.click('[data-testid="sla-back"]')
      await page.waitForSelector(slaRow(renamedSla), { timeout: 10000 })
      await dismissToasts()
    })

    await step('Duplicate: "<name> (Copy)" offered; a new name → "SLA policy duplicated", the copy opens, stored with the same conditions, never default (API)', async () => {
      // A fresh page load renews the session (harness `keepSessionFresh`): the group outlasts an
      // access token, and an expired one shows as a 401 before the app's own refresh.
      await open('/settings/sla', 'sla-policies')
      await openMenu(`${slaRow(renamedSla)} [aria-label="More for ${renamedSla}"]`)
      await clickButton('Duplicate', '[role="menu"]')
      await page.waitForSelector('[data-testid="duplicate-sla"]', { visible: true, timeout: 5000 })
      const offered = await page.$eval('[data-testid="duplicate-sla"] input', (i) => i.value)
      if (offered !== `${renamedSla} (Copy)`) throw new Error(`the dialog offers "${offered}"`)
      await typeInto('[data-testid="duplicate-sla"] input', copySla)
      await clickButton('Duplicate', '[data-testid="duplicate-sla"]')
      await waitForToast('SLA policy duplicated')
      await page.waitForSelector('[data-testid="sla-policy"]', { timeout: 10000 })
      const name = await page.$eval('[data-testid="sla-policy"] input[name="sla_name"]', (i) => i.value)
      if (name !== copySla) throw new Error(`the copy opened as ${name}`)
      const doc = await slaDoc(copySla)
      if (!doc) throw new Error('no copy stored')
      sameConditions(doc, SLA_CONDITIONS, Object.keys(SLA_CONDITIONS))
      if (doc.default) throw new Error('the copy is default')
      if (doc.priorities.length !== 2 || doc.working_hours.length !== 2) throw new Error('the copy lost its rows')
      await dismissToasts()
    })

    await step('Delete: Confirm Delete → "SLA policy deleted", the copy gone (API)', async () => {
      await page.click('[data-testid="sla-back"]')
      await page.waitForSelector(slaRow(copySla), { timeout: 10000 })
      await openMenu(`${slaRow(copySla)} [aria-label="More for ${copySla}"]`)
      await clickButton('Delete', '[role="menu"]')
      await page.waitForFunction(() => [...document.querySelectorAll('[role="menu"] [role="menuitem"]')].some((i) => i.innerText.trim() === 'Confirm Delete'), { timeout: 5000 })
      await clickButton('Confirm Delete', '[role="menu"]')
      await waitForToast('SLA policy deleted')
      await page.waitForFunction((sel) => !document.querySelector(sel), { timeout: 10000 }, slaRow(copySla))
      if (await slaDoc(copySla)) throw new Error('the copy is still stored')
      await dismissToasts()
    })
  }

  // ================================================================ Sales User
  async function salesUserSteps() {
    await step('a Sales User has neither item; a typed address of either goes to Profile without asking for a rule or a policy', async () => {
      await open('/settings/profile', 'settings-nav')
      for (const label of ['Assignment Rules', 'SLA Policies']) {
        if (await page.$(`[data-settings-item="${label}"]`)) throw new Error(`the ${label} item shows`)
      }
      for (const to of ['/settings/assignment-rules', '/settings/sla']) {
        const sent = await watchRequests(async () => {
          await page.goto(`${BASE}${to}`, { waitUntil: 'domcontentloaded' })
          await waitForPath('/settings/profile')
          await sleep(800)
        })
        const asked = sent.filter((r) => /assignment-rules|service-level-agreements/.test(r.path))
        if (asked.length) throw new Error(`asked ${lines(asked)}`)
      }
    })

    await step('the backend refuses a Sales User a rule and a policy (API, status and sentence)', async () => {
      await expectRefusal('sales-user', 'GET', ruleRoute(ruleName), 403, `No permission for Assignment Rule ${ruleName}`)
      await expectRefusal('sales-user', 'GET', slaRoute(slaName), 403, `No permission for CRM Service Level Agreement ${slaName}`)
    })
  }
}
