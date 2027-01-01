/**
 * The browser pass: `npm run verify`.
 *
 * **This project's recurring failure is green tests over code nobody ran.** Phase 8's
 * end-to-end walk drove real HTTP against a real database, passed 26 of 26 steps, and
 * still shipped two bugs — because it never ran a browser. So this drives a real browser
 * engine: real DOM, real fetches, real React, against the real Django API. It found the
 * stale-route-guard bug on its first run, which every typecheck had passed.
 *
 * Needs both servers up, backend_v2 on 8001 and the dev server on 5174:
 *
 *   Linux     cd backend_v2 && .venv/bin/python manage.py runserver 127.0.0.1:8001
 *   Windows   cd backend_v2 && .venv\Scripts\python.exe manage.py runserver 127.0.0.1:8001
 *   both      cd frontend-react && npm run dev
 *
 * Usage: `npm run verify -- [--only <group>] [--user <key> | --all-users] [--shots <dir>]
 * [--include-pending] [--mail-log <path>]` (`--help` for the list). Each area's steps are a group under
 * `verify/groups/`; a group marked `pending: 'unit-N'` still calls the old backend's
 * addresses, so a run skips it and lists it as skipped until that unit migrates the area.
 *
 * Environment:
 *   BASE                       the dev server (default http://127.0.0.1:5174)
 *   CRM_VERIFY_USER            the user key when no --user is given (default administrator)
 *   CRM_VERIFY_MAIL_LOG        files backend_v2's emails are printed into, comma-separated
 *                              (the `passwords` group; `--mail-log` wins over it). Without
 *                              either, that group catches the emails itself (DEVIATIONS 9)
 *   CRM_ENV_FILE               where the passwords are (default ../backend_v2/.env); the
 *                              process environment wins over the file. Never printed.
 *   PUPPETEER_EXECUTABLE_PATH  the browser to launch, or CHROME_PATH; puppeteer's own
 *                              download when neither is set
 *
 * A run starts by removing what an earlier run that stopped early left behind, and Ctrl-C or
 * SIGTERM runs each group's clean-up before stopping (`verify/cleanup.mjs`).
 *
 * Screenshots are `<screen>--<user-key>.png` in `--shots` (default `scratch/shots/`, which
 * is ignored); a failed step saves `<group>-FAILED-<n>--<user-key>.png` there and prints its
 * name. Exits non-zero if any step fails, the console logs an error, an API request
 * fails that no step declared it expects, or no step ran at all.
 */
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  USAGE,
  VERIFY_USERS,
  credentialsFor,
  parseArgs,
  parseEnvFile,
  selectGroups,
} from './verify/config.mjs'
import { createSession, launchBrowser, report } from './verify/harness.mjs'
import {
  isStopping,
  markStopping,
  pendingCleanups,
  removeMailLogs,
  runCleanups,
  sweepLeftovers,
  sweepLeftoversSync,
} from './verify/cleanup.mjs'
import * as setup from './verify/groups/setup.mjs'
import * as auth from './verify/groups/auth.mjs'
import * as passwords from './verify/groups/passwords.mjs'
import * as listsLeads from './verify/groups/lists-leads.mjs'
import * as listsPages from './verify/groups/lists-pages.mjs'
import * as listsViews from './verify/groups/lists-views.mjs'
import * as listsKanban from './verify/groups/lists-kanban.mjs'
import * as listsBulk from './verify/groups/lists-bulk.mjs'
import * as permissionsLists from './verify/groups/permissions-lists.mjs'
import * as permissionsRecords from './verify/groups/permissions-records.mjs'
import * as permissionsActivities from './verify/groups/permissions-activities.mjs'
import * as permissionsSettings from './verify/groups/permissions-settings.mjs'
import * as recordsLead from './verify/groups/records-lead.mjs'
import * as recordsDeal from './verify/groups/records-deal.mjs'
import * as recordsContactOrg from './verify/groups/records-contact-org.mjs'
import * as recordsProducts from './verify/groups/records-products.mjs'
import * as realtimeEvents from './verify/groups/realtime-events.mjs'
import * as realtimeCallPanel from './verify/groups/realtime-call-panel.mjs'
import * as realtimeCalling from './verify/groups/realtime-calling.mjs'
import * as activitiesEmails from './verify/groups/activities-emails.mjs'
import * as activitiesWork from './verify/groups/activities-work.mjs'
import * as activitiesAttachments from './verify/groups/activities-attachments.mjs'
import * as activitiesWhatsapp from './verify/groups/activities-whatsapp.mjs'
import * as pagesWork from './verify/groups/pages-work.mjs'
import * as pagesNotifications from './verify/groups/pages-notifications.mjs'
import * as pagesDashboard from './verify/groups/pages-dashboard.mjs'
import * as pagesWelcomeErrors from './verify/groups/pages-welcome-errors.mjs'
import * as dates from './verify/groups/dates.mjs'
import * as shell from './verify/groups/shell.mjs'
import * as settingsShell from './verify/groups/settings-shell.mjs'
import * as settingsAccount from './verify/groups/settings-account.mjs'
import * as settingsPeople from './verify/groups/settings-people.mjs'
import * as settingsEmailTelephony from './verify/groups/settings-email-telephony.mjs'
import * as settingsRules from './verify/groups/settings-rules.mjs'
import * as reviewFixes from './verify/groups/review-fixes.mjs'
import * as reviewFixes2 from './verify/groups/review-fixes-2.mjs'
import * as reviewFixes3 from './verify/groups/review-fixes-3.mjs'
import * as reviewFixes4 from './verify/groups/review-fixes-4.mjs'
import * as followups1 from './verify/groups/followups-1.mjs'
import * as signOut from './verify/groups/sign-out.mjs'

// The order a run follows.
const GROUPS = [setup, auth, passwords, listsLeads, listsPages, listsViews, listsKanban, listsBulk, permissionsLists, permissionsRecords, permissionsActivities, recordsLead, recordsDeal, recordsContactOrg, recordsProducts, activitiesEmails, activitiesWork, activitiesAttachments, activitiesWhatsapp, pagesWork, pagesNotifications, pagesDashboard, pagesWelcomeErrors, realtimeEvents, realtimeCallPanel, realtimeCalling, dates, shell, settingsShell, settingsAccount, settingsPeople, settingsEmailTelephony, settingsRules, permissionsSettings, reviewFixes, reviewFixes2, reviewFixes3, reviewFixes4, followups1, signOut]

let options
let selection
try {
  options = parseArgs(process.argv.slice(2), process.env)
  if (options.help) {
    console.log(`${USAGE}\n\ngroups: ${GROUPS.map((g) => g.name).join(', ')}`)
    process.exit(0)
  }
  selection = selectGroups(GROUPS, options.only, options.includePending)
} catch (error) {
  console.error(`${error.message}\n\n${USAGE}`)
  process.exit(2)
}
const { run, skipped } = selection

const BASE = process.env.BASE ?? 'http://127.0.0.1:5174'
const here = path.dirname(fileURLToPath(import.meta.url))
const envFile = process.env.CRM_ENV_FILE ?? path.resolve(here, '../../backend_v2/.env')
const needsPasswords = run.some(
  (group) => group.signedIn || group.signsIn || group.name === 'auth' || group.name === 'passwords',
)

/** The user's credentials, read only when a selected group signs in. Never printed. */
function loadUser(key) {
  const { username } = VERIFY_USERS[key]
  if (!needsPasswords) return { key, username }
  const values = {
    ...(existsSync(envFile) ? parseEnvFile(readFileSync(envFile, 'utf8')) : {}),
    ...process.env,
  }
  try {
    return credentialsFor(key, values)
  } catch (error) {
    return { key, username, passwordError: error.message }
  }
}

// Leftovers of an earlier run that stopped early (`verify/cleanup.mjs`): the throwaway
// accounts and invitations, the temporary outgoing Email Account, the mail logs. Through the
// API as Administrator, whose password is read for this alone and never printed.
{
  const values = {
    ...(existsSync(envFile) ? parseEnvFile(readFileSync(envFile, 'utf8')) : {}),
    ...process.env,
  }
  let admin = null
  try {
    admin = credentialsFor('administrator', values)
  } catch {
    // No password: only the files can be swept.
  }
  try {
    const removed = admin ? await sweepLeftovers(BASE, admin) : removeMailLogs()
    if (!admin) console.log('leftovers: no Administrator password, so only the mail logs were swept')
    if (removed.length) console.log(`leftovers of an earlier run removed: ${removed.join(', ')}`)
  } catch (error) {
    console.log(`leftovers: the sweep failed — ${error.message}`)
  }
}

let browser = null
/**
 * Ctrl-C or a kill: every group's registered clean-up runs before the process ends. A second
 * signal stops at once; what is then still registered is swept on `exit`.
 */
async function stop(signal) {
  const code = signal === 'SIGINT' ? 130 : 143
  if (isStopping()) process.exit(code)
  markStopping()
  console.log(`\n${signal}: cleaning up before stopping (send it again to stop at once)`)
  await runCleanups()
  await browser?.close().catch(() => {})
  process.exit(code)
}
process.on('SIGINT', () => void stop('SIGINT'))
process.on('SIGTERM', () => void stop('SIGTERM'))
// Nothing asynchronous runs here, so what is left goes through backend_v2's shell.
process.on('exit', () => {
  const left = pendingCleanups()
  if (!left.length) return
  console.log(`exiting with clean-ups left (${left.join('; ')}): sweeping through backend_v2's shell`)
  try {
    sweepLeftoversSync()
  } catch (error) {
    console.log(`  the sweep failed — ${error.message}`)
  }
})

browser = await launchBrowser()
const sessions = []
let cleanupFailures = []
try {
  for (const key of options.users) {
    const user = loadUser(key)
    console.log(`\n=== ${key} (${user.username})`)
    const session = await createSession({
      browser,
      base: BASE,
      user,
      shotsDir: options.shots,
      userFor: loadUser,
      mailLogs: options.mailLogs,
    })
    sessions.push(session)
    for (const group of run) {
      console.log(`[${group.name}]`)
      session.group = group.name
      if (group.signedIn && !session.signedIn && !(await session.signIn())) {
        console.log('  not run: signing in failed')
        continue
      }
      await group.run(session)
    }
    await session.close()
  }
} catch (error) {
  // Stopping on a signal closes the browser under the steps; `stop` ends the process.
  if (!isStopping()) throw error
} finally {
  if (!isStopping()) {
    await browser.close()
    // A group's own last step runs its clean-ups; what one could not undo is still registered
    // and is tried once more here, so a normal end leaves nothing for the `exit` sweep.
    const left = pendingCleanups()
    if (left.length) {
      console.log(`\nclean-ups still registered (${left.join('; ')}): running them`)
      cleanupFailures = await runCleanups()
    }
  }
}

// `stop` exits once the clean-ups are done; the report would race it.
if (isStopping()) await new Promise(() => {})

const passed = report(sessions, skipped)
if (cleanupFailures.length) console.log(`\nleft changed after the run: ${cleanupFailures.join('; ')}`)
process.exit(passed && !cleanupFailures.length ? 0 : 1)
