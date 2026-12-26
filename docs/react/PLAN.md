# React on the rebuilt backend: the plan

Agreed with the owner on 14 Dec 2026. `CLAUDE.md` holds the rules for how work is done; this
file holds what is built and in what order.

**This plan is not final.** It was written from reading the code, before the React app was
run on `backend_v2`. When the work finds something the plan did not know, the better solution
wins: a small difference is recorded and the work goes on; one that changes a decision, the
order or the scope is recorded for the owner's decision and not acted on until they decide,
while work it does not affect goes on (`CLAUDE.md`, rules 16a and 45). The plan's text is
then updated, with the change noted in `docs/react/DEVIATIONS.md`.

## 1. Goal

The CRM ends as **Django and React only**. The React app (`frontend-react/`) replaces the Vue
app (`frontend/`) completely and runs on the rebuilt backend (`backend_v2/`). The Vue app and
the old backend (`backend/`) are deleted at the end, not migrated. The Vue app is **the
reference**: what a React screen should do is what the same Vue screen does.

## 2. Where things stand

| Piece | State |
|---|---|
| `backend_v2/` | Finished and merged: REST routes under `/api/v1/` |
| `frontend/` (Vue) | Complete. Talks only to the old backend's addresses. Not changed |
| `frontend-react/` | Main screens built, last worked on 7 Sep 2026, written against the old backend's addresses. It ran 67 browser steps green on the old backend, as Administrator only. **Nobody has started it since, and it has never run on `backend_v2`** |
| `backend/` | Complete; the reference for answers |

Read first: `docs/react-spike/BRANCH_MAP.md`, `CONVERSION_RUN_5.md`, `HARNESS_FINDINGS.md`,
`VUE_DIVERGENCES.md`. `docs/react-spike/BACKEND_GAPS.md` is out of date: the endpoints it
lists as missing exist in `backend_v2`.

## 3. How every unit goes

The owner's instruction: start with sign-in and go through everything in order. For each
unit:

1. **Check** the React code of that area against the Vue screens it replaces and against
   `backend_v2`'s routes.
2. **Correct** it: move its calls to the new routes, fix what is wrong, build the small
   things the area lacks.
3. **Test it in a browser** on a running `backend_v2`, as Administrator, a Sales Manager and
   a Sales User, and fix what that shows.
4. **Open the pull request** with the screenshots, and **go on to the next unit** without
   waiting for the merge (stacked pull requests).

The scope of units 1 to 9 below is agreed: the session goes from one to the next without
asking. A major deviation or a missing or wrong backend route does not stop it: the session
records it for the owner, leaves that piece unbuilt, and goes on with what is unaffected
(`CLAUDE.md`, rule 16a). The large missing features (section 5) wait for the owner.

A unit is split into milestones by the session, each small enough for one builder and one
pull request. When all of a unit's milestones are built, the unit is reviewed.

**Done, for every milestone:** no file it touched names `/api/method/` or `/api/resource/`;
typecheck, build, unit tests and the address check pass; the browser script covers what it
built; the screens are verified as the three users, with screenshots; CI is green.

## 4. The units, in order

### Unit 0. Setup

- `backend_v2` running with its seed data (`seed_dev_data`); the React app installing,
  building and starting. Update dependencies only as far as needed to run.
- A CI workflow for `frontend-react/`: typecheck, build, unit tests.
- The browser script (`npm run verify`) able to start against `backend_v2` and to save
  screenshots.
- **Done when:** both run, `npm test` passes, CI is green on the branch.

### Unit 1. Transport and sign-in

Everything else depends on this, so it comes first.

| Part | Where | Change |
|---|---|---|
| The route table | new, beside `src/api/client.ts` | Each old dotted path to its `backend_v2` method and route, from `PORT_MAP.md`; each record type to its resource (`CRM Lead` to `leads`). Typed, so a wrong route is a compile error |
| Method calls | `src/api/client.ts` | Use the table; the record and its name go into the address; the HTTP method comes from the table |
| Record calls | `src/api/resource.ts` | `/api/resource/` is not served. Use the resource routes; answers are `{"message": ...}` with 200, create included; updates are `PATCH`, never `PUT` |
| The address check | `frontend-react/scripts/` | `npm run check:api` checks every route the client uses against `backend_v2`'s routes |
| Sign-in | `src/auth/`, `src/pages/auth/` | Login, logout, token refresh (once on 401), the signed-in user, set and reset password, change password, accept an invitation: `/api/v1/auth/...` |
| Private files | `src/auth/tokens.ts` | The cookie the Vue app keeps for `/private/files/` (`frontend/src/auth/tokens.js`), or images, attachments and recordings do not load |
| The shell | `src/components/layout/` | The sidebar, the user menu and the users list load after login |

Unchanged, by design of `backend_v2`: the WebSocket address, the error body, and the filter,
sort and paging format.

- **Done when:** a user can sign in, stay signed in across a token refresh, sign out, and
  reset a password, as each of the three users; a wrong password and a disabled account show
  the backend's message.

### Unit 2. Lists

The list engine (`src/list/`), first on Leads, then Deals, Contacts, Organizations, Tasks,
Notes and Call Logs: the list view (`<resource>/list-view/`), filters and sort in the URL,
quick filters, group by, saved views (create, rename, duplicate, pin, publish, default,
delete), columns (add, remove, reorder, resize), kanban with its settings and drag between
columns, bulk delete, creating a record from the list.

Small things to build here if missing: bulk edit, assign and unassign many, export, the
per-user list settings, reordering inside a kanban column.

### Unit 3. Records

The record screen (`src/record/`) for Lead, Deal, Contact and Organization: the side panel
drawn from the layout, the timeline, comments, assignment, likes, status change with the
lost reason, converting a lead, linked documents and removing a link, the deal's contacts,
a contact's deals, the SLA clock, rename, delete.

Build here: the deal's contacts add, remove and set primary; **the products table on leads
and deals with its arithmetic, and the probability that follows a deal's status** (the
owner's decision, section 6).

### Unit 4. Activities on a record

Emails (read, compose, send, reply, recipients, a saved template), tasks, notes, the calls
tab, attachments (list, upload, delete), the WhatsApp tab (read, write, send a template,
react). Sending email is checked with the development mail backend; no real email leaves.

### Unit 5. The other pages

Tasks, Notes and Call Logs as pages with their detail dialogs (and making a lead from a call
log), notifications with the unread count and mark as read, the dashboard with its date and
user filters and reset, the welcome checklist, the error pages.

### Unit 6. Settings

The settings shell and its screens: profile, users and roles, invitations, email accounts,
email templates, SLA, assignment rules, sales hierarchy, lead sync (Facebook), telephony,
WhatsApp, brand, defaults, statuses and the other list-shaped settings. Remove the ERPNext
section: `backend_v2` does not serve it (PE-83). Each screen is tried as a user who may
change it and one who may not.

### Unit 7. Live updates and calls

The WebSocket client, the events the screens react to (a notification, a changed record, a
WhatsApp message, bulk delete progress), and the Exotel call panel. A real call cannot be
made: the panel's logic stays covered by its unit tests, and the events are checked by
publishing them from the backend's side in the test setup.

### Unit 8. Screens that respect permissions

The React app was only ever run as Administrator. Using the record permissions route
(`<resource>/<name>/permissions/`) and the user's roles, hide or disable what a user may not
do, and show the backend's refusal properly where it still happens. Units 1 to 7 note every
such place as they find it; this unit settles them all.

### Unit 9. The gap list

Compare the Vue app as it is now with the React app, screen by screen and component by
component, and write what React still lacks, with a size for each. Start from section 5 and
from the addresses only Vue calls. Include what Vue changed since 24 Aug 2026
(`git diff 0847a76 origin/main -- frontend/src`: 192 files, about 2,100 lines added, mostly
fixes). **The session stops here:** the owner puts the list in order.

### Unit 10 and after. The large missing features

In the owner's order, each agreed before it is built (section 5).

### Last. Retire Vue and the old backend

Only on the owner's word: delete `frontend/` and `backend/`, rename `frontend-react/` and
`backend_v2/`, update CI and the documents, delete `docs/react/evidence/`.

## 5. Known to be missing, and large

Small missing things are built inside the unit they belong to. These are not; each waits for
the owner after unit 9.

| Missing | Note |
|---|---|
| Data import: upload, map, run, retry | Vue uses the framework's own screens; React has the history list only |
| Layout editors (side panel, fields, quick entry) | Admin tooling |
| Translations | No translation call anywhere in React |
| Rule condition builder (assignment rules, SLA) | `backend_v2` has both rule engines |
| Twilio calls in the browser | Skipped for now (section 6) |
| A runner for stored form scripts | Not built (section 6) |

Left out on purpose: a separate mobile layout (one responsive layout instead), the persona
survey.

## 6. The owner's decisions

| Decision | Date |
|---|---|
| React goes straight onto `backend_v2`; the Vue app is not moved; `frontend/` is the reference | 14 Dec 2026 |
| Order: sign-in first, then every area in turn, each checked, corrected, tested in a browser and put up as a pull request | 14 Dec 2026 |
| Twilio's in-browser phone is skipped for now; Exotel's call panel stays | 14 Dec 2026 |
| React runs no stored form scripts. What the shipped scripts do is built in as React code: the products arithmetic (`backend_v2/configuration/data/default_rows.json`, `product_details_script_body`; the server recalculates the same on save, `backend_v2/sales/models.py`) and the probability from a deal's status (`forecasting_script`) | 14 Dec 2026 |
| ERPNext is not built in `backend_v2` (PE-83), so React has no ERPNext screen | 12 Dec 2026 |
| `backend_v2` is not changed to suit React; a backend fix is its own pull request to `django-rebuild` | 14 Dec 2026 |

## 7. What a cloud session does not have

- **The owner's database and `.env`.** It needs PostgreSQL 17 and Redis of its own, and a new
  `backend_v2/.env` from `.env.example` with generated local values, including the seed
  users' passwords.
- **Real provider accounts.** Twilio, Exotel, Meta and real email are never called. What
  needs one goes to `docs/react/OWNER_TASKS.md`.
- **Frappe's source.** The old backend and the Vue app are the reference here. Frappe CRM
  v1.82.0 and the framework's `version-15` branch are public if a question needs them.
- **The Vue app running**, unless the session sets it up: it needs the framework's screens
  checked out beside the repository, as the `frontend.yml` workflow does. Reading the Vue
  source is enough for most comparisons.

## 8. Not checked when this plan was written

- Nobody has started the React app since 7 Sep 2026. Its dependencies may need updating.
- The counts behind unit 1 (46 files and 118 places name an old address; 66 distinct
  addresses, 62 with a route in `backend_v2`, the other 4 ERPNext) are from a script over the
  source and `PORT_MAP.md`, not from a running server.
- Section 5 and the "build here" notes are from the React branch's own reports and from
  comparing addresses. Unit 9 replaces them with a real comparison.
- Whether every React screen fits cleanly into one unit: a screen that spans two is built in
  the earlier one.
