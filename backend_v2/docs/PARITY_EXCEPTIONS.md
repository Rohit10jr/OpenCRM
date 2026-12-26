# Parity exceptions — where `backend_v2` answers differently on purpose

The rebuild's rule is **same status, same body** as `backend/`
(`backend_v2/docs/API_CONTRACT.md`). This file is the only place that rule may be broken,
and every break is written here **before** the code that makes it. A difference found in
testing that has no entry here is a bug in `backend_v2`, not an exception.

**Paths are from the repository root.**

## What earns an entry

- **An old-backend defect not worth copying**, such as a request that answers 500. A 500
  is never part of the contract, but replacing it with a proper error is still a change a
  client can see.
- **A decision the old backend deferred** and the owner has now taken.
- **A default that differs between library versions** (a newer DRF, SimpleJWT or Channels
  release than the old backend pins, S17) where matching the old output would mean
  fighting the framework.

Not an entry:

- **A value that legitimately differs between two servers** (generated names, timestamps,
  tokens). The body diff normalises those, and `API_CONTRACT.md` lists them.
- **The new URL, HTTP method and reshaped inputs of a route.** Those change by design
  (REBUILD_PLAN S6, S7) and are recorded in the route map in `PORT_MAP.md`. An entry here
  is for a difference in what comes back — status, body, behaviour — not in how it is
  asked for.

## How an entry is written

**Who does what:**

1. **The building agent proposes.** When it finds something it thinks should answer
   differently from the old backend, it adds an entry under **Register** below, with status
   `proposed`.
2. **It keeps building the parity version** — the old behaviour — in the meantime, never the
   change.
3. **The owner is told**: Codex says so in its report on the brief, and Claude raises it
   with the owner before committing.
4. **Only the owner approves or rejects.** The code changes only once the entry says
   `approved`.

Each entry has this shape:

```
### PE-<n>. <one-line summary>

- **Status:** proposed | approved | rejected — only the owner approves
- **Where:** the method path or doctype, and the `.http` block that shows it
- **Old backend:** what it answers today, with the file and line that decides it
- **backend_v2:** what it will answer instead
- **Why:** the reason, and what a client could notice
- **Recorded by:** unit and date
```

An `approved` entry changes the expectation. The `.http` block that shows the difference
is named, its REST copy in `backend_v2/http/` expects the new answer, and the body
comparison skips that block.

---

## Register

### PE-1. A method a route does not allow answers 405, not 403

- **Status:** approved — owner, 12 Nov 2026 (`specs/FOUNDATION.md` section 6, Q11)
- **Where:** every route; shown by `docs/http/01_auth.http` 1.12 (`GET login`)
- **Old backend:** 403 `PermissionError`, `Method <path> does not accept <VERB>`
  (`backend/frappe_core/method_views.py:46-50`) — wording that belonged to its RPC
  dispatch
- **backend_v2:** 405 with an `Allow` header, in the Frappe error shape; the exact body
  goes into `AS_BUILT.md` when built. An unknown URL is 404, also in the Frappe shape
- **Why:** the old answer described a dispatch `backend_v2` does not have. No client
  sends these requests, and S19 moves towards DRF's shapes anyway
- **Recorded by:** FOUNDATION, 12 Nov 2026

### PE-2. A tree operator on a field that is not a tree: new wording

- **Status:** approved — owner, 12 Nov 2026
- **Where:** every list route; any filter using `descendants of`, `ancestors of` or their
  variants on a field whose target is not a tree. No `.http` block found
- **Old backend:** 400 `ValidationError`, title `Invalid Filter`, message
  `No tree resolver registered for '<DocType or field>'; phase 2 registers these via
  filters.register_tree_resolver()` (`backend/frappe_core/filters.py:_tree_op`)
- **backend_v2:** the same status, `exc_type` and title, with a message that names no
  internals: `'<field>' is not a tree field`
- **Why:** the old text names a registry function and a build phase; `backend_v2` has
  neither (S11). Only the message changes
- **Recorded by:** FOUNDATION, 12 Nov 2026

### PE-3. `frappe.client.get` by `filters` is not served

- **Status:** approved — owner, 13 Nov 2026
- **Where:** `frappe.client.get` called with `filters` instead of `name`;
  `docs/http/13_bulk_and_misc.http` 2.5–2.7
- **Old backend:** the first permitted document matching the filters; 404
  `<DocType> not found` when none matches; 417 `name or filters is required` when neither
  is given (`backend/crm_app/api/client.py:client_get`)
- **backend_v2:** no route. Reading by `name` is each resource's `GET <resource>/<name>/`;
  the three blocks have no REST copy
- **Why:** no caller. All three frontend callers pass `name` (`SlaPolicyView.vue`,
  `SlaPolicyList.vue`, `AssignmentRuleView.vue`), and no seeded form script calls it. A
  route nobody calls is code to read and secure for nothing (S5); it can be added if a
  caller appears
- **Recorded by:** FOUNDATION, 13 Nov 2026

### PE-4. A parent loop in a tree is refused on save, as upstream refuses it

- **Status:** approved — owner, 13 Nov 2026 (revised the same day: refuse the loop, as
  upstream does, instead of repairing the bounds afterwards)
- **Where:** every `TreeDocument` (CRM Sales Hierarchy, CRM Territory): a create or
  update that sets a node's parent to the node itself or to one of its descendants. For
  CRM Territory upstream does not refuse it: its territory is a plain `Document`, with no
  `NestedSet` (PE-37), so it saves the loop; v2 refuses it there too, to keep the bounds
  valid. The
  `descendants of` / `ancestors of` filters and the sales hierarchy's row rule read the
  bounds such a loop would corrupt. No `.http` block found
- **Old backend:** accepts the save. The rebuild then walks from roots only, so nodes in
  a rootless loop are never visited and **keep whatever `lft`/`rgt` they had before** —
  possibly overlapping another subtree's (`backend/crm_app/permissions/tree.py:
  _rebuild_locked`, `depth > len(nodes)` guard). The missing check is finding 95
  (`docs/FINDINGS.md`, branch `docs/finding-tree-loop`; not yet merged to main)
- **backend_v2:** the save is refused with upstream's answer —
  `NestedSetRecursionError` (a `ValidationError`, so 417, title `Message`), message
  **`Item cannot be added to its own descendants`** — when the node is the new parent or
  an ancestor of it (`frappe/utils/nestedset.py:validate_loop`, version-15 `:234-237`,
  called on insert at `:78` and on move at `:114`). The rebuild itself stays the old
  one, so no loop can form and none needs repairing
- **Why:** `lft`/`rgt` decide which rows a user can see (`tree.py:30-40`), so stale,
  overlapping bounds after a malformed reparent are a permission defect. Refusing the
  loop is upstream's own behaviour; repairing bounds after the fact (this entry's first
  version, briefly built in brief 07) would have kept accepting a corrupt hierarchy
- **Recorded by:** FOUNDATION, 13 Nov 2026

### PE-5. Rename also repoints Links stored as plain text

- **Status:** approved — owner, 17 Nov 2026 (proposed 16 Nov 2026)
- **Where:** the rename mixin (`frappe.client.rename_doc` →
  `POST /api/v1/<resource>/<name>/rename/`), on any resource another model names through a
  `TEXT_LINK_FIELDS` column. No `.http` block found
- **Old backend:** repoints Django foreign keys, polymorphic child parents and seven
  hard-coded doctype/name pairs (`backend/frappe_core/rename.py:30-38, 48-80`), but never
  a Link held in a plain text column (`frappe_core/links.py:1-19` says such columns exist;
  rename never calls it). After a rename those columns keep the old name, which now names
  nothing
- **backend_v2:** also rewrites every declared `TEXT_LINK_FIELDS` column that names the
  old name, in the same transaction (`backend_v2/core/rename.py:_repoint_text_links`)
- **Why:** a dangling reference users can see (the old name shown, the link broken). The
  per-model declarations make it a small change. It changes what users see, so only the
  owner approves it. The gap is the port's, not Frappe's: upstream's `rename_doc` repoints
  every Link field, all of them text columns (`git show
  version-15:frappe/model/rename_doc.py`, `:171-172` and `update_link_field_values` `:412`)
- **Recorded by:** SHARED_ACTIONS, 16 Nov 2026

### PE-6. Both queued bulk workers refuse a missing or disabled requester

- **Status:** approved — owner, 17 Nov 2026 (proposed 16 Nov 2026)
- **Where:** the queued halves of bulk update (`core.bulk_update_docs`, 20–500 documents)
  and bulk delete (`core.delete_bulk_docs`, more than ten). No `.http` block found
- **Old backend:** neither worker checks `enabled`: each binds the requesting user and
  re-checks the row rules as that user (`backend/crm_app/bulk_update.py:111-134`,
  `backend/crm_app/tasks.py:321-345`). A user disabled after queuing still has the job run
- **backend_v2:** both workers refuse a requester who is missing or disabled; bulk update
  fails every document; bulk delete refuses the batch as it refuses a missing requester
  and deletes nothing. When the batch names at least one existing document the job raises
  `PermissionError` (`No permission to delete <DocType> <name>`); an empty or
  already-deleted batch returns `"success"`, as for any requester
  (`backend_v2/core/mixins/bulk_delete.py:authorize_bulk_delete`)
  (`backend_v2/core/tasks.py`, `bulk_update_docs` and `delete_bulk_docs`)
- **Why:** a queued job outlives its request; disabling an account should revoke what it
  queued. Other users can see the difference (records not updated or deleted), so only
  the owner approves it. Upstream has the same gap: its worker only sets the user
  (`frappe.set_user`), with no `enabled` check
- **Recorded by:** SHARED_ACTIONS, 16 Nov 2026

### PE-7. `name` cannot be changed through the User resource

- **Status:** approved by the owner (20 Nov 2026); first decided by the supervisor (`temp`
  A-21 D-B, DECISIONS, 18 Nov 2026); built as described
- **Where:** `PATCH /api/v1/users/<name>/` (old `PUT /api/resource/User/<name>`) with a
  `name` in the body. No `.http` block found
- **Old backend:** accepts `name` as a writable field on update (`backend/frappe_platform/
  models.py:131`, an editable primary key; `backend/frappe_core/serializers.py:243-283`)
- **backend_v2:** a sent `name` is ignored on update, as other read-only fields are; the
  record keeps its name
- **Why:** no caller changes a User's name through the resource (the profile screens only
  post back the session user's own document), and Frappe v15 refuses it
  (`frappe/model/document.py:850-859`, `check_if_latest`). Renaming a record is
  `rename_doc`, which `User` does not serve here
- **Recorded by:** ACCOUNTS, 18 Nov 2026

### PE-8. CRM Invitation is created and changed through the resource by System Manager or Administrator

- **Status:** approved by the owner (20 Nov 2026), rewriting the supervisor's first
  decision (`temp` A-24, DECISIONS 27, 18 Nov 2026; set-once `temp` A-50); built with
  this text (`temp` A-48 2b)
- **Where:** `POST /api/v1/invitations/` and `PATCH /api/v1/invitations/<name>/` (old
  `/api/resource/CRM Invitation`). No `.http` block found
- **Old backend:** the manager pair may create and change an invitation through the
  resource, every field writable, and a row created there has no key
  (`backend/crm_app/permissions/platform_docs.py:403-407`)
- **backend_v2:** System Manager or Administrator create and change an invitation
  through the resource. A create checks, in upstream's order, the address (417 "<email>
  is not a valid Email Address", also for a missing, blank or null email, which reads
  " is not a valid Email Address" and no longer DRF's field error; the Codex follow-up,
  `temp` A-90 item 19) and then the role (403 "Cannot invite for this role"
  unless it is Sales User, Sales Manager or System Manager). Upstream's role-profile check
  on an existing user (`validate_existing_user`) is not carried: there is no role
  profile here. `email` and `role` are written on create and then set once: a change
  answers 417 "Value cannot be changed for <strong>Email</strong>" (or Role), upstream's
  text; the same value sent back is accepted. On create the server sets `key` (the same
  generator `invite_by_email` uses), `status` "Pending" and `invited_by` (the caller), and
  the invitation mail goes out; `status`, `invited_by`, `email_sent_at` and `accepted_at`
  are never written through the resource. A Sales Manager lists, reads and deletes
  invitations and invites through `invite_by_email`, which also sets `invited_by` to the
  caller (the old backend leaves it empty there)
- **Why:** `invite_by_email` holds the role checks; the resource is for an
  administrator's scripts. Upstream sets `key`, `invited_by` and `status` in
  `before_insert` (`crm/fcrm/doctype/crm_invitation/crm_invitation.py`) and refuses a
  changed set-once field (`frappe/model/document.py:697-721`)
- **Recorded by:** ACCOUNTS, 18 Nov 2026

### PE-9. The User document's `assignmentruleuser_set` is always empty

- **Status:** approved by the owner (20 Nov 2026); first decided by the supervisor (`temp`
  A-26, DECISIONS 29, 18 Nov 2026); built as described
- **Where:** `GET` and `PATCH /api/v1/users/<name>/`, the `assignmentruleuser_set` key.
  Seen in `docs/http/09_users_and_invitations.http` 2.3-2.6, 6.2, 6.4 and
  `00_walkthrough.http` 4.9
- **Old backend:** emits the rows and accepts them (`backend/frappe_core/children.py:38-51`,
  `backend/frappe_core/serializers.py:76-77,188-192`)
- **backend_v2:** the User document's `assignmentruleuser_set` is always empty and is not
  written through User. ASSIGNMENTS decides the read side and whether the key leaves the
  User document
- **Why:** Assignment Rule is ASSIGNMENTS' model, not yet built; no `frontend/src` file
  reads the key
- **Recorded by:** ACCOUNTS, 18 Nov 2026

### PE-10. `get_exchange_rate` accepts only a known date and currency shape

- **Status:** approved by the owner (20 Nov 2026), widening the supervisor's first
  decision (`temp` A-30, DECISIONS 33, 18 Nov 2026); built in `c072147`, `9aa9a82`; the
  currency rule below built with this text (`temp` A-48 3d)
- **Where:** `GET /api/v1/exchange-rate/` (old `crm.api.exchange_rate.get_exchange_rate`)
- `date` is `latest` or an ISO date (ASCII digits, a real calendar date); a currency is
  ASCII letters and digits, 2 to 5 characters. The old backend passes both through. A
  lowercase code is used as given, as the old backend uses it, and cached under its own
  key.
- **Recorded by:** CONFIGURATION, 18 Nov 2026

### PE-11. A settings record has no list route

- **Status:** approved by the owner (20 Nov 2026); first decided by the supervisor (`temp`
  A-30, DECISIONS 35, 18 Nov 2026); built in `ff874c1`, with the `.http` generator's
  handling in `e0656cd`
- **Where:** `GET /api/v1/crm-settings/` (old `GET /api/resource/FCRM Settings` with
  `fields` or `filters`). Seen in `docs/http/12_settings_singletons.http` 1.3-1.5 and
  `backend/tests/test_settings_access.py` `test_the_key_cannot_be_probed_by_filtering`
- **Old backend:** answers list-shaped reads of a settings record
- **backend_v2:** a settings record has no list route. `GET crm-settings/` answers the
  record itself, ignoring `fields` and `filters`. In the `.http` copy, `12` 1.3-1.5 are
  marked `# @retired PE-11`: 1.3 is covered by 1.2, 1.4 by 1.11
  (`value/?field=access_key`), 1.5 by no other block; the filter test is not ported
- **Why:** the settled singleton routes (S25 (3)) serve one record at the resource root,
  with GET, PATCH and `value/`
- **Recorded by:** CONFIGURATION, 18 Nov 2026

### PE-12. Exchange-rate crashes and malformed answers answer as failed fetches

- **Status:** proposed — decided by the supervisor on the owner's behalf (`temp` A-30,
  DECISIONS 34, 18 Nov 2026; it only replaces a 500); built in `c072147`, `9aa9a82`
- **Where:** `GET /api/v1/exchange-rate/` (old `crm.api.exchange_rate.get_exchange_rate`)
- **Old backend:** a missing `from_currency` or `to_currency` raises TypeError in the
  dispatch (500); a transport error or malformed JSON from a paid provider is not caught
  (`backend/crm_app/api/exchange_rate.py:168-186`, 500); any JSON value a provider
  answers is cached and returned as the rate
- **backend_v2:** a missing currency answers `1`, as an empty one does (`:56`); the paid
  providers' failure falls through to the generic 417 sentence; a provider's answer
  counts only as a positive number, and anything else is a failed fetch (not cached, and
  a free provider falls back to the other)
- **Why:** each replaces a 500 with the answer the old code gives the neighbouring case
- **Recorded by:** CONFIGURATION, 18 Nov 2026

### PE-12a. A saved account without authentication sends without reading its password

- **Status:** approved — decided by the supervisor on the owner's behalf (`temp` A-34, 18
  Nov 2026; it only replaces an error); built in `8a2cbf1`
- **Where:** system and outgoing mail through a saved Email Account (`core.mail.open_backend`)
- **Old backend:** reads and decrypts the stored password for every saved account before
  sending (`backend/crm_app/communication.py:624`), so an account with
  `no_smtp_authentication` and a stored password could not send without an encryption key
- **backend_v2:** the password is decrypted only when the account authenticates
  (`smtp_settings`); an account with `no_smtp_authentication` sends without reading it
- **Why:** an account that sends no credentials has no use for them; this replaces an error
- **Recorded by:** CONFIGURATION, 18 Nov 2026

### PE-13. A settings record's `value/` refuses a field it does not list

- **Status:** approved — decided by the supervisor on the owner's behalf (`temp` A-31, 18
  Nov 2026); no client sends such a field; built in `ecbec60`
- **Where:** `GET /api/v1/<settings>/value/` (old `frappe.client.get_single_value`), for
  every `SingletonViewSet`. No `.http` block found
- **Old backend:** `field` is a required argument, and a field the record does not have
  answers `null` (`getattr(instance, field, None)`, `backend/crm_app/api/client.py:282-295`)
- **backend_v2:** a missing field, or one outside the resource's readable list, answers
  417 "Field ... is not readable"; a sensitive or restricted field is still 403; a link
  answers its stored name
- **Why:** in `backend_v2` a missing field and a link field were 500s; refusing anything
  outside the resource's readable list keeps the answer within the fields it lists
- **Recorded by:** CONFIGURATION, 18 Nov 2026

### PE-12b. Three `user_settings` crashes answer as errors

- **Status:** approved — decided by the supervisor on the owner's behalf (`temp` A-35,
  A-36, 18 Nov 2026; it only replaces a crash); built in `d46ab53`, `d8a85a7`
- **Where:** `GET` and `POST /api/v1/user-settings/` (old
  `frappe.model.utils.user_settings.get` and `.save`)
- **Old backend:** a `user_settings` string that is not JSON, and a `doctype` longer than
  140 characters on a save, probably raise unhandled
  (`backend/crm_app/api/user_settings.py:37-56`, the 140-character key column; not run);
  a missing `doctype` raises on the missing argument (`whitelist.py:75-92`)
- **backend_v2:** each answers 417 with a fixed sentence: "User settings must be valid
  JSON", "DocType name is too long" (on a save only; a read of a longer name answers
  `"{}"`, as `backend/`), "DocType is required"
- **Why:** replaces a crash with an error
- **Recorded by:** CONFIGURATION, 18 Nov 2026

### PE-14. A withheld doctype is not found by the metadata calls

- **Status:** approved by the owner (20 Nov 2026); first decided by the supervisor (`temp`
  A-35, DECISIONS 42, 18 Nov 2026); built in `f6e6822`, `94d5c15`
- **Where:** `GET /api/v1/meta/doctype/`, `meta/fields/`, `meta/sort-options/`,
  `meta/filterable-fields/`, `meta/group-by-fields/` (old `getdoctype`, `get_fields`,
  `sort_options`, `get_filterable_fields`, `get_group_by_fields`), for a withheld doctype
  (Version now; ToDo and Data Import Log when built); and, with CONFIGURATION milestone 6,
  the layout calls (`get_fields_layout`, `get_sidepanel_sections`,
  `save_fields_layout`) and the quick-filter calls (`get_quick_filters`,
  `update_quick_filters`); with milestone 7, the default rows and columns the saved-view
  calls merge (`list_definition_for`), which are empty for such a doctype
- **Old backend:** answers any registered doctype (`crm_app/api/form_load.py:177`,
  `crm_app/api/doc.py:90,346`, `frappe_core/metadata.py:117,154`)
- **backend_v2:** a withheld doctype answers 404 "DocType X not found" on every call that
  validates a doctype, as `API_CONTRACT.md:209` says
- **Why:** a doctype that is not served has no screen to describe. Upstream answers these
  calls for any doctype and lists every field (`frappe/desk/form/load.py:65-86`,
  `crm/api/doc.py`); the old backend does the same
- **Recorded by:** CONFIGURATION, 18 Nov 2026

### PE-15. A child table answers `getdoctype` and the layout read and save only

- **Status:** approved by the owner (20 Nov 2026); first decided by the supervisor (`temp`
  A-35, DECISIONS 42, 18 Nov 2026); `getdoctype`'s half built in `f6e6822`, `94d5c15`; the
  layout calls come with CONFIGURATION milestone 6
- **Where:** the metadata calls above, for a child table (CRM Dropdown Item, User Email,
  and later units' rows). Seen in `docs/http/07` 9.2, 9.3
- **Old backend:** answers every metadata call for a child table
- **backend_v2:** `getdoctype` answers a child table (`Grid.vue:545`,
  `stores/meta.js:9-17`), and so will milestone 6's `get_fields_layout` and
  `save_fields_layout` (the grid row editor); `get_sidepanel_sections`, the quick-filter
  calls, `get_fields`,
  `sort_options`, `get_filterable_fields` and `get_group_by_fields` answer 404, as
  `API_CONTRACT.md:210` says. With milestone 7, the saved-view calls merge no default
  rows or columns for a child table (`list_definition_for`)
- **Why:** the grids call `getdoctype` for their rows; no screen calls the other four for a
  child. Upstream answers these calls for any doctype and lists every field
  (`frappe/desk/form/load.py:65-86`, `crm/api/doc.py`); the old backend does the same
- **Recorded by:** CONFIGURATION, 18 Nov 2026

### PE-16. Metadata answers list only the fields the caller may read

- **Status:** approved by the owner (20 Nov 2026); first decided by the supervisor (`temp`
  A-35, DECISIONS 43, 18 Nov 2026); built in `f6e6822`, `94d5c15`
- **Where:** `getdoctype`'s fields, `meta/fields/`, `meta/filterable-fields/`,
  `meta/group-by-fields/`, `meta/sort-options/`; with milestone 6, the layout and
  quick-filter calls (the Required Fields section and the default layout included); with
  milestone 7, a saved kanban's default columns (a `column_field` the caller may not
  read gives none); and with milestone 8, `get_data`'s `fields` block (built in
  `717fdd3`); since the Codex follow-up (`temp` A-90 items 1, 2), a stored layout on the
  CRM Fields Layout resource and a Quick Filters row's `json` on the CRM Global Settings
  resource (record, list and `value/`), and every `fields` list of a layout the layout
  calls answer, inside a column or not
- **Old backend:** lists every field name
- **backend_v2:** metadata answers list only the fields the caller may read. The fields
  that remain keep their original `idx`; gaps are allowed
- **Why:** the answer describes what the caller's own documents contain. Upstream answers
  these calls for any doctype and lists every field (`frappe/desk/form/load.py:65-86`,
  `crm/api/doc.py`); the old backend does the same
- **Recorded by:** CONFIGURATION, 18 Nov 2026

### PE-12c. A broken layout or quick-filter entry is refused or skipped

- **Status:** approved — decided by the supervisor on the owner's behalf (`temp` A-37,
  A-38, 18 Nov 2026; it only replaces a crash); built in `17241b1`, `90fa788`, `816bcb7`,
  `20e7989`
- **Where:** `save_fields_layout` and the CRM Fields Layout resource's create and PATCH;
  `get_fields_layout` and `get_sidepanel_sections` on a stored layout; `get_quick_filters`
- **Old backend:** a `layout` that is not valid JSON is stored, and that layout then
  fails `layout/` and `sidepanel-sections/` for every viewer
  (`backend/crm_app/api/fields_layout.py:123,220`). A quick-filter `json` entry that is
  a list or a dict fails the call for every later caller; a number entry is skipped
  (`backend/crm_app/api/doc.py:173-177`). A stored `json` that is a dict, or a string
  that parses to one, has its keys read as fieldnames (`:170-177`)
- **backend_v2:** a layout that is not valid JSON, or is nested too deep to read, is 417
  "Layout must be valid JSON" on save and on read. A quick-filter entry that is not a
  string is skipped, and a stored `json` that is not a list (or a string that does not
  parse to one) counts as no entries
- **Why:** replaces a crash with an error; the screen only ever stores a list of
  fieldnames
- **Recorded by:** CONFIGURATION, 18 Nov 2026

### PE-17. CRM Form Script is written by System Manager or Administrator

- **Status:** approved by the owner (20 Nov 2026); first decided by the supervisor (`temp`
  A-37, A-38, DECISIONS 45, 18 Nov 2026); built in `17241b1`
- **Where:** `POST`, `PATCH` and `DELETE /api/v1/form-scripts/...` (old
  `/api/resource/CRM Form Script`)
- **Old backend:** System Manager, Sales Manager or Administrator create, change and
  delete a form script (`backend/crm_app/permissions/metadata_docs.py:99-113`)
- **backend_v2:** System Manager or Administrator create, change and delete a form
  script; everyone lists and reads one, as before
- **Why:** upstream's role table gives write to System Manager alone
- **Recorded by:** CONFIGURATION, 18 Nov 2026

### PE-18. A layout's field lists hold fieldnames

- **Status:** approved by the owner (20 Nov 2026); first decided by the supervisor (`temp`
  A-37, A-38, DECISIONS 46, 18 Nov 2026); built in `17241b1`, `8c04d80`
- **Where:** `save_fields_layout`, the CRM Fields Layout resource's create and PATCH,
  `get_fields_layout`, `get_sidepanel_sections`
- **Old backend:** an entry of a layout's field list that is not a fieldname is stored,
  and passed through on read (`backend/crm_app/api/fields_layout.py:156-158,232-234`)
- **backend_v2:** a layout's field lists hold fieldnames; anything else is refused on
  save (417 "A layout's field lists hold fieldnames only") and left out on read. Since
  the Codex follow-up (`temp` A-90 item 1), the same 417 refuses a `fields` list anywhere
  but in a column, and an entry that is not a fieldname of the layout's doctype (every
  shipped layout meets both)
- **Why:** every editor saves fieldnames, and the field's properties come from the
  doctype's own metadata
- **Recorded by:** CONFIGURATION, 18 Nov 2026

### PE-19. A saved view's owner and flags are set by the dedicated calls

- **Status:** approved by the owner (20 Nov 2026); first decided by the supervisor (`temp`
  A-39, DECISIONS 49, 18 Nov 2026); built in `c590ac3`
- **Where:** `POST` and `PATCH /api/v1/view-settings/...` (old
  `/api/resource/CRM View Settings`)
- **Old backend:** accepts `user`, `public`, `is_standard` and `is_default` as written
  (`backend/crm_app/permissions/metadata_docs.py:84-91`)
- **backend_v2:** on the resource, a saved view's `user`, `public`, `is_standard` and
  `is_default` are set by the dedicated calls only, and a created view belongs to the
  caller
- **Why:** the screen sets these through the dedicated calls alone
  (`ViewControls.vue:984-1290`, `ViewModal.vue:121-130`)
- **Recorded by:** CONFIGURATION, 18 Nov 2026

### PE-20. `public` acts on a view the caller may read

- **Status:** approved by the owner (20 Nov 2026); first decided by the supervisor (`temp`
  A-39, DECISIONS 50, 18 Nov 2026); built in `f7c4ea5`
- **Where:** `POST /api/v1/view-settings/<name>/public/` (old
  `crm.fcrm.doctype.crm_view_settings.crm_view_settings.public`)
- **Old backend:** checks the caller's role only
  (`backend/crm_app/api/view_settings.py:204-229`)
- **backend_v2:** `public` acts on a view the caller may read: the role check (403 "Not
  permitted"), then 404 for a missing view, then the read rule (403 "Not permitted")
- **Why:** the screen offers it on the views the caller sees
- **Recorded by:** CONFIGURATION, 18 Nov 2026

### PE-21. `set_as_default` and the kanban column refresh act on views the caller may use

- **Status:** approved by the owner (20 Nov 2026); first decided by the supervisor (`temp`
  A-39, DECISIONS 51, 18 Nov 2026); built in `f7c4ea5`
- **Where:** `POST /api/v1/view-settings/set-as-default/` and
  `POST /api/v1/view-settings/<name>/kanban-columns/` (old `set_as_default` and
  `fetch_and_update_kanban_columns`); and, with CONFIGURATION milestone 8, the named
  view's `load_default_columns` that `<resource>/list-view/` reads (old `get_data`,
  `backend/frappe_core/api/doc.py:176-186,343-348`): a view the caller may not read
  counts as missing
- **Old backend:** checks neither (`backend/crm_app/api/view_settings.py:246-270,318-347`)
- **backend_v2:** `set_as_default` with a name acts on the caller's own view (403 "Not
  permitted" otherwise, 404 for a missing one), and `fetch_and_update_kanban_columns` on
  a view the caller may read, saving only where the caller may write it
- **Why:** the screen offers "Set As Default" on the caller's own standard views only
  (`ViewControls.vue:1112-1116`, `:1141-1146`, `:1225-1233`), and "Reload Columns" on
  every board the caller sees (`KanbanView.vue:166-171`)
- **Recorded by:** CONFIGURATION, 18 Nov 2026

### PE-12d. Saved-view crashes answer as errors

- **Status:** approved — decided by the supervisor on the owner's behalf (`temp` A-39,
  18 Nov 2026; extended by A-43, 19 Nov 2026; it only replaces a crash); built in
  `c590ac3`, `b744875`, `f7c4ea5`, `8f5c569`, `85374af`
- **Where:** `create-view/`, `standard-view/`, `update-view/`, `set-as-default/` and
  `<name>/kanban-columns/` under `/api/v1/view-settings/`, the resource's create and
  PATCH, and `GET /api/v1/views/`
- **Old backend:** `create` or `create_or_update_standard_view` without a `doctype`
  raises building the route name (`backend/crm_app/api/view_settings.py:56-62`);
  `get_views` without a `doctype` raises on the missing argument
  (`backend/crm_app/api/views.py:13`, `frappe_core/whitelist.py:75-92`); `update`
  and `set_as_default` with a name that is not an integer raise in `filter(pk=…)`
  (`:176`, `:261`); a view that is not an object, `rows` or `columns` that is not a
  list, a row that is not a fieldname, a `doctype` or `type` that is not text, and
  `create` with no `label` raise (`:109-135`, `:150-167`); the kanban refresh raises on a
  stored `kanban_columns` that is not a list of objects (`:339-343`); a JSON column
  written through the resource that is not valid JSON is stored as written
- **backend_v2:** no `doctype`, or one that is not text, is 417 "DocType is required";
  a name that is not an integer is 404 "CRM View Settings X not found"; a view that is
  not an object is 417 "View must be an object"; `rows` or `columns` that is not a list
  is 417 "Rows must be a list" or "Columns must be a list"; a row that is not a
  fieldname is 417 "Rows must be fieldnames"; a `type` that is not text is 417 "Type
  must be text"; `create` with no `label` is 417 "Label is required"; in the kanban
  refresh, a stored `kanban_columns` that is not a list counts as none and an entry that
  is not an object is skipped; a resource write of `filters`, `columns`, `rows`,
  `kanban_columns` or `kanban_fields` that is not valid JSON is 417 "<Label> must be
  valid JSON" (for example "Kanban Columns must be valid JSON")
- **Why:** replaces a crash with an error
- **Recorded by:** CONFIGURATION, 18 Nov 2026

### PE-22. `get_data` is served for the resources that opt in to a list view

- **Status:** approved by the owner (20 Nov 2026); first decided by the supervisor (`temp`
  A-40, 18 Nov 2026); built in `717fdd3`, `f743a80`
- **Where:** `GET` and `POST /api/v1/<resource>/list-view/` (old `crm.api.doc.get_data`)
- **Old backend:** answers `get_data` for any registered doctype, and builds the column
  list whether or not the link target is served (`backend/frappe_core/api/doc.py:229`,
  `:438-443`)
- **backend_v2:** `get_data` is served for the resources that opt in to a list view; a
  child table, a withheld doctype and a settings record have none, and the URL answers
  the generic 404. A kanban column list is built from a link target only where that
  target is itself served
- **Why:** each list screen has its own resource; no screen lists a child table, a
  withheld doctype or a settings record
- **Recorded by:** CONFIGURATION, 18 Nov 2026

### PE-23. Removed

Withdrawn by the owner (20 Nov 2026; `temp` A-48 3e): the list view takes any number of
sent kanban columns again, as the old backend and upstream. The number is not reused.

### PE-12e. List-view crashes answer as errors

- **Status:** approved — decided by the supervisor on the owner's behalf (`temp` A-40,
  18 Nov 2026; narrowed and extended by A-44, 19 Nov 2026; it only replaces a crash);
  built in `7daa881`, `f743a80`, `45a97a5`
- **Where:** `GET` and `POST /api/v1/<resource>/list-view/` (old `crm.api.doc.get_data`)
- **Old backend:** raises on: a `columns` entry that is not an object in a list or
  group-by view (`backend/frappe_core/api/doc.py:296-303`); a `kanban_columns` entry
  that is not an object in a kanban view (`:485-524`); a `rows` or `kanban_fields`
  entry that is a list or an object (`:396`, `:460-462`); a column's `order` that is
  neither a list nor a string (`:519-524`, `:540`); a `title_field` or `group_by_field` that is
  not text; group-by values of mixed types (`:615-623`); a `custom_view_name` that is
  not an integer (`filter(pk=…)`, `:176-186`)
- **backend_v2:** each of these is 417 with a fixed sentence ("Columns must be objects",
  "Kanban columns must be objects", "Rows must be fieldnames", "Kanban fields must be
  fieldnames", "A column's order must be a list", "Title field must be a fieldname",
  "Group by field must be a fieldname"), except that group-by values of mixed types are
  sorted by their text and a `custom_view_name` that is not an integer counts as no
  view. A null in a manual `order` names no card. Where the old code does not crash it
  is kept: the kanban lists are read only in a kanban view and `columns` only in a list
  or group-by view, a number or null in `rows` is "Unknown field 5 for X", and a string
  `order` is read as its characters
- **Why:** replaces a crash with an error
- **Recorded by:** CONFIGURATION, 18 Nov 2026

### PE-12f. The contact calls' missing arguments answer as errors

- **Status:** approved — PE-12's kind, it only replaces a crash (`specs/CONTACTS.md` §4
  "Validation"; `temp` A-42 items 7-12); built with this entry (CONTACTS milestone 4)
- **Where:** `POST /api/v1/contacts/<name>/create-new-email-or-phone/`,
  `POST /api/v1/contacts/<name>/set-as-primary/`, `GET /api/v1/contacts/search-emails/`
  (old `crm.api.contact.create_new`, `set_as_primary`, `search_emails`)
- **Old backend:** a missing `field`, `value` or `txt` is dropped by `bind_arguments`,
  so the call raises a `TypeError` and answers 500 (`backend/frappe_core/whitelist.py:
  75-92`; the calls in `backend/crm_app/api/contact.py`)
- **backend_v2:** 417 "Field is required", "Value is required" or "Search text is
  required", after the contact check (a missing or refused contact is still 403 first);
  an empty `txt` still lists every contact with an email. Only an absent argument gets
  these sentences: an explicit `null` is a value and reaches the old dispatch ("Invalid
  field" for `field`; an unfiltered email search for `txt`, which a query string's
  `txt=null` also is, since the query's JSON values are parsed; the Codex follow-up,
  `temp` A-90 item 20). An explicit `null` `value` on `create-new-email-or-phone/` is
  upstream's mandatory refusal, 417 `MandatoryError` "Error: <strong>Contact
  Email</strong> Row #<n>: Value missing for: Email ID" (or Contact Phone and Number),
  and no row is saved (A-91 F2)
- **Why:** replaces a crash with an error
- **Recorded by:** CONTACTS, 23 Nov 2026

### PE-24. Rename is served where upstream allows a rename

- **Status:** approved by the owner (20 Nov 2026), rewriting the supervisor's first
  decision (`temp` A-41, A-42, DECISIONS 58 and, for the child-row caches, 60; 19 Nov
  2026; rewritten by `temp` A-48 3c; Currency added by `temp` A-63 item 1); built for
  the resources already served: Email Account (before), Currency, CRM Fields Layout, CRM
  Form Script, Salutation, Address and CRM Industry, then User and CRM Invitation (ACCOUNTS
  §10), and the Contact Email and Contact Phone row routes (CONTACTS milestone 4); later
  units as they are built. User's rename needs System Manager or
  Administrator, not the write rule (PE-32); and "the caches are written by their own
  calls" has one more writer, the User rename's `_assign` / `_liked_by` rewrite
- **Where:** `POST /api/v1/<resource>/<name>/rename/` (old `frappe.client.rename_doc`);
  and the Contact Email and Contact Phone row routes,
  `PATCH /api/v1/contacts/<name>/email-ids/<row>/` and `.../phone-nos/<row>/` (old
  `frappe.client.set_value` on the row)
- **Old backend:** the rename call accepts any doctype
  (`backend/crm_app/api/client.py:462-495`); the row edit writes the underscore caches
  of the row (`:421-446`)
- **backend_v2:** rename is served for the doctypes upstream marks `allow_rename`, and
  needs the write rule. Not served: Gender, Country, Language, CRM Task, CRM View
  Settings, CRM Global Settings, CRM Sales Hierarchy. A rename sets a `FieldValue` naming
  field (PE-31). A child-row write never writes the underscore caches
- **Why:** upstream refuses a rename where `allow_rename` is off
  (`frappe/model/rename_doc.py:379-380`); the caches are written by their own calls
  (`API_CONTRACT.md:240`)
- **Recorded by:** CONTACTS, 19 Nov 2026

### PE-25. "Remove contact" clears the document's own contact field and table

- **Status:** approved by the owner (20 Nov 2026); first decided by the supervisor (`temp`
  A-42, DECISIONS 59, 19 Nov 2026); built in `c1490cd`
- **Where:** `POST /api/v1/<resource>/<name>/linked-documents/` with `remove_contact`,
  and `POST /api/v1/<resource>/bulk-delete/` on a resource that removes contacts (old
  `remove_linked_doc_reference` and `delete_bulk_docs`)
- **Old backend:** clears whatever the document exposes under that name
  (`backend/crm_app/api/doc.py:579-586`)
- **backend_v2:** "remove contact" clears the document's own `contact` field and its
  `contacts` table, the one its resource declares; for a polymorphic table, only its
  rows with `parentfield` "contacts", never another table's rows of the same child model
  (the Codex follow-up, `temp` A-90 item 7)
- **Why:** the screen removes a contact from the deal it is unlinked from
- **Recorded by:** CONTACTS, 19 Nov 2026

### PE-26. Deleting a linked document needs its delete rule

- **Status:** approved by the owner (20 Nov 2026); first decided by the supervisor (`temp`
  A-42, A-45, DECISIONS 59, 19 Nov 2026); built in `c1490cd`, `a39108f`
- **Where:** `POST /api/v1/<resource>/<name>/linked-documents/` with `delete`, and
  `POST /api/v1/<resource>/bulk-delete/` with `delete_linked`
- **Old backend:** checks the write rule. Upstream's unlink answers 403 and rolls the
  request back when a linked document may not be deleted; its bulk delete leaves the
  item in place
- **backend_v2:** the unlink action's delete and bulk delete's `delete_linked` delete
  only the linked documents the caller may delete; one the caller may not delete is
  skipped, like every other refusal in those loops, and its link is still cleared. Since
  the Codex follow-up (`temp` A-90 items 8, 9): a RESTRICT refusal skips the item like
  PROTECT and the delete checks do, each item has its own savepoint around its clearing
  and its delete so one failure skips that item only, and the unlink action checks the
  source record in the URL first, as a write: a missing source is 404 and one the caller
  may not write 403 "No permission for <DocType> <name>", where the old backend and
  upstream take no source (DECISIONS 73)
- **Why:** the linked delete asks what the record route asks
- **Recorded by:** CONTACTS, 19 Nov 2026

### PE-27. Email Account is System Manager's and Administrator's

- **Status:** approved by the owner (20 Nov 2026; `temp` A-48 2a); built with this entry
- **Where:** `/api/v1/email-accounts/...` (list, create, read, PATCH, delete, rename)
  and `POST /api/v1/email-accounts/setup/` (old `/api/resource/Email Account`,
  `crm.api.settings.create_email_account`)
- **Old backend:** every signed-in user lists and reads an Email Account; the manager
  pair creates, changes and deletes one, and calls `create_email_account`
  (`backend/crm_app/permissions/platform_docs.py:49-53,158-186`,
  `backend/crm_app/api/settings.py`)
- **backend_v2:** System Manager or Administrator list, read, create, change, rename and
  delete an Email Account and call `setup/`; any other caller gets an empty list, 403
  "No permission for Email Account <name>" on a record, and 403 "Not permitted" on
  `setup/`. A User's `user_emails` rows stay System Manager's to write, and since the
  Codex follow-up (`temp` A-90 item 5, Codex R-11 finding 1) are read only by the user
  themself, System Manager and Administrator: any other reader of a User record reads
  `user_emails: []`, where the old backend answered the rows to every reader of the
  record. As upstream, `users/signature/` falls back to the default outgoing Email
  Account's signature for every user, a signature meant to be added to everyone's mail
  (`crm/api/__init__.py:23-41`; DECISIONS 71, `temp` A-90 item 23). As upstream, the
  Profile "send from" picker (`UserEmailSettings.vue:138-144`) is therefore empty for
  every caller who is not System Manager or Administrator: the old backend's open read
  was its fix for that, recorded as upstream bug 17 (`UPSTREAM_BUGS.md`), and this entry
  takes it back
- **Why:** upstream's role table (`frappe/email/doctype/email_account/email_account.json`,
  v15): System Manager reads, writes, creates and deletes; Inbox User, a role this
  product does not have, reads
- **Recorded by:** A-48 group 2, 20 Nov 2026

### PE-28. The role actions do not take Administrator or Guest as their target

- **Status:** approved by the owner (20 Nov 2026; `temp` A-48 2c); built with this entry
- **Where:** `POST /api/v1/users/<name>/update-role/`, `POST /api/v1/users/add-existing/`
  and `POST /api/v1/users/<name>/remove-crm-roles/` (old `crm.api.user.update_user_role`,
  `add_existing_users`, `remove_crm_roles_from_user`)
- **Old backend:** applies no check on the target's name; the role rows of Administrator
  or Guest change like any other user's (`backend/crm_app/api/user.py:111-217`)
- **backend_v2:** 403 "Not permitted" when the target is Administrator or Guest. The
  check runs after every existing refusal and just before each branch's first change
  (after the Sales User hierarchy refusal too, since the Codex follow-up, `temp` A-90
  item 18), so each
  answer upstream gives (such as "Only System Managers can modify other System Managers"
  for a Sales Manager acting on Administrator, who holds System Manager) is unchanged;
  `add-existing` applies it to each name in turn, as every other refusal in that loop
- **Why:** upstream's framework fixes those two accounts' roles whatever their role rows
  say: v15 `frappe/permissions.py:497-507` answers Guest with the Guest role and
  Administrator with every role, and `frappe/core/doctype/user/user.py:626-628` strips
  Guest's rows to Guest on save
- **Recorded by:** A-48 group 2, 21 Nov 2026

### PE-29. Contact, CRM Organization, CRM Industry, CRM Territory and Address need a CRM role

- **Status:** approved by the owner (20 Nov 2026; `temp` A-48 2d, A-61 item 4; CRM
  Territory added by A-74); built for CRM Industry, Address and Contact (CONTACTS
  milestone 3: a CRM role reads, writes and creates; delete is the owner's, a System
  Manager's or Administrator's, with a CRM role), CRM Territory (CONTACTS milestone T)
  and CRM Organization (milestone 5, with `organizations/directory/`, the old
  `get_organizations`): a CRM role for every action, as CRM Industry
- **Where:** `/api/v1/industries/...`, `/api/v1/territories/...`,
  `/api/v1/organizations/...`, `/api/v1/addresses/...` and `/api/v1/contacts/...`: list,
  create, read, PATCH, delete, `value/`, `search/` and every other route that reads the
  list or the object rule (old `/api/resource/CRM Industry`, `/api/resource/CRM
  Territory`, `/api/resource/CRM Organization`, `/api/resource/Address`,
  `/api/resource/Contact`)
- **Old backend:** every signed-in user lists, reads, creates and changes them; CRM
  Industry and CRM Territory register no rule, Address deletes only for System Manager or Administrator
  (`backend/crm_app/permissions/platform_docs.py:424-434`; DECISIONS 58)
- **backend_v2:** Sales User, Sales Manager, System Manager or Administrator; a caller
  with none of these gets an empty list, 403 "No permission for <doctype> <name>" on a
  record, and 403 "Not permitted to create <doctype>" on create. Address delete stays
  System Manager's or Administrator's. Salutation and Gender keep their rule (everyone
  reads, System Manager writes). Such a caller asking a list view as a kanban gets no
  columns, link-target or choice, however many rows exist, where the old backend and
  upstream answer the column names (DECISIONS 74, the Codex follow-up `temp` A-90 item 6,
  A-91). An export by such a caller is the "empty list": 200
  with the header row only, where upstream's `can_export` refuses (v15
  `frappe/desk/reportview.py:459-469`; Contact and Organization, A-82, A-86). Rename keeps upstream's order: a missing record or a
  taken name is 417 before the write rule's refusal, for every ruled resource (v15
  `frappe/model/rename_doc.py:365-372`; decided, `temp` A-82 item 6)
- **Why:** upstream's role tables grant these doctypes to the CRM roles. Upstream also
  lets a user with none keep the contacts they created, and its Address gives the `All`
  role read, write and create on the addresses they own (v15
  `frappe/contacts/doctype/address/address.json`); `backend_v2` grants nothing to a
  user with no CRM role
- **Recorded by:** A-48 group 2, 21 Nov 2026

### PE-30. A password sent to an Email Account is stored

- **Status:** approved by the owner (20 Nov 2026; `temp` A-48 3a, A-63 item 2, DECISIONS
  37); built with this entry
- **Where:** `POST /api/v1/email-accounts/` and `PATCH /api/v1/email-accounts/<name>/`
  (old `/api/resource/Email Account`); and, for the 140-character check, `POST
  /api/v1/email-accounts/setup/` (old `crm.api.settings.create_email_account`; the Codex
  follow-up, `temp` A-90 item 13), which stores the password or API secret as sent
  after the same refusal
- **Old backend:** a `password` or `api_secret` in a create or an update through the
  resource is discarded (`backend/frappe_core/serializers.py:250-257`)
- **backend_v2:** a non-empty `password` or `api_secret` sent on create or PATCH is
  stored as sent (not trimmed), encrypted at rest; one longer than 140 characters is 417
  "Email Account <name>: '<strong>Password</strong>' will get truncated, as max
  characters allowed is 140" (or API Secret), upstream's "Value too big" without the
  value it echoes. Neither is ever in a response, and both stay refused in `fields`,
  `filters` and `value/`
- **Differs from upstream too, on an empty value:** null or "" leaves the stored value
  as it is. Upstream deletes the stored password on "" or null and ignores its `*****`
  placeholder (v15 `frappe/model/base_document.py:1129-1150`). backend_v2 never returns
  the placeholder, so the account screen sends `password: null` with every save; clearing
  on null would wipe the password at each save. Two effects: a password cannot be cleared
  through the resource, and a literal `*****` is stored as the password
- **Why:** upstream stores it, and the account screen sends `password` with every save
  (`frontend/src/components/Settings/EmailEdit.vue:104-118`)
- **Recorded by:** A-48 group 3, 21 Nov 2026

### PE-31. Rename updates the field the name is taken from

- **Status:** approved by the owner (20 Nov 2026; `temp` A-48 3b, DECISIONS 38); built
  with this entry
- **Where:** `POST /api/v1/<resource>/<name>/rename/` on every resource named by
  `FieldValue` (old `frappe.client.rename_doc`); today Email Account
  (`email_account_name`), and each resource 3c opts in
- **Old backend:** the record takes the new name and the naming field keeps the old
  value (`backend/frappe_core/rename.py:41-45`)
- **backend_v2:** the naming field is set to the new name, in the same transaction
- **A link naming field** is set too, as upstream. The one doctype it reaches is CRM
  Telephony Agent (`autoname: field:user`, `allow_rename: 1`; INTEGRATIONS int-1, `temp`
  A-206). **Differs from upstream there:** the new name must be a user, else 417
  "Could not find User: {name}" before anything is written; upstream writes any text
- **Why:** upstream updates it (`frappe/model/rename_doc.py:323-328`, for `field:`
  autonames)
- **Recorded by:** A-48 group 3, 21 Nov 2026

### PE-32. A User rename, and a token valid for one account

- **Status:** approved by the owner (20-21 Nov 2026; `temp` A-51, A-53 to A-55, A-61
  items 2-3; `specs/ACCOUNTS.md` §10); built with this text
- **Where:** every token issued by `/api/v1/auth/` and checked by authentication and
  refresh; `POST /api/v1/users/<name>/rename/` (old `frappe.client.rename_doc` with
  `doctype=User`)
- **Old backend:** a new account starts at token version 0, so an account created under
  a name used before starts where the earlier one started; the old backend never renames
  a User
- **backend_v2:** every account starts at a random token version (at most 2**62), and
  migration `accounts/0006` gave every existing account a fresh one once, which signed
  everyone out once. A new name over 140 characters is refused with upstream's type,
  `CharacterLengthExceededError` (417, titled "Value too big"; the Codex follow-up,
  `temp` A-90 item 17). A token issued to one account matches a later account of the same
  name only by chance (about one in 2**62). A User rename is System Manager's or
  Administrator's (not the User write rule); it revokes the user's tokens (a fresh
  random version, and every outstanding refresh token blacklisted), clears the reset key,
  and rewrites the name in every `_assign` and `_liked_by` list; it leaves the user names
  inside `UserSettings.data` and a saved view's `filters` as they are
- **Differs from upstream too, on the new name:** it is stripped and lowercased, and it
  must be exactly one plain address. Upstream strips it and accepts what
  `validate_email_address` accepts, a comma-separated list included (v15
  `frappe/core/doctype/user/user.py` `validate_email_type`). A refusal prints the address
  as typed, as upstream does. A name over 140 characters is 417 in upstream's "Value too
  big" shape, where upstream's database would refuse it
- **Known, not changed:** two concurrent renames into the same new name can end in a
  500 (the taken check runs before the lock; upstream locks the new name `FOR UPDATE`);
  this predates the User rename. Django admin sessions of the old name are not cleared,
  as upstream clears both names' sessions: such a session finds no user, or fails
  Django's session hash against a re-created account's different password
- **Why:** a token names its account by name only; a random start keeps a token valid
  for the one account it was issued to
- **Recorded by:** ACCOUNTS, 21 Nov 2026

### PE-33. Default rows are written by migration and put back by `restore_defaults`

- **Status:** approved by the owner (20-21 Nov 2026; `temp` A-48 group 4, A-57 to
  A-62; `specs/CONFIGURATION.md` §10; REBUILD_PLAN S20); built with this entry
- **Where:** no route. The data migrations `configuration/0012_default_rows` and
  `contacts/0004_industries`, `manage.py restore_defaults [--force]`, and
  `seed_dev_data` / `clear_dev_data`
- **Old backend:** the default layouts, quick filters, form scripts and industries are
  written by its `seed_defaults` command, run by hand (`backend/crm_app/setup.py:448-553`,
  `:159`); a database that never ran it has none
- **backend_v2:** every database has them from its first migrate; `seed_dev_data`
  writes the development users only, and `clear_dev_data` never removes a default.
  `restore_defaults` adds what is missing, as Administrator, in one transaction, and
  changes nothing that exists, except that it resets the two standard product-details
  scripts to their shipped text, as upstream; `--force` also deletes and re-inserts the
  14 default layouts. Where a doctype and type have more than one layout (a renamed
  default beside a restored one), the layout calls read the row with the shipped name
  `"<dt>-<type>"`, else another (DECISIONS 72, the Codex follow-up `temp` A-90 item 15;
  upstream picks the newest). On an upgrade from a database the old seed filled, the migrations
  change nothing; a default an administrator had deleted comes back once, and a renamed
  default layout is added again under its shipped name and is then the one the layout
  lookup returns (upstream keys by name and behaves much the same)
- **Not carried:** the old backend's `seed_defaults --force` also restored the standard
  dropdown items by `name1`, its remedy for upstream bug 47 (`UPSTREAM_BUGS.md`);
  `backend_v2`, as upstream, adds them only when FCRM Settings has none (`temp` A-59)
- **Why:** upstream writes them on install (`crm/install.py:17-35`) and serves
  `restore_defaults` as a desk button the port does not have
- **Recorded by:** CONFIGURATION, 22 Nov 2026

### PE-34. A delete is refused while a text Link or a PROTECT foreign key names the record

- **Status:** approved by the owner (20 Nov 2026, `temp` A-48 6.3; 22 Nov 2026, A-74;
  `specs/CONTACTS.md` §11.3); built with this entry
- **Where:** every delete door: `DELETE /api/v1/<resource>/<name>/`,
  `POST /api/v1/<resource>/bulk-delete/`, and the linked-documents delete
- **Old backend:** checks dynamic links only (`backend/frappe_core/delete_doc.py:164-180`);
  a text Link to a deleted record is left dangling, and a PROTECT foreign key is refused
  by the database with "Cannot delete or cancel because …"
- **backend_v2:** before the dynamic links, as upstream's order, a text Link
  (`TEXT_LINK_FIELDS`, singletons included) or a PROTECT foreign key other than `owner` /
  `modified_by` still naming the record refuses the delete with 417 `LinkExistsError`:
  "You can disable this {doctype} instead of deleting it." when the record has
  `enabled` or `disabled`, else "Cannot delete or cancel because {doctype} {name} is
  linked with {doctype} {name}", upstream's text: no row position (only the dynamic
  check names one), a child row named by its parent document, a Single named once.
  Fields a model allows to dangle (`ALLOW_DANGLING_LINK_FIELDS`) never refuse, and a
  record's links to itself do not either. A bulk delete checks each item on its own
  (PE-40), so a link from another item of the same batch refuses that item on a pass;
  as upstream, the items go in reverse order and the undeleted ones are tried again
  while a pass deletes something, so the linked item goes once the one naming it has
  gone (the Codex follow-up, `temp` A-91 F6). Newly refused:
  a Currency System Settings or FCRM Settings names (the disable sentence); since
  CONTACTS milestone 3, a Salutation or Gender a Contact names (the second message) and
  an Address a Contact names (the disable sentence); since milestone 5, an Address an
  Organization names and a Currency an Organization names (both the disable sentence;
  the Organization's `address` and `currency` text Links, A-85)
- **Why:** upstream's `check_if_doc_is_linked` (v15 `frappe/model/delete_doc.py:141-153,
  276-339`)
- **Recorded by:** CONTACTS, 22 Nov 2026

### PE-35. Contact's `user` is filled from the User with the contact's email

- **Status:** approved by the owner (20 Nov 2026, `temp` A-48 6.2; the match A-65, A-67;
  `specs/CONTACTS.md` §11.2); built for the contact's save and its row signal
  (milestone 3) and for `create_new` and `set_as_primary` (milestone 4)
- **Where:** `POST` / `PATCH /api/v1/contacts/...`, and every write of a contact's
  email rows
- **Old backend:** leaves `user` as sent
- **backend_v2:** when `user` is empty and the primary email is set, `user` becomes the
  User whose `email` equals it, ignoring case; of two, the most recently modified. An
  explicit `user` is kept; no match leaves it empty; existing contacts get it on their
  next save (no backfill)
- **Why:** upstream's `Contact.set_user` (v15 `frappe/contacts/doctype/contact/contact.py:
  71,131-133`), whose `get_value` orders by `modified` descending
  (`frappe/database/database.py:623`, `frappe/database/query.py:329-338`) and whose `=`
  ignores case on its default MariaDB collation
- **Recorded by:** CONTACTS, 22 Nov 2026

### PE-36. A row added by `create_new` gets the next `idx`

- **Status:** approved — decided by the supervisor on the owner's behalf (`temp` A-81
  item 2, 23 Nov 2026); built with this entry (CONTACTS milestone 4)
- **Where:** `POST /api/v1/contacts/<name>/create-new-email-or-phone/` (old
  `crm.api.contact.create_new`), and so every read of a contact's `email_ids` and
  `phone_nos`
- **Old backend:** creates the row with `idx` 0 (`backend/crm_app/api/contact.py`
  `create_new`); child rows are read ordered by `idx` alone
  (`backend/frappe_core/children.py:90`), so rows added this way come back in whatever
  order PostgreSQL returns, and an UPDATE can change it
- **backend_v2:** the row gets the highest `idx` of its table plus one, so the table
  reads back in the order the rows were added
- **Why:** upstream's `contact.append(...)` numbers the row `len(table) + 1`
  (`crm/api/contact.py:76-83`; v15 `frappe/model/base_document.py:331-335`), so its order is
  stable; the highest plus one is the same while the table has no gaps, and stays unique
  after a row is deleted
- **Recorded by:** CONTACTS, 23 Nov 2026

### PE-37. CRM Territory keeps nested-set bounds and answers the tree operators

- **Status:** approved by the owner (20 Nov 2026, `temp` A-48 section 6 item 1: the model
  with the tree columns and the `descendants of` / `ancestors of` resolver; the move,
  DECISIONS 56 (a); the line named in `specs/CONTACTS.md` §11.1, spec-checked A-65,
  approved A-67); built with this entry (CONTACTS milestone T)
- **Where:** `/api/v1/territories/...` (every write keeps `lft`/`rgt`), and every list
  filter with `descendants of`, `ancestors of` or their variants on a territory
- **Old backend:** the same: it keeps the bounds and serves the operators
  (`backend/crm_app/permissions/tree.py:128-185`; FINDINGS 14)
- **backend_v2:** as the old backend: `TreeDocument` rebuilds the bounds after every
  ordinary write, a rename and a delete, and `core/filters.py` serves FOUNDATION's five
  tree operators, which are `backend/`'s set, not upstream's (upstream's
  `NestedSetHierarchy` has `not descendants of` and `not ancestors of`, excluding the node;
  v2 has `not … (inclusive)`; v15 `frappe/database/utils.py:21-27`). Also as the old
  backend, and unlike upstream: a parent loop is refused (PE-4); `old_parent` is SET_NULL,
  so deleting a territory another names as `old_parent` clears it and answers 200, where
  upstream's Link check would refuse (nothing upstream writes `old_parent`); and
  `territory_name` is not unique, so a PATCH may duplicate one (upstream `unique: 1`,
  `crm_territory.json:28`; the same as CRM Industry)
- **Why:** this differs from upstream, not from `backend/`, and is recorded so the
  difference stays visible: upstream's CRM Territory is a plain `Document`
  (`crm/fcrm/doctype/crm_territory/crm_territory.py`; the framework gives `NestedSet`
  only to custom doctypes, v15 `frappe/model/base_document.py:76-85`), so it never writes
  `lft`/`rgt` and its `descendants of` on a territory matches nothing
- **Recorded by:** CONTACTS, 25 Nov 2026

### PE-38. The Organizations list carries each row's `currency`

- **Status:** approved — decided by the supervisor on the owner's behalf (`temp` A-87
  item 1, 26 Nov 2026); built with this entry (CONTACTS milestone 7)
- **Where:** `GET` and `POST /api/v1/organizations/list-view/` (old `crm.api.doc.get_data`
  for CRM Organization): the default rows
- **Old backend:** the default rows leave out `currency` (`backend/crm_app/models/
  core_sales.py:141-160`), so the list formats every `annual_revenue` in the default
  currency: an organization in EUR with 1,000,000 lists as "$1,000,000.00"
- **backend_v2:** `currency` sits between `industry` and `annual_revenue`, as upstream's
  `default_list_data` has it, so the list formats the revenue in the row's own currency
  (`frontend/src/pages/Organizations.vue:114-116`, `stores/meta.js:57-72` read
  `doc[df.options]`)
- **Why:** upstream's rows (`crm/fcrm/doctype/crm_organization/crm_organization.py:79-88`,
  there since `5955c0685`, June 2024, before the port's base); the old backend dropped it
- **Recorded by:** CONTACTS, 26 Nov 2026

### PE-39. A record's `permissions/` is answered as the record route is

- **Status:** approved by the owner (27 Nov 2026, `temp` A-90 item 4; Codex R-11 finding
  3, confirmed in `temp/review/VERDICTS.md`); built with this entry (the Codex follow-up)
- **Where:** `GET /api/v1/<resource>/<name>/permissions/` on every document resource (old
  `frappe.client.get_doc_permissions`)
- **Old backend:** a missing record answers 200 `{"permissions": {}}`; a record the caller
  may not read answers 200 with every flag evaluated (`read: false` among them)
- **backend_v2:** the record is resolved as the record route resolves it: a missing
  record is 404 "<DocType> <name> not found", a record the caller may not read is 403
  "No permission for <DocType> <name>", and a readable one answers the map as before
- **Why:** the route answers as the record route does, so a caller learns from it no
  more and no less than from reading the record. Upstream's `frappe.get_doc` raises
  `DoesNotExistError` for a missing record too (v15 `frappe/client.py:343-350`), but answers
  a refused caller the map
- **Recorded by:** the Codex follow-up, 28 Nov 2026

### PE-40. Bulk delete deletes item by item and answers what went and what did not

- **Status:** approved by the owner (27 Nov 2026, DECISIONS 69; `temp` A-90 item 11,
  with Codex R-8 finding 3); built with this entry (the Codex follow-up). It overturns
  A-82's and A-86's batch-refusal parity
- **Where:** `POST /api/v1/<resource>/bulk-delete/` (old `crm.api.doc.delete_bulk_docs`,
  `frappe.desk.reportview.delete_items`) and its queued worker
- **Old backend:** authorizes the whole batch first and refuses all of it, 403 or 417,
  when one item may not be deleted or a link still names it; answers "success"
  otherwise
- **backend_v2:** each existing item is authorized on its own, through the record
  route's own question (`may_delete`) and the list rule, and deleted in its own
  transaction. As upstream, the authorized items go in reverse order, and those a pass
  could not delete are tried again while a pass deletes something, so an item another
  item of the batch names goes once that item has (A-91 F6). The answer is 200
  `{"deleted": [...], "failed": [{"name": ..., "message": ...}]}`, both in the order
  sent, each message the item's exact refusal ("No permission to delete <DocType>
  <name>", or the link check's sentence from its last pass). A missing name is dropped,
  as before. A batch of more than ten distinct existing records is queued, as the old
  backend counts its targets (`backend/crm_app/api/doc.py:752-759`); upstream counts the
  names as sent (`reportview.py:621-625`), which differs only when names are missing or
  repeated (`temp` A-100, DECISIONS 79). A queued request is answered "success"
  before any item is tried (agreed by the supervisor, 28 Nov 2026, `temp` A-91), and the
  worker, which gets every name sent, produces the same per-item result, which reaches no
  one. Inline or queued, the requester also gets upstream's realtime messages
  (NOTIFICATIONS, `specs/NOTIFICATIONS.md` §5): a `progress` event after each deleted
  item in a pass of five or more, then one `msgprint` ("Failed to delete {n} documents:
  {names}" or "Deleted all documents successfully"). They count every name sent, as
  upstream does: a refused item is named, and a missing one counts as deleted. The
  current screen reads neither answer and listens to neither event
  (`BulkDeleteLinkedDocModal.vue:149-157` only waits for the answer), so a batch whose
  items all fail closes the dialog as if it succeeded, where the old 403 or 417 showed
  an error (A-91 F7)
- **Why:** upstream deletes item by item, commits each and keeps the rest (v15
  `frappe/desk/reportview.py:631-666`); it shows the outcome by those realtime messages,
  and its queued `delete_items` returns nothing (`:624-626`)
- **Recorded by:** the Codex follow-up, 28 Nov 2026; the realtime messages by
  NOTIFICATIONS milestone 2, 30 Nov 2026

### PE-41. A user who stamps records is refused with the disable sentence

- **Status:** approved by the owner (27 Nov 2026, DECISIONS 68, option A; `temp` A-90
  item 12); built with this entry (the Codex follow-up)
- **Where:** `DELETE /api/v1/users/<name>/`, and every delete door that runs the
  static-link check on a User
- **Old backend:** the database's PROTECT on `owner` / `modified_by` refuses the delete,
  answered as "Cannot delete or cancel because User <name> is linked with <DocType>
  <name>"
- **backend_v2:** a user whose name is the `owner` or `modified_by` of any record (other
  than their own User row) is refused with 417 `LinkExistsError` "You can disable this
  User instead of deleting it.", upstream's sentence for a record with `enabled`; a user
  who stamps nothing is deleted as before
- **Why:** the stamps keep their user (the database's PROTECT, kept by the owner's
  choice); upstream deletes such a user and leaves the stamps as dangling names, refusing
  only for a Link field such as a lead's owner (v15 `frappe/core/doctype/user/user.py`
  `on_trash`, `frappe/model/delete_doc.py`), and with this sentence when it refuses
- **Recorded by:** the Codex follow-up, 28 Nov 2026

### PE-42. The address search reads list-shaped link filters and hides disabled ones

- **Status:** approved by the owner (27 Nov 2026, DECISIONS 70: keep and record; `temp`
  A-90 item 22, Codex R-10 finding 2); built in CONTACTS milestone 2, recorded with this
  entry (the Codex follow-up)
- **Where:** `GET` and `POST /api/v1/addresses/search/` (old `frappe.desk.search.
  search_link` on Address)
- **Old backend:** rewrites `link_doctype` / `link_name` into the Dynamic Link condition
  only when the filters are a dict (`backend/crm_app/api/client.py:64-81`), and adds the
  disabled-address condition only for dict filters
- **backend_v2:** the same rewrite for list-shaped filters too (`[["link_doctype", "=",
  ...], ["link_name", "=", ...]]`), and list filters also hide a disabled address unless
  they name `disabled` themselves or the search's `include_disabled` flag is set, as for
  dict filters (`contacts/views.py` `AddressViewSet.search_filters`)
- **Why:** the address picker sends either shape; without this the list shape lists
  every address, disabled ones included
- **Recorded by:** the Codex follow-up, 28 Nov 2026

### PE-43. A missing System Settings row is written again with Administrator as its writer

- **Status:** approved — decided by the supervisor on the owner's behalf (CONFIGURATION
  spec decision 11; `temp` A-92 item 1.2, Codex R-26; no screen shows the row's writer);
  built in `368d30f`, recorded with this entry
- **Where:** `configuration/models.py` `SystemSettings.load_or_create`, reached by the
  boot call (`GET /api/v1/boot/`) and any other caller of `load_or_create`, when the row
  is missing (a test database, a restored backup)
- **Old backend:** `SystemSettings.load()` saves the new row with no user given
  (`backend/frappe_platform/models.py:1806-1826`), so its `owner` and `modified_by` are
  the caller's, from the request's current user (`backend/frappe_core/models.py:258-284`),
  which is `Guest` on the guest boot call
- **backend_v2:** the row's `owner` and `modified_by` are `Administrator`, whoever's
  request found the row missing; its values are the same, from `FRAPPE_SYSDEFAULTS`
- **Why:** `backend_v2` passes the user as an argument (S16) and the boot call is a
  guest's, so there is no signed-in caller to stamp. The row normally comes from the data
  migration, which stamps Administrator too (`configuration/migrations/0002_system_settings_row.py:30-32`)
- **Recorded by:** the four small fixes (`rebuild/fixes-r24-r27`), 29 Nov 2026

### PE-44. A notification's recipient may not readdress it

- **Status:** approved — decided by the supervisor on the owner's behalf (`temp` A-95,
  DECISIONS 76: it follows upstream where the port left the check out); built in `4cbefa0`,
  NOTIFICATIONS milestone 1
- **Where:** every `backend_v2` notification update route, at present
  `PATCH /api/v1/notifications/<name>/` (old `PUT /api/resource/CRM Notification/<name>`)
- **Old backend:** the recipient of a notification may update any field a client may
  write, `to_user` included, to another user (`backend/frappe_core/views.py:202-232` checks the
  stored row; CRM Notification registers no destination fields)
- **backend_v2:** the recipient may update their notification, but an update that
  readdresses it to someone else is refused with 403 "Not permitted to move CRM
  Notification there" (the resource's `reference_fields` check, AS_BUILT §2 "Writing a row
  rule"); Administrator and System Manager may update any notification, `to_user`
  included, as before
- **Why:** upstream checks write permission on the updated in-memory document before
  writing (`version-15:frappe/model/document.py:380-405`), and its rule allows a recipient
  only their own (`crm/fcrm/doctype/crm_notification/crm_notification.py:45-58`)
- **Recorded by:** the NOTIFICATIONS spec, 30 Nov 2026

### PE-45. A user named in a notification cannot be deleted

- **Status:** approved — decided by the supervisor on the owner's behalf (`temp` A-96,
  DECISIONS 78: it follows upstream); built in `4cbefa0`, NOTIFICATIONS milestone 1
- **Where:** `DELETE /api/v1/users/<name>/`, and every delete door that runs the
  static-link check on a User
- **Old backend:** deleting a user deletes the notifications addressed to them and the
  ones they sent (`to_user` and `from_user` are CASCADE,
  `backend/crm_app/models/metadata.py:173-185`)
- **backend_v2:** a user who is the recipient or the sender of any notification cannot be
  deleted until those notifications are deleted; the refusal is 417 `LinkExistsError`
  "You can disable this User instead of deleting it." (`core/delete.py`, User having
  `enabled`). A user named in none is deleted as before
- **Why:** upstream's `to_user` and `from_user` are Link fields to User and CRM
  Notification is not in `ignore_links_on_delete`, so its delete refuses
  (`crm/fcrm/doctype/crm_notification/crm_notification.json`, `crm/hooks.py`)
- **Recorded by:** the NOTIFICATIONS spec, 30 Nov 2026

### PE-46. A ToDo an Assignment Rule creates on a User save has no assigner

- **Status:** approved — decided by the supervisor on the owner's behalf (`temp` A-102,
  DECISIONS 80: no client can see it); to be built in ASSIGNMENTS
- **Where:** the assignment engine's save hook on User (`activities` `ActivitiesConfig.ready()`),
  for an Assignment Rule whose document type is User
- **Old backend:** the ToDo's `assigned_by`, `owner` and `modified_by` are the user who
  saved the User (`backend/frappe_core/assignment.py:194-210`, from the request's current
  user)
- **backend_v2:** the ToDo's `assigned_by` is empty, and its `owner` and `modified_by`
  are Administrator, who saves a row that has no actor (`activities/assignment.py`
  `assign_to_user`): `backend_v2`'s User keeps no writer stamp (`modified_by`), and the
  hook's actor is the saved row's writer stamp (specs/ASSIGNMENTS.md §5). No other user
  stands in as the assigner
- **Why:** the user is passed as an argument (S16) and a User save carries none to the
  signal. ToDo has no route, and the assignee's notification is raised only for CRM Lead,
  CRM Deal and CRM Task, so no answer and no notification shows the difference
- **Recorded by:** the ASSIGNMENTS spec, 30 Nov 2026

### PE-47. A notification's live event is sent when its save commits

- **Status:** approved by the owner, 30 Nov 2026 (`temp` DECISIONS 77, A-106); built with
  this entry
- **Where:** the `crm_notification` realtime event, sent when a CRM Notification is saved
  (`notifications/models.py` `CRMNotification.on_update`): every write of one, the bell's
  mark-as-read included; and, extended by the supervisor on the owner's behalf (`temp` A-162,
  ACTIVITIES milestone 4), a Comment's `docinfo_update` and the queued `modified` bump of its
  lead or deal (`activities/signals.py`), which `backend/` sends inside the save
  (`backend/crm_app/async_signals.py:68-120`); and, in ACTIVITIES milestone 5, a
  Communication's `docinfo_update` (`activities/signals.py` `on_communication_save`;
  `backend/crm_app/async_signals.py:202-205`). A communication's own write on its lead or
  deal (`modified` and `communication_status`, `:150-199`) is not an event and stays in the
  save, as `backend/`
- **Old backend:** publishes straight after the save, before any enclosing transaction
  commits (`backend/crm_app/models/metadata.py:219-222`), as upstream does at the port's
  base (`crm/fcrm/doctype/crm_notification/crm_notification.py:32`, `port-base`)
- **backend_v2:** publishes when the surrounding transaction commits
  (`transaction.on_commit`), at once outside a transaction. A client never receives the
  event for a write that rolled back, nor before the row can be read
- **Why:** upstream's current code publishes this event on commit (the `on_update`
  publish with `after_commit=True`, added in commit `328f20ef7`, 8 Oct 2026), and so does
  the framework's own bell (`version-15:frappe/desk/doctype/notification_log/notification_log.py:61`,
  `after_commit=True`). Bulk delete's `progress` and `msgprint` are not affected
- **Recorded by:** the publish-on-commit follow-up, 30 Nov 2026

### PE-48. A holiday list checks its dates and counts its holidays on save

- **Status:** approved — decided by the supervisor on the owner's behalf (`temp` A-109,
  DECISIONS 82, flagged for the owner: the old port left upstream's controller out); built in
  SLA milestone 1 (`sla/models.py`, `CRMHolidayList.validate`)
- **Where:** every save of a CRM Holiday List (`/api/v1/holiday-lists/...`: create and PATCH;
  old `/api/resource/CRM Holiday List`)
- **Old backend:** saves any dates and holidays, and keeps `total_holidays` as sent
  (`backend/crm_app/models/sla.py:34-46`: no controller logic)
- **backend_v2:** as upstream's `validate` (`crm/fcrm/doctype/crm_holiday_list/crm_holiday_list.py:33-35`,
  `:58-65`, `port-base`): a list whose From Date is after its To Date is refused with "To Date
  cannot be before From Date"; a holiday outside the range is refused with "The holiday on {0}
  is not between From Date and To Date" (the date in the System Settings format); and
  `total_holidays` is set to the number of holiday rows on every save. Upstream's
  `get_weekly_off_dates` is not ported: only upstream's Desk form calls it
- **Why:** the 29 Nov rule: where the old port left upstream out, follow upstream and record it
- **Recorded by:** the SLA spec, 30 Nov 2026

### PE-49. Reference data the SLA and SALES screens use needs a CRM role

- **Status:** approved — decided by the supervisor on the owner's behalf (`temp` A-110,
  DECISIONS 83, flagged for the owner); built in SLA milestone 1 for CRM Holiday List and
  CRM Communication Status (`sla/views.py`, the checks in `core/roles.py`), and in SALES milestone 1 (`sales/views.py`) for CRM Lead Status, CRM Deal Status, CRM Lead
  Source, CRM Lost Reason and CRM Product
- **Where:** `/api/v1/holiday-lists/...` and `/api/v1/communication-statuses/...` (and the SALES
  vocabularies' routes when built): list, create, read, PATCH, delete, `value/`, `search/`,
  `permissions/`, rename, and every other route that reads the list or the object rule (old
  `/api/resource/<doctype>`)
- **Old backend:** registers no rule for these doctypes: every signed-in user may do
  everything (`backend/crm_app/permissions/__init__.py`; `backend/tests/test_route_surface.py:51-52`)
- **backend_v2:** a caller with a CRM role (Sales User, Sales Manager, System Manager, or
  Administrator) may do everything; any other caller lists nothing and is refused every record
  action, as PE-29 does for the CONTACTS resources. Upstream's role tables grant the CRM roles.
  **CRM Lead Source follows upstream's split** (option B, the owner, 2 Dec 2026; `temp`
  A-152, L-11; built on `rebuild/crm-role-rule`): every CRM role reads, searches and sees
  share, print and email; only Sales Manager, System Manager and Administrator create, write,
  rename and delete (`crm_lead_source.json:39-70`). A Sales User's create is refused "Not
  permitted to create CRM Lead Source", her PATCH and delete "No permission for CRM Lead
  Source {name}", her rename "You need write permission on CRM Lead Source {name} to rename"
- **Why:** upstream protects these doctypes with role tables that neither Django backend has
  (CLAUDE.md rule 15); the same reading as PE-29, which names only the CONTACTS resources
- **Recorded by:** the SLA spec, 30 Nov 2026 (SALES extends it)

### PE-50. Leads and deals need a CRM role

- **Status:** approved by the owner (`temp\drafts\5_lists.md` §E, SALES row: "no CRM role, no
  access for Lead and Deal"; `temp` A-110); built in SALES milestones 4 (Lead) and 6 (Deal), `sales/permissions.py`
- **Where:** `/api/v1/leads/...` and `/api/v1/deals/...`: list, create, read, PATCH, delete,
  `value/`, `search/`, `permissions/`, rename, the shared bulk actions, export, linked
  documents, the list view, the lead and deal action routes, and realtime subscribe (old
  `/api/resource/CRM Lead`, `/api/resource/CRM Deal` and the method paths)
- **Old backend:** the hierarchy rule alone (`backend/crm_app/permissions/org_hierarchy.py:146-231`):
  any signed-in user sees the leads and deals they own or are assigned, and may create one
- **backend_v2:** a caller with no CRM role (Sales User, Sales Manager, System Manager, or
  Administrator) lists no lead or deal and is refused every record action and create; a caller
  with one gets exactly the old hierarchy rule
- **Why:** upstream protects Lead and Deal with role tables that neither Django backend has
  (CLAUDE.md rule 15); the same reading as PE-29 and PE-49
- **Recorded by:** the SALES spec, 30 Nov 2026

### PE-51. Saving a contact updates its deals' email and mobile number

- **Status:** approved by the owner (`specs/CONTACTS.md` §6 row E and A-48 "Carried forward":
  "the deal sync is SALES'"; `temp\drafts\5_lists.md` §E; `temp` A-110); built in SALES
  milestone 8 (`sales/signals.py`, `on_contact_save`)
- **Where:** every save of a Contact (`/api/v1/contacts/...` create and PATCH, and every
  server path that saves one)
- **Old backend:** a contact's save leaves the deals that name it unchanged
  (`backend/crm_app/models` has no such hook; `specs/CONTACTS.md` §5)
- **backend_v2:** as upstream's `update_deals_email_mobile_no` (`crm/api/contact.py:9-26`,
  `port-base`): each deal on which the contact is the primary row gets the contact's email and
  mobile number, written as upstream's `frappe.db.set_value`: no deal save or hook, the deal's
  `modified` and `modified_by` stamped with the contact's writer (v15 `database.py:769-778`,
  `:931-953`), whether or not that writer may read the deal; on a contact's create too
- **Why:** the owner's answer; upstream does it, and the deal list shows the primary contact's
  email and mobile from the deal's own columns
- **Recorded by:** the SALES spec, 30 Nov 2026

### PE-52. A status change log row keeps its identity when the status changes again

- **Status:** approved — decided by the supervisor on the owner's behalf (`temp` A-123,
  DECISIONS 85, flagged); built in SALES milestone 3
- **Where:** the `status_change_log` rows of a CRM Lead (and of a CRM Deal, milestone 5),
  written by every save that changes the status; read inline with the record
- **Old backend:** each change rebuilds the whole table: every row is deleted and written
  again (`backend/crm_app/models/core_sales.py:320-373`, `frappe_core/children.py:221-250`), so
  every earlier row gets a new `name` and the current user's `owner`, `creation` and
  `modified`
- **backend_v2:** the open row is updated in place (its `to`, `to_date`, `duration`,
  `log_owner`, and `modified` by the saving user) and one row is appended; every earlier row
  keeps its `name`, `owner`, `creation` and `modified`. The values the screens show (`from`,
  `to`, the dates, the duration) are the same
- **Why:** this is upstream's behaviour: it changes the last log row in place and appends one
  (`crm/fcrm/doctype/crm_status_change_log/crm_status_change_log.py:67-78`, `port-base`), and
  the framework's parent save keeps existing child rows, deleting only those no longer in the
  document and updating the rest (`version-15:frappe/model/document.py:471-501`; a row is
  inserted only when new, `base_document.py:618-619`). The old port's wholesale replacement
  is the difference (sources read by the supervisor, `temp` A-123)
- **Recorded by:** the SALES milestone 3 review (Codex R-42), 30 Nov 2026

### PE-53. `like` and `not like` on a Link column compare its stored name

- **Status:** approved — decided by the supervisor on the owner's behalf (`temp` A-132,
  DECISIONS 88, flagged); built in SALES milestone 6 (`core/filters.py`)
- **Where:** every list, link-search and list-view filter with `like` or `not like` on a Link
  column, on every resource (first met in the Deal link search, whose `SEARCH_FIELD` is the
  `organization` Link)
- **Old backend:** answers a server error for a `like` on a Link column
- **backend_v2:** `like` matches the text of the linked record's name the column stores, as
  upstream's SQL `LIKE` on the column does; `not like` follows upstream's
  `ifnull(column, '')`: an empty Link counts as '', so it is left out when the pattern matches
  '' (`%`) and kept otherwise (`%text%`)
- **Why:** replaces a crash with upstream's answer; no client depends on the error
- **Recorded by:** the SALES milestone 6 review (Codex R-46), 1 Dec 2026

---

### PE-54. `get_single_value` has no REST form for a doctype that is not a settings record

- **Status:** approved — decided by the supervisor on the owner's behalf (`temp` A-149,
  DECISIONS 89, flagged); recorded in SALES milestone 12 (no code: the route never existed)
- **Where:** the old `frappe.client.get_single_value` called with a doctype that is not a
  settings record (`12_settings_singletons.http` 1.13 asks it about CRM Lead)
- **Old backend:** answers 417 "<DocType> is not a single DocType"
  (`backend/crm_app/api/client.py:278-280`)
- **backend_v2:** `GET /api/v1/<settings>/value/` is the only form of the call, so a doctype
  that is not a settings record has no URL to ask it at; a resource's own `value/` is
  `get_value`, another call. The `.http` block is marked not served
- **Why:** the REST API names the settings record in the URL; no client asks a non-settings
  doctype for its single value
- **Recorded by:** the SALES milestone 12 review (Codex R-52), 2 Dec 2026

### PE-55. The open ACTIVITIES resources need a CRM role

- **Status:** approved — decided by the supervisor on the owner's behalf (`temp` A-155,
  DECISIONS 91, flagged for the owner); built with each resource in ACTIVITIES milestones 1
  (Task), 2 (Note), 3 (Call Log and the phone lookups), 9 (Email Template), 10 (the rules
  summary) and 11 (Tag)
- **Where:** `/api/v1/tasks/...`, `/api/v1/notes/...`, `/api/v1/call-logs/...` (every route,
  the shared actions, the list view and the call-log actions), `/api/v1/tags/...`,
  `/api/v1/email-templates/...` (with `render/`), `GET /api/v1/telephony/contact-by-number/`,
  `GET /api/v1/telephony/record-by-number/`, `GET /api/v1/assignment-rules/summary/` (old
  `/api/resource/<doctype>` for those doctypes, `crm.integrations.api.get_contact_by_phone_number`,
  `get_contact_lead_or_deal_from_number`, `crm.api.assignment_rule.get_assignment_rules_list`)
- **Old backend:** registers no rule for CRM Task, FCRM Note or CRM Call Log, and the phone
  lookups and the rules summary check nothing (`backend/crm_app/permissions/__init__.py`;
  `backend/crm_app/integrations/api.py:177-187`; `backend/crm_app/api/assignment_rule.py:16-29`):
  every signed-in user may use them. Tag: every signed-in user reads, writes and creates;
  delete is Administrator or System Manager (`permissions/metadata_docs.py:166-180`). Email
  Template: every signed-in user reads; create, write and delete are Administrator or System
  Manager (`permissions/platform_docs.py:189-212`)
- **backend_v2:** a caller with a CRM role (Sales User, Sales Manager, System Manager, or
  Administrator) gets exactly the old rule above; any other caller lists nothing and is refused
  every record action, create and method route. **Who is refused that was let in before:**
  - Task, Note, Call Log, the phone lookups, the rules summary: any signed-in user without a CRM
    role (`backend/`). Upstream's role tables already give Task, Note and Call Log only to the
    three CRM roles (`crm_task.json:99-134`, `fcrm_note.json:58-93`, `crm_call_log.json:168-203`),
    so for these three v2 matches upstream's audience.
  - Tag: upstream's `All` (read, write, create; `frappe/desk/doctype/tag/tag.json:23-45`,
    version-15) and `backend/`'s any signed-in user, without a CRM role.
  - Email Template: upstream's Desk User (read; `email_template.json:66-81`, version-15) and
    `backend/`'s any signed-in user, without a CRM role.
- **Not here:** Comment, Communication and File keep the old rule: they follow their parent,
  whose Lead or Deal rule already asks for a CRM role (PE-50), and a file attached to nothing
  stays its owner's, so a user without a CRM role can still upload their own picture.
- **Rows that follow a parent inherit its v2 rule** (`temp` A-162): a Comment, Communication or
  File on an organization (PE-29), a vocabulary row (PE-49), a task, note or call log (this
  entry) is out of reach of a caller without a CRM role, as the parent is. A comment on a task
  is listed only when the task is: v2 compares the task's integer key as text, where `backend/`
  left integer-keyed parents out of the list rule (`attachments.py:83-88`), so its list agrees
  with the record rule.
- **Task, Note and Call Log never follow their parent:** a caller with a CRM role reads and
  writes them whatever lead or deal they name, as upstream and `backend/`.
- **Why:** upstream protects these doctypes with role tables that neither Django backend has
  (CLAUDE.md rule 15); the same reading as PE-29, PE-49 and PE-50
- **Recorded by:** the ACTIVITIES spec, 3 Dec 2026

### PE-56. The phone lookups answer a missing or all-digit number instead of failing

- **Status:** approved — decided by the supervisor on the owner's behalf (`temp` A-163,
  DECISIONS 93; it only replaces a 500); built in ACTIVITIES milestone 3
- **Where:** `GET /api/v1/telephony/contact-by-number/` (`phone_number`) and
  `GET /api/v1/telephony/record-by-number/` (`number`) (old
  `crm.integrations.api.get_contact_by_phone_number`, `get_contact_lead_or_deal_from_number`)
- **Old backend:** a missing input is a `TypeError` in the dispatcher, a 500
  (`backend/frappe_core/whitelist.py:75-92`); a query value of digits only (`9876543210`) is
  JSON-decoded to an integer, which `phonenumbers` cannot parse, a 500 too
  (`backend/frappe_core/query.py:47-59`, `backend/crm_app/integrations/phone.py:102-128`)
- **backend_v2:** only those two change. A missing number answers `{"mobile_no": null}` /
  `[null, null]`, the answer for a number nobody has; a query value of digits only is read as
  the text the client sent, so the digits are looked up (`activities/views.py`
  `_number_input`). Every other value keeps the old decoding: `null` is None, a quoted
  number is unquoted
- **Why:** a crash is not an answer a client can act on; the screens send `+`-prefixed numbers,
  so no screen sees a difference
- **Recorded by:** the ACTIVITIES milestone 3 build, 3 Dec 2026

### PE-57. `uploader-defaults/` answers without a `doctype`

- **Status:** approved — decided by the supervisor on the owner's behalf (`temp` A-165; it only
  replaces a 500, as PE-61 for `get_chart`'s `type`); built in ACTIVITIES milestone 6
- **Where:** `GET /api/v1/files/uploader-defaults/` (old `crm.api.get_file_uploader_defaults`)
- **Old backend:** `doctype` is a required argument the function never reads; without it the
  dispatcher's call raises on the missing argument, a 500 (`backend/frappe_core/whitelist.py:75-92`,
  `backend/crm_app/api/misc.py:159-172`)
- **backend_v2:** `doctype` is accepted and not required; with or without it the answer is the
  old constant
- **Why:** a crash is not an answer; the file picker always sends the doctype, so no screen
  sees a difference
- **Recorded by:** the ACTIVITIES milestone 6 build, 3 Dec 2026

### PE-58. `delete-attachment/` without `file_url` deletes nothing

- **Status:** approved — decided by the supervisor on the owner's behalf (`temp` A-168,
  DECISIONS 95; it only replaces a 500, as PE-57); ACTIVITIES milestone 7
- **Where:** `POST /api/v1/<resource>/<name>/delete-attachment/` (old `crm.api.delete_attachment`)
- **Old backend:** `file_url` is a required argument; the dispatcher calls the function with
  only the keys sent, so without it the call raises on the missing argument, a 500
  (`backend/frappe_core/whitelist.py:75-92`, `backend/frappe_core/method_views.py:63`,
  `backend/crm_app/api/misc.py:126-127`)
- **backend_v2:** the same checks in the same order (a missing record or a refused write, 403
  "You don't have permission to delete this attachment"), then nothing is deleted and the
  answer is null. An explicit empty `file_url` is the old filter, as sent
- **Why:** a crash is not an answer; the attachment list always sends the URL
  (`frontend/src/composables/useAttachments.js:35-41`), so no screen sees a difference
- **Recorded by:** the ACTIVITIES milestone 7 build, 3 Dec 2026

### PE-59. `comments/` without `content` saves an empty comment

- **Status:** approved — decided by the supervisor on the owner's behalf (`temp` A-169; it only
  replaces a 500, as PE-57); ACTIVITIES milestone 8
- **Where:** `POST /api/v1/leads/<name>/comments/`, `POST /api/v1/deals/<name>/comments/` (old
  `crm.api.comment.add_comment`)
- **Old backend:** `content` is a required argument; the dispatcher calls the function with
  only the keys sent, so without it the call raises on the missing argument, a 500
  (`backend/frappe_core/whitelist.py:75-92`, `backend/frappe_core/method_views.py:63`,
  `backend/crm_app/api/comment.py:118-123`)
- **backend_v2:** the same checks in the same order (the record, then write on it), then the
  comment is saved with empty content and its data answered, as for an explicit `""`
- **Why:** a crash is not an answer; the comment box always sends `content`
  (`frontend/src/components/CommunicationArea.vue:237-242`), so no screen sees a difference
- **Recorded by:** the ACTIVITIES milestone 8 build, 3 Dec 2026

### PE-60. CRM Dashboard follows upstream's role table; Administrator is let in by name

- **Status:** approved — decided by the supervisor on the owner's behalf (`temp` A-156,
  DECISIONS 92, flagged), agreed by the owner on 3 Dec 2026; built in DASHBOARD milestones 1
  (the resource), 2 (`charts/<name>/`) and 6 (`dashboard/`, `reset-to-default/`)
- **Where:** `/api/v1/dashboards/...` (every route: list, create, read, PATCH, delete, `value/`,
  `search/`, `permissions/`, `rename/`, `upload/`, `delete-attachment/`, `assigned-users/`),
  `GET /api/v1/dashboard/`,
  `GET /api/v1/dashboard/charts/<name>/`, `POST /api/v1/dashboard/reset-to-default/` (old
  `/api/resource/CRM Dashboard`, `frappe.client.set_value` and `rename_doc` on it,
  `crm.api.dashboard.get_dashboard`, `get_chart`, `reset_to_default`)
- **Old backend:** registers no rule for CRM Dashboard (`backend/tests/test_route_surface.py:53`,
  reviewed-open "chart definitions, not data"): every signed-in user may list, read, create,
  change, delete and rename one through the generic routes; the shipped screen offers Edit
  and Save only to a System Manager (`frontend/src/pages/Dashboard.vue:14-39`). `get_dashboard`
  and `get_chart` need System Manager, Sales Manager or Sales User, and `reset_to_default`
  System Manager (`backend/crm_app/api/dashboard.py:sales_user_only`, `reset_to_default`);
  roles are the user's groups, so the literal Administrator account without a System Manager
  group is refused all three (`backend/frappe_platform/models.py:295-304`)
- **Upstream:** `crm_dashboard.json:62-95`: System Manager and Sales Manager read, create, write
  and delete; Sales User reads; Administrator holds every permission
- **backend_v2:**
  - CRM Dashboard: a Sales User reads (list, read, `value/`, `search/`, `permissions/`);
    Sales Manager, System Manager and Administrator also create, change, delete and rename; a
    caller with no CRM role lists nothing and is refused every record action and create
    (`core/roles.py`).
  - `dashboard/` and `charts/<name>/`: a CRM role, or Administrator by name; the figures are
    then the old backend's for that caller (a System Manager without a sales role still gets
    every figure, where upstream refuses).
  - `reset-to-default/`: a System Manager, or Administrator by name.
- **Who is refused that was let in before:** on CRM Dashboard, a signed-in user without a CRM
  role (every route), and a Sales User creating, changing, deleting or renaming one. **Who is
  let in that was refused before:** the literal Administrator account without a System Manager
  group, on the three method routes, as upstream
- **Why:** upstream protects the doctype with a role table that neither Django backend has
  (CLAUDE.md rule 15; the reading of PE-29, PE-49, PE-50 and PE-55); Administrator holds every
  role upstream
- **Recorded by:** the DASHBOARD spec, 5 Dec 2026

### PE-61. `charts/<name>/` answers without a `type`

- **Status:** approved — decided by the supervisor on the owner's behalf (`temp` A-156), agreed
  by the owner on 3 Dec 2026; built in DASHBOARD milestone 2
- **Where:** `GET /api/v1/dashboard/charts/<name>/` (old `crm.api.dashboard.get_chart`)
- **Old backend:** `get_chart(name, type, ...)` takes `type` as a required argument and never
  reads it (`backend/crm_app/api/dashboard.py:get_chart`); the dispatcher calls the function
  with only the keys sent, so a request without it raises on the missing argument, a 500
  (`backend/frappe_core/whitelist.py:75-92`, `backend/frappe_core/method_views.py:63`)
- **backend_v2:** `type` is accepted as a query input and not required; a request without it
  answers as one with it. `name` moves into the URL (S7)
- **Why:** a crash is not an answer (the kind of PE-57 to PE-59); the screen always sends `type`
- **Recorded by:** the DASHBOARD spec, 5 Dec 2026

### PE-62. The timeline's field label is the DocField's label

- **Status:** approved — decided by the supervisor on the owner's behalf (`temp` A-169; the
  owner's rule of 29 Nov 2026: follow upstream where the port got it wrong); ACTIVITIES milestone 8
- **Where:** `GET /api/v1/leads/<name>/activities/`, `GET /api/v1/deals/<name>/activities/`
  (old `crm.api.activities.get_activities`), each field-change entry's `data.field_label`
- **Old backend:** the old model field's `verbose_name`, which no tracked field sets, so
  Django's default, the name with spaces ("deal value")
  (`backend/crm_app/api/activities.py:190-199`)
- **Upstream:** the DocField's `label`, else the field name (`crm/api/activities.py:79`, `:220`)
- **backend_v2:** as upstream, from the field metadata (`configuration.field_meta`): "Deal
  Value", "Annual Revenue"
- **Why:** the timeline is read by people; the old text was a porting slip
- **Recorded by:** the ACTIVITIES milestone 8 build, 3 Dec 2026

### PE-63. `communications/send-email/` needs a CRM role

- **Status:** approved — decided by the supervisor on the owner's behalf (`temp` A-172,
  DECISIONS 98; flagged for the owner); ACTIVITIES milestone 9
- **Where:** `POST /api/v1/communications/send-email/` (old
  `frappe.core.doctype.communication.email.make` called without `doctype` and `name`)
- **Old backend:** a send that names no record asks nothing
  (`backend/crm_app/api/communication.py:121-123`), as upstream
  (`version-15:frappe/core/doctype/communication/email.py:84-85`)
- **backend_v2:** a caller with a CRM role (Sales User, Sales Manager, System Manager or
  Administrator) records and sends as before; any other caller is refused 403 "Not permitted",
  with no row written and nothing sent
- **Why:** the send on a lead or deal already needs a CRM role through the record's rule (PE-50),
  and this is the same send through the same account; the CRM screens always name the lead or
  deal (`frontend/src/components/CommunicationArea.vue:206-229`), so no screen sees a difference
- **Recorded by:** the ACTIVITIES milestone 9 build, 3 Dec 2026

### PE-64. Three assignment routes answer a missing required input

- **Status:** approved — decided by the supervisor on the owner's behalf (`temp` A-173, DECISIONS 99); ACTIVITIES milestone 10
- **Where:** `POST /api/v1/leads/<name>/remove-assignments/`,
  `POST /api/v1/deals/<name>/remove-assignments/` (old `crm.api.doc.remove_assignments`,
  `assignees`); `POST /api/v1/leads/apply-assignment-rules/`,
  `POST /api/v1/deals/apply-assignment-rules/` (old
  `frappe.automation.doctype.assignment_rule.assignment_rule.bulk_apply`, `docnames`);
  `POST /api/v1/assignment-rules/<docname>/duplicate/` (old
  `crm.api.assignment_rule.duplicate_assignment_rule`, `new_name`)
- **Old backend:** each input is a required argument with no default
  (`backend/crm_app/api/doc.py:272-274`, `backend/crm_app/assignment_rules.py:473`,
  `backend/crm_app/api/assignment_rule.py:33`); the dispatcher calls the function with only the
  keys sent, so without it the call raises on the missing argument, a 500
  (`backend/frappe_core/whitelist.py:75-92`, `backend/frappe_core/method_views.py:63`)
- **backend_v2:** `remove-assignments/` without `assignees` answers null before anything is
  asked, as it already does for an empty list (`doc.py:281-286`); `apply-assignment-rules/`
  without `docnames` applies nothing and answers null, as for an empty list; `duplicate/` without
  `new_name` keeps the old order (the source, then create) and is then refused as
  `POST /api/v1/assignment-rules/` refuses a rule with no name (417), with nothing written
- **Why:** a crash is not an answer (the kind of PE-57 to PE-59, each of which replaces a 500);
  the screens always send the input
  (`assignees`: `frontend/src/components/AssignToBody.vue:195-201`,
  `frontend/src/components/Modals/AssignmentModal.vue:149-154`, the latter only when the list is
  not empty; `new_name`: `frontend/src/components/Settings/AssignmentRules/AssignmentRuleListItem.vue:149-156`;
  no screen calls `bulk_apply`), so no screen sees a difference
- **Recorded by:** the ACTIVITIES milestone 10 build, 3 Dec 2026

### PE-65. A NUL byte in a file address is a path no file has

- **Status:** approved — decided by the supervisor on the owner's behalf; the owner asked for
  the fix (`temp` A-182)
- **Where:** `GET /files/<path>` and `GET /private/files/<path>` (old
  `backend/frappe_core/file_views.py:public_file`, `private_file`)
- **Old backend:** `path_for_url` resolves the path and catches only `OSError`
  (`backend/frappe_platform/files.py:89-92`); a NUL byte either makes `Path.resolve` raise
  `ValueError` or, where it does not, reaches the File query on `/private/files/`, which
  PostgreSQL refuses (`private_file`, `backend/frappe_core/file_views.py:95-96`): a 500 either way
- **backend_v2:** `path_for_url` (`activities/files.py`) treats a path holding a NUL byte as one
  it does not serve, before any read or query, so `/files/...` answers 404 and
  `/private/files/...` 403 "You don't have permission to access this file", the answers each
  folder already gives such a path
- **Why:** a crash is not an answer (the kind of PE-57 to PE-59); no screen builds such an
  address
- **Recorded by:** the upload and replay fixes, 3 Dec 2026

### PE-66. The dashboard's refusals use upstream's sentences

- **Status:** approved — decided by the owner, 5 Dec 2026 (`temp` A-195, DECISIONS 101)
- **Where:** `GET /api/v1/dashboard/`, `GET /api/v1/dashboard/charts/<name>/`,
  `POST /api/v1/dashboard/reset-to-default/` (old `crm.api.dashboard.get_dashboard`, `get_chart`,
  `reset_to_default`)
- **Old backend:** both refusals answer 403 "Not permitted", title "Not Permitted"
  (`backend/crm_app/api/dashboard.py:sales_user_only`, `reset_to_default`)
- **Upstream:** the reads' `sales_user_only` throws "You are not permitted to access this
  resource.", title "Not Allowed" (`crm/utils/__init__.py:127-141`); `reset_to_default` calls
  `frappe.only_for("System Manager", True)` (`crm/api/dashboard.py:21`), which throws "This action
  is only allowed for <strong>System Manager</strong>", title "Not Permitted" (version-15
  `frappe/__init__.py:947-969`, `bold` at `:2360-2361`)
- **backend_v2:** answers upstream's two sentences and titles, 403 and `PermissionError` as before.
  Who is let in does not change (PE-60). The phone lookups and the other CRM-role refusals keep
  "Not permitted"
- **Why:** the port shortened upstream's user-facing text; the owner chose upstream's
- **Recorded by:** the owner's decision after the DASHBOARD build, 5 Dec 2026

### PE-67. Twilio's call webhooks answer TwiML as XML

- **Status:** approved by the owner (13 Dec 2026); first decided by the supervisor (`temp` A-196);
  INTEGRATIONS int-2
- **Where:** `POST /api/v1/webhooks/twilio/voice/`, `POST /api/v1/webhooks/twilio/incoming-call/`
  (old `crm.integrations.twilio.api.voice`, `twilio_incoming_call_handler`)
- **Old backend:** 200 with JSON, `{"message": "<the TwiML as text>"}`
  (`backend/crm_app/integrations/twilio/handler.py:303-373`, `backend/frappe_core/method_views.py:63-74`)
- **Upstream:** 200, `text/xml`, the TwiML itself (`crm/integrations/twilio/api.py:53-83`)
- **backend_v2:** as upstream; the TwiML's own content stays the old backend's
- **Why:** Twilio reads the answer as instructions for the call and expects TwiML, not JSON
- **Recorded by:** the INTEGRATIONS spec, 12 Dec 2026

### PE-68. The WhatsApp rows carry the keys the screen reads

- **Status:** approved by the owner (13 Dec 2026); first decided by the supervisor (`temp` A-204);
  INTEGRATIONS int-7
- **Where:** `GET /api/v1/leads/<name>/whatsapp-messages/`, `GET
  /api/v1/deals/<name>/whatsapp-messages/` (old `crm.api.whatsapp.get_whatsapp_messages`)
- **Old backend:** nineteen stored fields, and `reply_to_message` and `reply_to_from` on a reply
  (`backend/crm_app/integrations/whatsapp/api.py:33-39`, `:117-186`)
- **Upstream:** the same nineteen, and `template_name`, `header`, `footer`, `reaction`, `from_name`,
  `reply_message`, `reply_to`, `reply_to_type`, `reply_to_from` where they apply
  (`crm/api/whatsapp.py:186-252`)
- **backend_v2:** upstream's keys and conditions; `reply_to_message` goes. WhatsApp Templates are not
  ported, so `template_name` never occurs and `header` and `footer` are empty
  (`backend_v2/specs/INTEGRATIONS.md` §5 has each key's rule)
- **Why:** the screen reads upstream's keys (`frontend/src/components/Activities/WhatsAppArea.vue:5-168`,
  `WhatsAppBox.vue:4-21`), and no screen reads `reply_to_message`
- **Recorded by:** the INTEGRATIONS spec, 12 Dec 2026

### PE-69. Four credentials are stored when sent

- **Status:** approved — decided by the owner (`temp` A-197); the Lead Sync Source token by the
  supervisor on the owner's behalf (`temp` A-204; flagged for the owner); INTEGRATIONS int-1, int-5
- **Where:** `PATCH /api/v1/twilio-settings/` (`auth_token`, `api_secret`), `PATCH
  /api/v1/exotel-settings/` (`api_token`), `POST /api/v1/lead-sync-sources/` and `PATCH
  /api/v1/lead-sync-sources/<name>/` (`access_token`)
- **Old backend:** the four are left out of every serializer, so a value sent is discarded
  (`backend/frappe_core/serializers.py:250-257`, `backend/crm_app/api/client.py:298-324`)
- **backend_v2:** a manager (Sales Manager, System Manager, Administrator by name) may send them; the
  value is stored encrypted and as sent, and never answered to anyone. Empty or null keeps the
  stored one. Over 140 characters is refused as PE-30 refuses it, except `access_token`, which has
  no limit in either system. Every other field of the three keeps the old visibility and writing;
  a Facebook Page's own token is written by the fetch alone (PE-77)
- **Why:** without this the two settings screens and the lead-sync form cannot save what they ask for
- **Recorded by:** the INTEGRATIONS spec, 12 Dec 2026

### PE-70. WhatsApp notifications go through the notification service

- **Status:** approved by the owner (13 Dec 2026); first decided by the supervisor (`temp` A-204);
  INTEGRATIONS int-7
- **Where:** the notifications an Incoming WhatsApp Message creates
- **Old backend:** writes a row for every assignee directly, with the message in `reference_*` and the
  record in `notification_type_*` (`backend/crm_app/integrations/whatsapp/signals.py:75-123`)
- **Upstream:** `notify_user`, with the message as the notification's subject and the record as where
  it leads (`crm/api/whatsapp.py:61-90`)
- **backend_v2:** as upstream, through `notifications.services.notify_user`: only an Incoming message
  that has a record; every assignee but the message's `owner`; `notification_type_doctype` and
  `notification_type_doc` name the message, `reference_doctype` and `reference_name` the record;
  nothing when the same notification already exists
- **Why:** the bell opens what `reference_*` names, which should be the lead or deal
- **Recorded by:** the INTEGRATIONS spec, 12 Dec 2026

### PE-71. The lead-sync defaults are upstream's

- **Status:** approved — decided by the owner (DECISIONS 110); INTEGRATIONS int-5
- **Where:** `POST /api/v1/lead-sync-sources/`, `POST /api/v1/failed-lead-sync-logs/`
- **Old backend:** `background_sync_frequency` and the log's `type` default to empty
  (`backend/crm_app/models/lead_syncing.py:114-193`)
- **Upstream:** "Hourly" and "Failure" (`lead_sync_source.json:77-82`, `failed_lead_sync_log.json:17-25`)
- **backend_v2:** upstream's two defaults. `enabled` stays off when not sent (upstream on), the rule for
  every integration; the screen always sends it on when it creates a source
  (`frontend/src/components/Settings/LeadSyncing/LeadSyncSourceForm.vue:256`)
- **Why:** a source saved without a frequency would never be on any schedule
- **Recorded by:** the INTEGRATIONS spec, 12 Dec 2026

### PE-72. One source per Facebook Lead Form

- **Status:** approved — decided by the owner (DECISIONS 110); INTEGRATIONS int-5
- **Where:** `POST /api/v1/lead-sync-sources/`, `PATCH /api/v1/lead-sync-sources/<name>/`
- **Old backend:** the check for another enabled source exists and no save calls it
  (`backend/crm_app/models/lead_syncing.py:146-171`); a form may be shared
- **Upstream:** the check runs on every save and refuses an enabled source whose form another enabled
  source uses (`crm/lead_syncing/doctype/lead_sync_source/lead_sync_source.py:33-49`), and the field
  is unique whatever `enabled` says (`lead_sync_source.json:54-58`)
- **backend_v2:** both. Enabled against enabled: 417 "A lead sync source is already enabled for this
  Facebook Lead Form!". Any other second source on a form: 417, `UniqueValidationError`, "Facebook
  Lead Form must be unique". Any number of sources may have no form
- **Why:** two sources on one form fetch the same leads. The old test that let a disabled source
  share a form (`backend/tests/test_facebook_lead_sync.py:555-562`) is ported with the opposite
  expectation
- **Recorded by:** the INTEGRATIONS spec, 12 Dec 2026

### PE-73. A lead the database already holds is logged "Duplicate"

- **Status:** approved — decided by the owner (DECISIONS 110); INTEGRATIONS int-6
- **Where:** the Facebook lead sync's Failed Lead Sync Log rows
- **Old backend:** a lead refused by the database's unique rule on form and lead id is logged
  "Failure" with a traceback (`backend/crm_app/integrations/facebook/sync.py:170-198`)
- **Upstream:** logs a unique refusal "Duplicate", as it does a duplicate it finds itself
  (`crm/lead_syncing/doctype/lead_sync_source/facebook.py:51-64`)
- **backend_v2:** as upstream, for the unique refusal only; any other database refusal stays a Failure
- **Why:** the log's type tells a manager whether there is anything to retry
- **Recorded by:** the INTEGRATIONS spec, 12 Dec 2026

### PE-74. Administrator by name passes WhatsApp's role check

- **Status:** approved by the owner (14 Dec 2026); first decided by the supervisor (`temp` A-204);
  INTEGRATIONS int-7
- **Where:** the WhatsApp conversation routes (old `crm.api.whatsapp.get_whatsapp_messages`,
  `create_whatsapp_message`, `send_whatsapp_template`, `react_on_whatsapp_message`)
- **Old backend:** refuses the literal Administrator only when the account has none of System Manager,
  Sales Manager and Sales User; a default-seeded Administrator passes as a System Manager
  (`backend/crm_app/integrations/whatsapp/api.py:66-74`)
- **backend_v2:** also admits Administrator by account name. Read on the record is still asked
- **Why:** Frappe gives Administrator every role (version-15 `frappe/permissions.py:500-507`), and v2
  admits it by name everywhere else (PE-60)
- **Recorded by:** the INTEGRATIONS spec, 12 Dec 2026

### PE-75. Twilio's call times are converted

- **Status:** approved by the owner (13 Dec 2026); first decided by the supervisor (`temp` A-196);
  INTEGRATIONS int-2
- **Where:** `POST /api/v1/webhooks/twilio/recording/`, `POST /api/v1/webhooks/twilio/call-status/`
  (old `crm.integrations.twilio.api.update_recording_info`, `update_call_status_info`)
- **Old backend:** Twilio's `start_time` and `end_time` ("Tue, 31 Aug 2010 20:36:29 +0000") go to the
  call log as text, which its date columns refuse, so the recording or the status is not written: a
  500 (`backend/crm_app/integrations/twilio/handler.py:376-399`,
  `backend/crm_app/integrations/call_log.py:182-201`)
- **backend_v2:** the two are converted to dates with their time zone; one that cannot be read is
  left out and the rest is written
- **Why:** a crash is not an answer (the kind of PE-57 to PE-59), and the call log keeps its recording
- **Recorded by:** the INTEGRATIONS spec, 12 Dec 2026

### PE-76. "Sync Now" and "Retry Sync" are served

- **Status:** approved — decided by the owner (DECISIONS 110); the flag's refusal by the supervisor on
  the owner's behalf (`temp` A-205, DECISIONS 113); INTEGRATIONS int-6
- **Where:** `POST /api/v1/lead-sync-sources/<name>/sync/`, `POST
  /api/v1/failed-lead-sync-logs/<name>/retry/` (upstream's document methods `sync_leads`, `retry_sync`)
- **Old backend:** serves neither
- **Upstream:** `crm/lead_syncing/doctype/lead_sync_source/lead_sync_source.py:56-69`,
  `crm/lead_syncing/doctype/failed_lead_sync_log/failed_lead_sync_log.py:25-40`
- **backend_v2:** managers (Sales Manager, System Manager, Administrator by name); 403 for anyone else.
  With `ENABLE_FACEBOOK_LEAD_SYNC` off, 403 "Facebook lead sync is not enabled for this deployment.",
  title "Not Permitted". `sync/` without a form is 417 "Please select a lead gen form before
  syncing!"; else the sync is queued on `long` whatever the source's `enabled` says, and the answer
  is null. `retry/` is 417 "Can't retry sync for this without source!" or "Not implemented yet!"
  (a source that is not Facebook's), and the source's form is not asked for, as upstream; else it creates the lead, sets the log to "Synced" and answers
  the lead. A retry that fails changes nothing: the lead's own refusal, or, for a duplicate, 417
  with `exc_type` `DuplicateLeadError` and no sentence of its own, as upstream
- **Why:** the two buttons exist on the lead-sync screens. Upstream's developer mode, which runs
  `sync_leads` at once and shows its errors, has no counterpart in v2, so `sync/` is always queued
- **Recorded by:** the INTEGRATIONS spec, 12 Dec 2026

### PE-77. A new lead sync source fetches its pages and forms

- **Status:** approved — decided by the owner (DECISIONS 110); INTEGRATIONS int-5
- **Where:** `POST /api/v1/lead-sync-sources/` with an `access_token`
- **Old backend:** holds the fetch and never calls it (`backend/crm_app/integrations/facebook/sync.py:249-325`)
- **Upstream:** before the source is saved, asks Facebook for the account, its pages and each page's
  forms, and stores the new ones (`crm/lead_syncing/doctype/lead_sync_source/lead_sync_source.py:51-54`,
  `facebook.py:142-217`)
- **backend_v2:** as upstream, with `ENABLE_FACEBOOK_LEAD_SYNC` on; off, the source is stored and
  nothing is fetched. A page or form already stored is left as it is. The account request refused:
  417 "Please check your access token"; no account in its answer: 417 "Invalid access token provided
  for Facebook."; a later request failing: 500 with the server's plain error page, as upstream
  leaves it untranslated. Any failure stores nothing, the source included. An update never fetches.
  Every page of Facebook's answers is read (upstream asks once), and a question's label and key
  are kept whole (the old columns hold 280 and 140 characters)
- **Why:** the page and the form are chosen from what this stores
- **Recorded by:** the INTEGRATIONS spec, 12 Dec 2026

### PE-78. Saving the Twilio settings sets the account up

- **Status:** approved — decided by the owner (`temp` A-197); INTEGRATIONS int-4
- **Where:** `PATCH /api/v1/twilio-settings/`, `POST /api/v1/twilio-settings/fetch-applications/`
  (upstream's `validate`, `on_update` and the document method `fetch_applications`)
- **Old backend:** stores the fields; does not serve `fetch_applications`
- **Upstream:** `crm/fcrm/doctype/crm_twilio_settings/crm_twilio_settings.py:32-125`
- **backend_v2:** as upstream, with `ENABLE_TWILIO` on and an `account_sid`: the account is checked
  (417 "Invalid Account SID or Auth Token."), the row saved, an API key named "Frappe CRM" created
  when the row has none or the SID changed (417 "Twilio API credential creation error."), the TwiML
  app found or created (asked for by name, as upstream, and the name compared here too, which is
  v2's: Twilio does not say how its filter matches), the account checked again and its apps' names stored. A failure rolls the
  row back; a key or an app already created at Twilio stays there. A failed request for the apps is
  not translated, as upstream: 500. With the flag off, or no SID, the PATCH only stores, as the old
  backend. `twilio_apps` is text of any length (the old column holds 280 characters, about ten
  names; Twilio allows a thousand applications). The second route does the last part alone, for the managers, and answers null; with the
  flag off, 417 "Twilio configuration is missing"
- **Why:** calling from the browser needs the key and the app, and the settings screen has no field
  for either
- **Recorded by:** the INTEGRATIONS spec, 12 Dec 2026

### PE-79. The call status is also sent to the call

- **Status:** approved — decided by the owner (`temp` A-197); the answer when the sending fails by the
  supervisor on the owner's behalf (`temp` A-205; flagged for the owner); INTEGRATIONS int-2
- **Where:** `POST /api/v1/webhooks/twilio/call-status/` (old
  `crm.integrations.twilio.api.update_call_status_info`)
- **Old backend:** publishes `twilio_call_status` on its own live channel, which no screen reads
  (`backend/crm_app/integrations/twilio/handler.py:423-455`)
- **Upstream:** sends the same six fields to Twilio as a user-defined message on the parent call
  (`crm/integrations/twilio/api.py:158-182`), which the call screen listens for
  (`frontend/src/components/Telephony/TwilioCallUI.vue:395-404`); a failure to send is raised
- **backend_v2:** both, the message sent once. When sending fails it is logged and the webhook still
  answers `{"ok": true}`
- **Why:** the call screen shows the status. The log already holds it when the message is sent, so an
  error answer would report a webhook that did its work as failed
- **Recorded by:** the INTEGRATIONS spec, 12 Dec 2026

### PE-80. An imported Link to DocType names a doctype the rebuild declares

- **Status:** approved by the owner (14 Dec 2026); first decided on the owner's behalf (6 Dec 2026;
  `temp` A-201, DECISIONS 108; Codex R-77b finding 1); built in DATA_IMPORT di-1, recorded in di-2
- **Where:** the Data Import parser (`core/data_import/importer.py:_link_exists`), behind
  `POST`/`PATCH /api/v1/data-imports/` (`payload_count`) and `GET
  /api/v1/data-imports/<name>/preview/`; a column whose field is a Link to DocType (CRM Task's
  and CRM Call Log's `reference_doctype`)
- **Old backend:** a value passes when the old doctype registry holds it
  (`backend/crm_app/data_import/importer.py:105-110`), which includes doctypes the rebuild has
  not built, such as ERPNext CRM Settings
- **backend_v2:** a value passes when it names a doctype the rebuild declares
  (`core.doctypes.declared_doctypes()`); any other gets the column's "The following values do
  not exist for DocType: …" warning and the row's "Value … missing for DocType" warning, and the
  cell is dropped, as for a value no registry holds. The same for every caller who may import
  (System Manager, Administrator by name)
- **Why:** an imported record cannot name a doctype the rebuild does not have, and a frozen copy
  of the old registry's names would go stale as units are built
- **Recorded by:** A-201, after the di-1/di-2 review

### PE-81. The import template refuses a missing or unusable `doctype`

- **Status:** approved by the owner (13 Dec 2026); first decided on the owner's behalf (12 Dec
  2026; `temp` A-202, DECISIONS 109; Codex R-78b1 finding 1): a crash replaced by a proper answer;
  built in DATA_IMPORT di-4
- **Where:** `GET /api/v1/data-imports/template/` (old
  `frappe.core.doctype.data_import.data_import.download_template`)
- **Old backend:** `doctype` is a required argument (`backend/crm_app/api/data_import.py:27-33`),
  so a request without it fails when its inputs are bound, a 500, for every signed-in caller; a
  JSON list or object sent as `doctype` fails in the importable check (`:40`), a 500 for an importer
- **backend_v2:** a System Manager, or Administrator by name, gets the refusal the old backend
  gives any other doctype that cannot be imported: 403, `PermissionError`, title "Not Permitted",
  "{doctype} is not available for data import" with the value as that sentence shows it. A
  `doctype` not sent reads "None is not available for data import", the old answer to an explicit
  `null`; a list reads "['CRM Task'] is not available for data import". Every other caller gets
  403 "Not permitted" first, as for any other input
- **Why:** the caller is told which input is wrong
- **Recorded by:** A-202, after the di-3/di-4 review

### PE-82. Call recordings have a route

- **Status:** approved — decided by the owner (`temp` A-197); its path by the supervisor on the owner's
  behalf (`temp` A-205, DECISIONS 113); its limits (DECISIONS 118) confirmed by the owner (14 Dec
  2026); INTEGRATIONS int-9
- **Where:** `GET /private/files/call-recordings/<call log>/`, outside `/api/v1/` (upstream
  `crm.integrations.api.get_recording_url`); a call log's `recording_url_path`
- **Old backend:** answers a `recording_url_path` naming a path it does not serve
  (`backend/crm_app/api/call_log.py:43-46`)
- **Upstream:** streams the provider's recording after the read check on the call log
  (`crm/integrations/api.py:168-299`)
- **backend_v2:** as upstream, for a caller who may read the call log, with upstream's checks on the
  recording's address at every hop (`backend_v2/specs/INTEGRATIONS.md` §5);
  `recording_url_path` names this route. Four things are v2's (`temp` A-211, DECISIONS 118): the
  provider's credentials are sent to the provider's own host only, over HTTPS, and any other public
  address is fetched without them; the answer is `audio/...` or `video/...` as sent, else
  `audio/mpeg`, with `X-Content-Type-Options: nosniff`; a provider that refuses or cannot be
  reached is 404 "Recording URL not found", logged with the call's name (upstream: an error); and
  the sound is passed on as it arrives, not read to its end first
- **Why:** the two players are audio elements, which carry the cookie the frontend keeps for
  `/private/files` and no header (`frontend/src/auth/tokens.js:46-62`), so the route stands under
  that path and the screens do not change
- **Recorded by:** the INTEGRATIONS spec, 12 Dec 2026

### PE-83. ERPNext is not built

- **Status:** approved — decided by the owner (DECISIONS 111); INTEGRATIONS int-0
- **Where:** ERPNext CRM Settings, CRM Product Sync Issue, the nine
  `crm.fcrm.doctype.erpnext_crm_settings.erpnext_crm_settings.*` paths, the deal hook, the
  reconciliation, the events `crm_customer_created` and `crm_product_sync_complete`; `.http`
  `12` 0.8, 0.9, 3.5 to 3.7, 4.3
- **Old backend:** serves them, off unless `ENABLE_ERPNEXT` (`backend/crm_app/integrations/erpnext/`)
- **backend_v2:** serves none of them; a request answers the 404 of any unknown URL. Deal's
  `erpnext_customer` and Product's `erpnext_item_code` stay as fields
- **Why:** the owner does not expect to use ERPNext; it can be its own unit if that changes. The
  settings screen already hides it (`frontend/src/components/Settings/Settings.vue:241-259`)
- **Recorded by:** the INTEGRATIONS spec, 12 Dec 2026

### PE-84. A synced lead resolves its Link answers

- **Status:** approved by the owner (13 Dec 2026); first decided by the supervisor (`temp` A-205,
  DECISIONS 113); INTEGRATIONS int-6
- **Where:** the Facebook lead sync and `retry/`, for a form question mapped to `lead_owner`, `source`,
  `status`, `industry`, `territory` or `lost_reason`
- **Old backend:** gives the model the answer as text, which a foreign key refuses, so the lead is
  logged as a Failure (`backend/crm_app/integrations/facebook/sync.py:133-188`)
- **Upstream:** sets the answer by name; a missing record is refused by the link check; `source` is
  then always "Facebook" (`crm/lead_syncing/doctype/lead_sync_source/facebook.py:41-58`)
- **backend_v2:** the lead is written through its serializer: an answer naming a record is linked, one
  naming none is the serializer's refusal, logged as that lead's Failure. `source` is always
  "Facebook". An answer mapped to `lead_owner` that names a user wins; otherwise Administrator. The
  lead's save hooks run as before
- **Why:** the mapping screen offers these fields, and upstream accepts them
- **Recorded by:** the INTEGRATIONS spec, 12 Dec 2026

### PE-85. WhatsApp replies and reactions link without a provider id

- **Status:** approved by the owner (14 Dec 2026); first decided by the supervisor (`temp` A-205,
  DECISIONS 113); INTEGRATIONS int-7
- **Where:** `POST /api/v1/leads/<name>/whatsapp-messages/`, `POST
  /api/v1/deals/<name>/whatsapp-messages/` with `reply_to`, `POST
  /api/v1/whatsapp-messages/<name>/react/`, and the two lists that show them
- **Old backend:** a reply or reaction to a message with no `message_id` stores an empty reference and
  shows no original (`backend/crm_app/integrations/whatsapp/api.py:176-186`)
- **Upstream:** stores the same empty reference and shows the first row that also has no id
  (`crm/api/whatsapp.py:209-250`)
- **backend_v2:** `reply_to_message_id` holds the original's `message_id`, or its name when that is
  empty; the original is looked up by either, among the rows already collected for the record
- **Why:** no message gets a provider id here, because nothing is sent, and a reply should show what it
  answers
- **Recorded by:** the INTEGRATIONS spec, 12 Dec 2026

### PE-86. A missing WhatsApp input is named

- **Status:** approved by the owner (13 Dec 2026); first decided by the supervisor (`temp` A-205,
  DECISIONS 113); INTEGRATIONS int-7
- **Where:** `POST /api/v1/leads/<name>/whatsapp-template/`, `POST
  /api/v1/deals/<name>/whatsapp-template/` (`template`, `to`), `POST
  /api/v1/whatsapp-messages/<name>/react/` (`emoji`)
- **Old backend:** the three are required arguments, so a request without one fails when its inputs are
  bound, a 500 (`backend/crm_app/integrations/whatsapp/api.py:233-255`,
  `backend/frappe_core/method_views.py:57-64`)
- **backend_v2:** 417 "template is required", "to is required" or "emoji is required", before the flag
  and the access checks, as the old order. Only a key that is absent: one sent empty goes on as before
- **Why:** a crash is not an answer (the kind of PE-57 to PE-59); the screen always sends them
- **Recorded by:** the INTEGRATIONS spec, 12 Dec 2026

### PE-87. The scheduled lead sync writes as Administrator

- **Status:** approved by the owner (14 Dec 2026); first decided by the supervisor (`temp` A-205,
  DECISIONS 113); INTEGRATIONS int-6
- **Where:** `owner` and `modified_by` on what the six scheduled Facebook jobs write: the leads, their
  related rows, the Failed Lead Sync Logs
- **Old backend:** the jobs run with no user, so the rows are stamped Guest
  (`backend/crm_app/tasks.py:144-160`, `backend/frappe_core/session.py:24-34`)
- **backend_v2:** Administrator, as Frappe's scheduler. `sync/` and `retry/` write as the manager who
  called them. `lead_owner` is separate (PE-84)
- **Why:** it is the system's own work, and upstream stamps it so
- **Recorded by:** the INTEGRATIONS spec, 12 Dec 2026

### PE-88. WhatsApp conversations are on leads and deals only

- **Status:** approved by the owner (14 Dec 2026); first decided by the supervisor (`temp` A-205,
  DECISIONS 113); INTEGRATIONS int-7
- **Where:** `GET` and `POST .../whatsapp-messages/`, `POST .../whatsapp-template/` under `leads/<name>/`
  and `deals/<name>/` (old `crm.api.whatsapp.get_whatsapp_messages`, `create_whatsapp_message`,
  `send_whatsapp_template`)
- **Old backend:** takes any `reference_doctype` (`backend/crm_app/integrations/whatsapp/api.py:117-251`)
- **backend_v2:** the two records the tab is on. A message on another record is read and written
  through `whatsapp-messages/`, under that resource's rule, as before
- **Why:** a REST route names its record (REBUILD_PLAN S6), and the screen uses only these two
- **Recorded by:** the INTEGRATIONS spec, 12 Dec 2026

### PE-89. Facebook paging stays on Facebook's host

- **Status:** approved by the owner (14 Dec 2026); first decided by the supervisor (`temp` A-205,
  DECISIONS 113); INTEGRATIONS int-6
- **Where:** the Facebook lead sync's and the fetch's next-page requests
- **Old backend:** requests the next-page address the answer names
  (`backend/crm_app/integrations/facebook/graph.py:95-102`)
- **backend_v2:** requests it when its host is `graph.facebook.com`. Any other is not requested and
  counts as a failed request: in a sync the source fails, with no lead of that run written and
  `last_synced_at` unmoved; in the fetch the create is refused as PE-77 says
- **Why:** v2 sends a source's token to Facebook's API host only
- **Recorded by:** the INTEGRATIONS spec, 12 Dec 2026

### PE-90. An opt-in for Twilio's signature behind a proxy

- **Status:** approved by the owner (14 Dec 2026); first decided by the supervisor (`temp` A-204,
  A-205); INTEGRATIONS int-2
- **Where:** the four `POST /api/v1/webhooks/twilio/...` routes
- **Old backend:** checks the signature over the address the server sees
  (`backend/crm_app/integrations/twilio/handler.py:46-102`)
- **backend_v2:** the same, unless `TRUST_PROXY_SSL_HEADER` is on in the environment; then the address
  is `https` when the proxy's `X-Forwarded-Proto` says so. Off by default
- **Why:** Twilio signs the `https` address it called, and a proxy that ends TLS passes the request on
  as `http`. Only a deployment whose proxy always sets that header itself turns it on
- **Recorded by:** the INTEGRATIONS spec, 12 Dec 2026

### PE-91. CRM Telephony Agent needs a CRM role

- **Status:** approved by the owner (14 Dec 2026); first decided by the supervisor (`temp` A-206,
  DECISIONS 114); INTEGRATIONS int-1
- **Where:** `/api/v1/telephony-agents/...`, every route (old `/api/resource/CRM Telephony Agent`,
  `frappe.client.*`)
- **Old backend:** registers no rule (`backend/crm_app/permissions/__init__.py`): every signed-in user
  may do everything
- **Upstream:** System Manager, Sales Manager and Sales User (`crm_telephony_agent.json:103-139`)
- **backend_v2:** those three roles and Administrator read, create, change, rename and delete; any
  other account lists nothing and is refused every record action.
  `POST /api/v1/telephony/default-medium/` stays open to any signed-in account, which writes its own
  row only
- **Why:** upstream protects the doctype with a role table that neither Django backend has; the same
  reading as PE-49 and PE-55
- **Recorded by:** INTEGRATIONS int-1, 13 Dec 2026

### PE-92. An agent's number and its phone table stay in step

- **Status:** approved by the owner (14 Dec 2026); first decided by the supervisor (`temp` A-206,
  DECISIONS 114); INTEGRATIONS int-1
- **Where:** `POST /api/v1/telephony-agents/`, `PATCH /api/v1/telephony-agents/<name>/`
- **Old backend:** stores `mobile_no` and `phone_nos` as sent, each on its own
  (`backend/crm_app/models/telephony.py:261-284`)
- **Upstream:** its `validate` (`crm/fcrm/doctype/crm_telephony_agent/crm_telephony_agent.py:33-80`)
- **backend_v2:** as upstream: a changed `mobile_no` joins the table as its primary row and the number it
  replaces leaves; an agent with a number and no rows gets one; `mobile_no` is then the primary
  row's number, or empty when no row is primary; more than one primary row is 417 "Only one
  <strong>Mobile No</strong> can be set as primary."
- **Why:** `mobile_no` is the number calls ring, and the port missed the rule that sets it
- **Recorded by:** INTEGRATIONS int-1, 13 Dec 2026

### PE-93. `telephony/default-medium/` names a missing `medium`

- **Status:** approved by the owner (13 Dec 2026); first decided by the supervisor (`temp` A-206,
  DECISIONS 114); INTEGRATIONS int-1
- **Where:** `POST /api/v1/telephony/default-medium/` (old
  `crm.integrations.api.set_default_calling_medium`)
- **Old backend:** `medium` is a required argument, so a request without it fails when its inputs are
  bound, a 500 (`backend/crm_app/integrations/api.py:79-97`, `backend/frappe_core/method_views.py:57-64`)
- **backend_v2:** 417 "medium is required". Only a key that is absent: one sent empty clears the
  caller's default, as before
- **Why:** a crash is not an answer (the kind of PE-57 to PE-59); the screen always sends it
- **Recorded by:** INTEGRATIONS int-1, 13 Dec 2026

### PE-94. A provider's call by Administrator keeps its caller

- **Status:** approved by the owner (13 Dec 2026); first decided by the supervisor (`temp` A-207,
  DECISIONS 115); INTEGRATIONS int-2
- **Where:** the `caller` and `receiver` of a call log written by a Twilio or Exotel webhook, or by
  `POST /api/v1/telephony/exotel/calls/`
- **Old backend:** looks the user up in lower case only
  (`backend/crm_app/integrations/twilio/handler.py:_user`, `exotel/handler.py:_agent_user`), so
  "Administrator" is not found and the call has no caller
- **Upstream:** stores the name as it comes (`crm/integrations/twilio/twilio_handler.py:248-252`)
- **backend_v2:** looks for the name as it comes, then in lower case
- **Why:** the timeline shows who called
- **Recorded by:** INTEGRATIONS int-2, 13 Dec 2026

### PE-95. `telephony/exotel/calls/` names a missing `to_number`

- **Status:** approved by the owner (13 Dec 2026); first decided by the supervisor (`temp` A-208,
  DECISIONS 116); INTEGRATIONS int-3
- **Where:** `POST /api/v1/telephony/exotel/calls/` (old `crm.integrations.exotel.handler.make_a_call`)
- **Old backend:** `to_number` is a required argument, so a request without it fails when its inputs are
  bound, a 500 (`backend/crm_app/integrations/exotel/handler.py:225-278`,
  `backend/frappe_core/method_views.py:57-64`)
- **backend_v2:** 417 "to_number is required", before anything else is asked. Only a key that is
  absent: one sent empty goes on as before
- **Why:** a crash is not an answer (the kind of PE-57 to PE-59); the screen always sends it
- **Recorded by:** INTEGRATIONS int-3, 13 Dec 2026

### PE-98. An Exotel event's values stay as they were sent

- **Status:** approved by the owner (13 Dec 2026); first decided by the supervisor (`temp` A-209);
  INTEGRATIONS int-3
- **Where:** `GET` and `POST /api/v1/webhooks/exotel/`, for values in the query string or a JSON body
  (old `crm.integrations.exotel.handler.handle_request`): the live event `exotel_call` and the call log
- **Old backend:** reads each query value as JSON (`backend/frappe_core/method_views.py:_build_payload`),
  so a number with no plus sign, `9876543210`, becomes an integer in the event, and the lookup of who
  is calling, which reads text, does not find it
- **Upstream:** text, as sent
- **backend_v2:** text, as sent; the call is linked to the contact, lead or deal the number belongs to.
  In a JSON body too: a number as it was written, `true` and `false` as those words, null as empty.
  The key is checked before a POST's body is read, so a body that cannot be read is a 400 only with
  the right key; the old dispatcher read the body first
- **Why:** a phone number is not a number to count with, and a call from a known contact should say so
- **Recorded by:** INTEGRATIONS int-3, 13 Dec 2026

### PE-96. A later page that fails fails the Facebook sync

- **Status:** approved by the owner (14 Dec 2026); first decided by the supervisor (`temp` A-208,
  DECISIONS 116); INTEGRATIONS int-6
- **Where:** the Facebook lead sync, when a form's leads take more than one page
- **Old backend:** a later page that is refused or cannot be read ends the list; the leads before it are
  written and `last_synced_at` moves, so the rest are not asked for again
  (`backend/crm_app/integrations/facebook/graph.py:get_paged`). The same past 100 pages. Upstream reads
  one page
- **backend_v2:** the source fails as when the first page is refused: no lead of that run is written,
  `last_synced_at` stays, and the next run asks again. Past 100 pages (50,000 leads) what was read is
  written and `last_synced_at` stays, and the log warns with the source's name: until somebody acts,
  each run reads those pages again and logs their leads as duplicates
- **Why:** every lead a form collects arrives
- **Recorded by:** INTEGRATIONS int-6, 13 Dec 2026

### PE-97. The next Facebook sync starts where this one asked

- **Status:** approved by the owner (14 Dec 2026); first decided by the supervisor (`temp` A-208,
  DECISIONS 116); INTEGRATIONS int-6
- **Where:** a Lead Sync Source's `last_synced_at` after a sync
- **Old backend:** the time the batch ended (`backend/crm_app/integrations/facebook/sync.py:215-228`),
  as upstream (`crm/lead_syncing/doctype/lead_sync_source/facebook.py:120-126`): a lead sent between
  the request and that time is older than the next run's starting point
- **backend_v2:** the time just before the request. A lead near it may be read twice, and the duplicate
  check answers that
- **Why:** every lead a form collects arrives
- **Recorded by:** INTEGRATIONS int-6, 13 Dec 2026

### PE-99. A name that reads as a number finds its document

- **Status:** approved by the owner (14 Dec 2026, DECISIONS 119); its scope by the supervisor
  (`temp` Q-154, A-220)
- **Where:** `GET /api/v1/<resource>/value/` with a document's bare name in `filters` (old
  `frappe.client.get_value`): a hash such as `9104086683`, or any CRM Task, which is named by a number
- **Old backend:** reads `filters` as JSON, so the name becomes a number: 400 "Unsupported filter
  shape: int", or `float`; `0` is no filter, so the first row the caller may read is answered
  (`backend/crm_app/api/client.py:237-243`, `frappe_core/query.py:47-59`, `filters.py:109`). `abc`
  asked of CRM Task is an unhandled `ValueError`: the key is a `BigAutoField`, which the list of types
  read as a number does not hold (`filters.py:348-357`, `:393-397`), so the text reaches the integer key
- **Upstream:** keeps the text when its JSON is a number and looks the document up by it
  (version-15 `frappe/utils/__init__.py:944-954`, `frappe/client.py:145-147`)
- **backend_v2:** as upstream, among the rows the caller may read; a name nothing has is `{}`, or
  null with `as_dict` false. On a resource named by a number, a text that is not
  that number as it is written (`1.5`, `012`, `abc`) is a name nothing has. An empty `filters` stays
  no filter, the first row the caller may read, as the old backend; upstream looks for an empty name
  and finds none. A name sent as JSON text, a filter, a boolean and null are read as before, and so
  are the `filters` of the list, `search/`, `export/` and `doctypes/search/`, as upstream's
- **Why:** it is the document's name, and the same request works for a name with a letter in it
- **Recorded by:** `rebuild/numeric-name-filter`, 14 Dec 2026

---

## Candidates — not exceptions yet

One candidate from `specs/KNOWN_ISSUES.md` §7, for ACTIVITIES: `assign_to.remove_multiple`
clears every assignee, where upstream's limit of 5 leaves the sixth. `backend/` clears every
displayed assignee (`backend/crm_app/api/client.py:607-610`, read for the ACTIVITIES spec), so
v2 keeps that as parity and no entry is proposed.
