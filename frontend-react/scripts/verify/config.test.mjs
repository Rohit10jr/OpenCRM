import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SHOTS,
  VERIFY_USERS,
  credentialsFor,
  failedShotFileName,
  matchesExpectation,
  parseArgs,
  parseEnvFile,
  selectGroups,
  shotFileName,
} from './config.mjs'

// A fixture, never the real backend_v2/.env.
const ENV_FIXTURE = [
  '# local settings',
  '',
  'ADMIN_PWD=admin-fixture',
  'export MANAGER_PWD=manager-fixture',
  "SALES_PWD='quoted # kept'",
  'SALES2_PWD="dq\\"x\\n"',
  'HASH_IN_VALUE=abc#def',
  'SPACED = not a pair',
  'not a line at all',
].join('\n')

describe('parseEnvFile', () => {
  const values = parseEnvFile(ENV_FIXTURE)

  it('reads plain and exported pairs', () => {
    expect(values.ADMIN_PWD).toBe('admin-fixture')
    expect(values.MANAGER_PWD).toBe('manager-fixture')
  })

  it('strips one pair of quotes, keeping what is inside', () => {
    expect(values.SALES_PWD).toBe('quoted # kept')
    expect(values.SALES2_PWD).toBe('dq"x\\n')
  })

  it('keeps a # inside an unquoted value, as django-environ does', () => {
    expect(values.HASH_IN_VALUE).toBe('abc#def')
  })

  it('ignores comments, blank lines and lines that are not KEY=value', () => {
    expect(Object.keys(values).sort()).toEqual(
      ['ADMIN_PWD', 'HASH_IN_VALUE', 'MANAGER_PWD', 'SALES2_PWD', 'SALES_PWD'].sort(),
    )
  })

  it('reads Windows line endings', () => {
    expect(parseEnvFile('A=1\r\nB=2\r\n')).toEqual({ A: '1', B: '2' })
  })
})

describe('the user map', () => {
  it('names the three seed users and their password variables', () => {
    expect(VERIFY_USERS).toEqual({
      administrator: { username: 'Administrator', passwordVar: 'ADMIN_PWD' },
      'sales-manager': { username: 'grace@example.com', passwordVar: 'MANAGER_PWD' },
      'sales-user': { username: 'ada@example.com', passwordVar: 'SALES_PWD' },
    })
  })

  it('gives the credentials from the values', () => {
    expect(credentialsFor('sales-user', parseEnvFile(ENV_FIXTURE))).toEqual({
      key: 'sales-user',
      username: 'ada@example.com',
      password: 'quoted # kept',
    })
  })

  it('names the missing variable and never a value', () => {
    expect(() => credentialsFor('sales-manager', { ADMIN_PWD: 'admin-fixture' })).toThrow(
      'MANAGER_PWD is not set (needed to sign in as sales-manager)',
    )
  })

  it('refuses an unknown key', () => {
    expect(() => credentialsFor('root', {})).toThrow('unknown user "root"')
  })
})

describe('parseArgs', () => {
  it('defaults to administrator, every group, the ignored shots folder', () => {
    expect(parseArgs([])).toEqual({
      only: [],
      users: ['administrator'],
      allUsers: false,
      shots: DEFAULT_SHOTS,
      includePending: false,
      mailLogs: [],
      help: false,
    })
  })

  it('takes the user from CRM_VERIFY_USER, and --user over it', () => {
    expect(parseArgs([], { CRM_VERIFY_USER: 'sales-user' }).users).toEqual(['sales-user'])
    expect(parseArgs(['--user', 'sales-manager'], { CRM_VERIFY_USER: 'sales-user' }).users)
      .toEqual(['sales-manager'])
  })

  it('runs every user with --all-users', () => {
    expect(parseArgs(['--all-users']).users).toEqual([
      'administrator',
      'sales-manager',
      'sales-user',
    ])
  })

  it('collects --only, repeated or comma-separated', () => {
    expect(parseArgs(['--only', 'setup,auth', '--only', 'lists']).only).toEqual([
      'setup',
      'auth',
      'lists',
    ])
  })

  it('reads --shots and --include-pending', () => {
    const options = parseArgs(['--shots', '/tmp/x', '--include-pending'])
    expect(options.shots).toBe('/tmp/x')
    expect(options.includePending).toBe(true)
  })

  it('collects --mail-log, repeated or comma-separated, over CRM_VERIFY_MAIL_LOG', () => {
    expect(parseArgs(['--mail-log', 'a.log,b.log', '--mail-log', 'c.log']).mailLogs).toEqual([
      'a.log',
      'b.log',
      'c.log',
    ])
    expect(parseArgs([], { CRM_VERIFY_MAIL_LOG: 'x.log, y.log' }).mailLogs).toEqual([
      'x.log',
      'y.log',
    ])
    expect(parseArgs(['--mail-log', 'a.log'], { CRM_VERIFY_MAIL_LOG: 'x.log' }).mailLogs).toEqual([
      'a.log',
    ])
  })

  it('refuses unknown arguments, missing values and unknown users', () => {
    expect(() => parseArgs(['--onyl', 'setup'])).toThrow('unknown argument: --onyl')
    expect(() => parseArgs(['--shots'])).toThrow('--shots needs a value')
    expect(() => parseArgs(['--only', '--all-users'])).toThrow('--only needs a value')
    expect(() => parseArgs(['--user', 'root'])).toThrow('unknown user "root"')
  })
})

describe('shotFileName', () => {
  it('is <screen>--<user-key>.png', () => {
    expect(shotFileName('login', 'sales-user')).toBe('login--sales-user.png')
    expect(shotFileName('deal-record', 'administrator')).toBe('deal-record--administrator.png')
  })

  it('refuses a name that is not a lowercase slug', () => {
    expect(() => shotFileName('01 Login', 'sales-user')).toThrow('not a lowercase slug')
    expect(() => shotFileName('../login', 'sales-user')).toThrow('not a lowercase slug')
  })
})

describe('failedShotFileName', () => {
  it('is a name no evidence screenshot can have', () => {
    expect(failedShotFileName('lists-leads', 2, 'administrator')).toBe('lists-leads-FAILED-2--administrator.png')
    expect(() => shotFileName('lists-leads-FAILED-2', 'administrator')).toThrow('not a lowercase slug')
  })
})

describe('selectGroups', () => {
  const groups = [
    { name: 'setup' },
    { name: 'auth', pending: 'unit-1' },
    { name: 'lists', pending: 'unit-2' },
  ]
  const names = (list) => list.map((g) => g.name)

  it('runs the ready groups and skips the pending ones', () => {
    const { run, skipped } = selectGroups(groups)
    expect(names(run)).toEqual(['setup'])
    expect(names(skipped)).toEqual(['auth', 'lists'])
  })

  it('keeps a pending group skipped even when --only names it', () => {
    const { run, skipped } = selectGroups(groups, ['lists'])
    expect(run).toEqual([])
    expect(names(skipped)).toEqual(['lists'])
  })

  it('runs pending groups when asked to', () => {
    expect(names(selectGroups(groups, ['auth', 'setup'], true).run)).toEqual(['setup', 'auth'])
  })

  it('refuses an unknown group', () => {
    expect(() => selectGroups(groups, ['leads'])).toThrow('unknown group: leads')
  })
})

describe('matchesExpectation', () => {
  const expected = [{ status: 417, path: '/api/v1/auth/login/' }]

  it('matches on status and path together', () => {
    expect(matchesExpectation({ status: 417, path: '/api/v1/auth/login/' }, expected)).toBe(true)
    expect(matchesExpectation({ status: 401, path: '/api/v1/auth/login/' }, expected)).toBe(false)
    expect(matchesExpectation({ status: 417, path: '/api/v1/auth/logout/' }, expected)).toBe(false)
  })

  it('expects nothing by default', () => {
    expect(matchesExpectation({ status: 404, path: '/api/v1/x/' })).toBe(false)
  })
})
