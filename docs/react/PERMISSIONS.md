# Unit 8: who may do what, control by control

Written in `react/permissions-1` (19 Dec 2026). The inventory Unit 8's later milestones
build from, and where its decisions are kept. No screen changed in this milestone.

## The policy (the owner's, settled)

1. A control the user's **role** can never use is hidden.
2. On a **single open record**, a control the record's permissions route says this user
   cannot use is hidden, or disabled where Vue shows it and its absence would confuse.
3. **Everywhere else** (bulk menus over many records, rules the client cannot know
   beforehand) the control stays and the backend's refusal is shown clearly.

Where this hides something Vue shows, the milestone that builds it records the difference in
`docs/react-spike/VUE_DIVERGENCES.md`.

## How this was established

- **Read in code:** `backend_v2`'s object rules (`has_object_rule`, `list_rule`) and the
  services behind each action; the Vue component behind each control; the React file.
- **Tried:** against the running `backend_v2` (http://127.0.0.1:8001) on 19 Dec 2026, through
  the API, with records made for the purpose (`ZZ perm …`, all removed afterwards). Every
  sentence quoted below as tried is the backend's answer word for word.
- The four users: **A** Administrator; **G** grace@example.com, Sales Manager; **O**
  ada@example.com, Sales User, on a record she owns; **X** alan@example.com, Sales User, on
  ada's record. The sales hierarchy is off in the dev database (`enable_sales_hierarchy`
  false), so a Sales Manager sees every lead and deal.
- In the tables: "ok" means allowed; "(t)" tried, "(c)" read in code.

## The permissions route

`GET /api/v1/<resource>/<name>/permissions/` (`backend_v2/core/views.py`, `permissions`)
is served on every collection resource. For a record the caller may read it answers
`{"message": {"permissions": {read, write, delete, create, share, print, email}}}`, each key
the resource's object rule for that action; for a record the caller may not read, the
record route's own 403 ("No permission for CRM Lead …") or 404. The React route table
(`src/api/routes.ts`) allows it on Lead, Deal, Contact, Organization, Task and Call Log;
another resource is one line there when a milestone needs it.

What it says, per resource (tried for the first six, as A / G / O / X):

| Resource | Answer |
|---|---|
| Lead, Deal | all true for A, G, O; 403 for X. The rule does not tell read, write and delete apart (`sales/permissions.py`): whoever can open a lead or deal may change and delete it |
| Contact | all true for A and O (the creator); `delete` false for G and X. Delete is the creator's, a System Manager's or Administrator's (`contacts/views.py`) |
| Organization, Task, Note, Call Log | all true for every CRM role (PE-29, PE-55) |
| File (c) | the uploader, or write on the record it is attached to; a public file is readable by anyone |
| Email Template (c) | `read` true for every CRM role; the rest only for a System Manager or Administrator |
| View Settings (c) | read: own, ownerless or public views; write and delete: own view, a public view for a Sales Manager, everything for a System Manager or Administrator |
| Assignment Rule (c) | everything for a System Manager or Administrator; 403 for anyone else |
| User (c) | read for everyone; write on one's own row; delete only for a System Manager or Administrator, never a built-in user |

**So on leads and deals, rule 2 hides nothing today**: anyone who can open one may do
everything on it, and the route says so. Wiring a lead's or deal's controls to the route
costs nothing visible and follows the policy; it changes what a user sees only if the rule
becomes finer.

## The shared pieces (built here, in `frontend-react/src/permissions/`)

- `useRecordPermissions(doctype, name, { enabled })` reads the route under
  `keys.permissions(doctype, name)`; `readPermissions` turns the query into `can(action)`.
  **Loading is "not yet known"**: `can` answers false until the answer arrives, and false
  if the read fails; `state` says which, and `refused` whether a failure was the route's 403
  or 404. The record screen's Delete reads `can('delete')`
  (`useRecord`), so it appears only once allowed. The record's **write controls** follow the
  owner's decision of 20 Dec 2026 ("enabled while loading"): `recordEditable` draws them as
  allowed while the answer is awaited and takes them away only if it says no: a read the route
  refuses (403) or a record it does not find (404) is a no; a read that fails otherwise (the
  network, a 5xx) says nothing about the user and is treated like an answer still awaited
  (`refused`, permissions-6). Delete and the call panel's Deal / Lead button still need a known
  `true`.
- `rolesOf(user)` and `useRoles()`: Vue's `isAdmin()` (main role System Manager,
  Administrator included) and `isManager()` (Sales Manager or admin), `isSalesUser`,
  `hasCrmRole`, and `holds(role)` from the directory's role list for the rules that ask for
  one role by name. Administrator passes every `holds`, as in the backend. The two Vue checks
  stay in `components/layout/shell.ts`.
- `refusalMessage(error, fallback?)` and `showRefusal(error, fallback?)`: the backend's
  first sentence word for word, as plain text (tags dropped, so "This action is only allowed
  for <strong>System Manager</strong>" reads as text); else the caller's fallback, as Vue's
  `error.messages?.[0] || __('…')`; else "Not permitted" for a 403 and "Something went wrong"
  otherwise. `refusalMessages` gives every sentence (a message that is not a string is
  skipped); `isPermissionRefusal` tells a 403 from a 417. Only well-formed tags are dropped, so
  an address in angle brackets is kept, and numeric entities are read (permissions-6). Where
  this differs from Vue's words: VUE_DIVERGENCES 76.
- **What the screens do today:** almost every control already toasts the backend's sentence
  through `errorMessage` (`src/api/client.ts`), which is right whenever the backend sends one
  (every refusal tried here did). It differs from `refusalMessage` in two cases only: with no
  body it shows axios's "Request failed with status code …" instead of the fallback, and it
  keeps markup. Tests pin both behaviours. Later milestones switch the controls they touch to
  `showRefusal`.

## permissions-2: lists

| # | Control (React · Vue) | Vue | backend_v2: A · G · O · X | Case: what React does |
|---|---|---|---|---|
| L1 | Bulk **Edit** (`list/BulkActions.tsx` · `ListBulkActions.vue:171`) | every user, every list but Call Logs | ok · ok · ok · X's selection can only hold what X lists; on ada's lead (t): 200 with the name in the failed list | 3: keep. **Built (permissions-2):** "Bulk Operation Failed" naming the records not updated, as before; a refused call's sentence through `showRefusal` |
| L2 | Bulk **Delete** (`list/DeleteDialogs.tsx` · `:178`) | every user | leads, deals: whoever lists them may delete them (t). Contacts: X on ada's contact (t) 200 `{"failed":[{"message":"No permission to delete Contact ZZ perm Cg"}]}`; G the same on a contact she did not create (c). Organizations, tasks, notes, call logs: every CRM role (t, X deleted ada's) | 3: keep. **Built (permissions-2):** "Bulk Operation Failed" with each sentence as plain text, inline or queued; a refused call (and the one-row delete) through `showRefusal`. A linked record may refuse with a 417 "Cannot delete or cancel because …" (t). Browser: Sales Manager on two contacts Administrator made |
| L3 | Bulk **Assign To** (`BulkActions.tsx` · `:185`) | every user, on Leads and Deals | needs write on every record, and is all or nothing: one refused record refuses the call (t: X, 403 "No permission for CRM Lead …") | 3: keep. **Built (permissions-2):** `showRefusal` |
| L4 | Bulk **Clear Assignment** (`BulkActions.tsx` · `:189`) | as L3 | as L3, input `names` (t: X, 403 "No permission for CRM Lead …") | 3: keep. **Built (permissions-2):** `showRefusal`. Browser: the Sales User on a lead taken out of reach after selecting it, 403 "No permission for CRM Lead …" shown word for word |
| L5 | Bulk **Convert to Deal** (`BulkActions.tsx` · `:196`) | every user, Leads | write on each lead; X, 403 "Not allowed to convert Lead to Deal" (t) | 3: keep. **Built (permissions-2):** one toast per lead, the refused ones through `refusalMessage` (`convertOutcomes`) |
| L6 | **Create** on each list (`pages/*.tsx`, `record/CreateModal.tsx`, `LeadCreateModal.tsx` · `pages/Leads.vue:13` and the six others) | every user | every create is allowed to every CRM role (t: O created a lead, deal, contact, organization, task, note, call log) | none: nothing to hide. No change (checked: React offers Create on every list, as Vue) |
| L7 | **Kanban drag** of a card (`list/ListView.tsx:245` · `Kanban/KanbanView.vue:9,79`) | every user | a `PATCH` of the record: allowed for whoever lists it (leads, deals), every CRM role (tasks). A deal dropped on Lost: 417 "Please specify a reason for losing the deal." (VUE_DIVERGENCES 38) | 3: keep. **Built (permissions-2):** `showRefusal(error, 'Could not move the card')`; the card goes back. Browser: all three users, Lost refused with the 417's sentence |
| L8 | **Kanban Settings**, column order and colour on a **public** view (`list/KanbanSettings.tsx`, `useViewSettings.ts` · `ViewControls.vue:38,182`; Save only `!view.public || isManager()`, `:54,151`) | every user may change them for the visit; Save Changes only for a manager on a public view | saving a public view: Sales Manager, System Manager, Administrator; X or O: 403 "Not permitted" (t for Make Public, c for update-view) | 1: a Sales User can never save a public view; keep the visit-only change as Vue (it is not a save) or hide the settings for a Sales User on a public view. **Decided: as Vue** (permissions-2). React matches: Kanban Settings for every user; Save Changes only `!view.public || isManager()` (`ViewControls.tsx`). No change |
| L9 | **Make Public / Make Private** (`list/viewMenu.ts` · `ViewControls.vue:1164`) | `isManager()`: System Manager or Sales Manager | Administrator, or a holder of Sales Manager (`configuration/view_settings.py`, `set_public`). A System Manager made through the CRM's role routes holds Sales Manager too and may (t, 404 on a missing view, i.e. past the role check); one holding System Manager alone is refused, 403 "Not permitted" (t) | 1: **Built (permissions-2):** offered to `isAdministrator || holds('Sales Manager')` (`canMakeViewPublic`), VUE_DIVERGENCES 68; a refusal through `showRefusal`. Browser: offered to Administrator and the Sales Manager, not to the Sales User nor to an account holding System Manager alone |
| L10 | Saved view **Edit, Pin, Delete** (`viewMenu.ts` · `ViewControls.vue:1149`) | own view, or any view for a manager | own view; a public view for a Sales Manager; everything for System Manager and Administrator (c) | 1 as Vue. No change (checked). A refused write through `showRefusal` |
| L11 | **Export** (`list/ExportDialog.tsx` · `ViewControls.vue:220`) | every user, off kanban | every CRM role; the file holds only the rows the user may list (t: X, 200) | none. No change (checked); a failed export through `showRefusal(error, 'Export failed')` |
| L12 | **Customize Quick Filters** (`ViewControls.tsx` · `ViewControls.vue:229`) | `isManager()` | who may save them is a backend question put to the owner with this milestone (c, `configuration/quick_filters.py`) | 1 as Vue (managers). No change (checked); a refused save through `showRefusal` |
| L13 | **Delete** on a note's card (`pages/Notes.tsx:90` · `pages/Notes.vue:44`) | every user | every CRM role, any note (PE-55; t) | none. No change (checked); a refusal through `showRefusal` |
| L14 | Found in permissions-2: **Like** a row, kanban **Reload Columns**, a task card's **Delete** on the Tasks board, the one-row delete dialog's **Delete / Unlink** linked documents (`ListView.tsx`, `kanbanCards.tsx`, `DeleteDialogs.tsx` · `ListView.vue`, `KanbanView.vue`, `Tasks.vue`, `DeleteLinkedDocModal.vue`) | every user | like: any record the user lists; tasks: every CRM role (PE-55); the rest follow the record (c) | 3: keep. **Built (permissions-2):** each refusal through `showRefusal`. Not tried in a browser |

## permissions-3: records

| # | Control (React · Vue) | Vue | backend_v2: A · G · O · X | Case: what React does |
|---|---|---|---|---|
| R1 | **Delete** a lead or deal (`record/RecordScreen.tsx` `RecordProfile` · `Lead.vue:163`, `Deal.vue:116`) | `permissions.delete` | ok · ok · ok · X cannot open it (403). Route: all true for A, G, O | 2: from `can('delete')`, as now. Hides nothing today. A linked record may still refuse (417), shown by the dialog. **Confirmed (permissions-3):** unchanged |
| R2 | **Delete** a contact (`RecordProfiles.tsx` `ContactProfile` · `Contact.vue:98`) | `permissions.delete` | ok · 403 "No permission for Contact …" (t) · ok (t, her own) · 403 (t) | 2: hidden where the route says `delete` false. **Confirmed (permissions-3):** unchanged. Browser: a contact Administrator made offers Delete to Administrator only; the Sales User's own contact offers it to her |
| R3 | **Delete** an organization (`RecordProfiles.tsx` `OrganizationProfile` · `Organization.vue:89`) | `permissions.delete` | every CRM role (t: X deleted ada's) | 2: route true for all. **Confirmed (permissions-3):** unchanged |
| R4 | **Data tab Save**, products grid **Add Row, Delete, Edit Row** (`record/DataTab.tsx`, `Grid.tsx` · `DataFields.vue:12`, `Grid.vue:414,447,452`) | every user who can open the record | a `PATCH` of the lead or deal: ok · ok · ok (t) · X cannot open it | 2: **Built (permissions-3):** from `can('write')` (`recordAccess.ts`): without it the form's fields and the grid's cells, checkboxes and dragging are read-only, Save and Add Row disabled, Edit Row opens the row read-only. The side panel's fields (and their Create New and Edit; the Open arrow stays) likewise. Changes nothing visible today (VUE_DIVERGENCES 69). Browser: write false answered in the browser on a deal with a product row, then the real answer |
| R5 | Grid **Edit Fields Layout**, side-panel section edit (`DataFields.vue:16`, `GridRowModal.vue:15`, `SidePanelLayout.vue:595`) | `isManager()` | — | not built in React (layout editors, PLAN §5). Nothing to do. **Confirmed (permissions-3)** |
| R6 | A deal's contacts: **+**, **Remove**, **Set as Primary Contact** (`record/ContactsSection.tsx` · `Deal.vue:146-165,657,665`) | every user who can open the deal | write on the deal: ok for A, G, O (t); X 403 "Not allowed to add contact to Deal", "Not allowed to remove contact from Deal", "Not allowed to set primary contact for Deal" (t), though X cannot open the deal | 2: **Built (permissions-3):** + and the row's menu not drawn without `can('write')`; View Contact stays. A refusal through `showRefusal`. Browser: with write false and true |
| R7 | **Create New** in the Lost Reason dialog (`record/StatusChange.tsx` · `LostReasonModal.vue:22,96`) | every user | every CRM role (t: O created a lost reason) | none. **Confirmed (permissions-3):** no change |
| R8 | **Create New** in a link field: Organization on a deal's side panel, Address on a contact's and an organization's (`record/SidePanel.tsx`, `LinkCombobox.tsx` · `Controls/Link.vue:50`) | every user | organizations and addresses: create for every CRM role (c, `contacts/views.py`) | none. **Confirmed (permissions-3):** no change; hidden with the rest of the side panel when the route refuses write |
| R9 | **Create New** for a lead's **Source** (`Link.vue:50` through `FieldLayout/Field.vue:492`) | every user: Vue's `Field.vue` gives every Link field but User a Create New opening the target's quick-entry form, in the create modals, Convert to Deal and the Data tab | managers only: O, 403 "Not permitted to create CRM Lead Source" (t; PE-49) | **Not built (permissions-3).** React draws no Create New on Source: its `FieldLayoutForm` offers Create New only where a screen passes one (Address), so the generic Create New on link fields is missing. That is a gap for Unit 9's list, not a Unit 8 change, and not a deliberate divergence. Nothing for Unit 8 to hide until it is built; when it is, Source follows the role (managers), as below. Create rules (c, `backend_v2`): Organization, Address, Contact, Lost Reason, Product (the targets React offers Create New for today), every CRM role; Lead Source, Sales Manager or admin; Salutation, Gender, Country, Language, Currency, System Manager or Administrator |
| R10 | **Create New** for a product in the grid (`Grid.tsx` · `Link.vue:50`) | every user | every CRM role (t: O created a product) | none. **Confirmed (permissions-3):** no change; not offered when the grid is read-only (R4) |
| R11 | **SLA status** dropdown on a deal (`record/SlaSection.tsx` · `SLASection.vue:24`) | every user who can open the deal | a `PATCH` of the deal, as R4 | 2: **Built (permissions-3):** disabled without `can('write')`; the header's status dropdown likewise. Not tried in a browser (no SLA in the dev data); the header status is |
| R12 | **Convert to Deal** on a lead (`RecordScreen.tsx`, `ConvertToDealModal.tsx` · `Lead.vue:34`) | every user who can open the lead | write on the lead: A, G, O ok (c); X 403 "Not allowed to convert Lead to Deal" (t) | 2: **Built (permissions-3):** not drawn without `can('write')`. A refusal keeps Vue's form, inside the dialog ("Error converting to deal: …") |
| R13 | **Create Lead** (Leads list, call log detail) (`LeadCreateModal.tsx`, `CallLogDetailModal.tsx` · `LeadModal.vue:9`, `CallLogDetailModal.vue:167`) | every user | every CRM role may create a lead (t). A lead created with no owner is not readable by the Sales User who made it (t: O, 403 on her own ownerless lead; G reads hers), and a deal likewise (c): the rule reads the owner field and assignments, not the creator. Vue's and React's forms always send an owner | none. **Confirmed (permissions-3):** no change |
| R14 | **Assign To** on a record (`record/AssignTo.tsx` · `Lead.vue:19`) | every user who can open it | write on the record, as R4; X 403 "No permission for CRM Lead …" (t) | 2: **Built (permissions-3):** without `can('write')` the assignees are still shown but open nothing, and the "Assign To" button is not drawn (`assignToView`). A refusal through `showRefusal`. Browser: with write false |
| R15 | Found in permissions-3: a refused **save** of a field, the status, the owner, the SLA status or a lead's image (`useRecord.ts`, `recordState.ts` `saveErrorToasts` · `data/document.js`) | every user who can open the record | a `PATCH` of the record; X 403 "No permission for CRM Lead …" (t, browser) | 3 where the record is taken out of reach while open: **Built (permissions-3):** a 403 is one toast, the backend's sentence as plain text, else "An error occurred while updating the document"; a 417 (mandatory fields and others) keeps useDocument's toasts. Browser: the Sales User's status change on her lead taken out of her reach |
| R16 | Found in permissions-3: a **contact's email and phone rows** (`record/ContactRows.tsx` · `Contact.vue`) | every user | write on the contact: every CRM role (c) | none today; they do not follow `can('write')` yet. To bring under R4 if the contact rule becomes finer |
| R17 | Settled in permissions-3: does a refused bulk **Edit / Assign To / Clear Assignment** close its dialog? (`list/BulkActions.tsx` · `ListBulkActions.vue:146-157`, `EditValueModal.vue:110-131`, `AssignmentModal.vue:136-179`) | Clear Assignment and Edit close only on success; Assign To closes as soon as it sends | — | **Built (permissions-3):** React's bulk Assign To now closes on a refusal after the toast, the selection kept; Edit and Clear Assignment already stay open as Vue's. Browser: the Sales User on a lead taken out of reach after selecting it |

## permissions-4: activities

| # | Control (React · Vue) | Vue | backend_v2: A · G · O · X | Case: what React does |
|---|---|---|---|---|
| T1 | **Tasks, notes and call logs**: New, edit, Delete on a record's tabs and pages (`record/TaskArea.tsx`, `NoteArea.tsx`, `CallsTab.tsx` · `TaskArea.vue:55`, `NoteArea.vue:12`, `ActivityHeader.vue:31,38,119`) | every user | every CRM role, on any task, note or call log, whoever made it (t: X edited and deleted ada's; PE-55). Any CRM user may also read any task (t) | none: nothing to hide. **Confirmed (permissions-4):** no change; a task's status change and delete on the Tasks tab, a note's delete on the Notes tab, and a note or task linked to a call log from its detail refused through `showRefusal`; the dialogs keep their inline errors |
| T2 | **Send**, **Reply**, **Reply All**, **New Email**, **Comment** (`record/EmailComposer.tsx`, `EmailEntry.tsx`, `CommentBox.tsx` · `EmailEditor.vue:164`, `EmailArea.vue:30,37`, `ActivityHeader.vue:12,19`) | every user who can open the record | needs read on the record: ok for whoever can open it; X 403 "No permission for CRM Lead …" (t) | none: the record's own rule already decides who sees the tab. **Confirmed (permissions-4):** no change. A comment's send, edit and delete, an email's send and its template refused through `showRefusal` / `refusalMessage` with Vue's fallbacks. A send without an outgoing account is a 417 shown in a toast (Unit 4). Browser: the Sales User's comment on her lead taken out of her reach, 403 "No permission for CRM Lead …" shown word for word |
| T3 | Template picker **Create** (`record/EmailTemplatePicker.tsx:76` · `EmailTemplateSelectorModal.vue:19`) | every user | System Manager or Administrator only; O and G, 403 "Not permitted to create Email Template" (t); a System Manager, 200 (t) | 1: **Built (permissions-4):** Create and Create New offered only to `canManageEmailTemplates` (`isAdmin`), VUE_DIVERGENCES 70; the picker itself opens for everyone. Browser: Create offered to Administrator, not to the Sales Manager or the Sales User |
| T4 | **Upload Attachment** (`RecordScreen.tsx` · `ActivityHeader.vue:45,140`) | every user who can open the record | write on the record (c, `core/mixins/upload.py`: 403 "Not permitted to write CRM Lead"); for leads and deals, whoever can open it | 2: **Built (permissions-3, moved from permissions-4):** the Attachments tab's button, the New menu's entry and the side panel's Attach a File not drawn without `can('write')`; a lead's image change likewise. An upload's own refusal stays in the uploader, per file. **Confirmed (permissions-4):** the Attachments tab's button and the New menu's entry follow `editable` (offered while the answer is awaited, decision 9); `uploadErrorMessage` now reads the sentence through `refusalMessage`. **Built (permissions-6):** the email composer's and the comment box's paperclips are not drawn without `editable`, and a picture pasted or dropped into either is not taken; the text of the email or comment is unaffected (`EmailComposer.tsx`, `CommentBox.tsx`) |
| T5 | Attachment **Make Public / Private**, **Delete** (`record/Attachments.tsx`, `AttachmentItem.tsx` · `AttachmentArea.vue:39,134`) | every user who can open the record | the uploader, or write on the record: G ok (t, made ada's public); X 403 "No permission for File …" and, through the record, "You don't have permission to delete this attachment" (t) | 3: keep (one file of many; the file route is not read per row). **Built (permissions-4):** a refusal through `showRefusal`; the confirmation stays open. Browser: the Sales User deleting a file Administrator uploaded to her lead, the lead then taken out of her reach: 403 "No permission for File …" word for word. Administrator and the Sales Manager may change every file on a lead (nothing to refuse) |
| T6 | **WhatsApp tab**: New Message, Send, Reply, react (`record/WhatsAppTab.tsx`, `WhatsAppArea.tsx` · `ActivityHeader.vue:56,145`, `WhatsAppBox.vue`) | every user who can open the record, when WhatsApp is on | a CRM role and read on the record (X, 403 "Not permitted to access reference document CRM Lead …", t). WhatsApp is off here (`whatsapp/enabled/` false, t) | none: follows the record. **Confirmed (permissions-4):** no change; a send, template or reaction refused through `showRefusal` with Vue's fallbacks. Not tried in a browser (WhatsApp off). **Since `react/review-fixes-4`** a file is uploaded against the record, which needs write on it, so the + menu is left out without it |
| T7 | **Send Template** (`WhatsAppTab.tsx` · `ActivityHeader.vue:51`) | always, with the tab | nothing to list: no templates route (Needs your decision 3) | waits on that decision; no Unit 8 change. **Confirmed (permissions-4)** |
| T8 | Call panel **Deal / Lead** button (`telephony/CallPanel.tsx` · `ExotelCallUI.vue`) | whenever the number matches | opening the named record follows that record's rule (X, 403 on ada's lead); the lookup itself is a backend question already with the owner (STATUS, `realtime-2`) | 2 on the named record. **Built (permissions-4), as recommended:** the named lead's or deal's permissions route is asked and the button drawn once it answers `read` (`callRecordLink`); not drawn while unknown, on a 403 or a 404. VUE_DIVERGENCES 71. Browser: shown for a lead of the user's; not shown for another user's lead (the Sales User, 403) or a lead name that does not exist (Administrator, the Sales Manager, 404) |
| T9 | Call panel **save a note or task** (`CallPanel.tsx:136,147`) | always | write on the call log: every CRM role (PE-55) | none. **Confirmed (permissions-4):** no change; a refused save through `showRefusal` |
| T10 | **Edit Call Log** on narrow screens (`CallLogDetailModal.tsx`) | hidden on narrow screens (layout, not permission) | — | not a permission; left to Unit 9 |
| T11 | Live `whatsapp_message` events (`src/realtime/`) | — | sent to every signed-in socket; the screen keeps only the open record's | no control. React already filters by the open record. **Confirmed (permissions-4)** |
| T12 | Found in permissions-4: a comment's **Edit** and **Delete** on the timeline (`record/ActivityTimeline.tsx` · `Activities/CommentArea.vue`) | to the comment's author only | write on the record the comment hangs off (c, `activities/permissions.py` `CommentRules`) | 1 as Vue: offered to the author. **Confirmed (permissions-4):** no change; a refusal through `showRefusal` with Vue's "Failed to update comment" / "Failed to delete comment" as fallbacks |
| T13 | Found in permissions-4: a record's **Like** (`record/LikeButton.tsx`) | every user who can open the record | follows the record (c) | 3: keep. **Built (permissions-4):** a refusal through `showRefusal(error, 'Could not update')` |

## permissions-5: settings and the shell

| # | Control (React · Vue) | Vue | backend_v2 | Case: what React does |
|---|---|---|---|---|
| S1 | **Which settings pages** each role sees (`pages/settings/settingsNav.ts` · `Settings.vue:135-235`) | by `isManager()` / `isAdmin()` per group and item | each page's own rules, below | 1: already as Vue since Unit 6 (the note from `lists-5` that a Sales User sees every section is out of date). **Confirmed (permissions-5):** every page a role is shown was read against its routes; the controls a role can never use are S3-S6, now hidden. Browser: a Sales User sent to Profile from Users, Accounts and Assignment Rules |
| S2 | **Settings** in the user menu (`components/layout/UserMenu.tsx` · `UserDropdown.vue:142`) | every user (desktop) | — | none: every user has Profile, Preferences, Templates, Telephony. **Confirmed (permissions-5):** no change |
| S3 | Users: **Remove** (`pages/settings/Users.tsx:173` · `Users.vue:220`) | every row, to a manager | a manager; never oneself: 403 "You cannot remove yourself." (t, G); a Sales Manager may not remove a System Manager or Administrator: 403 "Only System Managers can modify other System Managers" (t); a Sales User: 403 "Not permitted" (t, never offered) | 1: **Built (permissions-5):** the row's "..." menu is not drawn on one's own row, nor for a Sales Manager on a System Manager's row (`offersRemove`, the Admin button's condition). Administrator is never listed. A Remove refused by a change the page cannot know shows the sentence through `showRefusal`. VUE_DIVERGENCES 72. Browser: all three users, and a refusal for A and G |
| S4 | Email accounts: **Add Account** and its form (`pages/settings/EmailAccounts.tsx:89` · `EmailAccountList.vue:19`) | `isManager()` sees the page | create: System Manager or Administrator; G, 403 "Not permitted" (t). The list is empty for G (t; PE-27) | 1: **Built (permissions-5):** Add Account (and so its form) only for `canManageEmailAccounts` (`isAdmin`); a Sales Manager keeps the page with Vue's empty state. Edit opens from a listed account only, which she has none of. VUE_DIVERGENCES 73 |
| S5 | Email templates: **New, Edit, Duplicate, Delete, Enabled** (`pages/settings/EmailTemplates.tsx` · `EmailTemplates.vue:19,105,225`) | every user | System Manager or Administrator (t for create, c for the rest) | 1: **Built (permissions-5):** for anyone not `canManageEmailTemplates` the list has no New or row menu, the switches are disabled, and a template opens read-only (fields locked, editor not editable, no Save); the composer's New Template step is not opened for them. VUE_DIVERGENCES 74. **permissions-6:** Name, Subject and HTML content disabled rather than read-only, the editor drawn without its toolbar and told when it turns read-only; the empty state drops "Add one to get started." for them (also Email Accounts for a Sales Manager, S4, and Assignment Rules, S6) |
| S6 | **Assignment Rules**: priority select, Enabled switch, Duplicate, Delete, opening a rule (`pages/settings/AssignmentRules.tsx:174,188,201` · `AssignmentRuleListItem.vue:16,31`, `AssignmentRuleView.vue:65`) | `isManager()` sees the page | the list (`assignment-rules/summary/`) to every CRM role; everything else System Manager or Administrator (G: 403 "Not permitted to create Assignment Rule", t; the rest c; UPSTREAM_BUGS 53) | 1: **Built (permissions-5):** for anyone not `canManageAssignmentRules` (`isAdmin`) the list is read-only: priority as text, switch disabled, no row menu, and a rule does not open. VUE_DIVERGENCES 75 |
| S7 | **SLA policies** (`pages/settings/SlaPolicies.tsx` · `Sla/*`) | `isManager()` | managers may do everything; a Sales User: 403 "Not permitted to create CRM Service Level Agreement" (t), never offered | 1: already by role. **Confirmed (permissions-5):** no change |
| S8 | **Telephony** settings (`pages/settings/Telephony.tsx:109` · `TelephonySettings.vue:141-175`) | Exotel and Twilio sections `isManager()` | a Sales User reading Exotel settings: 403 "No permission for CRM Exotel Settings CRM Exotel Settings" (t); every CRM user may read the agent rows (c) | 1: already by role. **Confirmed (permissions-5):** no change |
| S9 | **Sales Hierarchy** edit (`pages/settings/Hierarchy.tsx:81` · `Hierarchy.vue:285`) | `isAdmin()` | System Manager or Administrator writes a node (c) | 1: already by role. **Confirmed (permissions-5):** no change |
| S10 | Dashboard **Edit / Reset to Default** (`pages/Dashboard.tsx:124,130` · `Dashboard.vue:15,27`) | `isAdmin()` | System Manager or Administrator; G and O: 403 "This action is only allowed for <strong>System Manager</strong>" (t) | 1: already by role (the note from `lists-5` that Reset shows for every user is out of date). **Confirmed (permissions-5):** no change; its refusal now goes through `showRefusal`, which drops the markup |
| S11 | Dashboard **user filter** (`Dashboard.tsx:111` · `Dashboard.vue:86`) | `isAdmin() || isManager()` | a Sales User's figures are their own whatever is sent (c) | 1: already by role. **Confirmed (permissions-5):** no change |
| S12 | Sidebar **Clear Demo Data** (`components/layout/shell.ts:108` · `AppSidebar.vue:122`) | `isManager()` | (c) | 1: already by role. **Confirmed (permissions-5):** no change |
| S13 | A user with **no CRM role** | sent to Not Permitted (`router.js`) | signs in; the users directory answers 403 "You are not permitted to access CRM resources." (t) | already: React's shell sends them to Not Permitted (`shellGate`). **Confirmed (permissions-5):** no change |
| S14 | Two tabs signed in as two users share the tokens (STATUS, after the Unit 7 review) | as Vue (`auth/tokens.js`) | — | not a control. Suspected, not reproduced; left to Unit 8's review (not touched in permissions-5) |

**The permissions-5 walk-through** (read in code, as a Sales Manager and a Sales User, every
settings page and the shell): General, Dashboard settings, Brand and Home Actions write FCRM
Settings, which a Sales Manager may; Users' New (Add Existing User, Invite User) and the role
menu offer a Sales Manager only Sales User, which she may give; Invite User's pending rows may be
deleted by a Sales Manager; Sales Hierarchy's tree is an admin's (S9); SLA (S7) and Telephony's
Exotel and Twilio sections (S8) are a manager's; Profile, Preferences and Change Password write
the user's own row. The sidebar, the user menu, the dashboard (S10, S11), notifications and the
getting-started panel (its Invite your team step is a manager's, as in Vue) offer nothing a role
can never use. No other control was found to hide. Every refusal toast on these screens goes
through `showRefusal`; inline form errors keep their form.

## Users this was tried as, and users it was not

- **Tried:** Administrator, grace (Sales Manager), ada (Sales User, her own records), alan
  (Sales User, on ada's records). Also, for this inventory only, three accounts made through
  `backend_v2`'s shell and removed afterwards: a System Manager holding the three CRM roles
  (as `update_user_role` sets them), an account holding System Manager alone, and an account
  with no CRM role.
- **Not tried:** a Sales Manager or Sales User inside the sales hierarchy (it is off in the
  dev database); a lead or deal reached only through an assignment (alan was assigned once by
  accident of the probe and could then open and delete the lead, as the rule says); any
  provider (WhatsApp is off, no outgoing mail account).
- **Can such users be made through the API, without changing `backend_v2` or its seed?**
  - **A System Manager who is not Administrator:** yes. Administrator invites the address
    with the role System Manager (`POST /api/v1/invitations/invite-by-email/`); the invitee
    accepts (`POST /api/v1/auth/accept-invitation/`) and sets a password from the emailed
    link (`POST /api/v1/auth/update-password/` with the key), which the browser script's mail
    catcher already reads for its `passwords` group. Or an existing account is given the role
    by Administrator (`POST /api/v1/users/<name>/update-role/`), which sets all three CRM
    roles. Removed by Administrator with `DELETE /api/v1/users/<name>/`.
  - **A user with no CRM role:** yes, the same way: invite as Sales User, set the password,
    then `POST /api/v1/users/<name>/remove-crm-roles/` as Administrator. Removed as above.
  - **System Manager alone** (without Sales Manager) cannot be made through the CRM's routes;
    only `backend_v2`'s shell can, as the browser script already does for its throwaway
    accounts (`scripts/verify/people-data.mjs`, DEVIATIONS 6).
  - Simplest for the browser script: its existing `createPeople` (shell) with a password set
    in the same shell call from a value generated in the script's memory, then sign in through
    the API; `removePeople` and the start-of-run sweep already remove `verify-people-…`
    accounts. The invitation route is the API-only alternative and is slower (an email per
    account).

## The "For Unit 8" notes in STATUS.md, and where each went

| STATUS.md line | Note | Rows |
|---|---|---|
| 145-148 | Email Accounts for a Sales Manager, Assignment Rules for a Sales Manager, templates for everyone | S4, S6, S5 |
| 569 | any CRM user may read any task | T1 |
| 584-586 | Remove on Users | S3 |
| 666 | two tabs share the tokens | S14 |
| 719-721 | a deal's contacts, Create New in Lost Reason and Organization, SLA status | R6, R7, R8, R11 |
| 735-736 | a Sales User's deal made with no owner | R13 |
| 738-740 | Delete on an organization and a contact; the Address picker | R3, R2 (no address delete control in Vue or React) |
| 752-753 | Data tab Save, Add Row, Delete, Edit Row; Create New on a product | R4, R10 |
| 772-774 | Send, Reply, Reply All; the template picker's Create | T2, T3 |
| 801-802 | tasks, notes and call logs for every CRM user | T1 |
| 826-827 | Upload Attachment, Make Public / Private, Delete Attachment | T4, T5 |
| 847-848 | the WhatsApp tab; Send Template | T6, T7 |
| 857-858 | call logs of other users' leads in a Sales User's list | T1 |
| 879-880 | Create Lead; Edit Call Log on narrow screens | R13, T10 |
| 896-898 | a lead made with no owner | R13 |
| 996-997 | the same | R13 |
| 1024-1026 | Remove on Users | S3 |
| 1067-1070 | Add Account; New, Edit, Duplicate, Delete and Enabled on templates; telephony agents | S4, S5, S8 |
| 1099-1102 | Assignment Rules for a Sales Manager; SLA | S6, S7 |
| 1139-1142 | WhatsApp and record events on the socket | T11 |
| 1170-1173 | the call panel's Deal / Lead button and its saves | T8, T9 |
| 1235-1244 | bulk menu, public kanban view, kanban dragging, Make Public, Create, note Delete, Make public, More Options and Export, dashboard Reset, Settings link and sections | L1-L13, S1, S2, S10 |

Found besides the notes: L9's System Manager without Sales Manager, L12, R5, R9, R12, R14,
S7-S9, S11-S13.
