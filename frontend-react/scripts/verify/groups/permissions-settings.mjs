/**
 * Unit 8 on the settings pages, per user (`react/permissions-5`, docs/react/PERMISSIONS.md S3
 * to S6).
 *
 * Users (S3): no Remove on one's own row; Administrator is never listed; a Sales Manager is not
 * offered Remove on a System Manager's row and is on a Sales User's; a Sales User does not reach
 * the page. Email accounts (S4): Add Account for Administrator only. Email templates (S5):
 * Administrator has New and an editable template; the Sales Manager and the Sales User see the
 * list with no New or row menu, the switch disabled, and a template opens read-only. Assignment
 * rules (S6): Administrator's list is editable and a rule opens; the Sales Manager's is
 * read-only and a rule does not open. A refusal the client cannot know beforehand: the row's
 * Remove confirmed after the account changed behind the page (made a System Manager for the
 * Sales Manager, deleted for Administrator) shows the backend's sentence as plain text; the
 * Sales User has no settings control left that the backend refuses, which the step says.
 *
 * Made through the API as Administrator and removed at the end (and by the start-of-run sweep):
 * an email template `ZZ verify template permissions set …`, an assignment rule
 * `ZZ verify rule permissions set …` (disabled, matching no lead) and accounts
 * `verify-people-pset…` (`people-data.mjs`) that never sign in.
 */
import { addCleanup, runOwnCleanups } from '../cleanup.mjs'
import { apiSession } from '../leads-data.mjs'
import { createPeople } from '../people-data.mjs'
import { createRule, ruleRoute } from '../rules-data.mjs'

export const name = 'permissions-settings'
export const signedIn = true

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const SELF = { administrator: 'Administrator', 'sales-manager': 'grace@example.com', 'sales-user': 'ada@example.com' }

export async function run(ctx) {
  const { page, BASE, step, shot, user, userFor } = ctx
  const isAdmin = user.key === 'administrator'
  const isManager = user.key === 'sales-manager'
  const isSalesUser = user.key === 'sales-user'
  const templateName = `ZZ verify template permissions set ${user.key}`
  const ruleName = `ZZ verify rule permissions set ${user.key}`
  const forgets = []
  let admin = null
  let people = {}

  const path_ = () => page.evaluate(() => location.pathname)
  const waitForPath = (want, timeout = 15000) =>
    page.waitForFunction((p) => location.pathname === p, { timeout }, want).catch(async () => {
      throw new Error(`the address is ${await path_()}, not ${want}`)
    })
  const open = async (to, testId) => {
    await page.goto(`${BASE}${to}`, { waitUntil: 'domcontentloaded' })
    await waitForPath(to)
    await page.waitForSelector(`[data-testid="${testId}"]`, { timeout: 15000 })
    await sleep(300)
  }
  const expectRedirect = async (to) => {
    await page.goto(`${BASE}${to}`, { waitUntil: 'domcontentloaded' })
    await waitForPath('/settings/profile')
    const items = await page.$$eval('[data-settings-item]', (els) => els.map((e) => e.dataset.settingsItem))
    console.log(`        ${to} → /settings/profile; the list: ${items.join(', ')}`)
    return items
  }
  const hasButton = (text, scope = 'body') =>
    page.evaluate(
      (label, sel) => [...(document.querySelector(sel)?.querySelectorAll('button') ?? [])].some((b) => b.innerText.trim() === label),
      text,
      scope,
    )
  const menuItems = () =>
    page.evaluate(() => [...document.querySelectorAll('[role="menu"] [role="menuitem"]')].map((i) => i.innerText.trim()))
  const openMenu = async (selector) => {
    await page.waitForSelector(selector, { visible: true, timeout: 10000 })
    await page.click(selector)
    await page.waitForSelector('[role="menu"]', { visible: true, timeout: 5000 })
  }
  const closeMenu = async () => {
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => !document.querySelector('[role="menu"]'), { timeout: 5000 })
  }
  const clickMenuItem = (label) =>
    page.evaluate((text) => [...document.querySelectorAll('[role="menu"] [role="menuitem"]')].find((i) => i.innerText.trim() === text).click(), label)
  const userRow = (n) => `[data-user-row="${n}"]`
  const moreFor = (n) => `${userRow(n)} button[aria-label^="More for"]`
  const templateRow = (n) => `[data-template="${n}"]`
  const ruleRow = (n) => `[data-rule="${n}"]`
  const toastText = (fragment) =>
    page
      .waitForFunction(
        (text) => [...document.querySelectorAll('[data-sonner-toast]')].some((t) => t.innerText.includes(text)),
        { timeout: 15000 },
        fragment,
      )
      .then(() =>
        page.evaluate(
          (text) => [...document.querySelectorAll('[data-sonner-toast]')].find((t) => t.innerText.includes(text)).querySelector('[data-title]')?.innerText.trim(),
          fragment,
        ),
      )
      .catch(() => {
        throw new Error(`no toast "${fragment}"`)
      })
  const dismissToasts = () =>
    page.evaluate(() => document.querySelectorAll('[data-sonner-toast] button[aria-label="Close toast"]').forEach((b) => b.click()))

  async function removeOwn(api) {
    for (const person of Object.values(people)) {
      await api.request('DELETE', `/api/v1/users/${encodeURIComponent(person.name)}/`).catch(() => {})
    }
    await api.request('DELETE', `/api/v1/email-templates/${encodeURIComponent(templateName)}/`).catch(() => {})
    await api.request('DELETE', ruleRoute(ruleName)).catch(() => {})
  }

  let ready = false
  await step('set up: a template, an assignment rule and throwaway accounts (API, as Administrator), clean-up registered', async () => {
    admin = await apiSession(BASE, userFor('administrator'))
    await removeOwn(admin)
    forgets.push(
      addCleanup(`the permissions-settings ${user.key} records`, async () => {
        const session = await apiSession(BASE, userFor('administrator'))
        try {
          await removeOwn(session)
        } finally {
          await session.close()
        }
      }),
    )
    await admin.request('POST', '/api/v1/email-templates/', {
      name: templateName,
      subject: 'ZZ verify permissions set',
      response: '<p>ZZ verify permissions set body</p>',
      reference_doctype: 'CRM Lead',
      enabled: 0,
    })
    await createRule(admin, ruleName)
    if (isAdmin) people = createPeople(`pset${user.key.slice(0, 3)}`, { su: 'Sales User', target: 'Sales User' })
    if (isManager) people = createPeople(`pset${user.key.slice(0, 3)}`, { su: 'Sales User', sys: 'System Manager', target: 'Sales User' })
    console.log(`        accounts: ${Object.values(people).map((p) => p.name).join(', ') || 'none'}`)
    ready = true
  })
  if (!ready) {
    await step('clean up', () => runOwnCleanups(forgets))
    return
  }

  try {
    // ------------------------------------------------------------------ S3
    await step(
      isSalesUser
        ? 'Users: a Sales User does not reach the page (sent to Profile, no Users item)'
        : isAdmin
          ? 'Users: Administrator is not listed (no own row); Remove is offered on a Sales User\'s row'
          : 'Users: no Remove on her own row or a System Manager\'s, none for Administrator (not listed); Remove on a Sales User\'s row',
      async () => {
        if (isSalesUser) {
          const items = await expectRedirect('/settings/users')
          if (items.includes('Users')) throw new Error('the list shows Users')
          return
        }
        await open('/settings/users', 'users-list')
        await page.waitForSelector(userRow(people.su.name), { timeout: 15000 })
        if (await page.$(userRow('Administrator'))) throw new Error('Administrator is listed')
        if (isManager) {
          await page.waitForSelector(userRow(SELF[user.key]), { timeout: 10000 })
          if (await page.$(moreFor(SELF[user.key]))) throw new Error('her own row has a "..." menu')
          await page.waitForSelector(userRow(people.sys.name), { timeout: 10000 })
          if (await page.$(moreFor(people.sys.name))) throw new Error('the System Manager\'s row has a "..." menu')
        }
        await openMenu(moreFor(people.su.name))
        const items = await menuItems()
        if (!items.includes('Remove')) throw new Error(`the Sales User's menu offers ${items}`)
        await shot(page, 'perm-settings-users')
        await closeMenu()
      },
    )

    // ------------------------------------------------------------------ S4
    await step(
      isAdmin
        ? 'Email accounts: Add Account is offered to Administrator'
        : isManager
          ? 'Email accounts: the Sales Manager sees the page without Add Account'
          : 'Email accounts: a Sales User does not reach the page',
      async () => {
        if (isSalesUser) {
          const items = await expectRedirect('/settings/email-accounts')
          if (items.includes('Accounts')) throw new Error('the list shows Accounts')
          return
        }
        await open('/settings/email-accounts', 'email-accounts')
        const offered = await hasButton('Add Account')
        if (offered !== isAdmin) throw new Error(`Add Account is ${offered ? 'offered' : 'not offered'}`)
        // The empty state keeps "No Email Accounts Found" and invites an add only where Add
        // Account is offered (the Sales Manager's list is always empty, PE-27).
        if (isManager && !isAdmin) await page.waitForSelector('[data-testid="email-accounts-empty"]', { timeout: 10000 })
        const empty = await page.$eval('[data-testid="email-accounts-empty"]', (el) => el.innerText).catch(() => null)
        console.log(`        empty state: ${empty === null ? '(the list is not empty)' : JSON.stringify(empty)}`)
        if (empty !== null) {
          if (!empty.includes('No Email Accounts Found')) throw new Error(`the empty state reads ${JSON.stringify(empty)}`)
          if (empty.includes('Add one to get started.') !== isAdmin) throw new Error(`the empty state reads ${JSON.stringify(empty)}`)
        }
        await shot(page, 'perm-settings-email-accounts')
      },
    )

    // ------------------------------------------------------------------ S5
    await step(
      isAdmin
        ? 'Email templates: New, the row menu and the switch are offered; a template opens editable with Save'
        : 'Email templates: the list with no New or row menu and the switch disabled; a template opens read-only with no Save',
      async () => {
        await open('/settings/email-templates', 'email-templates')
        if (await page.$('input[aria-label="Search Template"]')) await page.type('input[aria-label="Search Template"]', templateName)
        await page.waitForSelector(templateRow(templateName), { timeout: 15000 })
        const list = await page.$eval(templateRow(templateName), (row) => ({
          menu: Boolean(row.querySelector('[aria-label^="More for"]')),
          switchDisabled: row.querySelector('[role="switch"]')?.disabled,
        }))
        const hasNew = await hasButton('New')
        if (hasNew !== isAdmin || list.menu !== isAdmin || list.switchDisabled === isAdmin) throw new Error(`New ${hasNew}, the row ${JSON.stringify(list)}`)
        await shot(page, 'perm-settings-email-templates')
        await page.click(`${templateRow(templateName)} .truncate`)
        const scope = '[data-testid="email-template-edit"]'
        await page.waitForSelector(`${scope} .ProseMirror`, { timeout: 10000 })
        await sleep(500)
        const readForm = () =>
          page.$eval(scope, (el) => ({
            nameDisabled: el.querySelector('input[name="name"]')?.disabled,
            subjectDisabled: el.querySelector('input[name="subject"]')?.disabled,
            forDisabled: el.querySelector('select[aria-label="For"]')?.disabled,
            switchDisabled: el.querySelector('[aria-label="Enabled"]')?.disabled,
            save: [...el.querySelectorAll('button')].some((b) => b.innerText.trim() === 'Save'),
            editor: el.querySelector('.ProseMirror')?.getAttribute('contenteditable'),
            toolbar: Boolean(el.querySelector('[data-testid="editor-toolbar"]')),
          }))
        const form = await readForm()
        const want = isAdmin
          ? { nameDisabled: false, subjectDisabled: false, forDisabled: false, switchDisabled: false, save: true, editor: 'true', toolbar: true }
          : { nameDisabled: true, subjectDisabled: true, forDisabled: true, switchDisabled: true, save: false, editor: 'false', toolbar: false }
        if (JSON.stringify(form) !== JSON.stringify(want)) throw new Error(`the form is ${JSON.stringify(form)}`)
        if (!isAdmin) {
          // Typed into, Name, Subject and the editor stay as they were.
          const values = () =>
            page.$eval(scope, (el) => [
              el.querySelector('input[name="name"]')?.value,
              el.querySelector('input[name="subject"]')?.value,
              el.querySelector('.ProseMirror')?.innerHTML,
            ])
          const before = await values()
          for (const target of ['input[name="name"]', 'input[name="subject"]', '.ProseMirror']) {
            await page.click(`${scope} ${target}`).catch(() => {})
            await page.keyboard.type('zz', { delay: 20 })
          }
          const after = await values()
          console.log(`        typed into Name, Subject and the editor: ${JSON.stringify(before) === JSON.stringify(after) ? 'unchanged' : 'changed'}`)
          if (JSON.stringify(before) !== JSON.stringify(after)) throw new Error(`typing changed the template: ${JSON.stringify(after)}`)
        }
        await shot(page, 'perm-settings-email-template-view')
        await page.click('[data-testid="template-back"]')
        await page.waitForSelector('[data-testid="email-templates"]', { timeout: 10000 })
      },
    )

    // ------------------------------------------------------------------ S6
    await step(
      isAdmin
        ? 'Assignment rules: Administrator has the priority select, the switch and the row menu, and the rule opens'
        : isManager
          ? 'Assignment rules: the Sales Manager\'s list is read-only (priority as text, switch disabled, no menu) and the rule does not open'
          : 'Assignment rules: a Sales User does not reach the page',
      async () => {
        if (isSalesUser) {
          const items = await expectRedirect('/settings/assignment-rules')
          if (items.includes('Assignment Rules')) throw new Error('the list shows Assignment Rules')
          return
        }
        await open('/settings/assignment-rules', 'assignment-rules')
        await page.waitForSelector(ruleRow(ruleName), { timeout: 15000 })
        const row = await page.$eval(ruleRow(ruleName), (li) => ({
          select: Boolean(li.querySelector('select')),
          switchDisabled: li.querySelector('[role="switch"]')?.disabled,
          menu: Boolean(li.querySelector('[aria-label^="More for"]')),
          opens: Boolean(li.querySelector('.truncate')?.closest('button')),
        }))
        const want = isAdmin ? { select: true, switchDisabled: false, menu: true, opens: true } : { select: false, switchDisabled: true, menu: false, opens: false }
        if (JSON.stringify(row) !== JSON.stringify(want)) throw new Error(`the row is ${JSON.stringify(row)}`)
        await shot(page, 'perm-settings-assignment-rules')
        await page.click(`${ruleRow(ruleName)} .truncate`)
        if (isAdmin) {
          await page.waitForSelector('[data-testid="assignment-rule"]', { timeout: 10000 })
          await page.click('[data-testid="rule-back"]')
          await page.waitForSelector(ruleRow(ruleName), { timeout: 10000 })
        } else {
          await sleep(800)
          if (await page.$('[data-testid="assignment-rule"], [data-testid="rule-refused"]')) throw new Error('the rule opened')
        }
      },
    )

    // ------------------------------------------------------------------ refusal
    const target = people.target?.name
    const removePath = target ? `/api/v1/users/${encodeURIComponent(target)}/remove-crm-roles/` : ''
    await step(
      isSalesUser
        ? 'a refusal on a settings page: none can be met by a Sales User (every control left to her is hers to use), so nothing to show'
        : isAdmin
          ? 'a refusal the page cannot know: Remove confirmed on an account deleted behind the page shows the backend\'s sentence as plain text'
          : 'a refusal the page cannot know: Remove confirmed on an account made a System Manager behind the page shows the backend\'s sentence as plain text',
      async () => {
        if (isSalesUser) return
        await open('/settings/users', 'users-list')
        await openMenu(moreFor(target))
        await clickMenuItem('Remove')
        await page.waitForFunction(
          () => [...document.querySelectorAll('[role="menu"] [role="menuitem"]')].some((i) => i.innerText.trim() === 'Confirm Remove'),
          { timeout: 5000 },
        )
        if (isAdmin) await admin.request('DELETE', `/api/v1/users/${encodeURIComponent(target)}/`)
        else await admin.request('POST', `/api/v1/users/${encodeURIComponent(target)}/update-role/`, { new_role: 'System Manager' })
        await clickMenuItem('Confirm Remove')
        const sentence = isAdmin ? `User ${target} not found` : 'Only System Managers can modify other System Managers'
        const title = await toastText(sentence)
        console.log(`        toast: "${title}"`)
        if (title !== sentence) throw new Error(`the toast reads "${title}"`)
        await sleep(700)
        await shot(page, 'perm-settings-refusal')
        await dismissToasts()
      },
      { expect: target ? [{ status: isAdmin ? 417 : 403, path: removePath }] : [] },
    )
  } finally {
    await step('clean up: the template, the rule and the accounts removed', async () => {
      try {
        await runOwnCleanups(forgets)
        const left = await admin.request('GET', `/api/v1/email-templates/?filters=${encodeURIComponent(JSON.stringify({ name: templateName }))}&fields=${encodeURIComponent('["name"]')}`)
        if (left?.length) throw new Error('the template is still there')
        for (const person of Object.values(people)) {
          const [all] = await admin.request('GET', '/api/v1/users/directory/?include_all=1')
          if (all.some((row) => row.name === person.name)) throw new Error(`${person.name} is still there`)
        }
      } finally {
        await admin?.close()
      }
    })
  }
}
