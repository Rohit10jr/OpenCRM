# Deviations from the plan

Where the work differs from `docs/react/PLAN.md` or a milestone's brief (`CLAUDE.md`,
rule 45). One entry each: date, milestone, what the plan said, what was done or proposed,
why, and its status (`Done` for a minor one acted on, `Needs decision` for one waiting on
the owner).

## 1. The setup check's request is a login without credentials

- **Date, milestone:** 13 Dec 2026, `react/setup-1`.
- **Plan said:** the brief's example for proving the dev proxy and backend_v2 together was
  a login with wrong credentials, answered 401.
- **Done:** the `setup` group posts to `/api/v1/auth/login/` with no credentials and checks
  the documented 417 `Both usr and pwd are required` (`backend_v2/docs/API_CONTRACT.md` §2).
- **Why:** backend_v2 counts every wrong password toward the login lockout, by address as
  well as by account (`accounts/services.py`, `login`). Every run, three times with
  `--all-users`, would add to the count for 127.0.0.1, and the later groups sign in from
  the same address. A request without credentials is refused before any password is
  checked.
- **Status:** Done.

## 2. Browser script: groups, order and screenshot names

- **Date, milestone:** 13 Dec 2026, `react/setup-1`.
- **Plan said:** move the 67 existing steps into groups by area, unchanged in what they do.
- **Done:** the step bodies are unchanged, with three side effects of grouping:
  - **Order.** Steps of one area that were interleaved with another's now run together
    (for example the list toolbar steps run with the other list steps, before the record
    steps).
  - **Sign-in and sign-out.** The sign-in step moved into the harness and runs before the
    first group that needs a signed-in user. Signing out is its own `sign-out` group, run
    last, rather than part of `auth`, so the groups between them need not sign in again.
  - **Screenshot names.** The numeric prefixes are gone and each name says its screen
    (`02-deals-list` became `deals-list`, `16-comment` became `deal-comment`), so the files
    follow `<screen>--<user-key>.png`.
- **Also added:** `--include-pending`, which runs a pending group on purpose, for the unit
  that is migrating it. Without it `--only <pending group>` runs nothing and exits
  non-zero.
- **Pending assignments that are a judgement:** `shell` (the sidebar on a narrow viewport)
  and `sign-out` are marked `unit-1`, where the plan puts the shell and sign-in, although
  both open the deals list, whose calls move in Unit 2. Unit 1 may need to point them at a
  screen it has migrated.
- **Why:** each unit re-enables its own area's group; a group has to hold together to be
  re-enabled at once.
- **Status:** Done.

## 3. The address check does not pass in Unit 0

- **Date, milestone:** 13 Dec 2026, `react/setup-1`.
- **Plan said:** every milestone is done only when the address check (`npm run check:api`)
  passes (section 3), and Unit 1 is where the check is re-pointed at `backend_v2`.
- **Done:** `react/setup-1` leaves `check:api` as it was. It still looks for the old
  backend's Windows environment and fails here; the CI workflow does not run it yet.
  `react/transport-1` rewrites it and adds it to CI.
- **Why:** the check cannot pass before the client's addresses move, which is Unit 1's
  work; making it pass earlier would mean a check that checks nothing.
- **Status:** Done.

## 4. The route snapshot is in resolution order, not sorted

- **Date, milestone:** 13 Dec 2026, `react/transport-1`.
- **Plan said:** the brief asked for `frontend-react/scripts/backend-routes.json` to be
  sorted and stable.
- **Done:** it lists backend_v2's routes in the order Django tries them, one per line. That
  order comes from `config/urls.py` and the routers, so it is stable; it changes only when the
  backend's routes change.
- **Why:** a document route's name matches any text, slashes included
  (`backend_v2/core/routers.py`), so which view a URL reaches depends on which pattern comes
  first. `check:api` matches each address the way Django does, first match wins, and also
  requires the route to read back the name that was put in; a sorted list would lose the
  order that decides the answer. Without it a mistyped `GET users/signatur/` passed as a read
  of a user named `signatur`.
- **Status:** Done.

## 5. The signed-in user comes from the token; `auth/me/` is in the table but not called

- **Date, milestone:** 13 Dec 2026, `react/transport-1`.
- **Plan said:** sign-in uses the login, logout, refresh and logged-user routes.
- **Done:** login, logout and refresh are called; `frappe.auth.get_logged_user`
  (`GET /api/v1/auth/me/`) is in the route table, so `check:api` keeps it checked, but nothing
  calls it. The signed-in user is the access token's `user_id` claim, as in the Vue app
  (`frontend/src/stores/session.js`, `sessionUser`), which does not call it either.
- **Why:** reading it from the server would add a request before every first render and
  change nothing a user sees; the route guard must read storage synchronously anyway
  (`src/auth/tokens.ts`, `isAuthenticated`).
- **Status:** Done.

## 6. The browser script's refresh step opens the dashboard to make its request

- **Date, milestone:** 13 Dec 2026, `react/transport-1`.
- **Plan said:** make the access token unusable, trigger an API call, and check the refresh.
- **Done:** the token keeps its claims and gets a broken signature, so the route guard still
  lets the app navigate while backend_v2 refuses the token; the step then opens the dashboard
  from the sidebar, whose first read is the request refused and replayed. The disabled
  account for the refusal step is made through backend_v2's Django shell (`manage.py shell
  -c`), since no route can set a password or disable an account, and removed afterwards.
- **Why:** the app turns refetch-on-focus off (`src/App.tsx`), so a new screen is the only way
  to make a request on demand, and a token the guard cannot read sends the browser to the
  login page before any request is made. The dashboard is served to all three users.
- **Status:** Done.
