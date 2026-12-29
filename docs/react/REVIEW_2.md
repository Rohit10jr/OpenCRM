# Independent review of the React app, 26 Dec 2026

Six fresh reviewers (Fable) each read one area of `frontend-react/src/` on `main` after the
merge, against `backend_v2`, the Vue app and the recorded differences. None saw the
session's earlier reasoning or reviews. They read code and ran unit tests; **none used a
browser**, and the unit tests have no DOM, so findings in component code are from reading.

**Fixed so far: the two high findings, 1.1 and 3.1** (`react/review-fixes-1`), **and the findings
marked "Fixed in react/review-fixes-2", "-3" or "-4" below.** A row marked "Left as it is" says why.
None is open: the owner decided the last ones (1.2, 1.5, 3.2, the tables in 3.3, 5.9) on 29 Dec 2026.

- **Totals:** 66 findings: 2 high (both fixed in `react/review-fixes-1`), 15 medium (three of them rated medium/low; 3.14 was added by that milestone's browser tester), 49 low (3.15 was added by the browser tester of `react/review-fixes-2`). No reviewer found script running from
  user-written HTML, an open redirect, or a role offered something the backend refuses
  (other than the low items below).
- **Checked by the supervisor so far** (the code read, the finding holds): 1.1, 1.2, 1.3,
  2.1, 2.4, 3.1. Every other row is the reviewer's own "Confirmed" or "Suspected" and has
  not been re-checked or tried in a browser.
- **C** = the reviewer confirmed it from code or a test; **S** = suspected.
- "As Vue" marks behaviour the Vue app shares; it is listed because a user meets it.

## 1. Sign-in, requests, permissions, realtime, shell

| # | Sev | Where | What happens | | Fix proposed |
|---|---|---|---|---|---|
| 1.1 | high | `auth/tokens.ts:84`, `api/client.ts:43` | Two tabs whose access tokens expire together both ask for a refresh; the second is refused and that tab clears the tokens the first just stored, so both tabs end at the sign-in page and unsaved edits are lost | C (test) | On a refused refresh, re-read the stored token; if it changed, replay. Or take a `navigator.locks` lock around the refresh. **Fixed in react/review-fixes-1** |
| 1.2 | medium | `auth/tokens.ts:115`, `router.tsx:144` | A page reloaded or reopened more than 5 minutes after the last refresh goes to sign-in although the refresh token is good for 7 days. As Vue. This is STATUS decision 6 | C | Treat "expired access token, refresh token present" as signed in at load. **Fixed in react/review-fixes-4** |
| 1.3 | medium | `auth/tokens.ts:94` | A refresh that fails for a network error or a 5xx signs the user out, the same as a refused one. As Vue | C (test) | Tell "refused" from "could not ask"; sign out only on refused. **Fixed in react/review-fixes-2** |
| 1.4 | medium/low | `api/routes.ts:748` | Text typed into a GET search is JSON-decoded by the backend: `0`, `null`, `false`, `[]` search for nothing; `1e5` searches for 100000.0 | C (request and decoding; not run) | JSON-encode a string that would parse as JSON. **Fixed in react/review-fixes-4** |
| 1.5 | low/medium | `auth/tokens.ts:145`, `auth/session.tsx:44` | After another tab signs in as someone else, this tab keeps showing the first user while its requests go out as the second. STATUS decision 11. As Vue | C | Reload on a `storage` event that changes the user. **Fixed in react/review-fixes-4** |
| 1.6 | low | `api/client.ts:48` | A session that ends mid-use returns to `/login` without the page the user was on | C | Add the same `redirect` the route guard adds. **Fixed in react/review-fixes-3** |
| 1.7 | low | `components/layout/UserMenu.tsx:79` | A custom user-menu link opens with `window.open(route, '_blank')` and no `noopener` | C | Pass `noopener,noreferrer`. **Fixed in react/review-fixes-3** |
| 1.8 | low | — | No test mounts a sign-in screen, the session provider or the shell | C | Component tests need a DOM test environment. **Left as it is: component tests need a browser-like test environment, a new dependency; the browser script opens these screens as three users** |

Crosses a boundary: the shell shows "Not permitted" when the users directory read fails for
any reason, with no retry (recorded as Vue's behaviour). A backend question went to the
owner in conversation.

## 2. Records: the screen and saving

| # | Sev | Where | What happens | | Fix proposed |
|---|---|---|---|---|---|
| 2.1 | medium | `record/AssignTo.tsx:142` | On closing Assign To, the change is worked out against the assignees as they are then, not as they were when it opened: someone assigned meanwhile (another user, a rule), or everyone when the list had not loaded yet, is unassigned | C | Keep the list seen at opening and diff against it, as Vue. **Fixed in react/review-fixes-2** |
| 2.2 | medium | `record/RecordScreen.tsx:576`, `list/DeleteDialogs.tsx:70` | Deleting a record from its screen does not refresh the list: the row stays for up to 30 s and opens "Document not found". Also stale: organization rename in deal/contact lists; contact's deals; contacts list after an email/phone change | C | Invalidate the record type's lists and drop the document's query on delete. **Fixed in react/review-fixes-2** |
| 2.3 | medium | `record/forecasting.ts:20`, `RecordScreen.tsx:238`, `DataTab.tsx:116` | Data tab: a probability typed after choosing a status is replaced by the status's probability on Save, with a success toast. Vue sets it when the status is picked | C | Set the probability into the changes when the status changes. **Fixed in react/review-fixes-2** |
| 2.4 | medium/low | `record/RecordScreen.tsx:300` | A failed background reload of a loaded record replaces the screen with the error page; unsaved text in the Data tab, comment box and composer is lost | C | Error page only when there is no document; otherwise a toast. **Fixed in react/review-fixes-2** |
| 2.5 | low | `RecordScreen.tsx:215`, `DataTab.tsx:122` | With two saves in flight the first one's follow-up is skipped (S); text typed into the Data tab between Save and its answer is dropped (C). Two parallel PATCHes of different fields may lose one on the server (S) | C/S | Follow-up in the hook's own `onSuccess`; clear only the keys that were sent. **Left as it is: the case is two saves in flight at once; keeping each one's follow-up and keys apart costs more than it gives, and two saves crossing on the server need the backend** |
| 2.6 | low/medium | `record/PrimaryDropdown.tsx:204`, `AssignTo.tsx:160` | Keyboard: Enter on a contact row's Edit or Delete sets the row primary instead; the assignee picker cannot be opened by keyboard | C | Ignore keys not on the row itself; add Enter/Space to the box. **Fixed in react/review-fixes-3** |
| 2.7 | low | `RecordScreen.tsx:427`, `SidePanel.tsx:159`, `RecordProfiles.tsx` | Contact and organization image and email/phone controls ignore `editable` (no effect today: the backend allows write to every CRM role there) | C | Pass `editable` through. **Left as it is: no effect today, the backend letting every CRM role write there** |
| 2.8 | low | `record/FieldInput.tsx:459` | The owner picker sends every CRM user's name in a GET query; a few hundred users may exceed a server's request-line limit | S | Send as POST or drop the filter. **Left as it is: it takes hundreds of users to matter, and none is set up here** |
| 2.9 | low | `record/dependsOn.ts:23` | An unreadable expression counts as true for mandatory and read-only as well as for depends-on; `==` differs from JavaScript for `'0.000' == 0` and `true == 1`; a trailing `;` makes an expression unreadable. No stock field on the four record types triggers it | C (test) | Unreadable is false for mandatory and read-only; strip `;`; compare numbers numerically. **Left as it is: no stock field on these record types triggers it (VUE_DIVERGENCES 31, 92)** |
| 2.10 | low | `record/RecordScreen.tsx:119` | A tab chosen by click is not known to the router, so a later link to the same record and tab does not switch | S | Change the tab through `navigate`. **Left as it is: suspected only, and a second click on the tab puts it right (VUE_DIVERGENCES 92)** |
| 2.11 | low | `record/products.ts:88` | A new product row has an empty rate while its cell shows 0.00; the save may be refused for a missing rate. As Vue | C/S | Start the rate at 0. **Left as it is: same as Vue** |
| 2.12 | low | `record/RecordLists.tsx` (`ContactLists`, `OrganizationLists`) | Found by the browser tester of `react/review-fixes-3`: when the read of a contact's deals is refused, the Deals tab says "No Deals Found" | C (browser) | An error branch, as 5.6 gave the settings lists. **Fixed in react/review-fixes-4** |

## 3. Records: activities

| # | Sev | Where | What happens | | Fix proposed |
|---|---|---|---|---|---|
| 3.1 | high | `components/RichText.tsx:76` | Comments, notes, the call detail's note and task, and the template pickers are sanitised with the sanitiser's default settings, which are wider than the allow-lists the email and WhatsApp views use (they keep style and form elements, inline styles and remote media). Scripts are removed. The browser script's hostile samples cover emails and WhatsApp only | C (code and library source; not run) | Give this view its own narrow allow-list, decide which image addresses may load, add comment and note samples to the browser script. **Fixed in react/review-fixes-1** |
| 3.2 | medium | `record/WhatsAppBox.tsx:71` | A WhatsApp image, video or document is uploaded private and attached to nothing, so only its sender and Administrator can open it | C | Upload against the record (it then shows under Attachments), or a backend change (owner). **Fixed in react/review-fixes-4** |
| 3.3 | medium | `components/RichTextEditorImpl.tsx:196`, `ActivityTimeline.tsx:440` | The editor drops whatever its schema lacks: editing a comment removes its pictures and turns mentions into text; a template or quoted email with a table loses the table | C (not run) | Pass `keepImages` and `mentions` to the comment's edit box; tables need a decision (a dependency) or a recorded difference. **The comment's edit box fixed in react/review-fixes-2**. **Tables left as they are (owner, 29 Dec 2026)** |
| 3.4 | low/medium | `Attachments.tsx:76`, `TaskArea.tsx:67`, `NoteArea.tsx:42`, `CallsTab.tsx:89` | Keyboard: Enter on a control inside a clickable row also triggers the row (Delete on a note also opens it; Listen also opens Call Details) | C (not run) | Act only when the key is on the row itself. **Fixed in react/review-fixes-3** |
| 3.5 | low | `FilesUploader.tsx:90` | The camera can stay on when the dialog is left before the permission prompt is answered | C | Stop the tracks after the await if the mode changed. **Fixed in react/review-fixes-3** |
| 3.6 | low | `CommentBox.tsx:174`, `EmailComposer.tsx:361` | Send is enabled during an upload: the message goes without the file, which can then attach to the next one | C | Disable Send while uploading. **Fixed in react/review-fixes-3** |
| 3.7 | low | `WhatsAppBox.tsx:65` | Text typed during a WhatsApp upload is neither sent nor kept | C | Disable the box while sending. **Fixed in react/review-fixes-3** |
| 3.8 | low | `CallsTab.tsx:147` | Listen with a slow or refused answer shows "Hide Recording" and nothing else | C | The modal's fallback text. **Fixed in react/review-fixes-3** |
| 3.9 | low | `AttachmentItem.tsx:57` | The text preview shows the body of a 403 or 404 as the file's content | C | Check `response.ok`. **Fixed in react/review-fixes-3** |
| 3.10 | low | `ActivityTimeline.tsx:272`, `:169`, `:389` | Duplicate React keys in folded changes (as Vue); duplicate element ids for a comment | C | Add the index; one id. **Left as it is: nothing a user can see, and the keys are Vue's** |
| 3.11 | low | `EmailComposer.tsx:156`, `CommentBox.tsx:73` | Reopening the box and sending again while the first send is in flight sends twice. As Vue | C | Clear or disable on send. **Fixed in react/review-fixes-3** |
| 3.12 | low | `EmailComposer.tsx:298` | A picture pasted into an email is a private file; an outside recipient gets a broken image. As Vue; backend side | C | Owner / backend. **Left as it is: same as Vue, and it needs the backend** |
| 3.13 | low | `WhatsAppArea.tsx:200` | A WhatsApp attachment at any web address is drawn at once; the Attachments tab previews only the app's own files | C | Decide one rule. **Left as it is: same as Vue in the conversation, and the backend stores only what a provider or a CRM user sent** |
| 3.14 | medium | `record/EmailComposer.tsx` (template and signature into the editor) | Found by the browser tester of `react/review-fixes-1`, 27 Dec: content put into an editor (a picked email template, and by the same path a signature) is sanitised with the sanitiser's default settings, so an image at another address in a template is loaded when the template is picked. The read-only views use the narrow allow-list since `react/review-fixes-1`; the editors do not. Other default-settings uses to look at: `ui/input.tsx`, `notifications.ts`, `ErrorPage.tsx`. Not tried: a hostile note, task or comment opened in its editor | C (browser) | Run what enters an editor through the same allow-list. **Fixed in react/review-fixes-2** |
| 3.15 | low | `components/RichTextEditorImpl.tsx` | Found by the browser tester of `react/review-fixes-2`: once a template is picked, or any text is put in from outside, the email box's grey hint is still drawn over it | C (browser) | Show the hint only while the editor is empty. **Fixed in react/review-fixes-3** |

## 4. Lists

| # | Sev | Where | What happens | | Fix proposed |
|---|---|---|---|---|---|
| 4.1 | medium | `list/ListView.tsx:112`, `useListView.ts:135` | Unsaved column changes on a public view follow the user to the next view: they are shown there and Save Changes writes them into it; on the standard list only a reload clears them | C | Scope the pending columns to the view, as the kanban state is. **Fixed in react/review-fixes-2** |
| 4.2 | medium | `list/ColumnMenu.tsx:56`, `useColumnResize.ts:63` | Two quick column changes: the second is built from the columns before the first, so the first is undone | C | Keep the last change as the local columns until the list answers. **Fixed in react/review-fixes-2** |
| 4.3 | medium/low | `list/ColumnMenu.tsx:39` | Columns → Reset Changes after switching views can write the previous view's columns into this one | C | Key the menu by view. **Fixed in react/review-fixes-2** |
| 4.4 | low | `list/ViewBreadcrumbs.tsx:151` | Duplicating a never-changed standard Kanban may make a board with the list's columns. As Vue | S | Send `column_field`. **Left as it is: same as Vue, and suspected only** |
| 4.5 | low | `list/ViewBreadcrumbs.tsx:194` | Create / Duplicate / Save view can be submitted twice | C | Loading state on the button. **Fixed in react/review-fixes-3** |
| 4.6 | low | `list/QuickFilters.tsx:56` | Typing in two text quick filters within 500 ms drops the first filter | C | Read current filters through a ref. **Fixed in react/review-fixes-3** |
| 4.7 | low | `list/cellValues.ts:92` | Clicking a cell whose text is "Yes" or "No" filters on a boolean; Vue sends the text | C | Send the raw value. **Left as it is: rare with the shipped fields, none of which holds the text Yes or No (VUE_DIVERGENCES 92)** |
| 4.8 | low | `list/DeleteDialogs.tsx:48` | A failed linked-documents read looks like "nothing is linked" (the backend still refuses the delete) | C | Show the error, keep Delete disabled. **Fixed in react/review-fixes-3** |
| 4.9 | low | `list/ListView.tsx:227` | Other lists stay stale after Convert to Deal or a delete with linked items | C | Invalidate all lists. **Fixed in react/review-fixes-2** |
| 4.10 | low | `ListView.tsx:142`, `useViewSettings.ts:188` | Requests not needed: the plain list before the landing redirect; both view queries after each change; `get_data` twice after the first change | C | —. **Left as it is: costs a request or two and changes nothing on the screen** |
| 4.11 | low | `list/Cell.tsx:67` | Each cell rebuilds the users map | S | Memoise. **Left as it is: suspected only, and not felt with the users there are** |
| 4.12 | low | `list/Cell.tsx:237` | HTML entities show raw in a rich-text column | C | Decode after stripping. **Left as it is: display only, and no default column is rich text** |
| 4.13 | low | — | Tests cover pure functions only; 4.1 to 4.6 sit in untested stateful code | C | —. **Left as it is: as 1.8; the browser script now has a step for each finding fixed here** |

Crosses a boundary: a board's columns and card order go in a GET query string and can grow
long; linked documents are keyed by name only; "Assigned To is set / not set" likely answers
every row or none (same in `backend/`).

## 5. Settings

| # | Sev | Where | What happens | | Fix proposed |
|---|---|---|---|---|---|
| 5.1 | medium | `EmailTemplates.tsx:504`, `EmailAccounts.tsx:296` | A save that renames and then fails cannot be retried: the form keeps using the old name, which no longer exists | C | Keep the current name in state; or patch first and rename last, as rules and SLA do. **Fixed in react/review-fixes-2** |
| 5.2 | low/medium | `AddExistingUserModal.tsx:38` | When one of several addresses is refused, the others are already added but the Users list is not refreshed | C | Invalidate on error too. **Fixed in react/review-fixes-3** |
| 5.3 | low | `EmailSettings.tsx:125` | Remove on a send-from row is offered to everyone; the backend ignores it for non-admins and answers 200, so the page says "updated" and the row returns | C | Offer it to admins only. **Fixed in react/review-fixes-3** |
| 5.4 | low | `Hierarchy.tsx:159` | A removal that fails part-way leaves the tree stale; the second choice stays clickable meanwhile. As Vue | C | Reload in `finally`; disable both. **Fixed in react/review-fixes-3** |
| 5.5 | low | `Users.tsx:93` | Removing a user does not refresh the hierarchy | C | Invalidate it. **Fixed in react/review-fixes-3** |
| 5.6 | low | Email Accounts, Email Templates, Hierarchy, Users, Invite | A failed read is drawn as "nothing here" | C | An error branch, as Assignment Rules has. **Fixed in react/review-fixes-3** |
| 5.7 | low | `Profile.tsx:39`, `Preferences.tsx:34`, `EmailSettings.tsx:47` | Cmd/Ctrl+S or Enter twice sends the save twice | C | Return early while pending. **Fixed in react/review-fixes-3** |
| 5.8 | low | `Profile.tsx:64` | A name typed while a photo uploads is lost | C | Read latest changes, or disable the box. **Fixed in react/review-fixes-3** |
| 5.9 | low | `router.tsx:257`, `settingsNav.ts:114` | `/settings/lead-syncing` and `/settings/whatsapp` open by address for every role; the first asks for a column the resource lacks | C/S | Drop the routes or guard them. **Fixed in react/review-fixes-4**: WhatsApp for managers and administrators; Lead Syncing's route commented out |
| 5.10 | low | `InviteUser.tsx:160` | A pending invitation's delete can be pressed twice | C | Track pending names. **Fixed in react/review-fixes-3** |
| 5.11 | low | VUE_DIVERGENCES 64 | The entry still says a Sales Manager opening a rule sees the backend's sentence; the code no longer opens it (entry 75) | C | Correct the entry. **Fixed in react/review-fixes-3** |
| 5.12 | low | `emailAccounts.ts:86` | "Create Lead from Incoming Emails" is a box nothing stores. As Vue | C | Record it or hide it. **Left as it is: same as Vue** |

Found right, checked hardest: who is offered what against the backend's rules on every
settings page; secrets are never answered, open empty, and are left out of a save unless
typed.

## 6. Other pages, dates, shared pieces

| # | Sev | Where | What happens | | Fix proposed |
|---|---|---|---|---|---|
| 6.1 | medium | `telephony/callPanelState.ts:152`, `:237` | Call panel: when the note saves and the task is refused, no Save or Update button is left until the user edits something; text typed during the save is not offered for Update | C (test) | Offer Update while a piece with content has no name; clear `dirty` only if what was saved is what is there. **Fixed in react/review-fixes-2** |
| 6.2 | low | `lib/dates.ts:143`, `:164`, `:131` | A date-shaped string with month 00 or above 12 throws during render; `Deal 12` or `5` is read as a date. Needs a hand-made value (a stored filter or the address), never a backend Date | C (test) | Validate the day; strict ISO in the fallback. **Fixed in react/review-fixes-3** |
| 6.3 | low | `pages/Notes.tsx:98`, `onboarding/OnboardingPanel.tsx:223` | A note card and an onboarding step cannot be opened from the keyboard. As Vue | C | Make them buttons. **Fixed in react/review-fixes-3** |
| 6.4 | low | `components/ui/datePickers.tsx:438`, `lib/dates.ts:143` | A date-and-time box holding a date-only value shows one time in its text and another in its calendar when the user's and system's zones differ | C (test) | Only Date fields use the unshifted reading. **Fixed in react/review-fixes-3** |
| 6.5 | low | `components/ui/datePickers.tsx:103` | Escape in a picker's text box saves what was typed | S | Discard on Escape. **Fixed in react/review-fixes-3** |
| 6.6 | low | `lib/dates.ts:300` | `10.5` is read as 10:00 and `12345` as 01:23:45 | C (test) | Tighten the pattern. **Fixed in react/review-fixes-3** |
| 6.7 | low | `pages/Dashboard.tsx:80` | Custom Range dismissed without a range leaves no way back to the presets | C | Put back "Last 30 Days", as Vue's empty branch. **Fixed in react/review-fixes-3** |

Found right, checked hardest: the date arithmetic. Wall clock to instant and back was run
for every quarter hour of 2024 to 2026 in 19 zones (half-hour and two-hour changes, both
hemispheres) with no wrong result; all six Date Formats and both Time Formats format and
parse; a Date never shifts. A backend question went to the owner in conversation.

## Not covered

No browser; no component rendering (the unit tests have no DOM); Vue and frappe-ui were
read, not run; each report's own "did not read" list is in the session's notes, the main
gaps being frappe-ui's uploader and editor, most Vue list components, and the chart
drawing code.
