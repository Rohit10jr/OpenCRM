/**
 * Users, Invite User and Sales Hierarchy, per user (`react/settings-3`): `Users.vue`,
 * `AddExistingUserModal.vue`, `InviteUserPage.vue`, `Hierarchy/*`.
 *
 * Administrator: the list leaves Administrator out; a throwaway user's role is changed with
 * Vue's toast; another is removed after the confirm row; a throwaway account with no CRM role
 * is added by its typed address (an invalid one and a CRM user's are refused as Vue refuses
 * them). Invite User: an invalid address is dropped, a CRM user's and an invited one's give
 * Vue's sentences, Send Invites shows the toast and the pending row with its role, the email
 * reaches the script's mail catcher, and the row is deleted. Sales Hierarchy: Enable, Add
 * Users (two throwaway users), a drag puts one under the other, Move to top level, the three
 * ways to remove (re-adding between), and Disable after its confirmation.
 * Sales Manager: the role menu offers Sales User alone (a manager is demoted), a System
 * Manager's row shows the Admin button and its tooltip, the backend's refusals of what Vue does
 * not offer; Add Existing User and Invite User as Sales User only; the hierarchy can be turned
 * on, and its tree is read-only (no drag, no Add User, no row actions, no Disable).
 * Sales User: no Users, Invite User or Sales Hierarchy item, typed addresses redirect, and the
 * backend refuses the four writes.
 *
 * Every account the group changes is a `verify-people-…` throwaway (`people-data.mjs`); no seed
 * user's role changes. Before anything changes, the sales hierarchy switch, its nodes, the
 * pending invitations and everyone's roles are snapshotted as Administrator and a clean-up that
 * puts them back is registered (the clean-up registry runs it on a failed step, at the end of
 * the run and on a signal); the last step runs it and checks all four are as they were.
 */
import { randomBytes } from 'node:crypto'
import { addCleanup, runOwnCleanups } from '../cleanup.mjs'
import { apiSession } from '../leads-data.mjs'
import { emailedLink, openMailSource } from '../mail-source.mjs'
import { createPeople, peopleDifferences, restorePeople, snapshotPeople } from '../people-data.mjs'

export const name = 'settings-people'
export const signedIn = true

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const ROLE = { administrator: 'System Manager', 'sales-manager': 'Sales Manager', 'sales-user': 'Sales User' }
const q = (value) => encodeURIComponent(typeof value === 'string' ? value : JSON.stringify(value))

export async function run(ctx) {
  const { page, BASE, step, shot, user, userFor } = ctx
  const role = ROLE[user.key]
  const isAdmin = role === 'System Manager'
  const isManager = role !== 'Sales User'
  const forgets = []
  const invitees = []
  let admin = null
  let snapshot = null
  let people = null
  let mail = null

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
      .catch(() => {
        throw new Error(`no toast "${fragment}"`)
      })
  const dismissToasts = async () => {
    await page.evaluate(() =>
      document.querySelectorAll('[data-sonner-toast] button[aria-label="Close toast"]').forEach((b) => b.click()),
    )
    await page.waitForFunction(() => !document.querySelector('[data-sonner-toast]'), { timeout: 15000 }).catch(() => {})
  }
  const waitForText = (text, timeout = 15000) =>
    page.waitForFunction((t) => document.body.innerText.includes(t), { timeout }, text).catch(() => {
      throw new Error(`the page never read "${text}"`)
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
        throw new Error(`no "${text}" button`)
      })
    await page.evaluate(
      (label, sel) =>
        [...document.querySelector(sel).querySelectorAll('button, [role="menuitem"]')]
          .find((b) => b.innerText.trim() === label && !b.disabled)
          .click(),
      text,
      scope,
    )
  }
  const menuItems = () =>
    page.evaluate(() => [...document.querySelectorAll('[role="menu"] [role="menuitem"]')].map((i) => i.innerText.trim()))
  const closeMenu = async () => {
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => !document.querySelector('[role="menu"]'), { timeout: 5000 })
  }
  /** Open a Radix menu from its trigger (they open on pointer down). */
  const openMenu = async (selector) => {
    await page.waitForSelector(selector, { visible: true, timeout: 10000 })
    await page.click(selector)
    await page.waitForSelector('[role="menu"]', { visible: true, timeout: 5000 })
  }
  const open = async (to, testId) => {
    await page.goto(`${BASE}${to}`, { waitUntil: 'domcontentloaded' })
    await waitForPath(to)
    await page.waitForSelector(`[data-testid="${testId}"]`, { timeout: 15000 })
    await sleep(300)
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
  const expectRefusal = async (key, method, route, body, status, sentence) => {
    const answer = await rawAs(key, method, route, body)
    console.log(`        ${method} ${route}: ${answer.status} "${answer.message}"`)
    if (answer.status !== status) throw new Error(`${method} ${route} answered ${answer.status}`)
    if (answer.message !== sentence) throw new Error(`the refusal reads "${answer.message}", not "${sentence}"`)
  }
  const directoryRole = async (name) => {
    const [all] = await admin.request('GET', '/api/v1/users/directory/?include_all=1')
    return all.find((row) => row.name === name)?.role ?? null
  }
  /** `want` a role, or null for no CRM role (the directory then says `Guest`). */
  const waitForRole = async (name, want) => {
    const ok = (got) => (want === null ? !['System Manager', 'Sales Manager', 'Sales User'].includes(got) : got === want)
    for (let i = 0; i < 30; i++) {
      if (ok(await directoryRole(name))) return
      await sleep(300)
    }
    throw new Error(`${name}'s role is "${await directoryRole(name)}", not ${want === null ? 'none' : `"${want}"`}`)
  }
  const settings = () => admin.request('GET', '/api/v1/crm-settings/')
  const nodes = async () =>
    (await admin.request(
      'GET',
      `/api/v1/sales-hierarchies/?fields=${q(['name', 'user', 'reports_to'])}&limit_page_length=0`,
    )) ?? []
  const nodeOf = async (userName) => (await nodes()).find((n) => n.user === userName) ?? null
  const waitForNodes = async (check, what) => {
    for (let i = 0; i < 30; i++) {
      if (check(await nodes())) return
      await sleep(300)
    }
    throw new Error(`the hierarchy never showed ${what}`)
  }
  const userRow = (name) => `[data-user-row="${name}"]`
  const treeRow = (name) => `[data-row="${name}"]`

  // ---------------------------------------------------------------- set up
  let ready = false
  await step('set up: snapshot the hierarchy switch, its nodes, pending invitations and roles as Administrator, clean-up registered; throwaway accounts (API, backend_v2 shell)', async () => {
    admin = await apiSession(BASE, userFor('administrator'))
    snapshot = await snapshotPeople(admin)
    console.log(
      `        before: hierarchy ${snapshot.enable_sales_hierarchy ? 'on' : 'off'}, ${snapshot.nodes.length} nodes, ${snapshot.invitations.length} pending invitations`,
    )
    // Registered before anything changes, so a failed step, the run's end or a signal puts it back.
    forgets.push(
      addCleanup('the sales hierarchy switch, its nodes, the pending invitations and the roles put back from the snapshot; the throwaway accounts removed', async () => {
        const session = await apiSession(BASE, userFor('administrator'))
        try {
          await restorePeople(session, snapshot, invitees)
        } finally {
          await session.close()
        }
      }),
    )
    const specs = isAdmin
      ? { role: 'Sales User', gone: 'Sales User', norole: 'none', h1: 'Sales User', h2: 'Sales User' }
      : isManager
        ? { mgr: 'Sales Manager', gone: 'Sales User', sys: 'System Manager', norole: 'none', h1: 'Sales User', h2: 'Sales User' }
        : { role: 'Sales User' }
    people = createPeople(user.key, specs)
    ready = true
  })
  if (!ready) {
    await step('clean up', () => runOwnCleanups(forgets))
    return
  }

  try {
    if (!isManager) {
      await salesUserSteps()
      return
    }

    // -------------------------------------------------------------- Users
    await step('Users lists the CRM users without Administrator, each with a role and the "..." menu', async () => {
      await open('/settings/users', 'users-list')
      await page.waitForSelector(userRow(people.gone.name), { timeout: 15000 })
      const listed = await page.$$eval('[data-user-row]', (rows) => rows.map((r) => r.dataset.userRow))
      if (listed.includes('Administrator')) throw new Error('Administrator is listed')
      for (const seed of ['grace@example.com', 'ada@example.com']) {
        if (!listed.includes(seed)) throw new Error(`${seed} is not listed`)
      }
      const text = await page.$eval(userRow('ada@example.com'), (el) => el.innerText)
      if (!text.includes('ada@example.com') || !text.includes('Sales User')) throw new Error(`ada's row reads ${text}`)
      if (await page.$('[data-testid="users-list"] input[aria-label="Search User"]')) {
        throw new Error('the search shows with ten users or fewer')
      }
      await shot(page, 'settings-users')
      await narrowShot('settings-users')
    })

    if (isAdmin) {
      await step('Users: an admin\'s role menu offers Admin, Manager and Sales User; Manager is granted with Vue\'s toast (API)', async () => {
        await openMenu(`${userRow(people.role.name)} [data-testid="role-dropdown"]`)
        const items = await menuItems()
        if (JSON.stringify(items) !== JSON.stringify(['Admin', 'Manager', 'Sales User'])) throw new Error(`the menu offers ${items}`)
        await clickButton('Manager', '[role="menu"]')
        await waitForToast(`${people.role.fullName} has been granted Manager access`)
        await waitForRole(people.role.name, 'Sales Manager')
        await page.waitForFunction(
          (sel) => document.querySelector(sel)?.innerText.includes('Manager'),
          { timeout: 10000 },
          `${userRow(people.role.name)} [data-testid="role-dropdown"]`,
        )
        await dismissToasts()
      })
    } else {
      await step('Users: a Sales Manager\'s role menu offers Sales User alone; a manager is made a Sales User with Vue\'s toast (API)', async () => {
        await openMenu(`${userRow(people.mgr.name)} [data-testid="role-dropdown"]`)
        const items = await menuItems()
        if (JSON.stringify(items) !== JSON.stringify(['Sales User'])) throw new Error(`the menu offers ${items}`)
        await clickButton('Sales User', '[role="menu"]')
        await waitForToast(`${people.mgr.fullName} has been granted Sales User access`)
        await waitForRole(people.mgr.name, 'Sales User')
        await dismissToasts()
      })

      await step('Users: a System Manager\'s row shows the Admin button with its tooltip, and no role menu', async () => {
        const row = userRow(people.sys.name)
        await page.waitForSelector(`${row} [data-testid="role-locked"]`, { timeout: 10000 })
        if (await page.$(`${row} [data-testid="role-dropdown"]`)) throw new Error('the row has a role menu')
        await page.hover(`${row} [data-testid="role-locked"]`)
        await page.waitForFunction(
          () => [...document.querySelectorAll('[role="tooltip"], [data-radix-popper-content-wrapper]')].some((t) => t.innerText.includes('Cannot change role of user with Admin access')),
          { timeout: 5000 },
        )
        await shot(page, 'settings-users-admin-locked')
        await page.mouse.move(5, 5)
      })

      await step('the backend refuses a Sales Manager making someone a Manager, and changing a System Manager (API)', async () => {
        await expectRefusal('sales-manager', 'POST', `/api/v1/users/${encodeURIComponent(people.gone.name)}/update-role/`, { new_role: 'Sales Manager' }, 403, 'Only System Managers can assign the Sales Manager role')
        await expectRefusal('sales-manager', 'POST', `/api/v1/users/${encodeURIComponent(people.sys.name)}/update-role/`, { new_role: 'Sales User' }, 403, 'Only System Managers can modify other System Managers')
        await waitForRole(people.gone.name, 'Sales User')
        await waitForRole(people.sys.name, 'System Manager')
      })
    }

    await step('Users: Remove asks to confirm, then removes the user with Vue\'s toast (API)', async () => {
      await openMenu(`${userRow(people.gone.name)} button[aria-label^="More for"]`)
      await clickButton('Remove', '[role="menu"]')
      await page.waitForFunction(
        () => [...document.querySelectorAll('[role="menu"] [role="menuitem"]')].some((i) => i.innerText.trim() === 'Confirm Remove'),
        { timeout: 5000 },
      )
      if ((await menuItems()).includes('Remove')) throw new Error('Remove is still offered beside its confirmation')
      await shot(page, 'settings-users-remove-confirm')
      await clickButton('Confirm Remove', '[role="menu"]')
      await waitForToast(`User ${people.gone.fullName} has been removed`)
      await waitForRole(people.gone.name, null)
      await page.waitForFunction((sel) => !document.querySelector(sel), { timeout: 10000 }, userRow(people.gone.name))
      await dismissToasts()
    })

    await step('Add Existing User: an invalid address and a CRM user\'s are refused as Vue refuses them; an account with no CRM role is added (API)', async () => {
      await page.click('[data-testid="users-new"]')
      await page.waitForSelector('[role="menu"]', { visible: true, timeout: 5000 })
      await clickButton('Add Existing User', '[role="menu"]')
      await page.waitForSelector('[data-testid="add-existing-dialog"]', { visible: true, timeout: 5000 })
      const options = await page.$$eval('[data-testid="add-existing-dialog"] select option', (os) => os.map((o) => o.textContent))
      const want = isAdmin ? ['Sales User', 'Manager', 'Admin'] : ['Sales User']
      if (JSON.stringify(options) !== JSON.stringify(want)) throw new Error(`the roles offered are ${options}`)
      const description = await page.$eval('[data-testid="role-description"]', (el) => el.innerText.trim())
      if (description !== 'Can work with leads and deals and create private views (reports).') throw new Error(`the description reads ${description}`)
      const input = '[data-testid="add-existing-input"]'
      await page.type(input, 'ada@example.com')
      await page.waitForFunction(() => document.querySelector('[data-testid="add-existing-options"]')?.innerText.includes('No results found'), { timeout: 5000 })
      await page.$eval(input, (el) => el.select())
      await page.keyboard.press('Backspace')
      await page.type(input, 'not-an-email')
      await page.keyboard.press('Enter')
      await waitForText('not-an-email is an invalid email address')
      await page.$eval(input, (el) => el.select())
      await page.keyboard.press('Backspace')
      await page.type(input, people.norole.name)
      await page.keyboard.press('Enter')
      await page.waitForFunction(
        (want) => [...document.querySelectorAll('[data-testid="add-existing-dialog"] button')].some((b) => b.innerText.trim() === want),
        { timeout: 5000 },
        people.norole.name,
      )
      await shot(page, 'settings-add-existing')
      await clickButton('Add', '[data-testid="add-existing-dialog"]')
      await waitForToast('Users Added Successfully')
      await page.waitForFunction(() => !document.querySelector('[data-testid="add-existing-dialog"]'), { timeout: 10000 })
      await waitForRole(people.norole.name, 'Sales User')
      await page.waitForSelector(userRow(people.norole.name), { timeout: 10000 })
      await dismissToasts()
    })

    // -------------------------------------------------------------- Invite User
    const invitee = `verify-invitee-${user.key}-${randomBytes(4).toString('hex')}@example.com`
    await step('set up: the mail source for the invitation email (API, as Administrator)', async () => {
      mail = await openMailSource(ctx, { access: null, ...(await adminTokens()) })
    })

    await step('Invite User: Vue\'s roles and description; a CRM user\'s address gives Vue\'s sentence and Send Invites stays off', async () => {
      await page.click('[data-testid="users-new"]')
      await page.waitForSelector('[role="menu"]', { visible: true, timeout: 5000 })
      await clickButton('Invite New User', '[role="menu"]')
      await waitForPath('/settings/invite')
      await page.waitForSelector('[data-testid="invite-user"]', { timeout: 15000 })
      const options = await page.$$eval('[data-testid="invite-user"] select option', (os) => os.map((o) => o.textContent))
      const want = isAdmin ? ['Sales User', 'Manager', 'Admin'] : ['Sales User']
      if (JSON.stringify(options) !== JSON.stringify(want)) throw new Error(`the roles offered are ${options}`)
      if (!isAdmin && (options.includes('Admin') || options.includes('Manager'))) throw new Error('a Sales Manager is offered Admin')
      await page.type('textarea[name="invite-emails"]', 'not-an-email, ada@example.com')
      await waitForText('User with email ada@example.com already exists')
      if (!(await sendDisabled())) throw new Error('Send Invites is on')
      await shot(page, 'settings-invite')
      await narrowShot('settings-invite')
      await clearInvite()
    })

    await step('Invite User: an invalid address is dropped; Send Invites shows Vue\'s toast and the pending row with its role; the email reaches the catcher (API)', async () => {
      await page.type('textarea[name="invite-emails"]', `${invitee}, not-an-email`)
      if (isAdmin) {
        await page.select('[data-testid="invite-user"] select', 'Sales Manager')
        const description = await page.$eval('[data-testid="invite-role-description"]', (el) => el.innerText.trim())
        if (!description.startsWith('Can manage and invite new users')) throw new Error(`the description reads ${description}`)
      }
      if (await sendDisabled()) throw new Error('Send Invites is off')
      invitees.push(invitee)
      await clickButton('Send Invites')
      await waitForToast('Invitations sent successfully')
      const label = isAdmin ? 'Manager' : 'Sales User'
      await page.waitForFunction(
        (email, l) => document.querySelector(`[data-invite="${email}"]`)?.innerText.includes(`(${l})`),
        { timeout: 10000 },
        invitee,
        label,
      )
      const rows = await admin.request('GET', `/api/v1/invitations/?filters=${q({ email: invitee })}&fields=${q(['email', 'role', 'status'])}`)
      if (rows.length !== 1 || rows[0].status !== 'Pending' || rows[0].role !== (isAdmin ? 'Sales Manager' : 'Sales User')) {
        throw new Error(`the invitation reads ${JSON.stringify(rows.map((r) => [r.role, r.status]))}`)
      }
      const roleNow = await page.$eval('[data-testid="invite-user"] select', (el) => el.value)
      if (roleNow !== 'Sales User') throw new Error(`Invite As was left on ${roleNow}`)
      // Vue's box is emptied when the send starts (its Textarea re-renders with no value).
      const left = await page.$eval('textarea[name="invite-emails"]', (el) => el.value)
      if (left !== '') throw new Error(`the box still holds "${left}"`)
      // The link is read, never printed.
      await emailedLink(mail.logs, invitee, 'accept-invitation')
      console.log(`        the invitation email to ${invitee} reached the catcher`)
      await shot(page, 'settings-invite-pending')
      await dismissToasts()
    })

    await step('Invite User: an invited address gives Vue\'s sentence; Delete Invitation removes the pending row (API)', async () => {
      await clearInvite()
      await page.type('textarea[name="invite-emails"]', invitee)
      await waitForText(`User with email ${invitee} already invited`)
      if (!(await sendDisabled())) throw new Error('Send Invites is on')
      await clearInvite()
      await page.waitForSelector(`[data-invite="${invitee}"] button[aria-label="Delete Invitation"]`, { timeout: 10000 })
      await page.click(`[data-invite="${invitee}"] button[aria-label="Delete Invitation"]`)
      await page.waitForFunction((email) => !document.querySelector(`[data-invite="${email}"]`), { timeout: 10000 }, invitee)
      const rows = await admin.request('GET', `/api/v1/invitations/?filters=${q({ email: invitee })}&fields=${q(['name'])}`)
      if (rows.length) throw new Error('the invitation is still there')
    })

    await step('clean up: the mail source', async () => {
      await mail?.stop()
      mail = null
    })

    // -------------------------------------------------------------- Sales Hierarchy
    if (isAdmin) await hierarchyAdminSteps()
    else await hierarchyManagerSteps()
  } finally {
    await step('clean up: the switch, nodes, invitations and roles are as before; no throwaway account is left (API)', async () => {
      if (mail) await mail.stop().catch(() => {})
      await runOwnCleanups(forgets)
      const differing = await peopleDifferences(admin, snapshot)
      if (differing.length) throw new Error(`not as before: ${differing.join(', ')}`)
      const left = await admin.request('GET', `/api/v1/users/?filters=${q({ name: ['like', 'verify-people-%'] })}&fields=${q(['name'])}`)
      if (left?.length) throw new Error(`${left.length} throwaway accounts are left`)
      await admin.close()
    })
  }

  // ---------------------------------------------------------------- more helpers
  async function adminTokens() {
    const { username, password } = userFor('administrator')
    const login = await fetch(`${BASE}/api/v1/auth/login/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ usr: username, pwd: password }),
    })
    return (await login.json()).message
  }
  async function sendDisabled() {
    return page.evaluate(
      () => [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === 'Send Invites')?.disabled ?? null,
    )
  }
  async function clearInvite() {
    await page.$eval('textarea[name="invite-emails"]', (el) => el.select())
    await page.keyboard.press('Backspace')
    await page.waitForFunction(() => document.querySelector('textarea[name="invite-emails"]').value === '', { timeout: 5000 })
  }
  async function openTree() {
    await page.goto(`${BASE}/settings/hierarchy`, { waitUntil: 'domcontentloaded' })
    await waitForPath('/settings/hierarchy')
    await page.waitForSelector('[data-testid="hierarchy-enabled"], [data-testid="hierarchy-disabled"]', { timeout: 15000 })
  }
  async function enable() {
    await page.waitForSelector('[data-testid="hierarchy-disabled"]', { timeout: 15000 })
    await waitForText('Enable Sales Hierarchy')
    await waitForText('Restrict visibility using a reporting tree')
    await shot(page, 'settings-hierarchy-empty')
    await clickButton('Enable', '[data-testid="hierarchy-disabled"]')
    await waitForToast('Sales hierarchy enabled')
    await page.waitForSelector('[data-testid="hierarchy-enabled"]', { timeout: 10000 })
    if (!(await settings()).enable_sales_hierarchy) throw new Error('the switch is not on')
    await dismissToasts()
  }
  async function addUsers(...keys) {
    await clickButton('Add User')
    await page.waitForSelector('[data-testid="hierarchy-add-dialog"]', { visible: true, timeout: 5000 })
    for (const key of keys) {
      await page.waitForSelector(`[data-testid="hierarchy-add-dialog"] [data-candidate="${people[key].name}"]`, { timeout: 10000 })
      await page.click(`[data-testid="hierarchy-add-dialog"] [data-candidate="${people[key].name}"]`)
    }
    await clickButton(`Add (${keys.length})`, '[data-testid="hierarchy-add-dialog"]')
    await waitForToast(keys.length === 1 ? 'User added to hierarchy' : `${keys.length} users added to hierarchy`)
    await page.waitForFunction(() => !document.querySelector('[data-testid="hierarchy-add-dialog"]'), { timeout: 10000 })
    for (const key of keys) await page.waitForSelector(treeRow(people[key].name), { timeout: 10000 })
    await dismissToasts()
  }
  /** Drag one row onto another with the mouse, as a user does. */
  async function dragRow(fromKey, ontoKey) {
    const source = await page.$(treeRow(people[fromKey].name))
    const target = await page.$(treeRow(people[ontoKey].name))
    const from = await source.boundingBox()
    const to = await target.boundingBox()
    const start = { x: from.x + 60, y: from.y + from.height / 2 }
    await page.mouse.move(start.x, start.y)
    await page.mouse.down()
    await page.mouse.move(start.x, start.y + 6, { steps: 4 })
    await page.mouse.move(to.x + 80, to.y + to.height / 2, { steps: 15 })
    await sleep(150)
    await page.mouse.up()
  }
  async function under(childKey, parentKey) {
    await dragRow(childKey, parentKey)
    await waitForToast('Updated reports to')
    const parent = await nodeOf(people[parentKey].name)
    await waitForNodes((list) => list.find((n) => n.user === people[childKey].name)?.reports_to === parent.name, `${childKey} under ${parentKey}`)
    // The child is drawn inside the parent's branch.
    await page.waitForFunction(
      (p, c) => document.querySelector(`[data-node="${p}"] [data-node="${c}"]`),
      { timeout: 10000 },
      people[parentKey].name,
      people[childKey].name,
    )
    await dismissToasts()
  }
  async function rowMenu(key, item) {
    const row = treeRow(people[key].name)
    await page.hover(row)
    await openMenu(`${row} button[aria-label^="More for"]`)
    await clickButton(item, '[role="menu"]')
  }

  async function hierarchyAdminSteps() {
    await step('Sales Hierarchy: the switch off shows Vue\'s empty state; Enable turns it on with Vue\'s toast (API)', async () => {
      await openTree()
      if (snapshot.enable_sales_hierarchy) {
        console.log('        the switch was already on: Enable is not offered')
        await page.waitForSelector('[data-testid="hierarchy-enabled"]', { timeout: 10000 })
      } else {
        await enable()
      }
      await waitForText('No users in hierarchy')
    })

    await step('Sales Hierarchy: Add Users places two throwaway users at the top with Vue\'s toast (API)', async () => {
      await addUsers('h1', 'h2')
      for (const key of ['h1', 'h2']) {
        const node = await nodeOf(people[key].name)
        if (!node || node.reports_to) throw new Error(`${key} is not at the top`)
      }
    })

    await step('Sales Hierarchy: a drag puts one under the other with Vue\'s toast; reports_to changed (API)', async () => {
      await under('h2', 'h1')
      await shot(page, 'settings-hierarchy-tree')
      await narrowShot('settings-hierarchy')
    })

    await step('Sales Hierarchy: dropped on its own manager, Vue says no changes were made', async () => {
      await dragRow('h2', 'h1')
      await waitForToast('No changes made')
      await dismissToasts()
    })

    await step('Sales Hierarchy: Move to top level puts it back at the top (API)', async () => {
      await rowMenu('h2', 'Move to top level')
      await waitForToast('Updated reports to')
      await waitForNodes((list) => !list.find((n) => n.user === people.h2.name)?.reports_to, 'h2 at the top')
      await dismissToasts()
    })

    await step('Sales Hierarchy: removing a node with a report, "Delete Only User" moves the report up (API)', async () => {
      await under('h2', 'h1')
      await rowMenu('h1', 'Delete')
      await page.waitForSelector('[data-testid="hierarchy-remove-dialog"]', { visible: true, timeout: 5000 })
      await waitForText(`Remove ${people.h1.fullName} from the hierarchy. What should happen to their direct reports?`)
      await waitForText('Unlink & Delete 2 Users')
      await shot(page, 'settings-hierarchy-remove')
      await clickButton('Delete Only User', '[data-testid="hierarchy-remove-dialog"]')
      await waitForToast('Removed from hierarchy.')
      await waitForNodes(
        (list) => !list.some((n) => n.user === people.h1.name) && list.some((n) => n.user === people.h2.name && !n.reports_to),
        'h1 gone and h2 at the top',
      )
      await dismissToasts()
    })

    await step('Sales Hierarchy: "Unlink & Delete" removes the node and its report (API)', async () => {
      await addUsers('h1')
      await under('h2', 'h1')
      await rowMenu('h1', 'Delete')
      await page.waitForSelector('[data-testid="hierarchy-remove-dialog"]', { visible: true, timeout: 5000 })
      await clickButton('Unlink & Delete 2 Users', '[data-testid="hierarchy-remove-dialog"]')
      await waitForToast('Removed from hierarchy.')
      await waitForNodes((list) => !list.some((n) => n.user === people.h1.name || n.user === people.h2.name), 'both gone')
      await dismissToasts()
    })

    await step('Sales Hierarchy: a node without reports is removed after Vue\'s question (API)', async () => {
      await addUsers('h1')
      await rowMenu('h1', 'Delete')
      await page.waitForSelector('[data-testid="hierarchy-remove-dialog"]', { visible: true, timeout: 5000 })
      await waitForText(`Are you sure you want to remove ${people.h1.fullName} from the hierarchy?`)
      await clickButton('Delete', '[data-testid="hierarchy-remove-dialog"]')
      await waitForToast('Removed from hierarchy.')
      await waitForNodes((list) => !list.some((n) => n.user === people.h1.name), 'h1 gone')
      await waitForText('No users in hierarchy')
      await dismissToasts()
    })

    await step('Sales Hierarchy: Disable asks to confirm, then turns it off with Vue\'s toast (API)', async () => {
      await clickButton('Disable')
      await page.waitForSelector('[data-testid="hierarchy-disable-dialog"]', { visible: true, timeout: 5000 })
      await waitForText('Lead and deal visibility will no longer be restricted by the reporting tree. Are you sure?')
      await clickButton('Disable', '[data-testid="hierarchy-disable-dialog"]')
      await waitForToast('Sales hierarchy disabled')
      await page.waitForSelector('[data-testid="hierarchy-disabled"]', { timeout: 10000 })
      if ((await settings()).enable_sales_hierarchy) throw new Error('the switch is still on')
      await dismissToasts()
    })
  }

  async function hierarchyManagerSteps() {
    await step('Sales Hierarchy: a Sales Manager may turn it on with Vue\'s toast (API)', async () => {
      await openTree()
      if (snapshot.enable_sales_hierarchy) {
        await page.waitForSelector('[data-testid="hierarchy-enabled"]', { timeout: 10000 })
      } else {
        await enable()
      }
    })

    await step('Sales Hierarchy: a Sales Manager sees the tree read-only: no drag, no Add User, no row actions, no Disable', async () => {
      // Two nodes made as Administrator, the only one who may write the tree.
      const top = await admin.request('POST', '/api/v1/sales-hierarchies/', { user: people.h1.name, reports_to: null, is_group: 0 })
      await admin.request('POST', '/api/v1/sales-hierarchies/', { user: people.h2.name, reports_to: top.name, is_group: 0 })
      await openTree()
      await page.waitForSelector(treeRow(people.h2.name), { timeout: 15000 })
      const draggable = await page.$eval(treeRow(people.h1.name), (el) => el.getAttribute('draggable'))
      if (draggable !== 'false') throw new Error(`the row's draggable is ${draggable}`)
      await page.hover(treeRow(people.h1.name))
      for (const selector of ['button[aria-label="Add direct reports"]', 'button[aria-label^="More for"]']) {
        if (await page.$(`[data-testid="hierarchy-tree"] ${selector}`)) throw new Error(`the tree has ${selector}`)
      }
      const buttons = await page.$$eval('button', (bs) => bs.map((b) => b.innerText.trim()))
      for (const label of ['Add User', 'Disable']) if (buttons.includes(label)) throw new Error(`the page offers ${label}`)
      await page.waitForFunction(
        (p, c) => document.querySelector(`[data-node="${p}"] [data-node="${c}"]`),
        { timeout: 10000 },
        people.h1.name,
        people.h2.name,
      )
      await shot(page, 'settings-hierarchy-tree')
      await narrowShot('settings-hierarchy')
    })

    await step('the backend refuses a Sales Manager writing the tree, and lets them turn the switch off (API)', async () => {
      await expectRefusal('sales-manager', 'POST', '/api/v1/sales-hierarchies/', { user: people.norole.name }, 403, 'Not permitted to create CRM Sales Hierarchy')
      if (!snapshot.enable_sales_hierarchy) {
        const answer = await rawAs('sales-manager', 'PATCH', '/api/v1/crm-settings/', { enable_sales_hierarchy: 0 })
        if (answer.status !== 200) throw new Error(`the PATCH answered ${answer.status}: ${answer.message}`)
        if ((await settings()).enable_sales_hierarchy) throw new Error('the switch is still on')
      }
    })
  }

  async function salesUserSteps() {
    await step('a Sales User has no Users, Invite User or Sales Hierarchy item; typed addresses go to Profile without reading the tree', async () => {
      const seen = []
      const onRequest = (request) => {
        if (/\/api\/v1\/(sales-hierarchies|invitations)\//.test(request.url())) seen.push(request.url())
      }
      page.on('request', onRequest)
      try {
        await page.goto(`${BASE}/settings/profile`, { waitUntil: 'domcontentloaded' })
        await page.waitForSelector('[data-testid="settings-nav"]', { timeout: 15000 })
        const items = await page.$$eval('[data-settings-item]', (els) => els.map((e) => e.dataset.settingsItem))
        for (const hidden of ['Users', 'Invite User', 'Sales Hierarchy']) {
          if (items.includes(hidden)) throw new Error(`the list shows ${hidden}`)
        }
        for (const address of ['/settings/users', '/settings/invite', '/settings/hierarchy']) {
          await page.goto(`${BASE}${address}`, { waitUntil: 'domcontentloaded' })
          await waitForPath('/settings/profile')
          await page.waitForSelector('[data-testid="profile-name"]', { timeout: 15000 })
        }
        await sleep(500)
        if (seen.length) throw new Error(`the hidden pages asked for ${seen.join(', ')}`)
      } finally {
        page.off('request', onRequest)
      }
    })

    await step('the backend refuses a Sales User update-role, add-existing, invite-by-email and a hierarchy write (API)', async () => {
      await expectRefusal('sales-user', 'POST', `/api/v1/users/${encodeURIComponent(people.role.name)}/update-role/`, { new_role: 'Sales Manager' }, 403, 'Not permitted')
      await expectRefusal('sales-user', 'POST', '/api/v1/users/add-existing/', { users: [people.role.name], role: 'Sales User' }, 403, 'Not permitted')
      await expectRefusal('sales-user', 'POST', '/api/v1/invitations/invite-by-email/', { emails: `verify-invitee-refused-${randomBytes(3).toString('hex')}@example.com`, role: 'Sales User' }, 403, 'Not permitted')
      await expectRefusal('sales-user', 'POST', '/api/v1/sales-hierarchies/', { user: people.role.name }, 403, 'Not permitted to create CRM Sales Hierarchy')
      await waitForRole(people.role.name, 'Sales User')
    })
  }
}
