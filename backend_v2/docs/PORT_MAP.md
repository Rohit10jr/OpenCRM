# Port map — every old endpoint and doctype, and where it goes

**Seeded on 2026-09-16** from `docs/ROUTES.md` (123 method paths, 58 doctypes) and the
`docs/http/*.http` files, by a one-off script. **Refreshed on 2026-11-12** against
`docs/ROUTES.md` at `main` `8f5ff1b` (134 method paths, 71 doctypes): the 24 rows `main`
added since are placed in units, and protections and declared fields changed since are
updated. **Maintained by hand from here on**: when a row moves, edit the row. Do not
regenerate it; that would erase the Status column.

This file is the **one home of per-row status**. Unit status lives in
`backend_v2/specs/README.md` and nowhere else.

**The rows are the old paths.** `backend_v2` serves REST routes under `/api/v1/` instead
(REBUILD_PLAN S6), each answering like the old path it replaces. **The route map** is
the **New route** column, giving each row its method, REST path and any reshaped input
(REBUILD_PLAN S7, S8), following the naming rules in REBUILD_PLAN S25. It is written a
unit at a time, before the unit's spec check: a method-path table without the column
belongs to a unit whose routes are not written yet, and its **New app** and **Unit**
columns say where the code will live.

**Paths are from the repository root.** The **Old source** column is the exception: it
is relative to `backend/`, and names the **function** (`crm_app/api/contact.py:create_new`),
not a line — line numbers drifted with every fix to `backend/`. A brief names the `main`
commit its reference was read at.

## How to use it

- **Building a unit:** your scope is every row under your unit's heading. **Old source**
  is the file to read in `backend/` (read-only) before writing the new code.
- **Carrying protections over:** **Old protection** and **Declared fields** are what the
  old backend enforces today. A doctype row is not `built` until each one is enforced in
  `backend_v2/`, or `backend_v2/docs/PARITY_EXCEPTIONS.md` has an entry saying why not.
  Declared fields: `S` sensitive (never on the wire, not selectable, not filterable),
  `E` encrypted at rest, `R` restricted to managers, `RO` readable but never writable.
- **Status values:** `—` not started · `built` code and its pytest tests are in place ·
  `parity` its `.http` blocks pass against `backend_v2` · `exception` differs on purpose,
  see `PARITY_EXCEPTIONS.md`.

---

## Routes that are not a dotted path or a doctype

| Route | New app | Unit | Status |
|---|---|---|---|
| `/api/resource/<DocType>` — list, create. Not served by `backend_v2`: replaced by each resource's collection route | each resource's app | each resource's unit | built |
| `/api/resource/<DocType>/<name>` — read, update, delete. Not served by `backend_v2`: replaced by each resource's document route | each resource's app | each resource's unit | built |
| `/api/method/crm.api.no_such_thing` → `/api/v1/no-such-thing/` — negative 404 case; neither route is served | config | FOUNDATION | built |
| `ws/realtime?token=<access>` — WebSocket, the same address (`config/routing.py`) | notifications | NOTIFICATIONS | built |
| `/files/<path>`, `/private/files/<path>` — the stored file URLs, unchanged and outside `/api/v1/` (stored in `File.file_url` and in note and comment HTML); `fid` an unchanged query input of the private route | activities | ACTIVITIES | built |
| `GET /private/files/call-recordings/<call log>/` — a call's recording, outside `/api/v1/`; a caller who may read the call log. Not in the old backend; upstream's `crm.integrations.api.get_recording_url` (PE-82; int-9) | integrations | INTEGRATIONS | built |
| `/admin/` — Django admin, not part of the contract | config | FOUNDATION | built |

## Models that are not doctypes

| Old model | What it is | New app | Unit | Status |
|---|---|---|---|---|
| `frappe_core.NamingSeriesCounter` | One counter row per resolved naming-series prefix | core | FOUNDATION | built |
| `frappe_platform.UserSettings` | Per-user list-view state behind `frappe.model.utils.user_settings.*` | configuration | CONFIGURATION | built |
| SimpleJWT `token_blacklist` tables | Rotated and logged-out refresh tokens | accounts | FOUNDATION | built |

---

## Which unit turns each `.http` file green

The files named here are the old ones in `docs/http/`; `backend_v2` runs their REST copies
in `backend_v2/http/`, generated from the route map (REBUILD_PLAN S9). A file can only pass in full once every unit it
touches is built. Touched units are found by scanning each file for method paths,
resource doctypes and `doctype` parameters, so treat this as a guide: a block can depend
on seed data from a unit the scan cannot see.

| File | Units it touches | Green once this unit is built |
|---|---|---|
| `00_walkthrough.http` | FOUNDATION, ACCOUNTS, CONFIGURATION, CONTACTS, SALES, ACTIVITIES | ACTIVITIES |
| `01_auth.http` | FOUNDATION, ACCOUNTS | ACCOUNTS |
| `02_resource_grammar.http` | FOUNDATION, CONTACTS, SALES | SALES |
| `03_leads.http` | FOUNDATION, CONFIGURATION, CONTACTS, SALES, ACTIVITIES | ACTIVITIES |
| `04_deals.http` | FOUNDATION, CONFIGURATION, SHARED_ACTIONS, CONTACTS, SALES | SALES |
| `05_contacts_organizations.http` | FOUNDATION, SHARED_ACTIONS, CONTACTS, SALES | SALES |
| `06_tasks_notes_calls.http` | FOUNDATION, CONFIGURATION, SHARED_ACTIONS, CONTACTS, SALES, ACTIVITIES | ACTIVITIES |
| `07_views_and_metadata.http` | FOUNDATION, CONFIGURATION, CONTACTS, SLA, SALES, ACTIVITIES | ACTIVITIES |
| `08_activities_comments_notifications.http` | FOUNDATION, NOTIFICATIONS, SALES, ACTIVITIES | ACTIVITIES |
| `09_users_and_invitations.http` | FOUNDATION, ACCOUNTS, CONFIGURATION, SALES, ACTIVITIES | ACTIVITIES |
| `10_dashboard.http` | FOUNDATION, DASHBOARD | DASHBOARD |
| `11_permissions_matrix.http` | FOUNDATION, ACCOUNTS, CONFIGURATION, SHARED_ACTIONS, SALES, ACTIVITIES, DASHBOARD | DASHBOARD |
| `12_settings_singletons.http` | FOUNDATION, CONFIGURATION, SALES, INTEGRATIONS | INTEGRATIONS |
| `13_bulk_and_misc.http` | FOUNDATION, ACCOUNTS, CONFIGURATION, SHARED_ACTIONS, CONTACTS, NOTIFICATIONS, SALES, ACTIVITIES | ACTIVITIES |
| `99_lockout.http` | FOUNDATION, ACCOUNTS | ACCOUNTS |

---

## FOUNDATION

### Doctypes (2)

The `User` row is ACCOUNTS' to build (`specs/ACCOUNTS.md` §1): its routes are written
here, and ACCOUNTS marks it built.

| DocType | Kind | Naming | Old protection | Declared fields | Old model | New route | New app | Status |
|---|---|---|---|---|---|---|---|---|
| User | main | default | ruled: list rule, object rule (`backend/crm_app/permissions/platform_docs.py:90-136`), enforced and tested on `/api/v1/users/` by ACCOUNTS | S: `password`, `last_login`, `groups`, `user_permissions`, `is_superuser`, `is_staff`, `reset_password_key`, `last_reset_password_key_generated_on`, `token_version`; RO: `enabled`, `user_type`, and `name` on update (PE-7, proposed) | `frappe_platform.User` | `GET /api/v1/users/`, `POST /api/v1/users/`, `GET /api/v1/users/value/`, `GET /api/v1/users/search/`, `POST /api/v1/users/search/`, `GET /api/v1/users/<name>/`, `PATCH /api/v1/users/<name>/`, `DELETE /api/v1/users/<name>/`, `GET /api/v1/users/<name>/permissions/`, `POST /api/v1/users/<name>/rename/`. `frappe.client.rename_doc` on `User` is not served, `POST /api/v1/users/upload/` (act-6b), `POST /api/v1/users/<name>/delete-attachment/` (act-7), `GET /api/v1/users/<name>/assigned-users/` (act-10) | accounts | built |
| Version | withheld | `Hash(10)` | withheld — `specs/UNROUTED_DOCTYPES.md` |  | `frappe_core.Version` | not served (withheld) | core | built |

### Method paths (12)

The eight `frappe.client.*` rows are the generic document calls. In `backend_v2` they
become the base ViewSet's CRUD, which every resource inherits, so their new routes are
each resource's own collection and document routes. FOUNDATION builds the base; each unit
proves it on its own resources, and writes their **New route** in its own rows.

The four auth routes serve one method each (REBUILD_PLAN S25 (6)). Inputs keep their
names: `usr`/`pwd` with the aliases `username`/`email`/`password`, and `refresh` with
the alias `refresh_token`, all in the body. The old paths also answered a second verb
(`logout` GET, `get_logged_user` POST); the new routes do not serve it.

| Dotted path | Verbs | Access | Old source | New route | New app | Status |
|---|---|---|---|---|---|---|
| `frappe.auth.get_logged_user` | GET/POST | auth | `frappe_core/api/auth.py:get_logged_user` | `GET /api/v1/auth/me/` | accounts | built |
| `frappe.client.delete` | DELETE/POST | auth | `crm_app/api/client.py:client_delete` | each resource's, in its unit | core | built |
| `frappe.client.get_doc_permissions` | GET/POST | auth | `crm_app/api/client.py:client_get_doc_permissions` | `GET /api/v1/<resource>/<name>/permissions/` | core | built |
| `frappe.client.get_list` | GET/POST | auth | `crm_app/api/client.py:client_get_list` | each resource's, in its unit | core | built |
| `frappe.client.get_single_value` | GET/POST | auth | `crm_app/api/client.py:client_get_single_value` | `GET /api/v1/<settings>/value/` (a settings record only; a doctype that is not one has no REST form, PE-54) | core | built |
| `frappe.client.get_value` | GET/POST | auth | `crm_app/api/client.py:client_get_value` | `GET /api/v1/<resource>/value/` | core | built |
| `frappe.client.get` | GET/POST | auth | `crm_app/api/client.py:client_get` | by `name`: each resource's, in its unit. By `filters`: **not served: no caller** (PE-3) | core | built |
| `frappe.client.insert` | POST | auth | `crm_app/api/client.py:client_insert` | each resource's, in its unit | core | built |
| `frappe.client.set_value` | POST/PUT | auth | `crm_app/api/client.py:client_set_value` | each resource's, in its unit | core | built |
| `login` | POST | guest | `frappe_core/api/auth.py:login` | `POST /api/v1/auth/login/` | accounts | built |
| `logout` | POST/GET | auth | `frappe_core/api/auth.py:logout` | `POST /api/v1/auth/logout/` | accounts | built |
| `token/refresh` | POST | guest | `frappe_core/api/auth.py:refresh_token` | `POST /api/v1/auth/token/refresh/` | accounts | built |

## ACCOUNTS

### Doctypes (2)

`User`'s row is under FOUNDATION; ACCOUNTS builds it. User Email moved to CONFIGURATION
with Email Account (`temp` A-21 D-D; agreed by the owner, 20 Nov 2026).

| DocType | Kind | Naming | Old protection | Declared fields | Old model | New route | New app | Status |
|---|---|---|---|---|---|---|---|---|
| CRM Invitation | main | `Hash(10)` | ruled: list rule, object rule; v2: create by System Manager or Administrator; `email` and `role` set once; `key`, `status`, `invited_by` set by the server (PE-8, owner 20 Nov 2026) | S: `key`; v2 RO: `status`, `invited_by` | `crm_app.CRMInvitation` | `GET /api/v1/invitations/`, `POST /api/v1/invitations/`, `GET /api/v1/invitations/value/`, `GET /api/v1/invitations/<name>/`, `PATCH /api/v1/invitations/<name>/`, `DELETE /api/v1/invitations/<name>/`, `GET /api/v1/invitations/<name>/permissions/`, `POST /api/v1/invitations/<name>/rename/`, `POST /api/v1/invitations/upload/` (act-6b), `POST /api/v1/invitations/<name>/delete-attachment/` (act-7), `GET /api/v1/invitations/<name>/assigned-users/` (act-10) | accounts | built |
| CRM Sales Hierarchy | main | `Hash(10)` | ruled: list rule, object rule |  | `crm_app.CRMSalesHierarchy` | `GET /api/v1/sales-hierarchies/`, `POST /api/v1/sales-hierarchies/`, `GET /api/v1/sales-hierarchies/value/`, `GET /api/v1/sales-hierarchies/<name>/`, `PATCH /api/v1/sales-hierarchies/<name>/`, `DELETE /api/v1/sales-hierarchies/<name>/`, `GET /api/v1/sales-hierarchies/<name>/permissions/`, `POST /api/v1/sales-hierarchies/upload/` (act-6b), `POST /api/v1/sales-hierarchies/<name>/delete-attachment/` (act-7), `GET /api/v1/sales-hierarchies/<name>/assigned-users/` (act-10) | accounts | built |

### Method paths (13)

Inputs keep their names. Only the user moves into the URL, for the two per-user role
actions (`user` in the old body, `<name>` in the new route). For a route served by `GET`
alone, an old `POST` body moves into the query string: a reshaped input
(`scripts/build_http_suite.py` does the same for the REST copy of each block).

| Dotted path | Verbs | Access | Old source | New route | New app | Status |
|---|---|---|---|---|---|---|
| `crm.api.accept_invitation` | GET/POST | guest | `crm_app/api/auth_pages.py:accept_invitation` | `POST /api/v1/auth/accept-invitation/` | accounts | built |
| `crm.api.auth.oauth_providers` | GET/POST | guest | `crm_app/api/auth.py:oauth_providers` | `GET /api/v1/auth/oauth-providers/` | accounts | built |
| `crm.api.get_user_signature` | GET/POST | auth | `crm_app/api/misc.py:get_user_signature` | `GET /api/v1/users/signature/` | accounts | built |
| `crm.api.invite_by_email` | GET/POST | auth | `crm_app/api/misc.py:invite_by_email` | `POST /api/v1/invitations/invite-by-email/` | accounts | built |
| `crm.api.session.get_user_info` | GET/POST | auth | `crm_app/api/session.py:get_user_info` | `GET /api/v1/users/info/`, `POST /api/v1/users/info/` (a list of up to 200 names) | accounts | built |
| `crm.api.session.get_users` | GET/POST | auth | `crm_app/api/session.py:get_users` | `GET /api/v1/users/directory/` | accounts | built |
| `crm.api.user.add_existing_users` | GET/POST | auth | `crm_app/api/user.py:add_existing_users` | `POST /api/v1/users/add-existing/` | accounts | built |
| `crm.api.user.change_password` | GET/POST | auth | `crm_app/api/user.py:change_password` | `POST /api/v1/auth/change-password/` | accounts | built |
| `crm.api.user.remove_crm_roles_from_user` | GET/POST | auth | `crm_app/api/user.py:remove_crm_roles_from_user` | `POST /api/v1/users/<name>/remove-crm-roles/` (`user` in the URL) | accounts | built |
| `crm.api.user.update_user_role` | GET/POST | auth | `crm_app/api/user.py:update_user_role` | `POST /api/v1/users/<name>/update-role/` (`user` in the URL) | accounts | built |
| `frappe.core.doctype.user.user.get_timezones` | GET/POST | auth | `crm_app/api/desk.py:get_timezones` | `GET /api/v1/users/timezones/` | accounts | built |
| `frappe.core.doctype.user.user.reset_password` | POST | guest | `crm_app/api/auth_pages.py:reset_password` | `POST /api/v1/auth/reset-password/` | accounts | built |
| `frappe.core.doctype.user.user.update_password` | POST | guest | `crm_app/api/auth_pages.py:update_password` | `POST /api/v1/auth/update-password/` | accounts | built |

## CONFIGURATION

### Doctypes (12)

| DocType | Kind | Naming | Old protection | Declared fields | Old model | New route | New app | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CRM Fields Layout | main | `Format('{dt}-{type}')` | ruled: list rule, object rule |  | `crm_app.CRMFieldsLayout` | `GET /api/v1/fields-layouts/`, `POST /api/v1/fields-layouts/`, `GET /api/v1/fields-layouts/value/`, `GET /api/v1/fields-layouts/<name>/`, `PATCH /api/v1/fields-layouts/<name>/`, `DELETE /api/v1/fields-layouts/<name>/`, `GET /api/v1/fields-layouts/<name>/permissions/`, `POST /api/v1/fields-layouts/<name>/rename/`, `POST /api/v1/fields-layouts/upload/` (act-6b), `POST /api/v1/fields-layouts/<name>/delete-attachment/` (act-7), `GET /api/v1/fields-layouts/<name>/assigned-users/` (act-10) | configuration | built |
| CRM Form Script | main | `Prompt()` | ruled: list rule, object rule |  | `crm_app.CRMFormScript` | `GET /api/v1/form-scripts/`, `POST /api/v1/form-scripts/`, `GET /api/v1/form-scripts/value/`, `GET /api/v1/form-scripts/<name>/`, `PATCH /api/v1/form-scripts/<name>/`, `DELETE /api/v1/form-scripts/<name>/`, `GET /api/v1/form-scripts/<name>/permissions/`, `POST /api/v1/form-scripts/<name>/rename/`, `POST /api/v1/form-scripts/upload/` (act-6b), `POST /api/v1/form-scripts/<name>/delete-attachment/` (act-7), `GET /api/v1/form-scripts/<name>/assigned-users/` (act-10) | configuration | built |
| CRM Global Settings | main | `Hash(10)` | reviewed-open — no secrets: holds only `dt`, `type` and a JSON blob. Upstream grants all three roles full CRUD (`crm_global_settings.json`), deliberately. Reproduced. |  | `crm_app.CRMGlobalSettings` | `GET /api/v1/global-settings/`, `POST /api/v1/global-settings/`, `GET /api/v1/global-settings/value/`, `GET /api/v1/global-settings/<name>/`, `PATCH /api/v1/global-settings/<name>/`, `DELETE /api/v1/global-settings/<name>/`, `GET /api/v1/global-settings/<name>/permissions/`, `POST /api/v1/global-settings/upload/` (act-6b), `POST /api/v1/global-settings/<name>/delete-attachment/` (act-7), `GET /api/v1/global-settings/<name>/assigned-users/` (act-10) | configuration | built |
| CRM View Settings | main | `AutoIncrement()` | ruled: list rule, object rule | RO: `user`, `public`, `is_standard`, `is_default` (PE-19, proposed) | `crm_app.CRMViewSettings` | `GET /api/v1/view-settings/`, `POST /api/v1/view-settings/`, `GET /api/v1/view-settings/value/`, `GET /api/v1/view-settings/<name>/`, `PATCH /api/v1/view-settings/<name>/`, `DELETE /api/v1/view-settings/<name>/`, `GET /api/v1/view-settings/<name>/permissions/`, `POST /api/v1/view-settings/upload/` (act-6b), `POST /api/v1/view-settings/<name>/delete-attachment/` (act-7), `GET /api/v1/view-settings/<name>/assigned-users/` (act-10) | configuration | built |
| Country | main | `FieldValue('country_name')` | ruled: list rule, object rule |  | `frappe_platform.Country` | `GET /api/v1/countries/`, `POST /api/v1/countries/`, `GET /api/v1/countries/value/`, `GET /api/v1/countries/search/`, `POST /api/v1/countries/search/`, `GET /api/v1/countries/<name>/`, `PATCH /api/v1/countries/<name>/`, `DELETE /api/v1/countries/<name>/`, `GET /api/v1/countries/<name>/permissions/`, `POST /api/v1/countries/upload/` (act-6b), `POST /api/v1/countries/<name>/delete-attachment/` (act-7), `GET /api/v1/countries/<name>/assigned-users/` (act-10) | configuration | built |
| Currency | main | `FieldValue('currency_name')` | ruled: list rule, object rule |  | `frappe_platform.Currency` | `GET /api/v1/currencies/`, `POST /api/v1/currencies/`, `GET /api/v1/currencies/value/`, `GET /api/v1/currencies/search/`, `POST /api/v1/currencies/search/`, `GET /api/v1/currencies/<name>/`, `PATCH /api/v1/currencies/<name>/`, `DELETE /api/v1/currencies/<name>/`, `GET /api/v1/currencies/<name>/permissions/`, `POST /api/v1/currencies/<name>/rename/`, `POST /api/v1/currencies/upload/` (act-6b), `POST /api/v1/currencies/<name>/delete-attachment/` (act-7), `GET /api/v1/currencies/<name>/assigned-users/` (act-10) | configuration | built |
| Email Account | main | `FieldValue('email_account_name')` | ruled: list rule, object rule | S: `password`, `api_secret`; E: `password`, `api_secret`; R: `smtp_server`, `smtp_port`, `email_server`, `incoming_port`, `login_id`, `domain`, `api_key`, `frappe_mail_site`, `signature`, `no_smtp_authentication`, `awaiting_password` | `frappe_platform.EmailAccount` | `GET /api/v1/email-accounts/`, `POST /api/v1/email-accounts/`, `GET /api/v1/email-accounts/value/`, `GET /api/v1/email-accounts/<name>/`, `PATCH /api/v1/email-accounts/<name>/`, `DELETE /api/v1/email-accounts/<name>/`, `GET /api/v1/email-accounts/<name>/permissions/`; `POST /api/v1/email-accounts/<name>/rename/` (decision 4: `POST` on the collection served, parity), `POST /api/v1/email-accounts/upload/` (act-6b), `POST /api/v1/email-accounts/<name>/delete-attachment/` (act-7), `GET /api/v1/email-accounts/<name>/assigned-users/` (act-10) | configuration | built |
| FCRM Settings | single | default | ruled: list rule, object rule | R: `access_key` | `crm_app.FCRMSettings` | `GET /api/v1/crm-settings/`, `PATCH /api/v1/crm-settings/`, `GET /api/v1/crm-settings/value/` (singleton, S25 (3)) | configuration | built |
| Language | main | `FieldValue('language_code')` | ruled: list rule, object rule |  | `frappe_platform.Language` | `GET /api/v1/languages/`, `POST /api/v1/languages/`, `GET /api/v1/languages/value/`, `GET /api/v1/languages/search/`, `POST /api/v1/languages/search/`, `GET /api/v1/languages/<name>/`, `PATCH /api/v1/languages/<name>/`, `DELETE /api/v1/languages/<name>/`, `GET /api/v1/languages/<name>/permissions/`, `POST /api/v1/languages/upload/` (act-6b), `POST /api/v1/languages/<name>/delete-attachment/` (act-7), `GET /api/v1/languages/<name>/assigned-users/` (act-10) | configuration | built |
| System Settings | single | default | ruled: list rule, object rule |  | `frappe_platform.SystemSettings` | `GET /api/v1/system-settings/`, `PATCH /api/v1/system-settings/`, `GET /api/v1/system-settings/value/` (singleton, S25 (3)) | configuration | built |
| CRM Dropdown Item | child | `Hash(10)` | n/a |  | `crm_app.CRMDropdownItem` | not served: rows of FCRM Settings (`dropdown_items`) | configuration | built |
| User Email | child | `Hash(10)` | n/a; `user_emails` on `User` is System Manager only (`PRIVILEGED_WRITE_FIELDS`) |  | `frappe_platform.UserEmail` | not served: rows of User (`user_emails`) | configuration (moved from ACCOUNTS, `temp` A-21 D-D; agreed by the owner, 20 Nov 2026) | built |

### Method paths (32)

Inputs keep their names. For a route served by `GET` alone, an old `POST` body moves
into the query string: a reshaped input (`scripts/build_http_suite.py` does the same
for the REST copy of each block). Only a view's name moves into the URL, for the
per-view calls that require it.

| Dotted path | Verbs | Access | Old source | New route | New app | Status |
| --- | --- | --- | --- | --- | --- | --- |
| `crm.api.doc.get_data` | GET/POST | auth | `frappe_core/api/doc.py:get_data` | `GET /api/v1/<resource>/list-view/`, `POST /api/v1/<resource>/list-view/` (a mixin each resource opts in to, S24; `doctype` leaves the input; PE-22) on leads, deals, contacts, organizations, tasks, call logs, notes, email templates; each lists its own on its row | configuration | built |
| `crm.api.doc.get_fields` | GET/POST | auth | `crm_app/api/doc.py:get_fields` | `GET /api/v1/meta/fields/` (`doctype` kept as input) | configuration | built |
| `crm.api.doc.get_filterable_fields` | GET/POST | auth | `crm_app/api/doc.py:get_filterable_fields` | `GET /api/v1/meta/filterable-fields/` (`doctype` kept as input) | configuration | built |
| `crm.api.doc.get_group_by_fields` | GET/POST | auth | `crm_app/api/doc.py:get_group_by_fields` | `GET /api/v1/meta/group-by-fields/` (`doctype` kept as input) | configuration | built |
| `crm.api.doc.get_quick_filters` | GET/POST | auth | `crm_app/api/doc.py:get_quick_filters` | `GET /api/v1/meta/quick-filters/` (`doctype` kept as input) | configuration | built |
| `crm.api.doc.sort_options` | GET/POST | auth | `crm_app/api/doc.py:sort_options` | `GET /api/v1/meta/sort-options/` (`doctype` kept as input) | configuration | built |
| `crm.api.doc.update_quick_filters` | GET/POST | auth | `crm_app/api/doc.py:update_quick_filters` | `POST /api/v1/meta/quick-filters/update/` (`doctype` kept as input) | configuration | built |
| `crm.api.exchange_rate.get_exchange_rate` | GET/POST | auth | `crm_app/api/exchange_rate.py:get_exchange_rate` | `GET /api/v1/exchange-rate/` | configuration | built |
| `crm.api.get_translations` | GET/POST | guest | `crm_app/api/misc.py:get_translations` | `GET /api/v1/translations/` | configuration | built |
| `crm.api.settings.create_email_account` | GET/POST | auth | `crm_app/api/settings.py:create_email_account` | `POST /api/v1/email-accounts/setup/` | configuration | built |
| `crm.api.views.get_views` | GET/POST | auth | `crm_app/api/views.py:get_views` | `GET /api/v1/views/` (`doctype` kept as input) | configuration | built |
| `crm.demo.api.clear_demo_data` | POST | auth | `crm_app/api/demo.py:clear_demo_data` | `POST /api/v1/demo/clear/` | configuration | built |
| `crm.fcrm.doctype.crm_fields_layout.crm_fields_layout.get_fields_layout` | GET/POST | auth | `crm_app/api/fields_layout.py:get_fields_layout` | `GET /api/v1/fields-layouts/layout/` (`doctype` kept as input) | configuration | built |
| `crm.fcrm.doctype.crm_fields_layout.crm_fields_layout.get_sidepanel_sections` | GET/POST | auth | `crm_app/api/fields_layout.py:get_sidepanel_sections` | `GET /api/v1/fields-layouts/sidepanel-sections/` (`doctype` kept as input) | configuration | built |
| `crm.fcrm.doctype.crm_fields_layout.crm_fields_layout.save_fields_layout` | POST | auth | `crm_app/api/fields_layout.py:save_fields_layout` | `POST /api/v1/fields-layouts/save/` (`doctype` kept as input) | configuration | built |
| `crm.fcrm.doctype.crm_view_settings.crm_view_settings.create_or_update_standard_view` | POST | auth | `crm_app/api/view_settings.py:create_or_update_standard_view` | `POST /api/v1/view-settings/standard-view/` | configuration | built |
| `crm.fcrm.doctype.crm_view_settings.crm_view_settings.create` | POST | auth | `crm_app/api/view_settings.py:create` | `POST /api/v1/view-settings/create-view/` | configuration | built |
| `crm.fcrm.doctype.crm_view_settings.crm_view_settings.delete` | POST/DELETE | auth | `crm_app/api/view_settings.py:delete` | `POST /api/v1/view-settings/<name>/delete-view/` (`name` in the URL) | configuration | built |
| `crm.fcrm.doctype.crm_view_settings.crm_view_settings.fetch_and_update_kanban_columns` | POST | auth | `crm_app/api/view_settings.py:fetch_and_update_kanban_columns` | `POST /api/v1/view-settings/<name>/kanban-columns/` (`name` in the URL) | configuration | built |
| `crm.fcrm.doctype.crm_view_settings.crm_view_settings.pin` | POST | auth | `crm_app/api/view_settings.py:pin` | `POST /api/v1/view-settings/<name>/pin/` (`name` in the URL) | configuration | built |
| `crm.fcrm.doctype.crm_view_settings.crm_view_settings.public` | POST | auth | `crm_app/api/view_settings.py:public` | `POST /api/v1/view-settings/<name>/public/` (`name` in the URL) | configuration | built |
| `crm.fcrm.doctype.crm_view_settings.crm_view_settings.set_as_default` | POST | auth | `crm_app/api/view_settings.py:set_as_default` | `POST /api/v1/view-settings/set-as-default/` (`name` optional, in the body) | configuration | built |
| `crm.fcrm.doctype.crm_view_settings.crm_view_settings.update` | POST/PUT | auth | `crm_app/api/view_settings.py:update` | `POST /api/v1/view-settings/update-view/` (the view, with its `name`, in the body) | configuration | built |
| `crm.www.crm.get_context_for_dev` | POST | guest | `crm_app/api/boot.py:get_context_for_dev` | `POST /api/v1/boot/` | configuration | built |
| `frappe.apps.get_apps` | GET/POST | auth | `crm_app/api/desk.py:get_apps` | `GET /api/v1/desk/apps/` | configuration | built |
| `frappe.desk.form.load.getdoctype` | GET/POST | auth | `crm_app/api/form_load.py:getdoctype` | `GET /api/v1/meta/doctype/` (`doctype` kept as input) | configuration | built |
| `frappe.integrations.frappe_providers.frappecloud_billing.current_site_info` | GET/POST | auth | `crm_app/api/desk.py:current_site_info` | `GET /api/v1/desk/site-info/` | configuration | built |
| `frappe.model.utils.user_settings.get` | GET/POST | auth | `crm_app/api/user_settings.py:get` | `GET /api/v1/user-settings/` (`doctype` kept as input) | configuration | built |
| `frappe.model.utils.user_settings.save` | GET/POST | auth | `crm_app/api/user_settings.py:save` | `POST /api/v1/user-settings/` (`doctype` kept as input) | configuration | built |
| `frappe.onboarding.get_onboarding_status` | GET/POST | auth | `crm_app/api/onboarding.py:get_onboarding_status` | `GET /api/v1/onboarding/status/` | configuration | built |
| `frappe.onboarding.update_user_onboarding_status` | GET/POST | auth | `crm_app/api/onboarding.py:update_user_onboarding_status` | `POST /api/v1/onboarding/status/` | configuration | built |
| `frappe.utils.telemetry.pulse.client.boot_config` | GET/POST | auth | `crm_app/api/desk.py:boot_config` | `GET /api/v1/desk/telemetry-config/` | configuration | built |

## SHARED_ACTIONS

The mixins live in `core` (REBUILD_PLAN S24); each resource opts in.

### Method paths (7)

| Dotted path | Verbs | Access | Old source | New route | New app | Status |
|---|---|---|---|---|---|---|
| `crm.api.doc.delete_bulk_docs` | GET/POST | auth | `crm_app/api/doc.py:delete_bulk_docs` | `POST /api/v1/<resource>/bulk-delete/` on leads, deals, contacts, organizations, tasks, call logs (`doctype` in the URL; `items`, `delete_linked` in the body; each item on its own, PE-40; GET 405) | core | built |
| `crm.api.doc.get_linked_docs_of_document` | GET/POST | auth | `crm_app/api/doc.py:get_linked_docs_of_document` | `GET /api/v1/<resource>/<name>/linked-documents/` on leads, deals, contacts, organizations, tasks, call logs (`doctype`, `docname` in the URL) | core | built |
| `crm.api.doc.remove_linked_doc_reference` | GET/POST | auth | `crm_app/api/doc.py:remove_linked_doc_reference` | `POST /api/v1/<resource>/<name>/linked-documents/` on leads, deals, contacts, organizations, tasks, call logs (`doctype`, `docname` in the URL; `items`, `remove_contact`, `delete` in the body; PE-26; built, see the note below) | core | — |
| `frappe.client.rename_doc` | POST | auth | `crm_app/api/client.py:client_rename_doc` | `POST /api/v1/<resource>/<name>/rename/` on each resource whose own row lists it (`doctype`, `old_name` in the URL; `new_name`, `merge` in the body; PE-5) | core | built |
| `frappe.desk.doctype.bulk_update.bulk_update.submit_cancel_or_update_docs` | POST | auth | `crm_app/api/bulk_update.py:submit_cancel_or_update_docs` | `POST /api/v1/<resource>/bulk-update/` on leads, deals, contacts, organizations, tasks (`doctype` in the URL; `docnames`, `action`, `data` in the body; `task_id` is not read; PE-6) | core | built |
| `frappe.desk.reportview.export_query` | GET/POST | auth | `crm_app/api/reportview.py:export_query` | `GET /api/v1/<resource>/export/`, `POST /api/v1/<resource>/export/` on leads, deals, contacts, organizations, tasks, call logs, notes (`doctype` in the URL; every other input unchanged) | core | built |
| `frappe.desk.search.search_link` | GET/POST | auth | `crm_app/api/client.py:search_link` | `GET /api/v1/doctypes/search/`, `POST /api/v1/doctypes/search/` (the `DocType` case; resource routes opt in separately) | core | built |

The `<resource>` rows above are patterns: each resource that opts in lists its concrete routes on its own row, and `tests/guards/test_route_map.py` checks those against the URLs served. CONFIGURATION owns the field labels and fieldtypes used by export headers.

`remove_linked_doc_reference` is built, and its Status stays `—` for `scripts/build_http_suite.py`: the old call names no source record, which the route needs (DECISIONS 73), so its blocks in `06_tasks_notes_calls.http` have no REST copy and stay marked as waiting.

## CONTACTS

### Doctypes (10)

| DocType | Kind | Naming | Old protection | Declared fields | Old model | New route | New app | Status |
|---|---|---|---|---|---|---|---|---|
| Address | main | controller (`<title>-<type>` + number) | ruled: list rule, object rule |  | `frappe_platform.Address` | `GET /api/v1/addresses/`, `POST /api/v1/addresses/`, `GET /api/v1/addresses/value/`, `GET /api/v1/addresses/search/`, `POST /api/v1/addresses/search/`, `GET /api/v1/addresses/<name>/`, `PATCH /api/v1/addresses/<name>/`, `DELETE /api/v1/addresses/<name>/`, `GET /api/v1/addresses/<name>/permissions/`, `POST /api/v1/addresses/<name>/rename/`, `POST /api/v1/addresses/upload/` (act-6b), `POST /api/v1/addresses/<name>/delete-attachment/` (act-7), `GET /api/v1/addresses/<name>/assigned-users/` (act-10) | contacts | built |
| CRM Industry | main | `FieldValue('industry')` | reviewed-open — reference data - industry vocabulary, shown on organisation forms; v2: a CRM role (PE-29, owner 20 Nov 2026) |  | `crm_app.CRMIndustry` | `GET /api/v1/industries/`, `POST /api/v1/industries/`, `GET /api/v1/industries/value/`, `GET /api/v1/industries/search/`, `POST /api/v1/industries/search/`, `GET /api/v1/industries/<name>/`, `PATCH /api/v1/industries/<name>/`, `DELETE /api/v1/industries/<name>/`, `GET /api/v1/industries/<name>/permissions/`, `POST /api/v1/industries/<name>/rename/`, `POST /api/v1/industries/upload/` (act-6b), `POST /api/v1/industries/<name>/delete-attachment/` (act-7), `GET /api/v1/industries/<name>/assigned-users/` (act-10) | contacts | built |
| CRM Organization | main | `FieldValue('organization_name')` | reviewed-open — upstream's role table gives every CRM role read, write, create and delete, and upstream adds no row-level hook (hooks.py). Holds shared customer organisations. v2: a CRM role on every route (PE-29). |  | `crm_app.CRMOrganization` | `GET /api/v1/organizations/`, `POST /api/v1/organizations/`, `GET /api/v1/organizations/value/`, `GET /api/v1/organizations/search/`, `POST /api/v1/organizations/search/`, `GET /api/v1/organizations/<name>/`, `PATCH /api/v1/organizations/<name>/`, `DELETE /api/v1/organizations/<name>/`, `GET /api/v1/organizations/<name>/permissions/`, `POST /api/v1/organizations/<name>/rename/`, `POST /api/v1/organizations/bulk-delete/`, `POST /api/v1/organizations/bulk-update/`, `GET /api/v1/organizations/<name>/linked-documents/`, `POST /api/v1/organizations/<name>/linked-documents/`, `GET /api/v1/organizations/export/`, `POST /api/v1/organizations/export/` (the shared actions, `CONTACTS.md` §8), `GET /api/v1/organizations/list-view/`, `POST /api/v1/organizations/list-view/` (the list view, milestone 7), `POST /api/v1/organizations/upload/` (act-6b), `POST /api/v1/organizations/<name>/delete-attachment/` (act-7), `GET /api/v1/organizations/<name>/assigned-users/` (act-10), `POST /api/v1/organizations/<name>/toggle-like/` (act-8) | contacts | built |
| CRM Territory | main | `FieldValue('territory_name')` | reviewed-open — reference data - territory tree, shown on lead and deal forms; v2: a CRM role (PE-29, owner 21 Nov 2026) |  | `crm_app.CRMTerritory` | `GET /api/v1/territories/`, `POST /api/v1/territories/`, `GET /api/v1/territories/value/`, `GET /api/v1/territories/search/`, `POST /api/v1/territories/search/`, `GET /api/v1/territories/<name>/`, `PATCH /api/v1/territories/<name>/`, `DELETE /api/v1/territories/<name>/`, `GET /api/v1/territories/<name>/permissions/`, `POST /api/v1/territories/<name>/rename/`, `POST /api/v1/territories/upload/` (act-6b), `POST /api/v1/territories/<name>/delete-attachment/` (act-7), `GET /api/v1/territories/<name>/assigned-users/` (act-10) | contacts (moved from SALES, owner, 20 Nov 2026: CRM Organization points at it) | built |
| Contact | main | controller (full name + `append_number_if_name_exists`) | ruled: list rule, object rule |  | `frappe_platform.Contact` | `GET /api/v1/contacts/`, `POST /api/v1/contacts/`, `GET /api/v1/contacts/value/`, `GET /api/v1/contacts/search/`, `POST /api/v1/contacts/search/`, `GET /api/v1/contacts/<name>/`, `PATCH /api/v1/contacts/<name>/`, `DELETE /api/v1/contacts/<name>/`, `GET /api/v1/contacts/<name>/permissions/`, `POST /api/v1/contacts/<name>/rename/`, `POST /api/v1/contacts/bulk-delete/`, `POST /api/v1/contacts/bulk-update/`, `GET /api/v1/contacts/<name>/linked-documents/`, `POST /api/v1/contacts/<name>/linked-documents/`, `GET /api/v1/contacts/export/`, `POST /api/v1/contacts/export/` (the shared actions, `CONTACTS.md` §8), `GET /api/v1/contacts/list-view/`, `POST /api/v1/contacts/list-view/` (the list view, milestone 7), `POST /api/v1/contacts/upload/` (act-6b), `POST /api/v1/contacts/<name>/delete-attachment/` (act-7), `GET /api/v1/contacts/<name>/assigned-users/` (act-10), `POST /api/v1/contacts/<name>/toggle-like/` (act-8) | contacts | built |
| Gender | main | `FieldValue('gender')` | ruled: list rule, object rule |  | `frappe_platform.Gender` | `GET /api/v1/genders/`, `POST /api/v1/genders/`, `GET /api/v1/genders/value/`, `GET /api/v1/genders/search/`, `POST /api/v1/genders/search/`, `GET /api/v1/genders/<name>/`, `PATCH /api/v1/genders/<name>/`, `DELETE /api/v1/genders/<name>/`, `GET /api/v1/genders/<name>/permissions/`, `POST /api/v1/genders/upload/` (act-6b), `POST /api/v1/genders/<name>/delete-attachment/` (act-7), `GET /api/v1/genders/<name>/assigned-users/` (act-10) | contacts | built |
| Salutation | main | `FieldValue('salutation')` | ruled: list rule, object rule |  | `frappe_platform.Salutation` | `GET /api/v1/salutations/`, `POST /api/v1/salutations/`, `GET /api/v1/salutations/value/`, `GET /api/v1/salutations/search/`, `POST /api/v1/salutations/search/`, `GET /api/v1/salutations/<name>/`, `PATCH /api/v1/salutations/<name>/`, `DELETE /api/v1/salutations/<name>/`, `GET /api/v1/salutations/<name>/permissions/`, `POST /api/v1/salutations/<name>/rename/`, `POST /api/v1/salutations/upload/` (act-6b), `POST /api/v1/salutations/<name>/delete-attachment/` (act-7), `GET /api/v1/salutations/<name>/assigned-users/` (act-10) | contacts | built |
| Contact Email | child | `Hash(10)` | n/a |  | `frappe_platform.ContactEmail` | `PATCH /api/v1/contacts/<name>/email-ids/<row>/`, `DELETE /api/v1/contacts/<name>/email-ids/<row>/` (old `frappe.client.set_value` and `delete` on the row; the value moves into the body as `{"<fieldname>": <value>}`) | contacts | built |
| Contact Phone | child | `Hash(10)` | n/a |  | `frappe_platform.ContactPhone` | `PATCH /api/v1/contacts/<name>/phone-nos/<row>/`, `DELETE /api/v1/contacts/<name>/phone-nos/<row>/` (as Contact Email) | contacts | built |
| Dynamic Link | child | `Hash(10)` | n/a |  | `frappe_platform.DynamicLink` | none (rows of their parent) | contacts | built |

### Method paths (4)

`crm.api.contact.get_linked_deals` moved to SALES (`temp` A-41, DECISIONS 57; agreed by
the owner, 20 Nov 2026).

| Dotted path | Verbs | Access | Old source | New route | New app | Status |
|---|---|---|---|---|---|---|
| `crm.api.contact.create_new` | GET/POST | auth | `crm_app/api/contact.py:create_new` | `POST /api/v1/contacts/<name>/create-new-email-or-phone/` (`contact` in the URL; `field`, `value` in the body) | contacts | built |
| `crm.api.contact.search_emails` | GET/POST | auth | `crm_app/api/contact.py:search_emails` | `GET /api/v1/contacts/search-emails/` (`txt` kept as input) | contacts | built |
| `crm.api.contact.set_as_primary` | GET/POST | auth | `crm_app/api/contact.py:set_as_primary` | `POST /api/v1/contacts/<name>/set-as-primary/` (`contact` in the URL; `field`, `value` in the body) | contacts | built |
| `crm.api.session.get_organizations` | GET/POST | auth | `crm_app/api/session.py:get_organizations` | `GET /api/v1/organizations/directory/` | contacts | built |

## NOTIFICATIONS

### Doctypes (1)

| DocType | Kind | Naming | Old protection | Declared fields | Old model | New route | New app | Status |
|---|---|---|---|---|---|---|---|---|
| CRM Notification | main | `Hash(10)` | ruled: list rule, object rule; v2: an update may not readdress it (PE-44); a user named in one cannot be deleted (PE-45) | v2 reference field: `to_user` (PE-44) | `crm_app.CRMNotification` | `GET /api/v1/notifications/`, `POST /api/v1/notifications/`, `GET /api/v1/notifications/value/`, `GET /api/v1/notifications/<name>/`, `PATCH /api/v1/notifications/<name>/`, `DELETE /api/v1/notifications/<name>/`, `GET /api/v1/notifications/<name>/permissions/`, `POST /api/v1/notifications/<name>/rename/` (PE-24), `POST /api/v1/notifications/upload/` (act-6b), `POST /api/v1/notifications/<name>/delete-attachment/` (act-7), `GET /api/v1/notifications/<name>/assigned-users/` (act-10) | notifications | built |

### Method paths (2)

| Dotted path | Verbs | Access | Old source | New route | New app | Status |
|---|---|---|---|---|---|---|
| `crm.api.notifications.get_notifications` | GET/POST | auth | `crm_app/api/notifications.py:get_notifications` | `GET /api/v1/notifications/inbox/` | notifications | built |
| `crm.api.notifications.mark_as_read` | GET/POST | auth | `crm_app/api/notifications.py:mark_as_read` | `POST /api/v1/notifications/mark-as-read/` (`doc` in the body) | notifications | built |

## ASSIGNMENTS

Split out of SHARED_ACTIONS and ACTIVITIES on 16 Nov 2026 (`temp` A-7; `specs/ASSIGNMENTS.md`):
the assignment engine needs these models, and SALES calls it on save before ACTIVITIES
exists. Also builds the Assignment Rule model (its row is under ACTIVITIES) and
`core`'s `render_template`. No method path of its own: the assign and Assignment Rule
routes are ACTIVITIES'.

### Doctypes (3)

| DocType | Kind | Naming | Old protection | Declared fields | Old model | New app | Status |
|---|---|---|---|---|---|---|---|
| ToDo | withheld | `Hash(10)` | withheld — `specs/UNROUTED_DOCTYPES.md`; internal, no route (`core/withheld.py`, ASSIGNMENTS §4) | RO: `assignment_rule` | `frappe_platform.ToDo` | activities | built |
| Assignment Rule Day | child | `Hash(10)` | n/a |  | `frappe_platform.AssignmentRuleDay` | activities | built |
| Assignment Rule User | child | `Hash(10)` | n/a |  | `frappe_platform.AssignmentRuleUser` | activities | built |

## SLA

### Doctypes (7)

| DocType | Kind | Naming | Old protection | Declared fields | Old model | New route | New app | Status |
|---|---|---|---|---|---|---|---|---|
| CRM Communication Status | main | `FieldValue('status')` | reviewed-open — reference data - communication status vocabulary; v2: a CRM role (PE-49). Moved from SALES (DECISIONS 81) |  | `crm_app.CRMCommunicationStatus` | `GET /api/v1/communication-statuses/`, `POST /api/v1/communication-statuses/`, `GET /api/v1/communication-statuses/value/`, `GET /api/v1/communication-statuses/search/`, `POST /api/v1/communication-statuses/search/`, `GET /api/v1/communication-statuses/<name>/`, `PATCH /api/v1/communication-statuses/<name>/`, `DELETE /api/v1/communication-statuses/<name>/`, `GET /api/v1/communication-statuses/<name>/permissions/`, `POST /api/v1/communication-statuses/<name>/rename/`, `POST /api/v1/communication-statuses/upload/` (act-6b), `POST /api/v1/communication-statuses/<name>/delete-attachment/` (act-7), `GET /api/v1/communication-statuses/<name>/assigned-users/` (act-10) | sla | built |
| CRM Holiday List | main | `FieldValue('holiday_list_name')` | reviewed-open — reference data - business calendar, read by the SLA engine; v2: a CRM role (PE-49); validation PE-48 |  | `crm_app.CRMHolidayList` | `GET /api/v1/holiday-lists/`, `POST /api/v1/holiday-lists/`, `GET /api/v1/holiday-lists/value/`, `GET /api/v1/holiday-lists/search/`, `POST /api/v1/holiday-lists/search/`, `GET /api/v1/holiday-lists/<name>/`, `PATCH /api/v1/holiday-lists/<name>/`, `DELETE /api/v1/holiday-lists/<name>/`, `GET /api/v1/holiday-lists/<name>/permissions/`, `POST /api/v1/holiday-lists/<name>/rename/`, `POST /api/v1/holiday-lists/upload/` (act-6b), `POST /api/v1/holiday-lists/<name>/delete-attachment/` (act-7), `GET /api/v1/holiday-lists/<name>/assigned-users/` (act-10) | sla | built |
| CRM Service Level Agreement | main | `FieldValue('sla_name')` | ruled: list rule, object rule (Administrator, System Manager, Sales Manager; reads included) |  | `crm_app.CRMServiceLevelAgreement` | `GET /api/v1/service-level-agreements/`, `POST /api/v1/service-level-agreements/`, `GET /api/v1/service-level-agreements/value/`, `GET /api/v1/service-level-agreements/search/`, `POST /api/v1/service-level-agreements/search/`, `GET /api/v1/service-level-agreements/<name>/`, `PATCH /api/v1/service-level-agreements/<name>/`, `DELETE /api/v1/service-level-agreements/<name>/`, `GET /api/v1/service-level-agreements/<name>/permissions/`, `POST /api/v1/service-level-agreements/<name>/rename/`, `POST /api/v1/service-level-agreements/upload/` (act-6b), `POST /api/v1/service-level-agreements/<name>/delete-attachment/` (act-7), `GET /api/v1/service-level-agreements/<name>/assigned-users/` (act-10) | sla | built |
| CRM Holiday | child | `Hash(10)` | n/a |  | `crm_app.CRMHoliday` | inline in `holidays` | sla | built |
| CRM Rolling Response Time | child | `Hash(10)` | n/a |  | `crm_app.CRMRollingResponseTime` | inline in Lead and Deal `rolling_responses` (SALES) | sla | built |
| CRM Service Day | child | `Hash(10)` | n/a |  | `crm_app.CRMServiceDay` | inline in `working_hours` | sla | built |
| CRM Service Level Priority | child | `Hash(10)` | n/a |  | `crm_app.CRMServiceLevelPriority` | inline in `priorities` | sla | built |

## SALES

### Doctypes (10)

| DocType | Kind | Naming | Old protection | Declared fields | Old model | New route | New app | Status |
|---|---|---|---|---|---|---|---|---|
| CRM Deal | main | `NamingSeries('CRM-DEAL-.YYYY.-')` | ruled: list rule, object rule; v2: a CRM role first (PE-50), then the hierarchy rule, on every route, the shared actions and list view included (SALES milestone 11) |  | `crm_app.CRMDeal` | `GET /api/v1/deals/`, `POST /api/v1/deals/`, `GET /api/v1/deals/value/`, `GET /api/v1/deals/search/`, `POST /api/v1/deals/search/`, `GET /api/v1/deals/<name>/`, `PATCH /api/v1/deals/<name>/`, `DELETE /api/v1/deals/<name>/`, `GET /api/v1/deals/<name>/permissions/`, `POST /api/v1/deals/<name>/rename/`, `POST /api/v1/deals/bulk-delete/`, `POST /api/v1/deals/bulk-update/`, `GET /api/v1/deals/<name>/linked-documents/`, `POST /api/v1/deals/<name>/linked-documents/`, `GET /api/v1/deals/export/`, `POST /api/v1/deals/export/` (the shared actions, SALES §9), `GET /api/v1/deals/list-view/`, `POST /api/v1/deals/list-view/` (the list view, SALES §11), `POST /api/v1/deals/upload/` (act-6b), `POST /api/v1/deals/<name>/delete-attachment/` (act-7), `GET /api/v1/deals/<name>/assigned-users/`, `POST /api/v1/deals/<name>/assign/`, `POST /api/v1/deals/<name>/remove-assignments/`, `POST /api/v1/deals/bulk-assign/`, `POST /api/v1/deals/bulk-unassign/`, `POST /api/v1/deals/apply-assignment-rules/` (act-10), `GET /api/v1/deals/<name>/activities/`, `POST /api/v1/deals/<name>/comments/`, `POST /api/v1/deals/<name>/toggle-like/` (act-8), `POST /api/v1/deals/<name>/send-email/` (act-9) | sales | built |
| CRM Deal Status | main | `FieldValue('deal_status')` | reviewed-open — reference data - status vocabulary, rendered in every list view; v2: a CRM role on every route (PE-49) |  | `crm_app.CRMDealStatus` | `GET /api/v1/deal-statuses/`, `POST /api/v1/deal-statuses/`, `GET /api/v1/deal-statuses/value/`, `GET /api/v1/deal-statuses/search/`, `POST /api/v1/deal-statuses/search/`, `GET /api/v1/deal-statuses/<name>/`, `PATCH /api/v1/deal-statuses/<name>/`, `DELETE /api/v1/deal-statuses/<name>/`, `GET /api/v1/deal-statuses/<name>/permissions/`, `POST /api/v1/deal-statuses/<name>/rename/`, `POST /api/v1/deal-statuses/upload/` (act-6b), `POST /api/v1/deal-statuses/<name>/delete-attachment/` (act-7), `GET /api/v1/deal-statuses/<name>/assigned-users/` (act-10) | sales | built |
| CRM Lead | main | `NamingSeries('CRM-LEAD-.YYYY.-')` | ruled: list rule, object rule; v2: a CRM role first (PE-50), then the hierarchy rule, on every route, the shared actions and list view included (SALES milestone 10) |  | `crm_app.CRMLead` | `GET /api/v1/leads/`, `POST /api/v1/leads/`, `GET /api/v1/leads/value/`, `GET /api/v1/leads/search/`, `POST /api/v1/leads/search/`, `GET /api/v1/leads/<name>/`, `PATCH /api/v1/leads/<name>/`, `DELETE /api/v1/leads/<name>/`, `GET /api/v1/leads/<name>/permissions/`, `POST /api/v1/leads/<name>/rename/`, `POST /api/v1/leads/bulk-delete/`, `POST /api/v1/leads/bulk-update/`, `GET /api/v1/leads/<name>/linked-documents/`, `POST /api/v1/leads/<name>/linked-documents/`, `GET /api/v1/leads/export/`, `POST /api/v1/leads/export/` (the shared actions, SALES §9), `GET /api/v1/leads/list-view/`, `POST /api/v1/leads/list-view/` (the list view, SALES §11), `POST /api/v1/leads/upload/` (act-6b), `POST /api/v1/leads/<name>/delete-attachment/` (act-7), `GET /api/v1/leads/<name>/assigned-users/`, `POST /api/v1/leads/<name>/assign/`, `POST /api/v1/leads/<name>/remove-assignments/`, `POST /api/v1/leads/bulk-assign/`, `POST /api/v1/leads/bulk-unassign/`, `POST /api/v1/leads/apply-assignment-rules/` (act-10), `GET /api/v1/leads/<name>/activities/`, `POST /api/v1/leads/<name>/comments/`, `POST /api/v1/leads/<name>/toggle-like/` (act-8), `POST /api/v1/leads/<name>/send-email/` (act-9) | sales | built |
| CRM Lead Source | main | `FieldValue('source_name')` | reviewed-open — reference data - source vocabulary, shown on every lead form; v2: a CRM role reads, a manager writes (PE-49 option B, L-11) |  | `crm_app.CRMLeadSource` | `GET /api/v1/lead-sources/`, `POST /api/v1/lead-sources/`, `GET /api/v1/lead-sources/value/`, `GET /api/v1/lead-sources/search/`, `POST /api/v1/lead-sources/search/`, `GET /api/v1/lead-sources/<name>/`, `PATCH /api/v1/lead-sources/<name>/`, `DELETE /api/v1/lead-sources/<name>/`, `GET /api/v1/lead-sources/<name>/permissions/`, `POST /api/v1/lead-sources/<name>/rename/`, `POST /api/v1/lead-sources/upload/` (act-6b), `POST /api/v1/lead-sources/<name>/delete-attachment/` (act-7), `GET /api/v1/lead-sources/<name>/assigned-users/` (act-10) | sales | built |
| CRM Lead Status | main | `FieldValue('lead_status')` | reviewed-open — reference data - status vocabulary, rendered in every list view; v2: a CRM role on every route (PE-49) |  | `crm_app.CRMLeadStatus` | `GET /api/v1/lead-statuses/`, `POST /api/v1/lead-statuses/`, `GET /api/v1/lead-statuses/value/`, `GET /api/v1/lead-statuses/search/`, `POST /api/v1/lead-statuses/search/`, `GET /api/v1/lead-statuses/<name>/`, `PATCH /api/v1/lead-statuses/<name>/`, `DELETE /api/v1/lead-statuses/<name>/`, `GET /api/v1/lead-statuses/<name>/permissions/`, `POST /api/v1/lead-statuses/<name>/rename/`, `POST /api/v1/lead-statuses/upload/` (act-6b), `POST /api/v1/lead-statuses/<name>/delete-attachment/` (act-7), `GET /api/v1/lead-statuses/<name>/assigned-users/` (act-10) | sales | built |
| CRM Lost Reason | main | `FieldValue('lost_reason')` | reviewed-open — reference data - reasons offered when a deal is marked lost; v2: a CRM role on every route (PE-49) |  | `crm_app.CRMLostReason` | `GET /api/v1/lost-reasons/`, `POST /api/v1/lost-reasons/`, `GET /api/v1/lost-reasons/value/`, `GET /api/v1/lost-reasons/search/`, `POST /api/v1/lost-reasons/search/`, `GET /api/v1/lost-reasons/<name>/`, `PATCH /api/v1/lost-reasons/<name>/`, `DELETE /api/v1/lost-reasons/<name>/`, `GET /api/v1/lost-reasons/<name>/permissions/`, `POST /api/v1/lost-reasons/<name>/rename/`, `POST /api/v1/lost-reasons/upload/` (act-6b), `POST /api/v1/lost-reasons/<name>/delete-attachment/` (act-7), `GET /api/v1/lost-reasons/<name>/assigned-users/` (act-10) | sales | built |
| CRM Product | main | `FieldValue('product_code')` | reviewed-open — upstream's role table gives every CRM role read, write, create and delete, and upstream adds no row-level hook (hooks.py). Holds the shared product and price catalogue.; v2: a CRM role on every route (PE-49) |  | `crm_app.CRMProduct` | `GET /api/v1/products/`, `POST /api/v1/products/`, `GET /api/v1/products/value/`, `GET /api/v1/products/search/`, `POST /api/v1/products/search/`, `GET /api/v1/products/<name>/`, `PATCH /api/v1/products/<name>/`, `DELETE /api/v1/products/<name>/`, `GET /api/v1/products/<name>/permissions/`, `POST /api/v1/products/<name>/rename/`, `POST /api/v1/products/upload/` (act-6b), `POST /api/v1/products/<name>/delete-attachment/` (act-7), `GET /api/v1/products/<name>/assigned-users/` (act-10) | sales | built |
| CRM Contacts | child | `Hash(10)` | n/a |  | `crm_app.CRMContacts` | inline in Deal `contacts` | sales | built |
| CRM Products | child | `Hash(10)` | n/a |  | `crm_app.CRMProducts` | inline in Lead and Deal `products` | sales | built |
| CRM Status Change Log | child | `Hash(10)` | n/a |  | `crm_app.CRMStatusChangeLog` | inline in Lead and Deal `status_change_log` | sales | built |

### Method paths (9)

| Dotted path | Verbs | Access | Old source | New route | New app | Status |
|---|---|---|---|---|---|---|
| `crm.api.contact.get_linked_deals` | GET/POST | auth | `crm_app/api/contact.py:get_linked_deals` (moved from CONTACTS, `temp` A-41; agreed by the owner, 20 Nov 2026) | `GET /api/v1/contacts/<name>/linked-deals/` (`contact` in the URL; an explicit path: a contact named `<name>/linked-deals` is shadowed, the S25 (8) known limit, AS_BUILT) | sales | built |
| `crm.api.onboarding.get_first_deal` | GET/POST | auth | `crm_app/api/onboarding.py:get_first_deal` | `GET /api/v1/onboarding/first-deal/` | sales | built |
| `crm.api.onboarding.get_first_lead` | GET/POST | auth | `crm_app/api/onboarding.py:get_first_lead` | `GET /api/v1/onboarding/first-lead/` | sales | built |
| `crm.fcrm.doctype.crm_deal.api.get_deal_contacts` | GET/POST | auth | `crm_app/api/deal.py:get_deal_contacts` | `GET /api/v1/deals/<name>/contacts/` (`name` in the URL) | sales | built |
| `crm.fcrm.doctype.crm_deal.crm_deal.add_contact` | POST | auth | `crm_app/api/deal.py:add_contact` | `POST /api/v1/deals/<name>/add-contact/` (`deal` in the URL; `contact` in the body) | sales | built |
| `crm.fcrm.doctype.crm_deal.crm_deal.create_deal` | POST | auth | `crm_app/api/deal.py:create_deal` | `POST /api/v1/deals/create-with-contact/` (`doc` in the body; an explicit path: a deal named `create-with-contact` is shadowed, the S25 (8) known limit, AS_BUILT) | sales | built |
| `crm.fcrm.doctype.crm_deal.crm_deal.remove_contact` | POST | auth | `crm_app/api/deal.py:remove_contact` | `POST /api/v1/deals/<name>/remove-contact/` (`deal` in the URL; `contact` in the body) | sales | built |
| `crm.fcrm.doctype.crm_deal.crm_deal.set_primary_contact` | POST | auth | `crm_app/api/deal.py:set_primary_contact` | `POST /api/v1/deals/<name>/set-primary-contact/` (`deal` in the URL; `contact` in the body) | sales | built |
| `crm.fcrm.doctype.crm_lead.crm_lead.convert_to_deal` | POST | auth | `crm_app/api/lead.py:convert_to_deal` | `POST /api/v1/leads/<name>/convert-to-deal/` (`lead` in the URL; `deal`, `existing_contact`, `existing_organization` in the body) | sales | built |

## ACTIVITIES

The Assignment Rule **model** is built by ASSIGNMENTS (above); its row stays here because
its protection is enforced on the routes this unit adds, and this unit marks it built.

**The per-record actions** (`specs/ACTIVITIES.md` §5): the old paths took any doctype as data;
v2 serves them on the resources listed there, as S24 has it (A-157). Every served document
resource (the two settings records excepted) gains `upload/` (built in act-6b), `delete-attachment/` (built in act-7; `files/` too) and `assigned-users/` (built in act-10; `files/` and `assignment-rules/` too); leads, deals, contacts,
organizations, tasks and call logs `toggle-like/` (built in act-8); leads and deals the timeline and
comments (built in act-8), email (built in act-9) and assignment routes (built in act-10). Each resource's row lists them when its milestone builds them.

### Doctypes (9)

| DocType | Kind | Naming | Old protection | Declared fields | Old model | New route | New app | Status |
|---|---|---|---|---|---|---|---|---|
| Assignment Rule | main | `Prompt()` | ruled: list rule, object rule | RO: `last_user`, `current_index` | `frappe_platform.AssignmentRule` | `GET /api/v1/assignment-rules/`, `POST /api/v1/assignment-rules/`, `GET /api/v1/assignment-rules/value/`, `GET /api/v1/assignment-rules/search/`, `POST /api/v1/assignment-rules/search/`, `GET /api/v1/assignment-rules/<name>/`, `PATCH /api/v1/assignment-rules/<name>/`, `DELETE /api/v1/assignment-rules/<name>/`, `GET /api/v1/assignment-rules/<name>/permissions/`, `POST /api/v1/assignment-rules/<name>/rename/`, `GET /api/v1/assignment-rules/summary/`, `POST /api/v1/assignment-rules/<docname>/duplicate/`, `POST /api/v1/assignment-rules/upload/`, `POST /api/v1/assignment-rules/<name>/delete-attachment/`, `GET /api/v1/assignment-rules/<name>/assigned-users/` (act-10); v2: Administrator or System Manager on every route, reads included, and a CRM role on `summary/` (PE-55) | activities | built |
| CRM Call Log | main | `FieldValue('id')` | reviewed-open — upstream's role table gives every CRM role read, write, create and delete, and upstream adds no row-level hook (hooks.py). Holds shared call history and recordings. |  | `crm_app.CRMCallLog` | `GET /api/v1/call-logs/`, `POST /api/v1/call-logs/`, `GET /api/v1/call-logs/value/`, `GET /api/v1/call-logs/search/`, `POST /api/v1/call-logs/search/`, `GET /api/v1/call-logs/<name>/`, `PATCH /api/v1/call-logs/<name>/`, `DELETE /api/v1/call-logs/<name>/`, `GET /api/v1/call-logs/<name>/permissions/`, `POST /api/v1/call-logs/<name>/rename/`, `POST /api/v1/call-logs/bulk-delete/`, `GET /api/v1/call-logs/<name>/linked-documents/`, `POST /api/v1/call-logs/<name>/linked-documents/`, `GET /api/v1/call-logs/export/`, `POST /api/v1/call-logs/export/`, `GET /api/v1/call-logs/list-view/`, `POST /api/v1/call-logs/list-view/`, `GET /api/v1/call-logs/<name>/details/`, `POST /api/v1/call-logs/<name>/create-lead/`, `POST /api/v1/call-logs/<call_sid>/add-note/`, `POST /api/v1/call-logs/<call_sid>/add-task/`; v2: a CRM role (PE-55), never the parent's rule (act-3; `toggle-like/` with act-8), `POST /api/v1/call-logs/upload/` (act-6b), `POST /api/v1/call-logs/<name>/delete-attachment/` (act-7), `GET /api/v1/call-logs/<name>/assigned-users/` (act-10), `POST /api/v1/call-logs/<name>/toggle-like/` (act-8) | activities | built |
| CRM Task | main | `AutoIncrement()` | reviewed-open — collaborative - upstream grants all roles full CRUD and `pages/Tasks.vue` is a company-wide board. Deferring to the parent would empty it |  | `crm_app.CRMTask` | `GET /api/v1/tasks/`, `POST /api/v1/tasks/`, `GET /api/v1/tasks/value/`, `GET /api/v1/tasks/search/`, `POST /api/v1/tasks/search/`, `GET /api/v1/tasks/<name>/`, `PATCH /api/v1/tasks/<name>/`, `DELETE /api/v1/tasks/<name>/`, `GET /api/v1/tasks/<name>/permissions/`, `POST /api/v1/tasks/bulk-delete/`, `POST /api/v1/tasks/bulk-update/`, `GET /api/v1/tasks/<name>/linked-documents/`, `POST /api/v1/tasks/<name>/linked-documents/`, `GET /api/v1/tasks/export/`, `POST /api/v1/tasks/export/`, `GET /api/v1/tasks/list-view/`, `POST /api/v1/tasks/list-view/`; no rename (`crm_task.json` has no `allow_rename`, PE-24); v2: a CRM role (PE-55), never the parent's rule (act-1; `toggle-like/` with act-8), `POST /api/v1/tasks/upload/` (act-6b), `POST /api/v1/tasks/<name>/delete-attachment/` (act-7), `GET /api/v1/tasks/<name>/assigned-users/` (act-10), `POST /api/v1/tasks/<name>/toggle-like/` (act-8) | activities | built |
| Comment | main | `Hash(10)` | ruled: list rule, object rule, destination re-check |  | `frappe_platform.Comment` | `GET /api/v1/comments/`, `POST /api/v1/comments/`, `GET /api/v1/comments/value/`, `GET /api/v1/comments/search/`, `POST /api/v1/comments/search/`, `GET /api/v1/comments/<name>/`, `PATCH /api/v1/comments/<name>/`, `DELETE /api/v1/comments/<name>/`, `GET /api/v1/comments/<name>/permissions/`; no rename (upstream sets no `allow_rename`, PE-24) (act-4), `POST /api/v1/comments/upload/` (act-6b), `POST /api/v1/comments/<name>/delete-attachment/` (act-7), `GET /api/v1/comments/<name>/assigned-users/` (act-10) | activities | built |
| Communication | main | `Hash(10)` | ruled: list rule, object rule, destination re-check |  | `frappe_platform.Communication` | `GET /api/v1/communications/`, `POST /api/v1/communications/`, `GET /api/v1/communications/value/`, `GET /api/v1/communications/search/`, `POST /api/v1/communications/search/`, `GET /api/v1/communications/<name>/`, `PATCH /api/v1/communications/<name>/`, `DELETE /api/v1/communications/<name>/`, `GET /api/v1/communications/<name>/permissions/`; no rename (upstream sets no `allow_rename`, PE-24) (act-5); `POST /api/v1/communications/send-email/` (the send naming no record, the `email.make` row's; act-9), `POST /api/v1/communications/upload/` (act-6b), `POST /api/v1/communications/<name>/delete-attachment/` (act-7), `GET /api/v1/communications/<name>/assigned-users/` (act-10) | activities | built |
| Email Template | main | `Prompt()` | ruled: list rule, object rule |  | `frappe_platform.EmailTemplate` | `GET /api/v1/email-templates/`, `POST /api/v1/email-templates/`, `GET /api/v1/email-templates/value/`, `GET /api/v1/email-templates/search/`, `POST /api/v1/email-templates/search/`, `GET /api/v1/email-templates/<name>/`, `PATCH /api/v1/email-templates/<name>/`, `DELETE /api/v1/email-templates/<name>/`, `GET /api/v1/email-templates/<name>/permissions/`, `POST /api/v1/email-templates/<name>/rename/`, `GET /api/v1/email-templates/list-view/`, `POST /api/v1/email-templates/list-view/`, `GET /api/v1/email-templates/<name>/render/`, `POST /api/v1/email-templates/<name>/render/`; v2: a CRM role first (PE-55) (act-9), `POST /api/v1/email-templates/upload/`, `POST /api/v1/email-templates/<name>/delete-attachment/` (act-9; every served document resource takes both), `GET /api/v1/email-templates/<name>/assigned-users/` (act-10) | activities | built |
| FCRM Note | main | `Hash(10)` | reviewed-open — same as CRM Task - `pages/Notes.vue` is company-wide, and a note can legitimately have no parent at all |  | `crm_app.FCRMNote` | `GET /api/v1/notes/`, `POST /api/v1/notes/`, `GET /api/v1/notes/value/`, `GET /api/v1/notes/search/`, `POST /api/v1/notes/search/`, `GET /api/v1/notes/<name>/`, `PATCH /api/v1/notes/<name>/`, `DELETE /api/v1/notes/<name>/`, `GET /api/v1/notes/<name>/permissions/`, `POST /api/v1/notes/<name>/rename/`, `GET /api/v1/notes/export/`, `POST /api/v1/notes/export/`, `GET /api/v1/notes/list-view/`, `POST /api/v1/notes/list-view/`; v2: a CRM role (PE-55), never the parent's rule (act-2), `POST /api/v1/notes/upload/` (act-6b), `POST /api/v1/notes/<name>/delete-attachment/` (act-7), `GET /api/v1/notes/<name>/assigned-users/` (act-10) | activities | built |
| File | main | `Hash(10)` | ruled: list rule, object rule, destination re-check |  | `frappe_platform.File` | `GET /api/v1/files/`, `POST /api/v1/files/`, `GET /api/v1/files/value/`, `GET /api/v1/files/search/`, `POST /api/v1/files/search/`, `GET /api/v1/files/<name>/`, `PATCH /api/v1/files/<name>/`, `DELETE /api/v1/files/<name>/`, `GET /api/v1/files/<name>/permissions/`; no rename (upstream sets no `allow_rename`, PE-24), `POST /api/v1/files/upload/` (a file attached to nothing), `GET /api/v1/files/uploader-defaults/` (act-6), `POST /api/v1/files/<name>/delete-attachment/` (act-7), `GET /api/v1/files/<name>/assigned-users/` (act-10) | activities | built |
| Tag | main | `Prompt()` | ruled: list rule, object rule |  | `frappe_platform.Tag` | `GET /api/v1/tags/`, `POST /api/v1/tags/`, `GET /api/v1/tags/value/`, `GET /api/v1/tags/search/`, `POST /api/v1/tags/search/`, `GET /api/v1/tags/<name>/`, `PATCH /api/v1/tags/<name>/`, `DELETE /api/v1/tags/<name>/`, `GET /api/v1/tags/<name>/permissions/`, `POST /api/v1/tags/<name>/rename/`; v2: a CRM role first (PE-55) (act-11), `POST /api/v1/tags/upload/`, `POST /api/v1/tags/<name>/delete-attachment/`, `GET /api/v1/tags/<name>/assigned-users/` (act-11; every resource that uploads takes all three) | activities | built |

### Method paths (22)

| Dotted path | Verbs | Access | Old source | New route | New app | Status |
|---|---|---|---|---|---|---|
| `crm.api.activities.get_activities` | GET/POST | auth | `crm_app/api/activities.py:get_activities` | `GET /api/v1/leads/<name>/activities/`, `GET /api/v1/deals/<name>/activities/` (`name` in the URL; the resource from the URL, S7: a name of the other kind is 404 "Document not found"; GET only; field labels as upstream, PE-62) | activities | built |
| `crm.api.assignment_rule.duplicate_assignment_rule` | GET/POST | auth | `crm_app/api/assignment_rule.py:duplicate_assignment_rule` | `POST /api/v1/assignment-rules/<docname>/duplicate/` (`docname` in the URL; `new_name` in the body, absent the create route's 417, PE-64; GET 405) | activities | built |
| `crm.api.assignment_rule.get_assignment_rules_list` | GET/POST | auth | `crm_app/api/assignment_rule.py:get_assignment_rules_list` | `GET /api/v1/assignment-rules/summary/` (a CRM role first, PE-55; POST 405) | activities | built |
| `crm.api.comment.add_comment` | GET/POST | auth | `crm_app/api/comment.py:add_comment` | `POST /api/v1/leads/<name>/comments/`, `POST /api/v1/deals/<name>/comments/` (`reference_doctype`, `reference_name` in the URL; `content`, `attachments` in the body; `content` absent saves an empty comment, PE-59) | activities | built |
| `crm.api.delete_attachment` | DELETE/POST | auth | `crm_app/api/misc.py:delete_attachment` | `POST /api/v1/<resource>/<name>/delete-attachment/` on every resource that serves `upload/` (`doctype`, `docname` in the URL; `file_url` in the body; absent, nothing deleted, PE-58; DELETE not served: the old one never reached the function) | activities | built |
| `crm.api.doc.get_assigned_users` | GET/POST | auth | `crm_app/api/doc.py:get_assigned_users` | `GET /api/v1/<resource>/<name>/assigned-users/` on every resource that serves `upload/` (`doctype`, `name` in the URL; `default_assigned_to` in the query; POST 405) | activities | built |
| `crm.api.doc.remove_assignments` | GET/POST | auth | `crm_app/api/doc.py:remove_assignments` | `POST /api/v1/leads/<name>/remove-assignments/`, `POST /api/v1/deals/<name>/remove-assignments/` (`doctype`, `name` in the URL; `assignees`, `ignore_permissions` in the body, the second accepted and ignored; `assignees` absent, nothing done, PE-64; GET 405) | activities | built |
| `crm.api.get_file_uploader_defaults` | GET/POST | auth | `crm_app/api/misc.py:get_file_uploader_defaults` | `GET /api/v1/files/uploader-defaults/` (`doctype` an accepted, unused query input; missing, the same answer, PE-57) | activities | built |
| `crm.fcrm.doctype.crm_call_log.crm_call_log.create_lead_from_call_log` | POST | auth | `crm_app/api/call_log.py:create_lead_from_call_log` | `POST /api/v1/call-logs/<name>/create-lead/` (`call_log` in the URL; `lead_details` in the body) | activities | built |
| `crm.fcrm.doctype.crm_call_log.crm_call_log.get_call_log` | GET/POST | auth | `crm_app/api/call_log.py:get_call_log` | `GET /api/v1/call-logs/<name>/details/` (`name` in the URL) | activities | built |
| `crm.integrations.api.add_note_to_call_log` | GET/POST | auth | `crm_app/integrations/api.py:add_note_to_call_log` | `POST /api/v1/call-logs/<call_sid>/add-note/` (`call_sid` in the URL; `note` in the body; GET 405) | activities | built |
| `crm.integrations.api.add_task_to_call_log` | GET/POST | auth | `crm_app/integrations/api.py:add_task_to_call_log` | `POST /api/v1/call-logs/<call_sid>/add-task/` (`call_sid` in the URL; `task` in the body; GET 405) | activities | built |
| `crm.integrations.api.get_contact_by_phone_number` | GET/POST | auth | `crm_app/integrations/api.py:get_contact_by_phone_number` | `GET /api/v1/telephony/contact-by-number/` (`phone_number`; PE-55) | activities | built |
| `crm.integrations.api.get_contact_lead_or_deal_from_number` | GET/POST | auth | `crm_app/integrations/api.py:get_contact_lead_or_deal_from_number` | `GET /api/v1/telephony/record-by-number/` (`number`; PE-55) | activities | built |
| `frappe.automation.doctype.assignment_rule.assignment_rule.bulk_apply` | GET/POST | auth | `crm_app/assignment_rules.py:bulk_apply` | `POST /api/v1/leads/apply-assignment-rules/`, `POST /api/v1/deals/apply-assignment-rules/` (`doctype` in the URL; `docnames` in the body, absent nothing done, PE-64; GET 405) | activities | built |
| `frappe.core.doctype.communication.email.make` | POST | auth | `crm_app/api/communication.py:make` | `POST /api/v1/leads/<name>/send-email/`, `POST /api/v1/deals/<name>/send-email/` (`doctype`, `name` in the URL; read on the record), and `POST /api/v1/communications/send-email/` for a send naming no record (a CRM role first, PE-63); a `doctype` or `name` in the body is ignored; every other input unchanged; GET 405 (PE-1) | activities | built |
| `frappe.desk.form.assign_to.add_multiple` | POST | auth | `crm_app/api/client.py:assign_to_add_multiple` | `POST /api/v1/leads/bulk-assign/`, `POST /api/v1/deals/bulk-assign/` (`doctype` in the URL; `name`, `assign_to`, `description` in the body) | activities | built |
| `frappe.desk.form.assign_to.add` | POST | auth | `crm_app/api/client.py:assign_to_add` | `POST /api/v1/leads/<name>/assign/`, `POST /api/v1/deals/<name>/assign/` (`doctype`, `name` in the URL; `assign_to`, `description` in the body) | activities | built |
| `frappe.desk.form.assign_to.remove_multiple` | POST | auth | `crm_app/api/client.py:assign_to_remove_multiple` | `POST /api/v1/leads/bulk-unassign/`, `POST /api/v1/deals/bulk-unassign/` (`doctype` in the URL; `names` in the body) | activities | built |
| `frappe.desk.like.toggle_like` | POST | auth | `crm_app/api/client.py:toggle_like` | `POST /api/v1/<resource>/<name>/toggle-like/` on leads, deals, contacts, organizations, tasks, call logs (`doctype`, `name` in the URL; `add` in the body) | activities | built |
| `frappe.email.doctype.email_template.email_template.get_email_template` | GET/POST | auth | `crm_app/api/email_template.py:get_email_template` | `GET /api/v1/email-templates/<template_name>/render/`, `POST /api/v1/email-templates/<template_name>/render/` (`template_name` in the URL; `doc` in the body or the query; a CRM role first, PE-55) | activities | built |
| `upload_file` | POST | auth +request | `crm_app/api/upload.py:upload_file` | `POST /api/v1/<resource>/upload/` on every served document resource but the two settings records (`doctype` in the URL; `docname` stays in the form: saved, not saved yet, or absent) and `POST /api/v1/files/upload/` for a file attached to nothing; every other multipart input unchanged | activities | built |

## DATA_IMPORT

Added 2026-11-12: the CSV import built on `main` after this map was seeded (PR 61).
It writes rows of every importable doctype through their normal create path, so it
comes after the units that build those doctypes.

**Who may call it** (`specs/DATA_IMPORT.md` §3.1, §3.5, §5): System Manager, or Administrator
by name, on the resource and every route; everyone else is refused. Each imported row is
written through its doctype's own create rule, serializer and save, as the importing user.

### Doctypes (2)

| DocType | Kind | Naming | Old protection | Declared fields | Old model | New route | New app | Status |
|---|---|---|---|---|---|---|---|---|
| Data Import | main | `DataImportTimestamp()` | ruled: list rule, object rule | S: `job_claimed_at`; RO: `status`, `template_warnings`, `payload_count` | `frappe_platform.DataImport` | `GET /api/v1/data-imports/`, `POST /api/v1/data-imports/`, `GET /api/v1/data-imports/value/`, `GET /api/v1/data-imports/search/`, `POST /api/v1/data-imports/search/`, `GET /api/v1/data-imports/<name>/`, `PATCH /api/v1/data-imports/<name>/` (replaces the screen's `frappe.client.set_value`), `DELETE /api/v1/data-imports/<name>/` (its logs go with it), `GET /api/v1/data-imports/<name>/permissions/`, `POST /api/v1/data-imports/upload/`, `POST /api/v1/data-imports/<name>/delete-attachment/`, `GET /api/v1/data-imports/<name>/assigned-users/` (every document resource takes the three); no `rename/` (version-15 has no `allow_rename`); System Manager or Administrator by name only; the read-only fields ignored on create and PATCH, `job_claimed_at` in no answer or field-naming input (di-2) | core | built |
| Data Import Log | withheld | `Hash(10)` | withheld — `specs/UNROUTED_DOCTYPES.md` |  | `frappe_platform.DataImportLog` | no route (withheld, `core.withheld`; read through `data-imports/<name>/logs/` and `preview/`) | core | built |

### Method paths (4)

| Dotted path | Verbs | Access | Old source | New route | New app | Status |
|---|---|---|---|---|---|---|
| `frappe.core.doctype.data_import.data_import.download_template` | GET/POST | auth | `crm_app/api/data_import.py:download_template` | `GET /api/v1/data-imports/template/` (`doctype`, `export_fields`, `export_records`, `export_filters`, `file_type` as query, JSON-decoded; other inputs ignored; answers the file, not JSON; POST 405; the rows through the doctype's own list rule and field lists; di-4) | core | built |
| `frappe.core.doctype.data_import.data_import.form_start_import` | POST | auth | `crm_app/api/data_import.py:form_start_import` | `POST /api/v1/data-imports/<name>/start/` (`data_import` in the URL; GET 405; queues `core.data_import.start` with the claim it took; di-3) | core | built |
| `frappe.core.doctype.data_import.data_import.get_import_logs` | GET/POST | auth | `crm_app/api/data_import.py:get_import_logs` | `GET /api/v1/data-imports/<name>/logs/` (`data_import` in the URL; POST 405; di-3) | core | built |
| `frappe.core.doctype.data_import.data_import.get_preview_from_template` | GET/POST | auth | `crm_app/api/data_import.py:get_preview_from_template` | `GET /api/v1/data-imports/<name>/preview/` (`data_import` in the URL; `import_file`, `google_sheets_url` accepted and ignored; POST 405; di-2) | core | built |

## DASHBOARD

**Who may call it** (`specs/DASHBOARD.md` §4, §5): the CRM Dashboard resource follows upstream's
role table (PE-60); the three method routes need a CRM role, or Administrator by name (PE-60),
and `reset-to-default/` a System Manager or Administrator. Every figure goes through the
caller's Lead or Deal row rule.

### Doctypes (1)

| DocType | Kind | Naming | Old protection | Declared fields | Old model | New route | New app | Status |
|---|---|---|---|---|---|---|---|---|
| CRM Dashboard | main | `FieldValue('title')` | reviewed-open — chart definitions, not data - `get_dashboard` filters the numbers |  | `crm_app.CRMDashboard` | `GET /api/v1/dashboards/`, `POST /api/v1/dashboards/`, `GET /api/v1/dashboards/value/`, `GET /api/v1/dashboards/search/`, `POST /api/v1/dashboards/search/`, `GET /api/v1/dashboards/<name>/`, `PATCH /api/v1/dashboards/<name>/` (replaces the screen's `frappe.client.set_value` on the layout), `DELETE /api/v1/dashboards/<name>/`, `GET /api/v1/dashboards/<name>/permissions/`, `POST /api/v1/dashboards/<name>/rename/`, `POST /api/v1/dashboards/upload/`, `POST /api/v1/dashboards/<name>/delete-attachment/`, `GET /api/v1/dashboards/<name>/assigned-users/` (every document resource takes the three; the old paths took any doctype); v2: a Sales User reads; Sales Manager, System Manager and Administrator read, create, change, delete and rename; a caller with no CRM role is refused (PE-60) (dash-1) | dashboard | built |

### Method paths (3)

| Dotted path | Verbs | Access | Old source | New route | New app | Status |
|---|---|---|---|---|---|---|
| `crm.api.dashboard.get_chart` | GET/POST | auth | `crm_app/api/dashboard.py:get_chart` | `GET /api/v1/dashboard/charts/<name>/` (`name` in the URL; `type`, `from_date`, `to_date`, `user` as query; `type` accepted and not required, PE-61; a CRM role or Administrator by name, PE-60; POST 405; the nineteen charts, dash-2 to dash-5) | dashboard | built |
| `crm.api.dashboard.get_dashboard` | GET/POST | auth | `crm_app/api/dashboard.py:get_dashboard` | `GET /api/v1/dashboard/` (`from_date`, `to_date`, `user` as query; a CRM role or Administrator by name, PE-60; POST 405; the Manager Dashboard is created, as the caller, when missing; dash-6) | dashboard | built |
| `crm.api.dashboard.reset_to_default` | POST | auth | `crm_app/api/dashboard.py:reset_to_default` | `POST /api/v1/dashboard/reset-to-default/` (no input; a System Manager or Administrator by name, PE-60; GET 405; answers the layout string; dash-6) | dashboard | built |

## INTEGRATIONS

### Doctypes (12)

| DocType | Kind | Naming | Old protection | Declared fields | Old model | New route | New app | Status |
|---|---|---|---|---|---|---|---|---|
| CRM Exotel Settings | single | default | ruled: list rule, object rule | S: `api_token`; E: `api_token`; R: `webhook_verify_token`, `api_key`, `account_sid` | `crm_app.CRMExotelSettings` | `GET /api/v1/exotel-settings/`, `PATCH /api/v1/exotel-settings/`, `GET /api/v1/exotel-settings/value/` (singleton, S25 (3); Sales Manager, System Manager and Administrator by name only; `api_token` write-only, PE-69; int-1) | integrations | built |
| CRM Telephony Agent | main | `FieldValue('user')` | reviewed-open — upstream's role table gives every CRM role read, write, create and delete, and upstream adds no row-level hook (hooks.py). Holds each agent's telephony numbers. |  | `crm_app.CRMTelephonyAgent` | `GET /api/v1/telephony-agents/`, `POST /api/v1/telephony-agents/`, `GET /api/v1/telephony-agents/value/`, `GET /api/v1/telephony-agents/search/`, `POST /api/v1/telephony-agents/search/`, `GET /api/v1/telephony-agents/<name>/`, `PATCH /api/v1/telephony-agents/<name>/`, `DELETE /api/v1/telephony-agents/<name>/`, `GET /api/v1/telephony-agents/<name>/permissions/`, `POST /api/v1/telephony-agents/<name>/rename/`, `POST /api/v1/telephony-agents/upload/`, `POST /api/v1/telephony-agents/<name>/delete-attachment/`, `GET /api/v1/telephony-agents/<name>/assigned-users/` (every CRM role, S21, PE-91; `rename/` sets `user` to the new name, PE-31; the numbers kept in step, PE-92; int-1) | integrations | built |
| CRM Twilio Settings | single | default | ruled: list rule, object rule | S: `api_secret`, `auth_token`; E: `api_secret`, `auth_token`; R: `api_key`, `twiml_sid` | `crm_app.CRMTwilioSettings` | `GET /api/v1/twilio-settings/`, `PATCH /api/v1/twilio-settings/`, `GET /api/v1/twilio-settings/value/` (singleton, S25 (3); Sales Manager, System Manager and Administrator by name only; `auth_token` and `api_secret` write-only, PE-69; int-1), `POST /api/v1/twilio-settings/fetch-applications/` (upstream's document method; the managers; PE-78; int-4) | integrations | built |
| ERPNext CRM Settings | single | default | ruled: list rule, object rule | S: `api_secret`; E: `api_secret`; R: `api_key`, `erpnext_site_url` | `crm_app.ERPNextCRMSettings` | not served (PE-83) | integrations | exception |
| Facebook Lead Form | main | `FieldValue('id')` | ruled: list rule, object rule |  | `crm_app.FacebookLeadForm` | `GET /api/v1/facebook-lead-forms/`, `POST /api/v1/facebook-lead-forms/`, `GET /api/v1/facebook-lead-forms/value/`, `GET /api/v1/facebook-lead-forms/search/`, `POST /api/v1/facebook-lead-forms/search/`, `GET /api/v1/facebook-lead-forms/<name>/`, `PATCH /api/v1/facebook-lead-forms/<name>/`, `DELETE /api/v1/facebook-lead-forms/<name>/`, `GET /api/v1/facebook-lead-forms/<name>/permissions/`, `POST /api/v1/facebook-lead-forms/<name>/rename/`, `POST /api/v1/facebook-lead-forms/upload/`, `POST /api/v1/facebook-lead-forms/<name>/delete-attachment/`, `GET /api/v1/facebook-lead-forms/<name>/assigned-users/` (Sales Manager, System Manager and Administrator by name only; `rename/` sets `id`, PE-31; int-5) | integrations | built |
| Facebook Page | main | `FieldValue('id')` | ruled: list rule, object rule | S: `access_token`; E: `access_token` | `crm_app.FacebookPage` | `GET /api/v1/facebook-pages/`, `POST /api/v1/facebook-pages/`, `GET /api/v1/facebook-pages/value/`, `GET /api/v1/facebook-pages/search/`, `POST /api/v1/facebook-pages/search/`, `GET /api/v1/facebook-pages/<name>/`, `PATCH /api/v1/facebook-pages/<name>/`, `DELETE /api/v1/facebook-pages/<name>/`, `GET /api/v1/facebook-pages/<name>/permissions/`, `POST /api/v1/facebook-pages/upload/`, `POST /api/v1/facebook-pages/<name>/delete-attachment/`, `GET /api/v1/facebook-pages/<name>/assigned-users/` (Sales Manager, System Manager and Administrator by name only; no rename, upstream sets no `allow_rename`, PE-24; int-5) | integrations | built |
| Failed Lead Sync Log | main | `Hash(10)` | ruled: list rule, object rule |  | `crm_app.FailedLeadSyncLog` | `GET /api/v1/failed-lead-sync-logs/`, `POST /api/v1/failed-lead-sync-logs/`, `GET /api/v1/failed-lead-sync-logs/value/`, `GET /api/v1/failed-lead-sync-logs/search/`, `POST /api/v1/failed-lead-sync-logs/search/`, `GET /api/v1/failed-lead-sync-logs/<name>/`, `PATCH /api/v1/failed-lead-sync-logs/<name>/`, `DELETE /api/v1/failed-lead-sync-logs/<name>/`, `GET /api/v1/failed-lead-sync-logs/<name>/permissions/`, `POST /api/v1/failed-lead-sync-logs/<name>/rename/`, `POST /api/v1/failed-lead-sync-logs/upload/`, `POST /api/v1/failed-lead-sync-logs/<name>/delete-attachment/`, `GET /api/v1/failed-lead-sync-logs/<name>/assigned-users/` (Sales Manager, System Manager and Administrator by name only; PE-71; int-5); `POST /api/v1/failed-lead-sync-logs/<name>/retry/` (upstream's `retry_sync`; PE-76; int-6) | integrations | built |
| Lead Sync Source | main | default | ruled: list rule, object rule | S: `access_token`; E: `access_token` | `crm_app.LeadSyncSource` | `GET /api/v1/lead-sync-sources/`, `POST /api/v1/lead-sync-sources/`, `GET /api/v1/lead-sync-sources/value/`, `GET /api/v1/lead-sync-sources/search/`, `POST /api/v1/lead-sync-sources/search/`, `GET /api/v1/lead-sync-sources/<name>/`, `PATCH /api/v1/lead-sync-sources/<name>/`, `DELETE /api/v1/lead-sync-sources/<name>/`, `GET /api/v1/lead-sync-sources/<name>/permissions/`, `POST /api/v1/lead-sync-sources/<name>/rename/`, `POST /api/v1/lead-sync-sources/upload/`, `POST /api/v1/lead-sync-sources/<name>/delete-attachment/`, `GET /api/v1/lead-sync-sources/<name>/assigned-users/` (Sales Manager, System Manager and Administrator by name only; `access_token` write-only, PE-69; PE-71, PE-72, PE-77; int-5); `POST /api/v1/lead-sync-sources/<name>/sync/` (upstream's `sync_leads`; PE-76; int-6) | integrations | built |
| WhatsApp Message | main | `Hash(10)` | ruled: list rule, object rule, destination re-check |  | `crm_app.WhatsAppMessage` | `GET /api/v1/whatsapp-messages/`, `POST /api/v1/whatsapp-messages/`, `GET /api/v1/whatsapp-messages/value/`, `GET /api/v1/whatsapp-messages/search/`, `POST /api/v1/whatsapp-messages/search/`, `GET /api/v1/whatsapp-messages/<name>/`, `PATCH /api/v1/whatsapp-messages/<name>/`, `DELETE /api/v1/whatsapp-messages/<name>/`, `GET /api/v1/whatsapp-messages/<name>/permissions/`, `POST /api/v1/whatsapp-messages/upload/`, `POST /api/v1/whatsapp-messages/<name>/delete-attachment/`, `GET /api/v1/whatsapp-messages/<name>/assigned-users/` (defers to the message's record, the destination re-checked on PATCH; no rename, PE-24; int-7) | integrations | built |
| CRM Product Sync Issue | child | `AutoIncrement()` | n/a |  | `crm_app.CRMProductSyncIssue` | not served (PE-83) | integrations | exception |
| CRM Telephony Phone | child | `Hash(10)` | n/a |  | `crm_app.CRMTelephonyPhone` | no route (a child of CRM Telephony Agent, read and written with it; int-1) | integrations | built |
| Facebook Lead Form Question | child | `Hash(10)` | n/a |  | `crm_app.FacebookLeadFormQuestion` | no route (a child of Facebook Lead Form, read and written with it; int-5) | integrations | built |

### Method paths (26)

| Dotted path | Verbs | Access | Old source | New route | New app | Status |
|---|---|---|---|---|---|---|
| `crm.api.whatsapp.create_whatsapp_message` | GET/POST | auth | `crm_app/integrations/whatsapp/api.py:create_whatsapp_message` | `POST /api/v1/leads/<name>/whatsapp-messages/`, `POST /api/v1/deals/<name>/whatsapp-messages/` (matched before the lead and deal record routes, so a record whose name ends in `/whatsapp-messages` or `/whatsapp-template` would not be reached by its own; the naming series, `CRM-LEAD-.YYYY.-` and `CRM-DEAL-.YYYY.-`, never makes one, only a rename could; the record in the URL, PE-88; `message`, `to`, `attach`, `reply_to`, `content_type` in the body; a CRM role or Administrator by name (PE-74) who may read the record; PE-85; int-7) | integrations | built |
| `crm.api.whatsapp.get_whatsapp_messages` | GET/POST | auth | `crm_app/integrations/whatsapp/api.py:get_whatsapp_messages` | `GET /api/v1/leads/<name>/whatsapp-messages/`, `GET /api/v1/deals/<name>/whatsapp-messages/` (the record in the URL, PE-88; a CRM role or Administrator by name (PE-74) who may read the record; PE-68, PE-85; int-7) | integrations | built |
| `crm.api.whatsapp.is_whatsapp_enabled` | GET/POST | auth | `crm_app/integrations/whatsapp/api.py:is_whatsapp_enabled` | `GET /api/v1/whatsapp/enabled/` (any signed-in account; POST 405; int-7) | integrations | built |
| `crm.api.whatsapp.is_whatsapp_installed` | GET/POST | auth | `crm_app/integrations/whatsapp/api.py:is_whatsapp_installed` | `GET /api/v1/whatsapp/installed/` (any signed-in account; POST 405; int-7) | integrations | built |
| `crm.api.whatsapp.react_on_whatsapp_message` | GET/POST | auth | `crm_app/integrations/whatsapp/api.py:react_on_whatsapp_message` | `POST /api/v1/whatsapp-messages/<name>/react/` (`reply_to_name` in the URL; `emoji` in the body, PE-86; a CRM role or Administrator by name (PE-74) who may read the record; PE-85; int-7) | integrations | built |
| `crm.api.whatsapp.send_whatsapp_template` | GET/POST | auth | `crm_app/integrations/whatsapp/api.py:send_whatsapp_template` | `POST /api/v1/leads/<name>/whatsapp-template/`, `POST /api/v1/deals/<name>/whatsapp-template/` (the record in the URL, PE-88; `template`, `to` in the body, PE-86; a CRM role or Administrator by name (PE-74) who may read the record; int-7) | integrations | built |
| `crm.fcrm.doctype.erpnext_crm_settings.erpnext_crm_settings.dismiss_sync_issue` | GET/POST | auth | `crm_app/integrations/erpnext/api.py:dismiss_sync_issue` | not served (PE-83) | integrations | exception |
| `crm.fcrm.doctype.erpnext_crm_settings.erpnext_crm_settings.get_customer_link` | GET/POST | auth | `crm_app/integrations/erpnext/api.py:get_customer_link` | not served (PE-83) | integrations | exception |
| `crm.fcrm.doctype.erpnext_crm_settings.erpnext_crm_settings.get_external_companies` | GET/POST | auth | `crm_app/integrations/erpnext/api.py:get_external_companies` | not served (PE-83) | integrations | exception |
| `crm.fcrm.doctype.erpnext_crm_settings.erpnext_crm_settings.get_open_sync_issues` | GET/POST | auth | `crm_app/integrations/erpnext/api.py:get_open_sync_issues` | not served (PE-83) | integrations | exception |
| `crm.fcrm.doctype.erpnext_crm_settings.erpnext_crm_settings.get_product_sync_status` | GET/POST | auth | `crm_app/integrations/erpnext/api.py:get_product_sync_status` | not served (PE-83) | integrations | exception |
| `crm.fcrm.doctype.erpnext_crm_settings.erpnext_crm_settings.get_quotation_url` | GET/POST | auth | `crm_app/integrations/erpnext/api.py:get_quotation_url` | not served (PE-83) | integrations | exception |
| `crm.fcrm.doctype.erpnext_crm_settings.erpnext_crm_settings.is_erpnext_installed` | GET/POST | auth | `crm_app/integrations/erpnext/api.py:is_erpnext_installed` | not served (PE-83) | integrations | exception |
| `crm.fcrm.doctype.erpnext_crm_settings.erpnext_crm_settings.prefill_quotation_items` | GET/POST | auth | `crm_app/integrations/erpnext/api.py:prefill_quotation_items` | not served (PE-83) | integrations | exception |
| `crm.fcrm.doctype.erpnext_crm_settings.erpnext_crm_settings.run_product_sync` | GET/POST | auth | `crm_app/integrations/erpnext/api.py:run_product_sync` | not served (PE-83) | integrations | exception |
| `crm.integrations.api.is_call_integration_enabled` | GET/POST | auth | `crm_app/integrations/api.py:is_call_integration_enabled` | `GET /api/v1/telephony/integrations/` (any signed-in account; POST 405; int-1) | integrations | built |
| `crm.integrations.api.set_default_calling_medium` | GET/POST | auth | `crm_app/integrations/api.py:set_default_calling_medium` | `POST /api/v1/telephony/default-medium/` (`medium` in the body; the caller's own row; PE-93; GET 405; int-1) | integrations | built |
| `crm.integrations.exotel.handler.handle_request` | GET/POST | guest | `crm_app/integrations/exotel/handler.py:handle_request` | `GET /api/v1/webhooks/exotel/`, `POST /api/v1/webhooks/exotel/` (guest, `key` in the query string only; the event in the query string on GET, in the body over it on POST: multipart, form-encoded or JSON; PE-98; int-3) | integrations | built |
| `crm.integrations.exotel.handler.is_integration_enabled` | GET/POST | auth | `crm_app/integrations/exotel/handler.py:is_integration_enabled` | `GET /api/v1/telephony/exotel/enabled/` (any signed-in account; POST 405; int-1) | integrations | built |
| `crm.integrations.exotel.handler.make_a_call` | GET/POST | auth | `crm_app/integrations/exotel/handler.py:make_a_call` | `POST /api/v1/telephony/exotel/calls/` (`to_number`, `from_number`, `caller_id` in the body, the last two optional, the first PE-95; any signed-in account; GET 405; int-3) | integrations | built |
| `crm.integrations.twilio.api.generate_access_token` | GET/POST | auth | `crm_app/integrations/twilio/handler.py:generate_access_token` | `POST /api/v1/telephony/twilio/access-token/` (any signed-in account; GET 405; int-2) | integrations | built |
| `crm.integrations.twilio.api.is_enabled` | GET/POST | auth | `crm_app/integrations/twilio/handler.py:is_enabled` | `GET /api/v1/telephony/twilio/enabled/` (any signed-in account; POST 405; int-1) | integrations | built |
| `crm.integrations.twilio.api.twilio_incoming_call_handler` | GET/POST | guest +request | `crm_app/integrations/twilio/handler.py:twilio_incoming_call_handler` | `POST /api/v1/webhooks/twilio/incoming-call/` (guest, signed by Twilio; the form's fields only, another body 415; GET 405; PE-67, PE-90; int-2) | integrations | built |
| `crm.integrations.twilio.api.update_call_status_info` | GET/POST | guest +request | `crm_app/integrations/twilio/handler.py:update_call_status_info` | `POST /api/v1/webhooks/twilio/call-status/` (guest, signed by Twilio; the form's fields only, another body 415; GET 405; PE-75, PE-79, PE-90; int-2) | integrations | built |
| `crm.integrations.twilio.api.update_recording_info` | GET/POST | guest +request | `crm_app/integrations/twilio/handler.py:update_recording_info` | `POST /api/v1/webhooks/twilio/recording/` (guest, signed by Twilio; the form's fields only, another body 415; GET 405; PE-75, PE-90; int-2) | integrations | built |
| `crm.integrations.twilio.api.voice` | GET/POST | guest +request | `crm_app/integrations/twilio/handler.py:voice` | `POST /api/v1/webhooks/twilio/voice/` (guest, signed by Twilio; the form's fields only, another body 415; GET 405; PE-67, PE-90; int-2) | integrations | built |
