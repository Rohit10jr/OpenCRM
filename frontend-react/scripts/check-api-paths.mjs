/**
 * The address check: `npm run check:api`. Every address this client can send, checked
 * against the routes backend_v2 serves, with no browser and no running server.
 *
 * **It catches a whole bug class in about a second.** Run 5 shipped a call to a path the
 * backend did not serve; typecheck passed, because it was a string, and the 404 was
 * swallowed, so a button silently hid itself on every record. The route table
 * (`src/api/routes.ts`) now makes an unknown dotted path a compile error; this checks the
 * other half, that what the table sends is served, and does not rely on tsc for either.
 *
 * 1. **The snapshot.** `scripts/backend-routes.json` is backend_v2's routes, dumped by
 *    `scripts/dump-routes.py` from Django's URL resolver (no server, no database, no
 *    `.env`). When backend_v2's Python is here, it is regenerated and the check fails if
 *    the committed copy is stale. Without it (CI for this app installs no Python backend)
 *    the committed snapshot is used alone, and the check says so. The interpreter:
 *    `CRM_BACKEND_PYTHON`, else `../backend_v2/.venv/bin/python` (Linux, macOS) or
 *    `..\backend_v2\.venv\Scripts\python.exe` (Windows).
 * 2. **The table.** Every served entry, on every record type it lists, with a plain name and
 *    a name containing a slash, must reach a route that answers its method and reads back
 *    the name that was put in. A URL is matched the way Django matches it: the first route
 *    in resolution order wins.
 * 3. **The source.** No file under `src/` names an old `/api/method` or `/api/resource`
 *    address; no code outside `src/api/routes.ts` and `src/auth/tokens.ts` names an
 *    `/api/v1/` address (tests excepted: they pin what the table sends); and every dotted
 *    path passed to `call`, `callGet`, `useMethod` or `useCallMethod` is in the table.
 *
 *   npm run check:api                  update the snapshot: npm run check:api -- --write
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { transformWithEsbuild } from 'vite'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SRC = path.join(ROOT, 'src')
const TABLE = path.join(SRC, 'api', 'routes.ts')
const SNAPSHOT = path.join(ROOT, 'scripts', 'backend-routes.json')
const DUMP = path.join(ROOT, 'scripts', 'dump-routes.py')
const BACKEND = path.resolve(ROOT, '..', 'backend_v2')
const WRITE = process.argv.includes('--write')

/** The sample names each `<name>` is tried with: a plain one, and one with a slash. */
const SAMPLE_NAMES = ['sample-name', 'R/GA']
/** The sample child row a `<row>` is tried with. */
const SAMPLE_ROW = 'row-1'

const failures = []
const fail = (message) => failures.push(message)

// --- 1. The snapshot ---------------------------------------------------------------------

function backendPython() {
  if (process.env.CRM_BACKEND_PYTHON) return process.env.CRM_BACKEND_PYTHON
  const candidates = [
    path.join(BACKEND, '.venv', 'bin', 'python'),
    path.join(BACKEND, '.venv', 'Scripts', 'python.exe'),
  ]
  return candidates.find((candidate) => existsSync(candidate)) ?? null
}

const committed = existsSync(SNAPSHOT) ? readFileSync(SNAPSHOT, 'utf8') : null
const python = backendPython()
let snapshotText = committed
if (python) {
  let fresh
  try {
    fresh = execFileSync(python, [DUMP], { encoding: 'utf8', cwd: ROOT })
  } catch (error) {
    console.error(`Could not dump backend_v2's routes with ${python}:\n${error.message}`)
    process.exit(2)
  }
  if (WRITE) {
    writeFileSync(SNAPSHOT, fresh)
    console.log(`wrote ${path.relative(ROOT, SNAPSHOT)}`)
  } else if (fresh !== committed) {
    fail(
      `${path.relative(ROOT, SNAPSHOT)} is stale: backend_v2 serves different routes. ` +
        'Run `npm run check:api -- --write` and commit the result.',
    )
  }
  snapshotText = fresh
  console.log(`backend_v2's routes dumped with ${python}.`)
} else {
  console.log(
    "backend_v2's Python is not here (set CRM_BACKEND_PYTHON to name it): " +
      'checking against the committed snapshot alone.',
  )
}
if (!snapshotText) {
  console.error(`No snapshot at ${SNAPSHOT} and no backend_v2 Python to make one.`)
  process.exit(2)
}

const served = JSON.parse(snapshotText).routes.map((route) => ({
  // Django's named groups, `(?P<name>…)`, are `(?<name>…)` in JavaScript.
  regex: new RegExp(route.pattern.replace(/\(\?P</g, '(?<')),
  pattern: route.pattern,
  methods: route.methods,
}))

// --- 2. The table ------------------------------------------------------------------------

/** `routes.ts` imports nothing, so its types stripped it runs as plain JavaScript. */
async function loadTable() {
  const { code } = await transformWithEsbuild(readFileSync(TABLE, 'utf8'), TABLE, {
    loader: 'ts',
    format: 'esm',
  })
  return import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`)
}

const { ROUTES, RESOURCES } = await loadTable()

/** The URLs one entry can produce: per record type it lists, per sample name. */
function sampleUrls(entry) {
  let templates = [entry.route]
  if (entry.route.includes('<resource>')) {
    templates = (entry.on ?? []).map((doctype) => {
      const info = RESOURCES[doctype]
      if (!info || 'unserved' in info) return { doctype, error: 'has no resource' }
      const route = entry.route.replace('<resource>', info.segment)
      return { doctype, route: info.kind === 'singleton' ? route.replace('<name>/', '') : route }
    })
  } else {
    templates = [{ route: entry.route }]
  }
  const urls = []
  for (const template of templates) {
    if (template.error) {
      urls.push(template)
      continue
    }
    if (!template.route.includes('<name>')) urls.push({ ...template, url: template.route })
    else {
      for (const name of SAMPLE_NAMES) {
        urls.push({ ...template, name, url: template.route.replace('<name>', name) })
      }
    }
  }
  // A child row's route reads the document's name and then the row's.
  return urls.map((sample) =>
    sample.url?.includes('<row>') ? { ...sample, row: SAMPLE_ROW, url: sample.url.replace('<row>', SAMPLE_ROW) } : sample,
  )
}

let checkedUrls = 0
let unservedEntries = 0
for (const [dottedPath, entry] of Object.entries(ROUTES)) {
  if ('unserved' in entry) {
    unservedEntries++
    continue
  }
  if (entry.route.includes('<resource>') && !entry.on?.length) {
    fail(`${dottedPath}: the route takes a <resource> but lists no record types`)
  }
  for (const sample of sampleUrls(entry)) {
    const where = `${dottedPath}${sample.doctype ? ` on ${sample.doctype}` : ''}`
    if (sample.error) {
      fail(`${where}: the record type ${sample.error}`)
      continue
    }
    checkedUrls++
    const route = served.find(({ regex }) => regex.test(sample.url))
    // The name the route read out of the URL must be the one put in. A document route's
    // name matches any text, so a mistyped action (`users/signatur/`) would otherwise pass
    // as a read of a user named `signatur`.
    const captured = route ? Object.values(route.regex.exec(sample.url).groups ?? {}) : []
    const expected = [sample.name, sample.row].filter(Boolean)
    if (!route) fail(`${where}: ${entry.method} ${sample.url} matches no route backend_v2 serves`)
    else if (JSON.stringify(captured) !== JSON.stringify(expected)) {
      fail(
        `${where}: ${entry.method} ${sample.url} reaches ${route.pattern} ` +
          `as the document ${JSON.stringify(captured.join('/'))}, not the route meant`,
      )
    } else if (!route.methods) {
      fail(`${where}: ${sample.url} reaches ${route.pattern}, a view whose methods are unknown`)
    } else if (!route.methods.includes(entry.method)) {
      fail(
        `${where}: ${entry.method} ${sample.url} reaches ${route.pattern}, ` +
          `which answers ${route.methods.join(', ') || 'nothing'}`,
      )
    }
  }
}

// --- 3. The source -----------------------------------------------------------------------

function sourceFiles(dir) {
  const found = []
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry)
    if (statSync(full).isDirectory()) found.push(...sourceFiles(full))
    else if (/\.(ts|tsx|js|jsx|mjs)$/.test(full)) found.push(full)
  }
  return found
}

/** Comment lines dropped, so an address named in prose is not read as one in code. */
function codeLines(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ''))
    .split('\n')
    .map((line) => (/^\s*\/\//.test(line) ? '' : line))
}

const V1_ALLOWED = new Set([TABLE, path.join(SRC, 'auth', 'tokens.ts')])
// The dotted path in the first argument of a call, across a line break and a type argument.
const CALL = /\b(?:call|callGet|useMethod|useCallMethod)\b\s*(?:<[^(]*?>)?\s*\(\s*(['"`])([^'"`]+)\1/g

const known = new Set(Object.keys(ROUTES))
let callSites = 0
for (const file of sourceFiles(SRC)) {
  const name = path.relative(ROOT, file)
  const text = readFileSync(file, 'utf8')
  text.split('\n').forEach((line, i) => {
    if (/\/api\/(method|resource)\//.test(line)) {
      fail(`${name}:${i + 1}: names an old backend address: ${line.trim()}`)
    }
  })
  const isTest = /\.test\.[jt]sx?$/.test(file)
  if (!isTest && !V1_ALLOWED.has(file)) {
    codeLines(text).forEach((line, i) => {
      if (line.includes('/api/v1/')) {
        fail(`${name}:${i + 1}: an /api/v1/ address outside the route table: ${line.trim()}`)
      }
    })
  }
  const code = codeLines(text).join('\n')
  for (const match of code.matchAll(CALL)) {
    callSites++
    if (!known.has(match[2])) {
      const lineNo = code.slice(0, match.index).split('\n').length
      fail(`${name}:${lineNo}: calls ${match[2]}, which is not in the route table`)
    }
  }
}

// --- Report ------------------------------------------------------------------------------

const entries = Object.keys(ROUTES).length
console.log(
  `${entries} table entries (${unservedEntries} unserved), ${checkedUrls} addresses checked ` +
    `against ${served.length} served routes; ${callSites} call sites in src/.`,
)
if (!failures.length) {
  console.log('every address is served.')
  process.exit(0)
}
console.log(`\n${failures.length} problem${failures.length === 1 ? '' : 's'}:`)
for (const failure of failures) console.log(`  ${failure}`)
process.exit(1)
