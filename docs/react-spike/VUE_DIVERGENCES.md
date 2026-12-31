# Where the React client differs from the Vue one

**Every place `frontend-react/` behaves differently from `frontend/`, and why.** The backend
port keeps `UPSTREAM_BUGS_PHASE_*.md` for the same reason and it earned its place there: when
something behaves oddly, the first question is *"is that a port bug, or did we mean that?"*
and this file is where the answer lives.

**Numbering is one sequence.** Continue from the highest number here, never from the number a
runbook happens to quote.

## What belongs here

* **A deliberate behaviour change.** React does something the Vue client did not, and we
  chose it. Record what a user would notice.
* **A Vue bug we did not reproduce.** State how you know it is a bug, and check nothing reads
  the behaviour before diverging.
* **A Vue bug we *did* reproduce**, because a user sees the result and matching it matters
  more than fixing it.
* **A gap** — Vue does something we have not built yet. Not a divergence forever, but it is
  one today, and an unrecorded gap reads as a bug to the next person.

## What does not belong here

Per-run narrative. The runs' own reports (`CONVERSION_RUN_<N>.md`) carry what happened, what
Codex raised, and where the code was weak. **This file carries only what is still true**, so
it can be read on its own without reading every report that preceded it.

> **A note on where these come from.** Entries 1–4 were raised by Codex during run 1 and
> recorded only inside `CONVERSION_RUN_1.md` §5. That is a per-run document, so by run 3 they
> would have been invisible without re-reading an old report. Lifted here so they survive.

---

## 1. ~~A named saved view renders with default parameters~~ — CLOSED in run 2

Both halves landed: `frontend-react/src/list/useViews.ts` resolves the view client-side and
sends its stored parameters, and the picker creates and deletes `CRM View Settings` rows.
Asserted in the harness by loading a saved view's URL cold, with no `filters=` in it, and
getting the filtered rows back.

Kept rather than deleted because the entry above it explains what "closed" means, and a
reader who remembers this gap needs to find that it is gone.

## 2. A revisited filter state can serve from cache

**Where:** `frontend-react/src/api/hooks.ts` — `staleTime: 30_000`

Vue's `createResource` refetched on every parameter change. TanStack Query serves a cached
result for 30 seconds when the same key comes back — so filtering to X, back to Y, then to X
again inside half a minute shows the first X response rather than a fresh one.

**Us:** *Diverge, deliberately.* It is what the library is for, mutations invalidate, and the
window is short. Recorded because it **is** a user-visible behaviour change and the next
person should not find it by surprise and "fix" it.

**If it ever bites:** the symptom is stale rows after someone else edits a record, within 30
seconds, on a filter you have already visited. That is the trade, not a bug.

## 3. `keepPreviousData` is on `useGetData` only

**Where:** `frontend-react/src/api/hooks.ts` — not on `useDocList` or `useMethod`

Changing parameters on those two blanks the list to a loading state instead of holding the
previous rows.

**Us:** *Gap, currently inert.* No caller of either changes its params today, so nothing shows
it. **It becomes a real defect the first time one does** — which is worth knowing before the
next ninety call sites get written, rather than after.

## 4. A failed token refresh redirects; Vue only cleared and threw

**Where:** `frontend-react/src/api/client.ts` vs `frontend/src/auth/jwtRequest.js`

Vue cleared the tokens and let the error propagate; its router guard then bounced the user to
Login on the next navigation. React redirects to `/login` from the interceptor.

**Us:** *Diverge, deliberately.* Same user-visible outcome by a shorter path — there is no
equivalent always-mounted guard here. Recorded because the *mechanism* differs, and anyone
tracing "why did I end up at Login" should find this rather than reverse-engineer it.

## 5. Where the kanban board differs from Vue's

**Where:** `frontend-react/src/list/KanbanBoard.tsx`, `KanbanSettings.tsx`, `ListView.tsx`,
`kanbanCards.tsx`; Vue: `components/Kanban/KanbanView.vue`, `KanbanSettings.vue`, the kanban
parts of `ViewControls.vue`, `pages/Leads.vue`, `Deals.vue`, `Tasks.vue`.

Since `react/lists-4` the board does what Vue's does: columns with colours, Delete and Add
Column, Reload Columns, Load More per column, a card moved to another column, cards reordered in
a column and columns reordered (stored as Vue stores them), Kanban Settings, a column's "+".
What a user still notices:

* **A card moved to another column** lands where the server puts it, because the board reloads
  after the move; Vue leaves it where it was dropped until the list next loads.
* **While dragging**, a line shows where a card will land; Vue's board moves the card itself out
  of the way. A column being dragged shows no marker.
* **Touch screens:** the browser's drag and drop does not start from a touch in most mobile
  browsers, so cards and columns cannot be dragged there; Vue's board can (after a 200 ms hold).
  A library would fix this, and the milestone adds none.
* **A card's values** are drawn by the list's own cells, as the list draws the same column (a
  user's avatar the list's size; a lead's organization as text, where Vue's card puts an
  initial before it).
* **Create after a column's "+"** starts empty; Vue keeps the column's value in the page's
  shared defaults, so the next Create on that page starts in that column too (a Vue bug, not
  reproduced; nothing reads it).
* **Reload Columns with no stored view** (a standard board never changed) asks the board again;
  Vue sends the refresh with no view name and then asks the board again.
* **The columns stored** leave out the counts the list answered; Vue stores them in the view
  too. Nothing reads them: the server counts on every read.
* **Make a Call** on a card is offered only while Exotel is enabled and places the call as every
  call button does (entry 67). A task's card does not open the task
  (entry 34).

**Us:** *Gap* (touch), *Diverge, deliberately* (the rest, each small).

## 6. Currency is formatted client-side from the row's own currency field

**Where:** `frontend-react/src/list/Cell.tsx`

Frappe formats currency server-side with per-user precision settings. React reads the row's
`currency` and falls back to a plain number.

**Us:** *Diverge, knowingly incomplete.* Better than the hardcoded USD it replaced, and wrong
for any user whose precision settings differ from the default. Fix it when a real user has
non-default precision, not before.

## 7. ~~There is no email composer, because the backend does not serve the send~~ — CLOSED in `react/activities-1`

backend_v2 serves the send (`POST leads/<name>/send-email/`, `POST deals/<name>/send-email/`;
PORT_MAP, act-9). The composer sends through it as Vue's `CommunicationArea.vue` does; what still
differs is entry 48, what is not built is entry 49.

## 8. ~~Attachments can be listed and deleted, but not uploaded~~ — CLOSED in `react/activities-3`

backend_v2 serves the upload (`POST <resource>/upload/`, multipart) and the delete
(`POST <resource>/<name>/delete-attachment/`). The Attachments tab, its upload dialog, the profile
photo and pictures pasted into a comment or an email use them; what still differs is entry 52, what
is not built is entry 53.

## 9. ~~Sort and filter options come from `fields`~~ — CLOSED in run 3

`ViewControls` calls `crm.api.doc.sort_options` and `crm.api.doc.get_filterable_fields`
now, which are the curated subsets Vue has always used. Columns still come from the
payload, because the column set *is* the payload's.

**One thing found doing it, still true:** both endpoints can return the same `fieldname`
twice — `name` appears in the standard fields and again in the doctype's own, and the
server does not merge them. `useFieldOptions.ts` dedupes, first occurrence winning.
Without it React warns about duplicate keys and may drop one.

**Still open from that entry:** `get_quick_filters` and `get_group_by_fields` are served and
unused. Quick filters are a row of one-click filters above the list that React has no
equivalent of at all; group_by uses a hardcoded `owner` rather than offering the fields the
endpoint returns.

## 10. ~~Comments are plain text; the Vue client writes HTML~~ — CLOSED in run 5

**Where:** `frontend-react/src/record/CommentBox.tsx`, `ActivityTimeline.tsx`

`add_comment` stores `content` verbatim. React used to post plain text from a textarea and
render every comment as text, never as HTML, because a comment written in the Vue client is
HTML authored by another user and `dangerouslySetInnerHTML` on it is stored XSS.

**Closed the way the entry said it had to be closed** — a sanitiser *plus* the editor,
never an unescape. `components/RichText.tsx` holds both halves; `RichTextView` runs
DOMPurify on every render and there is no unsanitised path in that file on purpose.

---

## 11. Settings rows are edited through one generic form, not a per-doctype editor

**Where:** `frontend-react/src/pages/settings/DoctypeList.tsx`

Six Vue settings screens have a hand-written editor each — `EditEmailTemplate.vue` is 246
lines, and `EmailTemplate/`, `Sla/`, `Hierarchy/`, `LeadSyncing/`, `AssignmentRules/` and
`EmailAccountList.vue` come to roughly 1,400 lines between them, most of it the same
list-and-dialog. `DoctypeListSettings` is one component behind all six, and editing goes
through the same field list as creating.

**Update (`react/settings-3`):** the Sales Hierarchy has left the shared form for its own page
(entry 62); the shared form named a field the model does not have.

**Update (`react/settings-4`):** Email Accounts and Email Templates have their own pages as Vue
draws them (entry 63), a template's name is renamed on Edit, and the shared form is left with
SLA and Lead Syncing.

**Update (`react/settings-5`):** SLA Policies has its own page as Vue draws it (entry 64); the
shared form named a field the model does not have (`service_level`, not `sla_name`). The shared
form now serves Lead Syncing alone, which has no menu entry, as in Vue, and is left as it was
until the owner decides whether it is built.

**Update (`react/review-fixes-4`):** the owner decided on 29 Dec 2026. Lead Syncing's page is kept but its
route is commented out, so `/settings/lead-syncing` is the invalid page for everyone: Vue's menu has it
commented out too, and the page asks for a column the backend's lead forms do not have (`enabled`). No
page a user can open uses the shared form now. WhatsApp's (`settings=whatsapp`), in no one's menu, opens for a Sales
Manager and an administrator, the roles Vue's commented-out item names; anyone else goes to the first page
of their list (entry 18).

**Us:** *Diverge.* The shared form is the right trade for six screens that are the same
shape, and it is why editing arrived on all of them in one change rather than six.

**What is genuinely lost**, and worth knowing before someone calls it a bug:

* ~~**The email template body is a plain textarea**~~ — **closed in run 6.** It was the one
  case where the shared form was not merely plainer but *wrong*: `response` is HTML the
  composer inserts verbatim, so a textarea produced plain-text emails. Email templates now
  have their own screen (`settings/EmailTemplates.tsx`) with the rich-text editor, the
  `use_html` toggle and both body columns.

  **Correction to this entry as first written:** it claimed Vue offers "`{{ doc.field }}`
  variable insertion". It does not — `EditEmailTemplate.vue` has no picker of any kind. You
  type `{{ field }}` by hand, and it shows examples as placeholder text. Ours does the same
  with a hint line. The gap that was recorded here was half imagined, which is its own
  lesson: a divergence written from a glance at a screenshot is a guess.
* **No per-doctype validation before save.** The server still validates; the difference is
  that the message arrives as a toast after the round trip rather than beside the field.
* **`name` is read-only once a row exists.** Renaming a document is a separate operation in
  Frappe and this form does not do it.

## 12. A refused sign-in shows the backend's own sentence

**Where:** `frontend-react/src/pages/auth/Login.tsx`; Vue: `frontend/src/stores/session.js`
(the `login` resource's `onError`) and `frontend/src/pages/auth/Login.vue`.

The Vue store's `onError` throws `Invalid Email or Password` whatever the backend said, so
`Login.vue` shows that one sentence for a wrong password, a disabled account, a lockout and a
missing field alike. React shows backend_v2's sentence for each, verbatim
(`API_CONTRACT.md` §2): `Invalid login credentials`, `User disabled or missing`, `Your account
has been locked and will resume after 60 seconds`, `Both usr and pwd are required`. It keeps
Vue's sentence only when no answer came back (the server unreachable). Same place on the
page, same red line under the fields.

**Us:** *Diverge, on the milestone brief's instruction* (`react/transport-1`): a disabled or
locked-out user is told why, instead of being told the password was wrong. Nothing is given
away that the backend does not already send: `Invalid login credentials` still does not say
whether the address or the password was wrong.

## 13. The password and invitation screens show the backend's sentence

**Where:** `frontend-react/src/pages/auth/ForgotPassword.tsx`, `UpdatePassword.tsx`,
`AcceptInvitation.tsx`; Vue: the same pages in `frontend/src/pages/auth/`.

The Vue pages show `e.message` for a refusal. frappe-ui (1.0.0-rc.2, `utils/frappeRequest.ts`)
builds that from the request URL, `exc_type` and `_error_message`, and backend_v2 sends no
`_error_message`, so a Vue page would show the request's address followed by
`LinkNoLongerValid` (or another exception type) where the sentence belongs. React shows backend_v2's sentence verbatim (`_server_messages`, as
`errorMessage` reads it): `The reset password link has either been used before or is
invalid`, `The reset password link has been expired`, the password policy's first message,
`Invalid or expired key`, and the rate limit's sentence. Same place on each page.

**Us:** *Diverge: a Vue bug not reproduced*, on the milestone brief's instruction
(`react/transport-2`: "the backend's message verbatim"). Nothing reads the Vue string.

## 14. The guest auth calls go out without the stored token

**Where:** `frontend-react/src/api/client.ts` (`GUEST_CALLS`, `isGuestCall`); Vue:
`frontend/src/auth/jwtRequest.js`, which adds the token to every call.

Forgot password, accept invitation, and set password with a reset key are sent with no
`Authorization` header and are never refreshed on a 401, as login already was. Set password
with the current password (no key) keeps the token: it acts for the token's user.

**Us:** *Diverge, deliberately.* backend_v2 authenticates before it reads the input, guest
routes included (API_CONTRACT §5). In a browser whose session has fully expired, Vue sends the
stale token, the call is refused with 401, the refresh fails, and the page shows an error;
React's interceptor would also move to the login page (entry 4), losing the link's key. With
no token the link simply works.

## 15. Links built for `/crm` open the same screen at the root

**Where:** `frontend-react/src/router.tsx` (`vueBaseRoute`), `src/lib/vueBase.ts`.

backend_v2 builds the links it emails for the Vue app, which is served under `/crm`:
`…/crm/update-password?key=…` and `…/crm/accept-invitation?key=…`. React is served at the
root, so any `/crm/…` address is redirected to the same path without the prefix, query and
hash kept. A user opening an emailed link sees the address bar lose `/crm`.

**Us:** *Diverge, necessarily*: the links are backend_v2's and it is not changed to suit React
(`docs/react/PLAN.md` §6). When the Vue app is retired the backend can drop the prefix and
this route can go.

## 16. ~~Change password: opened from the Profile header~~ — CLOSED in `react/settings-2`

**Where:** `frontend-react/src/pages/settings/Profile.tsx`, `src/components/ChangePasswordDialog.tsx`;
Vue: `ProfileSettings.vue` (a "Password" row with its own "Change Password" button),
`ChangePasswordModal.vue`, and the sidebar's "Setup your password" onboarding step.

The dialog is Vue's (fields, the line under them, when Update is enabled, the toasts). One gap:
the button that opens it sits in the Profile page's header rather than in a "Password" row. Since
`react/pages-4` a successful change ticks the `setup_your_password` step and the step opens the
dialog, as in Vue. The dialog shows an error as a toast, as Vue does.

**Us:** *Gap.* The Profile screen is Unit 6's.

**Closed in `react/settings-2`:** the button is in Profile's "Password" row, as in Vue.

## 17. One layout: the narrow sidebar is a drawer of the same tree

**Where:** `frontend-react/src/components/layout/AppLayout.tsx`; Vue: `App.vue` (`Layout`),
`components/Layouts/DesktopLayout.vue`, `MobileLayout.vue`, `components/Mobile/MobileSidebar.vue`,
`MobileAppHeader.vue`.

Vue picks `MobileLayout` once, when the page loads, if the window is narrower than 640px; its
drawer holds `AppSidebar` with `mobile` set (no Dashboard, no footer, never collapsed). React
has one layout and switches at the same 640px as the window is resized: below it the same
sidebar opens as a drawer from a menu button, with the same entries Vue's mobile sidebar shows.
The narrow header holds only the menu button, as `MobileAppHeader.vue` does. The boot values
(`POST /api/v1/boot/`) are read once the shell is up, not before the app mounts as `main.js`
does; nothing on the sign-in pages reads them.

**Us:** *Diverge, deliberately* (`docs/react/PLAN.md` §5: one responsive layout instead of a
separate mobile one).

## 18. Settings is a dialog over the current screen, as in Vue, and the address keeps it open

**Where:** `frontend-react/src/pages/settings/SettingsDialog.tsx`, `SettingsLayout.tsx`,
`settingsNav.ts`, `settingsParam.ts`, `settingsScreens.ts`, `useSettings.ts`, `unsavedEdits.ts`,
`src/components/layout/AppLayout.tsx`, `src/router.tsx` (`settingsRoutes`); Vue: `UserDropdown.vue`
(`showSettings`), `composables/settings.js`, `components/Settings/Settings.vue`.

Settings opens as Vue's does: a dialog over the screen the user is on, which stays drawn, dimmed,
behind it. The user menu opens it on the first screen of the user's list (Profile), the
getting-started step on Invite User, the email template picker's Create on Templates. It has Vue's
size and density: 1024 px wide, the list in a grey column with 28 px rows, the screen beside it. The
list is Vue's: its groups, labels, order and conditions (`isManager()`, `isAdmin()`), so a Sales User
sees Profile, Preferences, Templates and Telephony, a Sales Manager everything but Defaults, a System
Manager everything. What still differs:

* **The open screen is in the address**, as the `settings` parameter of the screen behind
  (`/leads/view/list?settings=users`; Emails & Signature is `settings=profile/email`, written
  `profile%2Femail`), so it can be linked and survives a reload. Vue's dialog is not in the address,
  and a reload closes it. Closing takes the parameter out and leaves the rest of the address (filters,
  view, the record's tab) as it was. Going to another screen closes Settings.
* **The addresses `/settings/...` still open**: each goes to the home screen with that screen of
  Settings over it, after signing in if need be. Vue has no such addresses.
* **The browser's Back closes Settings**, in one step however many of its screens were opened. In
  Vue it leaves the page under the dialog.
* **There is a close button** at the top right. Vue's dialog closes by Escape or a click outside
  only.
* **While any settings form has unsaved edits, Escape and a click outside do nothing**; the close
  button and Back still leave. Vue holds the dialog open so only for an assignment rule and an SLA
  policy, and Escape or a click outside drops the edits of the other forms. The rule and the policy
  ask first (entry 64).
* **On a phone the dialog fills the screen**, with the list as a row above the content.
* **An address naming a screen the user's list does not show opens the first screen of their
  list**, before anything of the one named is loaded or drawn. An empty `settings` does the same. A
  value that names no screen (`?settings=erpnext`), and an address under `/settings` that is none
  (`/settings/erpnext`), draw the invalid page, as any other.
* **Brand and Home Actions stay on their page after Update**; Vue closes the dialog.
* **The pages Vue's list hides by the owner's decision of 16 Oct 2026** (WhatsApp, Lead
  Syncing) stay unlisted. WhatsApp's old React page opens by its address for a Sales Manager and
  an administrator only; Lead Syncing's does not open (entry 11). ERPNext has no page (PE-83).
* **The icons are this app's set** (entry 21).
* **The getting-started panel is not drawn while Settings is open**, where Vue's dialog overlay
  covers it; it comes back as it was, open or minimised, on closing Settings
  (`showsOnboardingPanel` in `src/components/layout/shell.ts`).

As in Vue, a call popup that is open or arrives while Settings is open is under the overlay: it is
seen dimmed and used after closing Settings. Toasts are above it and can be clicked.

**Us:** *Diverge, deliberately*. Pages until `react/settings-look-1`, which made them a dialog on
the owner's decision of 31 Dec 2026; over the current screen, with the address keeping it open, since
`react/settings-look-2` (the owner, the same day). The sections by role, once a gap, are closed in
`react/settings-1`.

## 19. ~~Notifications opens the Notifications page on a wide screen too~~ — CLOSED in `react/pages-2`

A wide screen's Notifications entry now toggles Vue's panel beside the sidebar; the narrow
sidebar opens the Notifications page, as Vue's mobile sidebar does. What remains different is
entry 57.

## 20. ~~Getting started and Help open the welcome checklist~~ — CLOSED in `react/pages-4`

The sidebar's banner and Help now open Vue's getting-started and help panel, read from the
framework's source (Frappe `ui/src/components/Onboarding`, tag v15.126.0). What remains different
is entry 59. The persona wizard is still not built (`PLAN.md` §5: left out on purpose).

## 21. Sidebar icons are this app's set; a saved view's named icon shows its list's icon

**Where:** `frontend-react/src/components/layout/SidebarRow.tsx`, `SidebarViews.tsx`,
`src/list/ViewBreadcrumbs.tsx`; Vue: `AppSidebar.vue` (`getIcon`), `components/Icon.vue`,
`ViewControls.vue` (`getIcon`).

The sidebar draws lucide-react icons where Vue draws its own icon components. A saved view's
icon is shown when it is an emoji, in the sidebar and in the view dropdown; an icon stored by
name (a lucide sprite name in Vue) is drawn as its list's icon (in the dropdown, its view type's)
instead, because loading any named icon would ship every icon in the bundle. As in Vue, a Tasks view with no icon shows the pin.

**Us:** *Diverge, deliberately*, for bundle size.

## 22. A user the directory does not list is looked up also after the full list arrives

**Where:** `frontend-react/src/list/useLookups.ts` (`useUsers`), `src/list/userInfo.ts`; Vue:
`stores/users.js` (`getUser`, `queueResolve`, `crm.api.session.get_user_info`).

Both read the directory at start and the full list (`include_all`) when the browser is idle,
and both ask `users/info/` for a name neither has, batched per tick, at most 200 a call. The
full list holds every user only for a System Manager (`backend_v2/accounts/directory.py`); for
a Sales Manager or Sales User it is the CRM users again. Vue stops asking once the full list is
in, so for those roles an owner or author outside the CRM users who is first shown after that
keeps the stub (the address's local part) until a reload. React asks for any name the lists do
not have, once per name, whenever it is first shown.

**Us:** *Diverge: a Vue bug not reproduced* (`react/transport-3` review). Vue's condition
assumes the full list covers everyone, which holds for a System Manager alone.

## 23. Sign-out with an expired access token revokes the refresh token it ends with

**Where:** `frontend-react/src/api/client.ts` (`callLogout`), `src/auth/session.tsx`; Vue:
`stores/session.js` (`logout`, `makeParams`), `auth/jwtRequest.js`.

Signing out sends the refresh token so the backend blacklists it. With an expired access token
the call is refused with 401, the client refreshes (the backend blacklists the old refresh token
and issues a new one) and sends the call again. Vue sends again the body it built first, with
the old token, so the new refresh token stays valid after sign-out. React writes the body when
the request goes out, so the second call carries the new token and it is the one blacklisted.
Nothing a user sees changes: both end on the login page.

**Us:** *Diverge: a Vue bug not reproduced* (`react/transport-3` review). Nothing reads the
token left valid.

## 24. A 401 that is not about the token is not refreshed and sent again

**Where:** `frontend-react/src/api/client.ts` (`isAuthError`); Vue: `auth/jwtRequest.js`, which
refreshes on every 401.

A request refused with 401 is refreshed and sent once more only when the body's exc_type is
`AuthenticationError`, or there is no exc_type. `update_password` with a wrong current password
answers 401 `WrongPassword` (`backend_v2/accounts/front_door.py`): React shows its message
after one attempt. Vue refreshes and sends it again, so one wrong attempt counts twice toward
the login lockout and the hourly limit, and when the refresh fails it moves to the login page
instead of showing the message.

**Us:** *Diverge: a Vue bug not reproduced* (`react/transport-3` review). No other route in
backend_v2 answers 401 with another exc_type.

## 25. The user menu opens only web addresses

**Where:** `frontend-react/src/components/layout/shell.ts` (`isOpenableRoute`), `UserMenu.tsx`;
Vue: `components/UserDropdown.vue` (`window.open(_item.route, …)` and
`window.location.href = app.route`).

A custom row of `FCRM Settings.dropdown_items` and an entry of the Apps list open their route
only when it is an `http:` or `https:` address or one relative to the app; a route with any
other scheme (`javascript:`, `data:`, ...) does nothing when chosen. Vue opens the route as
given.

**Us:** *Diverge, deliberately* (`react/transport-3` review): React runs no code taken from
stored data. A row an administrator saves with a web address behaves as in Vue.

## 26. (removed: React now decides "signed in" as Vue's session store does — from the token at load, then on sign-in and sign-out only — so an access token that expires in an open tab is refreshed, not sent to login; `src/auth/tokens.ts` `getSessionUser`)

## 27. Dates offer no Timespan filter

**Where:** `frontend-react/src/list/filterGrammar.ts` (`operatorsFor`); Vue: `components/Filter.vue`
(`getOperators`, `timespanOptions`).

Vue offers Timespan (Last Week, This Month, …) as an operator on Date and Datetime fields. React
does not. backend_v2 has no `timespan` operator (`core/filters.py`, `_OPERATORS`): a filter
`{"creation": ["timespan", "this year"]}` is read as an equality with a list value and answers
500 `TypeError` (`GET /api/v1/leads/list-view/`); `backend/frappe_core/filters.py` reads it the
same way.

**Us:** *Gap, a backend one.* Vue on backend_v2 fails the same way. React offers the operator
once backend_v2 serves it (reported in the `react/lists-1` report).

## 28. A list's filters, sort and group-by field are in the URL as well as on the user's view

**Where:** `frontend-react/src/list/ListView.tsx`, `useListView.ts`, `viewSearch.ts`,
`useViewSettings.ts`; Vue: `components/ViewControls.vue` (`getParams`, `updateFilter`,
`updateSort`, `updateGroupBy`, `createOrUpdateStandardView`, `saveView`).

As in Vue, with no saved view selected every filter, sort, group-by and column change is
written to the user's standard view of that list (`create_or_update_standard_view`) and the list
reopens from it, on any device; another user's list is not affected. React also keeps the
filters, sort and group-by field in the address (`?filters=`, `&order_by=`, `&group_by=`), and
what the address names wins over the view: a filtered list can be linked and survives a reload
and the Back button. A list opened from such a link writes the linked filters to the user's
standard view with the next change made on screen, as Vue writes whatever is on screen. On a
saved view a change stays in the address until Save Changes or Cancel, where Vue holds it in
memory: a reload keeps it. A write sends the view's stored kanban settings and default flag back
with it, where Vue sends the ones on screen and drops the default flag (backend_v2 then clears
it). Clearing the sort leaves the default `modified desc`; Vue sends an empty `order_by`, which
backend_v2 answers unordered until the next load. The router writes a view's name quoted
(`?view=%2216%22`); `?view=16`, as Vue writes it, opens the same view.

**Us:** *Diverge, deliberately* (the address: an existing React decision, kept in
`react/lists-1`; the per-user settings as Vue's since `react/lists-3`).

## 29. What the leads list does not have yet

**Where:** `frontend-react/src/list/`, `src/pages/Leads.tsx`; Vue: `ViewControls.vue`,
`pages/Leads.vue`, `LeadsListView.vue`, `Modals/LeadModal.vue`.

* **More Options** holds Export (everyone, not on kanban, not on Notes) and Customize Quick
  Filters (managers), as Vue's (since `react/lists-5`). Vue also offers Import (System Managers);
  data import is a large missing feature (PLAN.md section 5), so React does not. Three rules
  Vue added on 9 Nov 2026 (`0aee64d`) belong to that feature when it is built: the Import entry
  is offered to a System Manager or Administrator only (`ViewControls.vue`, `isAdmin()`), an
  import takes a CSV file only (Vue's `DataImport.vue` hides the framework screen's Google
  Sheets choice), and the import's preview refreshes itself on the backend's
  `data_import_refresh` event, which `backend_v2` sends (`core/data_import/services.py`).
* **Create Lead** has no Edit Fields Layout button (layout editors, PLAN.md section 5) and its
  status Select shows no colour dot. Creating a lead ticks the onboarding step
  `create_first_lead` since `react/pages-4`, as Vue's does.
* **Rows** open on a click, not as links: a middle-click does not open the lead in a new tab,
  and the list does not return to its scroll position.

**Us:** *Gap.* Sizes are in the `react/lists-1` report.

## 30. Clicking an SLA badge filters on the SLA status

**Where:** `frontend-react/src/list/Cell.tsx`, `cellValues.ts` (`cellFilter`); Vue:
`LeadsListView.vue` (`applyFilter` with the badge's `item`), `ViewControls.vue` (`applyFilter`).

Clicking a value in a list filters on it. For the SLA badge Vue filters on the badge's `label`,
which while a response is due is its tooltip, the due date (`Dec 15, 2026 …`), so the filter
matches no lead. React filters on the stored status (`First Response Due`).

**Us:** *Diverge: a Vue bug not reproduced* (`react/lists-1`). Nothing else reads the filter.

## 31. A form reads only the plain `depends_on` comparisons

**Where:** `frontend-react/src/record/dependsOn.ts`, `CreateModal.tsx`; Vue:
`utils/expressions.js` (`evaluateDependsOnValue`), `FieldLayout/Field.vue`.

A field with a `depends_on` is drawn only while it holds. Vue runs an `eval:` expression as
JavaScript. React runs no code taken from stored data, so it reads `doc.<field>` compared with
`==`, `===`, `!=` or `!==` to a quoted string, a number, `true`, `false` or `null`, a bare
`doc.<field>` or `!doc.<field>`, and a plain fieldname; any other expression shows the field, as
Vue does when an expression fails. The stock layouts use only these (the call log's Caller shows
on an outgoing call, Call Received By on an incoming one). An administrator's layout with a
longer expression shows its field where Vue might hide it.

**Us:** *Diverge, deliberately* (`react/lists-2`): React runs no code from the database.

## 32. Clicking a call's caller, receiver or status filters on the stored value

**Where:** `frontend-react/src/list/Cell.tsx` (`callPartyCell`, `callStatusCell`); Vue:
`CallLogsListView.vue`, `utils/callLog.js` (`getCallLogDetail`), `ViewControls.vue`
(`applyFilter`).

Clicking a value in a list filters on it. Vue's call log cells are objects, and `applyFilter`
filters on their `label`: the caller's or receiver's display name (`Ada`, `Unknown`) and the
status's words (`Declined` for Busy, `Missed Call`), none of which is a stored value, so the
filter matches no call. React filters on the stored value (the user id, `Busy`).

**Us:** *Diverge: a Vue bug not reproduced* (`react/lists-2`), as 30. Nothing else reads the
filter.

## 33. A task's priority shows its coloured dot

**Where:** `frontend-react/src/list/taskIcons.tsx`; Vue: `components/Icons/TaskPriorityIcon.vue`.

Vue's priority mark binds `:class="({ 'bg-red-500': … }, $attrs.class)"`: the comma operator
throws the colour object away and keeps only the class the caller passes. The tasks list passes
none, so the dot has no colour and shows nothing before High, Medium or Low. React draws the
dot the component's colours mean: red for High, yellow for Medium, grey for Low.

**Us:** *Diverge: a Vue bug not reproduced* (`react/lists-2`). It is a mark beside the
priority's name; nothing reads it.

## 34. What the other six lists do not have yet

**Where:** `frontend-react/src/pages/` (`Deals`, `Contacts`, `Organizations`, `Tasks`, `Notes`,
`CallLogs`), `src/record/CreateModal.tsx`; Vue: the same pages, their list views and modals.

* A task's row and card, a note's card and a call log's row open their dialogs, and `?open=<name>`
  is read, since `react/pages-1` (entry 56).
* **The create modals** have no Edit Fields Layout button (PLAN.md section 5), and the Deal's
  status Select shows no colour dot. Since this entry was written these were built as Vue's: a
  new task or note ticks its onboarding step (`react/pages-4`; Vue has no step for a new deal),
  Address on a new contact or organization is a picker with Create New and Edit through the
  Address form (`react/records-3`), Salutation and Gender are searchable pickers, and a call's
  Duration is Vue's duration input (`react/activities-2`).
* **Rows and cards are not links**, as 29 says for leads: a deal's, contact's or organization's
  row and a lead's or deal's kanban card open on a click, so a middle-click does not open a new
  tab, and no list returns to its scroll position (Vue keeps it per list, `ListRows.vue`).
* **Cells:** a Rating column shows its number, not Vue's stars; a task's description column is
  its text, not the rendered rich text.
* **Custom list actions** (`CustomActions`, from a form script's `listActions`) are not shown:
  React runs no stored form scripts (PLAN.md section 6).
* Bulk actions are built (`react/lists-5`, entry 39); kanban (Tasks) is entry 5.

**Us:** *Gap.* Sizes are in the `react/lists-2` report.

## 35. A view's icon is typed as an emoji

**Where:** `frontend-react/src/list/ViewBreadcrumbs.tsx` (`ViewModal`); Vue:
`components/Modals/ViewModal.vue` (frappe-ui's `IconPicker`).

Vue's Create View, Edit View and Duplicate View pick the icon from lucide's icons by name.
React's dialog has a text field for an emoji, which both apps draw beside the view's name. A
view whose stored icon is a lucide name keeps it until the field is changed; React draws it as
its list type's icon (entry 21).

**Us:** *Diverge, deliberately*, for the reason of entry 21: drawing any named icon would ship
every icon.

## 36. Duplicating a view does not rename the original in the dropdown

**Where:** `frontend-react/src/list/ViewBreadcrumbs.tsx`; Vue: `components/ViewControls.vue`
(`duplicateView`).

Vue's Duplicate appends " (New)" to the label of the view object the views store holds, so
until the views reload the original reads "<label> (New)" in the dropdown and the sidebar, also
when the dialog is closed without duplicating. React proposes "<label> (New)" for the copy and
leaves the original as it is.

**Us:** *Diverge: a Vue bug not reproduced* (`react/lists-3`). Nothing reads the changed label.

## 37. A view's page title is not set

**Where:** `frontend-react/src/list/ListView.tsx`; Vue: `components/ViewControls.vue`
(`usePageMeta`).

Vue titles the browser tab after the view ("Leads - List", or a saved view's label) and shows a
view's emoji as the tab's icon. React sets no page title on any screen.

**Us:** *Gap*, app-wide (Unit 9).

## 38. A refused kanban move is shown and the card goes back

**Where:** `frontend-react/src/list/ListView.tsx` (`moveCard`), `KanbanBoard.tsx`; Vue:
`components/ViewControls.vue` (`updateKanbanSettings`), `components/Kanban/KanbanView.vue`.

Dropping a card in another column sends one `set_value`. When the server refuses it — a deal
or lead dropped in a lost status has no lost reason ("Please specify a reason for losing the
deal."), or a value the user may not set — Vue's call has no error handler: nothing is shown,
and the card stays in the column it was dropped in until the list next loads, so the board says
the record moved when it did not. Vue's board does not open the record screen's Lost Reason
dialog either. React shows the server's message and puts the card back in its column.

**Us:** *Diverge: a Vue bug not reproduced* (`react/lists-4`). Nothing reads the misplaced card.

## 39. Bulk actions: what React shows that Vue does not

**Where:** `frontend-react/src/list/BulkActions.tsx`, `DeleteDialogs.tsx`, `useQueuedDelete.ts`,
`ViewControls.tsx`; Vue: `components/ListBulkActions.vue`, `BulkDeleteLinkedDocModal.vue`,
`DeleteLinkedDocModal.vue`, `Modals/AssignmentModal.vue`, `Modals/EditValueModal.vue`,
`ViewControls.vue`.

The banner, the actions each list offers, their dialogs, wording and requests are Vue's. Where
the user notices a difference:

* **A bulk delete with refused items says so.** The answer lists each item that was not
  deleted with its own refusal (PE-40): "No permission to delete Contact …", or "Cannot delete
  or cancel because CRM Task … is linked with CRM Notification …". React shows them in an error
  toast titled "Bulk Operation Failed" (upstream's title for the same outcome). Vue reads no
  answer and closes the dialog as if everything went (`PARITY_EXCEPTIONS.md` PE-40, A-91 F7).
* **A bulk edit with records the server did not update says so.** The inline answer is the
  names it did not update (a lead set to a lost status with no lost reason, say); React shows
  "Failed to update {n} documents: {names}" in a "Bulk Operation Failed" toast. Vue reads no
  answer and closes the dialog. A queued edit (twenty or more) answers nothing to show.
* **A queued bulk delete (more than ten) reports its progress and outcome.** The worker sends
  `progress` and `msgprint` over the socket; React shows "Deleting <DocType>" with the count in
  a toast, then the outcome ("Deleted all documents successfully", or the failure), and reloads
  the list. Vue listens to neither and reloads once when the request is answered, before the
  worker has deleted anything, so the rows stay until the next reload.
* **A refusal of any other bulk call, of the single delete, of the unlink, or of an export is
  shown** in a toast with the backend's sentence; Vue's calls have no error handler and show
  nothing (the single delete's dialog stays open).
* **Assign To starts empty.** Vue keeps the users chosen in the dialog the last time it was used
  on that list and shows them again as already assigned, so choosing one of them again sends
  nothing. React's dialog starts with no one each time.
* **The single delete's Delete waits for the linked documents to load**; Vue's is clickable
  at once and, for a record something links to, answers 417 with nothing shown.
* **A linked document's open link** goes to `/deals/<name>` for a deal (Vue builds `/crm//` for a
  deal, a Vue bug) and is not offered for a notification (Vue opens it in Frappe's desk, which
  this app does not have).
* **Convert to Deal on several leads** shows one "Converted Successfully" per lead, as Vue does,
  and reloads once after all have answered (Vue reloads and closes after the first).
* **More Options for a Sales User on Notes** is not shown: it would hold nothing. Vue shows the
  button with an empty menu.
* **Bulk Edit's field list** comes from `get_fields` as Vue's; its value control is a native
  select, number, date or text input (Vue's frappe-ui controls), a Link picker, or the rich-text
  editor.
* **Bulk Edit sends a Check's "No" as 0.** Vue's `fieldVal || null` (`EditValueModal.vue`)
  turns it into null, which backend_v2's bulk update refuses for a Check on every record ("This
  field may not be null."), so in Vue the dialog closes and nothing changes. Upstream stores a
  Check's empty value as 0, so 0 is what "No" means.

**Us:** *Diverge: Vue bugs and silences not reproduced* (`react/lists-5`). Each concerns what
the user is told, not what is sent; nothing reads Vue's silence.


## 40. The lead record: what React shows that Vue does not

**Where:** `frontend-react/src/record/RecordScreen.tsx`, `AssignTo.tsx`, `CommentBox.tsx`,
`components/RichTextEditorImpl.tsx`; Vue: `pages/Lead.vue`, `AssignTo.vue`, `AssignToBody.vue`,
`CommunicationArea.vue`, `CommentBox.vue`.

* **A like button in the header.** Vue's lead has none (a like is a list column); the brief for
  `react/records-1` lists it, so React keeps the one it had (DEVIATIONS 17).
* **The tab is written into the address with replace**, so Back leaves the record rather than
  stepping through the tabs; Vue pushes each tab.
* **Assign To's list of people** opens inside the panel, from the CRM users React already holds;
  Vue's opens a second popover searching the same users on the server.
* **Adding an assignee to a lead with no owner** shows Vue's message, and the owner on screen
  is the one the server set (it makes the new assignee the owner, `sales/signals.py`); Vue sets
  it on screen only.
  A lead or deal that has an owner gets the new assignee as its owner too (`backend/` does the same):
  React's side panel shows them at once, Vue's goes on showing the earlier owner until a reload, and
  neither says so in a message.
* **The @ list** shows names only (Vue's shows avatars) and offers the CRM users the directory
  returns, the disabled ones left out as Vue does.
* **Make a Call** is offered only while Exotel is enabled, with no choice of calling medium
  (entry 67).

**Us:** *Diverge, small* (`react/records-1`).

## 41. What the lead record does not have yet

**Where:** `frontend-react/src/record/`; Vue: `pages/Lead.vue` and what it uses.

* The view crumb in the breadcrumb (a record opened from a saved view); the page title.
* Form-script actions and statuses (`CustomActions`, `setupCustomizations`): React runs no
  stored scripts (PLAN.md section 6).
* The Edit buttons a manager sees on the side panel, the Data tab and Convert to Deal, which open
  the layout editors (PLAN.md section 5).
* The New menu has Make a Call since `react/realtime-3` (entry 67); Attach a File and Upload Attachment open the upload
  dialog since `react/activities-3`, and WhatsApp Message (when WhatsApp is enabled) the WhatsApp
  tab since `react/activities-4`.
* The comment box's emoji picker and its fuller toolbar (headings, links). Tables since
  `react/followups-1` (96).
* No stored draft of an unsent comment: Vue keeps the comment box's text in the browser's
  storage (`useStorage('commentBoxContent-…')`), so it comes back after a reload and stays after
  sign-out. React keeps it only while the record is open: closing the box, or a send the backend
  refuses, leaves the text for when the box is opened again, as in Vue; a reload or leaving the
  record drops it. Keeping user-written text in the browser past sign-out is for the owner to
  decide (`react/records-5`).
* Side-panel controls for Dynamic Link, Time, Password, Rating, Button, Attach,
  HTML, Geolocation and the Dropdown control (none is on the stock lead layouts); the status
  colour in Convert to Deal's Status.
* The unsaved-changes warning, and scrolling the timeline to its newest entry.
* The side panel's width cannot be dragged (`Resizer`, `Lead.vue:59`), as on the deal (43).

**Us:** *Gap.* Sizes are in the `react/records-1` report.

## 42. The deal record: what React shows that Vue does not

**Where:** `frontend-react/src/record/RecordScreen.tsx`, `ContactsSection.tsx`, `SlaSection.tsx`;
Vue: `pages/Deal.vue`, `components/SLASection.vue`.

* **A like button in the header**, and the tab written into the address with replace, as on the
  lead (40).
* **The logo follows the deal's organization.** Vue loads the first organization's document once
  and keeps showing its logo and name after the organization changes; React reads the current one.
* **Make a Call with no primary contact** says "No Primary Contact Set". Vue's `triggerCall` reads
  the primary contact's mobile before checking there is one, so it fails without a message.
* **After a contact is added, removed or made primary** the deal itself is read again as well as
  its contacts: its email and mobile follow the primary contact on the server. Vue reloads only the
  contacts, so Send an Email can act on the old email until the page is reloaded.
* **A refused contact change** (a user who may not write the deal) shows the backend's message in
  a toast.
* **Make a Call** is offered only while Exotel is enabled, as on the lead (40, 67).

**Us:** *Diverge, small* (`react/records-2`).

## 43. What the deal record does not have yet

**Where:** `frontend-react/src/record/`; Vue: `pages/Deal.vue` and what it uses.

* Everything 41 lists for the lead that the deal shares: the view crumb and page title, form-script
  actions and statuses, the layout editors' Edit buttons, the New menu's other entries, the emoji picker, the rarer side-panel controls, the
  unsaved-changes warning.
* The side panel's width cannot be dragged (`Resizer`).
* The products table and the probability that follows the status: built in `react/records-4`
  (46, 47).
* The "Customer Created" toast Vue shows on an ERPNext event: ERPNext is not built (PE-83).
* The contact and organization screens' Delete through the linked-documents dialog: built in
  `react/records-3` (44, 45).

**Us:** *Gap.* Sizes are in the `react/records-2` report.

## 44. The contact and organization records: what React does that Vue does not

**Where:** `frontend-react/src/record/RecordScreen.tsx`, `RecordProfiles.tsx`, `RecordLists.tsx`,
`ContactRows.tsx`, `PrimaryDropdown.tsx`, `AddressModal.tsx`, `CreateModal.tsx`; Vue:
`pages/Contact.vue`, `pages/Organization.vue`, `composables/useContactFields.ts`,
`PrimaryDropdown.vue`, `PrimaryDropdownItem.vue`, `Modals/DoctypeModal.vue`,
`Modals/ContactModal.vue`, `Modals/OrganizationModal.vue`.

* **A refused email or phone change** (set as primary, add, edit, delete) shows the backend's
  message in a toast. Vue's `useContactFields` does not catch it: an edit shows only "Could not save,
  try again", the other three nothing. React shows that line under an edited row as well.
* **A deleted email or phone row** leaves the list once the contact has been read again; Vue takes
  it off the list before the request is sent.
* **An address created from the Address field of New Contact or New Organization** is set on the
  form once it is saved. Vue's `ContactModal.vue` and `OrganizationModal.vue` first put the text
  typed into the search on the form as the address, which stays there if the Address form is
  closed without saving.
* **A refused rename of an organization** shows the backend's message in a toast; Vue's call has no
  error handling.
* **The tabs' lists** are drawn as a plain table with Vue's columns and widths; a column cannot be
  resized and a row's tooltip is not shown (`showTooltip: false` in Vue too).
* **Make Call** on a contact goes through Exotel's route, as on the lead (40).

**Us:** *Diverge, small* (`react/records-3`).

## 45. What the contact and organization records do not have yet

**Where:** `frontend-react/src/record/`; Vue: `pages/Contact.vue`, `pages/Organization.vue`.

* The view crumb in the breadcrumb and the page title, as on the lead (41).
* Form-script actions in the header (`CustomActions`, `setupCustomizations`): React runs no stored
  scripts (PLAN.md section 6).
* The side panel's Edit button for a manager and the Address form's Edit Fields Layout button
  (the layout editors, PLAN.md section 5).
* The side panel's width cannot be dragged (`Resizer`).
* The upload's progress: the camera turns into a spinner while a file is sent; frappe-ui's
  `FileUploader` reports a percentage.

**Us:** *Gap.* Sizes are in the `react/records-3` report.

## 46. The products table and the probability: built in, and where they differ

**Where:** `frontend-react/src/record/products.ts`, `forecasting.ts`, `Grid.tsx`, `DataTab.tsx`,
`RecordScreen.tsx`; Vue: `components/Controls/Grid.vue`, `GridRowModal.vue`,
`Activities/DataFields.vue`, `data/document.js` (the form-script hooks), and the two shipped
scripts in `backend_v2/configuration/data/default_rows.json` (`product_details_script_body`,
`forecasting_script`).

* **No stored form script runs in React** (PLAN.md section 6). What the two shipped ones do is
  built in: the products arithmetic on a lead and a deal (a row's amount, discount amount and net
  amount; the record's total and net total) and, on a deal, the probability set from the new
  status. Any other script stored in CRM Form Script, and any change an administrator makes to
  these two, does nothing in React; disabling the Forecasting Script stops Vue's probability from
  following the status, not React's.
* **A row with a discount and a zero amount** (quantity or rate 0) shows a net amount of 0 at once.
  The script leaves the row's old net amount there until the save; backend_v2 then stores 0,
  which React shows from the start.
* **The totals after a saved record is opened again** are numbers. Vue's script adds the rows'
  amounts as backend_v2 sends them, strings, so its total after a change on a reloaded record is
  the strings run together; React reads them as numbers.
* **The totals are sent to six decimals.** Vue sends the script's floats (52.47375000000001),
  which backend_v2 refuses ("Ensure that there are no more than 6 decimal places"); React sends
  what the server would store.
* **A row is dragged by its number** (a grip shows there on hover), not by any part of the row:
  the row's cells are inputs.
* **Choosing a product** fills neither Product Name nor Rate. The script asks for them
  (`get_product_rate_details`), which backend_v2 does not serve, so in Vue the call fails and
  nothing is filled either; React does not make the call. Both are typed (Rate in its cell,
  Product Name in Editing Row).
* **A contact's or organization's subtitle** (company, website) ends in an ellipsis when it is
  too long; Vue's is cut at the pane's edge.

**Us:** *Diverge, small* (`react/records-4`).

## 47. What the products table does not have yet

**Where:** `frontend-react/src/record/Grid.tsx`; Vue: `components/Controls/Grid.vue`,
`GridFieldsEditorModal.vue`, `GridRowFieldsModal.vue`, `GridRowModal.vue`, `stores/meta.js`.

* Edit Grid Fields (the column editor) and Editing Row's Edit Fields Layout: layout editors
  (PLAN.md section 5). With them, the columns a user chose (`user_settings` `GridView`), which
  nobody can set without the editor.
* A form script's field overrides on a grid (`fieldPropertyOverrides`): React runs no scripts.
* In Editing Row a Currency shows the system's currency, not the deal's (`parentDoc`); the stock
  deal and the seed have none set, so both read USD.
* The rarer cell types (Time, Date, Datetime, Text, Select, Password, Duration, Rating, Button,
  Attach, HTML, Geolocation, Text Editor, Autocomplete): neither products nor any other stock
  child table has them as a column.

**Us:** *Gap.* Sizes are in the `react/records-4` report.


## 48. The Emails tab: what React does that Vue does not

**Where:** `frontend-react/src/record/EmailEntry.tsx`, `EmailContent.tsx`, `EmailComposer.tsx`,
`EmailRecipients.tsx`, `EmailTemplatePicker.tsx`, `AttachmentItem.tsx`, `emailReply.ts`,
`components/emailHtml.ts`; Vue: `Activities/EmailArea.vue`, `EmailContent.vue`,
`CommunicationArea.vue`, `EmailEditor.vue`, `Controls/MultiSelectEmailInput.vue`,
`Modals/EmailTemplateSelectorModal.vue`, `AttachmentItem.vue`.

* **An email's body is sanitised and framed so nothing in it runs.** Vue writes the body as it is
  into a frame with no sandbox. React removes scripts, event handlers, `javascript:` addresses,
  forms and their fields, frames, objects, `base`, `link` and `meta`; frames the rest in a
  sandbox that allows no script and no form; and gives the frame a policy that allows no script
  and no remote stylesheet. Images still load, as in Vue. A form in an email shows only its text.
* **A link in an email opens in a new tab**, an SVG link included (SVG 1.1's `xlink:href` is
  removed; SVG 2's `href` is kept). In Vue it opens inside the email's frame.
* **The frame's text uses a small stylesheet of its own** (font, links, quotes, images); Vue frames
  the app's whole stylesheet.
* **A reply is sent from the user's own address** (or the From chosen). Vue's Reply sets the From
  to the address of the email being answered.
* **Reply All leaves out empty addresses.** Vue added an empty CC chip, and opened BCC, when the
  email had none.
* **An email whose quote marker has nothing after it** shows as it is. Vue's fold never finishes
  on it and the thread stops drawing.
* **The recipient search offers what was typed until the results for it arrive**, so Enter right
  after typing an address takes that address; Vue may take a contact found for the earlier text.
* **No stored draft.** Vue keeps the unsent email, its signature flag and its attached files in the
  browser's storage (`useStorage('emailBoxContent-…')`), so they come back after a reload and stay
  after sign-out. React keeps them while the record is open (closing the box keeps them, as a
  refused send does); a reload or leaving the record drops them. Keeping user-written text in the
  browser past sign-out is for the owner to decide, as for comments (41).
* ~~**Template Create opens the email templates settings page**; Vue opens its new-template form.~~
  **Closed in `react/settings-4`:** Create opens the new-template form for the record's type, as
  Vue's does.
* **The formatting toolbar is above the text**, and smaller (bold, italic, strike, lists); Vue's
  is in the footer.

**Us:** *Diverge, small* (`react/activities-1`).

## 49. What the Emails tab does not have yet

**Where:** `frontend-react/src/record/`; Vue: the files of 48.

* The emoji picker, and the fuller toolbar (headings, links, inserting an image or a video from the
  toolbar). Tables since `react/followups-1` (96). A picture pasted or dropped into the text is uploaded since
  `react/activities-3` (52, 53).
* An image or text attachment opens in a dialog in both; React decides by the file's extension
  (no `mime` package), so a file named without one opens in a new tab.

**Us:** *Gap.* Sizes are in the `react/activities-1` report.

## 50. The Tasks, Notes and Calls tabs: what React does that Vue does not

**Where:** `frontend-react/src/record/TaskArea.tsx`, `NoteArea.tsx`, `CallsTab.tsx`,
`CallLogDetailModal.tsx`, `activityModals.tsx`, `CreateModal.tsx`, `RecordScreen.tsx`; Vue:
`Activities/Activities.vue`, `ActivityHeader.vue`, `AllModals.vue`, `TaskArea.vue`, `NoteArea.vue`,
`CallArea.vue`, `AudioPlayer.vue`, `Modals/DoctypeModal.vue`, `CallLogDetailModal.vue`.

* **A refused task delete or status change shows the backend's sentence in a toast.** Vue sends
  both without a catch, so a refusal (a task an assignment notification names, UPSTREAM_BUGS 62:
  "Cannot delete or cancel because CRM Task … is linked with CRM Notification …") shows nothing
  and the task simply stays.
* **An unassigned task shows no assignee.** Vue's `getUser` with no name answers the signed-in
  user, so an unassigned task shows the viewer as its assignee.
* **The recording loads only when played** (`preload="none"`), in the call's card and its detail.
  Vue's player and the detail's `<audio>` load as soon as they are drawn, which makes the backend
  fetch the recording from the provider every time the detail opens. A recording that cannot be
  played says "Recording not available" once play is pressed, not on opening.
* **The recording player is the browser's own** (`<audio controls>`); Vue's `AudioPlayer.vue` has
  its own controls and a speed menu.
* **A call's details are read when they are needed** (the detail opened, or Listen pressed); Vue's
  `CallArea` reads every call's details as the tab draws. Nothing on screen differs.
* **An edit sends the changed fields alone** (`PATCH`), where Vue's `DoctypeModal` saves the whole
  document; a refusal reads the same.
* **Changing the call from its detail (a note or task added, the call log edited) also reloads the
  record's tabs**; Vue reloads only the detail.
* **The call log dialog has no `reference_doc`** among its starting values: Vue passes the record
  for a form script, and React runs none (rule 22).

**Us:** *Diverge, small* (`react/activities-2`).

## 51. What the Tasks, Notes and Calls tabs do not have yet

**Where:** the files of 50.

* Make a Call in the Calls tab's button and the Activity tab's New menu is built since
  `react/realtime-3` (entry 67).
* **Edit Fields Layout** in the task, note and call log dialogs (Vue's pencil, for a manager): the
  Quick Entry layout editor is Unit 6's.
* Create Lead in the call's detail is built since `react/pages-1` (entry 56).
* The telemetry Vue records on a new task, note or call log (the onboarding steps are ticked since
  `react/pages-4`).

**Us:** *Gap.* Sizes are in the `react/activities-2` report.

## 52. The Attachments tab and the uploads: what React does that Vue does not

**Where:** `frontend-react/src/record/Attachments.tsx`, `FilesUploader.tsx`, `attachments.ts`,
`AttachmentItem.tsx`, `src/api/upload.ts`, `components/RichTextEditorImpl.tsx`,
`pages/settings/Profile.tsx`; Vue: `Activities/AttachmentArea.vue`, `FilesUploader/FilesUploader.vue`,
`FilesUploaderArea.vue`, `filesUploaderHandler.ts`, `components/editor/config.ts`,
`Settings/Profile/ProfileSettings.vue`.

* **An image attachment shows its preview, and an audio or video file its icon, by the file's
  name.** `AttachmentArea.vue` reads `file_type`, which neither backend sends with a record's
  attachments, so Vue on backend_v2 shows every attachment with the text icon and no preview.
  React reads the extension from the name, which is what upstream's `file_type` holds. A preview
  is always an `<img>`, an SVG included, so nothing in a file runs, and only of a file the app
  serves itself (`/files/…`, `/private/files/…`): a stored web link to an image shows the icon, so
  drawing the tab requests nothing from another host.
* **A refused privacy change or delete shows the backend's sentence in a toast**, and the dialog
  stays open. Vue's dialog action has no catch: the dialog stays open and nothing is said.
* **A link stays in the dialog until the backend answers, and a refusal shows under the field**
  ("URL must start with http:// or https://"). Vue closes the dialog before sending, so a refused
  link vanishes without a word.
* **With several files, the dialog waits for every one.** A refused file stays with its sentence,
  the others are attached and leave the list. Vue closes the dialog when the last-listed file
  finishes, so a refusal of another one is never seen.
* **A camera that cannot start says why** in a toast (the browser's message); Vue's promise fails
  silently.
* **A picture pasted or dropped into a comment or an email** is put in the text once it is
  uploaded; frappe-ui shows a placeholder with its progress meanwhile. A refusal shows the
  backend's sentence.
* **The Profile page reads the user's own record** (`users/<name>/`), as Vue does; a refused photo
  change shows the backend's sentence alone, where Vue writes the error's type before it.

**Us:** *Diverge, small* (`react/activities-3`).

## 53. What the Attachments tab and the uploads do not have yet

**Where:** the files of 52.

* **The activity feed's attachment entries** ("added", "removed"): neither backend sends
  `attachment_log` entries, so the feed shows none; React draws them as Vue does when they come.
  Reported to the owner (`react/activities-3` report).
* In the text editors: a video or any other file dropped into the text (frappe-ui has nodes for
  them), and an image's size, alignment and caption.
* Data import's upload: data import is a large missing feature (PLAN.md section 5); its banner stays.

**Us:** *Gap.* Sizes are in the `react/activities-3` report.

## 54. The WhatsApp tab: what React does that Vue does not

**Where:** `frontend-react/src/record/WhatsAppTab.tsx`, `WhatsAppArea.tsx`, `WhatsAppBox.tsx`,
`WhatsappTemplateSelectorModal.tsx`, `whatsapp.ts`; Vue: `Activities/Activities.vue`,
`ActivityHeader.vue`, `WhatsAppArea.vue`, `WhatsAppBox.vue`, `Modals/WhatsappTemplateSelectorModal.vue`,
`IconPicker.vue`.

* **A message's tick and failed badge follow backend_v2's statuses.** backend_v2 stores "Sent",
  "Delivered", "Read" and "Failed"; Vue compares "sent", "delivered", "read" and "failed", so on
  backend_v2 it would draw no tick and no badge. React compares them without case.
* **An image's or a video's caption is hidden when it is the file's own address, private files
  included.** Vue checks for `/files/` only, so a private file's address (`/private/files/…`,
  what the box's own uploads are) shows as the caption.
* **A message's text keeps only the formatting WhatsApp's markup makes and links.** Vue sanitises
  it with DOMPurify's defaults, which keep images, styles and the like written into a message;
  React keeps bold, italic, strike, code, quotes, line breaks, list items and links (a safe address
  only, opening in a new tab with no opener). A file is drawn or opened only at the app's own path
  or a web address, and opens with no opener.
  The quote over the box while replying is the text as typed, markup and all, as in Vue, under the
  same narrow sanitiser; a message with no text (an image without a caption) gets no quote there,
  as in Vue, and the reply still names it.
* **Enter in an empty box sends nothing.** Vue sends an empty message.
* **A send the backend refuses keeps the text and the quoted message**, with the backend's sentence
  in a toast. Vue clears both before the answer comes.
* **A reply whose original is not in the conversation shows an empty quote.** Vue's formatter
  throws on it and the conversation stops drawing.
* **Upload Image offers images and Upload Video videos in the file picker.** frappe-ui's
  `openFileSelector` ignores the type Vue passes, so Vue's picker offers any file for each.
* **The template picker draws no Create New Template or Create New.** Both open Frappe's desk form
  for WhatsApp Templates, which neither backend has. No backend serves the templates either
  (INTEGRATIONS §3.5), so the picker always shows "No Templates Found", as Vue's does when its list
  call fails; React asks for nothing.
* **A conversation the backend refuses to read shows its sentence under the empty state**; Vue shows
  the empty state alone. The conversation is read when the tab opens, not on every record screen
  as Vue's is; nothing on screen differs.
* **Pressing the quote's X keeps the cursor in the box.**
* **A document, image or video sent from the tab belongs to the lead or deal** (owner, 29 Dec 2026;
  `react/review-fixes-4`; docs/react/REVIEW_2.md, 3.2). Vue uploads it attached to nothing, so only its
  sender and Administrator can open it and everyone else sees a broken picture. In React whoever may read
  the record may open it, and it is listed on the record's Attachments tab; deleted there, the message
  can no longer show it. It is listed as soon as it is uploaded, so a message the backend then refuses
  leaves the file on that tab. An upload needs the right to change the record: a user who may only
  read it has no + menu, as the comment and email boxes have no paperclip.

**Us:** *Diverge, small* (`react/activities-4`).

## 55. What the WhatsApp tab does not have yet

**Where:** the files of 54.

* **The full emoji picker** (`IconPicker.vue`, from the `gemoji` package): the reaction's "+" for any
  emoji, and the box's smiley that adds an emoji to the text. React offers the six quick reactions;
  an emoji list needs a package or data of its own (no new dependency without the owner).
* **Sending a template from the picker**: written and unit-tested, but with no templates served
  there is nothing to pick (reported to the owner, `react/activities-4`).
* A message arriving while the tab is open (the `whatsapp_message` event) reloads the
  conversation since `react/realtime-1` (entry 65).
* The telemetry Vue records on a send, a reaction, a template and an upload.

**Us:** *Gap.* Sizes are in the `react/activities-4` report.

## 56. The Tasks, Notes and Call Logs pages: what React does that Vue does not

**Where:** `frontend-react/src/pages/Tasks.tsx`, `Notes.tsx`, `CallLogs.tsx`, `src/list/openFromUrl.ts`,
`src/record/CallLogDetailModal.tsx`; Vue: `pages/Tasks.vue`, `Notes.vue`, `CallLogs.vue`,
`Modals/CallLogDetailModal.vue`.

* **A refused note delete on the Notes page shows the backend's sentence in a toast.** Vue's
  `deleteNote` has no catch, so a refusal says nothing and the card stays. A delete that succeeds
  says nothing in both, as `Notes.vue` (a record's Notes tab says "Note deleted", as `NoteArea.vue`).
* **`?open=<name>` leaves the rest of the address.** Vue's `history.replaceState` drops the whole
  query from the address bar while the screen keeps the view and filters it was opened with; React
  takes `open` out and keeps the rest, so the address still says what the screen shows. A task's
  name is used as given; Vue reads it with `parseInt`.
* **Create Lead shows once the call has been read, and waits while the lead is made.** Vue's button
  shows while the call loads (a press then sends no call) and can be pressed twice, making two leads.
* **Create Lead sends no lead details.** Vue first runs a form script's `onCreateLead`, which may
  fill them; React runs no stored script (rule 22), so the backend's defaults apply: the call's
  `from` as the mobile number and "Lead from call <number>" as the first name.
* **Editing a call log from Call Details also reloads the Call Logs list**; Vue reloads only the
  detail, so its row shows the old values until the list reloads.
* **An `open` naming a task, note or call log that cannot be read keeps the edit dialog, with the
  backend's sentence and Update not offered** ("CRM Task 999999999 not found"). Vue's
  `DoctypeModal` says the sentence in a toast and, having no document, turns into Create Task with
  an empty form, whose Create would make a new task. Every edit dialog (`CreateModal`) now offers
  Update only once its document has been read.
* **An `open` that cannot be a record name opens nothing and is dropped from the address**: one
  with an empty, `.` or `..` part between its slashes (`../leads/CRM-LEAD-1`). A record name is
  always carried as route segments of its own record type, and the browser would resolve such parts
  before the request left (`isRouteName`, `src/api/routes.ts`; `react/pages-5`). Vue sends the
  name in the request's body, so its dialog opens on the old backend's "not found".

**Us:** *Diverge, small* (`react/pages-1`). The telemetry Vue records on a task or note made or
changed on these pages is not built (entry 34); the onboarding steps are ticked since `react/pages-4`.

## 57. Notifications: what React does that Vue does not

**Where:** `frontend-react/src/components/notifications/` (`NotificationsPanel.tsx`,
`NotificationList.tsx`, `notifications.ts`, `useNotifications.ts`), `src/pages/Notifications.tsx`,
`src/components/layout/AppLayout.tsx`, `src/record/RecordScreen.tsx` (`useActiveTab`),
`src/record/ActivityTimeline.tsx` (`useScrollToHash`); Vue: `components/Notifications.vue`,
`pages/MobileNotification.vue`, `stores/notifications.js`, `AppSidebar.vue`,
`composables/useActiveTabManager.js`, `Activities/Activities.vue` (`scroll`).

* **The panel also closes on Escape.** Vue's panel closes from its entry, its Close button, a click
  outside it and when a notification is opened; React adds Escape, which the milestone's brief
  asks for.
* **The list is read again each time the panel opens**, besides on a `crm_notification` event and
  after marking. Vue reads it once at load and then only on those.
* **A WhatsApp notification shows this app's chat icon**, not Vue's WhatsApp logo (entry 21).
* **The narrow page opens a notification with no record on the Tasks list**, the panel's rule. Vue's
  page builds a lead address with an empty id, which Vue Router refuses (UPSTREAM_BUGS.md 60).
* **An entry's timeline is scrolled to once it has drawn.** Vue scrolls to the hash's entry (a
  mention's comment) 500 ms after the Activities panel mounts, whether or not the timeline has
  arrived by then; React waits for the timeline. With no hash Vue scrolls to the newest activity;
  React does not (a gap of the record screen, not of this milestone).
* **The panel shows nothing while the first read is under way**; Vue shows "No New Notifications"
  until its empty initial data is replaced.
* **Marking as read shows at once when the backend answers**, and a burst of `crm_notification`
  events reads the list once, a quarter of a second after the burst (at most every 2 s while it
  lasts). Vue reloads the list for every event, and Mark all as read sends one per unread
  notification, so its count and dots clear only after the last of those reads.

**Us:** *Diverge, small* (`react/pages-2`).

## 58. The dashboard: drawn without a chart library, and what that leaves out

**Where:** `frontend-react/src/pages/Dashboard.tsx`, `src/dashboard/` (`DashboardGrid.tsx`,
`NumberChart.tsx`, `AxisChart.tsx`, `DonutChart.tsx`, `gridLayout.ts`, `scales.ts`, `format.ts`,
`dateRange.ts`); Vue: `pages/Dashboard.vue`, `components/Dashboard/*`, `utils/dashboard.ts`,
frappe-ui 1.0.0-rc.2 `experimental/Charts` (ECharts 6.1.0), grid-layout-plus 1.1.1.

Vue's charts are ECharts; React has no chart library and adds none (no new dependency), so the
number cards, the axis charts (lines on a time axis, bars, bars with a line on a second axis, the
funnel's horizontal bars) and the donuts are drawn as SVG with the same titles, axis names, number
formats, legend texts and ECharts' default colours. What a user notices:

* **Hovering shows the browser's own tooltip**, plain text after a short delay: the x (a date as
  "December 14, 2026") and each series' value, or a slice's value and share. ECharts shows its
  styled tooltip at once, with the series' colour markers, and a shaded band under the pointer.
* **Nothing moves**: no drawing animation, no slice that grows under the pointer, no animated
  resize.
* **The legend cannot hide a series** by clicking it, and wraps onto a second line where ECharts
  pages it with arrows.
* **A time axis runs from the first to the last day in the data** (a grain either side of a single
  one); ECharts rounds the ends out to its ticks and picks its own tick spacing. Labels follow
  ECharts' rule (the month at a month's first day, else the day's number). An empty time axis has
  no labels.
* **The right-hand axis** (deals by territory and by salesperson) has as many splits as the left,
  as ECharts' `alignTicks`, but its interval is chosen more simply, so its top can differ.
* **Category labels that do not fit** are thinned to every n-th; ECharts hides the ones that
  overlap.
* **The number card's prefix (the currency symbol) is text**; Vue draws it as HTML.
* **A number card's value shrinks to fit its card** (Vue's 24 px while it fits); Vue keeps 20
  columns down to a 480 px grid and cuts a value too wide with an ellipsis ("0 da" at 600 px). The
  prefix sits right against the number, without Vue's small gap.
* **Axis titles that do not fit their row are cut with an ellipsis**, the full title in a tooltip.
  ECharts draws the left and right titles of deals by territory and by salesperson at the axes'
  ends whatever the width, so on a narrow card they print over each other.
* **A time axis counts its ticks from the first day with data**, so that day keeps its label when
  ticks thin; ECharts chooses its own.
* **A chart takes its card's width at any size.** Vue's chart keeps ECharts.vue's minimum of 300 px
  (400 px from the md breakpoint) and runs past a narrower card.
* **An item whose data cannot be drawn says why** ("Error: Invalid chart name"), number cards
  included; Vue's number card throws there.
* **Edit offers only Reset to Default and Cancel.** Vue's Edit mode is a layout editor (Chart to add
  an item, drag, resize, remove, Save); that is not built (PLAN §5, layout editors). Who sees Edit
  and Reset is Vue's rule: a System Manager. Reset asks nothing first, as Vue.
* **The custom range is one box with a calendar**, sent once both days are set; it takes a typed
  range, as Vue's does, and its Clear leaves the box empty, where Vue's label then reads "Invalid
  Date to Invalid Date". The days are shown in the system's Date Format (entry 77); Vue's label
  reads a day as UTC and can show the day before west of UTC.
* **While the dashboard loads it says "Loading…"**, and a refused read shows the backend's
  sentence; Vue shows nothing in either case. A refused reset shows its sentence in a toast.
* **The user filter clears with an × beside it**, not a Clear row under the results.
* **The header is a plain "Dashboard" title**, not a breadcrumb link, and the page title is not
  set (entry 37).

**Us:** *Diverge* (`react/pages-3`). A chart library would close the first six; that is the owner's
decision on a dependency.

## 59. The getting-started checklist and the error pages: what differs from Vue

**Where:** `frontend-react/src/onboarding/` (`steps.ts`, `store.ts`, `useOnboarding.ts`,
`OnboardingPanel.tsx`, `GettingStarted.tsx`), `src/components/layout/AppLayout.tsx`,
`src/pages/ErrorPages.tsx`, `src/pages/Welcome.tsx`, `src/router.tsx`; Vue: `AppSidebar.vue`,
`GlobalModals.vue`, `pages/Welcome.vue`, `InvalidPage.vue`, `NotPermitted.vue`, `router.js`, and
Frappe's `ui/src/components/Onboarding` (`onboarding.ts`, `HelpModal.vue`, `OnboardingSteps.vue`,
`HelpCenter.vue`, `GettingStartedBanner.vue`, `IntermediateStepModal.vue`) at tag v15.126.0.

The steps, their titles, which are locked until another is done, what each click opens, what
ticks each one, Skip, Reset, Skip all, Reset all, the banner, Help, the help centre and its
"Reset onboarding steps", the "finished" flag Vue keeps in `localStorage` and the panel opening on
every page load until the user has finished are Vue's. What a user notices:

* **The stored list is read from the server on every page load.** Vue keeps a copy in
  `localStorage` (`onboardingStatus`) and reads the server only when that copy is empty, so a
  change made in another browser shows here at once, and in Vue only after the copy is cleared.
* **The panel opens on load once the stored list has been read**, and only if the user has not
  finished. Vue decides before the read, so in a browser that never saw the user, a user who has
  finished every step gets the panel, on its help centre, the first time.
* **A step is matched by its name**; Vue matches the stored list to the steps by position, which
  only differs for a user whose role changed after the list was stored.
* **A tick on a narrow screen is stored.** Vue's narrow layout never sets the steps up, and a tick
  there fails before it is sent. React's narrow sidebar has no banner or panel, as Vue's, and the
  panel is set up when the window first becomes wide, not only at load.
* **A tick made before the stored list has been read waits for it**; Vue writes a list of the set-up
  steps with only that one done, over whatever was stored.
* **A refused write reads the stored list again**, so the screen does not show a tick that was not
  saved; Vue keeps showing it.
* **The two intermediate dialogs (Convert lead to deal, Change deal status) have no video.** Vue
  plays `/assets/crm/videos/*.mov`, which neither backend serves; there, the player is empty.
* ~~**Invite your team opens the Invite User page.**~~ **Closed in `react/settings-look-1`:** it
  opens the settings dialog on Invite User, as Vue's does (entry 18).
* **The help centre's articles open this app's screens at the root** (`/leads/view/list`), where
  Vue's open them under `/crm`; the app is served from the root (entry 15).
* **Icons are this app's set** (entry 21), the banner's steps icon included.
* **The telemetry** Vue records on each click, skip and reset is not sent (no telemetry in React).
* **Not changed, and worth knowing:** "Change deal status" is ticked in Vue only by a stored form
  script calling `updateField('status')` on a deal; neither the status dropdown nor the side panel
  does it. React runs no stored scripts (rule 22), so nothing ticks it here either; the user can skip it.

The error pages are Vue's: Invalid Page ("Invalid page or not permitted to access", a Leads
button) inside the layout for any address no route matches, after the sign-in check; `/leads`,
`/deals` and the other list aliases land on the list; Access Denied outside the layout at
`/not-permitted`, where a signed-in user without a CRM role is sent from any address. `/welcome` is
Vue's `Welcome.vue` as it is, including its fixed "John Doe" and two buttons that do nothing; nothing
links to it.

**Us:** *Diverge, small* (`react/pages-4`).

## 60. General, Dashboard, Brand and Home Actions: what differs from Vue

**Where:** `frontend-react/src/pages/settings/General.tsx`, `DashboardSettings.tsx`, `Brand.tsx`,
`HomeActions.tsx`, `useCrmSettingsForm.ts`, `crmSettings.ts`, `src/components/ImageUploader.tsx`,
`src/record/Grid.tsx`, `src/components/layout/useShellData.ts` (`useBrandFavicon`); Vue:
`GeneralSettings.vue`, `DashboardSettings.vue`, `BrandSettings.vue`, `HomeActions.vue`,
`Controls/ImageUploader.vue`, `Controls/Grid.vue`, `GridRowModal.vue`, `stores/settings.js`.

The fields, their labels and descriptions, the option values, save-on-change on General and
Update on the other three, the toasts, the currency's confirmation and Vue's validation
sentences are Vue's. What a user notices:

* **A refused save shows the backend's sentence** in a toast. Vue's settings document fails
  without a word. On General a refused switch or select goes back to the saved value; Vue
  leaves it as clicked.
* **Each page edits its own copy of FCRM Settings.** Vue's four pages share one document, so an
  unsaved change on one (say Brand's name) is sent by the next save on another (a General
  switch). Here a save sends only the page's own changes.
* **The Dashboard's access key is masked** (a password box). Vue draws it as a text box; it is
  a secret, never shown.
* **The currency's confirmation keeps the dialog open on a refused save**, with the backend's
  sentence; Vue shows the currency as set though it was not saved.
* **Dashboard does not send `reload-deal-sections`**: Vue sends it only when the dialog was
  opened over a deal, and here the dialog never is over one (entry 18).
* **The favicon applies on every screen.** Vue's list and record pages set it through
  `usePageMeta`, with the page's title; React sets no page titles yet, and sets the brand's
  favicon (or keeps its own) app-wide.
* **Home Actions**: a click on a row opens Editing Row, as Vue's grid does for a child doctype
  that is not an editable grid. Editing Row draws the `Grid Row` layout without the fields'
  descriptions (the icon's hint), and has no Edit Fields Layout and the grid no Edit Grid Fields
  (layout editors, PLAN.md section 5). A row's `depends_on` is read as entry 31 says. As in Vue
  (UPSTREAM_BUGS.md 47, reproduced), a standard row's Type can be changed and a standard row
  deleted. A row's icon given as SVG or an unknown name draws no icon in the user menu.
* **An image upload with Vue's `image/ico` type** offers the same file filter as Vue; a refused
  upload shows the backend's sentence, which Vue's uploader drops.

**Us:** *Diverge, small* (`react/settings-1`).

## 61. Profile, Emails & Signature, Preferences and Defaults: what differs from Vue

**Where:** `frontend-react/src/pages/settings/Profile.tsx`, `EmailSettings.tsx`, `Preferences.tsx`,
`Defaults.tsx`, `account.ts`, `useDocForm.ts`, `useSaveShortcut.ts`; Vue: `Settings/Profile/ProfilePage.vue`,
`ProfileSettings.vue`, `UserEmailSettings.vue`, `PreferencesSettings.vue`, `ThemeSwitcher.vue`,
`DefaultsSettings.vue`.

The fields, labels, descriptions, the full name's split on the first space, the save on Enter, the
tick and Cmd/Ctrl+S, "Not Saved" and Update or Save while something changed, the Add Email picker
(outgoing accounts the user has no row for), the reload after a language or time-zone change, the
option lists from the doctype meta, and the toasts are Vue's. What a user notices:

* **Emails & Signature is a screen of its own in the address**, `settings=profile/email`, and its back
  arrow is a link to Profile; Vue switches a step inside the dialog. It can be reloaded; the browser's Back
  closes Settings (entry 18). An unsaved change is lost on leaving it, as on any settings page.
* **Esc while editing the name puts the name back.** Vue only closes the box: the typed name stays
  on the page, unsaved, and Cmd/Ctrl+S would save it.
* **A refused save shows the backend's sentence alone** (Profile, Emails & Signature, Preferences).
  Vue writes `err.message + ': ' + err.messages[0]`, where frappe-ui's `err.message` is the request's
  address and exception type (entry 13); on Emails & Signature Vue says nothing. Defaults shows the
  first message, or "Failed to save settings", as Vue.
* **No Appearance section on Preferences.** Vue's theme switch (Light, Dark, System) is not built:
  this app has no dark theme (not built; recorded for the owner). **Choosing a language
  stores it and changes no text**: translations are not built (PLAN.md §5).
* **A send-from row's remove button also shows on keyboard focus**, not only on hover (entry 90 says who
  has one).
* **Defaults' selects are the browser's own.** An empty Currency Precision shows blank where
  Vue's select shows a grey "3" placeholder.
* **After a signature save the composer reads the signature again** at once; Vue's composer reads
  it when it is next opened. Same result.
* **A change on Defaults shows at once**: the boot values are read again after the save, so the
  numbers and dates on the next screen follow it. Vue reads them when the app loads, so there a
  change shows from the next load (entry 77).
* **On this backend a name edit does not change the name in the sidebar**: backend_v2 (as
  `backend/`) derives `full_name` only when it is empty, and the sidebar draws `full_name`. Vue on
  this backend does the same; reported to the owner (DEVIATIONS 30).

**Us:** *Diverge, small* (`react/settings-2`).

## 62. Users, Add Existing User, Invite User and Sales Hierarchy: what differs from Vue

**Where:** `frontend-react/src/pages/settings/Users.tsx`, `AddExistingUserModal.tsx`,
`InviteUser.tsx`, `Hierarchy.tsx`, `people.ts`, `hierarchy.ts`, `SettingsEmptyState.tsx`; Vue:
`Settings/Users.vue`, `Modals/AddExistingUserModal.vue`, `Controls/MultiSelectUserInput.vue`,
`Settings/InviteUserPage.vue`, `Settings/Hierarchy/*`, `stores/users.js`, and frappe-ui 1.0.0-rc.2's
`Dropdown`/`Menu`.

The lists, labels, descriptions, role options, icons, menus, confirmations, empty states, toasts
and sentences are Vue's, and who sees what is Vue's: the role menu applies its options' conditions
as frappe-ui's Dropdown does (`Menu/utils.ts`, `shouldRenderOption`), so a Sales Manager is offered
Sales User alone, though `Users.vue`'s own filter keeps all three; the Admin button with "Cannot
change role of user with Admin access" shows on every System Manager's row to any manager, an
admin included, as Vue's condition (`isManager() && role == 'System Manager'`) reads. What a user
notices:

* **Add Existing User takes typed addresses.** Vue's box offers only the users directory's
  addresses that are not CRM users; on this backend the directory it reads holds CRM users alone
  (`users/directory/` without `include_all`), so its list is always "No results found" and nothing
  can be added. Here a typed address is offered as the choice (Enter or a click), checked with
  Vue's "{0} is an invalid email address"; a CRM user's address is not offered ("No results
  found"), and one in a comma list says "email already exists", Vue's sentence for an address
  chosen twice. The backend's own sentence shows if it refuses (an address with no account).
* **Invite User is a screen of its own in the address**, `settings=invite` (entry 18); Users' "Invite New User" goes
  there.
  As in Vue, the box is emptied when Send Invites is clicked (Vue's textarea has no bound value,
  and the re-render that disables it while sending empties it), and the list of addresses, the
  role and the error are reset when the backend accepts.
* **A refused delete of a pending invitation shows the backend's sentence**; Vue's list resource
  says nothing.
* **The hierarchy tree is not replaced by a spinner on every reload** after a change, as Vue's
  is; it shows a spinner only on the first read.
* **The tree's connectors are one line down each branch**, not Vue's rounded elbows per row.
* **The drag works with the browser's own drag and drop**, as Vue's; there is no keyboard way to
  reparent, as in Vue. Move to top level is in each row's menu.
* **A row's actions also show on keyboard focus**, not only on hover.
* **No `user_invited` telemetry** is sent.

**Us:** *Diverge, small* (`react/settings-3`).

## 63. Email Accounts, Email Templates and Telephony: what differs from Vue

**Where:** `frontend-react/src/pages/settings/EmailAccounts.tsx`, `EmailTemplates.tsx`,
`Telephony.tsx`, `emailAccounts.ts`, `emailTemplates.ts`, `telephonySettings.ts`, `templateStep.ts`,
`record/EmailTemplatePicker.tsx`; Vue: `Settings/EmailConfig.vue`, `EmailAccountList.vue`,
`EmailAccountCard.vue`, `EmailAdd.vue`, `EmailEdit.vue`, `EmailProviderIcon.vue`, `emailConfig.js`,
`Settings/EmailTemplate/*`, `Settings/Telephony/*`, `composables/telephony.js`,
`Modals/EmailTemplateSelectorModal.vue`.

The steps (list, Add, Edit; list, New, Duplicate, Edit; the agent row and the two provider
pages), the services and their info text and links, the fields per service and per provider, the
badges, the validation sentences, the confirmations, the empty and disabled states, "Not Saved",
and the toasts are Vue's, and who sees what is Vue's (`isManager()` for Accounts and the
Integrations section; Templates and Telephony for everyone). What a user notices:

* **Editing an email account does not ask for its password.** backend_v2 never answers an
  account's password (PE-30), so Vue's form opens with it empty and its own check ("Password is
  required") refuses every save on this backend. Here the field opens empty and an empty one keeps
  the stored password; a typed one is sent. For the same reason "No changes made" can show here,
  where Vue's form always finds the empty password changed.
* **A refused account save shows the backend's sentence** when the backend refuses the write
  itself (a Sales Manager's Create says "Not permitted"); Vue says "Failed to create email account:
  invalid credentials" (or "Failed to update…") whatever the answer. Any other failure keeps
  Vue's sentence.
* **A new or duplicated template stores whether it is HTML.** Vue's New form sends its Content
  Type, which is not a stored field, and never sets `use_html`, so a template written as HTML is
  saved as rich text and the composer inserts its empty rich-text body; and its Duplicate opens
  an HTML template on Rich Text. Here New and Duplicate store `use_html` from the Content Type, as
  Vue's Edit does, and a duplicate opens on the template's own Content Type.
* **Changing only a template's Content Type offers Save**; Vue's Save stays disabled until another
  field changes. Edit's save sends the template's stored fields only, not every column of the row.
* **A template without a subject** is searched as having an empty one; Vue's search stops on it.
* **After a provider is enabled or disabled, the call buttons ask the backend again** which
  integrations are on, so they follow what the backend says (with the deployment's
  `ENABLE_EXOTEL` or `ENABLE_TWILIO` off, enabling a provider here leaves the buttons hidden).
  Vue sets its own flag from the page and shows the button until the next reload. Saving the
  agent row asks again too, for its default medium.
* **A refused Refresh Apps shows the backend's sentence** ("Twilio configuration is missing" while
  `ENABLE_TWILIO` is off); Vue's button shows nothing.
* **The Twilio app picker** is this app's popover with a search box, the apps and Refresh Apps
  under them, where Vue uses frappe-ui's Combobox with the same parts.
* **No `email_account_created` telemetry** is sent.

**Us:** *Diverge, small* (`react/settings-4`).

## 64. Assignment Rules and SLA Policies: what differs from Vue

**Where:** `frontend-react/src/pages/settings/AssignmentRules.tsx`, `SlaPolicies.tsx`,
`rulesUi.tsx`, `assignmentRules.ts`, `slaPolicies.ts`; Vue: `Settings/AssignmentRules/*`,
`Settings/Sla/*`.

The two steps of each page (list, one rule or policy), the columns, the priority select, the
switches and their refusals, the Duplicate dialogs, Delete behind Confirm Delete, the fields,
the schedule, routing and assignees, the priorities and working-hours tables with their modals,
the holiday list picker, "Not Saved", the validation sentences and the toasts are Vue's, and who
sees each page is Vue's (`isManager()`). The condition builder is not built (PLAN §5, the owner
has it), so what a user notices:

* **No New on either list.** Vue's New needs an assign condition (a rule) or the builder (a
  policy). An existing rule or policy is edited; a new one is made by Duplicate, which copies the
  conditions as stored.
* **Conditions are shown, not edited.** Each rule's Assignment and Unassignment Condition and each
  policy's conditions are shown as the stored expression, as Vue's "Old Condition" shows one, with
  the line "Conditions are edited in the Vue app for now." A save never sends them: only the
  ordinary fields that changed go, so the stored conditions stay byte for byte as they were.
  Vue's "Assign condition is required" and its other condition checks are not asked, and there is
  no "I understand, add conditions" or Confirm Overwrite.
* **No Frappe Desk links.** Vue's "desk" link, "Create New Holiday List" and each holiday list's
  edit button open Frappe Desk, which this stack has not. The holiday list is chosen from the
  lists that exist.
* **A refused save shows the backend's sentence and stops.** Vue shows the refusal and then
  "Assignment rule updated" (or "SLA policy updated") all the same.
* **A refused priority or switch change goes back** to the stored value; Vue's list keeps the
  value it was refused.
* **A Sales Manager sees the rules and opens none** (entry 75); Vue opens an empty view. The list, from
  `summary/`, is the same.
* **The "Last" marker shows** beside the assignee the rule last assigned to (`last_user`). Vue's
  view reads a `lastUser` it never fills, so its marker never shows.
* **Unsaved Changes also asks when the page is left through the app** (another settings page,
  the dialog's close button, the browser's Back), not only from the back button and on closing the
  tab. Vue's settings dialog cannot
  be closed by a click outside while there are changes, but its menu drops them without asking.
* **The priority modal's Delete removes the row being edited.** Vue's removes the last row (it
  looks the row up by a copy).
* **The working-hours times** are shown as `09:00 AM` whatever the browser's language; Vue uses
  the browser's own time format.
* **The days of a rule are stored in the week's order**, so switching a day off and on again
  leaves the rule unchanged ("Not Saved" goes away); Vue counts the new order as a change.
* **No `assignment_rule_toggled` telemetry** is sent.

**Us:** *Diverge, small* (`react/settings-5`); the first three follow from PLAN §5 and the
decision not to build the rule condition builder, and go when it is built.


## 65. Live updates on a lead or deal: what differs from Vue

**Where:** `frontend-react/src/realtime/socket.ts`, `events.ts`, `useSocket.tsx`; Vue:
`socket.js`, `components/Activities/Activities.vue`.

The socket, its address, its reconnect and back-off, the token refresh after a refused
handshake, the bell reloading on `crm_notification` and the WhatsApp conversation reloading on a
`whatsapp_message` for the open record are Vue's. Where a user notices a difference:

* **Every change another user makes to the open record's activity shows without a reload**, not
  only a comment. Vue reloads the record on a `docinfo_update` with the key `comments` and ignores
  the others; React acts on every key backend_v2 publishes for the open record: a new file on the
  Attachments tab, an email on the Emails tab and timeline, and (when the backend sends it) an
  assignment in the header's assignees or a like. Each refreshes only what it changes. As in Vue,
  an event for another record changes nothing. backend_v2 today writes no Assignment or Like
  comment, so assignments and likes by someone else still show only after a reload, in both apps.
* **Only leads and deals follow their events**, as in Vue: contact and organization screens no
  longer subscribe (React subscribed them before, to no visible effect).
* **A queued bulk delete's progress and outcome** are shown as entry 39 says; unchanged here.

**Us:** *Diverge, small* (`react/realtime-1`).

## 66. The call panel: what differs from Vue

**Where:** `frontend-react/src/telephony/CallPanel.tsx`, `callPanelState.ts`; Vue:
`components/Telephony/ExotelCallUI.vue`, `TaskPanel.vue`, `CallUI.vue`.

The panel opens only while Exotel is enabled, for an incoming call whose agent is the signed-in
user, as in Vue; its states, timer, pill, Minimize, drag, close X (once the call has ended or was
not answered), contact lookup with the Deal or Lead button, note, task, one Save and Update are
Vue's. Where a user notices a difference:

* **The panel follows the call it opened for.** Once a call shows, only that call's events change
  it. Vue lets any call's event (another agent's, since the event goes to everyone signed in)
  overwrite the open popup's status and timer. One event of another call does change it, as in
  Vue: a new incoming call for the signed-in user (the event that reads "Incoming call") opens the
  popup for that call with its number, over an ended call, a call still reading "Calling...", or
  the minimised pill (Vue changes the popup's status and number but leaves the pill minimised).
  The new call's note and task start empty, with no saved names; Vue keeps the earlier call's note
  and task, so a Save or Update would write them to the new call's log.
* **The minimised pill sits in a bar of its own above the page**, at the right; Vue draws it in the
  page header's row. React pages draw their own headers, and a pill laid over them would cover
  their right-hand buttons (Create, among others).
* **Only Exotel.** Twilio's in-browser phone is not built (CLAUDE.md rule 23), so no Twilio call
  is shown and there is no "Make Call" medium dialog (placing a call is entry 67).
* **Times read `00:07`** where Vue's counter reads `0:07`, and an ended call's duration is the
  seconds Exotel reports: Vue's `getTime` adds one second (65 seconds read `1:06`, 59 read `1:00`;
  a Vue bug, not reproduced).
* **An event the panel's states do not name keeps the last status**; Vue blanks it.
* **An empty note is not saved.** Vue sends the note whenever its HTML is not empty, so a task saved
  after the note pane was opened and cleared also saved a note reading `<p></p>`.
* **Nothing is toasted on a successful save** (as Vue); a refusal toasts the backend's sentence;
  Vue's note and task resources have no error handler.
* **The note and description editors** are the app's rich-text editor, light, with its toolbar,
  inside the dark panel; Vue's editor is borderless with a bubble menu. The due date is the
  app's date-and-time picker (entry 77), saved as UTC as every date in this app is.

**Us:** *Diverge, small* (`react/realtime-2`; calls are Exotel only while Twilio's in-browser
phone is not built).

## 67. Placing a call: what differs from Vue

**Where:** `frontend-react/src/telephony/CallPanel.tsx` (`makeCall`), `callContext.ts`,
`callPanelState.ts`; the buttons in `src/record/RecordScreen.tsx` (the lead's and deal's header,
the Activity tab's New menu, the Calls tab's button), `RecordProfiles.tsx` (the contact's Make
Call), `src/list/kanbanCards.tsx` (the card's "+" menu); Vue: `Telephony/CallUI.vue`,
`ExotelCallUI.vue` (`makeOutgoingCall`), `stores/global.js`, `pages/Lead.vue`, `Deal.vue`,
`Contact.vue`, `Leads.vue`, `Deals.vue`, `Activities/ActivityHeader.vue`, `MultiActionButton.vue`.

Every call button Vue has is in the same place, shown under Vue's conditions, with Vue's sentences
("Please set a mobile number to make calls", "No Primary Contact Set", "No Mobile Number Set");
a placed call opens the panel reading "Calling..." with the dialled number and follows its own
status events; a refusal shows the backend's sentence and opens nothing. Where a user notices a
difference:

* **Calls are offered only while Exotel is enabled.** Vue offers them when any call integration
  is on, places a Twilio call from the browser when Twilio is the medium, and with both on and no
  default asks for the medium in a "Make Call" dialog that can also set it as the default. Twilio's
  in-browser phone is not built (CLAUDE.md rule 23), so with only Twilio on React shows no call
  button, and there is no medium dialog; the default medium is set in Settings → Telephony.
  With both on and the user's default medium Twilio, where Vue places a
  Twilio call, React shows no call button either; with both on and no default it offers Exotel's.
* **A call placed while another call shows** replaces it, as in Vue, but its note and task start
  empty. Vue keeps the earlier call's note and task, and their saved names, so a Save or Update
  would write them to the new call's log.
* **The Calls tab's button** is Vue's: Log a Call, with a menu of Log a Call and Make a Call;
  choosing one only changes what the button does. Vue's menu marks no option as chosen either.

**Us:** *Diverge, small* (`react/realtime-3`; calls are Exotel only while Twilio's in-browser
phone is not built).

## 68. Make Public and Make Private on a saved view: who is offered them

**Where:** `frontend-react/src/list/viewMenu.ts` (`viewActions`), `ViewBreadcrumbs.tsx`; Vue:
`components/ViewControls.vue` (`viewActions`, `isManager()`).

Vue offers Make Public and Make Private to every manager: a Sales Manager, a System Manager or
Administrator. `backend_v2` makes a view public or private for Administrator and for a holder of
the Sales Manager role (`configuration/view_settings.py`, `set_public`). React offers the two
items to those users only. A System Manager made through the CRM's role routes also holds Sales
Manager and sees them as in Vue; an account holding System Manager alone is not offered them.
Every other item of the view menu is offered as in Vue.

**Us:** *Diverge, small* (`react/permissions-2`; Unit 8: hide what the role can never do,
docs/react/PERMISSIONS.md L9).

## 69. A record's controls follow its permissions route's `write`

**Where:** `frontend-react/src/record/recordAccess.ts`, `RecordScreen.tsx`, `DataTab.tsx`,
`Grid.tsx`, `SidePanel.tsx`, `SlaSection.tsx`, `StatusChange.tsx`, `AssignTo.tsx`,
`ContactsSection.tsx`, `EmailComposer.tsx`, `CommentBox.tsx`; Vue: `pages/Lead.vue`, `pages/Deal.vue`, `Activities/DataFields.vue`,
`Controls/Grid.vue`, `SidePanelLayout.vue`, `SLASection.vue`, `AssignTo.vue`,
`Activities/ActivityHeader.vue`, `EmailEditor.vue`, `CommentBox.vue`.

Vue reads a record's permissions for its Delete button only. React also reads `write`: a user
the route does not let change the record sees the Data tab, the products grid, the side panel's
fields, the SLA status and the header status read-only (Save and Add Row disabled), and is not
offered the deal contacts' +, Remove and Set as Primary Contact, Convert to Deal, Upload
Attachment, Attach a File, a lead's image change, the email composer's and the comment box's
paperclips (a picture pasted or dropped into either is not taken; the text is written and sent
as before), or Assign To (the assignees are still shown).
While the route's answer is awaited these controls are drawn as allowed, and become read-only
or are taken away only if it says no (the owner's decision, 20 Dec 2026). A read the route
refuses (403) or a record it does not find (404) leaves them read-only; a read that fails for
another reason (the network, a server error) leaves them as allowed, and the backend still
decides each write. Delete is offered only once the answer allows it.

`backend_v2` answers `write` true for whoever can open a lead or deal (and for every CRM role on
contacts and organizations), so today every user who opens a record sees the same controls as in
Vue.

**Us:** *Diverge, small* (`react/permissions-3`; Unit 8: on a single record, follow the
permissions route, docs/react/PERMISSIONS.md R4, R6, R11, R12, R14, T4).

## 70. The email template picker's Create: who is offered it

**Where:** `frontend-react/src/record/EmailTemplatePicker.tsx`, `permissions/roles.ts`
(`canManageEmailTemplates`); Vue: `components/Modals/EmailTemplateSelectorModal.vue`.

Vue's template picker in the email composer offers Create (and Create New when no template is
found) to every user. `backend_v2` lets a System Manager or Administrator create an email
template. React offers the two buttons to those users only; a Sales Manager or Sales User
still opens the picker, searches and applies a template as in Vue.

**Us:** *Diverge, small* (`react/permissions-4`; Unit 8: hide what the role can never do,
docs/react/PERMISSIONS.md T3).

## 71. The call panel's Deal / Lead button: drawn only for a record the user can open

**Where:** `frontend-react/src/telephony/CallPanel.tsx`, `callPanelState.ts`
(`callRecord`, `callRecordLink`); Vue: `components/Telephony/ExotelCallUI.vue`.

Vue draws the Deal or Lead button whenever the number's lookup names a deal or a lead. React
asks that record's permissions route and draws the button once it answers that this user may
read the record; while that answer is awaited, and when the route refuses (a lead or deal the
user cannot open) or the record does not exist, the button is not drawn. The lookup itself is
asked and shown as before: the caller's name and picture do not change.

**Us:** *Diverge, small* (`react/permissions-4`; Unit 8: on a single record, follow its
permissions route, docs/react/PERMISSIONS.md T8).

## 72. Users: Remove on one's own row and on a System Manager's row

**Where:** `frontend-react/src/pages/settings/Users.tsx`, `people.ts` (`offersRemove`); Vue:
`components/Settings/Users.vue`.

Vue draws every row's "..." menu with Remove. `backend_v2` lets a Sales Manager, System Manager
or Administrator remove a user's CRM roles, but never their own ("You cannot remove yourself."),
and lets only a System Manager or Administrator remove a System Manager ("Only System Managers
can modify other System Managers"). React draws no "..." menu on the signed-in user's own row,
nor, for a Sales Manager, on a System Manager's row (where the role control is already the
read-only Admin button). A System Manager or Administrator keeps it on every other row.
Administrator's own account is not listed at all, as in Vue, so it is never offered Remove. A Remove
the backend still refuses (an account changed after the page was drawn) shows its sentence.

**Us:** *Diverge, small* (`react/permissions-5`; Unit 8: hide what the role can never do,
docs/react/PERMISSIONS.md S3).

## 73. Email accounts: Add Account for a System Manager only

**Where:** `frontend-react/src/pages/settings/EmailAccounts.tsx`, `permissions/roles.ts`
(`canManageEmailAccounts`); Vue: `components/Settings/EmailAccountList.vue`.

Vue shows the Email Accounts page, with Add Account, to every manager. `backend_v2` lets a
System Manager or Administrator add, read and change an email account, and lists none to a Sales
Manager (PE-27). React keeps the page for a Sales Manager as Vue draws it (its list is empty, so
it shows Vue's empty state) but offers Add Account, and so the add form, to a System Manager or
Administrator only. Her empty state reads "No Email Accounts Found" without Vue's second line,
"Add one to get started.", since she is not offered the add.

**Us:** *Diverge, small* (`react/permissions-5`; Unit 8: hide what the role can never do,
docs/react/PERMISSIONS.md S4).

## 74. Email templates: read-only for anyone but a System Manager

**Where:** `frontend-react/src/pages/settings/EmailTemplates.tsx`, `permissions/roles.ts`
(`canManageEmailTemplates`), `components/ui/primitives.tsx` (a disabled switch is drawn faded);
Vue: `components/Settings/EmailTemplate/*.vue`.

Vue offers every user New, the row menu's Duplicate and Delete, the Enabled switch, and an
editable template with Save. `backend_v2` lets every CRM role read a template and a System
Manager or Administrator create, change or delete one. For a Sales Manager or Sales User React
shows the list with no New and no row menu and the Enabled switches disabled; a template still
opens, read-only: Name, Subject, For, Content Type and an HTML content disabled, the editor not
editable and drawn without its toolbar, the switch disabled and no Save. An empty list reads "No
Email Templates Found" without Vue's "Add one to get started." for them.
A System Manager or Administrator sees the page as in Vue. The composer's Create that opens New
Template is already offered to them only (70).

**Us:** *Diverge, small* (`react/permissions-5`; Unit 8: hide what the role can never do,
docs/react/PERMISSIONS.md S5).

## 75. Assignment rules: read-only for a Sales Manager

**Where:** `frontend-react/src/pages/settings/AssignmentRules.tsx`, `assignmentRules.ts`
(`priorityLabel`), `permissions/roles.ts` (`canManageAssignmentRules`); Vue:
`components/Settings/AssignmentRules/AssignmentRuleListItem.vue`, `AssignmentRuleView.vue`.

Vue offers every manager the priority select, the Enabled switch, the row menu (Duplicate,
Delete) and the rule's own page. `backend_v2` lists the rules to every CRM role and lets only a
System Manager or Administrator read, change, duplicate or delete one (UPSTREAM_BUGS 53). For a
Sales Manager React shows the list read-only: the priority as text, the switch disabled, no row
menu, and a rule's name does not open it; an empty list reads "No Assignment Rules Found" without
Vue's "Add one to get started.". A System Manager or Administrator sees it as before.

**Us:** *Diverge, small* (`react/permissions-5`; Unit 8: hide what the role can never do,
docs/react/PERMISSIONS.md S6).

## 76. A refused or failed action shows the backend's sentence, as plain text

**Where:** `frontend-react/src/permissions/refusal.ts` (`refusalMessage`, `plainText`),
`permissions/showRefusal.ts`, and every screen that calls them; Vue: `Activities/CommentArea.vue`,
`Activities/NoteArea.vue`, `pages/Dashboard.vue`, `composables/demoData.js`, among others.

When the backend refuses an action or it fails, React shows the backend's own sentence first, as
plain text, and a fixed sentence only when the backend sent none. Vue does the same on most
screens (`error.messages?.[0] || __('…')`), and React keeps Vue's fixed sentence there as the
fallback. Where Vue differs, a user notices:

- **A comment's Edit and Delete on the timeline:** Vue always shows "Failed to update comment" or
  "Failed to delete comment"; React shows the backend's sentence (for example "No permission for
  CRM Lead …"), and Vue's words only when there is none.
- **A note's Delete on a record's Notes tab:** Vue always shows "Failed to delete note"; React
  shows the backend's sentence first, then Vue's words.
- **The dashboard's Reset to Default and the sidebar's Clear Demo Data:** Vue prints the server's
  sentence with its markup ("This action is only allowed for <strong>System Manager</strong>");
  React shows the same sentence with the markup dropped.
- **Any sentence holding markup or entities**, on every screen above: shown as text, tags dropped
  and entities read; an address or comparison in angle brackets is kept.
- **Where Vue has no message of its own** (a kanban card's move, a record's Like, an export, a
  list's Delete and others), React's fallback, when the backend sends no sentence, is its own
  short one ("Could not move the card", "Could not update", "Could not reset the dashboard",
  "Export failed"), or "Not permitted" for a refusal and "Something went wrong" otherwise.

Why: Unit 8's policy keeps a control the client cannot judge in advance and lets the backend
decide; its sentence says what the user may not do, where Vue's fixed words do not, and markup
printed as written is not readable.

**Us:** *Diverge, small* (`react/permissions-2` to `react/permissions-5`, recorded in
`react/permissions-6`; docs/react/PERMISSIONS.md, "The shared pieces").

## 77. Dates and times: the pickers, the zone and the formats, where they differ from Vue

**Where:** `frontend-react/src/lib/dates.ts`, `components/ui/datePickers.tsx` and every screen that
shows or takes a date; Vue: `utils/index.js` (`formatDate`, `prettyDate`, `getFormat`), and
frappe-ui 1.0.0-rc.2's `DatePicker`, `DateTimePicker`, `TimePicker`, `DateRangePicker` and
`utils/dayjs.ts`.

As in Vue, dates follow the system's Date Format and Time Format, times are in the user's Time Zone
(the system's when none is set), the words of "x ago" are the same, and a date box takes typing or
a day from a month calendar. What a user notices:

* **The time shown is the user's, whatever the system's zone.** frappe-ui reads a stored time's
  wall clock as being in the system's zone. `backend_v2` sends UTC, so Vue is right on it only while
  the system's zone is UTC; React reads what is sent as UTC. (Read in frappe-ui's source; Vue was
  not run on `backend_v2` for it.)
* **A date-and-time box works in the user's zone.** Vue's works in the browser's, so its box and the
  text beside it can differ when the two zones do.
* **The system's format is used in more boxes**: filters, quick filters, Bulk Edit, SLA policy
  dates and the call panel's due date, where Vue's boxes show `YYYY-MM-DD`; and in read-only date
  fields, where Vue prints the stored value.
* **Typed dates** are read in the system's order of day, month and year, with `-`, `/` or `.`
  between, as `YYYY-MM-DD`, or with the month's name. Anything else puts the old value back.
  frappe-ui hands what it cannot read to the browser, which guesses. A time such as `10.5` or `12345`,
  which could mean two things, is not taken either.
* **Typed text is kept when the focus moves into the calendar**, as well as on Enter and on leaving.
* **Escape drops what was typed** and puts the value back; frappe-ui's boxes save it as they close
  (`react/review-fixes-3`).
* **Opening a box and leaving it changes nothing**: seconds that the format hides stay stored, and
  so does the second of two equal hours when the clocks go back. A time typed in that repeated hour
  is the first of the two; one in the hour skipped in spring moves forward by the hour.
* **Bulk Edit of a date-and-time field** sets midnight of the picked day in the user's zone.
* **The popover** has a Clear button in the calendar, and is the app's own drawing, so its size and
  spacing differ slightly.
* **Text that is no date is shown as it is** (a filter written by hand with a month 13, or `Deal 12`);
  Vue shows "Invalid Date" or the date the browser guesses (`react/review-fixes-3`).
* **A format changed in Settings, Defaults shows without loading the page again** (entry 61).

The same as in Vue, and easy to take for a fault: a "between" filter on a date-and-time field sends
plain days, which the backend reads from midnight in the system's zone; a list's group headings and
the timeline's "changed from … to …" show stored values; the Tasks list writes a due date as
"28 Feb, 10:30 pm" whatever the formats; the dashboard's Last 7, 30 and 90 Days count the browser's
days.

**Us:** *Diverge, small* (`react/dates-1`).

## 78. The app calls itself "OpenCRM"

**Where:** `frontend-react/index.html`; Vue: `frontend/index.html`, whose title is "Frappe CRM".

The tab's title is the port's own name (owner, 26 Dec 2026), and the same name, written as one
word, is in the sign-in title, the invitation page, the Getting started panel, the no-permission
page and the About dialog. The About dialog's "Based on Frappe
CRM" link stays: it names the project this one is ported from and leads to it. `frappecrm` in the
onboarding code is the key `backend_v2` stores the checklist under, not a name a user sees.

**Us:** *Diverge, small* (`react/rename-1`).

## 79. Two tabs that refresh their sign-in at the same time both stay signed in

**Where:** `frontend-react/src/auth/tokens.ts` (`refreshAccessToken`); Vue: `frontend/src/auth/tokens.js`.

The tabs of one browser share the stored tokens, and `backend_v2` accepts a refresh token once. In
Vue, when the access tokens of two open tabs expire together, the tab that asks second is refused
and both tabs end at the sign-in page. React refreshes in one tab at a time (a Web Lock, where the
browser has them: https and localhost) and a tab that finds another has already refreshed carries on
with the stored tokens. A refresh refused for any other reason still goes to the sign-in page.

**Us:** *Diverge, small* (`react/review-fixes-1`; docs/react/REVIEW_2.md, 1.1).

## 80. Comments, notes and template previews are drawn from a short list of what may appear

**Where:** `frontend-react/src/components/richTextHtml.ts`, used by `RichTextView`: comments, note
cards, the Notes page, a call's linked note and task, and the previews in the email and WhatsApp
template pickers. Vue: `sanitizeHTML` (`frontend/src/utils`, DOMPurify's defaults) for comments, and
a read-only editor for notes.

React draws paragraphs, line breaks, headings, bold, italic, underline, strike, code, quotes, lists,
rules, tables, links, images and mentions. Of the rest it keeps the words only, or nothing where the
content is not text. What a user notices:

* **Text colour, highlight, alignment and cell colour set in the Vue app are not shown**, and
  neither are videos and embedded pages.
* **An image is shown when it is a file of this app's** (`/files/…`, `/private/files/…`) or is stored
  within the text. An image at any other address is left out.
* **A link opens in a new tab** when it goes to a web, mail or phone address or a path in the app;
  otherwise its words are shown without the link.
* An email in the thread is unchanged: it is drawn in a frame of its own (entry 48). The composer
  takes the same list as here (entry 81).

Why: this content is written by other users and drawn inside the app's own page, so it may carry
text and structure and not the page's layout, a form or a request to another site.

**Us:** *Diverge* (`react/review-fixes-1`; docs/react/REVIEW_2.md, 3.1).

## 81. What is put into an editor goes through the same short list

**Where:** `frontend-react/src/components/RichTextEditorImpl.tsx`, `record/EmailComposer.tsx`. Vue
hands the stored text to its editor as it is.

A picked email template, the user's signature, the quote of a reply, and a note, task, comment or
template opened for editing are first reduced to the list of entry 80, then put into the editor. What
a user notices:

* **A picture at another address in a template, a signature or a quoted email is not put into the
  composer**, so it is not in the email that is sent. A picture that is a file of this app's is kept.
* **Inline styles and page layout of an HTML template are not kept** in the email made from it, only
  its text and structure. (Tables stay unless the text is then changed: this editor has none.)

What a user pastes or types is not changed by this. An error's sentence and a notification's text
have shorter lists still (`components/messageHtml.ts`): the bold words and lines the backend writes.

**Us:** *Diverge* (`react/review-fixes-2`; docs/react/REVIEW_2.md, 3.14).

## 82. A sign-in that could not be refreshed is kept

**Where:** `frontend-react/src/auth/tokens.ts`, `api/client.ts`; Vue: `frontend/src/auth/tokens.js`.

Every five minutes the app exchanges its stored sign-in for a new one. In Vue any failure of that
request signs the user out, a lost connection or a restarting server included. React signs out only
when the backend refuses (a 4xx other than 429). Otherwise the request that needed it fails (97),
the user stays where they are with what they had typed, and the next request tries again.

**Us:** *Diverge, small* (`react/review-fixes-2`; docs/react/REVIEW_2.md, 1.3).

## 83. After a rename, a refused save can be sent again

**Where:** `frontend-react/src/pages/settings/EmailTemplates.tsx`, `EmailAccounts.tsx`; Vue:
`EditEmailTemplate.vue`, `EmailEdit.vue`.

An email template or account whose name and other fields change is saved in two steps, the name
first. When the second is refused, Vue's form still holds the old name, so saving again fails until
the form is opened anew. React's form goes on with the new name, and Save sends what is left.

**Us:** *Diverge, small* (`react/review-fixes-2`; docs/react/REVIEW_2.md, 5.1).

## 84. The call panel offers Update for whatever is not saved yet

**Where:** `frontend-react/src/telephony/callPanelState.ts`; Vue: `ExotelCallUI.vue`.

The note and the task of a call are saved with one button. Vue remembers one "changed" for both and
clears it when either is saved, so with the note saved and the task refused no button is left until
something is edited, and words typed while the save was on its way are not offered for Update. React
remembers it for each, and compares with what was sent: Update stays while either has something to
send. A task without a title is not something to send, as before.

**Us:** *Diverge, small* (`react/review-fixes-2`; docs/react/REVIEW_2.md, 6.1).

## 85. Rows, cards and the assignees box work from the keyboard

**Where:** `frontend-react/src/pages/Notes.tsx`, `onboarding/OnboardingPanel.tsx`, `record/AssignTo.tsx`,
`PrimaryDropdown.tsx`, `TaskArea.tsx`, `NoteArea.tsx`, `CallsTab.tsx`, `Attachments.tsx`; Vue: `pages/Notes.vue`,
frappe-ui's `OnboardingSteps.vue`, `AssignTo.vue`, `PrimaryDropdownItem.vue`, `components/Activities/*`.

In Vue both open on a click only. In React Tab reaches each card on the Notes page and each step still
to do, and Enter or Space opens it. A step's Skip and Reset show when Tab reaches them, not only under
the pointer. The assignees box opens its search the same way, and so do a task, a note, a file and a call
in the activity tabs, which in Vue also open on a click only. A key pressed on a button inside a row
presses that button and leaves the row alone.

**Us:** *Diverge, small* (`react/review-fixes-3`; docs/react/REVIEW_2.md, 2.6, 3.4, 6.3).

## 86. A message, a view and a settings page are sent once

**Where:** `frontend-react/src/record/CommentBox.tsx`, `EmailComposer.tsx`, `WhatsAppBox.tsx`,
`list/ViewBreadcrumbs.tsx`, `pages/settings/Profile.tsx`, `Preferences.tsx`, `EmailSettings.tsx`,
`InviteUser.tsx`; Vue: `CommunicationArea.vue`, `WhatsAppBox.vue`, `ViewModal.vue`, `Settings/Profile/*`,
`InviteUserPage.vue`.

* **Send waits for a file or a pasted picture still uploading**, and is not offered again before the
  message is answered; nor is Discard, which deletes the files the message names. Vue sends without the
  file, and sends twice when the box is opened again and Send pressed.
* **What is written while a comment or an email is being sent stays** in the box; Vue empties it when
  the first is answered.
* **The WhatsApp box takes no text while a message or its file is being sent**; Vue takes it and then
  clears it.
* **A second Enter, click or Cmd/Ctrl+S before the answer does nothing** in Create, Duplicate and Edit
  View, on Profile, Preferences and Emails & Signature, and on a pending invitation's delete. The name
  on Profile cannot be typed in while the photo uploads, whose save would drop it.

**Us:** *Diverge, small* (`react/review-fixes-3`; docs/react/REVIEW_2.md, 3.6, 3.7, 3.11, 4.5, 5.7, 5.8, 5.10).

## 87. What could not be read says so

**Where:** `frontend-react/src/list/DeleteDialogs.tsx`, `pages/settings/EmailAccounts.tsx`,
`EmailTemplates.tsx`, `InviteUser.tsx`, `Hierarchy.tsx`, `record/CallsTab.tsx`, `AttachmentItem.tsx`,
`RecordLists.tsx`; Vue: `DeleteLinkedDocModal.vue`, the same settings pages, `CallArea.vue`,
`AttachmentItem.vue`, `Contact.vue`, `Organization.vue`.

Where a read is refused or fails, Vue draws what it draws for an empty answer. React shows the backend's
sentence instead:

* in **the delete dialog**, when the linked documents could not be read; Delete is then not offered;
* on **Email Accounts, Email Templates, Sales Hierarchy and the pending invitations**, in place of
  "No … Found" or of nothing;
* on **a contact's Deals tab and an organization's Deals and Contacts tabs**, in place of "No … Found"
  (`react/review-fixes-4`);
* under a call's **Listen**: "Loading…" while the call is read, and "Recording not available" when there
  is nothing to play, as in the call's detail;
* in **a text attachment's preview**: "The file could not be opened", where Vue shows the refusal's own
  body as the file's text.

**Us:** *Diverge, small* (`react/review-fixes-3`; docs/react/REVIEW_2.md, 4.8, 5.6, 3.8, 3.9, 2.12).

## 88. A change refused half way shows what was done

**Where:** `frontend-react/src/pages/settings/AddExistingUserModal.tsx`, `Hierarchy.tsx`, `Users.tsx`; Vue:
`AddExistingUserModal.vue`, `Settings/Hierarchy/*`, `Users.vue`.

Adding several users, and removing someone who has reports from the sales hierarchy, are done one step at
a time, and a refusal stops them with the earlier steps done. React reads the list again then too; Vue
only after a success. While a hierarchy removal runs neither of its two buttons can be pressed; in Vue
the other one can. A user removed on Users is also gone from Sales Hierarchy when it is next opened.

**Us:** *Diverge, small* (`react/review-fixes-3`; docs/react/REVIEW_2.md, 5.2, 5.4, 5.5).

## 89. After a session ends, signing in returns to the page

**Where:** `frontend-react/src/api/client.ts`, `auth/loginRedirect.ts`; Vue: `frontend/src/auth/tokens.js`.

When the backend no longer renews a sign-in while the app is in use, Vue goes to the plain login page,
and signing in lands on the default view. React's login page remembers the address the user was on, as
the check on loading a page does in both apps, and returns there.

**Us:** *Diverge, small* (`react/review-fixes-3`; docs/react/REVIEW_2.md, 1.6).

## 90. Send-from addresses are changed by an administrator only, and the page says so

**Where:** `frontend-react/src/pages/settings/EmailSettings.tsx`; Vue: `UserEmailSettings.vue`.

The backend changes a user's send-from rows for an administrator alone and passes over anyone else's
change. Vue shows everyone Add Email (an empty list for the others) and each row's remove button, says
"updated", and the row comes back. React shows the others their rows without either control.

**Us:** *Diverge, small* (`react/review-fixes-3`; docs/react/REVIEW_2.md, 5.3).

## 91. The dashboard's Custom Range closed without a range goes back to the presets

**Where:** `frontend-react/src/pages/Dashboard.tsx`, `components/ui/datePickers.tsx`; Vue: `Dashboard.vue`.

Vue goes back to Last 30 Days when a range is cleared, but closing the calendar with none chosen leaves
the empty range box, with no way to the presets but a reload. React goes back to Last 30 Days there too.

**Us:** *Diverge, small* (`react/review-fixes-3`; docs/react/REVIEW_2.md, 6.7).

## 92. Three small differences left as they are

**Where:** `frontend-react/src/record/dependsOn.ts`, `record/RecordScreen.tsx`, `list/cellValues.ts`; Vue:
`utils/expressions.js` (`evaluateDependsOnValue`), `composables/useActiveTabManager.js`, `ViewControls.vue`.

* **An expression React does not read** (entry 31) counts as true for "mandatory" and "read only" as well
  as for "shown". A layout with a longer expression there would ask for a field, or lock it, where Vue
  works the expression out. No stock layout has one.
* **A link to the tab the record was opened on** may not go back to that tab once another was clicked, for
  the same record without leaving it.
* **A click on a cell whose text is "Yes" or "No"** filters by the tick a Check field would hold; Vue
  sends the text. No shipped field holds such text.

**Us:** *Diverge, small* (left as they are; docs/react/REVIEW_2.md, 2.9, 2.10, 4.7).

## 93. A signature read late still goes into the email

**Where:** `frontend-react/src/record/EmailComposer.tsx`; Vue: `CommunicationArea.vue` (`setSignature`).

Vue puts the user's signature in as the email box opens. Opened before the signature is read, just after
the page loads, the email stays without it. React then puts it in when it arrives, above what was typed.

**Us:** *Diverge, small* (`react/review-fixes-3`).

## 94. A page opened after a break stays signed in

**Where:** `frontend-react/src/auth/SessionGate.tsx`, `auth/tokens.ts`; Vue: `frontend/src/stores/session.js`,
`auth/tokens.js`.

A sign-in is renewed for up to seven days, but the token each request carries lasts five minutes. Vue
decides who is signed in from that token alone when a page loads, so a reload, a bookmark or a reopened
tab more than five minutes after the last request asks for the password again. React first asks the
backend to renew it and then opens the address asked for. Only when the backend says no does the login
page open, and signing in returns to the address.

When the backend cannot be asked (no connection, a server error, too many requests, or no answer within
20 seconds) React shows "Could not connect" with Try Again at the same address, and nobody is signed out.

**Us:** *Diverge* (owner, 29 Dec 2026; `react/review-fixes-4`; docs/react/REVIEW_2.md, 1.2).

## 95. A tab follows a sign-in or a sign-out in another tab

**Where:** `frontend-react/src/auth/session.tsx`, `auth/tokens.ts`, `router.tsx`; Vue: `frontend/src/stores/session.js`,
`router.js`.

The tabs of one browser share one sign-in. When someone else signs in, in another tab, a Vue tab already
open goes on showing the first user's name, menus and lists while its requests go out as the second. A
React tab reloads at the same address, as the user now signed in; after a sign-out in another tab it goes
to the login page at once. What was being typed in that tab and was not saved is gone. The same user's
sign-in being renewed by another tab changes nothing.

A tab on the sign-in page follows too: when another tab signs in, it reloads and opens the address it
was to return to, or the default page; Vue's keeps the form until it is reloaded, and then always opens
the default page. While the tab's own sign-in is being answered it waits, and follows only if that is
refused. The forgot-password, new-password and invitation pages are left as they are, so nothing typed
there is lost.

**Us:** *Diverge* (owner, 29 and 31 Dec 2026; `react/review-fixes-4`, `react/followups-1`;
docs/react/REVIEW_2.md, 1.5).

## 96. Tables in the editor: plain ones, without widths or colours

**Where:** `frontend-react/src/components/RichTextEditorImpl.tsx`, `TableToolbar.tsx`, `richTextHtml.ts`,
`emailHtml.ts`; Vue: `CommentBox.vue`, `EmailEditor.vue` (frappe-ui's `InsertTable`, `EditorTableMenu`).

A table in a template, a quoted email, a comment or a note keeps its rows and cells in the editor, in what
is sent and where it is shown, as in Vue, and the comment and email boxes insert and change one. What
differs:

* **Table inserts three rows by three, the first a heading**; Vue asks for the size first.
* **The table's commands are a second row of the toolbar** while the cursor is in a table; Vue floats them
  above it, and opens them on a right click too.
* **No column widths, cell colours or cell alignment**: a column cannot be dragged wider, and what an email
  or a text written in Vue sets of these is not kept once it enters React's editor.
* **In the thread, a table of data has lines** (one from the editor, or one with no attributes of its own).
  Vue draws an email's tables without any. A table that sets its own look or layout is left as it is.

Until `react/followups-1` the editor had no tables and ran plain-text cells together.

**Us:** *Diverge, small* (the dependency agreed by the owner, 31 Dec 2026; docs/react/REVIEW_2.md, 3.3).

## 97. While the server cannot be reached, a screen says that, not that a token is not valid

**Where:** `frontend-react/src/api/client.ts`, `auth/tokens.ts`; Vue: `frontend/src/auth/jwtRequest.js`.

When a sign-in is due for renewal and the backend cannot be asked (82), Vue signs the user out. React keeps
them signed in, and the list or form that asked says "The server could not be reached or is busy. You have
not been signed out: try again in a moment.", the sentence a page load shows then (94), in place of the
backend's "Given token not valid for any token type". Every other sentence of the backend is shown word for
word, and a refused renewal still goes to the login page.

**Us:** *Diverge, small* (owner, 31 Dec 2026; `react/followups-1`).

## 98. The sign-in pages have their own look

**Where:** `frontend-react/src/pages/auth/` (`AuthLayout.tsx`, `AuthField.tsx` and the four pages),
`src/auth/SessionGate.tsx`, `src/components/OpenCrmLogo.tsx`; Vue: `frontend/src/pages/auth/`.

Vue draws sign-in, forgot password, set password and the invitation as a small card on a grey page under a
centred heading, with a label above each field and a red asterisk on it. In React, and on "Could not
connect" (94), which Vue does not have:

* **No card**: one wider column on a white page.
* **A row with OpenCRM's logo, its name and the page's title in capitals** ("SIGN IN", "RESET PASSWORD",
  "CHOOSE A PASSWORD", "JOINING") in place of the heading. A screen reader still reads Vue's heading.
* **The label is inside the field**, as its placeholder, and is gone once something is typed. There is no
  red asterisk.
* **Each password field has a button that shows or hides what was typed.**
* "Forgot your password?" is above the Sign in button, at the right, not under the card; every button
  is dark and as wide as the fields; a dead link's sentence is red.
* Once the reset link is sent there is one "Back to sign in", the button; Vue shows a link with the same
  words under it as well.

What the pages do, ask and answer is the same. The logo is OpenCRM's own and is on these pages only; the
sidebar keeps its mark.

**Us:** *Diverge* (owner, 31 Dec 2026; `react/auth-look-1`).
