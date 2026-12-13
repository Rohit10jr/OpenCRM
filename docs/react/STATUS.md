# React on backend_v2: status

Rewritten after every milestone. Last update: 13 Dec 2026, after `react/setup-1`.

**In short:** Unit 0 (setup) is built and checked; its pull request is open. Unit 1 is next.
Nothing is merged.

## Needs your decision

Nothing yet.

## Pull requests, in merge order

| # | Branch | Into | What | State |
|---|---|---|---|---|
| 1 | `react/setup-1` | `react-on-v2` | Unit 0: dev proxy to `backend_v2`, CI for `frontend-react/`, the browser script on `backend_v2` | open |

## What is verified, and as which user

**Verified** means opened in a browser on a running `backend_v2` and exercised.

| Milestone | Screen or flow | Administrator | Sales Manager | Sales User |
|---|---|---|---|---|
| `setup-1` | The app loads; a signed-out visitor lands on the login screen; `backend_v2` answers through the dev proxy | verified | verified | verified |

For `setup-1` the three runs are the same signed-out page: nobody signs in until Unit 1.

## What is not verified

- Signing in, and every screen behind it: the client still calls the old backend's
  addresses until Unit 1.
- `npm run check:api` fails in `setup-1` (DEVIATIONS 3); Unit 1 rewrites it.
- Nine of the browser script's ten groups are marked pending and skipped; each unit turns
  its own group back on.

## How this session's environment was set up

PostgreSQL 17 (container), Redis, `backend_v2` on port 8001 with a generated local `.env`
and `seed_dev_data` (the four users; no leads or deals), Vite on 5174, the system Chromium.
