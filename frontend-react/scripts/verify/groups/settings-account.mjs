/**
 * Your own account and System Settings, per user (`react/settings-2`): `ProfileSettings.vue`,
 * `UserEmailSettings.vue`, `PreferencesSettings.vue`, `DefaultsSettings.vue`.
 *
 * Every user: Profile shows their name and email; the full name is edited as one line and
 * saved split into first and last name as Vue splits it (Esc first, which saves nothing);
 * Emails & Signature saves a signature with bold text exactly as typed, reloads it unchanged,
 * and a second save does not wrap or nest it; the composer on a lead of theirs offers it; the
 * Profile pages never read `users/signature/`. Add Email: Administrator adds and removes a
 * send-from row (a `ZZ verify Settings account …` Email Account made for it through a route
 * that reaches no mail server, `account-data.mjs`); the others see the empty picker, which
 * is what the backend lists them. The Password row opens the dialog (closed: the `passwords`
 * group changes a password). Preferences: a new time zone is saved with Vue's toast and the
 * page reloads. Defaults: Administrator changes Float Precision and puts it back; the others
 * have no Defaults item, a typed `/settings/defaults` sends them to Profile without reading
 * System Settings, and the backend refuses them System Settings.
 *
 * Before anything changes, the user's own row (names, photo, signature, language, time zone,
 * send-from rows) and System Settings are snapshotted as Administrator and a clean-up that
 * puts them back is registered; the last step runs it and checks both are as they were.
 * No password or key is typed, printed or shown.
 */
import { addCleanup, runOwnCleanups } from '../cleanup.mjs'
import { apiSession } from '../leads-data.mjs'
import {
  ACCOUNT_PREFIX,
  removeTestAccounts,
  restoreSystemSettings,
  restoreUser,
  snapshotSystemSettings,
  snapshotUser,
  systemSettingsDifferences,
  userDifferences,
} from '../account-data.mjs'

export const name = 'settings-account'
export const signedIn = true

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const ROLE = { administrator: 'System Manager', 'sales-manager': 'Sales Manager', 'sales-user': 'Sales User' }
const SIGNATURE_ROUTE = '/api/v1/users/signature/'

export async function run(ctx) {
  const { page, BASE, step, shot, user, userFor } = ctx
  const isAdmin = ROLE[user.key] === 'System Manager'
  const tag = `ZZ verify Account ${user.key}`
  const me = userFor(user.key).username
  const accountName = `${ACCOUNT_PREFIX} ${user.key}`
  const accountEmail = `zz-verify-settings-${user.key}@example.com`
  const forgets = []
  let admin = null
  let mine = null
  let userSnapshot = null
  let systemSnapshot = null
  let lead = null

  // Every request the page makes to the composer's signature route, and to System Settings.
  const seen = { signature: 0, systemSettings: 0 }
  page.on('request', (request) => {
    const url = request.url()
    if (url.includes(SIGNATURE_ROUTE)) seen.signature++
    if (url.includes('/api/v1/system-settings/')) seen.systemSettings++
  })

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
  const clickButton = async (text, scope = 'body') => {
    const clicked = await page.evaluate(
      (label, sel) => {
        const button = [...document.querySelector(sel).querySelectorAll('button, a')].find(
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
    page.evaluate((label) => [...document.querySelectorAll('button')].some((b) => b.innerText.trim() === label), text)
  const hasBadge = () => page.evaluate(() => document.body.innerText.includes('Not Saved'))
  const stored = () => admin.request('GET', `/api/v1/users/${encodeURIComponent(me)}/`)
  /** Wait until the user's stored row answers `check`, read as Administrator. */
  const waitForStored = async (check, what) => {
    for (let i = 0; i < 30; i++) {
      if (check(await stored())) return
      await sleep(300)
    }
    throw new Error(`the stored row never showed ${what}`)
  }
  const open = async (to, testId) => {
    await page.goto(`${BASE}${to}`, { waitUntil: 'domcontentloaded' })
    await waitForPath(to)
    await page.waitForSelector(`[data-testid="${testId}"]`, { timeout: 15000 })
    await sleep(300)
  }
  const selectAll = async () => {
    await page.keyboard.down('Control')
    await page.keyboard.press('a')
    await page.keyboard.up('Control')
  }
  const bold = async () => {
    await page.keyboard.down('Control')
    await page.keyboard.press('b')
    await page.keyboard.up('Control')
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
  const fullName = (doc) => [doc.first_name, doc.last_name].filter(Boolean).join(' ')

  await step('set up: snapshot the user\'s own row and System Settings as Administrator, clean-up registered (API)', async () => {
    admin = await apiSession(BASE, userFor('administrator'))
    mine = await apiSession(BASE, userFor(user.key))
    userSnapshot = await snapshotUser(admin, me)
    systemSnapshot = await snapshotSystemSettings(admin)
    forgets.push(
      addCleanup(`${me}'s own row and System Settings put back from the snapshot; the test account and lead removed`, async () => {
        const session = await apiSession(BASE, userFor('administrator'))
        try {
          // As `removeTestLeads`: with what links to it (an assignment's notification).
          if (lead) await session.request('POST', '/api/v1/leads/bulk-delete/', { items: [lead], delete_linked: true })
          await removeTestAccounts(session)
          await restoreUser(session, me, userSnapshot)
          await restoreSystemSettings(session, systemSnapshot)
        } finally {
          await session.close()
        }
      }),
    )
    if (isAdmin) {
      await admin.request('POST', '/api/v1/email-accounts/', {
        email_account_name: accountName,
        email_id: accountEmail,
        enable_outgoing: 1,
      })
    }
  })

  try {
    // -------------------------------------------------------------- Profile
    await step('Profile shows the user\'s name and email, and the two account rows', async () => {
      seen.signature = 0
      await open('/settings/profile', 'profile-name')
      const doc = await stored()
      const name = await page.$eval('[data-testid="profile-name"]', (el) => el.innerText.trim())
      if (name !== fullName(doc)) throw new Error(`the name reads "${name}", not "${fullName(doc)}"`)
      const email = await page.$eval('[data-testid="profile-email"]', (el) => el.innerText.trim())
      if (email !== doc.email) throw new Error(`the email reads "${email}"`)
      const account = await page.$eval('[data-testid="profile-account"]', (el) => el.innerText)
      for (const part of ['Account Info & Security', 'Emails & Signature', 'Configure', 'Password', 'Change Password']) {
        if (!account.includes(part)) throw new Error(`the account section has no "${part}"`)
      }
      await shot(page, 'settings-profile')
      await narrowShot('settings-profile')
    })

    await step('Profile: Esc leaves the name as it was and saves nothing', async () => {
      const before = await stored()
      await page.click('[data-testid="profile-name-edit"]')
      await page.waitForSelector('[data-testid="profile-name-input"]', { timeout: 5000 })
      await page.type('[data-testid="profile-name-input"]', ' Esc')
      await page.keyboard.press('Escape')
      await page.waitForSelector('[data-testid="profile-name"]', { timeout: 5000 })
      const name = await page.$eval('[data-testid="profile-name"]', (el) => el.innerText.trim())
      if (name !== fullName(before)) throw new Error(`after Esc the name reads "${name}"`)
      await sleep(500)
      const after = await stored()
      if (after.first_name !== before.first_name || after.last_name !== before.last_name) throw new Error('Esc saved the name')
    })

    await step('Profile: the full name saved as one line is split into first and last name as Vue splits it (API)', async () => {
      await page.click('[data-testid="profile-name-edit"]')
      await page.waitForSelector('[data-testid="profile-name-input"]', { timeout: 5000 })
      await page.focus('[data-testid="profile-name-input"]')
      await selectAll()
      await page.type('[data-testid="profile-name-input"]', 'ZZ Verify Name')
      await shot(page, 'settings-profile-name-edit')
      await page.keyboard.press('Enter')
      await waitForToast('Profile updated successfully')
      await waitForStored((doc) => doc.first_name === 'ZZ' && doc.last_name === 'Verify Name', 'first name ZZ, last name Verify Name')
      await page.waitForFunction(
        () => document.querySelector('[data-testid="profile-name"]')?.innerText.trim() === 'ZZ Verify Name',
        { timeout: 5000 },
      )
      // The sidebar's user menu draws the directory's `full_name`, which is what the backend
      // stored for it.
      const doc = await stored()
      await page.waitForFunction(
        (want) => document.querySelector('button[aria-label="User menu"]')?.innerText.includes(want),
        { timeout: 10000 },
        doc.full_name,
      )
      console.log(`        stored: first "${doc.first_name}", last "${doc.last_name}", full_name "${doc.full_name}"`)
      await dismissToasts()

      await page.click('[data-testid="profile-name-edit"]')
      await page.waitForSelector('[data-testid="profile-name-input"]', { timeout: 5000 })
      await page.focus('[data-testid="profile-name-input"]')
      await selectAll()
      await page.type('[data-testid="profile-name-input"]', fullName(userSnapshot))
      await page.click('button[aria-label="Save name"]')
      await waitForToast('Profile updated successfully')
      await waitForStored(
        (d) => fullName(d) === fullName(userSnapshot),
        `the name ${fullName(userSnapshot)} again`,
      )
      await dismissToasts()
    })

    await step('Profile: the Password row opens the change-password dialog (closed unused)', async () => {
      await clickButton('Change Password', '[data-testid="profile-account"]')
      await page.waitForSelector('[role="dialog"] input[name="current-password"]', { visible: true, timeout: 5000 })
      const inputs = await page.$$eval('[role="dialog"] input[type="password"]', (els) => els.length)
      if (inputs !== 3) throw new Error(`the dialog has ${inputs} password fields`)
      await page.keyboard.press('Escape')
      await page.waitForFunction(() => !document.querySelector('[role="dialog"]'), { timeout: 5000 })
    })

    // -------------------------------------------------------------- Emails & Signature
    const signatureText = `${tag} sig `
    const savedSignature = `<p>${signatureText}<strong>bold</strong></p>`
    await step('Emails & Signature: a signature with bold text is saved exactly as typed (API)', async () => {
      await clickButton('Configure', '[data-testid="profile-account"]')
      await waitForPath('/settings/profile/email')
      await page.waitForSelector('[data-testid="email-signature"] .ProseMirror', { timeout: 15000 })
      if (await hasBadge()) throw new Error('"Not Saved" before any change')
      await page.click('[data-testid="email-signature"] .ProseMirror')
      await selectAll()
      await page.keyboard.press('Backspace')
      await page.keyboard.type(signatureText)
      await bold()
      await page.keyboard.type('bold')
      await bold()
      await page.waitForFunction(() => document.body.innerText.includes('Not Saved'), { timeout: 5000 })
      await clickButton('Update')
      await waitForToast('Email settings updated successfully')
      await waitForStored((doc) => doc.email_signature === savedSignature, 'the signature as typed')
      if (await hasButton('Update')) throw new Error('Update is still offered after the save')
      await dismissToasts()
    })

    await step('Emails & Signature: reloaded, the editor shows it unchanged; a second save does not wrap or nest it (API)', async () => {
      await page.reload({ waitUntil: 'domcontentloaded' })
      await page.waitForSelector('[data-testid="email-signature"] .ProseMirror strong', { timeout: 15000 })
      const html = await page.$eval('[data-testid="email-signature"] .ProseMirror', (el) => el.innerHTML)
      if (html !== savedSignature) throw new Error(`the editor holds ${JSON.stringify(html)}`)
      if ((await hasBadge()) || (await hasButton('Update'))) throw new Error('the page is dirty after a reload')
      await shot(page, 'settings-email-signature')

      await page.click('[data-testid="email-signature"] .ProseMirror')
      await page.keyboard.press('End')
      await page.keyboard.type('!')
      await clickButton('Update')
      await waitForToast('Email settings updated successfully')
      await waitForStored((doc) => doc.email_signature !== savedSignature, 'the second save')
      const second = (await stored()).email_signature
      const paragraphs = second.split('<p').length - 1
      if (!second.startsWith(`<p>${signatureText}<strong>bold`) || paragraphs !== 1 || second.includes('signature"') || second.startsWith('<br')) {
        throw new Error(`the second save stored ${JSON.stringify(second)}`)
      }
      console.log(`        stored ${JSON.stringify(second)}`)
      await dismissToasts()
    })

    if (isAdmin) {
      await step('Emails & Signature: Administrator adds a send-from row and removes it, each saved by Update (API)', async () => {
        await page.click('[data-testid="add-email"]')
        await page.waitForSelector(`[data-field-picker] [data-value="${accountName}"]`, { timeout: 10000 })
        const label = await page.$eval(`[data-field-picker] [data-value="${accountName}"]`, (el) => el.innerText)
        if (!label.includes(accountEmail)) throw new Error(`the option reads "${label}"`)
        await page.click(`[data-field-picker] [data-value="${accountName}"]`)
        await page.waitForSelector(`[data-user-email="${accountEmail}"]`, { timeout: 5000 })
        if (!(await hasBadge())) throw new Error('no "Not Saved" after adding a row')
        await clickButton('Update')
        await waitForToast('Email settings updated successfully')
        await waitForStored(
          (doc) => doc.user_emails?.some((row) => row.email_account === accountName && row.email_id === accountEmail),
          'the new row',
        )
        await dismissToasts()
        await page.click(`[data-user-email="${accountEmail}"] button[aria-label="Remove"]`)
        await page.waitForFunction((e) => !document.querySelector(`[data-user-email="${e}"]`), { timeout: 5000 }, accountEmail)
        await clickButton('Update')
        await waitForToast('Email settings updated successfully')
        await waitForStored((doc) => !doc.user_emails?.some((row) => row.email_id === accountEmail), 'the row gone')
        await dismissToasts()
      })
    } else {
      await step('Emails & Signature: the Add Email picker is empty, as the backend lists no account to this user (API)', async () => {
        const listed = await mine.request('GET', '/api/v1/email-accounts/')
        if (!Array.isArray(listed) || listed.length) throw new Error(`the backend lists ${JSON.stringify(listed)}`)
        await page.click('[data-testid="add-email"]')
        await page.waitForSelector('[data-field-picker]', { visible: true, timeout: 5000 })
        await page.waitForFunction(() => document.querySelector('[data-field-picker]').innerText.includes('No results'), { timeout: 10000 })
        const options = await page.$$eval('[data-field-picker] [role="option"]', (els) => els.length)
        if (options) throw new Error(`the picker offers ${options} accounts`)
        await page.keyboard.press('Escape')
      })
    }

    await step('the Profile pages never read the composer\'s users/signature/', async () => {
      if (seen.signature) throw new Error(`${seen.signature} requests to ${SIGNATURE_ROUTE}`)
    })

    await step('the composer on a lead of the user\'s offers the saved signature', async () => {
      const made = await mine.request('POST', '/api/v1/leads/', {
        first_name: `${tag} lead`,
        email: `zz-verify-account-${user.key}@example.com`,
        status: 'New',
        lead_owner: me,
      })
      lead = made.name
      const signature = (await stored()).email_signature
      await page.goto(`${BASE}/leads/${lead}`, { waitUntil: 'domcontentloaded' })
      await page.waitForSelector('[data-tab="emails"]', { timeout: 20000 })
      await page.click('[data-tab="emails"]')
      await page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.innerText.trim() === 'New Email'), { timeout: 15000 })
      await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.innerText.trim() === 'New Email').click())
      await page.waitForSelector('[data-testid="email-box"] .ProseMirror', { visible: true, timeout: 10000 })
      await page.waitForFunction(
        (text) => document.querySelector('[data-testid="email-box"] .ProseMirror')?.innerText.includes(text),
        { timeout: 10000 },
        signatureText.trim(),
      )
      const html = await page.$eval('[data-testid="email-box"] .ProseMirror', (el) => el.innerHTML)
      if (!html.includes('<strong>bold')) throw new Error(`the composer holds ${JSON.stringify(html.slice(0, 200))}`)
      console.log(`        stored ${JSON.stringify(signature)}; the composer shows it`)
    })

    // -------------------------------------------------------------- Preferences
    await step('Preferences: a new time zone is saved with Vue\'s toast and the page reloads (API)', async () => {
      await open('/settings/preferences', 'preferences-settings')
      const target = userSnapshot.time_zone === 'Asia/Kolkata' ? 'Europe/Berlin' : 'Asia/Kolkata'
      if (await hasButton('Save')) throw new Error('Save is offered before any change')
      await page.click('button[aria-label="Timezone"]')
      await page.waitForSelector('[data-field-picker] input', { timeout: 5000 })
      await page.type('[data-field-picker] input', target.split('/')[1])
      await page.waitForSelector(`[data-field-picker] [data-value="${target}"]`, { timeout: 5000 })
      await page.click(`[data-field-picker] [data-value="${target}"]`)
      await page.waitForFunction(() => document.body.innerText.includes('Not Saved'), { timeout: 5000 })
      await shot(page, 'settings-preferences')
      // The toast shows just before the reload: keep what it said across it. The screen calls
      // `toast.success` and then `location.reload()` in the same tick, and sonner (1.7.4) draws a
      // new toast only in a timer after the call, so a fast reload could replace the page before
      // the toast was ever drawn. The reload's page request is held until the toast has been
      // seen (at most five seconds), so the step reads what the user would see.
      const toastSeen = `__zzToastSeen${Date.now()}`
      let release = () => {}
      const seen = new Promise((resolve) => {
        release = resolve
      })
      await page.exposeFunction(toastSeen, () => release())
      await page.evaluate((notify) => {
        sessionStorage.removeItem('zz-verify-toasts')
        new MutationObserver(() => {
          const said = [...document.querySelectorAll('[data-sonner-toast]')].map((t) => t.innerText).join('|')
          if (!said) return
          sessionStorage.setItem('zz-verify-toasts', said)
          window[notify]?.()
        }).observe(document.body, { childList: true, subtree: true, characterData: true })
        window.__zzBeforeReload = true
      }, toastSeen)
      const holdReload = (request) => {
        if (request.isInterceptResolutionHandled()) return
        if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
          void Promise.race([seen, sleep(5000)]).then(() => request.continue().catch(() => {}))
        } else {
          void request.continue().catch(() => {})
        }
      }
      await page.setRequestInterception(true)
      page.on('request', holdReload)
      try {
        await Promise.all([
          page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 20000 }),
          clickButton('Save'),
        ])
      } finally {
        page.off('request', holdReload)
        await page.setRequestInterception(false)
        await page.removeExposedFunction(toastSeen).catch(() => {})
      }
      const reloaded = await page.evaluate(() => window.__zzBeforeReload === undefined)
      if (!reloaded) throw new Error('the page did not reload')
      const toasts = await page.evaluate(() => sessionStorage.getItem('zz-verify-toasts') ?? '')
      if (!toasts.includes('Preferences updated successfully')) throw new Error(`the toast read "${toasts}"`)
      await waitForStored((doc) => doc.time_zone === target, `the time zone ${target}`)
      await page.waitForSelector('[data-testid="preferences-settings"]', { timeout: 15000 })
      const shown = await page.$eval('button[aria-label="Timezone"]', (el) => el.innerText.trim())
      if (shown !== target) throw new Error(`after the reload the time zone reads "${shown}"`)
      await restoreUser(admin, me, userSnapshot)
    })

    // -------------------------------------------------------------- Defaults
    if (isAdmin) {
      await step('Defaults: Float Precision changed by Update with Vue\'s toast, then put back the same way (API)', async () => {
        seen.systemSettings = 0
        await open('/settings/defaults', 'defaults-settings')
        const options = await page.$$eval('[data-testid="setting-time_format"] option', (els) => els.map((o) => o.value))
        if (JSON.stringify(options) !== JSON.stringify(['', 'HH:mm:ss', 'HH:mm'])) throw new Error(`Time Format offers ${JSON.stringify(options)}`)
        const was = systemSnapshot.float_precision
        const target = was === '4' ? '5' : '4'
        const settings = () => admin.request('GET', '/api/v1/system-settings/')
        const waitForSetting = async (want) => {
          for (let i = 0; i < 30; i++) {
            if ((await settings()).float_precision === want) return
            await sleep(300)
          }
          throw new Error(`Float Precision never became "${want}"`)
        }
        if (await hasButton('Update')) throw new Error('Update is offered before any change')
        await page.select('[data-testid="setting-float_precision"] select', target)
        await clickButton('Update')
        await waitForToast('Settings updated successfully')
        await waitForSetting(target)
        await shot(page, 'settings-defaults')
        await dismissToasts()
        await page.select('[data-testid="setting-float_precision"] select', was)
        await clickButton('Update')
        await waitForToast('Settings updated successfully')
        await waitForSetting(was)
        await dismissToasts()
      })
    } else {
      await step('Defaults: no Defaults item; a typed /settings/defaults goes to Profile without reading System Settings; the backend refuses it (API)', async () => {
        seen.systemSettings = 0
        await page.goto(`${BASE}/settings/defaults`, { waitUntil: 'domcontentloaded' })
        await waitForPath('/settings/profile')
        await page.waitForSelector('[data-testid="profile-name"]', { timeout: 15000 })
        await sleep(500)
        const items = await page.$$eval('[data-settings-item]', (els) => els.map((el) => el.dataset.settingsItem))
        if (items.includes('Defaults')) throw new Error('the list shows Defaults')
        if (seen.systemSettings) throw new Error(`${seen.systemSettings} requests to system-settings/`)
        const refusal = await mine.request('GET', '/api/v1/system-settings/').then(
          () => 'answered',
          (error) => error.message,
        )
        const want = 'GET /api/v1/system-settings/ answered 403: No permission for System Settings System Settings'
        if (refusal !== want) throw new Error(`the backend said "${refusal}"`)
        console.log(`        ${refusal}`)
      })
    }
  } finally {
    await step('the user\'s own row and System Settings are as they were; no test account or lead is left (API)', async () => {
      try {
        await runOwnCleanups(forgets)
      } finally {
        await admin?.close()
        await mine?.close()
      }
      const session = await apiSession(BASE, userFor('administrator'))
      try {
        const user_ = await userDifferences(session, me, userSnapshot)
        if (user_.length) throw new Error(`${me}'s row differs in ${user_.join(', ')}`)
        const system = await systemSettingsDifferences(session, systemSnapshot)
        if (system.length) throw new Error(`System Settings differs in ${system.join(', ')}`)
        const accounts = await removeTestAccounts(session)
        if (accounts) throw new Error(`${accounts} test accounts were left`)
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
