/**
 * What a run leaves behind if it stops early, and how it is removed.
 *
 * The `auth` and `passwords` groups make throwaway things: a disabled account
 * (`verify-disabled-…`), an invited account and its invitation (`verify-invitee-…`), a
 * temporary default outgoing Email Account (`Verify mail catcher …`) and a mail log in the temp
 * directory (`verify-mail-….log`); `lists-bulk` a downloads folder there (`verify-downloads-…`). The `lists-leads` group makes leads named `ZZ verify …`
 * (`leads-data.mjs`); the `lists-pages` group makes organizations, contacts, deals, tasks and
 * notes named `ZZ verify …` and call logs numbered `+1555099…` (`pages-data.mjs`); the
 * `lists-views` and `lists-kanban` groups make saved views named `ZZ verify …` (`views-data.mjs`), and `lists-kanban` leads, an organization and deals named so; `activities-emails` emails and email templates named `ZZ verify Mail …` (`mail-data.mjs`) and its own catcher account; `activities-work` a lead, deal, tasks and notes named `ZZ verify Work …` and call logs numbered `+15550995…` to `+15550997…`; `activities-attachments` a lead and deal named `ZZ verify Att …`, files named `zz-verify-att-…` (`attachments-data.mjs`), a seed user's profile photo among them, and a temporary folder; `activities-whatsapp` a lead, an organization and a deal named `ZZ verify WA …`, files named `zz-verify-wa-…` and WhatsApp messages to or from `+15550998…` (`whatsapp-data.mjs`); `pages-work` a lead, tasks and notes named `ZZ verify Pages …`, call logs numbered `+15550994…` and a lead made from one of them, whose mobile number is the call's; `pages-notifications` a lead named `ZZ verify Notif …` with a comment and a task on it, and a notification naming a lead of that name that does not exist (it also marks the signed-in user's notifications read, and sets them unread again in its clean-up); `pages-dashboard` leads named `ZZ verify Dash …` and deals on the organization `ZZ verify Dash Org` (`dashboard-data.mjs`), and it changes the stored dashboard layout, which its clean-up puts back from a snapshot (a run that stops on a signal runs that clean-up; the start-of-run sweep does not know the snapshot). `settings-shell` uploads a logo named `zz-verify-set-…` (`settings-data.mjs`) and changes FCRM Settings, which its clean-up puts back exactly from a snapshot (as the dashboard's: a signal runs it, the sweep does not know it). `settings-account` makes an Email Account named `ZZ verify Settings account …` (`account-data.mjs`) and a lead named `ZZ verify …`, and changes the signed-in user's own row and System Settings, which its clean-up puts back exactly from a snapshot (as the dashboard's: a signal runs it, the sweep does not know it). `settings-people` makes accounts named `verify-people-…` (`people-data.mjs`), places them in the sales hierarchy and invites `verify-invitee-…` addresses, and turns the sales hierarchy switch on and off, which its clean-up puts back exactly from a snapshot (as the dashboard's: a signal runs it, the sweep does not know it; the sweep removes the accounts and their nodes). `settings-email-telephony` makes email templates named `ZZ verify template …` (`email-telephony-data.mjs`), an Email Account named `ZZ verify Settings account et …` and a lead named `ZZ verify …`, and changes the Twilio and Exotel settings and the signed-in user's telephony agent row, which its clean-up puts back exactly from a snapshot (as the dashboard's: a signal runs it, the sweep does not know it). `settings-rules` makes an assignment rule named `ZZ verify rule …`, SLA policies named `ZZ verify sla …` and a holiday list named `ZZ verify holidays …` (`rules-data.mjs`), all disabled and never default. `realtime-events` makes leads named `ZZ verify RT …`, comments and a file (`zz-verify-att-realtime-…`) on them, and notifications that go with the leads. `realtime-call-panel` makes a contact named `ZZ verify CP …`, call logs from `+1555099…` (ids `ZZverify-CP-…`), a task titled `ZZ verify CP …` and a note whose text starts so (titled "Call Note", as the panel saves it); it removes its own leftovers when it starts. `realtime-calling` makes leads and contacts named `ZZ verify Calling …`, the organization `ZZ verify Calling Org <user>` and deals on it, the leads' and contacts' mobile numbers starting `+1555098`; it removes its own leftovers when it starts. `permissions-lists` makes a saved view, a lead, an organization, a deal and contacts named `ZZ verify permissions …`, and once per run an account holding System Manager alone (`verify-people-perm-…`, `people-data.mjs`) and a view of its own. `permissions-records` makes an organization, a product, contacts, a deal and leads named `ZZ verify permissions rec …` (the sweep removes all but the product, which the group's own clean-up removes, on a signal too). `permissions-activities` makes leads named `ZZ verify permissions act …` and a file `zz-verify-att-permact-…` on one, and publishes `exotel_call` events with ids `ZZverify-PA-…` that make no record. `permissions-settings` makes an email template `ZZ verify template permissions set …`, an assignment rule `ZZ verify rule permissions set …` (disabled) and accounts `verify-people-pset…` (`people-data.mjs`). `pages-welcome-errors` makes leads and tasks named `ZZ verify Welcome …`, an account with no CRM role (`verify-disabled-norole-…`), and changes the signed-in user's stored onboarding checklist, which its clean-up puts back exactly from a snapshot (as the dashboard's: a signal runs it, the sweep does not know it). `dates` makes tasks, an organization and deals named `ZZ verify dates …`, and changes the system's Date Format and Time Format and the signed-in user's Time Zone, which its clean-up puts back exactly from a snapshot (as the dashboard's: a signal runs it, the sweep does not know it). Each group removes its own in a `finally`; that does not run
 * when the run is interrupted, and a leftover default outgoing account goes on taking the
 * instance's system mail. So:
 *
 * - each group registers its clean-up here while the thing exists (`addCleanup`), and
 *   unregisters it once removed;
 * - a group's last step runs its own clean-ups (`runOwnCleanups`); a run that ends normally,
 *   and SIGINT and SIGTERM, run every clean-up still registered (`runCleanups`); on `exit`, whatever is still registered is removed synchronously through
 *   backend_v2's shell (`sweepLeftoversSync`), since nothing asynchronous runs then;
 * - every run starts by removing leftovers of all these kinds, through the API as
 *   Administrator (`sweepLeftovers`).
 */
import { readdirSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { backendShell } from './backend-shell.mjs'
import { LEAD_PREFIX, removeTestLeads } from './leads-data.mjs'
import { CALL_PREFIX, removeCallLeads, removeTestRecords } from './pages-data.mjs'
import { VIEW_PREFIX, removeTestViews } from './views-data.mjs'
import { MAIL_PREFIX, MAIL_SWEEP_SHELL, removeTestMail } from './mail-data.mjs'
import { FILE_PREFIX, FILES_SWEEP_SHELL, removeTestFiles } from './attachments-data.mjs'
import { WA_FILE_PREFIX, WA_NUMBER_PREFIX, WHATSAPP_SWEEP_SHELL, removeTestMessages } from './whatsapp-data.mjs'
import { SETTINGS_FILE_PREFIX, SETTINGS_FILES_SWEEP_SHELL } from './settings-data.mjs'
import { ACCOUNT_PREFIX, ACCOUNTS_SWEEP_SHELL } from './account-data.mjs'
import { PEOPLE_PREFIX, PEOPLE_SWEEP_SHELL, removePeople } from './people-data.mjs'
import { TEMPLATE_PREFIX, TEMPLATES_SWEEP_SHELL, removeTestTemplates } from './email-telephony-data.mjs'
import { HOLIDAYS_PREFIX, RULE_PREFIX, RULES_SWEEP_SHELL, SLA_PREFIX, removeTestRules } from './rules-data.mjs'

export const PREFIX = {
  disabledUser: 'verify-disabled-',
  invitee: 'verify-invitee-',
  catcherAccount: 'Verify mail catcher',
  mailLog: 'verify-mail-',
  downloads: 'verify-downloads-',
  lead: LEAD_PREFIX,
  callLog: CALL_PREFIX,
  view: VIEW_PREFIX,
  mail: MAIL_PREFIX,
  file: FILE_PREFIX,
  whatsappFile: WA_FILE_PREFIX,
  whatsappNumber: WA_NUMBER_PREFIX,
  settingsFile: SETTINGS_FILE_PREFIX,
  settingsAccount: ACCOUNT_PREFIX,
  people: PEOPLE_PREFIX,
  template: TEMPLATE_PREFIX,
  rule: RULE_PREFIX,
  sla: SLA_PREFIX,
  holidays: HOLIDAYS_PREFIX,
}

// ---------------------------------------------------------------------------------------------
// The registry

const tasks = new Map()
let stopping = false

/** Whether the run is stopping on a signal: no new step starts (`harness.mjs`, `step`). */
export const isStopping = () => stopping
export function markStopping() {
  stopping = true
}

/**
 * Register a clean-up; answers the function that unregisters it, which `runOwnCleanups` also
 * takes to run the clean-up itself.
 */
export function addCleanup(label, run) {
  const id = Symbol(label)
  tasks.set(id, { label, run })
  const forget = () => tasks.delete(id)
  forget.id = id
  return forget
}

/**
 * A group's own clean-ups at the end of its run (`forgets`, as `addCleanup` answered them),
 * newest first, each in its own try: one that throws does not stop the next. Each that succeeds
 * is unregistered; each that fails stays registered, so the run's end tries it again (see
 * `verify-browser.mjs`). Throws naming what was left changed, so the step fails.
 */
export async function runOwnCleanups(forgets) {
  const failures = []
  for (const forget of [...forgets].reverse()) {
    const task = tasks.get(forget.id)
    if (!task) continue
    try {
      await task.run()
      forget()
    } catch (error) {
      failures.push(`${task.label} (${error.message})`)
    }
  }
  if (failures.length) throw new Error(`left changed: ${failures.join('; ')}`)
}

export const pendingCleanups = () => [...tasks.values()].map((task) => task.label)

/** Run every registered clean-up, newest first, each once. Answers the failures. */
export async function runCleanups(log = console.log) {
  const failures = []
  for (const [id, task] of [...tasks].reverse()) {
    tasks.delete(id)
    try {
      await task.run()
      log(`  cleaned up: ${task.label}`)
    } catch (error) {
      failures.push(`${task.label}: ${error.message}`)
      log(`  clean-up failed: ${task.label} — ${error.message}`)
    }
  }
  return failures
}

// ---------------------------------------------------------------------------------------------
// The sweeps

/** The mail logs a catcher wrote, the folders `lists-bulk` downloads into and the files `activities-attachments` and `activities-whatsapp` upload from, in the temp directory. */
export function removeMailLogs() {
  const dir = os.tmpdir()
  const removed = []
  for (const file of readdirSync(dir)) {
    const mailLog = file.startsWith(PREFIX.mailLog) && file.endsWith('.log')
    if (mailLog || file.startsWith(PREFIX.downloads) || file.startsWith(PREFIX.file) || file.startsWith(PREFIX.whatsappFile)) {
      rmSync(path.join(dir, file), { recursive: true, force: true })
      removed.push(file)
    }
  }
  return removed
}

async function api(base, token, method, route, body) {
  const response = await fetch(`${base}${route}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const json = await response.json().catch(() => null)
  if (!response.ok) throw new Error(`${method} ${route} answered ${response.status}: ${json?.message ?? ''}`)
  return json?.message
}

const like = (field, prefix) =>
  `filters=${encodeURIComponent(JSON.stringify({ [field]: ['like', `${prefix}%`] }))}` +
  `&fields=${encodeURIComponent('["name"]')}&limit_page_length=0`

/**
 * Every leftover of the kinds above, through the API as Administrator: the catcher accounts
 * first (they take the instance's mail), then the invitations, then the accounts. Answers what
 * it removed.
 */
export async function sweepLeftovers(base, admin) {
  const removed = []
  const login = await fetch(`${base}/api/v1/auth/login/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ usr: admin.username, pwd: admin.password }),
  })
  if (!login.ok) throw new Error(`signing in as Administrator answered ${login.status}`)
  const { access, refresh } = (await login.json()).message
  try {
    for (const row of (await api(base, access, 'GET', `/api/v1/email-accounts/?${like('name', PREFIX.catcherAccount)}`)) ?? []) {
      await api(base, access, 'DELETE', `/api/v1/email-accounts/${encodeURIComponent(row.name)}/`)
      removed.push(`Email Account ${row.name}`)
    }
    for (const row of (await api(base, access, 'GET', `/api/v1/email-accounts/?${like('name', PREFIX.settingsAccount)}`)) ?? []) {
      await api(base, access, 'DELETE', `/api/v1/email-accounts/${encodeURIComponent(row.name)}/`)
      removed.push(`Email Account ${row.name}`)
    }
    for (const row of (await api(base, access, 'GET', `/api/v1/invitations/?${like('email', PREFIX.invitee)}`)) ?? []) {
      await api(base, access, 'DELETE', `/api/v1/invitations/${encodeURIComponent(row.name)}/`)
      removed.push(`invitation ${row.name}`)
    }
    const caller = { request: (method, route, body) => api(base, access, method, route, body) }
    const mail = await removeTestMail(caller)
    for (const [kind, count] of Object.entries(mail)) {
      if (count) removed.push(`${count} ${PREFIX.mail} ${kind}`)
    }
    const messages = await removeTestMessages(caller)
    if (messages) removed.push(`${messages} WhatsApp messages of ${PREFIX.whatsappNumber}…`)
    const leads = await removeTestLeads(caller)
    if (leads) removed.push(`${leads} ${PREFIX.lead} leads`)
    // `pages-notifications` makes one naming a lead that does not exist.
    for (const row of (await api(base, access, 'GET', `/api/v1/notifications/?${like('reference_name', PREFIX.lead)}`)) ?? []) {
      await api(base, access, 'DELETE', `/api/v1/notifications/${encodeURIComponent(row.name)}/`)
      removed.push(`notification ${row.name}`)
    }
    for (const [resource, count] of Object.entries(await removeTestRecords(caller))) {
      if (count) removed.push(`${count} test ${resource}`)
    }
    const callLeads = await removeCallLeads(caller)
    if (callLeads) removed.push(`${callLeads} leads made from a ${PREFIX.callLog}… call`)
    const views = await removeTestViews(caller)
    if (views) removed.push(`${views} ${PREFIX.view} views`)
    const testFiles = await removeTestFiles(caller)
    if (testFiles) removed.push(`${testFiles} ${PREFIX.file} files`)
    const whatsappFiles = await removeTestFiles(caller, PREFIX.whatsappFile)
    if (whatsappFiles) removed.push(`${whatsappFiles} ${PREFIX.whatsappFile} files`)
    const settingsFiles = await removeTestFiles(caller, PREFIX.settingsFile)
    if (settingsFiles) removed.push(`${settingsFiles} ${PREFIX.settingsFile} files`)
    const templates = await removeTestTemplates(caller)
    if (templates) removed.push(`${templates} ${PREFIX.template} email templates`)
    const rules = await removeTestRules(caller)
    if (rules.rules) removed.push(`${rules.rules} ${PREFIX.rule} assignment rules`)
    if (rules.policies) removed.push(`${rules.policies} ${PREFIX.sla} SLA policies`)
    if (rules.holidayLists) removed.push(`${rules.holidayLists} ${PREFIX.holidays} holiday lists`)
    const people = await removePeople(caller)
    if (people) removed.push(`${people} ${PREFIX.people}… accounts and their hierarchy nodes`)
    for (const prefix of [PREFIX.invitee, PREFIX.disabledUser]) {
      for (const row of (await api(base, access, 'GET', `/api/v1/users/?${like('name', prefix)}`)) ?? []) {
        await api(base, access, 'DELETE', `/api/v1/users/${encodeURIComponent(row.name)}/`)
        removed.push(`user ${row.name}`)
      }
    }
  } finally {
    await fetch(`${base}/api/v1/auth/logout/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${access}` },
      body: JSON.stringify({ refresh }),
    }).catch(() => {})
  }
  return [...removed, ...removeMailLogs().map((file) => `temp file ${file}`)]
}

const SWEEP_SHELL = `
from accounts.models import CRMInvitation, User
from configuration.models import EmailAccount
EmailAccount.objects.filter(name__startswith="${PREFIX.catcherAccount}").delete()
CRMInvitation.objects.filter(email__startswith="${PREFIX.invitee}").delete()
User.objects.filter(name__startswith="${PREFIX.invitee}").delete()
User.objects.filter(name__startswith="${PREFIX.disabledUser}").delete()
from activities.models import ToDo
from notifications.models import CRMNotification
from sales.models import CRMLead
leads = list(CRMLead.objects.filter(first_name__startswith="${PREFIX.lead}").values_list("name", flat=True))
CRMNotification.objects.filter(reference_doctype="CRM Lead", reference_name__in=leads).delete()
CRMNotification.objects.filter(reference_name__startswith="${PREFIX.lead}").delete()
ToDo.objects.filter(reference_type="CRM Lead", reference_name__in=leads).delete()
CRMLead.objects.filter(name__in=leads).delete()
from activities.models import CRMCallLog, CRMTask, FCRMNote
from contacts.models import Contact, CRMOrganization
from sales.models import CRMDeal
deals = list(CRMDeal.objects.filter(organization__organization_name__startswith="${PREFIX.lead}").values_list("name", flat=True))
tasks = [str(n) for n in CRMTask.objects.filter(title__startswith="${PREFIX.lead}").values_list("name", flat=True)]
for doctype, names in (("CRM Deal", deals), ("CRM Task", tasks)):
    CRMNotification.objects.filter(reference_doctype=doctype, reference_name__in=names).delete()
    ToDo.objects.filter(reference_type=doctype, reference_name__in=names).delete()
CRMNotification.objects.filter(notification_type_doctype="CRM Task", notification_type_doc__in=tasks).delete()
CRMDeal.objects.filter(name__in=deals).delete()
CRMTask.objects.filter(name__in=tasks).delete()
FCRMNote.objects.filter(title__startswith="${PREFIX.lead}").delete()
FCRMNote.objects.filter(content__contains="${PREFIX.lead} CP").delete()
CRMCallLog.objects.filter(**{"from__startswith": "${PREFIX.callLog}"}).delete()
call_leads = list(CRMLead.objects.filter(mobile_no__startswith="${PREFIX.callLog}").values_list("name", flat=True))
CRMNotification.objects.filter(reference_doctype="CRM Lead", reference_name__in=call_leads).delete()
ToDo.objects.filter(reference_type="CRM Lead", reference_name__in=call_leads).delete()
CRMLead.objects.filter(name__in=call_leads).delete()
Contact.objects.filter(first_name__startswith="${PREFIX.lead}").delete()
CRMOrganization.objects.filter(organization_name__startswith="${PREFIX.lead}").delete()
from configuration.models import CRMViewSettings
CRMViewSettings.objects.filter(label__startswith="${PREFIX.view}").delete()
`

/** The same sweep, synchronously through backend_v2's shell, for the `exit` path. */
export function sweepLeftoversSync() {
  backendShell(MAIL_SWEEP_SHELL)
  backendShell(SWEEP_SHELL)
  backendShell(FILES_SWEEP_SHELL)
  backendShell(WHATSAPP_SWEEP_SHELL)
  backendShell(SETTINGS_FILES_SWEEP_SHELL)
  backendShell(ACCOUNTS_SWEEP_SHELL)
  backendShell(PEOPLE_SWEEP_SHELL)
  backendShell(TEMPLATES_SWEEP_SHELL)
  backendShell(RULES_SWEEP_SHELL)
  removeMailLogs()
}
