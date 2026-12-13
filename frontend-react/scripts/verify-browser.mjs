/**
 * The browser pass: `npm run verify`.
 *
 * **This project's recurring failure is green tests over code nobody ran.** Phase 8's
 * end-to-end walk drove real HTTP against a real database, passed 26 of 26 steps, and
 * still shipped two bugs — because it never ran a browser. So this drives a real browser
 * engine: real DOM, real fetches, real React, against the real Django API. It found the
 * stale-route-guard bug on its first run, which every typecheck had passed.
 *
 * Needs both servers up:
 *   backend   ../frappe_django_crm/backend/.venv/Scripts/python.exe backend/manage.py runserver 8000
 *   frontend  npm run dev
 *
 * Screenshots land in `scratch/shots/`. Exits non-zero if any step fails or the console
 * logs an error, so it can be a CI step.
 */
import { createHarness } from './verify/harness.mjs'
import * as login from './verify/groups/login.mjs'
import * as lists from './verify/groups/lists.mjs'
import * as records from './verify/groups/records.mjs'
import * as realtime from './verify/groups/realtime.mjs'
import * as settings from './verify/groups/settings.mjs'
import * as pages from './verify/groups/pages.mjs'
import * as activities from './verify/groups/activities.mjs'
import * as shell from './verify/groups/shell.mjs'
import * as signOut from './verify/groups/sign-out.mjs'

const BASE = process.env.BASE ?? 'http://127.0.0.1:5174'
// A local dev seed, not a secret. Override for any database that has real accounts in it.
const USER = process.env.CRM_USER ?? 'Administrator'
const PASSWORD = process.env.CRM_PASSWORD ?? 'Admin!2345'
const SHOTS = 'scratch/shots'

const ctx = await createHarness({ BASE, USER, PASSWORD, SHOTS })

// Each area's steps live in their own module under `verify/groups/`, in this order.
for (const group of [login, lists, records, realtime, settings, pages, activities, shell, signOut]) {
  await group.run(ctx)
}

await ctx.finish()
