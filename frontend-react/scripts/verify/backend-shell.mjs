/**
 * backend_v2's own Django shell, for the set-up no route can do (`docs/react/DEVIATIONS.md`
 * entry 6). Values travel in the environment, never on the command line, and nothing
 * the shell prints is shown unless the code prints it on purpose.
 */
import { execFile, execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const BACKEND = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../backend_v2')

function backendPython() {
  if (process.env.CRM_BACKEND_PYTHON) return process.env.CRM_BACKEND_PYTHON
  return [
    path.join(BACKEND, '.venv', 'bin', 'python'),
    path.join(BACKEND, '.venv', 'Scripts', 'python.exe'),
  ].find((candidate) => existsSync(candidate))
}

/** Runs `code` in `manage.py shell -c` and answers what it printed, trimmed. */
export function backendShell(code, env = {}) {
  const python = backendPython()
  if (!python) throw new Error("backend_v2's Python not found (set CRM_BACKEND_PYTHON)")
  return execFileSync(python, ['manage.py', 'shell', '-c', code], {
    cwd: BACKEND,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
    encoding: 'utf8',
  }).trim()
}

/**
 * `backendShell` without blocking: the browser's events (a socket frame, a response) keep being
 * read while Django starts, so a step can time what arrives after the shell is done.
 */
export function backendShellAsync(code, env = {}) {
  const python = backendPython()
  if (!python) return Promise.reject(new Error("backend_v2's Python not found (set CRM_BACKEND_PYTHON)"))
  return new Promise((resolve, reject) => {
    execFile(
      python,
      ['manage.py', 'shell', '-c', code],
      { cwd: BACKEND, env: { ...process.env, ...env }, encoding: 'utf8' },
      (error, stdout) => (error ? reject(new Error(`the backend shell failed: ${error.message.split('\n')[0]}`)) : resolve(stdout.trim())),
    )
  })
}
