# What the React app still lacks: the gap list (Unit 9)

Written in `react/gaps-1` (21 Dec 2026) for the owner to put in order (PLAN.md, Unit 9). Every
entry was checked by reading the Vue code it names and searching `frontend-react/src` for its
counterpart; nothing here was tried in a browser. **Sizes are estimates of the work, not
promises**: S is a few lines to a couple of hours, M a component or dialog with its tests
(about a day), L a milestone of its own, XL a unit.

## The answer first

Besides the large features already known (PLAN section 5), React lacks **31 things**:
**23 S, 6 M and 2 L** (the Geolocation field, and a dark theme, which sits in the large table).
It was 34 when the list was written; R8, R17 and R18 were built in `react/dates-1`. The known large ones are **3 XL** (data import, the layout editors, translations)
and **2 L** (the rule condition builder, and Twilio's phone, which is decided not now); the
form-script runner is decided not to be built. Gaps already recorded in `VUE_DIVERGENCES.md`
are gathered, with sizes, under "Already recorded"; four of the 31 are recorded there too (L1 in
29 and 34, P1 in 37, R22 in 41, 43 and 45, the dark theme in 61) and are kept in this list
because they matter.

The ones that matter most, in the order a user meets them:

1. **Create New on every Link field** (M). A user filling a form cannot create the Source,
   Industry, Territory and other linked records in place; only Address, Organization, Contact,
   Lost Reason and Product offer it today.
2. **Dates and times** (two Ms): built in `react/dates-1`. Dates follow the system's Date Format
   and Time Format and the user's Time Zone (R17, R18).
3. **Data import** (XL). Only the history list exists, and its banner wrongly says the upload is
   not served (S, a quick fix on its own).
4. **Rows and kanban cards as links, and the list's scroll position** (M). A middle-click does not
   open a record in a new tab, and coming back from a record starts the list at the top.
5. **The rarer field types in forms and the side panel** (Attach, Table MultiSelect,
   Password, Rating, HTML and others). None is on the stock layouts, so this matters only once an
   administrator adds such a field to a layout.
6. **"Open Lead" / "Open Deal" in the task and note dialogs** (S). Vue's shipped scripts add it;
   from the Tasks and Notes pages it is the way to the record a task belongs to.
7. **The page title** (M). Every tab reads the same; Vue titles each list, view and record.

What is not a gap: nothing Vue changed since 24 Aug 2026 is missing from React except the data
import's three new rules (below), sign-in has no gap, and the Settings pages have none beyond
what is recorded and the dark theme.

## Large, already known (PLAN section 5), and one new

| Feature | React today | What Vue does | Backend | Size | Needs the owner before it is built |
|---|---|---|---|---|---|
| **Data import**: upload, map, run, retry | `/data-import` lists past imports; "Choose a CSV" is disabled and a banner says the upload is not served, which is out of date (`pages/DataImport.tsx:42-66`); the type select offers Lead, Deal, Contact, Organization by their internal names | Mounts the framework's `DataImport` screen (Frappe `ui/src/components/DataImport`, v15.126.0, about 1,950 lines: upload, template download, column mapping, preview, start, logs, retry) on `/data-import`, `/data-import/doctype/:doctype` and `/data-import/:importName` (`router.js:137-152`) for Leads, Deals, Contacts, Tasks, Organizations and Call Logs (`pages/DataImport.vue:20-49`). Since 9 Nov 2026: Import in a list's More Options for a System Manager or Administrator only, CSV only (Google Sheets hidden), live refresh on `data_import_refresh` (VUE_DIVERGENCES 29) | Served: `data-imports/` with `upload/`, `template/`, `<name>/start/`, `<name>/logs/`, `<name>/preview/` (PORT_MAP 417-427); `backend_v2` sends `data_import_refresh` (`core/data_import/services.py:160`) | XL | Only the order. The record type is System Manager or Administrator only (PORT_MAP 417), so the page and the menu entry go to them alone |
| **Layout editors** (side panel, quick entry, Data tab, grid columns, the dashboard's Edit) | Nothing; no Edit button anywhere a manager sees one in Vue | `FieldLayoutEditor.vue`, `SidePanelLayoutEditor.vue`, `Modals/SidePanelModal.vue`, `QuickEntryModal.vue`, `DataFieldsModal.vue`, `Controls/GridFieldsEditorModal.vue`, `GridRowFieldsModal.vue`, `Dashboard/AddChartModal.vue` (about 1,800 lines, with drag and drop) | Served: `POST /api/v1/fields-layouts/save/`, `POST /api/v1/user-settings/`, `GET /api/v1/dashboard/charts/<name>/`, `dashboards/` | XL | Only the order. Drag and drop is done with the browser's own, as the kanban's is (no new dependency) |
| **Translations** | All text is literal English; Preferences stores the language and changes no text (VUE_DIVERGENCES 61) | `translation.js`: `__()` over the boot's `translated_messages`; a language change reloads the app | **Served empty**: `boot/` answers `translated_messages: {}` and `GET /api/v1/translations/` answers `{}` (`configuration/views.py:112-118`, `:206`). Vue on this backend is English too | XL | Whether translations are wanted at all, and where the catalogues come from: `backend_v2` has none, so it is backend work first (rule 17) |
| **Rule condition builder** (assignment rules, SLA policies) | Conditions shown as stored, read-only, with "Conditions are edited in the Vue app for now"; no New on either list (VUE_DIVERGENCES 64) | `ConditionsFilter/*` (about 520 lines), used by `AssignmentRulesSection.vue` and `SlaAssignmentConditions.vue` | Served: both rule engines and the rule records | L | Only the order |
| **Twilio's phone in the browser** | Not built; Exotel's call panel is | `Telephony/TwilioCallUI.vue` (524 lines) and the "Make Call" medium dialog | Served: `POST /api/v1/telephony/twilio/access-token/` | L | Decided not now (14 Dec 2026, rule 23). Needs the Twilio voice SDK, a new dependency, and a real account to test |
| **A runner for stored form scripts** | None, on purpose | `data/script.js` loads `CRM Form Script` records and runs them | Served (`form-scripts/`) | — | Decided not to be built (rule 22). The scripts the CRM ships are built in as code: products and probability (done), "Open Lead / Open Deal" (a gap, below) |
| **Dark theme** (new) | No dark styles; Preferences has no Appearance section (VUE_DIVERGENCES 61) | `ThemeSwitcher.vue` (Light, Dark, System), `stores/theme.js` (kept in the browser as `theme`), `App.vue:31-34` | None needed | L | Whether it is wanted: dark colours for every surface and a browser pass of every screen |

## The gaps, by area

Each entry: what a user is missing; Vue; React; backend; size; what blocks it.

### Lists

**L1. Rows and kanban cards are not links; no list keeps its scroll position.** A middle-click or
Ctrl-click on a row or card does not open the record in a new tab, and coming back from a record
starts the list at the top.
Vue: `ListViews/LeadsListView.vue:7`, `DealsListView.vue:7`, `ContactsListView.vue:7`,
`OrganizationsListView.vue:6` (`getRowRoute`); `Kanban/KanbanView.vue:82-92` (`getRoute`);
`ListViews/ListRows.vue:73-95` (`scrollPosition<doctype>` in the browser).
React: `list/ListTable.tsx:174` and `KanbanBoard.tsx` (`onCardClick`) open on a click.
Backend: none needed. Size: M. Blocks: nothing. Recorded as a gap in VUE_DIVERGENCES 29 (leads)
and 34 (the rest).

**L2. Shift-click does not select a range of rows, and a selected row is not shaded.** Vue's list
(frappe-ui's ListView) selects every row between the last ticked one and a shift-clicked
checkbox, and shades a selected or last-clicked row.
Vue: frappe-ui 1.0.0-rc.2 `experimental/ListView/ListRow.vue:208-236` (range), `:6`, `:159`
(shading). React: `list/ListTable.tsx:88` toggles one row; no `shiftKey` anywhere in `src/list`.
Backend: none needed. Size: S. Blocks: nothing.

**L3. "Name" in the filter's field list is not marked as the document ID** (Leads, Deals): Vue
adds an ID-card icon with "Document ID, not the full name".
Vue: `components/Filter.vue:222-244`. React: `list/FilterEditor.tsx` lists "Name" plain.
Backend: none needed. Size: S.

**L4. "@me" is not offered when filtering on a user field** (Lead Owner, Deal Owner, a task's
Assigned To), in the filter and the quick filters. A saved view with "= @me" means "mine" for
whoever opens it.
Vue: `Controls/Link.vue:149-154`, used by `Filter.vue:446` and `QuickFilterField.vue:18-24`.
React: `record/LinkCombobox.tsx` offers search results only. Backend: served
(`core/filters.py` reads `@me` as the requesting user); a stored view that holds `@me` already
works in React, the value is shown as typed text. Size: S.

**L5. A Rating field's filter value is a text box, not stars.** Vue: `Filter.vue:453-458`.
React: `list/filterGrammar.ts:131` (`valueControl`) has no Rating branch. A Duration filter
differs only rarely: Vue offers Like, Not like, In, Not in and Is on a Duration
(`Filter.vue:360-369`, default `like`, `:482-492`), which are text boxes in both apps
(`:428`); Vue's duration input shows only for a filter that arrives with `equals` (a cell click
or a stored view), where React shows a text box. Backend: none needed. Size: S.

**L6. An empty sort has no "Empty" popover.** With no sort set, Vue's Sort opens its popover
reading "Empty - Choose a field to sort by" above Add Sort; React's Sort opens the field picker
directly. Vue: `components/SortBy.vue:119-125`. React: `list/SortControl.tsx:54-67`. Backend:
none needed. Size: S. Found by the Unit 9 review.

The date controls in filters are listed under R17 (built in `react/dates-1`).

### Records and fields

**R1. Create New on every Link field.** Vue offers "Create New" on every Link field but User, in
the create dialogs, the Data tab, Convert to Deal and grid cells; it opens "New <type>" with the
target's Quick Entry layout and sets the new record on the field.
Vue: `FieldLayout/Field.vue:492-501`, `composables/document.js:28-41`,
`Modals/CreateDocumentModal.vue`, `GlobalModals.vue:2-8`. React: `record/FieldLayoutForm.tsx:64`
passes Create New only where a screen supplies it (Address, Organization, Contact, Lost Reason,
Product); the generic dialog exists (`record/quickModals.ts` `createDocumentModal`) but is not
wired to other Links. Backend: served per target. Who may create each target is in
PERMISSIONS.md R9: Lead Source, a Sales Manager or administrator; Salutation, Gender, Country,
Language, Currency, a System Manager or Administrator; the rest, every CRM role. When built,
Create New is offered by that rule. Size: M. Merged from three surveys.

**R2. "Open Lead" / "Open Deal" in the task and note dialogs.** When a task or note belongs to a
lead or deal, Vue's dialog header has a button that closes it and opens that record; from the
Tasks and Notes pages it is the way there.
Vue: `doctypes/crm_task/form.js:1-25`, `doctypes/fcrm_note/form.js:1-25`, scripts shipped in the
repository and run for every task and note (`data/script.js:11`, `Modals/DoctypeModal.vue:17-21`).
React: nothing in `record/activityModals.tsx`. Backend: none needed (the record carries
`reference_doctype`, `reference_docname`). Size: S. Rule 22 says what the shipped scripts do is
built in as code; these are the only shipped scripts besides the two already built (checked:
`frontend/src/doctypes/` holds only these two, `frontend/src/data/` only the loader).

**R3. Form fields show no placeholder.** Vue's empty input reads its label ("First Name"), an
empty Select or Link "Salutation".
Vue: `Field.vue:528`, `:572-580`. React: `record/FieldLayoutForm.tsx` sets none; an empty
Select shows "—" (`FieldInput.tsx`). Applies to the create dialogs, the Data tab, Convert to Deal.
Backend: none needed. Size: S.

**R4. Forms ignore `read_only_depends_on`, `mandatory_depends_on`, a hidden field and an empty
read-only field.** The side panel follows all four; the forms follow only `depends_on` and `reqd`.
Vue: `Field.vue:12-18`, `:503-560`. React: `FieldLayoutForm.tsx:51-53`, `DataTab.tsx:89-100`,
`CreateModal.tsx:153-166`; the side panel's rule is `recordState.ts:132-160`
(`parsePanelField`), which the forms could reuse. Backend: none needed. Size: S.

**R5. Forms flatten a layout's tabs and ignore collapsible sections and column labels.** Vue
draws a tab bar when a layout has more than one tab, a collapsible section with its chevron, and a
column's label. The stock layouts have one unlabelled tab, so this shows only after an
administrator adds tabs or collapsible sections.
Vue: `FieldLayout/FieldLayout.vue:9-24`, `Section.vue:3-30`, `Column.vue:3-8`. React:
`DataTab.tsx:90`, `CreateModal.tsx:154`, `ConvertToDealModal.tsx`, `AddressModal.tsx` flatten the
tabs; `FieldLayoutForm.tsx` draws plain sections. Backend: none needed. Size: M.

**R6. Form fields show no description** under the control. Vue: `Field.vue:44,62,75,191-216`.
React: nothing reads `description`. Backend: none needed. Size: S.

**R7. A Check in a form has its label above it**; Vue puts the box first with its label beside it,
and a click on the label ticks the box. Vue: `Field.vue:2-9`, `:69-91`. React:
`FieldLayoutForm.tsx:48-53`. Backend: none needed. Size: S.

**R8 to R16. Field types React draws as a plain text box.** `record/FieldInput.tsx:171`
(`default:`) draws every type it has no case for as a single-line text box, in the forms and the
side panel. None of these is on the stock Quick Entry or side-panel layouts (checked against
`backend_v2/configuration/data/default_rows.json` and `doctype_meta.json`), so each shows only on
a field an administrator adds to a layout (the lead's and contact's image and the organization's
logo are on the records' headers, which React has). VUE_DIVERGENCES 41 records the side panel's
part; the forms are not recorded.

| # | Type | Vue | Size | Note |
|---|---|---|---|---|
| R8 | Time | frappe-ui `TimePicker` (`Field.vue:161-168`, `SidePanelLayout.vue:197-206`) | S | Built in `react/dates-1` |
| R9 | Password | masked, with Show/Hide (`Controls/Password.vue`) | S | React shows the value in clear |
| R10 | Rating | stars from `options`, half steps (`RatingInput.vue`); list cells too (VUE_DIVERGENCES 34) | S | |
| R11 | Attach, Attach Image | "Attach file…", the uploader, the file with Remove (`Controls/AttachControl.vue`); after a save the replaced file is deleted (`data/document.js:302`, `:57`, `composables/useAttachments.js`) | M | Upload and delete are served (`<resource>/upload/`, `<resource>/<name>/delete-attachment/`) |
| R12 | HTML | the field's template with the record's values, sanitised (`Controls/HtmlControl.vue`) | S | |
| R13 | Table MultiSelect | chips searched through a Link, with Create New (`Controls/TableMultiselectInput.vue`) | M | |
| R14 | Autocomplete, Dynamic Link | a combobox of the options; a Link whose target is another field's value (`Field.vue:93-115`, `:153-160`) | S | |
| R15 | Geolocation | a map with drawing and "locate me" (`Controls/GeolocationControl.vue`, 420 lines) | L | Vue uses `leaflet` and two plugins: a new dependency, the owner's decision (rule 25) |
| R16 | Button | a button with the field's label (`Controls/ButtonControl.vue`) | S | With no form scripts a click has nothing to run; drawing it is all that is left |

**R17. Dates and times ignore the system's Date Format and Time Format.** Built in
`react/dates-1` (VUE_DIVERGENCES 77); what follows is how it was. Settings → Defaults
sets them; Vue shows every Date, Datetime and Time field by them (`dd-mm-yyyy`, 12- or 24-hour),
in forms, the side panel, grids and the call panel's task due date. React uses the browser's own
date inputs, which show the browser's locale format, in fields and in the list filters (Vue uses
frappe-ui's date pickers there).
Vue: `utils/index.js:73-97` (`getFormat`), `Field.vue:163,171,179`, `SidePanelLayout.vue:205-229`,
`Controls/Grid.vue:207-223`, `Telephony/TaskPanel.vue:72`. React: `record/FieldInput.tsx:76-100`,
`list/FilterEditor.tsx`, `list/QuickFilters.tsx`; `date_format` and `time_format` are read only by
the Defaults page. Backend: served (`boot/` `sysdefaults`). Size: M. Blocks: either a date
control that formats by the boot values, or the owner accepts the browser's format as a recorded
difference.

**R18. Dates and times are shown in the browser's time zone, not the user's.** Built in
`react/dates-1` (VUE_DIVERGENCES 77); what follows is how it was. Vue converts every
date to the user's zone from Preferences → Time Zone ("Change timezone of the application"),
falling back to the system's: `App.vue:50-51` sets frappe-ui's `systemTimezone` and
`localTimezone` from the boot, and `formatDate` and `prettyDate` go through `dayjsLocal`
(frappe-ui 1.0.0-rc.2 `src/utils/dayjs.ts:34-42`). React formats with the browser's zone
(`lib/format.ts`) and reads neither zone (`useShellData.ts:20` declares it, nothing uses it), so
the Time Zone preference changes nothing on screen. The two apps agree only while the user's
zone is the browser's. Backend: served (`boot/` answers `timezone.system` and `timezone.user`;
datetimes come as UTC). Size: M. Settled in this milestone by reading frappe-ui's source.

**R19. The side panel's read-only field has no tooltip.** Vue shows "This field is read only and
cannot be edited." Vue: `SidePanelLayout.vue:98-102`. React: `record/SidePanel.tsx` draws the
value bare. Backend: served (the text comes in the side panel's answer,
`configuration/fields_layout.py:193`). Size: S.

**R20. A long side-panel section does not scroll inside itself.** Vue caps every section but the
last at 300 px with a faded edge. Vue: `SidePanelLayout.vue:29-31`, `:736-739`. React:
`SidePanel.tsx` has no cap. Backend: none needed. Size: S.

**R21. A record that does not load shows Lead's wording everywhere.** Vue's deal says "Document
Not Found" / "Error Occurred" / "An Error Occurred" (capitalised); a contact or organization that
does not load shows an empty page under the toast (its `errorTitle` is never set). React shows
Lead's "Document not found" / "Error occurred" on all four (`record/recordState.ts:26-31`), which
is the better behaviour; only the record of the difference is missing. Vue: `Deal.vue:441-449`,
`Contact.vue:221`, `Organization.vue:231`. Backend: none needed. Size: S (a VUE_DIVERGENCES
line, or Deal's capitals on deals).

**R22. The lead's side panel cannot be resized** (`Resizer`, `Lead.vue:59`), as already recorded
for the deal, contact and organization (VUE_DIVERGENCES 43, 45; 41 corrected in this milestone).
React: `RecordScreen.tsx:422` fixed width. Size: S, for all four records together.

### Activities

**A1. The comment button's shortcut label differs.** Vue shows `Comment (⌘⏎)` on a Mac and
`Comment (Ctrl+⏎)` elsewhere; React's comment box reads "Comment (Ctrl+Enter)" everywhere, a Mac
included (React's email composer follows the platform as Vue does). Both keys work in both. Vue: `CommentBox.vue:71`. React: `record/CommentBox.tsx:175`.
Size: S.

Everything else missing here is already recorded (VUE_DIVERGENCES 49, 51, 53, 55; table below).

### Settings

**S1. The password field's Show/Hide tooltip differs.** Vue's tooltip reads "Show Password" or
"Hide Password" followed by the Ctrl+I key; React's title reads "Show password" or "Hide
password", lower case, with no key. The shortcut itself works. Vue:
`Controls/Password.vue:13-24`. React: `components/ui/input.tsx:78`. Size: S.

No other gap: Assignment Rules and SLA Policies differ only as VUE_DIVERGENCES 64 and 75 record;
Email accounts (add and edit), the Sales Hierarchy (drag, remove with its three choices),
Users, Telephony, Brand, Defaults and the rest match. The dark theme is in the table above.

### Shell and pages

**P1. The page title is never set.** Vue titles the tab after the list ("Leads - List" or the
saved view's label, with the view's emoji as the tab icon), the record, the dashboard and "Data
Import". Vue: `ViewControls.vue:414`, `Lead.vue:405`, `Deal.vue:550`, `Contact.vue:273`,
`Organization.vue:287`, `Dashboard.vue:309`, `DataImport.vue:52`. React: no `document.title`
anywhere. Backend: none needed. Size: M. Recorded as a gap in VUE_DIVERGENCES 37.

**P2. "Login to Frappe Cloud" in the user menu would do nothing.** React builds the entry under
Vue's condition (`components/layout/shell.ts:250-251`) and `UserMenu.tsx` has no action for it.
It is never shown here: `boot/` always answers `is_fc_site: false`
(`configuration/views.py:211`). Vue: `UserDropdown.vue`, `composables/frappecloud.js:17`.
Backend: served (`GET /api/v1/desk/site-info/`). Size: S: either leave the entry out, as the
sign-up and trial banners are, and record it, or build the dialog.

**P3. The data import page says the upload is not served.** It shows a "Uploading an import
file" banner naming `upload_file`, a disabled "Choose a CSV" titled "Needs upload_file", and, when
the list is refused (anyone but a System Manager or Administrator), "This backend does not serve
the Data Import doctype". The upload is served (`api/routes.ts:596-600`, used by the Attachments
tab), and the refusal is a permission one. React: `pages/DataImport.tsx:42-66`, `:80-83`.
Backend: served. Size: S. The page's comment was corrected in this milestone; what it shows was
not changed (no behaviour change in a documents milestone).

### Sign-in

No gap. The sign-in, forgot-password, update-password and invitation pages, the redirect after
sign-in and the "Open CRM" wording match (VUE_DIVERGENCES 12 to 14 record the deliberate
differences).

## Already recorded in VUE_DIVERGENCES as gaps

These are not repeated above. Sizes are this milestone's estimates.

| Entry | What a user is missing | Size | Blocks |
|---|---|---|---|
| 5 | Dragging kanban cards on a touch screen | M | A library would do it: a new dependency, the owner's |
| 27 | Timespan in date filters | S | `backend_v2` has no `timespan` operator (STATUS "Needs your decision" 1) |
| 29, 34 | The status colour dot in Create Lead's and Create Deal's Status (and Convert to Deal's, 41) | S | |
| 34 | A task's description column as rendered rich text | S | |
| 41, 43, 45 | The view crumb in a record's breadcrumb (a record opened from a saved view) | S | |
| 41, 43 | The unsaved-changes warning on a lead or deal; scrolling the timeline to its newest entry | S | |
| 41, 49 | The editors' emoji picker and fuller toolbar (headings, links, tables, video) | M | The emoji list needs a package or data of its own (rule 25) |
| 41 | The comment box's draft kept in the browser across a reload | S | The owner's: keeping user-written text in the browser past sign-out |
| 45 | An upload's percentage (the camera turns into a spinner instead) | S | |
| 49 | An attachment without an extension opens in a new tab, not the dialog | S | |
| 53 | The activity feed's "added" / "removed" attachment entries | — | Neither backend sends `attachment_log` entries |
| 53 | An image's size, alignment and caption in the editors | M | |
| 55 | Sending a WhatsApp template | — | No templates are served (STATUS "Needs your decision" 3) |
| 51, 55 | Telemetry (Vue's `capture` events) | — | Whether telemetry is wanted at all; nothing in React sends any |

## Backend addresses only Vue calls

Every dotted address and `/api/` URL in `frontend/src` (96 dotted addresses) and every record
type a Vue resource names was searched in `frontend-react/src` (surveyor C; the absent ones
re-checked in this milestone). These are the ones React never calls.

| Address | What for (Vue) | `backend_v2` | Covered by |
|---|---|---|---|
| `crm.api.delete_attachment` | deletes the file an Attach field held, after the save (`composables/useAttachments.js:37`) | served: `<resource>/<name>/delete-attachment/` | R11 (in the route table, `api/routes.ts:572`, never called) |
| `crm.api.dashboard.get_chart` | the dashboard's Edit → add a chart (`Dashboard/AddChartModal.vue:128`) | served: `dashboard/charts/<name>/` | Layout editors (XL); VUE_DIVERGENCES 58 |
| `CRM Dashboard` through `frappe.client.set_value` | the dashboard's Edit → Save (`pages/Dashboard.vue:290-295`) | served: `dashboards/` | Layout editors |
| `…crm_fields_layout.save_fields_layout` | the side panel, quick entry and Data tab editors | served: `fields-layouts/save/` | Layout editors |
| `frappe.model.utils.user_settings.save` | Edit Grid Fields (`stores/meta.js:143`) | served: `user-settings/` | Layout editors; VUE_DIVERGENCES 47 |
| `crm.integrations.api.set_default_calling_medium` | the Make Call medium dialog's "set as default" (`Telephony/CallUI.vue:104`) | served: `telephony/default-medium/` | Twilio (decided not now); VUE_DIVERGENCES 67 |
| `crm.integrations.twilio.api.generate_access_token` | Twilio's phone | served | Twilio (decided not now) |
| `…frappecloud_billing.current_site_info` | "Login to Frappe Cloud" | served: `desk/site-info/` | P2 |
| `frappe.utils.telemetry.pulse.client.boot_config` | whether to send the admin to the persona wizard (`router.js:20`) | served | Persona survey, left out |
| `frappe.client.get_single_value` | the persona check (`router.js:13`); ERPNext settings before a product's Create New (`composables/document.js:22`) | served for a settings record; ERPNext's not (PE-83) | Persona left out; ERPNext not built |
| `…erpnext_crm_settings.get_product_sync_status`, `ERPNext CRM Settings` | the ERPNext settings page | not served (PE-83) | ERPNext not built (PLAN section 6) |
| `Lead Sync Source`, `Failed Lead Sync Log` (and Facebook page and form pickers) | Lead Syncing list, form and failure logs | served: `lead-sync-sources/`, `failed-lead-sync-logs/` | Hidden in both apps by the owner (16 Oct 2026); about L if wanted |
| `CRM Form Script` | loading stored form scripts (`data/script.js:39`) | served: `form-scripts/` | Decided not to be built (rule 22) |
| `…data_import.download_template`, `form_start_import`, `get_import_logs`, `get_preview_from_template` | called by the framework's DataImport screen, not by `frontend/src` | served (PORT_MAP 424-427) | Data import (XL) |

## What Vue changed since 24 Aug 2026

`git diff 0847a76 origin/main -- frontend/src`: 192 files, +2,132 / −1,654, in 23 commits
(surveyor D read every file's diff; the table is not repeated here). About 7,800 of the changed
lines are one library upgrade, frappe-ui 1.0.0-rc.2 (`070511f`): renamed props and slots, icon
names, colour and radius tokens, and shims for saved form scripts; it changes nothing a user can
do. The rest are fixes React already has: the "Open CRM" name, the catch-all invalid page, Unlink
clearing the Link field (`f9737f5`, checked here), the dialog titles, "Missed Call" only for an
unanswered incoming call, the cookie expiry, the custom date range shown on the dashboard.
**The one finding**: Vue's `0aee64d` (9 Nov 2026) added three data import rules (System Managers
only, CSV only, live refresh) that no record named; they are now in VUE_DIVERGENCES 29 and the
data import row above.

## Left out on purpose

- **The separate mobile layout** (`Mobile*.vue` pages, `MobileLayout.vue`): one responsive layout
  instead (PLAN section 5 and 6, VUE_DIVERGENCES 17). Checked that no phone page has an action the
  desktop one lacks: `MobileLead`, `MobileDeal` (surveyor B), `MobileContact`, `MobileOrganization`
  (this milestone; their Delete is a plain confirmation where the desktop's, which React follows,
  goes through the linked-documents dialog).
- **The persona survey** (`PersonaForm.vue`, `Questionnaire.vue`): PLAN section 5.
- **Twilio's phone in the browser**: owner, 14 Dec 2026 (rule 23).
- **Stored form scripts**: owner, 14 Dec 2026 (rule 22); the shipped ones are built in (R2 is the
  one left).
- **Lead Syncing and ERPNext**: hidden from Settings in Vue too (owner, 16 Oct 2026); ERPNext is
  not served (PE-83).
- **The web form builder** (Settings → Forms): commented out in Vue as well (`Settings.vue:210-218`,
  KNOWN_ISSUES 14).

## Reported by a survey and found not to be a gap, or corrected

- **The status colour in the create dialogs** (surveyor B, "recorded for Convert to Deal only"):
  VUE_DIVERGENCES 29 and 34 record it for Create Lead and Create Deal as well. In the "Already
  recorded" table, not a new entry.
- **The replaced file left in Attachments** (surveyor C, "any record field that holds a file, a
  lead's or contact's image"): Vue deletes the old file only when the field is changed through
  its form controls (`data/document.js:302`, `triggerOnChange`). The lead's header image goes
  through `updateField` (`Lead.vue:68`, `:484`), the contact's and organization's through their
  own pages (`Contact.vue:286`, `Organization.vue:300`); none of the three deletes the old file.
  So it belongs to the Attach control (R11), which React does not have yet.
- **Translations "served by the boot"** (surveyor C): the boot answers an empty
  `translated_messages`, so Vue on `backend_v2` is English too. The XL row says what that means.
- **`link_filters` on Link fields** (surveyor B, not settled): `backend_v2` sends no
  `link_filters` in any layout or meta (`configuration/data/*.json`, no code outside tests), so
  Vue sends none either. No difference.
- **The Address's State as a picker** (surveyor C): needs `state_options`, which `backend_v2`'s
  boot always answers empty. No difference.
- **"Error updating field"** (surveyor B, not settled): Vue's fallback when a refused header-image
  or SLA save carries no message; React's is "An error occurred while updating the document". Only
  the fallback wording differs; not an entry.

## Records corrected in this milestone

| Record | What it said | What is true (evidence) |
|---|---|---|
| VUE_DIVERGENCES 29 | A new lead does not tick `create_first_lead` | It does since `react/pages-4` (`record/LeadCreateModal.tsx:58`) |
| VUE_DIVERGENCES 29 | Data import: Import offered to System Managers | Adds Vue's three rules of 9 Nov 2026 (`0aee64d`) and that `backend_v2` sends the refresh event |
| VUE_DIVERGENCES 34 | Task and note skip their onboarding step; Address, Salutation, Gender are text boxes; Duration is seconds | All built as Vue's (`activityModals.tsx:53`, `CreateModal.tsx:63`, `api/routes.ts:55-56`, `FieldInput.tsx:109`); Vue has no step for a new deal |
| VUE_DIVERGENCES 34 | (rows-not-links recorded for leads only, in 29) | Adds deals, contacts, organizations and the kanban cards, and the scroll position |
| VUE_DIVERGENCES 41 | (no line for the lead's Resizer) | Adds it, as 43 and 45 have |
| VUE_DIVERGENCES 41 | Duration is a missing side-panel control | Built: the side panel draws with `FieldInput` (`SidePanel.tsx:163`), which has Duration (`FieldInput.tsx:109`) |
| VUE_DIVERGENCES 55 | A WhatsApp message arriving while the tab is open: Unit 7 | Built in `react/realtime-1` (`realtime/useSocket.tsx:74`) |
| VUE_DIVERGENCES 61 | Dates are formatted from the boot values | Only numbers were; dates are too since `react/dates-1` (R17, R18) |
| `frontend-react/src/pages/DataImport.tsx`, `router.tsx` (comments) | `upload_file` is not served (`BACKEND_GAPS.md` §2) | Served; the comments now point to PLAN section 5 and this list. What the page shows is P3 |

`docs/react-spike/BACKEND_GAPS.md` is a spike-era register for the old backend; PLAN section 2
already calls it out of date, so it was not rewritten.

## Not settled

- **What the date and time controls should look like** (R17): settled in `react/dates-1`. They
  are the app's own, with frappe-ui's calendar and typing.
- **Whether Vue's dates on `backend_v2` are right** (R18): answered in `react/dates-1` by reading
  frappe-ui's source, not by running Vue. Its `dayjsLocal` reads a string's wall clock as the
  system's zone, so `backend_v2`'s UTC strings come out right only while the system's zone is
  UTC. React reads the string as UTC (VUE_DIVERGENCES 77).
- **The library restyle** (`070511f`): whether React's look still matches Vue 1.0's closely
  enough is a visual question for a side-by-side browser check, not a code gap.

## Coverage

Read by the four surveyors and this milestone (`frontend/src`, at `origin/main`):

- **Lists**: every list page, `ViewControls`, `Filter`, `SortBy`, `GroupBy`, `ColumnSettings`,
  `QuickFilterField`, `ListBulkActions`, the delete-linked dialogs, every `ListViews/*` and
  `Kanban/*` file, the list-opened modals, `Controls/Link.vue`; frappe-ui's ListView
  (`ListRow.vue`) in this milestone.
- **Records and fields**: `Lead`, `Deal`, `Contact`, `Organization` pages, `MobileLead`,
  `MobileDeal`, `MobileContact`, `MobileOrganization` (the last two for phone-only actions),
  `SidePanelLayout`, `FieldLayout/*`, every `Controls/*` (the rarer ones by labels and use sites),
  `CreateDocumentModal`, `ConvertToDealModal`, `LostReasonModal`, `OrganizationModal` (in full,
  this milestone: no gap beyond the recorded Edit Fields Layout), `ContactModal`, `DoctypeModal`,
  the shipped scripts (`doctypes/*`, `data/script.js`, `data/document.js`).
- **Activities**: every `Activities/*` file, `CommunicationArea`, `EmailEditor`, `CommentBox`,
  `FilesUploader/*`, the WhatsApp and template modals.
- **Settings**: every page by a string sweep, and read further: General, Dashboard, Users, Invite
  User, Email Templates, Telephony, Profile; in this milestone `EmailAdd.vue`, `EmailEdit.vue`,
  `emailConfig.js`, `Hierarchy/*` with `useDragDrop.js` and `useRemoveNode.js`, and
  `AssignmentRules/*` and `Sla/*` by a string sweep with every miss read (all are the condition
  builder, recorded in 64, or a local error path that cannot be reached).
- **Shell, pages, sign-in**: `App.vue`, `main.js`, `router.js`, `socket.js`, `translation.js`,
  `AppSidebar`, `UserDropdown`, `Notifications`, `Dashboard`, `DataImport`, `Welcome`, the error
  pages, every auth page, the telephony components.
- **Stores and composables** (this milestone): `stores/users.js`, `views.js`, `statuses.js`,
  `organizations.js` (their reads all have React counterparts: `list/userInfo.ts`,
  `useViews.ts`, `useLookups.ts`, `statusColor.ts`), `useActiveTabManager.js` (the tab in the
  address and the last tab kept, as `RecordScreen.tsx:113-136` does), `whatsapp.js`,
  `useUnsavedChangesWarning.ts` (used by the lead, deal and the two rule pages; the record part is
  recorded in 41 and 43, the rule pages' in 64), `useContactFields.ts` (VUE_DIVERGENCES 44);
  surveyor C read the rest of `composables/` and `stores/`.
- **The framework's screens**: the DataImport components of Frappe v15.126.0's `ui/` (the tag
  `frontend.yml` checks out) were read in this milestone for the data import row.

- **A fresh review**: a reviewer independently read about 28 Vue files (`Activities`,
  `ActivityHeader`, `EmailArea`, `TaskArea`, `CallArea`, `KanbanView`, `Users`, `UserDropdown`,
  `App`, `ViewControls`, `Dashboard`, `Grid` and others) and searched every translatable string of
  `frontend/src` in React; it found one missed gap (L6) and no false entry among 24 checked.

**Not read**: `ERPNextSettings.vue` and the Lead Syncing form in detail (not built, hidden);
`PersonaForm.vue` (left out); the layout editors and `ConditionsFilter/*` beyond their entry
points and size (they are the XL and L rows); `utils/expressions.js`, `scriptHelpers.js`,
`scriptToast.js` (form scripts, rule 22); `utils/spriteIcon.js`, `view.js`, `numberFormat.js`,
`model.js`, `renderFieldLayoutDialog.js` (helpers whose screens were compared instead); the
framework's `Onboarding` and `HelpModal` beyond their titles.
