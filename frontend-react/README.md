# frontend-react

The CRM's React app (Vite, TypeScript, React 18, Tailwind, TanStack Router and Query). It
talks to `backend_v2` under `/api/v1/`. The plan for moving it onto `backend_v2` is
`docs/react/PLAN.md`.

## Install

Node 22.

```bash
cd frontend-react
npm ci
```

`npm ci` downloads a Chrome for the browser script. To use a browser already on the machine
instead, set `PUPPETEER_SKIP_DOWNLOAD=true` for the install and point
`PUPPETEER_EXECUTABLE_PATH` at it when running `npm run verify` (below).

## Run it

Start `backend_v2` on port 8001 (its setup is `backend_v2/docs/AS_BUILT.md` §3), then the
dev server on http://127.0.0.1:5174:

```bash
# Linux
cd backend_v2 && .venv/bin/python manage.py runserver 127.0.0.1:8001
# Windows
cd backend_v2 && .venv\Scripts\python.exe manage.py runserver 127.0.0.1:8001

cd frontend-react && npm run dev
```

The dev server forwards `/api`, `/files`, `/private` and the `/ws` socket to the backend.

| Variable | Read by | Default |
|---|---|---|
| `CRM_BACKEND` | the dev proxy (`vite.config.ts`) | `http://127.0.0.1:8001` |

## The checks

Run in `frontend-react/` before every commit:

```bash
npm run typecheck
npm run build
npm test          # vitest: src/**/*.test.ts and scripts/**/*.test.mjs
npm run check:api # every address the client calls, against the backend's routes
```

`check:api` checks every entry of the route table (`src/api/routes.ts`) against the
snapshot of backend_v2's routes, `scripts/backend-routes.json`, and scans `src/` for old
addresses and unknown dotted paths. With backend_v2's venv beside this folder (or
`CRM_BACKEND_PYTHON` naming its Python) it first regenerates the snapshot with
`scripts/dump-routes.py` and fails if the committed one is stale; `npm run check:api --
--write` updates it. Without that Python (CI) it uses the committed snapshot and says so.

## The browser script

`npm run verify` drives the running app in a real browser. Both servers must be up.

```bash
npm run verify                                   # every ready group, as administrator
npm run verify -- --only setup --all-users       # one group, as each of the three users
npm run verify -- --user sales-user --shots ../docs/react/evidence/<unit>-<n>
npm run verify -- --help
```

- Each area's steps are a group in `scripts/verify/groups/`. A group still marked
  `pending: 'unit-N'` calls the old backend's addresses; a run lists it as skipped until
  that unit migrates the area (`--include-pending` runs it anyway).
- Users: `administrator` (Administrator), `sales-manager` (grace@example.com) and
  `sales-user` (ada@example.com), the `seed_dev_data` users. Their passwords are read from
  `backend_v2/.env` (`ADMIN_PWD`, `MANAGER_PWD`, `SALES_PWD`) and never printed.
- Screenshots are named `<screen>--<user-key>.png`. A failed step also saves what the page
  showed, `<group>-FAILED-<n>--<user-key>.png` (`n` counts up through the run), and prints
  its name; git ignores these.
- It exits non-zero when a step fails, the browser console logs an error, an API request
  fails that no step expects, or no step ran.

| Variable | Default |
|---|---|
| `BASE` | `http://127.0.0.1:5174` |
| `CRM_VERIFY_USER` | `administrator` (when no `--user` is given) |
| `CRM_ENV_FILE` | `../backend_v2/.env`; variables already in the environment win over it |
| `PUPPETEER_EXECUTABLE_PATH` or `CHROME_PATH` | puppeteer's downloaded Chrome |
