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

## 7. The passwords group: one throwaway account, made by the invitation flow

- **Date, milestone:** 14 Dec 2026, `react/transport-2`.
- **Plan said:** forgot password, set password, change password and accepting an invitation
  checked in a browser, with throwaway users made as Administrator through the API, or by the
  invitation flow itself; screenshots `<screen>--<user-key>.png`.
- **Done:** one address is invited per run (`invite-by-email`, as Administrator, role Sales
  User) and carries every flow in turn: accept and choose a password, forgot password and the
  reset link, sign in, change password, a wrong current password, the used reset link. Its
  screenshots are `<screen>--invitee.png`. It and its invitation are deleted through the API
  at the end. The seed users are each checked once with their own password as the new one,
  which backend_v2 refuses (`New password cannot be the same as current password. Please
  choose a different password.`) before it checks the current password or counts anything
  toward the lockout, so their passwords never change.
- **Why:** `POST /api/v1/users/` cannot set a password or roles, so a user made there could not
  sign in until a reset gave it one, and without a role it is not a CRM user; the invitation
  makes a Sales User whose first password comes from the emailed link, which is the flow under
  test anyway.
- **Status:** Done.

## 8. The change-password limit is per IP address, not per user

- **Date, milestone:** 14 Dec 2026, `react/transport-2`.
- **Plan said:** the brief gave the limit as 5 changes in 5 minutes per user.
- **Done:** budgeted as backend_v2 applies it: `ChangePasswordView` is limited to five calls in
  five minutes with no key, which `core/security.py`'s `rate_limit` buckets on the client IP,
  successes included (as upstream's `@rate_limit(limit=5, seconds=60*5)` on
  `crm.api.user.change_password`). Every browser-script user signs in from 127.0.0.1, so a run
  with `--all-users` makes exactly five calls (two as the invitee, one per seed user), and a
  second run within five minutes of the first fails with the 429. The group's header says so.
- **Why:** the brief's figure was per user; the code is per IP.
- **Status:** Done.

## 9. The emails come from the script's own mail catcher when backend_v2 sends none

- **Date, milestone:** 14 Dec 2026, `react/transport-2`.
- **Plan said:** take the reset and invitation links from the emails Django's console mail
  backend prints into the backend or Celery log (`--mail-log`); if that proves unworkable, say
  so and propose an alternative rather than read keys out of the database.
- **Found:** it is unworkable in this environment. backend_v2 sends system mail only through an
  outgoing account (`core/mail.py`, `find_outgoing_account`): a saved Email Account, or the
  settings account, which exists only when `EMAIL_HOST` is set. `backend_v2/.env` sets no
  `EMAIL_HOST` and the database has no Email Account, so no email is composed and none reaches
  any log: `front_door.reset_password` swallows the missing account (it still answers its one
  sentence), and the invitation task raises `OutgoingEmailError` (both read from the code).
  `backend_v2/scripts/walk_auth_flow.py` sets `EMAIL_HOST` for the same reason.
- **Done:** with `--mail-log` (or `CRM_VERIFY_MAIL_LOG`) the group reads those files, as
  asked. Without it, the group starts a small SMTP catcher on 127.0.0.1
  (`scripts/verify/mail-catcher.mjs`) that writes each message in the console backend's
  format, and creates a temporary Email Account pointing at it through the API as
  Administrator (`POST /api/v1/email-accounts/`, `Verify mail catcher <hex>`, outgoing and
  default, no authentication); backend_v2 sends through the newest default outgoing account,
  so the catcher gets the mail even where another account exists, and no real email leaves.
  The account and the catcher's file are removed at the end; a leftover account from an
  interrupted run is removed at the start of the next. The links are read from the emails
  backend_v2 actually sent, never from the database. The `--mail-log` path is covered by the
  parser's tests but was not run end to end here, since this environment prints no email.
- **The alternative:** set `EMAIL_HOST` in `backend_v2/.env` (the console backend is the
  default) and restart the server and the Celery worker; Django then prints every email into
  their logs, and the group is run with `--mail-log` naming both.
- **Why:** the brief asked for the environment not to be reconfigured; this needs no change to
  it or to backend_v2, and every request it makes is one the API serves to Administrator.
- **Status:** Done; the owner may prefer the alternative.

## 10. The shell group signs in itself, and checks the narrow sidebar at 390px

- **Date, milestone:** 14 Dec 2026, `react/transport-3`.
- **Plan said:** un-pend the `shell` group (entry 2): per user, the sidebar's entries, the user
  menu, the collapsed sidebar, the narrow sidebar, and no failed request or console error between
  sign-in and an idle shell.
- **Done:** the group is not `signedIn`; it signs in through the form itself (`signsIn`, which
  makes the run read the password) with a response watch already on, so the request list it
  prints starts at the login answer. When an earlier group left the session signed in, it opens
  `/` instead. The narrow check runs at 390px rather than the old 640px: the drawer now starts
  below 640px, as Vue's mobile layout does (VUE_DIVERGENCES.md 17), so 640px is a wide screen.
  Its screenshot is `shell-narrow` (it was `mobile-drawer`). The group also uploads a one-pixel
  private file as the signed-in user (`POST /api/v1/files/upload/`), loads it as an image, checks
  it is refused without the cookie, and deletes it. The `auth` and `sign-out` groups now sign out
  through the user menu's Log out row and check the user's full name in the menu, since the
  sign-out icon button and the bare user id are gone.
- **Why:** the brief asks for every request after sign-in; the harness's sign-in step ends when
  the sidebar is drawn, before the shell has settled. The landing page (the leads list) made no
  failing request, so no failure is declared.
- **Status:** Done.

## 11. Create Lead checks the first name itself; the backend's message shown is the email's

- **Date, milestone:** 14 Dec 2026, `react/lists-1`.
- **Plan said:** the brief: creating a lead from the modal, "a missing mandatory field shows
  the backend's message".
- **Done:** the modal does what `LeadModal.vue` does: before sending, it checks the first name,
  the mobile number, the email (an `@`) and the status, with Vue's messages ("First Name is
  mandatory", …); a refusal from the backend is shown under the form in the backend's words.
  The browser script checks both: an empty first name shows Vue's message and sends nothing,
  and `x@` as the email, which Vue's check lets through, shows backend_v2's "x@ is not a valid
  Email Address" (an expected 417 on `POST /api/v1/leads/`).
- **Why:** with Vue's check in place the backend never sees a lead without a first name; its
  own sentence for that case ("A Lead requires either a person's name or an organization's
  name") is reachable only by leaving the check out, which would differ from Vue.
- **Status:** Done.

## 12. The `lists-leads` group: its data, its order, and the list's total

- **Date, milestone:** 14 Dec 2026, `react/lists-1`.
- **Plan said:** the group creates at least 25 `ZZ verify` leads through the API as
  Administrator and deletes everything it created.
- **Done:** 40 leads, 22 owned by the Sales User, so paging runs as every user. Assigning a
  lead notifies its owner, and the `CRM Notification` blocks a plain `DELETE` of the lead, so
  they are removed with `POST /api/v1/leads/bulk-delete/` and `delete_linked`, ten at a time
  (more is queued to the worker). The start-of-run sweep removes leftovers the same way, and
  the exit sweep through backend_v2's shell removes the leads, their notifications and ToDos.
  The group runs before the pending `lists` group. The column steps write the user's own
  standard view; the group puts it back as found (or deletes it when there was none). The
  list's total moved from the toolbar ("40 rows") to the footer ("20 of 40"), as in Vue, so
  the harness's `totalRows` reads the footer.
- **Why:** the brief's data could not page for the Sales User with fewer of their own leads.
- **Status:** Done.

## 13. The `lists-pages` group: its data, its filter step, and a task's notifications

- **Date, milestone:** 14 Dec 2026, `react/lists-2`.
- **Plan said:** the brief: set up `ZZ verify …` deals (with organizations and contacts),
  contacts, organizations, tasks, notes and call logs through the API, some owned by or
  assigned to each seed user; per list and user, the rows, the default headers, one sort, one
  filter in the URL surviving a reload, open a row, create through the modal with one refusal;
  everything created removed.
- **Done:** 6 organizations, 6 contacts, 9 deals on them (3 owned by each user, made through
  `deals/create-with-contact/` as Create Deal does), 6 tasks assigned in turn to each user, 4
  notes and 4 call logs (received by or placed by each user). A call log has no name to choose,
  so the test ones are those whose numbers start `+1555099`. The rows are checked against the
  API as the user and, by document name, against the security model: only deals are row-ruled
  (`backend_v2/sales/permissions.py`), so a Sales User sees 3 of the 9 test deals and none of
  the others; every CRM user lists every contact, organization, task, note and call log
  (`crm_role_list_rule`), which the step asserts. The filter step starts from the whole list,
  because the filter editor offers no second filter on a field already filtered. Tasks and
  notes open no row (their dialogs are Unit 5), so the open step runs on deals, contacts,
  organizations and call logs. Notes is checked as cards (title, author, time, no Columns).
  The removal deletes a test task's assignment notifications first, as Administrator, then
  bulk-deletes the task: `POST /api/v1/tasks/bulk-delete/` with `delete_linked` refuses a task
  whose notification names it in `notification_type_doc` (reported in the milestone report).
  The start-of-run sweeps (`cleanup.mjs`) remove the six kinds too. The deals, the other five
  lists and creating a deal are no longer in the pending `lists` group.
- **Why:** the brief's checks, on data the security model gives each user something to see; a
  call log can only be marked by its numbers.
- **Status:** Done.

## 14. Saved views as Vue has them: Set As Default, group counts, and the `lists-views` group

- **Date, milestone:** 14 Dec 2026, `react/lists-3`.
- **Plan said:** the brief: create, rename, duplicate, pin, publish, set as default and delete a
  view; Group By's "grouped sections with their counts and collapse"; per user on Leads and
  Deals, set as default then `/` lands on it, then unset; the standard view's changes stored
  per user.
- **Done:** as `ViewControls.vue` has them. **Set As Default** is offered on the standard views
  (List, Kanban, Group By) only, as Vue's `viewActions` offers it; Vue has no way to make a saved
  view the default or to unset a default, so the group sets Group By as the default, checks that
  `/` lands on it, and makes the List the default again. **Group By's sections** show no count,
  as frappe-ui's `ListGroupHeader` shows none; the group checks each section's rows against the
  API's rows. A filter, sort, group-by field or column change on a standard list is saved on the
  user's standard view, as Vue saves it (VUE_DIVERGENCES 28), so the `lists-leads` group now also
  starts that view from no filter and the default sort and clears the filter its sort step saves,
  and the `lists-pages` group clears what its sort and filter steps save and puts the user's
  views back at the end (`scripts/verify/views-data.mjs`). The public view the Sales User's run
  checks is made public by Administrator through the API, since the users run one after another.
  The Rename the brief names is Vue's Edit (name and icon). `useColumnSettings.ts` became
  `useViewSettings.ts`: it now writes filters, sort and group-by as well as columns.
- **Why:** Vue is the reference; the brief's wording asked for more than Vue has in two places.
- **Status:** Done.

## 15. Kanban: no column counts, no lost reason dialog, and the `lists-kanban` group

- **Date, milestone:** 14 Dec 2026, `react/lists-4`.
- **Plan said:** the brief: "the columns from the column field with their colours and counts";
  in the browser group, "counts equal to the API's" and a `deals-kanban-lost-reason` screenshot
  if Vue has a lost reason dialog on the board.
- **Done:** as `KanbanView.vue` draws it, a column shows its colour and name and no count (the
  count React drew before is gone); the group checks each column's cards, in order, and its Load
  More against the API's answer to the same user. Vue's board opens no lost reason dialog: a deal
  dropped in Lost is refused by the server, so the group asserts the refusal, the message and the
  card back in its column, and its screenshot is `deals-kanban-lost-refused` (VUE_DIVERGENCES
  38). The drags are real mouse presses, moves and releases. The group makes its own leads, an
  organization and deals (one record of each owned by another user, to show who sees what),
  restores Kanban Settings through the dialog, checks Save Changes on a saved kanban view, and
  puts the user's views back at the end. Its three steps in the pending `lists` group are gone.
  A kanban view created from the board now carries its column field, as Vue's `view.value` does:
  `create-view/` stores a kanban view without one with no columns.
- **Why:** Vue is the reference; the brief's wording asked for a count and a dialog Vue does not
  have.
- **Status:** Done.

## 16. Bulk actions and export, and the `lists-bulk` group

- **Date, milestone:** 14 Dec 2026, `react/lists-5`.
- **Plan said:** the brief: bulk delete, edit, assign and unassign, export, through their routes;
  the browser group per user on Leads (and Deals for delete); the old pending `lists` group
  deleted once each of its steps has a live replacement.
- **Done:** `ListBulkActions.vue` and its dialogs as `src/list/BulkActions.tsx` and
  `DeleteDialogs.tsx`, the banner as frappe-ui's `ListSelectBanner`, and Export in More Options
  (`ExportDialog.tsx`). The export file is fetched with the token by a new `downloadFile` in
  `src/api/client.ts` (no new dependency). The single-record delete dialog with its linked
  documents (`DeleteLinkedDocDialog`) lives in `src/list/` and is the one Unit 3's record delete
  can reuse. A queued bulk delete is followed over the existing socket (`useQueuedDelete.ts`),
  which connects on backend_v2 unchanged. The `lists-bulk` group also checks Convert to Deal,
  the single delete through its linked notification, the queued delete of twelve, and two
  refusals: a task an assignment notification names (every user; decided, `UPSTREAM_BUGS.md` 62)
  and a contact Administrator created (Sales User and Sales Manager; `SECURITY_MODEL.md`,
  Contact). The brief's one refusal screenshot, `leads-bulk-delete-refused`, is two named for the
  screen each shows: `tasks-bulk-delete-refused` (every user) and `contacts-bulk-delete-refused`
  (Sales User and Sales Manager). Downloads go to a `verify-downloads-…` folder
  in the temp directory (CDP `Browser.setDownloadBehavior`), swept with the mail logs. The old
  `lists` group's four steps: bulk delete (now `lists-bulk`), the quick filter row and adding and
  resizing a column (already in `lists-leads`), and reordering a column, which the old step did
  with arrows the Columns menu no longer has; it is a new `lists-leads` step that drags the row.
- **Why:** the brief's checks, plus what Vue's bulk menu and delete dialogs offer on these lists.
- **Status:** Done.

## 17. The lead record: like, rename, the Select and Date steps, and the `records-lead` group

- **Date, milestone:** 14 Dec 2026, `react/records-1`.
- **Plan said:** the brief: the Lead record as `Lead.vue`, with **like** and **rename**; the
  browser group edits "a text field, a select, a link (search), a date", checks like/unlike and
  rename, and takes nine screenshots per user.
- **Done:** `Lead.vue` has no like button and no rename (likes are a list column in Vue; only
  `Organization.vue` renames). The like button React already had in the record header is kept,
  as the brief lists it, and recorded (VUE_DIVERGENCES 40); nothing is built for rename: the
  group's step checks instead that the title follows First Name, which is how a lead's shown
  name changes in Vue. The stock lead layouts (side panel, Data Fields) hold no Select and a
  lead has no editable Date field at all (its dates are SLA fields, read-only). The group adds
  `no_of_employees` (a Select) to `CRM Lead-Side Panel` through the API for its run and writes
  the stored layout back at the end (also on Ctrl-C, through a registered clean-up; a process
  killed outright leaves the field on the layout, and the next run then neither adds nor removes
  it: it has to be taken off by hand). The Date
  control is left to `records-2`, where a deal has Expected Closure Date. The group makes its
  own `ZZ verify Rec …` leads per user (worked, converted, deleted, and one of Administrator's a
  Sales User must be refused), posts a comment with hostile HTML through the API, and removes
  only its own records (`ZZ verify Rec …`), not every `ZZ verify` one, since another run may be
  at work on its own; it does not touch the user's saved views; a tenth screenshot, `lead-not-permitted`, is taken for the
  Sales User. The old pending `records` group's two lead steps (open, assign) are now in
  `records-lead`; its contact and organization wait no longer matches a list address
  (`/…/view/list`).
- **Why:** Vue is the reference, and the brief's step list asked for fields the stock lead
  does not have.
- **Status:** Done.

## 18. The deal record: the lost-reason refusal, rename, the SLA and the `records-deal` group

- **Date, milestone:** 14 Dec 2026, `react/records-2`.
- **Plan said:** the brief: moving a deal to a Lost status asks for the reason, "refusal without a
  reason shows the backend's message", then saved with one; contacts, organization, the SLA clock
  ("create the deal so an SLA applies, if the seed has a default SLA; say if none does"), delete
  with linked documents and rename in the browser group; the seed has no lost reasons and no
  territories; "apply the same dialog to leads, contacts and organizations where Vue uses it".
- **Done:** `LostReasonModal.vue` refuses a save without a reason itself ("Lost Reason is
  required"), before anything is sent, and React does the same. The backend's refusal ("Please
  specify a reason for losing the deal.", 417) comes only when a Lost deal's reason is cleared
  afterwards, so the group does that through a Lost Reason field and checks the toast and that
  nothing changed. The stock deal side panel has no Select and no Lost Reason: the group adds
  No. of Employees and Lost Reason to `CRM Deal-Side Panel` for its run and writes the stored
  layout back (as `records-lead` does, DEVIATIONS 17). From `react/records-5` it adds Status too,
  for the step that changes the status from the side panel. `Deal.vue` has no rename: the step checks
  that the title and breadcrumb follow Organization, the deal's title field. The seed has no SLA:
  the group adds one for deals and one for leads, each applying only to its own records (Next
  Step or Job Title `ZZ verify Deal SLA`), and a territory, and removes them. The seed does have
  the nine stock lost reasons now (`sales/migrations/0002_reference_rows.py`); the group uses
  Pricing. Delete is exercised through Unlink All; Delete All is the lead's step's path
  (`records-lead`). The dialog is on the lead and the deal; the contact and organization screens
  get their Delete with their profile head in `react/records-3`, whose brief lists it. A user
  other than Administrator sees a third linked document on their deal: the notification
  Administrator's assigning it to them left there.
- **Why:** Vue is the reference, and the stock layouts and seed lack what the brief's steps need.
- **Status:** Done.

## 19. The contact and organization records, and the `records-contact-org` group

- **Date, milestone:** 14 Dec 2026, `react/records-3`.
- **Plan said:** the brief: the contact's emails and phones through `contacts/<name>/create-new/`,
  `set-as-primary/` and the row routes; the address field and dialog as `AddressModal.vue`; the
  image uploaded "as Vue sends it"; the old pending `records` group replaced or its steps listed as
  dropped.
- **Done:** backend_v2 serves `create_new` as `contacts/<name>/create-new-email-or-phone/`
  (PORT_MAP CONTACTS), which is used. There is no `AddressModal.vue`: Vue opens `DoctypeModal.vue`
  on the Address (`showAddressModal`), and React's `AddressModal` is that dialog for an Address,
  on the record and in New Contact and New Organization. A Link to Address, Salutation, Gender or
  Currency is now a search (backend_v2 serves all four); it was a text box. The image and logo are
  sent private (`is_private` 1, folder Home), frappe-ui's `FileUploader` default, which `Contact.vue`
  and `Organization.vue` do not change; the lead's image (`react/records-1`) is still sent public,
  which this milestone leaves as it is. The route table can now carry a child row's name
  (`<row>`), and the address check tries such routes. A contact and an organization lose the like
  button, the Assign To and the call button React's header had: `Contact.vue` and
  `Organization.vue` have none of them. `LinkedDeals.tsx`, `RelatedLists.tsx`, `CallButton.tsx`
  and the side panel's Linked documents list are gone; `LinkedDocs.tsx` is `LikeButton.tsx`.
  The old `records` group is deleted: its contact and organization "opens with its own panel"
  steps are `records-contact-org`'s first steps for each (opened by address; opening a row from
  the Contacts and Organizations lists is `lists-pages`' step), and "an organization shows its
  deals and contacts" is its Deals and Contacts step. In the group a Sales User's delete of the
  organization is refused by the backend (a deal of Administrator's the user cannot see still
  links to it); the other two delete it. The deleted organization's step takes a ninth screenshot
  for the Sales User, `organization-delete-refused`.
- **Why:** Vue and backend_v2 are the reference; the brief named a route and a component by
  names they do not have.
- **Status:** Done.

## 20. The products table, the probability, and the `records-products` group

- **Date, milestone:** 14 Dec 2026, `react/records-4`.
- **Plan said:** the brief: a products table with the columns "product, quantity, rate, discount,
  amount, net amount"; the group adds two rows and checks "the row amounts", saves, reloads and
  compares with the API, and shows "the backend's refusal for a row without a product (if it
  refuses)"; the probability follows the status "only when forecasting is enabled in the settings
  if the script or Vue says so"; the like button's name, the lead's private image, the truncated
  heads and the empty select's colour, checked by the script where they can be.
- **Done:** the grid shows the columns `Grid.vue` shows on backend_v2: the child doctype's
  `in_list_view` fields in the order the meta serves them, which for CRM Products is Rate, then
  Product (backend_v2 and `backend/` serve the fields in that order; upstream's `field_order` puts
  Product first). Quantity, discount and the three amounts are in Editing Row, as in Vue, where the
  group reads each row's amounts. backend_v2 serves no product rate lookup
  (`get_product_rate_details`, which the shipped script calls when a product is chosen), so the
  group types each row's Rate and Product Name. backend_v2 answers a row whose Discount % is still
  the `''` a new row starts with by a 500, so the group sets a discount on every row, 0 included.
  backend_v2 does not refuse a row without a product: the group saves one, and checks the refusal
  it does give, a row without Product Name ("Mandatory field error: Product Name"). Neither the
  Forecasting Script nor Vue reads `enable_forecasting`, and backend_v2 ships the script enabled,
  so the probability follows the status with forecasting off as well; the group checks both, and
  with forecasting on also the backend's refusal of a deal with no expected deal value. The lead's
  stock Data Fields layout has no products: the group adds the table and the two totals for its
  run and writes the stored layout back (as DEVIATIONS 17). The like button and the lead's image
  are checked in this group; the truncated heads and the empty select's colour were looked at in a
  browser while building and are not asserted by any group.
- **Why:** Vue on backend_v2 is the reference; the brief's column list is upstream's form, and the
  three backend answers above are reported to the owner (records-4 report).
- **Status:** Done.

## 21. The Emails tab: the received emails, the sanitiser's tests and the `activities-emails` group

- **Date, milestone:** 14 Dec 2026, `react/activities-1`.
- **Plan said:** the brief: show a received email by creating the `Communication` "through the API if
  a route allows it, or through the backend shell helper in test set-up only"; "unit-test the
  sanitiser with hostile samples"; reuse the browser script's mail catcher and its temporary
  outgoing Email Account.
- **Done:** the received emails are made through the API (`POST communications/`, as
  Administrator, `sent_or_received: Received`); no shell is used. The sanitiser and the fold need
  a DOM, which the node unit tests do not have and no installed package provides (no new
  dependency), so `npm test` covers the frame's sandbox flags, its Content-Security-Policy and
  the composer's pure rules, and the browser script runs the sanitiser itself on 20 hostile
  samples in Chromium (`EMAIL_HOSTILE_SAMPLES`, imported through Vite) besides a hostile email in
  the thread. The group starts its own catcher and account (`Verify mail catcher mail …`, with a
  signature, so the user's signature is exercised without changing a seed user) instead of
  sharing the `passwords` group's, and the catcher now writes each message's envelope
  recipients (`X-Verify-Envelope-To`) so a Bcc can be checked; `mail.mjs` reads a message as MIME.
- **Why:** a route serves the received email; the unit tests cannot sanitise without a DOM; the
  `passwords` group's account lives only inside that group.
- **Status:** Done.

## 22. Tasks, notes and calls: no TaskModal.vue, the call's tabs, and the `activities-work` group

- **Date, milestone:** 14 Dec 2026, `react/activities-2`.
- **Plan said:** the brief: New Task in `TaskModal.vue`, New Note in `NoteModal.vue`, manual entry
  in `CallLogModal.vue`; "add a note and a task to the call → they show in the detail and in their
  tabs"; "a Sales User on a record they may not change (if the model has such a case) gets the
  backend's refusal shown"; the old pending `activities` group's steps move into the new groups,
  "the last milestone deletes the old file"; tab "counts/badges".
- **Done:** the Vue app has no `TaskModal.vue`, `NoteModal.vue` or `CallLogModal.vue`: tasks, notes
  and call logs are all `DoctypeModal.vue` on the record type's Quick Entry layout (`AllModals.vue`,
  `useDoctypeModal`). React's `TaskModal`, `NoteModal` and `CallLogModal` (`activityModals.tsx`) are
  that dialog, create and edit, and the Tasks, Notes and Call Logs pages and the kanban cards now
  open them. The call log's Quick Entry layout has a Duration field, so the form gained
  `DurationInput.vue`'s control. A note or task added to a call shows in the call's detail; it shows
  in the record's Notes or Tasks tab only when the call has a link row to the record, which a call
  logged by hand does not get (`backend_v2` and `backend/` agree: the record's tabs list a call's
  notes and tasks through `links`, and a manual call has only `reference_docname`); the group logs
  what the tabs list and checks the Tasks tab shows exactly what the backend lists. Tasks, notes and
  call logs are open to every CRM role (PORT_MAP, PE-55), and a Sales User opens only the records
  they may see, so there is no record whose tasks a Sales User sees but may not change: the refusal
  the group checks for every user is the backend's on a task an assignment notification names.
  The old `activities` group held only the calls, task and notes steps, now this group's, so its file
  is deleted here. The `lead-task-delete-refused` screenshot is taken besides the seven the brief
  names. Vue's tabs show no counts or badges, so none are drawn. The recording address in the group
  is an example.com one stored through the API (the dialog has no recording field), and every
  browser request to the recording path is failed by the script, so the backend never fetches it.
- **Why:** Vue and backend_v2 are the reference; the brief named Vue components this version does
  not have.
- **Status:** Done; the call's note and task not reaching the record's tabs is in the milestone
  report for the owner.

## 23. Attachments: the refusal the group shows, the preview, the sidebar's photo and the `activities-attachments` group

- **Date, milestone:** 14 Dec 2026, `react/activities-3`.
- **Plan said:** the brief: "an upload the backend refuses (find a real refusal: oversize or a
  blocked type) shows its sentence"; "the image previews"; "profile photo upload → the avatar in
  the sidebar shows it"; "attachments shown in the activity feed … open correctly"; delete through
  the record's `delete-attachment/` with `file_url`.
- **Done:** the upload dialog skips a file of an unlisted type or of 25 MB or more before sending,
  with Vue's warnings (the limits are backend_v2's uploader defaults), and backend_v2 refuses no
  type to the seed users (all System Users), so no oversize or blocked-type refusal reaches the
  backend from the screen. The group checks both skips, and a backend refusal the dialog does reach:
  a link that is not `http(s)://` ("URL must start with http:// or https://", 417). The preview is
  chosen by the file's extension, as neither backend sends `file_type` (VUE_DIVERGENCES 52). Vue's
  app sidebar shows the brand, not the user; the user's photo is the Settings list's Profile item
  (`Settings.vue`), which the group checks. Neither backend sends attachment entries for the feed,
  so the group checks a comment's attached file and pasted picture instead (the email's are
  `activities-emails`'). The brief named the record's `delete-attachment/` for the delete; Vue deletes the
  File itself, which also removes a lead's file listed on its deal, and the supervisor settled on
  Vue's way, which the group checks on a deal made from a lead. The group's web link is an example.com address stored, never opened:
  the backend never fetches a link, and every browser request to example.com is failed by the
  script. Files are named `zz-verify-att-<user>-…`, each picture with bytes of its own (the backend
  shares a stored file between rows with the same bytes, and a privacy change moves it), and the
  start-of-run sweep removes them and clears a seed user's photo that is one of them.
- **Why:** backend_v2 and Vue are the reference; the brief's refusal and sidebar did not exist as
  described.
- **Status:** Done; the missing feed entries are in the milestone report.

## 24. WhatsApp: the tab checked with the enabled answer replaced in the browser, and the `activities-whatsapp` group

- **Date, milestone:** 14 Dec 2026, `react/activities-4`.
- **Plan said:** the brief: "with WhatsApp reported disabled, the tab is absent (assert, per user).
  If the conversation can be shown with stored messages while no call can leave (explain how you
  made sure): messages render in order with their kinds, a reply-quote, a reaction; sending shows
  what the backend answers"; screenshots `lead-whatsapp-conversation`, `lead-whatsapp-template-picker`,
  `lead-whatsapp-send-refused`; "day separators"; the template picker's "list and search".
- **Done:** backend_v2's switch is `ENABLE_WHATSAPP` in the environment (no settings record), off
  here, and it also decides whether the tab exists. It was not changed. The group checks the tab is
  absent as backend_v2 reports it, then answers `whatsapp/enabled/` itself inside the browser (CDP
  `Fetch.fulfillRequest`; no request reaches the backend for it) so the tab is drawn, while every
  write still goes to backend_v2 and is refused there ("WhatsApp is not enabled for this
  deployment.", 403). The messages are stored through the `whatsapp-messages/` resource as the user,
  which the flag does not gate. Nothing can be sent on: backend_v2 has no provider
  (`integrations/whatsapp.py` stores a row and publishes a local event; nothing on that path imports
  an HTTP client), and the browser may reach no host but this machine. `WhatsAppArea.vue` draws no
  day separators, so there are none. Neither backend serves WhatsApp Templates, so the picker's list
  is empty and a template send cannot be made from the screen; its payload is unit-tested. The old
  pending `activities` group had no WhatsApp steps and was deleted in `react/activities-2` (22).
  `deal-whatsapp-conversation` is taken besides the screenshots the brief names.
- **Why:** turning WhatsApp on is the owner's (the environment is theirs); the browser-side answer
  draws the tab without changing anything a later send could use.
- **Status:** Done; a successful send needs the owner's check (the milestone report proposes the
  task).

## 25. Tasks, Notes and Call Logs pages: the row's link, the `?open=` form and the `pages-work` group

- **Date, milestone:** 14 Dec 2026, `react/pages-1`.
- **Plan said:** the brief: "each row's link to its lead or deal"; "Tasks page → click a row → … the
  row's link opens the lead"; "`/tasks/view/list?open=<name>` (or Vue's form of it)"; screenshots
  `tasks-edit`, `notes-edit`, `call-log-detail`, `call-log-create-lead`.
- **Done:** a row of Vue's Tasks list has no link to its lead or deal: the Lead or Deal button is on
  the task's kanban card (`Tasks.vue`, `#actions`), and a call's lead or deal is the arrow in Call
  Details. React had both; the group checks the card's button opens the lead. The group opens
  `/tasks/view?open=`, `/notes/view?open=` and `/call-logs/view?open=`, the addresses
  `LinkedDocsListView.vue` builds. Besides the four screenshots, `call-log-new-lead` shows the lead
  Create Lead opened. The old pending `pages` group's call log step moves into `pages-work`; its other
  steps wait for the later Unit 5 milestones. The lead Create Lead makes is named by the backend, not
  `ZZ verify …`, so the start-of-run sweep also removes leads whose mobile number starts with the test
  call prefix. `lists-bulk` now puts the browser's download folder back when it ends.
- **Why:** Vue is the reference; the brief described a link Vue's list does not have.
- **Status:** Done.

## 26. Notifications: Escape, the hostile sample's place, and a notification for a record that is gone

- **Date, milestone:** 14 Dec 2026, `react/pages-2`.
- **Plan said:** the brief: "the panel closes on Escape and outside click"; "a mention's text
  containing HTML typed into the comment (`<img onerror>`) draws inert"; "a notification pointing at
  a deleted record → the error page".
- **Done:** Vue's panel has no Escape handler; React's closes on Escape as well (VUE_DIVERGENCES
  57). A mention's text holds the sender's and the lead's names, not the comment, so the hostile
  sample is in the lead's name (and also in the comment, whose body the timeline sanitises). A record
  cannot be deleted while a notification names it (417), and a delete with its linked documents
  removes the notifications; so the group makes, as Administrator through the API, a notification
  naming a lead that does not exist, and opening it shows the error page. The group also opens a
  task's assignment (the Tasks tab) and the narrow screen's Notifications page, and takes a
  `notifications-page` screenshot besides the three named. Mark all as read marks the signed-in
  user's older notifications read; the group's clean-up sets them unread again through the API as
  that user (`PATCH /api/v1/notifications/<name>/`, `read: 0`).
- **Why:** Vue and the backend as they are; the brief's steps assumed otherwise.
- **Status:** Done.


## 27. The dashboard: no confirmation before Reset, frappe-ui's number format, and the funnel

- **Date, milestone:** 14 Dec 2026, `react/pages-3`.
- **Plan said:** the brief: "Reset to Default … with Vue's confirmation"; the browser step "Reset to
  default as Administrator (confirmation, request, result)" and a `dashboard-reset-confirm`
  screenshot; "use `src/lib/numberFormat.ts`"; chart types "`axis`, `donut`, funnel…".
- **Done:** `Dashboard.vue` asks nothing before Reset to Default, and offers it only inside Edit
  mode, to a System Manager (`editing && isAdmin()`). React does the same: Edit, then Reset to
  Default, which sends the reset at once. The step changes the stored layout through the API first
  so the reset's effect shows, and the screenshot is `dashboard-edit` (Edit mode with Reset to
  Default, before it is pressed). The charts write numbers with frappe-ui's own `formatValue`
  (`en-US`, compact: "1.2K"), not the system number format, so they use a port of that
  (`src/dashboard/format.ts`). The funnel is not a type of its own: `funnel_conversion` is an
  `axis_chart` with `swapXY` (horizontal bars, one colour per bar); `FunnelChart` is not used.
- **Why:** Vue is the reference; the brief described a confirmation Vue does not have.
- **Status:** Done.

## 28. The checklist's browser steps: the stored value through the shell, the flag for the other groups, and the old `pages` group

- **Date, milestone:** 14 Dec 2026, `react/pages-4`.
- **Plan said:** the brief: snapshot each user's checklist "through the API" and restore it; the
  user without a CRM role "created through the API as Administrator"; the old pending `pages`
  group's steps each replaced or listed as dropped, and the file deleted.
- **Done:** the seed users' stored value is the column's default (`''`), which the API reads as
  `{}` but cannot write back (`POST onboarding/status/` always sets the `frappecrm` key). So the
  group reads and restores the raw value with backend_v2's shell (as entry 6 allows for set-up no
  route can do) and checks that the API then answers what it answered before. No route sets a
  password, so the account without a CRM role is made with the shell, as `auth`'s disabled account
  is, and removed through the API (`DELETE /api/v1/users/<name>/`). Vue opens the getting-started
  panel on every load until the user has finished, and each record a group makes would tick the
  seed user's stored checklist; so the harness sets Vue's own "finished" flag
  (`isOnboardingStepsCompletedfrappecrm<user>`) in every page it opens, and `pages-welcome-errors`
  switches that off for its own steps (`LIVE_ONBOARDING`). The `shell` group expects Help when that
  flag is set. Of the old `pages` group, "the welcome screen renders its checklist" is replaced by
  `pages-welcome-errors`; "the data import screen renders" is dropped: data import is a large
  missing feature waiting for the owner (PLAN §5), and the screen is still the spike's placeholder,
  so a "renders" step proves nothing about it.
- **Why:** the API cannot restore an unset value, and the panel would otherwise cover the right of
  every screen in the other groups and leave their seed users' checklists changed.
- **Status:** Done.


## 29. Settings shell: the unlisted pages stay reachable, the snapshot compares content, and the old group's steps

- **Date, milestone:** 14 Dec 2026, `react/settings-1`.
- **Plan said:** the brief: "A typed address of a page the user's menu does not show redirects
  to the first page it does show"; WhatsApp and Lead Syncing "left exactly as they are";
  "FCRM Settings is exactly as it was"; the old pending `settings` group's steps move into the new
  groups; the Invite User route "may show the existing invite dialog's host or a plain holding of
  Vue's title".
- **Done:** the redirect applies to the pages of Vue's list only. `/settings/whatsapp` and
  `/settings/lead-syncing` are in no one's list, so redirecting them would remove them; they are
  left reachable by address, unlisted, as they were, until the owner decides. `/settings/erpnext`
  is no route and draws the invalid page. The group puts every FCRM Settings field and every
  menu row back and checks them; the record's `modified` time and the rows' names cannot be put
  back (a save of the rows names them anew). The old group lost its General, Brand and Home
  Actions "renders" steps (now in `settings-shell`) and its ERPNext step. `/settings/invite` shows
  Vue's title and description only; the invitation dialog stays on Users, where the checklist's
  "Invite your team" still opens it, until `react/settings-3`.
- **Why:** "left exactly as they are" and the redirect contradict each other for those two pages;
  keeping them as they were leaves the owner's decision open. The rest follows from what the API
  can write.
- **Status:** Done.


## 30. Your own account: Emails & Signature as an address, the sidebar name, and the browser steps

- **Date, milestone:** 15 Dec 2026, `react/settings-2`.
- **Plan said:** the brief: Emails & Signature as "an in-page step or `/settings/profile/email`";
  the name step "the sidebar/user menu shows it"; "show the backend's sentence if a save is
  refused" for `user_emails`; "Choosing a language stores it"; Defaults' option lists from the
  doctype meta "build the selects only where it does".
- **Done:** Emails & Signature is `/settings/profile/email` (back to `/settings/profile`), so it can
  be reloaded and left with Back like every other settings page (VUE_DIVERGENCES 18); the Profile
  item stays highlighted on it. The `settings-account` group checks the sidebar shows the
  `full_name` the backend stores, which a name edit does not change (backend_v2 and `backend/`
  derive it only when it is empty; reported to the owner): the profile page shows the new name,
  the sidebar the old one, as Vue on this backend would. backend_v2 does not refuse a `user_emails`
  write by anyone but a System Manager: it drops the table and saves the rest (`User.
  PRIVILEGED_WRITE_FIELDS`), so there is no refusal to show; such a user has no row to remove and
  an empty picker. The group does not change the language (a time zone change shows the save and
  reload). The meta route answers the options of all five selects, so all are built. The group's
  send-from account is made through the Email Account resource's create, which reaches no mail
  server (`EmailAccountViewSet`: saved without validation), not through the shell. The settings
  shell's redirect is decided by the page the outlet draws (it was the address): see the commit
  "fix(settings): decide a settings redirect by the page drawn".
- **Why:** an address keeps the shell's rule (a page can be linked and reloaded). The rest is what
  the backend answers.
- **Status:** Done; the stale `full_name` is with the owner.


## 31. People: Add Existing User by typed address, the role menu for a Sales Manager, and the browser steps

- **Date, milestone:** 15 Dec 2026, `react/settings-3`.
- **Plan said:** the brief, from the inventory: Add Existing User "emails are typed and
  validated, existing CRM users refused client-side as Vue does"; Users "Vue shows all three role
  options to a Sales Manager (its condition is defeated)"; the Admin button "for a Sales Manager
  looking at a System Manager", "disabled"; the hierarchy's Sales Manager "Enable/Disable
  allowed"; the `passwords` group "invites and accepts through the Users page's dialog".
- **Done:** read from the code. Vue's Add Existing box picks from a list that is always empty on
  this backend; React takes typed addresses (VUE_DIVERGENCES 62), refusing a CRM user's address by
  not offering it ("No results found", Vue's sentence for that search). frappe-ui's Dropdown
  applies the role options' conditions, so a Sales Manager is offered Sales User alone; the
  browser group checks the backend's refusals of the other two through the API. The Admin button
  shows to any manager on a System Manager's row and is a plain button with a tooltip, not a
  disabled one, as Vue's. Vue offers a Sales Manager Enable but not Disable (Disable is
  `canEdit`); the group checks the button is absent and that the backend lets them turn it off
  (API). The `passwords` group invites through the API, so it had nothing to move; the mail
  source it opens is now shared (`mail-source.mjs`). The group's throwaway accounts are made
  through backend_v2's shell (DEVIATIONS 6), as no route creates an account with a role.
- **Why:** the code wins over the inventory; building Vue's Add Existing box exactly would ship
  a dialog that can add no one.
- **Status:** Done; the Add Existing difference is for the owner to confirm.


## 32. Email and telephony: the edited password, the call button with the switches off, and the browser steps

- **Date, milestone:** 15 Dec 2026, `react/settings-4`.
- **Plan said:** the brief: Edit sends the password "only when typed, as Vue does (read
  `EmailEdit.vue` for what it sends when the password is untouched and do the same)"; Exotel:
  "Enable … Update, the call button appears on a lead with a phone number, Disable → it goes";
  Twilio: "Refresh Apps → the backend's sentence"; "the `telephony/integrations/` read is
  refreshed".
- **Done:** read from the code. `EmailEdit.vue` sends the whole form, password included, but its
  own check refuses a save whose password is empty, and backend_v2 never answers the password
  (PE-30), so on this backend Vue's Edit cannot save without retyping it. React does not ask for
  it on Edit and sends it only when typed (VUE_DIVERGENCES 63). The call button cannot appear in
  this environment: `ENABLE_EXOTEL` and `ENABLE_TWILIO` are off, and with a switch off the backend
  answers that integration off whatever its record says (`integrations/telephony.py`). The browser
  group checks instead that the answer is read again after a provider save and that the lead's
  button follows it (absent here); seeing it appear is an owner task. Vue's Refresh Apps sits in
  the app picker, which shows only with an account SID and a list of apps stored; the group
  stores a made-up SID and two app names through the API while `ENABLE_TWILIO` is off (stored
  only, PE-78), clicks Refresh Apps for the backend's sentence, and puts both back. Add Email
  Account's Create is exercised only for the form's sentences (Administrator) and the backend's
  role refusal (Sales Manager): any other Create asks the mail server. The steps of each screen
  are steps of one page, as Vue draws them, not addresses of their own.
- **Why:** the code wins over the brief; no request may reach a provider.
- **Status:** Done; the Edit password difference is for the owner to confirm.

## 33. Rules and SLA: set-up through the API, sentences no user can reach, and the browser steps

- **Date, milestone:** 15 Dec 2026, `react/settings-5`.
- **Plan said:** the brief: the group's rule and policy are "created through the backend's shell
  in set-up, since React offers no New"; "a priority row through the modal (each validation
  sentence once)"; the SLA list's enable switch "with 'An SLA set as default cannot be disabled'";
  "pick a holiday list if one exists"; "delete the file and its runner entry in one commit".
- **Done:** the rule, the policies and a holiday list are made through the API as Administrator
  (`POST assignment-rules/`, `service-level-agreements/`, `holiday-lists/`): the backend's own
  create routes, served and checked by the same serializers the screens read through, with no
  model internals in the script; the shell is used only by the exit-time sweep. The group makes
  its own holiday list (`ZZ verify holidays …`), since the dev database has none, so the picker is
  exercised, and ten filler policies, since Vue shows the list's search only from ten policies on.
  Of the priority modal's sentences only "Response time is required" can be reached: its priority
  select has no empty choice ("Please select a priority"), and Add Row is hidden once every
  priority is in the table ("All available priorities have already been added"), in Vue as here;
  both are covered by unit tests. "An SLA set as default cannot be disabled" needs a default
  policy, and the group never makes one (a default policy times every lead no other policy
  matches): unit-level only. The old `settings` group's file was removed by mistake in the
  assignment rules commit, put back in the next, and retired with its runner entry in a commit of
  its own.
- **Why:** set-up through the routes the app itself uses; no step may change how real leads are
  assigned or timed; a sentence no user can reach cannot be shown in a browser.
- **Status:** Done.

## 34. Realtime: the client stays closed, no `refetch_resource`, and an assignment's event from the shell

- **Date, milestone:** 15 Dec 2026, `react/realtime-1`.
- **Plan said:** the brief: the socket client is Vue's `socket.js` "confirmed line by line" with
  its test cases ported; browser step (c): "Administrator assigns the lead to someone through the
  API → the open record's assignees show it without a reload"; step (e) and the bell step as
  written; the other user is Administrator.
- **Done:** three changes to the port, each with a test that fails without it: a closed client
  never connects again (in Vue a token refresh still in flight when the client is closed connects
  once it answers, with whatever token is then stored); a socket still in its handshake when the
  client closes is closed once it opens (the browser logs the address of a socket closed
  mid-handshake, and the address carries the access token; the development build's double mount
  did this on every page load); `refetch_resource` is an ordinary event with no listener (nothing
  in backend_v2 publishes it). In the browser, step (c) is two steps: the assignment through the API is checked to
  send no event (backend_v2, like `backend/`, writes no Assignment comment, so nothing publishes
  `docinfo_update` with the key `assignments`), and then that event is published from the backend's
  shell with the payload `activities/signals.py` gives it, and the assignees show the new assignee.
  The other user is the Sales Manager when the signed-in user is Administrator (no one is notified
  of their own mention). The step that proves sign-out closes the socket publishes an event to the
  user afterwards and sees no frame reach the tab: the browser reports no close for a socket whose
  page was replaced.
- **Why:** a token must never appear in a log, an error message or a screenshot that the app or
  the checks write; the client closes no socket mid-handshake for that reason. The socket's address
  carries the access token, as the backend requires; the browser shows that address in its console
  when a connection fails. The brief's step (c) assumed a publisher that does not exist, and the
  backend is not changed (rule 17).
- **Status:** Done. The missing publisher is reported to the owner, not built.

## 35. The call panel: a reducer and its markup in place of a mounted component test

- **Date, milestone:** 18 Dec 2026, `react/realtime-2`.
- **Plan said:** the brief: "A `CallPanel` component test with fake socket events (vitest, as the
  repository's other component tests do it)".
- **Done:** the repository has no DOM in its tests (`vitest.config.ts`: node environment, no jsdom,
  and no new dependency may be added), so no component is mounted anywhere. The panel's state is a
  reducer (`src/telephony/callPanelState.ts`, with its own tests); `CallPanel.test.ts` delivers
  fake `exotel_call` events through a fake socket and the same `listen` the hook registers, runs
  them through the reducer, and renders the popup and the pill to markup with
  `react-dom/server` to check what they show. The hook's own wiring (the integrations query, the
  timer's tick, the saves) is checked in the browser group `realtime-call-panel`. The pure module is
  `callPanelState.ts`, not `callPanel.ts`: a name differing from `CallPanel.tsx` only in case breaks
  the typecheck and case-insensitive file systems.
- **Why:** no DOM in unit tests and no new dependency (COMMON rules).
- **Status:** Done.

## 36. Placing a call: where the integrations read lives, and how the browser group reads the backend log

- **Date, milestone:** 18 Dec 2026, `react/realtime-3`.
- **Plan said:** the brief: "One shared read of the integrations answer (the existing key) and one
  `makeCall(number)` for the whole app", reached through "a context provided where the hook lives";
  the browser group asserts "the run's backend log has no `telephony/exotel/calls/` request".
- **Done:** the read is the call panel's own query (`useCallPanel`, `CALL_INTEGRATIONS_KEY`); the
  context (`src/telephony/callContext.ts`) hands every screen `enabled` (Exotel on) and `makeCall`,
  so the record screens, the contact and the kanban card no longer read the answer themselves. The
  Settings → Telephony page keeps its own query under the same key (one cache entry, invalidated
  on save) so it still reads the answer afresh when opened. The browser group finds backend_v2's
  log from `CRM_VERIFY_BACKEND_LOG`, else from the running `manage.py runserver …:8001` process's
  output files (Linux `/proc`), else from `--mail-log`; it reads only what was written after the
  group started, prints no line of it, and first checks the log holds the group's own
  integrations reads. The shared pieces of the two call groups are in
  `scripts/verify/calls-data.mjs`. `CallPanel.tsx`'s header comment already named
  `callPanelState.ts`, so nothing needed correcting there.
- **Why:** no second hook instance and no global (the brief); the log's path differs per machine.
- **Status:** Done.

## 37. Unit 8's shared pieces, and what the record permissions route can decide

- **Date, milestone:** 19 Dec 2026, `react/permissions-1`.
- **Plan said:** Unit 8 hides or disables what a user may not do "using the record permissions
  route (`<resource>/<name>/permissions/`) and the user's roles".
- **Done:** the inventory is `docs/react/PERMISSIONS.md`. The route's keys are each resource's
  object rule, and on leads and deals that rule does not tell read, write and delete apart, so
  for those two the route hides nothing today: anyone who can open one may do everything on it.
  It decides visibly on contacts (Delete), files, email templates, saved views and users. Most
  of Unit 8's hiding therefore comes from roles. The shared pieces are in
  `frontend-react/src/permissions/` (`useRecordPermissions`, `rolesOf`/`useRoles`,
  `refusalMessage`/`showRefusal`); `errorMessage` is kept as it is beside them, for the screens
  that already call it, and the record screen's Delete now reads the route through the shared
  hook with the same behaviour.
- **Why:** what the backend's rules answer, tried on the running server; one way to read the
  route and show a refusal, so later milestones do not each invent theirs.
- **Status:** Done.

## 38. Settings becomes a dialog, outside the plan's units

- **Date, milestone:** 31 Dec 2026, `react/settings-look-1`.
- **Plan said:** nothing: Settings was built as pages (VUE_DIVERGENCES 18), and the plan has no unit
  for changing that.
- **Done:** by the owner's decision of 31 Dec 2026, Settings is a dialog with Vue's density. It is
  two milestones: this one draws the existing `/settings/...` routes in a dialog, every address, role
  rule and screen as it was; the next (`react/settings-look-2`) opens the dialog over the page the
  user is on and keeps the open screen in that page's address, as `?settings=<screen>`. The old
  addresses redirect there, over the home page. The browser script runs in full only after the
  second (the owner, the same day); this one runs the settings groups, `shell` and
  `permissions-settings`. Text sizes are set in the settings screens and the dialog, not in
  `tailwind.config.js`: the app-wide type scale is a separate decision. A popover's list opened
  from any dialog now scrolls with the wheel (`PopoverContent`).
- **Why:** the owner finds Vue's Settings cleaner.
- **Status:** Done in `react/settings-look-1` and `react/settings-look-2`.
