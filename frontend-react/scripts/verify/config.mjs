/**
 * The browser script's pure parts: arguments, the users it signs in as, the env file their
 * passwords come from, group selection and screenshot names. No browser and no file access
 * here, so `config.test.mjs` covers all of it.
 */

/** The seed users (`backend_v2` `manage.py seed_dev_data`), by the key a run names them with. */
export const VERIFY_USERS = {
  administrator: { username: 'Administrator', passwordVar: 'ADMIN_PWD' },
  'sales-manager': { username: 'grace@example.com', passwordVar: 'MANAGER_PWD' },
  'sales-user': { username: 'ada@example.com', passwordVar: 'SALES_PWD' },
}

export const DEFAULT_USER = 'administrator'
export const DEFAULT_SHOTS = 'scratch/shots'

export const USAGE = `usage: npm run verify -- [options]

  --only <group[,group…]>  run only these groups (repeatable)
  --user <key>             sign in as this user (default ${DEFAULT_USER}; env CRM_VERIFY_USER)
  --all-users              run the selected groups once per user
  --shots <dir>            where screenshots go (default ${DEFAULT_SHOTS})
  --include-pending        also run groups still marked pending
  --mail-log <path[,path…]>  where backend_v2 prints its emails, for the passwords group
                           (repeatable; env CRM_VERIFY_MAIL_LOG, comma-separated); without
                           it the group catches them with its own SMTP catcher
  --help                   this text

users: ${Object.keys(VERIFY_USERS).join(', ')}`

/**
 * `backend_v2/.env`, read the way backend_v2 itself reads it (django-environ's
 * `Env.read_env` with its defaults), so a password means the same here as at the server:
 * `KEY=value` with an optional `export `, nothing trimmed, `#` inside a value kept, one pair
 * of single quotes removed, or one pair of double quotes removed with backslash escapes
 * undone (`\n`, `\r`, `\t` stay as written). Other lines are ignored.
 */
export function parseEnvFile(text) {
  const values = {}
  for (const line of text.split(/\r?\n/)) {
    const match = /^(?:export )?([A-Za-z_0-9]+)=(.*)$/.exec(line)
    if (!match) continue
    let value = match[2]
    const single = /^'(.*)'$/.exec(value)
    if (single) value = single[1]
    const double = /^"(.*)"$/.exec(value)
    if (double) {
      value = double[1].replace(/\\(.)/g, (_, char) => ('rnt'.includes(char) ? `\\${char}` : char))
    }
    values[match[1]] = value
  }
  return values
}

export function parseArgs(argv, env = {}) {
  const options = {
    only: [],
    users: [],
    allUsers: false,
    shots: DEFAULT_SHOTS,
    includePending: false,
    mailLogs: [],
    help: false,
  }
  const listOf = (value) => value.split(',').map((s) => s.trim()).filter(Boolean)
  const valueOf = (flag, i) => {
    const value = argv[i + 1]
    if (value === undefined || value.startsWith('--')) throw new Error(`${flag} needs a value`)
    return value
  }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--only') {
      options.only.push(...valueOf(arg, i).split(',').map((s) => s.trim()).filter(Boolean))
      i++
    } else if (arg === '--user') {
      options.users = [valueOf(arg, i)]
      i++
    } else if (arg === '--shots') {
      options.shots = valueOf(arg, i)
      i++
    } else if (arg === '--mail-log') {
      options.mailLogs.push(...listOf(valueOf(arg, i)))
      i++
    } else if (arg === '--all-users') {
      options.allUsers = true
    } else if (arg === '--include-pending') {
      options.includePending = true
    } else if (arg === '--help' || arg === '-h') {
      options.help = true
    } else {
      throw new Error(`unknown argument: ${arg}`)
    }
  }

  if (!options.mailLogs.length && env.CRM_VERIFY_MAIL_LOG) {
    options.mailLogs = listOf(env.CRM_VERIFY_MAIL_LOG)
  }
  if (options.allUsers) {
    options.users = Object.keys(VERIFY_USERS)
  } else if (!options.users.length) {
    options.users = [env.CRM_VERIFY_USER || DEFAULT_USER]
  }
  for (const key of options.users) {
    if (!VERIFY_USERS[key]) {
      throw new Error(`unknown user "${key}"; one of ${Object.keys(VERIFY_USERS).join(', ')}`)
    }
  }
  return options
}

/**
 * The user's sign-in name and password. `values` is the env file merged under the process
 * environment. The error names the variable, never a value.
 */
export function credentialsFor(key, values) {
  const user = VERIFY_USERS[key]
  if (!user) throw new Error(`unknown user "${key}"`)
  const password = values[user.passwordVar]
  if (!password) throw new Error(`${user.passwordVar} is not set (needed to sign in as ${key})`)
  return { key, username: user.username, password }
}

/** `<screen>--<user-key>.png`, the name CLAUDE.md rule 20a gives evidence screenshots. */
export function shotFileName(screen, userKey) {
  const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
  if (!slug.test(screen)) throw new Error(`screenshot name "${screen}" is not a lowercase slug`)
  if (!slug.test(userKey)) throw new Error(`user key "${userKey}" is not a lowercase slug`)
  return `${screen}--${userKey}.png`
}

/**
 * `<group>-FAILED-<n>--<user-key>.png`, what the page showed when a step failed. A debugging aid:
 * the capitals keep it apart from the evidence `shotFileName` names, and git ignores it.
 */
export function failedShotFileName(group, n, userKey) {
  return `${group}-FAILED-${n}--${userKey}.png`
}

/** Whether a failed API response is one the running step declared it causes on purpose. */
export function matchesExpectation({ path, status }, expectations = []) {
  return expectations.some((e) => e.status === status && e.path === path)
}

/**
 * Which groups run and which are skipped, in the order `groups` lists them. A group marked
 * `pending` (its area still calls the old backend's addresses) is skipped unless
 * `includePending` is set, even when `--only` names it.
 */
export function selectGroups(groups, only = [], includePending = false) {
  const known = new Set(groups.map((g) => g.name))
  const unknown = only.filter((name) => !known.has(name))
  if (unknown.length) {
    throw new Error(`unknown group: ${unknown.join(', ')}; one of ${[...known].join(', ')}`)
  }
  const run = []
  const skipped = []
  for (const group of groups) {
    if (only.length && !only.includes(group.name)) continue
    if (group.pending && !includePending) skipped.push(group)
    else run.push(group)
  }
  return { run, skipped }
}
