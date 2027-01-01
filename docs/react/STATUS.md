# React on backend_v2: status

## The React look (updated 31 Dec 2026)

**In short: the sign-in pages have their new look and Settings is a dialog again, as in Vue.
Everything but the script fixes is merged.**

| Pull request | What | State |
|---|---|---|
| #237, #238 | the testing rules of 31 Dec in `CLAUDE.md` | merged by you |
| #241 `react/auth-look-1` | the sign-in, forgot-password, new-password and invitation pages redrawn, with the OpenCRM logo | merged by you |
| #242 `react/rules-2` | rule 21a: a redesign of the look is reviewed by the supervisor; the browser script and tester run when you ask or at the end | merged by you |
| #243 `react/settings-look-1` | Settings drawn as a dialog with Vue's sizes, on its old addresses | merged by you |
| #244 `react/settings-look-2` | Settings opens over the screen you are on; the address keeps that screen and gains `?settings=<screen>`; the old `/settings/...` addresses redirect | merged by you |
| `react/script-flakes-1` | the browser script's four unreliable steps corrected; nothing a user sees changes | open |

**Checked on `react/settings-look-2`:** the four checks; the whole browser script as the three
users (Sales User 537 passed, 0 failed; Sales Manager 574 and 1 failed; Administrator 622 and 6
failed); a hand tester on the role rules and on opening, closing and the address.

**The seven failed steps were all faults of the browser script, not of the app**
(`react/script-flakes-1`):
- Three change-password steps: the backend allows five password changes in five minutes, and
  the day's repeated runs had used them. The script now names the limit when it meets it.
- Two leads-list filter steps: the step before them cleared the sort, the toolbar moved, and
  its next click sometimes landed on the wrong button, leaving a filter saved. It now waits
  for the toolbar and checks that the filters are gone.
- The two-tabs step: the script navigated a tab at the moment the app reloads that tab
  itself. It now waits for the app's reload.
- A failed step now saves a screenshot of the page.

The whole script has not been run again since these fixes; the three groups pass as the three
users.

**Found, not fixed (older, not part of this work):** an assignment rule opened from a cached
copy is replaced by the fresh copy when it arrives, and text typed in between is replaced with
it (`RuleView` in `AssignmentRules.tsx`). SLA policies were not checked for the same. Say if it
should be fixed.

**Not done, yours to ask for:** the app-wide type sizes and neutral greys (React's greys are
slightly bluer than Vue's and its regular text lighter); a dark theme.

## Since the merges of 26 Dec (updated 31 Dec 2026)

**In short: `react-on-v2` is merged into `main` (#221), which is now the base. A second review
by six independent reviewers found 65 things in the React app, and testing added two
(`docs/react/REVIEW_2.md`, 67 rows). Every row is now either fixed or left as it is with the
reason written beside it; none waits for a decision. The pull requests with the fixes, #233 to
#236, are all merged into `main`.**

| Pull request | What | State |
|---|---|---|
| #221 | `react-on-v2` into `main` | merged by you |
| #232 | React dependency updates (npm audit 13 to 0) | merged by you |
| #233 `react/review-fixes-1` | the two high findings (1.1 two tabs refreshing, 3.1 stored rich text) | merged by you |
| #234 `react/review-fixes-2` | 13 findings; full browser run 546 / 501 / 468, 0 failed; hand tester passed | merged by you, 29 Dec |
| #235 `react/review-fixes-3` | 28 smaller findings and 3.15; full browser run 584 / 537 / 499, 0 failed | merged by you, 29 Dec |
| #236 `react/review-fixes-4` | your six decisions of 29 Dec (1.2, 1.4, 1.5, 3.2, 3.3 tables, 5.9) and 2.12; full browser run 601 / 554 / 516, 0 failed; hand tester passed | merged by you, 29 Dec |

**Your decisions of 29 Dec, as built in `react/review-fixes-4`:**
- 1.2: a reload or a new tab with an expired token gets a new one quietly; only a refused
  refresh goes to sign-in. When the server cannot be reached the app says "Could not connect"
  with Try Again and keeps the user signed in.
- 1.4: search text such as `0`, `null` or `false` is searched for as text.
- 1.5: when another tab of the same browser signs in as a different user, a tab showing the
  first user reloads as the new one (divergence 95). A tab already on the sign-in page stays
  there until it is reloaded.
- 3.2: a file sent on a record's WhatsApp tab is attached to that record, so whoever may read
  the record may read the file (divergence 94). Uploading needs write on the record, so a
  read-only user has no "+" menu.
- 3.3: no table extension was added; what the editor does with a table is recorded
  (divergence 96). Cells holding plain text run together in the editor ("A1B2").
- 5.9: `/settings/whatsapp` opens for managers and Administrator only; the
  `/settings/lead-syncing` route is commented out with a description, its page file kept.

**Also open, smaller:**
- While the server cannot be reached a list shows the backend's sentence "Given token not valid
  for any token type" in place of its rows; the user stays signed in. No source says what it
  should read.
- Assigning a user through Assign To also moves the Lead Owner (the backend's answer; not
  compared with the old backend).
- Remote pictures in comments are not drawn (VUE_DIVERGENCES 80), and a late signature is added
  to an open email (93): say if either should be otherwise.

Everything below this line describes the state at 26 Dec.

Rewritten after every milestone. Last update: 26 Dec 2026, after `react/dates-1`. **Every unit written out in the plan, 0 to 9, is built and open as 40 stacked pull requests; a 41st, `react/dates-1`, answers the one finding of the outside review (Codex, 25 Dec) that was still present. Merged on your word, 26 Dec 2026: all 41 (#177 to #220) into `react-on-v2`, in stack order, each with a merge commit. #220 was not read by the outside review. GitHub deleted most merged branches itself (the repository deletes head branches on merge), so pictures in merged pull request descriptions that point at a deleted branch no longer load; the pictures are in `docs/react/evidence/`.**

**The outside review (Codex, 25 Dec 2026)** read all 40 pull requests: 17 passed, 23 had
findings, none rated high. Each finding is a real fault of the pull request it names; all but
one were already corrected by a later pull request of the same stack (the unit reviews' fixes
and Unit 8), which the review itself records and which was spot-checked in the code at
`react/gaps-1`. The one still present (found on #203: the system's Date Format and Time Format
and the user's Time Zone were saved and never used; GAPS R17 and R18) is built in
`react/dates-1`. **Chosen without you:** GAPS had left open whether date boxes should be the
Vue app's kind (a text box in the system's format with a calendar) or the browser's own; the
Vue kind was built, as the reference. Say so if you want the browser's own instead.

**What to read first:** `docs/react/GAPS.md` (what React still lacks, with a size for each: 31
gaps besides the known large features, 23 small, 6 medium, 2 large), then the decisions below
(1 to 8, 10 and 11 are open; 9 is decided and built), then `docs/react/OWNER_TASKS.md` (seven
things only you can try). After that the next step is yours: the order of the pull requests'
review and merge, and which gaps or large features come first (PLAN, "Unit 10 and after").

**In short:** Unit 0 and Unit 1 are built, reviewed, checked in a browser as the three users,
and open as four stacked pull requests. Sign-in, token refresh, sign-out, the password flows,
invitations and the shell work on `backend_v2`. Unit 2 (lists) is built, reviewed and checked in five
pull requests (5 to 9). Unit 3 (records) is built in four pull requests (10 to 13): the Lead, Deal, Contact and Organization records, the products table and the probability that follows a deal's status, and is reviewed, with the review's fixes in a fifth (14). Unit 4 (activities) is built in four pull requests (15 to 18): the Emails tab, tasks, notes and calls on a record, attachments and uploads, and the WhatsApp tab, and is reviewed, with the review's fixes in a fifth (19). Unit 5 (the other pages) has the Tasks, Notes and Call Logs pages (20) notifications (21), the dashboard (22), and the getting-started checklist with the error pages (23), and is reviewed, with the review's fixes in a fifth (24). Unit 6 (settings) has its shell and the General, Dashboard, Brand and Home Actions screens (25), Profile, Preferences and Defaults (26), Users, Invite User and the Sales Hierarchy (27), and Email Accounts, Email Templates and Telephony (28). Four backend questions, one question about Unit 6's scope and one about signing in after a reload are open (below). Nothing is merged.

## Needs your decision

### 1. The Timespan filter is not served by `backend_v2` (found in `react/lists-1`)

- **Found:** Vue's filter offers a Timespan operator on date fields (Last Week, This Month…;
  `frontend/src/components/Filter.vue`). `backend_v2` has no such operator
  (`backend_v2/core/filters.py`): `GET /api/v1/leads/list-view/?filters={"creation":["timespan","this year"]}`
  answers **500** (`TypeError: fromisoformat: argument must be str`). `backend/` has no
  `timespan` either (`backend/frappe_core/filters.py`; read, not run: the old backend is not
  running here). Upstream Frappe serves it. No record mentions it (`PARITY_EXCEPTIONS`,
  `KNOWN_ISSUES`, `UPSTREAM_BUGS`, `FINDINGS`).
- **Left unbuilt:** React's filter offers no Timespan on any list (VUE_DIVERGENCES 27). Nothing
  was built around it.
- **Options:** (a) add the operator to `backend_v2` as its own pull request to
  `django-rebuild`, then React offers it; (b) leave it out and keep the divergence; (c)
  compute the date range in React and send `between`, which is a workaround the rules forbid
  without your word.
- **Recommendation:** (a). It is one operator in one file with upstream's semantics to copy,
  and a 500 on a filter value is worth fixing whatever React does (the contract says an
  unusable filter is a 400 "Invalid Filter").

### 2. The products table: four answers of `backend_v2` (found in `react/records-4`)

React sends what Vue sends in each case; nothing was built around the first, third and fourth.

- **(a) A new product row saved with Discount % or Quantity left untouched answers 500.**
  Vue's grid starts every cell of a new row as `""`, and
  `PATCH /api/v1/deals/<name>/` with `"discount_percentage": ""` in a row answers 500 with
  an empty message (the same for `"qty": ""`). The user sees "An error occurred while
  updating the document" and the row stays unsaved; typing a number in the cell first
  avoids it. `backend/` reads as doing the same (`frappe_core/children.py`, read, not run).
  Upstream Frappe casts an empty number to 0.
- **(b) A total with more than six decimals is refused** (417 "total: Ensure that there are
  no more than 6 decimal places."), where Frappe rounds to the field's precision. Ordinary
  float arithmetic produces such numbers (`52.47375000000001`). **Here React does differ
  from Vue:** it sends the two totals rounded to six decimals (VUE_DIVERGENCES 46), because
  otherwise saves fail by chance. That is a small work-around made without your word; it
  is one function (`storedTotals` in `src/record/products.ts`) and comes out if you prefer
  the backend to round.
- **(c) `total` and `net_total` are stored as the client sends them.** The server works out
  each row's amounts but keeps the record's two totals from the request (so removing every
  row keeps the old totals unless the client sends 0, which Vue and React both do). The
  field meta marks both read-only.
- **(d) Choosing a product does not fill its name and rate:** the call the shipped script
  makes (`get_product_rate_details`) is not served by either backend. Already recorded in
  `docs/FINDINGS.md` 43 as belonging to "a products pass". Name and rate are typed.
- **Options:** one backend pull request to `django-rebuild` that casts an empty number in a
  child row as upstream does (a), rounds the totals to precision (b), computes the totals on
  the server (c) and serves the rate call (d); or any subset; or leave all four.
- **Recommendation:** fix (a) and (c) first: (a) is a 500 that any user meets on the first
  row they add, and (c) lets the stored totals disagree with the rows. Then (b), and React's
  rounding is removed in the same step. (d) when products get their pass.

### 3. WhatsApp templates are not served by either backend (found in `react/activities-4`)

- **Found:** Vue's Send Template lists `WhatsApp Templates` records. `backend_v2` has no
  route for them (`backend_v2/specs/INTEGRATIONS.md` §3.5 and PE-68: templates belong to
  frappe_whatsapp and were not ported); `backend/` answers "DocType WhatsApp Templates not
  found". The route that sends a template exists, but there is nothing to pick.
- **Left unbuilt:** the picker opens and shows "No Templates Found", as Vue's does when its
  list call fails. The send-template call is written and unit-tested, never exercised.
- **Options:** (a) a templates resource in `backend_v2` (a model, a list route, who may
  manage them); (b) leave Send Template showing nothing; (c) hide the button until templates
  exist, which is a difference from Vue to record.
- **Recommendation:** (c) now, (a) only when a WhatsApp provider is actually wired:
  `backend_v2` has no provider at all (a "send" only stores the message), so templates
  would have nothing to go through.

One smaller choice in the same milestone: **a deal's probability follows its status whether
forecasting is on or off**, because neither the shipped script nor Vue reads the setting and
`backend_v2` ships the script enabled. Say so if it should follow the setting.

One thing to know: this session's GitHub connection adds a "Generated by Claude Code" footer
to every pull request body it creates. Rule 1 says to tell you and not edit the body again;
the footer is yours to delete (`OWNER_TASKS.md`, 1).

Four choices made that you may want differently (both recorded, neither blocks anything):

- **Links emailed by `backend_v2` point at `/crm/…`** (the Vue app's base). React is served
  at the root, so it now redirects any `/crm/…` address to the same path without the prefix
  (VUE_DIVERGENCES 15). The other way is to serve React under `/crm`.
- **The browser script receives the test emails itself** (a local catcher and a temporary
  mail account made through the API, removed afterwards), because this environment has no
  outgoing mail account (DEVIATIONS 9). The other way is `EMAIL_HOST` in `backend_v2/.env`.
- **A deal dropped on Lost in the kanban board shows the backend's sentence** ("Please
  specify a reason for losing the deal.") and the card goes back. Vue shows nothing and
  leaves the card in the wrong column until a reload (VUE_DIVERGENCES 38). Vue's board has no
  lost-reason dialog, so none was added.
- **Call Logs has a Create button again**, because `CallLogs.vue` has one. The spike had
  left it out with a code comment (hand-entered call logs "would offer to fabricate call
  history"); that was never a recorded decision, and Vue is the reference. Say so if you
  want it removed.
- **Four places where React is deliberately stricter than Vue**, each found by the unit
  review and recorded: sign-out revokes the newest refresh token even when the access token
  had expired (VUE_DIVERGENCES 23); a wrong current password is not resubmitted after a
  token refresh, so it counts once toward the lockout (24); user-menu links open only web or
  in-app addresses (25); guest calls carry no stored token (14).

### 4. Unit 6 (settings): where the plan and the Vue app disagree (found before `react/settings-1`)

A survey of every Vue settings screen against React and `backend_v2` came before the unit.
Four things in it are yours to settle. Until you do, each is left unbuilt as described and
the rest of the unit goes on.

- **WhatsApp and Lead Syncing settings.** The plan's Unit 6 names both. Vue's settings
  menu has them commented out, with the note "Hidden by the owner's decision on 16 Oct
  2026: only Telephony is shown under Integrations for now" (`Settings.vue:241-260`).
  `backend_v2` serves no WhatsApp Settings record (the switch is `ENABLE_WHATSAPP` in the
  environment); it does serve lead sync sources. What React does now: no menu entry for
  either, as in Vue; their existing React pages are left as they were, neither improved
  nor deleted. Options: (a) keep them out, and delete the two pages; (b) build Lead Syncing
  as Vue's hidden screens have it (a sync calls Facebook, so only you can try it); (c) also
  a WhatsApp page, which needs a backend route first. Recommendation: (a) for WhatsApp, and
  (b) only when you want lead sync shown in Vue too.
- **A new assignment rule cannot be saved without a condition** in Vue, and the condition
  builder is on the plan's not-built list (section 5). What React will do: list, open,
  edit the ordinary fields, enable, duplicate and delete rules; no New. The same builder is
  part of SLA policies. Options: (a) leave it so until the builder is built after Unit 9;
  (b) build the builder now as part of Unit 6 (large). Recommendation: (a).
- **A dark theme.** Vue's Preferences has a theme switch (light, dark, system). React has
  no dark theme at all. What React will do: Preferences without the switch, recorded as a
  difference. Building it touches every screen. Recommendation: put it on Unit 9's list.
- **Holiday lists and three other "open in Desk" links.** Vue's SLA and assignment rule
  screens link to Frappe Desk pages to edit a holiday list or the raw record. This stack
  has no Desk. `backend_v2` serves holiday lists in full. What React will do: the holiday
  list picker without the edit link. Options: (a) leave it; (b) a small holiday list
  editor, which Vue does not have. Recommendation: (b), after Unit 9.

Also found by the survey, and being corrected in Unit 6 without needing you: several React
settings pages hold the wrong fields today (General, Defaults, Preferences; Home Actions
edits stored form scripts where Vue edits the menu's items), and the menu shows every
section to every user.

Three places where Vue offers what `backend_v2` refuses, by decisions already recorded:
a Sales Manager sees Email Accounts but the backend gives them an empty list (PE-27); a
Sales Manager sees Assignment Rules but may change none (UPSTREAM_BUGS 53); everyone is
offered New and Edit on email templates but only a System Manager may write them. React
shows these as Vue does, with the backend's own sentence when it refuses; Unit 8 decides
whether to hide them.

### 5. A name changed on Profile does not change the name shown elsewhere (found in `react/settings-2`)

- **Request:** `PATCH /api/v1/users/<user>/` with `first_name` and `last_name`, which is
  what Vue's Profile sends.
- **`backend_v2` answers:** 200, the two names stored, `full_name` as it was
  (`accounts/models.py:116` sets it only when empty). `backend/` does the same
  (`frappe_platform/models.py:264`).
- **Frappe v15:** recomputes `full_name` on every save (`User.validate` →
  `set_full_name`, `frappe/core/doctype/user/user.py`).
- **What a user sees:** the Profile page shows the new name; the sidebar, the user menu and
  every place that names the user keep the old one, also after a reload. The Vue app on
  this backend would show the same.
- **React:** sends what Vue sends and does not work around it.
- **Options:** (a) a backend fix on `django-rebuild` (recompute on save, as Frappe), with a
  PARITY_EXCEPTIONS entry since it differs from `backend/`; (b) leave it.
  **Recommendation:** (a).

### 6. A page reloaded more than five minutes after its last request goes to the sign-in page (found in `react/settings-4`)

- **Found:** while tracing why the browser script lost a seed user mid-run. An access token
  lives five minutes and a refresh token seven days (`backend_v2` settings). At a full page
  load the app decides who is signed in from the stored access token alone: an expired one
  means nobody, and the refresh token is not tried (`frontend-react/src/auth/tokens.ts`,
  `getSessionUser`). Vue does the same (`frontend/src/auth/tokens.js`, `getTokenUser`, read
  by `stores/session.js`).
- **What a user sees:** a tab left alone for more than five minutes and then reloaded, or a
  link or bookmark opened after that long, shows the sign-in page, although the same tab
  would have carried on had they clicked inside it (a request refreshes the token).
- **React:** left as Vue's. The browser script now refreshes a page's session before each
  full load, so its runs no longer depend on timing.
- **Options:** (a) at page load, try the refresh token once before deciding nobody is signed
  in: a React-only change, recorded as a difference from Vue; (b) leave it as Vue's.
  **Recommendation:** (a). Not built: it changes sign-in behaviour away from Vue's, which is
  your decision.

### 7. Add Existing User accepts a typed address (found in `react/settings-3`, raised by the Unit 6 review)

- **Found:** Vue's Add Existing User dialog offers only users from a list that, on this
  backend, holds CRM users only, so in Vue the dialog can add no one. React's dialog also
  accepts the typed address of an existing account that has no CRM role (DEVIATIONS 31,
  VUE_DIVERGENCES 62). The backend's route allows a manager to do this and refuses
  Administrator and Guest.
- **Why it is here:** the review judged this closer to a change in what a user may do than
  to a detail, so it is yours to confirm. It is built and in pull request #204.
- **Options:** (a) keep it; (b) take the typed address out, leaving the dialog as Vue's
  (which then adds no one until the backend lists non-CRM users); (c) ask for a backend
  route that lists the accounts that may be added, and offer those.
  **Recommendation:** (a) now, (c) later if you want a picker.

### 8. An assignment or a like made by someone else does not reach an open record (found in `react/realtime-1`)

- **Found:** `backend_v2` announces a change to an open lead or deal (`docinfo_update`) when
  a comment, an attachment or a communication is saved. Its publisher also knows the keys
  `assignments` and `like_logs` (`activities/signals.py`), but nothing writes the Assignment
  or Like comment that would send them (`activities/assignment.py`, `activities/likes.py`);
  `backend/` is the same. Upstream Frappe writes both.
- **What a user sees:** an assignee or a like added by someone else shows on a record
  already open only after a reload, in Vue as in React. React does act on those two events
  if they ever arrive (tried by publishing one from the backend's shell).
- **Options:** (a) leave it, as both backends have it; (b) a backend change so an
  assignment and a like are announced (its own pull request on `django-rebuild`, with a
  parity entry if you count it a difference from `backend/`).
  **Recommendation:** (b), small, when you next take backend changes. Nothing was changed.

### 9. Decided 20 Dec 2026 ("enabled while loading", built in `react/permissions-4`): what a record's controls show while its permissions are not yet known

- **Found:** a record's write controls (status, Data tab, side panel, contacts, Assign To…)
  now follow the record's permissions route. That answer arrives a moment after the record,
  and until it does the controls are drawn "not allowed", so on each load the status
  dropdown is grey for a moment: 0 to 165 ms as measured (101 to 490 ms before the route was
  asked together with the record).
- **Options:** (a) keep it: a control is never offered and then taken away, at the price of
  the brief grey; (b) draw the controls enabled while the answer is awaited, and take them
  away if it says no (no flash for the users who may write, which today is everyone who can
  open a lead or deal); (c) hold the record's first draw until both answers are in.
- **Your decision:** (b). Built in `permissions-4`: the controls are drawn enabled while
  the answer is awaited and taken away only if it says no. Delete still waits for the
  answer. The status dropdown is no longer seen disabled on a load (script and by hand).

### 10. Unit 8: two readings of your policy to confirm

- **Kanban settings on a public view** (`permissions-2`): kept as Vue. A Sales User may
  change them for the visit; nothing is saved. The alternative is to hide them from a Sales
  User on a public view. Recommendation: keep.
- **Who may save a list's quick filters:** a backend question, put to you in conversation.
  React offers Customize Quick Filters to managers only, as Vue. Nothing is built around it.

### 11. Two tabs of one browser share one sign-in (confirmed by the Unit 8 review; the same in Vue)

- **Found:** React, like Vue, keeps the sign-in where every tab of the browser reads it, and
  each tab works out who the user is once, when it loads. If another tab signs out and signs
  in as a different person, the first tab goes on showing the first person's name and
  controls until it is reloaded. The detail is in the conversation, not here.
- **Options:** (a) leave it as Vue; (b) a tab that notices the signed-in person has changed
  reloads itself (a small change in the sign-in code, and a difference from Vue).
- **Recommendation:** (b). Not built: it touches sign-in and differs from Vue.


## Pull requests, in merge order

| # | Branch | Into | What | State |
|---|---|---|---|---|
| 1 | #177 `react/setup-1` | `react-on-v2` | Unit 0: dev proxy to `backend_v2`, CI for `frontend-react/`, the browser script on `backend_v2` | merged 26 Dec 2026 |
| 2 | #178 `react/transport-1` | `react/setup-1` | Unit 1: the route table, the client and record calls on `/api/v1/`, the address check, sign-in, refresh, sign-out, the private-file cookie | merged 26 Dec 2026 |
| 3 | #179 `react/transport-2` | `react/transport-1` | Unit 1: forgot, reset, set and change password; accepting an invitation; `/crm/…` links | merged 26 Dec 2026 |
| 4 | #180 `react/transport-3` | `react/transport-2` | Unit 1: the shell (sidebar, user menu, landing page, users directory), and the unit review's fixes | merged 26 Dec 2026 |
| 5 | #181 `react/lists-1` | `react/transport-3` | Unit 2: the Leads list (rows, cells, filter, sort, quick filters, columns, paging, Create Lead) | merged 26 Dec 2026 |
| 6 | #182 `react/lists-2` | `react/lists-1` | Unit 2: Deals, Contacts, Organizations, Tasks, Notes (cards) and Call Logs, and creating from each; columns sized as frappe-ui's | merged 26 Dec 2026 |
| 7 | #183 `react/lists-3` | `react/lists-2` | Unit 2: saved views in Vue's breadcrumb dropdown (create, edit, duplicate, pin, public, default, delete), Group By, a list's settings kept per user | merged 26 Dec 2026 |
| 8 | #184 `react/lists-4` | `react/lists-3` | Unit 2: kanban on Leads, Deals and Tasks (board, drag between columns, reorder, column colour, delete and add back, settings) | merged 26 Dec 2026 |
| 9 | #185 `react/lists-5` | `react/lists-4` | Unit 2: row selection and bulk actions (edit, delete with linked documents, assign, clear assignment, convert), export, and the unit review's fixes | merged 26 Dec 2026 |
| 10 | #186 `react/records-1` | `react/lists-5` | Unit 3: the Lead record (loading, not found, not permitted; side panel saving; Assign To, status, Convert to Deal; timeline; comments with mentions; delete through linked documents) | merged 26 Dec 2026 |
| 11 | #187 `react/records-2` | `react/records-1` | Unit 3: the Deal record (side panel, status with the lost reason, the deal's contacts, organization, the SLA section on deals and leads, delete with unlinking linked documents) | merged 26 Dec 2026 |
| 12 | #188 `react/records-3` | `react/records-2` | Unit 3: the Contact and Organization records (profile head with image or logo, a contact's emails and phone numbers, the Deals and Contacts tabs, the Address form, renaming an organization, delete) | merged 26 Dec 2026 |
| 13 | #189 `react/records-4` | `react/records-3` | Unit 3: the products table on leads and deals with the shipped script's arithmetic built in, a deal's probability following its status, Currency, Float and Percent shown formatted, small fixes from the earlier browser tests | merged 26 Dec 2026 |
| 14 | #190 `react/records-5` | `react/records-4` | Unit 3: the unit review's fixes | merged 26 Dec 2026 |
| 15 | #191 `react/activities-1` | `react/records-5` | Unit 4: the Emails tab on leads and deals (the thread, compose, To/Cc/Bcc, reply and reply all, a saved template, attachments, the signature; an email's body sanitised and framed) | merged 26 Dec 2026 |
| 16 | #192 `react/activities-2` | `react/activities-1` | Unit 4: the Tasks, Notes and Calls tabs on leads and deals; one task, note and call log dialog shared with the list pages; the call detail with its note and task | merged 26 Dec 2026 |
| 17 | #193 `react/activities-3` | `react/activities-2` | Unit 4: the Attachments tab and the upload dialog (device, link, camera), private and public files, the profile photo, pictures pasted into a comment or an email, one upload function for every screen | merged 26 Dec 2026 |
| 18 | #195 `react/activities-4` | `react/activities-3` | Unit 4: the WhatsApp tab on leads and deals (the conversation, text, reply, reaction, image / document / video, the template picker) | merged 26 Dec 2026 |
| 19 | #196 `react/activities-5` | `react/activities-4` | Unit 4: the unit review's fixes | merged 26 Dec 2026 |
| 20 | #197 `react/pages-1` | `react/activities-5` | Unit 5: the Tasks, Notes and Call Logs pages (a row or card opens its dialog, `?open=` links, Call Details with Create Lead), and a fix for switching a list to kanban through the view picker | merged 26 Dec 2026 |
| 21 | #198 `react/pages-2` | `react/pages-1` | Unit 5: notifications (Vue's panel beside the sidebar, the page on a narrow screen, the unread count, opening one on its tab and entry, mark all as read) | merged 26 Dec 2026 |
| 22 | #199 `react/pages-3` | `react/pages-2` | Unit 5: the dashboard (number cards, line, bar and donut charts drawn as plain SVG, the period and user filters, Refresh, Reset to Default for a System Manager) | merged 26 Dec 2026 |
| 23 | #200 `react/pages-4` | `react/pages-3` | Unit 5: the getting-started checklist and Help (Vue's panel, banner and help centre), Vue's Invalid Page inside the shell, `/not-permitted`, the `/leads`-style addresses, `/welcome` as Vue's page | merged 26 Dec 2026 |
| 24 | #201 `react/pages-5` | `react/pages-4` | Unit 5's review fixes: Mark all as read shows at once and reads the list once; a record name in an address is always its own record type's route; the dashboard's Refresh follows the filters shown | merged 26 Dec 2026 |
| 25 | #202 `react/settings-1` | `react/pages-5` | Unit 6: the settings menu by role as Vue's, `/settings`, a hidden page's address goes to the user's first page, ERPNext removed; General, Dashboard (new), Brand with uploads, Home Actions as the user menu's rows | merged 26 Dec 2026 |
| 26 | #203 `react/settings-2` | `react/settings-1` | Unit 6: Profile as Vue's (the name on one line, Emails & Signature, the password row), Preferences (language and time zone), Defaults (System Settings); the signature no longer copies the composer's wrapped signature into the user's own | merged 26 Dec 2026 |
| 27 | #204 `react/settings-3` | `react/settings-2` | Unit 6: Users as Vue's (roles, remove, the New menu), Add Existing User, the Invite User page with its pending list, the Sales Hierarchy tree (enable, add, drag to move, three ways to remove); a fix to the browser script's password steps | merged 26 Dec 2026 |
| 28 | #205 `react/settings-4` | `react/settings-3` | Unit 6: Email Accounts as Vue's (the cards, Add with the six services, Edit), Email Templates (list, New, Edit, Duplicate, Delete, the Enabled switch, the composer's Create), Telephony (the user's default medium, the Twilio and Exotel pages for managers); two fixes to the browser script (a call card's click, a page's session before a full load) | merged 26 Dec 2026 |
| 29 | #206 `react/settings-5` | `react/settings-4` | Unit 6: Assignment Rules (list, priority, enable, Duplicate, Delete, the rule view with schedule and assignees) and SLA Policies (list, switch, Duplicate, Delete, the policy view with priorities, working hours and the holiday list picker) as Vue's, without New and with conditions shown read-only (decision 4); the old pending `settings` script group retired; one fix to the browser script (the composed email's bold words) | merged 26 Dec 2026 |
| 30 | #207 `react/settings-6` | `react/settings-5` | Unit 6, the review's fix: the getting-started panel is not drawn on settings pages and comes back as it was on leaving them; the review's results in this file | merged 26 Dec 2026 |
| 31 | #209 `react/realtime-1` | `react/settings-6` | Unit 7: the socket client's tests ported from Vue with three fixes (a closed client stays closed, no socket address in the console, a new client for each user); an open lead or deal follows its comment, attachment, communication and WhatsApp events; live bell; bulk delete progress; the `realtime-events` browser group | merged 26 Dec 2026 |
| 32 | #210 `react/realtime-2` | `react/realtime-1` | Unit 7: the Exotel call panel in Vue's states (an incoming call for the signed-in user, ringing, in progress with its timer, ended with its duration, not answered), the popup and the pill, dragging, the contact lookup with its Deal or Lead button, a note and a task saved with one Save and changed with Update; the `realtime-call-panel` browser group | merged 26 Dec 2026 |
| 33 | #211 `react/realtime-3` | `react/realtime-2` | Unit 7: placing a call (one `makeCall` for the whole app through the call panel, which opens reading "Calling..."; the call buttons on the lead, deal and contact, the kanban card's menu, the Activity tab's New menu and the Calls tab's two-way button, offered only while Exotel is enabled and Twilio is not the default medium); the Unit 7 review's fixes (a new incoming call shows over a call already showing; no call offered where Vue would use Twilio; the call groups fail when the provider switches are wrong); the `realtime-calling` browser group; the old pending `realtime` group removed | merged 26 Dec 2026 |
| 34 | #213 `react/permissions-1` | `react/realtime-3` | Unit 8: the inventory of who may do what, control by control (`docs/react/PERMISSIONS.md`), and the shared helpers (a record's permissions, the role checks, showing a refusal). No screen changed | merged 26 Dec 2026 |
| 35 | #214 `react/permissions-2` | `react/permissions-1` | Unit 8: the lists. Make Public offered to Administrator and holders of Sales Manager; every refusal on the list screens shown through one helper in the backend's words; the `permissions-lists` browser group; the Preferences time-zone step of the script made steady | merged 26 Dec 2026 |
| 36 | #215 `react/permissions-3` | `react/permissions-2` | Unit 8: the records. A record's write controls follow its permissions route (read-only or not offered without write); refusals on the record screens shown through the shared helper; bulk Assign To closes on a refusal; the permissions route asked together with the record; the `permissions-records` browser group | merged 26 Dec 2026 |
| 37 | #216 `react/permissions-4` | `react/permissions-3` | Unit 8: the activities. A record's controls enabled while its permissions load (your decision); the template picker's Create for a System Manager only; the call panel's Deal / Lead button only for a record the user can open; refusals on activities through the shared helper; the `permissions-activities` browser group | merged 26 Dec 2026 |
| 38 | #217 `react/permissions-5` | `react/permissions-4` | Unit 8: settings and the shell. Remove on Users only where the backend allows it; Add Account for a System Manager; email templates read-only for everyone else; assignment rules a read-only list for a Sales Manager; refusals on the settings pages through the shared helper; the `permissions-settings` browser group | merged 26 Dec 2026 |
| 39 | #218 `react/permissions-6` | `react/permissions-5` | Unit 8: the unit review's fixes. Only a refusal locks a record; uploads from the composer and comment box follow write; backend sentences as plain text keep what is not a tag; a template opened read-only is read-only throughout; empty states invite an add only where it is offered; VUE_DIVERGENCES 76 | merged 26 Dec 2026 |
| 40 | #219 `react/gaps-1` | `react/permissions-6` | Unit 9: the gap list, `docs/react/GAPS.md` (what React still lacks against the Vue app as it is now, with sizes; the backend addresses only Vue calls; what Vue changed since 24 Aug 2026); stale entries of VUE_DIVERGENCES corrected. No screen changed | merged 26 Dec 2026 |
| 41 | #220 `react/dates-1` | `react/gaps-1` | After the outside review: dates and times follow the system's Date Format and Time Format and the user's Time Zone (GAPS R17, R18), with date, date-and-time and time boxes of the Vue kind (R8) in forms, the side panel, grids, filters, quick filters, Bulk Edit, the call panel, the dashboard range and SLA policy dates | merged 26 Dec 2026, last, with this status |

## What is verified, and as which user

**Verified** means opened in a browser on a running `backend_v2` and exercised.

| Milestone | Screen or flow | Administrator | Sales Manager | Sales User |
|---|---|---|---|---|
| `setup-1` | The app loads; a signed-out visitor lands on the login screen; `backend_v2` answers through the dev proxy | verified | verified | verified |

| `transport-1` | Sign in through the form and land in the shell with the user shown | verified | verified | verified |
| `transport-1` | Stay signed in across a reload | verified | verified | verified |
| `transport-1` | A refused access token: one refresh, the request replayed, the refresh token rotated (six requests refused at once still make one refresh) | verified | verified | verified |
| `transport-1` | Sign out: back to login, tokens and the file cookie cleared, the old refresh token refused, a protected address sends to login | verified | verified | verified |
| `transport-1` | A wrong password shows `Invalid login credentials`; a disabled account shows `User disabled or missing` | verified (throwaway account) | same form | same form |
| `transport-2` | Change-password dialog: opens from Profile; the backend's refusal of new = current is shown; nothing changes | verified | verified | verified |
| `transport-2` | Invitation link → choose a password → signed in; forgot password → emailed link → new password → signed in; change password; a wrong current password and a used link show the backend's sentence | verified once, with a throwaway invited user (a Sales User) | | |
| `transport-3` | The shell after sign-in: lands on the leads list; every request answered 200; sidebar entries in Vue's order; user menu (Apps, Settings, About, Log out); collapse kept across reload; drawer on a narrow screen | verified | verified | verified |
| `transport-3` | A private file loads with the file cookie and is refused without it | verified | verified | verified |
| `transport-3` | An expired access token in an open tab: navigation stays in the app, one refresh, requests replayed; on a reload the login page shows, as in Vue | verified | verified | verified |
| `transport-3` | A `redirect` value pointing off the app is ignored after sign-in; an in-app one is followed | verified | verified | verified |
| `transport-3` | All of Unit 1 again in one run at the last commit (42 / 26 / 26 steps) | verified | verified | verified |
| `lists-1` | Leads list: the rows the user may see (40 / 40 / 22 of 40 test leads; a Sales User sees leads they own or are assigned), default columns, cells as Vue draws them | verified | verified | verified |
| `lists-1` | Sort and filter in the URL, kept across reload and back; quick filters; add, remove, resize and reset columns, kept across reload; page sizes and Load More; the Like column | verified | verified | verified |
| `lists-1` | A row opens the lead's address; Create Lead: Vue's "First Name is mandatory", the backend's sentence for a bad email, then the new lead opens | verified | verified | verified |
| `lists-2` | Deals, Contacts, Organizations, Tasks, Notes, Call Logs: the rows the user may see (a Sales User 3 of the 9 test deals, every row of the other five lists), default columns (Notes: cards), cells as Vue draws them, one sort, one filter in the URL through a reload | verified | verified | verified |
| `lists-2` | A row opens a deal, contact or organization, or a call's dialog; Create Deal (switches, the backend's refusal, the deal opens), New Contact, New Organization, Create Task, Create Note (then Delete from its card), Create Call Log, each with a refusal in the backend's words | verified | verified | verified |
| `lists-3` | Saved views on Leads and Deals: create from a filter and sort, reopen after a reload, edit the name, duplicate, pin (sidebar), delete with Vue's confirmation; Save Changes through the Edit View dialog writes once and the view reopens with it | verified | verified | verified |
| `lists-3` | Make Public / Private, and the view in everyone's Public Views | verified | verified | not offered, and the server refuses it (verified); sees a public view with Duplicate only (verified) |
| `lists-3` | A column and filter change on a public view waits for Save Changes | | verified | |
| `lists-3` | Set As Default on a standard view decides where `/` lands; a sort or column on the standard list is kept for that user and not seen by another; Group By with Vue's sections and collapse | verified | verified | verified |
| `lists-4` | Kanban on Leads and Deals: the columns with the cards the user may see (a Sales User only their own); a card dragged to another column changes the record's status and stays after a reload; cards and columns reordered and kept; Kanban Settings (title field, card fields) kept; a card opens its record | verified | verified | verified |
| `lists-4` | A deal dragged to Lost is refused for want of a lost reason: the backend's sentence shows and the card goes back | verified | verified | verified |
| `lists-4` | Column colour, delete a column and add it back, a column's "+" opening Create with that status (tester's own steps) | verified | verified | verified |
| `lists-5` | Leads: select rows, the banner and its actions; Bulk Edit (and the records the server did not update are named); Assign To; Clear Assignment; Convert to Deal; export of selected rows as CSV and of all rows as Excel | verified | verified | verified |
| `lists-5` | Delete: one lead through its linked notification; three together; twelve queued to the worker with the outcome arriving and the list refreshed; three deals | verified | verified | verified |
| `lists-5` | Refusals shown item by item: a task its assignment notification names; a contact someone else created | verified (task) | verified | verified |
| `lists-5` | All of Unit 2 in one run at the last commit (120 / 118 / 118 steps), served by itself | verified | verified | verified |
| `records-1` | Lead record: opens from the list with the API's values; a text field, a Select and a Link save and survive a reload; an empty mandatory field and a bad email show their messages and change nothing; status change, and a lost status asks for a reason | verified | verified | verified |
| `records-1` | Assign and unassign another user; like and unlike; a comment with an @ mention (the other user is notified); stored hostile HTML in a comment renders inert; Convert to Deal lands on the new deal; Delete through the linked documents; a missing lead shows "Document not found" | verified | verified | verified |
| `records-1` | Another user's lead | opens | opens | refused: "Error occurred", the backend's sentence, no lead data (verified) |
| `records-2` | Deal record: opens with the API's values; text, Select, Link, Currency, Percent and Date fields save and survive a reload; status to Won; Lost asks for a reason, refuses an empty one, saves with one, and the backend's refusal shows when the reason is cleared | verified | verified | verified |
| `records-2` | A deal's contacts: add an existing one, add a new one, set primary, remove, "Contact Already Added"; organization changed by search and by New Organization, and opened from the arrow; the SLA section on a deal and a lead; assign, comment; Delete lists the linked task and note, unlinks them and deletes the deal; a missing deal | verified | verified | verified |
| `records-2` | Another user's deal | opens | opens | refused: "Error occurred" (verified) |
| `records-3` | Contact record: opens with the API's values; fields save and survive a reload; an email and a mobile number are refused by Vue's check, then added, made primary, edited and deleted; the Deals tab with its count, a row opens the deal; an image uploaded (sent private), shown, removed; delete through the dialog | verified | verified | verified |
| `records-3` | Organization record: fields save; Deals and Contacts tabs with counts, rows open; logo upload; an address created from the Address field and edited; rename through Organization Name (address, title and deals follow); the Address form from inside New Contact | verified | verified | verified |
| `records-3` | Deleting an organization that has a deal: the dialog lists it, Unlink All, then Delete | verified | verified | verified with the user's own deal; with a deal the user cannot see, the backend's refusal shows (verified) |
| `records-4` | Products on a lead and a deal: rows added and edited (Edit Row), amounts and totals on screen equal the arithmetic before saving and the API's stored numbers after a reload; a quantity change, a row deleted, all rows deleted, rows reordered by drag; a row without a Product Name is refused with the backend's message and nothing typed is lost | verified | verified | verified |
| `records-4` | A deal's probability follows the status (Negotiation 70, Ready to Close 90) on screen and in the API; with forecasting on, the backend's refusal for a missing expected value shows, then the change goes through | verified | verified | verified |
| `records-4` | Currency and Percent shown formatted (`$ 125,000.00`, `35.000%`); the like button named Like / Unlike; a lead's image uploaded private; long titles on contact and organization end in an ellipsis | verified | verified | verified |
| `records-4` | All of Unit 3 in one run at the last commit (81 / 77 / 77 steps) | verified | verified | verified |
| `records-5` | A comment sent closes the box; a closed box keeps its text until a reload; a refused comment closes the box and keeps the text; `.ico` refused as a lead's image; the Data tab shows an owner as a person; two quick edits both hold; a status picked in the side panel sends the probability and Lost opens the dialog | verified | verified | verified |
| `records-5` | All of Unit 3 again in one run at the last commit (85 / 81 / 81 steps) | verified | verified | verified |
| `activities-1` | Emails on a lead and a deal: the empty state; compose with To (prefilled, typed, searched), Cc, Bcc, subject, formatted text and a file; an invalid address refused; Send closes the box and the email is in the thread **and was received by the local mail catcher as written** (Bcc only in the envelope) | verified | verified | verified |
| `activities-1` | A saved template rendered for the lead and sent; a received email in the thread and the Activity feed; Reply and Reply All prefilled, sent and received; Discard; a closed box keeps its text until a reload | verified | verified | verified |
| `activities-1` | A hostile received email is inert: no script, handler, `javascript:` link, form or frame survives, the frame allows no script, clicking its link does nothing | verified | verified | verified |
| `activities-1` | With no outgoing account, Send shows the backend's sentence | verified | verified | verified |
| `activities-2` | Tasks on a lead and a deal: the empty state; New Task with every field, the row shows them; status changed from the row; Edit Task loads and Update sends only what changed; the backend's refusal for an empty title shows in the dialog; Delete asks first | verified | verified | verified |
| `activities-2` | A task assigned to someone else notifies them, and its delete is refused with the backend's sentence (recorded upstream bug 62) | verified | verified | verified |
| `activities-2` | Notes: create with formatted text, edit, delete; hostile HTML stored in a note renders inert | verified | verified | verified |
| `activities-2` | Calls: Log a Call (an invalid duration shows Vue's message; `1m 5s` is stored as 65), the card, the recording player without fetching anything, the detail, a note and a task added to the call, the call log edited | verified | verified | verified |
| `activities-2` | The Tasks, Notes and Call Logs pages open the same dialogs; the list pages run again (75 / 71 / 71 steps with this milestone's group) | verified | verified | verified |
| `activities-3` | Attachments on a lead: the empty state; the upload dialog; several files chosen, one made public, uploaded; rows with previews and badges agree with the API; a private file loads signed in and is refused (403) without the file cookie, a public one loads without; Make Public / Make Private; Delete | verified | verified | verified |
| `activities-3` | An uploaded SVG carrying script is only ever an image and nothing runs; a blocked type and an oversize file are skipped with Vue's warnings; a link the backend refuses shows its sentence; a web link is stored and nothing fetches it | verified | verified | verified |
| `activities-3` | A picture pasted into a comment is uploaded and shown; the profile photo set (it shows in the settings list, the users list and on the user's avatars) and removed; a deal lists the file of the lead it came from and Delete removes it | verified | verified | verified |
| `activities-4` | WhatsApp switched off (how the backend ships): no WhatsApp tab on a lead or a deal and no entry in the New menu | verified | verified | verified |
| `activities-4` | WhatsApp switched on for one local run: a text sent with Enter is stored and drawn (formatting kept, script dropped); Reply quotes the original and the quote scrolls to it; a reaction, and a second one replacing it; an image and a document uploaded and drawn; an incoming message with hostile HTML drawn inert on the other side; a deal lists its lead's messages and sends through its own route; the template picker shows "No Templates Found" | verified | verified | verified |
| `activities-4` | All of Unit 4's browser groups in one run at the last commit, WhatsApp off (83 / 79 / 79 steps) | verified | verified | verified |
| `activities-5` | An SVG-style link in an email is no longer a link and clicking it leaves the frame where it was; a stored web link gets an icon and nothing is fetched for it; no FROM row for a user without email accounts; the same file attached twice gives two chips, one removable; ordinary requests still work after the groups that block some | verified | verified | verified |
| `activities-5` | All of Unit 4's browser groups again at the last commit (83 / 79 / 79 steps) | verified | verified | verified |
| `pages-1` | Tasks page: a row and a kanban card open Edit Task, Update saves; a column's "+" creates with that status; `?open=<name>` opens the task, and a task that does not exist shows the backend's sentence with Update disabled | verified | verified | verified |
| `pages-1` | Notes page: a card opens Edit Note; Delete from its menu; `?open=`. Call Logs page: a row opens Call Details; Add Note, Add Task, Edit Call Log; Create Lead from a call that belongs to no record opens the new lead with the number, and the call is linked to it | verified | verified | verified |
| `pages-1` | List ⇄ Kanban ⇄ Group By through the view picker on Leads, Deals and Tasks, also with Back and Forward and with fast clicks: each view draws its own data, no error | verified | verified | verified |
| `pages-2` | Notifications: the sidebar count equals the API's; the entry opens the panel with the newest first; a mention opens the lead with the comment in view and is marked read; a task's assignment opens the Tasks tab; the panel closes on Escape, an outside click, its entry and its button; Mark all as read; the page on a narrow screen; a name carrying HTML draws inert | verified | verified | verified |
| `pages-2` | A notification whose record is gone opens "Document not found" | verified | verified | verified |
| `pages-2` | A notification for a record the user may not read | | | "Error occurred" with the backend's sentence, no lead data (verified) |
| `pages-3` | Dashboard: the number cards and nine charts show the backend's figures; a period preset and a custom range ask again and redraw; Refresh; at 1024 and 600 px every chart stays in its card, nothing scrolls sideways, no value is cut, no axis title overlaps another | verified | verified | verified |
| `pages-3` | Dashboard's user filter | picks any user (verified) | picks a sales user (verified) | no filter; the backend gives their own figures whatever is asked (verified) |
| `pages-3` | Edit → Reset to Default puts the stored layout back | verified | no Edit; the backend refuses the reset (verified) | no Edit; refused (verified) |
| `pages-4` | Getting started: the panel opens after sign-in; creating a lead, a comment, a task and a note each tick their step on screen and in the stored list; Skip and Reset of a step; minimise, close, reopen; a reload keeps the ticks; Skip all, "You are all set", Help with the help centre and its search; Reset onboarding steps | verified (9 steps) | verified (9 steps) | verified (8 steps, no "Invite your team") |
| `pages-4` | An unknown address shows "Invalid page or not permitted to access" inside the shell, also at 600 px; `/leads`, `/deals`, `/tasks`, `/leads/view/zzz` land on their lists; a record that does not exist says "Document not found"; signed out, an unknown address lands on the login page | verified | verified | verified |
| `pages-4` | A lead the user may not read | | | "Error occurred" with the backend's sentence, no lead data (verified) |
| `pages-4` | A signed-in user with no CRM role sees Access Denied at `/not-permitted` from any address | by the browser script, as a throwaway user | | |
| `pages-5` | Mark all as read: the badge and dots are gone under 0.1 s after the backend answers, with 2 inbox reads (before: about 300 reads and 7 s) | by the browser script (1 unread; none of its own) | verified (149 unread) | verified (154 unread) |
| `pages-5` | `/tasks/view?open=../leads/<lead>` (also spelled `%2e%2e`) and the same on Call Logs: no dialog, the parameter leaves the address, no request names the lead; `?open=<task>` still opens Edit Task | verified | verified | verified |
| `pages-5` | Dashboard: Refresh with Custom Range chosen and no dates asks with no dates | verified | verified | verified |
| `settings-1` | The settings menu shows Vue's groups and items for the role; `/settings` lands on Profile; `/settings/erpnext` is the invalid page; no ERPNext, WhatsApp or Lead Syncing entry | all items (verified) | all but Defaults; `/settings/defaults` goes to Profile (verified) | Profile, Preferences, Templates, Telephony; `/settings/users` and `/settings/general` go to Profile with no General content (verified) |
| `settings-1` | General: a switch and a select save at once with Vue's toasts and keep after a reload. Brand: the name and an uploaded logo show in the sidebar at once, and to the other two users; Remove. Home Actions: a row added shows in the user menu and opens its address; removed | verified | verified | not offered; `PATCH /api/v1/crm-settings/` refused with 403 "No permission for FCRM Settings FCRM Settings", and no `access_key` in their read (verified) |
| `settings-1` | Dashboard settings: with no currency, Update shows "Please select a currency before saving." (by hand); the currency confirmation, the provider and the access-key sentence, Update (browser script, which sets a currency and unsets it) | verified | verified | not offered |
| `settings-2` | Profile: the name edited on one line (Esc saves nothing; Enter or Ctrl+S saves, stored as first word and the rest), the Password row opens the dialog. Emails & Signature: a signature with bold text saved once, not nested after more saves, shown in the composer on a lead; the profile pages never read the composer's signature route; the Add Email picker | verified (picker empty: no outgoing account exists; the script adds and removes a row) | verified (picker empty, as the backend lists them no account) | verified (same) |
| `settings-2` | Preferences: a time zone and a language saved with Vue's toast and a reload; no text changes with the language | verified | verified | verified |
| `settings-2` | Defaults: a field changed, saved with Vue's toast and kept | verified | no item; `/settings/defaults` goes to Profile with no System Settings request (verified) | same (verified) |
| `settings-3` | Users: the list without Administrator, role labels, the New menu, Remove asks for confirmation; a role change, a removal and Add Existing User on throwaway users (browser script) | verified (offered Admin, Manager, Sales User) | verified (offered Sales User only; the backend refuses the other two with its own sentence) | no item; `/settings/users` goes to Profile (verified) |
| `settings-3` | Invite User: an existing user and an already invited address give Vue's sentences; Send Invites shows the toast, empties the box and lists the pending row with its role; the row deleted | verified (invites as any role) | verified (Sales User only) | no item; the backend answers 403 "Not permitted" (verified) |
| `settings-3` | Sales Hierarchy: the empty state and Enable; Disable with its confirmation; the tree, Add Users, drag to move, move to top level, the three ways to remove (browser script, on throwaway users) | verified | Enable offered, no Disable; the tree read-only (verified) | no item (verified) |
| `settings-3` | A newly invited user changes their password with the getting-started panel open (browser script) | verified, as a throwaway user | | |
| `settings-4` | Email Accounts: the list or its empty state, Add Account with six services (no Frappe Mail), the form's four sentences in order with no request sent; an account stored by the script shown as a card and edited (browser script) | verified; Create with real credentials not run (`OWNER_TASKS.md` 3) | the page and the form offered; Create refused with the backend's "Not permitted" (verified) | no item; the address goes to Profile (verified) |
| `settings-4` | Email Templates: the list, New with its two sentences, create, edit, the Enabled switch both ways, Duplicate (" - Copy", off), Delete behind Confirm Delete; search, the For filter and Load More above ten rows (browser script) | verified | all offered; a save and the switch refused with the backend's sentence, nothing stored (verified) | as the Sales Manager (verified) |
| `settings-4` | The composer's template picker: Create opens New Template with For set to the record's type | verified | | |
| `settings-4` | Telephony: Default Medium, "Not Saved", Update makes the user's row ("Document created successfully"), cleared again ("Document updated successfully") | verified | verified | verified; no Integrations section |
| `settings-4` | Twilio and Exotel pages: the disabled state and Enable, the fields, token boxes of the password kind that open empty, Discard Changes; Enable, Update, Disable and Refresh Apps with the provider switches off (browser script, records put back) | verified | verified | not offered (verified) |
| `settings-4` | The three pages and the Twilio page at 600 px: no sideways scroll | verified | | |
| `settings-5` | Assignment Rules list: the row, no New, the priority select ("Assignment rule priority updated", kept after a reload), the enable switch both ways, the refusal for a rule with no users (browser script) | verified | the list and its controls are shown; a priority change is refused with "No permission for Assignment Rule …" and the select goes back (verified) | no item; the address goes to Profile (verified) |
| `settings-5` | The rule view: the fields, schedule, assignees, both conditions read-only; edit and Save, "Description is required" with nothing saved, Unsaved Changes and Go Back, the assignee picker (add, save, remove), rename (browser script) | verified | the backend's refusal sentence in place of the form (verified) | not offered |
| `settings-5` | Assignment rule Duplicate (the copy opens) and Delete behind Confirm Delete | verified | refused by the backend (browser script) | not offered |
| `settings-5` | SLA Policies list: the row, no New, the switch both ways, the search from ten policies on (browser script), Duplicate (never default, the copy opens), Delete | verified | list verified; switch, Duplicate and Delete by the browser script | no item; the address goes to Profile (verified) |
| `settings-5` | The SLA policy view: the fields, conditions read-only, Valid From, the priorities table and its modal ("Response time is required"; `2 hours` saved and shown after a reload), the working-hours table and Edit Workday ("End time must be after start time"), the holiday list picker | verified | verified (the priority change was made as this user) | not offered |
| `settings-5` | Both lists and both views at 600 px: no sideways scroll | verified | lists and the SLA view by the browser script's screenshots | |
| `settings-6` | The getting-started panel: shown on Leads, absent on every settings page tried, back and still minimised on leaving; Add Account's Create button uncovered at 1440 by 900; "Setup your password" still opens its dialog and "Invite your team" still goes to Invite User | verified | verified | verified (no Invite step for this user) |
| `realtime-1` | A comment made by another user shows on the open lead without a click (two browsers at once; about a quarter of a second) | verified | verified | verified |
| `realtime-1` | A mention raises the Notifications badge by one without a click and heads the panel | verified | verified | verified |
| `realtime-1` | An attachment added by another user shows on the open lead's Attachments tab without a click | verified | verified | verified |
| `realtime-1` | A comment on another lead changes nothing on the open one and causes no request | verified | verified | verified |
| `realtime-1` | After sign-out the page stays on sign-in and receives no further socket frame; no socket address in the console during the run | verified | verified | verified |
| `realtime-1` | Bulk delete of 11 leads: progress, then "Deleted all documents successfully" and an empty list; an `assignments` event published from the backend's shell refreshes the assignees; an event still arrives on a socket whose access token has expired (browser script) | verified | verified | verified |
| `realtime-2` | An incoming call for this user opens the panel (status, number, the looked-up name) within a second; another user's call and a call with Exotel off open nothing (browser script, events published from the backend's shell) | verified | verified | verified |
| `realtime-2` | Ringing, in progress (the timer moves), ended (the duration, the X); another call's event meanwhile changes nothing; the pill and back; not answered (browser script) | verified | verified | verified |
| `realtime-2` | A note and a task with one Save (two requests, both linked to the call log), then Update (still one of each); the task's assignee picked, readable on the dark panel, and saved (browser script) | verified | verified | verified |
| `realtime-2` | By hand: a caller who is a lead shows the lead's name and a Lead button that opens that lead with the panel still showing | verified | verified | verified |
| `realtime-2` | By hand: the popup dragged by its header moves exactly as far as the mouse (300 px left, 150 px up) | verified | verified | verified |
| `realtime-2` | By hand: a task with every field (title, description, Todo, High, assignee, due date) saved with one request and read back through the API; an edit then Update leaves one task | verified | verified | verified |
| `realtime-2` | By hand: a save the backend refuses (no call log for that call) toasts its sentence, keeps the note and the Save button | verified | verified | verified |
| `realtime-2` | By hand: the app loaded at 390 px wide shows the popup inside the window and minimises it | verified | verified | verified |
| `realtime-3` | With Exotel off (the backend's own answer) no call button is offered on the lead, the deal, the contact, the kanban card's menu, the Activity tab's New menu or the Calls tab (browser script and by hand) | verified | verified | verified |
| `realtime-3` | With Exotel answered on in the browser: the lead's, the deal's (its primary contact's number) and the contact's call buttons each send one request with the right number and the panel reads "Calling..."; events for that call move it to ringing, in progress (the timer counts) and ended (browser script and by hand; every call request answered in the browser, none in the backend's log) | verified | verified | verified |
| `realtime-3` | Vue's sentences with no request and no panel: "Please set a mobile number to make calls", "No Primary Contact Set", "No Mobile Number Set"; Make a Call with no number sends no `to_number` (browser script) | verified | verified | verified |
| `realtime-3` | The kanban card's "+" menu, the Activity tab's New menu and the Calls tab's button (Log a Call, with a menu that turns it into Make a Call) each place the call (browser script and by hand) | verified | verified | verified |
| `realtime-3` | A refused call shows the backend's sentence as a toast and opens no panel (browser script and by hand) | verified | verified | verified |
| `realtime-3` | By hand: a note typed on a placed call is saved to that call's log with one request | verified | verified | verified |
| `realtime-3` | By hand: a second call placed over a showing one replaces it with an empty note; the earlier unsaved note is nowhere on the page | verified | verified | verified |
| `realtime-3` | Review fix: with an ended call minimised to the pill, a new incoming call for this user opens the popup with the new caller and an empty note; another user's incoming call changes nothing (browser script and by hand) | verified | verified | verified |
| `realtime-3` | Review fix: with Exotel and Twilio both on and Twilio the default medium, no call is offered anywhere; with Exotel the default the button is back (browser script and by hand) | verified | verified | verified |
| `realtime-3` | By hand: at 390 px wide a call placed from the lead's header shows the popup inside the window; it minimises, restores and closes | verified | verified | verified |
| `permissions-2` | The saved view's menu offers Make Public (browser script, tester's run) | verified: offered | verified: offered | verified: not offered |
| `permissions-2` | A System Manager who does not hold Sales Manager is not offered Make Public (a throwaway account, once per run) | — | — | — (verified as that account) |
| `permissions-2` | A refused bulk action shows the backend's sentence: Clear Assignment on a lead moved out of reach; Delete of contacts made by someone else, as "Bulk Operation Failed" with a line per contact | nothing to refuse | verified (contacts) | verified (lead) |
| `permissions-2` | Kanban: a deal dragged to Lost shows "Please specify a reason for losing the deal." and the card returns | verified | verified | verified |
| `permissions-2` | By hand: bulk Assign To on the user's own lead succeeds | not tried | not tried | verified |
| `permissions-3` | Delete on a contact Administrator made (browser script, tester's run); the Sales User's own contact offers it | verified: offered | verified: not offered | verified: not offered; own contact offered |
| `permissions-3` | A deal without write, the answer replaced in the browser: fields, grid, Save and status read-only; no contacts +, no upload, Assign To opens nothing. The same deal with the backend's answer has them all | verified | verified | verified |
| `permissions-3` | A refused save and a refused bulk Assign To show the backend's sentence; the bulk dialog closes | nothing to refuse | nothing to refuse | verified |
| `permissions-3` | By hand: an allowed edit on the Data tab saves with "Document updated successfully" | not tried | verified | not tried |
| `permissions-3` | The full browser script at the last code commit, run by the supervisor: 484 / 443 / 408 steps, none failed | verified | verified | verified |
| `permissions-4` | The email composer's template picker: who is offered Create | verified: offered | verified: not offered | verified: not offered |
| `permissions-4` | A refused comment and a refused attachment Delete show the backend's sentence | nothing to refuse | nothing to refuse | verified |
| `permissions-4` | Call panel: the Lead button shows for a lead the user can open and not for one they cannot (event and lookup answered in the browser) | verified | verified | verified |
| `permissions-4` | A record's status dropdown is never drawn disabled on a load (script: 600 ms from first draw; by hand: five reloads) | verified (script) | verified (script) | verified (script and by hand) |
| `permissions-4` | By hand: a status change saves; a comment posts; the lead offers Delete to the manager | not tried | verified (Delete, status enabled) | verified (status, comment) |
| `permissions-4` | The full browser script at the last code commit, run by the supervisor: 490 / 449 / 415 steps, none failed | verified | verified | verified |
| `permissions-5` | Users: Remove offered on every row to Administrator; to the Sales Manager not on her own row nor a System Manager's (script and by hand) | verified | verified | does not see the page (verified) |
| `permissions-5` | Email accounts: Add Account | verified: offered | verified: not offered | does not see the page |
| `permissions-5` | Email templates: New, menu and Save for Administrator; a read-only list and no Save for the others | verified | verified | verified |
| `permissions-5` | Assignment rules: the full list; a read-only list for the Sales Manager | verified | verified | does not see the page |
| `permissions-5` | A refusal on Users still shows the backend's sentence (the account changed behind the open page) | verified | verified | none can be met |
| `permissions-5` | The full browser script at the last code commit, run by the supervisor: 497 / 455 / 422 steps, none failed | verified | verified | verified |
| `permissions-6` | By hand, the permissions request aborted: the lead's status stays enabled and a change saves; no Delete | not tried | not tried | verified |
| `permissions-6` | By hand, the permissions request answered 403 in the browser: status disabled, no paperclip in the comment box, no Convert, no Delete; with nothing intercepted all are back | not tried | not tried | verified |
| `permissions-6` | A template opened read-only: fields disabled, no editor toolbar, nothing can be typed (browser script) | not applicable | verified | verified |
| `permissions-6` | Email Accounts' empty state reads "No Email Accounts Found" only where Add Account is not offered | not applicable | verified | does not see the page |
| `permissions-6` | The full browser script at the last commit, run by the supervisor: 497 / 455 / 422 steps, none failed | verified | verified | verified |
| `dates-1` | Browser group `dates` (browser in Kolkata, user in New York, system UTC, formats changed): a task's due time in the list and its dialog; saving untouched keeps the stored instant; picking and typing store the right instant; a deal's Closed Date in the side panel and Data tab without a day's shift; `between`, `=` and a quick filter; the defaults after everything is put back | verified | verified | verified |
| `dates-1` | By hand: Time Zone set in Preferences (Auckland) and formats `dd.mm.yyyy`, `HH:mm` set in Settings; list, timeline, Notes, Call Logs and Tasks tooltips in the user's zone; the task box shows and stores the right instant when typed; calendar's previous, next, Now and Clear by mouse and by keyboard; a `between` filter; everything put back | verified | verified | verified |
| `dates-1` | By hand: a format saved in Settings shows in an open app without a reload; a deal's Closed Date typed, stored as that day, shown the same after a reload | verified | not tried | not tried |
| `dates-1` | The full browser script at the last commit, run by the supervisor: 511 / 468 / 435 steps, none failed | verified | verified | verified |

For `setup-1` the three runs are the same signed-out page: nobody signs in until Unit 1.

## What is not verified

**`react/dates-1`:** not seen in a browser, unit tests only: the Time field and date cells in
a grid (no layout here has one), a system zone other than UTC, a 12-hour Time Format, and the
two clock-change hours. No picture shows the Tasks list's time in full (the column cuts it;
the tooltip was read by hand). In the calendar, Tab from the box leaves it; the calendar is
reached with the Down arrow. As in Vue: a `between` filter's days are the system zone's days,
and the dashboard's "Last 7/30/90 Days" count the browser's days. Entry 77's sentence on how
the Vue app reads `backend_v2`'s times comes from reading frappe-ui, not from running Vue.
The unit-style review by a fresh reviewer was not run for this single milestone.

- In the shell, with unit tests only because the seed gives nothing to show: Public and
  Pinned views in the sidebar, the unread badge, a brand logo or name, Clear Demo Data, Help
  (after onboarding), a saved default view as the landing page (Unit 2 exercises it), the
  per-name user lookup for an owner who is not a CRM user. The "Access Denied" page for a
  signed-in user without a CRM role was seen once by the builder, not by the tester.
- When the welcome steps count as done (Getting started versus Help) follows the builder's
  reading; the rule lives in frappe-ui, which is not in this repository (VUE_DIVERGENCES 20).
- A successful password change for the three seed users themselves; it was done as a
  throwaway invited user.
- Accepting an invitation for an address that already has an account, an expired link, the
  rate-limit sentences on the password pages, the lockout (403) sentence: written, not
  exercised.
- The browser script's `--mail-log` way of reading emails: unit-tested only.
- The password steps spend the backend's hourly request limits (20 set-password calls and 10
  invitation acceptances an hour from one address, 5 password changes in 5 minutes): a few
  runs in an hour fail with the backend's rate-limit answer. In this session the local
  counters were cleared before each recorded run.
- In the Leads list: saved views, Group By, Kanban and bulk actions (later milestones); the
  lead's record screen behind a row (Unit 3); Customize Quick Filters was only checked to be
  offered to managers and not to a Sales User.
- Create Deal submitted empty makes a deal with no organization or contact, as Vue's modal
  does (it requires only the status); seen by the tester, left as Vue has it.
- Kanban: the Tasks board was only opened empty (Administrator); Load More inside a column,
  Reload Columns, and the card's "+" menu (New Note, New Task, Make a Call) were not run.
  Dragging does not start from a touch screen (browser drag events; a library would be
  needed: VUE_DIVERGENCES 5). The board's column dots follow Vue's list of colours by
  position, not the statuses' own colours; the Unit 2 review is asked to confirm that is
  what Vue shows.
- Views: opening a view by its name in the address, and the Deals list's view actions beyond
  create and reopen, have unit tests or the Leads run only. Kanban settings on a view are
  `lists-4`. React sets no browser-tab title on any screen (VUE_DIVERGENCES 37).
- In the other six lists: group by, kanban, saved views and bulk actions (later milestones); the
  dialogs a task, a note or a call log opens (Unit 5); the record screens behind deal, contact
  and organization rows beyond opening without an error (Unit 3).
- On the record screens: the Emails, Calls, Tasks, Notes, Attachments and WhatsApp tabs
  (Unit 4); Make a Call (Unit 7); "Delete All" in the delete dialog (the runs used "Unlink
  All"); the grid's column and layout editors (not built); whether the SLA badge's times
  match Vue's when the server's time zone differs from the browser's.
- Every activity, page and settings screen: their calls reach `backend_v2`'s routes through
  the table, but no screen has been checked. The dashboard draws its tiles wrongly (Unit 5).
- The Vue app was not run for comparison: likeness to Vue comes from reading its source.
- Two screenshots (`invitation-accepted`, `update-password-signed-in`) catch the page between
  sign-in and the landing list, so their main pane is blank; the steps themselves passed.
- Four browser-script groups are still pending and skipped (activities, pages, settings,
  realtime).

## The Unit 1 review

A fresh reviewer read the unit's whole diff against the Vue source and the backend. It ran
the four checks, checked all 77 route-table entries against the backend's routes and about
35 in depth for where each input goes, and found nothing wrong there. Its findings, all
fixed and re-tested: the `redirect` check after sign-in was not in effect (it could not
leave the app, but it landed on "Page not found"); the password steps of the browser script
had broken when sign-out moved into the user menu; sign-out with an expired access token;
a wrong current password counted twice; an unknown user's name for non-admin roles; menu
links; the shell showing before the users list arrived; clean-up after an interrupted
browser run. The supervisor added one: an expired access token sent an in-tab navigation to
the login page, which Vue does not do.

It did not check: visual likeness to Vue, the input names of the Units 2 to 7 routes in
depth, the WebSocket client, or the pull request texts.

## The Unit 2 review

A fresh reviewer read the unit's whole diff against the Vue source and the backend and ran the
four checks. No must-fix finding. Fixed and re-tested: Bulk Edit sent a Check's "No" as
nothing, which the backend refuses for every record without a word to the user (Vue does the
same; React now sends 0: VUE_DIVERGENCES 39); Bulk Edit dropped the list of records the
server did not update; three small notes. It confirmed, with the code on both sides: the
filter operators and values, the list request, every view route and that one user's standard
view cannot be written from another's screen, kanban's colours by position (Vue does this
when a view stores none), the bulk and export requests, the create modals, that `depends_on`
is never executed, and that error messages are sanitised.

Two backend behaviours it traced in both backends and found already recorded and decided, so
nothing was built around them: a Sales Manager's bulk delete is refused for a lead whose
notification is another user's (`docs/UPSTREAM_BUGS.md` 62 and 65); clearing an assignment
also clears the lead owner (`docs/FINDINGS.md` 18), so a Sales User who unassigns her own
lead no longer sees it.

It did not check: the cells and the Notes grid in detail, Kanban Settings, most browser
steps beyond their pattern, or upstream's own source.

## The Unit 3 review

A fresh reviewer read the unit's whole diff (41 commits) against the Vue source and the
backend's view code and ran the checks. **No must-fix finding.** It confirmed, with the
code on both sides: every call the unit added (method, where each input goes, the answer's
shape); the save path and its messages; that every piece of user-written HTML goes through
the sanitiser and a mention cannot carry script; the products arithmetic against both the
shipped script and the server's own; the number formatting; that nothing reads or runs a
script body; that no test is unable to fail; the commits' authorship and wording.

Fixed in pull request 14 (`react/records-5`) and re-tested in a browser as the three users: the browser script's clean-up
could be cut short by one failed restore and leave a setting or layout changed; the comment
box now closes as a comment is sent, as Vue's; a status changed from the side panel or Data
tab now follows the header's path (probability, Lost Reason); the lead's image refuses what
Vue refuses; a refused save puts back only its own fields; the Data tab shows an owner as a
person.

Two things for you from the review:

- **Vue keeps an unsent comment as a draft in the browser's storage**, and does not clear it
  at sign-out. React keeps the text only while the record is open (VUE_DIVERGENCES 41). Say
  so if you want Vue's draft.
- **Contact photos, organization logos and lead images are uploaded private, as Vue's
  uploader sends them.** `backend_v2` shows a private file that is attached to nothing only
  to its uploader and Administrator, so other users see initials instead of the picture.
  That follows from matching Vue on this backend; whether pictures should be public, or the
  file rule should follow the record, is yours to decide.

It agreed with rounding the totals as a stop-gap (Needs your decision 2b). It did not check:
the browser runs and screenshots, the SLA times across time zones, the Unit 4 tabs.

## The Unit 4 review

A fresh reviewer read the unit's whole diff (47 commits) against the Vue source and the
backend's view code, ran the checks, and tried the email sanitiser in a headless browser.
**No must-fix finding.** It confirmed, with the code on both sides: every route the unit
added or newly uses; the upload form and its handling of a refused file; the shared create
and edit dialog; the duration rules; the WhatsApp payloads and the enabled gate; that every
place server data reaches the page as HTML, a frame, a link or a media address is sanitised
or limited to safe addresses; the commits' authorship and wording.

Fixed in pull request 19 (`react/activities-5`) and re-tested in a browser as the three
users: an SVG-style link in an email was not given the new-tab target the other links get
(it is now not a link at all); two browser-script groups left their request blocking on for
later groups; no FROM row for a user whose only email account is their own address, as Vue;
the WhatsApp reply quote drawn as Vue draws it; a stored web link is no longer fetched to
draw a preview; small tidying.

Two things for you from the review. Both are how the backend answers, the same in `backend/`,
and Vue would behave the same on it:

- **The send-email route takes the message's From from the request.** React sends the
  signed-in user's own address or the email account they chose. The route itself accepts
  the `sender` it is given from anyone who may read the record, unless the outgoing account
  is set to always use its own address. Limiting it to the caller's own addresses and
  accounts would be a backend change; say if you want it proposed.
- **A file sent in a WhatsApp message is readable by its sender and Administrator only.**
  It is uploaded private and attached to nothing (as Vue's uploader does), and the message
  type declares no attachment field, so the file is never attached to the message; other
  users on the record would see a broken image. Read from the code, not tried with two
  users.

Also noted, as in Vue: remote images in an email load when it is shown, and in the composer
when it is quoted in a reply.

It did not check: the browser runs and screenshots, the recipient field's keyboard
behaviour, the camera and drag and drop, the call detail's layout against Vue's line by
line, the backend's tests.

## The Unit 5 review

A fresh reviewer read the whole unit (`791365c..` `react/pages-4`) against the Vue source
and `backend_v2`, without the briefs. **No must-fix.** Three should-fix, all built in
`react/pages-5`, each with a test seen to fail first:

1. **Mark all as read was slow to show.** The backend saves each unread notification
   singly and publishes an event for each; React restarted the inbox read on every event,
   twice over. Now the rows show read when the backend answers, a burst of events causes
   one read, and a read no longer wanted is aborted. A single live notification now shows
   about a quarter of a second later than before (VUE_DIVERGENCES 57).
2. **A record name in an address is always its own record type's route.** A `?open=`
   value, or any name, with an empty, `.` or `..` part between slashes is refused before a
   request is made. Names with slashes (`R/GA`) still work. A record whose real name had
   such a part could not be opened from React; none is known.
3. **The Mark all browser step** now requires the badge gone within 1.5 s and at most 5
   reads.

Also from its notes: the dashboard's Refresh now reloads with the filters as shown, as Vue.

It found right: routes, methods and inputs against PORT_MAP; notification HTML sanitised
on every render; the dashboard's filters and Reset by role; every Vue checklist tick has
its React one; the router's catch-all shadows no route; the browser groups list their
expected failures exactly and put back what they change.

It did not check: frappe-ui's chart and resource code (not installed here), the panel's
full layout, the grid maths against Vue's grid library, the narrow-width screenshots. It
opened no browser.

For Unit 8, found while arranging a test: **any CRM user may read any task**, including a
task on a lead they may not read (`GET /api/v1/tasks/<name>/` answered 200 for the Sales
User where the lead answered 403). Not compared with `backend/`.

## The Unit 6 review

A fresh reviewer read the whole unit (`react/pages-5..react/settings-5`, 61 commits) against
the Vue source and `backend_v2`, without the briefs, and probed the running app as
Administrator. **No must-fix.** Two should-fix:

1. **The getting-started panel covered settings controls.** The panel is fixed to the
   bottom right of every page; minimised, at 1440 by 900 it lay over Add Account's Create
   button and the rules lists' switches. In Vue the Settings dialog's overlay covers the
   panel while Settings is open. Built in `react/settings-6`: the panel is not drawn on
   settings pages and comes back as it was on leaving them.
2. **Two refusals on the Users page were not in the Unit 8 notes** (now under "Found in
   `settings-3`"): Remove is offered on every row, as Vue; the backend refuses a user's
   removal of themselves and a Sales Manager's removal of a System Manager.

Its answers to two questions put to it:

- **Ctrl+B in the email editor is not intercepted by the app.** The only page-wide key
  handlers are Ctrl+S and Escape; bold is the editor's own shortcut. In its probe, keys sent
  with no pause between them put the mark on the wrong letters, and with 30 ms between keys
  the result was right every time: a matter of the script's speed, not of a person's typing.
- **Who is offered each settings page** matches Vue's menu, page by page, and what the
  backend allows on each is recorded, but for the two refusals above.

Its notes: Add Existing User by typed address belongs with your decisions (now decision 7);
since the browser script renews the session before each page load (decision 6), no browser
step can catch a fault in signing in after a reload, so if you choose option (a) there the
renewal should come out and a step should check that path; three commits of the unit do not
stand alone (`b1b39de`, `e2b8b02`, `c6cb247`, each already named here).

It found right: every route, method and input against the served routes; answers read in
their shape; no edit under `frontend/`, `backend/` or `backend_v2/`, no old address, no new
dependency, no attribution in 61 commits; template and signature HTML sanitised; provider
secrets sent only when typed; the browser groups' expected refusals exact and their
clean-ups complete.

After the fix the full browser run passed for the three users: Administrator 427 steps,
Sales Manager 389, Sales User 352.

One more answer, asked of the builder: tables inside a record always edit in their cells in
React, where Vue asks the table's stored `editable_grid` setting. The products table's
setting is on, so the two agree there; the one table type whose setting is off (`CRM
Dropdown Item`) was not checked for whether a record screen ever draws it. For Unit 9's
list.

It did not check: the SLA view's priority and working-hours editing, the hierarchy's drag
and drop, the Dashboard settings' currency flow and the template form line by line; any
browser group; the screenshots; 600 px; the Sales Manager or Sales User in a browser; the
Vue app side by side.

## The Unit 7 review

A fresh reviewer read the unit's whole diff (26 commits, `react/realtime-1` to `-3`) against
the Vue source and `backend_v2`, not against any brief. Its own typecheck, unit tests and
route check passed. It found two faults in behaviour and no fault in who may see or do what
in the React code. All of its findings are fixed in `react/realtime-3`, each with a test
checked to fail without the fix:

1. **A new incoming call was not shown while any call was showing** (even an ended one, the
   pill, or a placed call still reading "Calling..."). Vue shows it. Now a new incoming call
   for the signed-in user opens the popup for that call; other users' events and late events
   of an earlier call are still ignored (VUE_DIVERGENCES 66).
2. **With Exotel and Twilio both on and Twilio the user's default medium, React offered an
   Exotel call.** Vue places a Twilio call there, which React does not build, so React now
   offers no call (VUE_DIVERGENCES 67).
3. The records cited decisions by numbers that exist only in this session's notes: each
   reference now says the decision in words.
4. The two call groups of the browser script skipped silently when the provider switches
   were not as they need; that is now a failed step.
5. Two "nothing happens" steps now wait for proof that the page has the telephony answer
   before the event is sent.
6. Wording: the socket's address carries the access token, as the backend requires, and the
   browser shows that address in its console when a connection fails (as in Vue; changing it
   needs a backend change, which is yours to decide).
7. A comment about the timer's format corrected.

**Left as Vue, on the reviewer's reading of both sides:** the opened getting-started panel
lies over the call popup at first sign-in (same classes and position in Vue); the pill is
not covered and the panel can be closed.

**Found right:** the socket (token read at each connect, one refresh per attempt, back-off
with a cap, a closed client stays closed, a new client per user, subscriptions replayed);
which events each screen takes, with no stale state; the call panel's states against
`ExotelCallUI.vue` line by line; every Vue call button present under Vue's condition with
Vue's sentences; routes against `PORT_MAP.md`; rules 22 and 23; no edit under `frontend/`,
`backend/` or `backend_v2/`; no new dependency; no attribution lines.

**It did not check:** any browser or screenshot; `npm run build` or `npm run verify`; what
a real Exotel status callback carries; the mobile layout; the browser groups step by step.

**Suspected, not confirmed (older than this unit, as in Vue):** the tokens are shared by
every tab of the browser, so if another tab signs in as a different user, this tab's
socket may reconnect as that user while the page still shows the first. Not reproduced.
Listed for Unit 8, which looks at who may see what.

## The Unit 8 review

A fresh reviewer read the whole of Unit 8 (`react/realtime-3..react/permissions-5`) against
the Vue source, `backend_v2`'s code and your four decisions, not against the briefs. **No
must-fix.** It checked each of VUE_DIVERGENCES 68 to 75 against the backend's rule,
including users whose main role and held roles differ, and found nothing hidden from a user
the backend would allow; it checked 21 cells of the inventory against the code, all true.
Its findings, all built in `react/permissions-6`:

1. A permissions read that fails for a reason other than a refusal (the network, the
   server) showed a record read-only to a user who may write it. Only a refusal should.
2. Unrecorded difference: where Vue shows its own fixed sentence on a failure, React shows
   the backend's sentence first.
3. The paperclips of the email composer and the comment box did not follow write.
4. The helper that shows a backend sentence as plain text dropped any text between `<` and
   `>`, not only tags.
5. One record entry incomplete.

From the tester of `permissions-5`, also in `permissions-6`: a template opened read-only
still looked editable in three places; two empty states said "Add one to get started." to a
user with no Add button.

Not checked by the reviewer: the browser (it read code only); anyone inside a sales
hierarchy; a few inventory cells (the saved-view write rules, the file rule's branches, the
user delete rule, WhatsApp).

One matter about two tabs signed in as different users is put to you in conversation.


## The Unit 9 review

A fresh reviewer checked `docs/react/GAPS.md` both ways, reading the code on both sides.
**No false entry** among the 24 it checked; **one missed gap** (the sort popover's empty
message, now L6), found by reading about 28 Vue files it chose itself and searching every
translatable Vue string in React. Seven corrections of wording, counts and line numbers, all
applied. Not checked by it: anything in a browser; the layout editors, the condition builder,
Twilio and the mobile pages beyond the list's own claims; most rows of "Already recorded".


## Notes on this run

- The supervisor let the first Unit 3 builder start while the last Unit 2 browser run was
  going. The two runs share users and test data and spoiled each other; that run was thrown
  away and repeated with the `lists-5` code served by itself. Milestones are not overlapped
  any more.

- A builder's probe printed the local test Administrator password into its own tool output.
  It reached no file, commit or pull request. The password was a generated local value; it
  was replaced at once and the seed re-run.
- The first browser test of `lists-3` reported that Save Changes did nothing. It had stopped
  one click early: as in Vue, the bar's button opens the Edit View dialog and that dialog's
  button writes the view. Checked against `ViewControls.vue` and the tester's own screenshot;
  the re-test passed. A real fault found on the way was fixed: what is typed in that dialog
  was overwritten when the list reloaded.
- The deals filter starts Status as a typed "like", as Vue's `Filter.vue` does for any link
  field; the leads filter does the same (the tester had set an equality through the quick
  filter first).

## Found in `records-1`, none of it a React fault

The tester raised these; each was checked against the Vue source or the backend's answer.

- **A new lead's timeline shows "changed Status from New to" with nothing after "to".**
  `GET /api/v1/leads/<name>/activities/` answers a `changed` entry for `status` with
  `old_value: "New"` and `value: ""` on a lead nobody has edited. React draws what Vue's
  `Activities.vue` draws for that answer. Whether `backend/` answers the same was **not
  checked** (it is not running here); if it does not, this is a backend fix for
  `django-rebuild`. The same row shows on a new deal.
- A Sales Manager or Sales User cannot delete a lead on which they mentioned or assigned
  someone else: that person's notification is not theirs to list or delete, and the backend
  refuses the delete (417, its sentence shown). Recorded and decided: `docs/UPSTREAM_BUGS.md`
  62 and 65. Administrator can delete it.
- After "Mandatory fields required: First Name" the box stays empty until a reload, as with
  Vue's `useDocument` (it returns before saving and does not reload).
- Convert to Deal with Status left at "—" goes through and the deal gets the backend's
  default; "Convert to Deal" still shows on a converted lead. Both as `Lead.vue`.
- Assigning someone moves Lead Owner to them, and a Sales User who removes their own
  assignment can no longer open the lead: the backend's behaviour (`docs/FINDINGS.md`).

## Found in `records-2`

- A Currency field in the side panel shows the stored number (`125000.000000`); Vue shows it
  formatted. Left out of pull request 11 and given to `records-4`, with Float and Percent.
- Assigning someone moves Deal Owner to them, and removing them moves it back with the
  backend's sentence, as on leads. Moving a deal to Won sets Closed Date to today (the
  backend's rule).
- The lost-reason dialog checks the reason itself, as `LostReasonModal.vue`, so the
  backend's own refusal only shows when a reason is cleared afterwards (DEVIATIONS 18).
- Not exercised: Make a Call (no telephony configured; Unit 7), Send an Email (Unit 4),
  Go to Website.
- For Unit 8: on a deal the contacts' +, Remove and Set as Primary Contact, Create New in
  the Lost Reason dialog and in the Organization field, and the SLA status dropdown show to
  anyone who can read the deal; the server decides.

## Found in `records-3`

- After an organization is renamed or deleted, a contact's Company Name keeps the old name.
  This is the backend as specified: `backend_v2/specs/CONTACTS.md` says `Contact.company_name`
  is text and is neither checked nor repointed. Nothing in React changes it. If you want it
  to follow a rename, that is a backend change (the approved PE-5 covers only declared text
  links).
- An empty Address form shows the backend's first message only ("address_type: This field
  is required."), as Vue shows `messages[0]`. The wording is the backend's; what `backend/`
  answers was not compared.
- A long title in the profile head is cut at the pane's edge without an ellipsis; the empty
  No. of Employees select is drawn in the dark colour. Given to `records-4`.
- A Sales User who creates a deal through the API without naming an owner could not open it
  afterwards (the tester's setup, not a screen). Not looked into; for Unit 8.
- Not exercised: Make Call on these screens (Unit 7); "Delete All" in the delete dialog.
- For Unit 8: Delete on an organization shows to every CRM role and the server decides;
  Delete on a contact follows the record's permissions answer; every user's Address picker
  lists every address, and only Administrator could delete one through the API.

## Found in `records-4`

- A lead shows a Products table only when its Data Fields layout has one; the stock layout
  has none (the browser script adds one for its run and takes it out).
- The products grid shows Rate before Product because the backend serves the child fields in
  that order (`backend/` does the same; DEVIATIONS 20).
- Left out (VUE_DIVERGENCES 47): the grid's column and layout editors, per-user grid
  columns; Editing Row uses the system currency, not the deal's.
- A long value in a side-panel text field is cut at the field's edge without an ellipsis;
  the Data tab's Deal Owner shows the login, not the name. Small, for the unit's review.
- For Unit 8: the Data tab's Save, Add Row, Delete and Edit Row, and Create New on a
  product, show whatever the record's permissions say; the server decides.

## Found in `activities-1`

- **A reply is sent from the user's own address.** Vue sets From to the address being
  answered, so the reply would claim to come from the customer. React does not copy that
  (VUE_DIVERGENCES 48). Say so if you want Vue's behaviour.
- **An email's body is treated more strictly than in Vue**: sanitised on every render, in a
  frame that allows no script or form, under its own content policy. Vue writes the body
  into a plain frame. Images still load, as in Vue, including remote ones.
- A send refused for want of an outgoing account still saves the email, so it shows in the
  thread after a reload: the backend's behaviour, as `backend/` (`core/mail.py`).
- The timeline route answers no delivery status here, so the status badge never shows.
- No stored draft of an unsent email, as for comments (your decision, see the Unit 3 review).
- Not built (VUE_DIVERGENCES 49): the emoji picker and fuller toolbar, pasting or dropping
  an image into the text. Not exercised: the From selector (no seed user has an email
  account), the attachment preview dialog, the picker's Create.
- No real email left this machine: every send went to a catcher on 127.0.0.1, to
  example.com and example.org addresses.
- For Unit 8: Send, Reply and Reply All show to anyone who can read the record (the backend
  asks for read); the template picker's Create shows to every user though only
  Administrator or a System Manager may create a template.

## Found in `activities-2`

- **A note or task added to a call that was logged by hand does not show on the record's
  own Notes or Tasks tab.** `POST call-logs/<call>/add-task/` succeeds and the call's
  detail lists the task, but `GET leads/<lead>/activities/` does not: a hand-logged call
  has the record as its reference and no link row, and the activities answer collects a
  call's notes and tasks through link rows. `backend/` reads the same (read, not run), so
  this is the port's behaviour, not new. Nothing was built around it (DEVIATIONS 22). A
  backend change if you want them listed.
- Tasks and notes do not appear in a record's all-activity feed, only on their tabs, as in
  Vue.
- A stored filter on a user's own list view outlives the session that set it (VUE_DIVERGENCES
  28). Earlier browser testers had left such filters by clicking a phone-number cell, which
  made one list check fail for Administrator; the filters were cleared and the list groups
  of the browser script now start from an unfiltered view. No app fault.
- One of my own mistakes: a tester reported the invalid-duration message as missing and I
  sent it to a builder before opening the tester's screenshot, which showed the message.
  The builder found and fixed the one real difference (the message now clears on focus).
- Commit `b0b7bc4` does not build alone (a file deletion staged a commit early; `5b00673`
  puts it right).
- Not exercised: "Recording not available"; playing a recording (the backend would fetch the
  recording's address, PE-82; the player loads nothing until played); the call detail's
  link to the record.
- Not built here: Make a Call (Unit 7); the Call Logs page still has its own read-only
  detail dialog (Unit 5); a row click on the Tasks and Notes pages opens nothing yet (Unit 5).
- For Unit 8: every CRM user may create, edit and delete any task, note or call log
  (PE-55), and the tabs show every control to every role accordingly.

## Found in `activities-3`

- **My brief named the wrong delete route.** Vue deletes the file itself; the brief said the
  record's `delete-attachment/`. The builder said so, I checked `AttachmentArea.vue` and
  `PORT_MAP.md`, and the milestone follows Vue (`DELETE /api/v1/files/<name>/`). The case
  that showed it, now a browser step: a deal lists the files of the lead it came from.
- **A record's activity feed shows nothing about an upload**: neither backend sends the
  attachment entries upstream builds (`GET <leads|deals>/<name>/activities/` has none).
  React draws such entries as Vue does if they ever come. A backend change if you want them.
- The backend sends no file type with an attachment row (both backends), so React picks the
  preview from the file name's extension; Vue on this backend would show no previews
  (VUE_DIVERGENCES 52).
- The dialog refuses file types outside Vue's list before sending; the upload route itself
  accepted an `.html` file sent straight to it. The backend serves SVG and HTML files as
  downloads, not pages.
- Removing a profile photo clears it on the user and leaves the file stored, attached to
  nothing. Two uploads with the same bytes share one stored file.
- Profile now shows the user's names: it was reading an answer that is empty by design
  (noted earlier under "For Unit 6").
- Not exercised: the camera source (no camera here) and drag and drop (files were chosen
  through the picker). Not built (VUE_DIVERGENCES 53): Brand logo and favicon upload (Unit
  6), video or other files dropped into the text, image sizing in the editor.
- For Unit 8: Upload Attachment, Make Public / Private and Delete Attachment show to every
  user who can open the record; the server decides.

## Found in `activities-4`

- **No request went to Meta or any provider, and none can:** `backend_v2` has no WhatsApp
  provider. A send stores a message row and announces it on the local channel layer
  (`integrations/whatsapp.py`, `integrations/models.py`; no HTTP client is imported on that
  path). `ENABLE_WHATSAPP` only decides whether the tab exists and whether the routes answer.
- **How it was tried:** the backend ships with WhatsApp off. For one tester run I restarted
  the local backend with `ENABLE_WHATSAPP=True` in the process environment (the `.env` file
  was not touched), after reading the code above; it runs with WhatsApp off again. The
  browser script's group runs with WhatsApp off: it checks the tab is absent, then answers
  the "is it enabled" question inside the browser to draw stored messages and checks each
  send is refused by the backend (DEVIATIONS 24).
- A message is sent with whatever Mobile No. the record has, also when it has none, and the
  backend stores it: as Vue (`to: doc.mobile_no`). No outgoing message shows a tick, because
  nothing ever sets a delivery status.
- Not exercised: Upload Video; a template send (decision 3 above); the live arrival of a
  message (Unit 7). Not built: the full emoji picker (it needs emoji data, a new dependency:
  yours to agree to), day separators (Vue's tab has none).
- For Unit 8: the tab and its controls show to anyone who can open the record; the backend
  asks for a CRM role and read on the record. Send Template always shows.

## Found in `activities-5`

- A tester's own script printed a local sign-in token (inside a websocket address) into its
  tool output once. It is a short-lived token of this throwaway environment, signed with a
  key generated here; nothing was written to the repository.
- The browser script's `lists-bulk` group sets a download folder and does not reset it
  (found by the builder, not yet changed).
- A Sales User's call-log list included calls logged on other users' leads: call logs are
  open to every CRM role (PE-55), so this is the model, noted for Unit 8.

## Found in `pages-1`

- **Switching a list to Kanban through the view picker crashed the page** ("Something went
  wrong") whenever the list had rows. Fixed here. It is older than this run: it came with
  two commits of 24 Aug (`80d3b0a`, `ab7eb23`) and so was present in every list pull request
  of Unit 2 (5 to 9). No earlier browser check caught it because the script and the testers
  opened the board by its address, which works. The script now switches through the picker
  on Leads, Deals and Tasks. If you try pull requests 5 to 19 on their own, expect the crash
  until 20 is in.
- **A call in a record's Activity tab kept losing its direction** (an incoming call read
  "has made a call / Outbound Call"). Unit 3/4 code; fixed here with a test.
- An `?open=` link to a task that does not exist: Vue turns the dialog into an empty Create
  Task form; React shows the backend's sentence with Update disabled (VUE_DIVERGENCES 56).
- A lead made from a call shows the same "changed Status from New to" line as any new lead
  (the backend's answer, see "Found in records-1").
- Create Lead sends no extra lead details: Vue takes them from a stored form script, which
  React does not run (rule 22).
- Vue's Tasks list rows have no link to the lead or deal; the kanban card and Call Details
  do (DEVIATIONS 25).
- For Unit 8: Create Lead shows to everyone; the backend checks who may create a lead.
  Edit Call Log shows on narrow screens too (Vue hides it there).

## Found in `pages-2`

- **Clicking an old notification that names no record marks all of that user's
  notifications read**, as in Vue (its click sends mark-as-read with no record, which the
  backend reads as "all"; `docs/UPSTREAM_BUGS.md` 60 covers where such a click lands). Many
  of the seed users' old assignment notifications come back from the inbox with no record
  on them. React copies Vue here; say so if you would rather it marked only the one.
- With about 150 unread, Mark all as read took 3 to 7 seconds to clear the badge and dots on
  screen, though the backend had already answered. Not looked into; for the unit's review.
- The panel also closes on Escape, which Vue's does not (VUE_DIVERGENCES 57). When opened
  from the keyboard, focus stays on the sidebar entry.
- The seed users' unread notifications are as they were (0 / 149 / 154): the browser script
  and the tester set them unread again after each Mark all.
- Not exercised: a WhatsApp notification (WhatsApp is off), live arrival (Unit 7).
- Seen a third time by a tester's own set-up: a lead created through the API by a Sales
  User or Sales Manager with no owner named cannot be opened by its creator afterwards. The
  create forms always send an owner, so no screen meets it. For Unit 8.

## Found in `pages-3`

- **The charts are drawn by React as plain SVG, not by a chart library.** Vue uses ECharts
  through frappe-ui; no chart library is in `frontend-react` and none was added (rule 25).
  The scales, tick steps, colours and legends follow ECharts' defaults as Vue configures
  them. What a user can notice is listed in VUE_DIVERGENCES 58: no hover animation, labels
  thinned differently, and the three below. If you would rather have ECharts itself, that
  is a dependency for you to agree to.
- **Edit offers Reset to Default and Cancel only.** Vue's Edit is a layout editor (add a
  chart, drag, resize, save). It is not built, as PLAN §5 says of layout editors. Recorded
  in VUE_DIVERGENCES 58 and DEVIATIONS 27. A layout saved from
  the Vue app or through the API is drawn as saved.
- On a narrow screen React differs from Vue on purpose in three places, each recorded: a
  number card's value shrinks to fit where Vue cuts it ("0 da"); a chart takes its card's
  width where Vue's keeps a minimum and runs past the card; two axis titles on one row are
  cut with an ellipsis (full text on hover) where Vue prints one over the other.
- Reset to Default has no confirmation, as in Vue.
- A Sales User who asks for another user's figures in the address gets their own; the
  backend ignores `user` for them. Nothing on screen offers it.
- Forecasted revenue and Funnel conversion draw axes for a period with no records. Not
  compared with the Vue app running, only with its source.
- Not exercised: a donut whose single slice is 100% in the browser (unit-tested), the
  dashboard with hundreds of categories, a layout item naming a chart the backend does not
  know beyond its unit test, live refresh (Unit 7).
- In the evidence, the Sales User's 1024 and 600 px pictures were taken with a period that
  holds no records, so they show the empty charts; the layout checks passed there, and the
  Administrator's and Sales Manager's pictures at those widths show charts with data.

## Found in `pages-4`

- **"Change deal status" is never ticked by normal use**, in Vue or here. Vue ticks it only
  from `Deal.vue`'s `updateField('status')`, which only a stored form script calls; the
  status dropdown and the side panel do not. React runs no stored scripts (rule 22), so a
  user can only Skip that step. React matches Vue (VUE_DIVERGENCES 59). Ticking it on a
  real status change would be a deliberate difference: say so if you want it.
- **`/welcome` is Vue's page as it is**: a "Welcome John Doe" heading for every user and
  two buttons that do nothing in Vue either. Nothing links to it.
- The checklist's source is not frappe-ui: Vue imports it from the Frappe framework's
  `ui/` folder (tag v15.126.0), which is not in this repository. The builder read it from
  Frappe's public repository at that tag.
- The two step dialogs that show a video in Vue show none: neither backend serves
  `/assets/crm/videos/` (VUE_DIVERGENCES 59).
- The browser script now runs every other group with the user marked as finished, so the
  panel does not open over their steps and their records do not tick the seed users'
  stored checklists; the stored list is put back through the backend's shell because the
  API cannot write the empty value back (DEVIATIONS 28). The old `pages` group is gone,
  and with it a placeholder step for data import, which is not built (PLAN §5).
- Commits `798d4bd` to `da005aa` do not run the browser script alone (the runner still
  names the deleted group until `9815406`); typecheck and unit tests pass at each.
- Not exercised in a browser: the Send email step ticking, a real password change from
  its step, Convert lead to deal and Invite your team ticking by hand (the script opens
  their dialogs), the collapsed sidebar's banner, "You are all set" reached by doing
  every step, the help articles' links.
- For Unit 6/8: a Sales User who types `/settings/users` reaches the Users page and its
  invite dialog.

## Found in `settings-1`

- **The dashboard currency can be unset through the API** (`PATCH` with `currency: ""`
  answers 200), though Vue's screen says "Once set, cannot be edited" and offers no way.
  The browser script uses this to put the setting back. As found; not compared with
  `backend/`.
- The access key is drawn masked; Vue draws it as plain text (VUE_DIVERGENCES 60). Say so
  if you want Vue's plain box.
- A save the backend refuses shows the backend's sentence; Vue shows nothing
  (VUE_DIVERGENCES 60).
- WhatsApp and Lead Syncing have no menu entry but their old pages still open by typed
  address, left as they were for your decision (item 4 above; DEVIATIONS 29).
- Defaults and Preferences show only Vue's title until `settings-2`; the Invite User page
  shows only its title until `settings-3`; the sales hierarchy switch is on no page until
  `settings-3`.
- On a narrow screen the settings menu is one row of tabs that scrolls sideways within
  itself, without the group headings (already so before this unit; VUE_DIVERGENCES 18).
- React sets no browser-tab title on any page; Vue does on lists and records. For Unit 9's
  list.
- A standard menu row can be deleted or turned into a separator on Home Actions, as in Vue
  (UPSTREAM_BUGS 47).
- Not exercised in a browser: a favicon upload (same uploader as the logo), an `.ico`
  file, dragging rows to reorder, a hidden row, the 600 px view of Dashboard, Brand and
  Home Actions.

## Found in `settings-2`

- **The redirect from a hidden settings page drew that page for a moment** in
  `settings-1`, which made one request the backend refused (a Sales Manager typing
  `/settings/defaults`). Fixed here, with a browser step that asserts no such request.
  Pull request 25 alone still has it.
- **A change on Defaults shows nowhere a user looks.** The date format was changed and the
  lead list's times and their tooltips stayed as they were. Not compared with what the Vue
  app does with these settings; for Unit 9's list.
- **Send-from rows saved by anyone but a System Manager are dropped without a refusal**:
  the rest of the save goes through and no sentence comes back. Those users' picker is
  empty anyway (PE-27).
- No theme switch and no translated text (item 4 above; VUE_DIVERGENCES 61).
- Emails & Signature has its own address, `/settings/profile/email`, where Vue has a step
  inside the page; Esc on the name puts the old name back (VUE_DIVERGENCES 61).
- Seen a fourth time: a lead created through the API by a Sales User with no owner named
  cannot be opened by them. For Unit 8.
- Not exercised in a browser: the photo on this page (covered in Unit 4's group), a
  submitted password change from this row, a refused save's message, the other Defaults
  fields, adding a send-from row by hand.

## Found in `settings-3`

- **The browser script's password steps had failed since `react/pages-4`, unseen.** The
  getting-started panel announced itself as a dialog, so for a newly invited user the
  script's "Update" click looked in the panel and timed out. The Change Password dialog
  itself worked. No run between `pages-4` and here included the `passwords` group, so pull
  requests 23 to 26 each have the failing step; it is fixed here (the panel is a plain
  panel, as Frappe's; the script names the dialog it clicks in). The same loose selector
  let one checklist step ("the dialog is not Loading…") look at the panel instead of the
  Create Lead dialog: that step's earlier passes proved less than they said.
  **From here every milestone's run includes every group built so far.**
- **The getting-started panel covers the right edge of a settings page** at 1440 px,
  including Profile's Change Password button, until it is minimised or closed. In Vue,
  Settings is a dialog over the whole app, so this follows from React's settings being
  pages (VUE_DIVERGENCES 18). The checklist's own "Setup your password" step opens the
  dialog directly. **Settled by the Unit 6 review** (`react/settings-6`): in Vue the
  dialog's overlay covers the panel while Settings is open, so React now does not draw the
  panel on settings pages, and it comes back as it was on leaving them.
- **Add Existing User takes typed addresses.** Vue's dialog offers only users from the
  directory, which on this backend holds CRM users only, who are then filtered out: in Vue
  the dialog can add no one. React's accepts a typed address of an existing non-CRM user
  (VUE_DIVERGENCES 62, DEVIATIONS 31). Now decision 7 above.
- **For Unit 8.** Remove is offered on every row of Users, as Vue. The backend refuses a
  user's removal of themselves ("You cannot remove yourself.") and a Sales Manager's
  removal of a System Manager ("Only System Managers can modify other System Managers").
- **An invitation is recorded and the page says "Invitations sent successfully" even when
  no email can go out**: with no default outgoing email account the backend's mail task
  fails afterwards ("Please setup default outgoing Email Account…"). As Vue would show.
  Setting up that account is yours (`OWNER_TASKS.md`).
- An invalid address typed among valid ones is dropped without a message, as Vue.
- A Sales Manager is offered only Sales User in the role menu; the brief had said Vue
  offers all three. frappe-ui applies the option's condition itself (DEVIATIONS 31).
- A Sales Manager can enable the hierarchy but has no Disable on screen, as Vue; the
  backend lets them switch it off.
- `backend_v2` allows 20 password updates by link an hour per address; repeated runs of
  the `passwords` group hit it.
- Commit `b1b39de` does not build alone (it removed a file its successor `6f75ee7` stops
  importing).
- The container restarted once during this milestone; the services were started again and
  the data was intact.
- Not exercised by hand: a role change and a removal on a real user, the hierarchy's add,
  drag and remove (the script does them on throwaway users), the search and role filter
  above ten users (unit-tested), an accepted invitation from this page.

## Found in `settings-4`

- **No mail server or telephony provider was reached.** Over the builder's runs, the
  tester's run and mine, the backend's log holds only `email-accounts/setup/` answered 403
  (the Sales Manager's refusal) and Twilio's `fetch-applications/` answered 417 ("Twilio
  configuration is missing"); `ENABLE_TWILIO`, `ENABLE_EXOTEL` and `ENABLE_WHATSAPP` are
  off. So the paths that need a provider are yours to try (`OWNER_TASKS.md` 3): Create with
  real credentials, a Twilio save with a real account, Refresh Apps returning apps, and the
  call button appearing after Enable.
- **Edit Email Account does not ask for the password again** (VUE_DIVERGENCES 63,
  DEVIATIONS 32). Vue's form refuses a save with an empty password, and `backend_v2` never
  answers the stored one, so Vue's Edit on this backend needs it retyped every time. React
  sends a password only when one is typed. **Say so if you want Vue's behaviour.**
- **"Create Lead from Incoming Emails" is shown, as Vue shows it, and stored nowhere**:
  neither backend has that field. Your call whether to hide it.
- **The minimised getting-started panel covers Add Account's Create button** at 1440 by 900
  (and the right edge of other settings pages, as noted in `settings-3`) until the panel is
  closed. A user who has finished or skipped the checklist does not see it. It goes to the
  Unit 6 review as a thing to settle.
- **Exotel's Webhook Verify Token is drawn as ordinary text**, as Vue draws it; the Auth
  Token and API Token are password boxes that open empty and are sent only when typed.
- **For Unit 8:** a Sales Manager is offered Add Account and its whole form, and the backend
  refuses Create; a Sales Manager and a Sales User are offered New, Edit, Duplicate, Delete
  and the Enabled switch on templates, and the backend refuses each. All as Vue. Every
  CRM user may read the list of telephony agent rows.
- **Two browser-script faults, neither in the app, fixed here.** (1) The step that opens a
  call's detail clicked the card's centre, which on a Tuesday is the "Hide Recording" badge
  (the date badge is wider): it now clicks the card's padding. (2) A seed user was "signed
  out" mid-run when a full page load came more than five minutes after the page's last
  request (decision 6 above): the script now refreshes the session before each load.
  The full run then passed: Administrator 401 steps, Sales Manager 372, Sales User 347.
- A scratch script of the builder's printed the local Administrator password into its own
  tool output once (`OWNER_TASKS.md` 4). Nothing reached the repository.
- The dev database holds no leads, deals, contacts or organizations of its own: every
  record on a screenshot is one the script or the tester made and removed.
- Not exercised by hand: the Edit Email Account form, Enable/Update/Disable on a provider
  page and Refresh Apps (the script does them), the HTML content type, search and Load More
  on templates (script), the Add and Edit forms at 600 px (script screenshots only), the
  Sales Manager and Sales User at 600 px.

## Found in `settings-5`

- **No New on either list, and conditions are shown, not edited** (decision 4, your call).
  A new rule or policy is made by Duplicate, which copies the conditions as stored; a save
  never sends them. Holiday lists have no editor anywhere in this stack: the picker offers
  the lists that exist, and the dev database has none of its own.
- **The dev database has no assignment rule, SLA policy or holiday list.** Everything on the
  screenshots was made through the backend's own create routes by the script or the tester,
  disabled and never default, and removed; the three lists were empty before and after.
- **Not shown in a browser, unit tests only:** "An SLA set as default cannot be disabled"
  (no step makes a default policy: it would time every lead no other policy matches);
  "Please select a priority" and "All available priorities have already been added" (no
  user can reach either, in Vue as here: DEVIATIONS 33).
- **For Unit 8.** A Sales Manager sees the Assignment Rules list with its priority select,
  switch, Duplicate and Delete, and the backend refuses each; opening a rule shows the
  refusal sentence. As Vue shows them (decision 4's last paragraph). SLA: managers may do
  everything; a Sales User sees neither page.
- **The rule and policy views have no address of their own**, as in Vue's settings dialog:
  a reload returns to the list.
- **The minimised getting-started panel covers the lists' enable switches** at 1440 by 900
  until closed (the tester had to close it): with `settings-4`'s Create button, this goes
  to the Unit 6 review.
- **A browser-script fault outside this milestone, fixed here.** The `activities-emails`
  step that sends a composed email failed about one run in twelve: the script typed a space,
  pressed Ctrl+B and typed the bold words, and the space sometimes landed inside the bold
  mark. The email that left was exactly what the editor held, so the app is unchanged. The
  script now types the words, selects them, presses the toolbar's Bold and checks the
  editor before sending. Then six runs of the group passed in a row, and the full run of
  every group passed: Administrator 426 steps, Sales Manager 388, Sales User 351.
- **Not checked:** while fixing that, Ctrl+B on a selection made with Shift+Arrow keys did
  not turn bold on in the script's browser. Whether that is the script's synthetic keys or
  the editor was not looked into then. The Unit 6 review answered it: the script's speed,
  not the editor (see "The Unit 6 review").
- Two of this milestone's commits do not start the browser script on their own (`e2b8b02`,
  `c6cb247`: a script file was removed one commit before the runner stopped importing it;
  `bcdf1f9` put it back). The other checks pass at each. Not amended, by rule 4.
- Not exercised by hand: the Sales Manager's Delete and Duplicate refusals on a rule, the
  rule with no users, renames, the SLA search (all by the script); the lower half of the
  SLA view at 600 px; the Vue app side by side.

## Found in `realtime-1`

- **Three faults in the socket client, found by porting Vue's tests, fixed here.** A client
  closed at sign-out no longer connects again when a token refresh answers late. A socket
  still connecting when its client closes is closed once it opens: closing it mid-handshake
  made the browser print the socket's address in the console, which React's development
  mode did on every page load. A new client is made for each user who signs in.
- **Neither backend announces an assignment or a like** (decision 8).
- **Only leads and deals subscribe to their events**, as Vue; contact and organization
  screens no longer do (VUE_DIVERGENCES 65). React refreshes on every event key, Vue on
  comments only.
- **Bulk delete keeps React's progress toast** (VUE_DIVERGENCES 39); Vue shows nothing until
  the end.
- **For Unit 8.** `whatsapp_message` goes to every signed-in socket and the screen decides
  whether it concerns the open record; a record's own events go only to sockets whose
  subscription the backend allowed; the bell's go to its recipient. An open socket is
  checked at connect only.
- **Not checked:** a refused handshake after the access token expired, then refresh and
  reconnect, in a real browser (unit tests only); an email or a like arriving live; a
  stored WhatsApp message (the event was published from the shell); the socket behind a
  real reverse proxy and its idle time-outs (`OWNER_TASKS.md` 5); 600 px.
- The local services stopped with the container on 16 Dec and were started again on 18 Dec
  with the same database. The testers' mentions left each seed user's unread count a little
  higher than before.

## Found in `realtime-2`

- **No request reached Exotel or Twilio.** Both providers stayed off in the backend. The
  browser tests answer the "which integrations are on" read inside the browser and publish
  made-up call events from the backend's shell; the backend log of the runs has no call
  route in it.
- **One fault found by the browser test, fixed in the milestone:** the task form's picked
  assignee was dark text on the dark panel. It is now a dark button with light text, as
  Vue draws it, and the browser script measures the contrast. The control has no × to
  clear a picked assignee; pick another instead.
- **What differs from Vue** is VUE_DIVERGENCES 66: the panel follows the call it opened for
  (Vue lets any call's event overwrite an open panel), the pill has a bar of its own above
  the page, times read `00:07`, an empty note is not saved, a refused save is toasted.
- **The panel's unit test renders markup, it does not mount the panel** (DEVIATIONS 35):
  the repository's unit tests have no DOM and adding one is a new dependency.
- **A popup keeps its place when the window is made narrower afterwards**, so shrinking a
  desktop window to phone width with a call showing leaves it off-screen until the window
  is widened again. Vue's popup behaves the same way. Loaded at phone width it is inside
  the window.
- **For Unit 8.** The contact lookup answers for any number without asking who may open
  the lead or deal it names, so the panel can show a Deal or Lead button for a record the
  user may not open; the button then leads to that record's refusal page. Saving a note or
  a task needs write access to call logs, which every CRM role has today.
- **Not checked:** a real incoming Exotel call (`OWNER_TASKS.md` 6); the Deal button (only
  the Lead button was clicked); touch dragging; the blink of an ended call (its class only);
  typing a due date by keyboard; a call arriving while the getting-started panel is open at
  first sign-in (the tester closed that panel first: it overlaps the popup's corner).

## Found in `realtime-3`

- **No provider request.** Exotel and Twilio stayed off in the backend. Every call request
  from the browser was answered inside the browser; the browser script reads the backend's
  log at the end and the tester counted 0 lines for the call route.
- **Checks at the last commit (`4b559c7`):** typecheck, build, 858 unit tests (72 files)
  and the route check, run by me. The builder's run of every browser group for the three
  users passed (470, 432 and 395 steps, none failed, none pending). The tester's run of the
  two call groups passed (48, 44 and 44).
- **One step failed once, in a group this milestone did not touch:** in the builder's first
  full run the `settings-account` step that reads the time-zone toast just before the page
  reloads read an empty toast as Administrator. I ran that group alone three times and it
  passed each time, and it passed in the full run at the last commit. It is a timing fault
  of the script's step, left unchanged.
- **The kanban card's Make a Call was offered with every integration off** (its old test
  looked at the answer, not at what it said). Fixed, with a unit test.
- **A looked-up caller's number is shown as the backend's lookup answers it**
  (`contact-by-number` answered `9990000070` for a call from `+919990000070`). Vue shows
  the same field. Not a React difference.
- **As Vue, and worth knowing:** every signed-in user sees the call buttons while Exotel
  is on; a user whose telephony agent has no Exotel number or mobile learns it from the
  backend's refusal, shown as a toast. A placed call has no close X until a status event
  says it ended.
- **Recorded:** VUE_DIVERGENCES 67 (placing a call), 66 amended; DEVIATIONS 36.
- **Not checked:** a real outgoing call (`OWNER_TASKS.md` 7); whether Exotel's real status
  events carry the id that the call request answered (the panel follows a placed call by
  it); the Calls tab's chosen option after Exotel is switched off with the page open; touch;
  the full browser run was not repeated by me (the builder's run at the last commit is the
  one counted; mine at the commit before the fixes was stopped when the review came in).

## Found in `permissions-1`

Unit 8's first milestone changes no screen. It wrote the inventory,
`docs/react/PERMISSIONS.md`: every control whose use depends on who the user is, what Vue
does, what `backend_v2` answers to Administrator, a Sales Manager, a Sales User on their own
record and a Sales User on someone else's, and what React must do under your policy (hide
what the role can never do; on one open record follow the permissions route; elsewhere keep
the control and show the backend's refusal). It also built the three shared pieces the later
milestones call: reading a record's permissions, the role checks, and showing a refusal.

- **The permissions route does not tell read, write and delete apart on leads and deals**:
  whoever can open one may do everything on it. So following the route hides nothing there
  today; it decides on contacts (Delete), files, email templates, saved views and users.
  Most of what Unit 8 hides comes from roles (DEVIATIONS 37).
- **What the later milestones will hide that Vue shows** (each recorded in VUE_DIVERGENCES by
  the milestone that builds it): Create New for a lead's Source for a Sales User; the template
  picker's Create and the Email Templates editing unless a System Manager; Add Account unless
  a System Manager; Assignment Rules read-only for a Sales Manager; Remove on one's own row
  of Users; Make Public for a System Manager who does not also hold Sales Manager.
- **Two earlier notes below were out of date**: since Unit 6 a Sales User does not see every
  Settings section, and the dashboard's Reset shows only to a System Manager.
- **Checked by me:** the four checks; the inventory read in full; four of its cells tried
  again against the running backend (a Sales User creating a lead source, a Sales Manager
  creating an email template and an assignment rule, a Sales Manager on a contact she did not
  create), each answering as the inventory says. Not checked by me: the other cells, which
  the builder marks "tried" or "read in code" one by one. No browser run and no fresh review:
  no screen changed.
- **Users:** the builder also tried a System Manager who is not Administrator and a user with
  no CRM role, as accounts made in the dev database and removed afterwards. Not tried: anyone
  inside a sales hierarchy (it is off in the dev database).
- One backend question about who may save a list's quick filters is put to you in
  conversation; nothing is built around it.

## Found in `permissions-2`

- **Built:** rows L1 to L14 of `docs/react/PERMISSIONS.md`. Only Make Public changes who
  sees a control (VUE_DIVERGENCES 68); the rest of the lists already matched the inventory.
- **My reading of your policy, for you to confirm:** kanban settings on a public view stay
  as Vue. A Sales User may change them for the visit and nothing is saved. The alternative
  is to hide them from a Sales User on a public view.
- **Checked by me:** the diff; the four checks (890 unit tests); the log of the builder's
  full browser run (exit 0; 478 / 437 / 400 steps passed, none failed); every screenshot of
  the tester's run. **Not repeated by me:** the full browser run.
- **Written, not tried in a browser:** the refusal toast on Like, Reload Columns, a task
  card's Delete, unlink and one-row delete, saving and deleting a view, quick filters, export
  and a note's Delete.
- After a refused bulk action the dialog stays open behind the toast. Whether Vue does the
  same is settled in `permissions-3`.
- The script's Preferences time-zone step, which failed once in Unit 7, read its toast after
  the page had already reloaded. The step now holds the reload until the toast is drawn; the
  app is unchanged.
- The tester noted that a lead cannot be deleted while a notification about its assignment
  exists (the backend's link check answers 417). Not a React fault; the tester removed its
  own test notification.

## Found in `permissions-3`

- **Built:** rows R1 to R17 and T4 of `docs/react/PERMISSIONS.md` (VUE_DIVERGENCES 69). On
  leads and deals nothing a user sees changes today, because the backend's rule gives write
  to whoever can open one; the read-only screen was shown by replacing the permissions answer
  in the browser, not with the backend's own answer.
- **Sent back once:** the first build drew the status dropdown grey for 101 to 490 ms on
  every load. The cause was my brief's rule together with asking the route after the record.
  The fix asks both together; what remains is decision 9.
- **Not built:** hiding Create New on a lead's Source. React offers no Create New on link
  fields in the create forms, Convert to Deal or the Data tab at all, where Vue does for
  every link field. That is a missing feature for Unit 9's list.
- **For the unit review:** a refused save shows the sentence as a toast and again on the
  "Error occurred" page (the record is re-read after the save); without write the header's
  assignee still looks like a button; a contact's email and phone rows do not follow write;
  the tester saw the Data tab's Save enable only after leaving the field (not compared with
  Vue).
- **Checked by me:** the diff; the four checks (899 unit tests); the full browser script at
  the last code commit (exit 0); every screenshot of the tester's run.
- The tester's first attempts left six test deals, which it removed; a deal with a
  notification about it is refused on a plain delete (417) and needs the bulk delete.

## Found in `permissions-4`

- **Built:** rows T1 to T13 of `docs/react/PERMISSIONS.md` (VUE_DIVERGENCES 70 and 71) and
  your decision 9.
- **Not tried in a browser:** refusals on WhatsApp (off here), on the call panel's saves, on
  editing or deleting a comment, and on Like.
- **Checked by me:** the diff; the four checks (907 unit tests); the full browser script at
  the last code commit (exit 0); every screenshot. The tester did the hand steps.
- Two groups of the script saved a picture under the same file name (`lead-comment-refused`),
  so the full run kept the wrong one; the evidence picture was retaken from the group alone
  and the clash is fixed in `permissions-5`.
- For your information, already recorded decisions of the backend: any CRM user may create a
  task on any lead (PE-55); a comment may be edited or deleted by anyone who may write the
  record, while Vue and React offer that to its author only.

## Found in `permissions-5`

- **Built:** rows S1 to S14 of `docs/react/PERMISSIONS.md` (VUE_DIVERGENCES 72 to 75).
- **Checked by me:** the diff; the four checks (912 unit tests); the full browser script at
  the last code commit (exit 0); every screenshot. The tester did the hand steps.
- **By reading the code, not by clicking:** the walk through every settings page and the
  shell as a Sales Manager and a Sales User for other controls a role can never use. None
  was found.
- A Sales Manager's own row on Users still shows the role dropdown, as Vue.

## Found in `permissions-6`

- **Built:** the five findings of the Unit 8 review and the two of the `permissions-5`
  tester, each with a test that fails without it where there is something to test.
- **Not reviewed by a fresh reviewer:** these fixes themselves.
- **Not tried in a browser:** a pasted or dropped picture being ignored without write.
- The script's picture `deal-write-false-comment` is taken on the Data tab, not with the
  comment box open; it is left out of the evidence. The step's assertion reads the comment
  box; only the picture's timing is off. Not corrected.
- **Still open from Unit 8, for you or for Unit 9:** a refused save shows the sentence as a
  toast and again on the "Error occurred" page; a contact's email and phone rows do not
  follow write (every CRM role may write a contact today); the Data tab's Save was seen to
  enable only after leaving the field (not compared with Vue); React offers no Create New on
  link fields in the create forms, Convert to Deal and the Data tab, where Vue does (a gap
  for Unit 9's list); nobody inside a sales hierarchy was tried in any Unit 8 milestone.

## Found in `gaps-1`

- **Nothing was tried in a browser**: the list comes from reading both codebases. No screen
  changed, so there is no browser evidence for this milestone.
- **How it was made:** four read-only surveys, one builder who re-checked each of their 41
  entries (30 confirmed, 4 corrected, 7 merged, 3 not differences), then the review above.
- **Checked by me:** the list read in full; the four checks (918 unit tests); the diff
  touches documents and two comments only.
- **React already has every user-visible fix Vue made since 24 Aug 2026** (192 files read).
- **New for your decisions when you order the list:** a dark theme (large, not in the plan);
  the Geolocation field needs a map library (a new dependency); translations need catalogues
  that `backend_v2` does not have (backend work first); what the date controls should look
  like.
- **Records that had gone stale** (VUE_DIVERGENCES 29, 34, 41, 55, 61) are corrected, each
  with its evidence in the commit.
- The data import page still tells the user the upload is not served, which is no longer
  true; it is gap P3, not changed here.

## Found for later units

- Calls the route table cannot carry as the screens send them (each is refused or answered
  with an error until its unit reshapes it): the timeline (`get_activities` sends no record
  type), attachment upload and delete,
  duplicating an assignment rule, the WhatsApp tab naming leads on a deal, creating a deal
  with a contact (Units 3, 4 and 6).
- `check:api` proves each address in the table is served, not that each call site sends the
  inputs the route needs; a call that does not is refused in the browser (the list above).
- A lead that was ever assigned cannot be deleted with a plain delete: its notification
  links to it and the backend answers 417 (both backends). Bulk delete with "delete linked"
  works. The delete dialogs of `lists-5` and Unit 3 must offer what Vue offers here.
- A task that an assignment notification points at cannot be deleted, even with "delete
  linked" (`POST /api/v1/tasks/bulk-delete/` answers it as failed). This is known and decided:
  it follows upstream (`docs/FINDINGS.md`, the delete-link check; `docs/UPSTREAM_BUGS.md` 62).
  `lists-5` and Unit 5 show the backend's refusal as Vue does; nothing is built around it.
- Missing in the other six lists: VUE_DIVERGENCES 34 (sizes in the `react/lists-2` report).
- Missing in the Leads list, small: the colour dot in Create Lead's status select, rows as
  real links, the breadcrumb's view dropdown (`lists-3`), ticking the welcome step for a
  first lead (Unit 5), Lead Owner shown as a person in Create Lead. Large: the import entry
  and the Edit Fields Layout button (PLAN section 5).
- Bulk actions: nobody sees a success toast after Bulk Edit, Assign To or a delete, and a
  refused single delete leaves its dialog open, both as in Vue. The bulk delete dialog shows
  its second confirmation inside the same box. Assign To adds to the existing assignees. The
  exported "Assigned To" cell holds the stored list text (`["Administrator"]`), as the
  backend writes it.
- For Unit 8: the bulk menu's Edit, Delete, Assign To and Clear Assignment show for every
  user and the server decides record by record; on a public kanban view a Sales User can still reorder, recolour and change
  settings for that visit (nothing is saved); any user can drag any card they see and the
  server decides. Make Public is offered to whoever Vue counts as a manager, which includes a
  System Manager who is not Administrator; the backend allows only Administrator and a Sales
  Manager. Create shows on every list for every user, and each create succeeded for a
  Sales User (no list's create is withheld from one); Delete on a note's card shows for every
  user, and backend_v2 lets any CRM user delete any note. "Make public" on a view shows for every user; More Options shows for managers
  only until Export exists (`lists-5`); the dashboard's Reset button and the Settings link show for every user, and
  Settings lists every section (Users, Email accounts, Telephony…) to a Sales User.
- For Unit 5: notifications open as a page (Vue: a side panel on wide screens); Getting
  started links to the welcome page (Vue: frappe-ui's panel); a password change does not tick the welcome checklist's password step.
- For Unit 6: Profile shows empty first and last names; the photo upload is still marked
  unserved; the ERPNext entry is still listed.

## How this session's environment was set up

PostgreSQL 17 (container), Redis, `backend_v2` on port 8001 with a generated local `.env`
and `seed_dev_data` (the four users; no leads or deals), Vite on 5174, the system Chromium.
