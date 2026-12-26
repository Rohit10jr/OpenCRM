/**
 * Where the emails backend_v2 sends during a run can be read: the `passwords` and
 * `settings-people` groups open one, read the newest link in it, and close it.
 *
 * With `--mail-log`, the files named there: backend_v2 prints its emails into them when it
 * sends through Django's console backend (`EMAIL_HOST` set). Without, the script's own catcher
 * (`mail-catcher.mjs`) and a temporary outgoing Email Account pointing at it, made through the
 * API as Administrator: backend_v2 sends system mail through the newest default outgoing
 * account first (`core/mail.py`, `find_outgoing_account`), and with no account at all it sends
 * nothing. No real provider is ever reached.
 */
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import { startMailCatcher } from './mail-catcher.mjs'
import { newestEmailedLink } from './mail.mjs'
import { PREFIX, addCleanup } from './cleanup.mjs'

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

/** `work` with a fresh Administrator session, signed out afterwards. */
async function asAdmin(ctx, work) {
  const admin = ctx.userFor('administrator')
  if (!admin.password) throw new Error(admin.passwordError)
  const session = await api(ctx.BASE, null, 'POST', '/api/v1/auth/login/', { usr: admin.username, pwd: admin.password })
  try {
    return await work(session.access)
  } finally {
    await api(ctx.BASE, session.access, 'POST', '/api/v1/auth/logout/', { refresh: session.refresh }).catch(() => {})
  }
}

const CATCHER_PREFIX = PREFIX.catcherAccount

/** Leftover catcher accounts from an interrupted run, removed before a new one is added. */
async function removeCatcherAccounts(base, token) {
  const filters = encodeURIComponent(JSON.stringify({ name: ['like', `${CATCHER_PREFIX}%`] }))
  const rows = await api(base, token, 'GET', `/api/v1/email-accounts/?filters=${filters}&fields=["name"]`)
  for (const row of rows ?? []) {
    await api(base, token, 'DELETE', `/api/v1/email-accounts/${encodeURIComponent(row.name)}/`)
  }
}

/**
 * Open the mail source, with `admin` an Administrator session (`{ access }`). Answers the logs
 * to read and `stop()` to undo it; a run that stops early undoes it through the clean-up
 * registry.
 */
export async function openMailSource(ctx, admin) {
  if (ctx.mailLogs.length) return { logs: [...ctx.mailLogs], stop: async () => {} }

  const { BASE } = ctx
  await removeCatcherAccounts(BASE, admin.access)
  const logFile = path.join(os.tmpdir(), `${PREFIX.mailLog}${randomBytes(4).toString('hex')}.log`)
  const catcher = await startMailCatcher(logFile)
  const account = `${CATCHER_PREFIX} ${randomBytes(4).toString('hex')}`
  try {
    await api(BASE, admin.access, 'POST', '/api/v1/email-accounts/', {
      email_account_name: account,
      email_id: 'verify-mail-catcher@example.com',
      enable_outgoing: 1,
      default_outgoing: 1,
      smtp_server: '127.0.0.1',
      smtp_port: catcher.port,
      use_tls: 0,
      use_imap: 0,
      no_smtp_authentication: 1,
    })
  } catch (error) {
    await catcher.close()
    rmSync(logFile, { force: true })
    throw error
  }
  console.log(`        the emails go to the script's mail catcher (port ${catcher.port})`)
  const stop = async (token) => {
    await api(BASE, token, 'DELETE', `/api/v1/email-accounts/${encodeURIComponent(account)}/`)
    await catcher.close()
    // It holds the run's (now used) keys; nothing reads it afterwards.
    rmSync(logFile, { force: true })
  }
  // An interrupted run removes it too (`cleanup.mjs`), with a session of its own: the run's may
  // have expired by then.
  const forget = addCleanup('the temporary outgoing Email Account and the mail catcher', () =>
    asAdmin(ctx, (token) => stop(token)),
  )
  return {
    logs: [logFile],
    stop: async () => {
      await stop(admin.access)
      forget()
    },
  }
}

/** The newest emailed link to `page` for `recipient`, waiting for the email to arrive. */
export async function emailedLink(logs, recipient, page, { notBefore = null, timeout = 30000 } = {}) {
  const deadline = Date.now() + timeout
  for (;;) {
    for (const file of logs) {
      if (!existsSync(file)) continue
      const link = newestEmailedLink(readFileSync(file, 'utf8'), { recipient, page })
      if (link && link !== notBefore) return link
    }
    if (Date.now() > deadline) {
      throw new Error(`no ${page} email to ${recipient} in ${logs.join(', ')}`)
    }
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
}
