/**
 * The password and invitation flows, end to end in the browser, with the links taken from the
 * emails backend_v2 sends.
 *
 * Once per run, as a throwaway account made through the invitation flow itself: an
 * Administrator invites a new address through the API; its emailed link is opened and a
 * password chosen, which signs the invitee in; forgot password emails a reset link, which sets
 * a new password and signs them in again; the new password signs in; the change-password
 * dialog changes it, then refuses a wrong current password; the used reset link is refused.
 * The account and its invitation are deleted afterwards.
 *
 * Per user: the change-password dialog with the user's own password as the new one. backend_v2
 * refuses a new password equal to the current one before it checks anything else, so the seed
 * users' passwords never change.
 *
 * Budget, per run, against backend_v2's limits (all keyed on the IP, 127.0.0.1 here):
 * - change-password: 5 calls in 5 minutes for the whole IP, successes included
 *   (`accounts/views.py`, `ChangePasswordView`). This group makes exactly 5 with
 *   `--all-users` (2 as the invitee, 1 per seed user), so a second run must wait 5 minutes.
 * - update-password with a key: 20 an hour (3 per run). accept-invitation: 10 an hour (1).
 * - reset-password: 10 an hour per address (1, for a new address each run).
 * - One wrong current password per run, on the invitee alone: the lockout counts per account.
 *
 * Ends signed in as the run's user.
 */
import { randomBytes } from 'node:crypto'
import { emailedLink, openMailSource } from '../mail-source.mjs'
import { onBase } from '../mail.mjs'
import { signOutThroughMenu } from '../shell-ui.mjs'
import { PREFIX, addCleanup } from '../cleanup.mjs'

export const name = 'passwords'
export const signedIn = false

const CHANGE_PATH = '/api/v1/auth/change-password/'
const UPDATE_PATH = '/api/v1/auth/update-password/'
const ACCESS_KEY = 'crm:access_token'

// backend_v2's sentences (`accounts/front_door.py`, `accounts/password_reset.py`,
// `accounts/services.py`), which the screens must show verbatim.
const RESET_SENT =
  'If this email is registered with us, we have sent password reset instructions to it. ' +
  'Please check your inbox.'
const KEY_USED = 'The reset password link has either been used before or is invalid'
const WRONG_CURRENT = 'Incorrect current password. Please try again.'
const SAME_AS_CURRENT =
  'New password cannot be the same as current password. Please choose a different password.'
const CHANGED = 'Password updated successfully'

/** The invitee's part runs once per run, not per user (the limits above). */
let throwawayDone = false

const newPassword = () => `Vf!${randomBytes(9).toString('base64url')}9a`

// ---------------------------------------------------------------------------------------------
// backend_v2 through its API, as Administrator

async function api(base, token, method, route, body) {
  const response = await fetch(`${base}${route}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const json = await response.json().catch(() => null)
  if (!response.ok) {
    throw new Error(`${method} ${route} answered ${response.status}: ${json?.message ?? ''}`)
  }
  return json?.message
}

async function adminSession(ctx) {
  const admin = ctx.userFor('administrator')
  if (!admin.password) throw new Error(admin.passwordError)
  const answer = await api(ctx.BASE, null, 'POST', '/api/v1/auth/login/', {
    usr: admin.username,
    pwd: admin.password,
  })
  return { access: answer.access, refresh: answer.refresh }
}

// ---------------------------------------------------------------------------------------------
// The invitee

/** `work` with a fresh Administrator session, signed out afterwards. */
async function asAdmin(ctx, work) {
  const session = await adminSession(ctx)
  try {
    return await work(session.access)
  } finally {
    await api(ctx.BASE, session.access, 'POST', '/api/v1/auth/logout/', { refresh: session.refresh }).catch(
      () => {},
    )
  }
}

/** The invitee's invitations and account, as Administrator. Answers the problems met. */
async function removeInvitee(base, token, invitee) {
  const problems = []
  try {
    const rows = await api(
      base,
      token,
      'GET',
      `/api/v1/invitations/?filters=${encodeURIComponent(JSON.stringify({ email: invitee }))}&fields=${encodeURIComponent('["name"]')}`,
    )
    for (const row of rows ?? []) {
      await api(base, token, 'DELETE', `/api/v1/invitations/${encodeURIComponent(row.name)}/`)
    }
  } catch (error) {
    problems.push(error.message)
  }
  try {
    await api(base, token, 'DELETE', `/api/v1/users/${encodeURIComponent(invitee)}/`)
  } catch (error) {
    if (!/404/.test(error.message)) problems.push(error.message)
  }
  return problems
}

// ---------------------------------------------------------------------------------------------
// The browser

async function waitForText(page, text, timeout = 15000) {
  await page.waitForFunction((t) => document.body.innerText.includes(t), { timeout }, text)
}

async function waitForToast(page, text) {
  await page.waitForFunction(
    (t) =>
      [...document.querySelectorAll('[data-sonner-toast]')].some((el) => el.innerText.includes(t)),
    { timeout: 15000 },
    text,
  )
  // Past the toast's entrance, so the screenshot shows it.
  await new Promise((resolve) => setTimeout(resolve, 700))
}

/**
 * The Change Password dialog itself. A new user (the invitee) has the getting-started panel open
 * beside the page, so "the dialog" is named, never taken as the first one on the page.
 */
const CHANGE_DIALOG = '[data-testid="change-password-dialog"]'

async function closeDialog(page) {
  await page.keyboard.press('Escape')
  await page.waitForFunction((sel) => !document.querySelector(sel), { timeout: 10000 }, CHANGE_DIALOG)
}

/** Clicks the button whose text is `label`, inside `scope` (a selector) when given. */
async function clickButton(page, label, scope = 'body') {
  await page.waitForFunction(
    (s, l) =>
      [...(document.querySelector(s)?.querySelectorAll('button') ?? [])].some(
        (b) => b.innerText.trim() === l && !b.disabled,
      ),
    { timeout: 10000 },
    scope,
    label,
  )
  await page.evaluate(
    (s, l) =>
      [...document.querySelector(s).querySelectorAll('button')]
        .find((b) => b.innerText.trim() === l && !b.disabled)
        .click(),
    scope,
    label,
  )
}

/** Inside the app: off the guest pages, with the sidebar drawn. */
async function insideApp(page) {
  await page.waitForFunction(
    () =>
      !['/login', '/update-password', '/accept-invitation', '/forgot-password'].includes(
        location.pathname,
      ) && document.querySelector('aside'),
    { timeout: 30000 },
  )
}

const tokenUser = (page) =>
  page.evaluate((key) => {
    const token = localStorage.getItem(key)
    if (!token) return null
    const claims = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
    return claims.user_id ?? null
  }, ACCESS_KEY)

/**
 * Signed out whatever state the steps left: the invitee's session must not outlive the
 * account, or the next sign-in starts from a token the backend no longer accepts.
 */
async function leaveSignedOut(page, base) {
  if (await page.$('button[aria-label="User menu"]')) {
    if (await page.$(CHANGE_DIALOG)) await closeDialog(page)
    await signOut(page)
    return
  }
  await page.evaluate(() => localStorage.clear())
  await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded' })
}

/** Sign out the way a user does, through the user menu's Log out row. */
async function signOut(page) {
  // The user menu is behind the Settings dialog the password was changed in.
  if (await page.$('[data-settings-dialog]')) {
    await page.click('[data-settings-dialog] > button[aria-label="Close"]')
    await page.waitForFunction(() => !document.querySelector('[data-settings-dialog]'), { timeout: 10000 })
  }
  await signOutThroughMenu(page)
  await page.waitForFunction(() => location.pathname === '/login', { timeout: 15000 })
  await page.waitForSelector('input[name="username"]', { timeout: 10000 })
}

async function signInThroughForm(page, base, username, password) {
  await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('input[name="username"]', { timeout: 10000 })
  await page.type('input[name="username"]', username)
  await page.type('input[name="password"]', password)
  await page.click('button[type="submit"]')
  await insideApp(page)
}

/** On the set-password page from a link: type the new password twice and submit. */
async function choosePassword(page, password) {
  await page.waitForSelector('input[autocomplete="new-password"]', { timeout: 15000 })
  const fields = await page.$$('input[autocomplete="new-password"]')
  if (fields.length !== 2) throw new Error(`expected two new-password fields, saw ${fields.length}`)
  await fields[0].type(password)
  await fields[1].type(password)
  await page.click('form button[type="submit"]')
}

/** Profile settings, the change-password dialog open, its three fields filled. */
async function fillChangePassword(page, base, { current, next }) {
  await page.goto(`${base}/settings/profile`, { waitUntil: 'domcontentloaded' })
  await clickButton(page, 'Change Password')
  await page.waitForSelector(`${CHANGE_DIALOG} input[name="current-password"]`, { timeout: 10000 })
  await page.type(`${CHANGE_DIALOG} input[name="current-password"]`, current)
  await page.type(`${CHANGE_DIALOG} input[name="new-password"]`, next)
  await page.type(`${CHANGE_DIALOG} input[name="confirm-password"]`, next)
}

/** Submits the filled dialog and waits for the toast; says so when the limit above refused the call. */
async function submitChange(page, toast) {
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.url().includes(CHANGE_PATH) && r.request().method() === 'POST', { timeout: 15000 }),
    clickButton(page, 'Update', CHANGE_DIALOG),
  ])
  if (response.status() === 429) {
    throw new Error(
      'the backend’s limit on password changes was reached (429; 5 in 5 minutes for this address): run the group again after 5 minutes',
    )
  }
  await waitForToast(page, toast)
}

// ---------------------------------------------------------------------------------------------
// The invitee's flows, once per run

async function throwawayFlows(ctx) {
  const { page, BASE, step, shotAs } = ctx
  const invitee = `${PREFIX.invitee}${randomBytes(4).toString('hex')}@example.com`
  const passwords = { invited: newPassword(), reset: newPassword(), changed: newPassword() }
  let admin = null
  let mail = null
  let resetLink = null

  await step('set up: an Administrator API session and the mail source', async () => {
    admin = await adminSession(ctx)
    mail = await openMailSource(ctx, admin)
  })
  if (!admin || !mail) return

  const forgetInvitee = addCleanup(`the invitee ${invitee} and its invitation`, () =>
    asAdmin(ctx, async (token) => {
      const problems = await removeInvitee(BASE, token, invitee)
      if (problems.length) throw new Error(problems.join('; '))
    }),
  )
  try {
    let invited = false
    await step('an Administrator invites a new address (API, invite-by-email)', async () => {
      const answer = await api(BASE, admin.access, 'POST', '/api/v1/invitations/invite-by-email/', {
        emails: invitee,
        role: 'Sales User',
      })
      if (!answer?.to_invite?.includes(invitee)) {
        throw new Error(`not invited: ${JSON.stringify(answer)}`)
      }
      invited = true
    })
    if (!invited) return

    let accepted = false
    await step('the emailed invitation link accepts it and asks for a password', async () => {
      const link = await emailedLink(mail.logs, invitee, 'accept-invitation')
      // Signed out, as a stranger opening the email would be.
      await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' })
      await page.evaluate(() => localStorage.clear())
      await page.goto(onBase(link, BASE), { waitUntil: 'domcontentloaded' })
      await page.waitForFunction(
        () => location.pathname === '/update-password' && new URLSearchParams(location.search).get('key'),
        { timeout: 15000 },
      )
      await waitForText(page, 'CHOOSE A PASSWORD')
      await shotAs(page, 'accept-invitation', 'invitee')
      accepted = true
    })
    if (!accepted) return

    let inside = false
    await step('choosing a password signs the invitee in', async () => {
      await choosePassword(page, passwords.invited)
      await insideApp(page)
      const who = await tokenUser(page)
      if (who !== invitee) throw new Error(`signed in as ${who}`)
      await shotAs(page, 'invitation-accepted', 'invitee')
      await signOut(page)
      inside = true
    })
    if (!inside) return

    await step('forgot password shows the backend’s sentence', async () => {
      await page.goto(`${BASE}/forgot-password`, { waitUntil: 'domcontentloaded' })
      await page.waitForSelector('input[name="email"]', { timeout: 10000 })
      await page.type('input[name="email"]', invitee)
      await page.click('form button[type="submit"]')
      await waitForText(page, RESET_SENT)
      await shotAs(page, 'forgot-password-sent', 'invitee')
      const backs = await page.$$eval('a, button', (els) =>
        els.filter((el) => el.innerText.trim() === 'Back to sign in').map((el) => el.tagName),
      )
      if (backs.join() !== 'BUTTON') throw new Error(`"Back to sign in" is shown as: ${backs.join() || 'nothing'}`)
    })

    await step('the emailed reset link sets a new password and signs the user in', async () => {
      resetLink = await emailedLink(mail.logs, invitee, 'update-password')
      await page.goto(onBase(resetLink, BASE), { waitUntil: 'domcontentloaded' })
      await page.waitForFunction(() => location.pathname === '/update-password', { timeout: 15000 })
      await waitForText(page, 'CHOOSE A PASSWORD')
      await shotAs(page, 'update-password', 'invitee')
      await choosePassword(page, passwords.reset)
      await insideApp(page)
      const who = await tokenUser(page)
      if (who !== invitee) throw new Error(`signed in as ${who}`)
      await shotAs(page, 'update-password-signed-in', 'invitee')
      await signOut(page)
    })

    await step('the new password signs in', async () => {
      await signInThroughForm(page, BASE, invitee, passwords.reset)
    })

    let changed = false
    await step('change password succeeds as the invitee', async () => {
      await fillChangePassword(page, BASE, { current: passwords.reset, next: passwords.changed })
      await submitChange(page, CHANGED)
      changed = true
      await shotAs(page, 'change-password', 'invitee')
    })

    // One wrong attempt only: it counts toward the invitee's lockout.
    await step(
      'a wrong current password shows the backend’s sentence',
      async () => {
        await fillChangePassword(page, BASE, { current: 'Wr0ng!current', next: newPassword() })
        await submitChange(page, WRONG_CURRENT)
        await shotAs(page, 'change-password-wrong-old', 'invitee')
        await closeDialog(page)
        await signOut(page)
      },
      { expect: [{ status: 417, path: CHANGE_PATH }] },
    )

    await step('the changed password signs in', async () => {
      if (!changed) throw new Error('the password was not changed in the earlier step')
      await signInThroughForm(page, BASE, invitee, passwords.changed)
      await signOut(page)
    })

    await step(
      'the used reset link shows the backend’s refusal',
      async () => {
        if (!resetLink) throw new Error('no reset link from the earlier step')
        await page.goto(onBase(resetLink, BASE), { waitUntil: 'domcontentloaded' })
        await choosePassword(page, newPassword())
        await waitForText(page, KEY_USED)
        await waitForText(page, 'Request a new link')
        await shotAs(page, 'update-password-used-key', 'invitee')
      },
      { expect: [{ status: 410, path: UPDATE_PATH }] },
    )
  } finally {
    await step('clean up: the invitee, the invitation and the mail source', async () => {
      const problems = []
      try {
        await leaveSignedOut(page, BASE)
      } catch (error) {
        problems.push(`signing out: ${error.message}`)
      }
      const inviteeProblems = await removeInvitee(BASE, admin.access, invitee)
      problems.push(...inviteeProblems)
      // Left registered when it failed, so the end of the run removes it (`cleanup.mjs`).
      if (!inviteeProblems.length) forgetInvitee()
      try {
        await mail.stop()
      } catch (error) {
        problems.push(error.message)
      }
      await api(BASE, admin.access, 'POST', '/api/v1/auth/logout/', { refresh: admin.refresh }).catch(
        () => {},
      )
      if (problems.length) throw new Error(problems.join('; '))
    })
  }
}

// ---------------------------------------------------------------------------------------------

export async function run(ctx) {
  const { page, BASE, step, shot, user } = ctx

  if (!throwawayDone) {
    throwawayDone = true
    await throwawayFlows(ctx)
  }

  // The harness's own sign-in, as the run's user (it fails the run if the password is missing).
  if (!(await ctx.signIn())) return

  await step(
    'change password with the current password as the new one is refused, nothing changed',
    async () => {
      await fillChangePassword(page, BASE, { current: user.password, next: user.password })
      await waitForText(page, 'New password cannot be the same as current password')
      await submitChange(page, SAME_AS_CURRENT)
      await shot(page, 'change-password-same')
    },
    { expect: [{ status: 417, path: CHANGE_PATH }] },
  )
}
