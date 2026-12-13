# As built — what `backend_v2` actually contains

**Status: FOUNDATION built through its final records (2026-11-15); its gate has not yet
changed the unit status to Done.**

This file describes the code that exists, not the code that is planned. **Where it and a
spec disagree, this file wins**: specs are written before the code and go stale; this
file is written after the code and is kept true. **Where this file and the code disagree,
the code wins**, and this file is corrected in the same commit.

Each unit updates it before its gate: what it added, and the recipes the next unit
needs. **Paths are from the repository root.**

---

## 1. What exists

The Django project skeleton is in place with separate base, local and test settings.
It installs the ten top-level apps in the settled order, includes each app's URLconf
explicitly under `/api/v1/`, and exposes Django admin under `/admin/`.

`core` now supplies the legacy-compatible exception classes and error body, the DRF
`api_exception_handler`, the `{"message": ...}` / `{"data": ...}`
`EnvelopeRenderer`, merged input parsing, surplus-input binding, and `BaseAPIView` for
endpoints that are not resources.
It also supplies the default authenticated permission and the registry-free `DOCTYPE`
and `IS_CHILD_TABLE` model metadata readers. Authentication backends are deliberately
limited to `accounts.authentication.VersionedJWTAuthentication`; guest views opt out of
the default permission, while authentication still runs when they carry a token.

`core.models.BaseDocument` supplies the standard document fields, server timestamps,
user foreign keys, fetch-from, email and text-Link validation, and the create lifecycle.
Its seven naming strategies live in `core.naming`; naming-series counters are incremented
under a row lock. `AutoIncrementDocument` replaces the string primary key with an integer
one. Model metadata is declared as ordinary inherited class attributes, without a
metaclass. `tests_support`, installed only by the test settings, contains small models
covering every naming strategy and the completed generic-layer tests.

Change history is withheld from the API and stored in `core.models.Version`, named with
`Hash(10)`. A document opts in with a `TRACKED_FIELDS` class attribute; `BaseDocument`
snapshots those values when loading, writes one `{"changed": [[field, old, new], ...]}`
row after a save that changes any of them, stamps its owner from the explicit
`save(user=...)` user, and refreshes the snapshot for a second save on the same instance.
Creates and saves that alter no tracked field write no row. The daily 00:10 task deletes
only versions whose `ref_doctype` is `CRM View Settings` and whose creation is more than
14 days old. That doctype deliberately does not opt into tracking today, so normal saves
give the task nothing to delete; keeping the narrow task implemented makes later view
tracking safe without ever applying retention to Lead, Deal, or other timeline history.
Deleting a document also deletes every `Version` row that names its doctype and name.
`references_handled()` suppresses only per-row reference cleanup, while
`children_and_references_handled()` suppresses both child and reference cleanup after a
batch caller has run both batch helpers. The cleanup table registers `ToDo` (ASSIGNMENTS)
and `Version`, so a document's delete deletes its ToDos too; ACTIVITIES adds Comment, File,
and Communication when their models exist, with a Communication's reference cleared rather
than deleting the email.

The four authentication routes are explicit in `accounts/urls.py`: login and refresh
are guest POST endpoints, logout is an authenticated POST endpoint, and `auth/me` is an
authenticated GET endpoint. Each accepts the route both with and without its trailing
slash. Login preserves the old input aliases, response shape, case-insensitive account
lookup, disabled-user wording and paired IP/account lockout. Refresh tokens rotate and
are recorded in SimpleJWT's blacklist tables; logout blacklists a supplied refresh token
without revoking other sessions.

Every issued token carries the user's `token_version`. Authentication and refresh both
refuse a stale version; a missing claim counts as version zero, which no account holds:
every account starts at a random version (`new_token_version()`, at most 2**62, a
`PositiveBigIntegerField`; PE-32), and `accounts/0006` gave every existing row a fresh one
once. `accounts.authentication.bump_token_version()` uses an
`F()` update and reloads the user. `User.save()` calls it on every save while the user is
disabled, preventing old tokens from becoming valid again after re-enabling. The only
other trigger, `update_password` with `logout_all_sessions`, is ACCOUNTS'; a password
change or plain reset revokes nothing (`specs/ACCOUNTS.md` §4.4).

`core.security` resolves the request IP from `REMOTE_ADDR`, consulting
`X-Forwarded-For` only for the configured trusted proxy count. It stores consecutive
login failures in the configured cache, separately for IP and account, and provides a
request-aware rate-limit decorator for the later password endpoints. Login itself uses
the lockout tracker, not the flat rate limiter.

Celery loads one explicit `BEAT_SCHEDULE` from each app and refuses duplicate schedule
keys. Channels sends HTTP to Django and exposes `ws/realtime`; until NOTIFICATIONS adds
the real consumer, every WebSocket connection is closed without acceptance using code
4001.

`accounts.User` is the custom `AUTH_USER_MODEL`. Its string primary key is normalized to
a stripped, lowercased email except for the literal `Administrator` and `Guest` rows. It
stores its own `creation` and `modified` timestamps, exposes `enabled` as Django's
`is_active`, and derives CRM roles from Django groups; the literal Administrator always
also has the Administrator role. `UserManager.create_superuser` grants System Manager,
because CRM authority does not come from Django's `is_superuser` flag.

ACCOUNTS routes `User` (`specs/ACCOUNTS.md` §4.1) without making it a `BaseDocument`: it
has none of the standard fields. It declares `DOCTYPE = "User"`, so `model_for_doctype`,
the delete-time dynamic-link check, the DocType search and the delete cascade find it
(`core.children.connect_cascades` connects every non-child model with a `DOCTYPE`).
`User.save()` accepts and ignores the resource recipe's `user=` actor and, like
`BaseDocument`, forces an insert on create, so a name differing only by case is a
duplicate (409, the raw body: `User` has no naming strategy), never an update.
`UserViewSet` (`/api/v1/users/`) carries the old static rules, answers `user_emails`
(CONFIGURATION's User Email rows) only to the user themself, System Manager and
Administrator, `[]` to any other reader (PE-27, the Codex follow-up), ignores a `name`
sent on update (PE-7), and opts in to search and
rename only — never export, bulk update or bulk delete. Rename (PE-32, ACCOUNTS §10,
`accounts/rename.py`) is System Manager's or Administrator's; it normalises the new
name, refuses a built-in and anything but one plain address, checks the name case-
insensitively, and inside its transaction sets `email`, clears the reset key, draws a
fresh token version, blacklists the refresh tokens and rewrites `_assign` / `_liked_by`;
the old name's lockout counter is cleared on commit (through `LoginAttemptTracker`, keyed
as login keys it). (CRM Invitation, too, opts in to rename, with its write rule.) The
User resource's directory and role
actions (`directory/`, `info/`, `add-existing/`, `<name>/update-role/`,
`<name>/remove-crm-roles/`) read `User` directly, as the old endpoints did; the two
per-user role actions never load the target through `get_object()`.
`CRMSalesHierarchy` (`/api/v1/sales-hierarchies/`) is a `TreeDocument` parented by
`reports_to`; System Manager alone writes it.

The front door (ACCOUNTS milestone 2) is guest-reachable and lives in
`accounts/front_door.py` and `accounts/invitations.py`: `auth/reset-password/` answers
one sentence on every branch; `auth/update-password/` sets a password by reset key (410
`LinkNoLongerValid` for a dead link) or old password (through the login lockout, 401
`WrongPassword`) and answers login's token pair, with `logout_all_sessions` as the only
revocation trigger besides a save while disabled; `auth/accept-invitation/` redeems by
key. Reset keys (`accounts/password_reset.py`) are SHA-256 at rest and claimed by one
conditional update. `CRMInvitation` (`/api/v1/invitations/`) is listed, read and deleted
by the manager pair only, with `key` sensitive; System Manager or Administrator also
create and change one through the resource (PE-8), with `email` and `role` set once.
The key is minted by `accounts.invitations.new_invitation_key`, called by the resource
create and by `invitations/invite-by-email/`, never by the model. Its `save()` queues
`accounts.send_invitation_email` with `transaction.on_commit` on every insert — a test
that wants the mail at once patches `accounts.models.transaction` (see
`tests/test_invitations.py`), and one test proves the deferral. System mail goes through
`core/mail.py`: today only the settings-configured account (`EMAIL_HOST`), which
CONFIGURATION extends with saved Email Accounts tried first. `accounts.tasks.BEAT_SCHEDULE`
runs `expire_invitations` at 00:00 and `flush_expired_tokens` at 01:00. No beat entry or
task names a queue; `CELERY_TASK_DEFAULT_QUEUE = "default"` in the base settings puts
every `backend_v2` task on the queue the old backend uses
(`backend/config/settings/base.py:317`), so a worker started the old way receives them.

CONFIGURATION's first milestone (`configuration/views.py`, `specs/CONFIGURATION.md` §4.1)
serves the Desk plumbing with no model: `desk/apps/` (the CRM entry for a CRM role, `[]`
otherwise), `desk/site-info/` (`{}`, System Manager or Administrator), `desk/telemetry-config/`
(on only when both `POSTHOG_PROJECT_ID` and `POSTHOG_HOST` are set), `demo/clear/` (POST,
the manager pair or Administrator, answers `null`) and the guest `translations/` (`{}`).
Administrator passes each gate by name, not by its groups.

Its second milestone (`configuration/models.py`, §4.2) adds the reference data and the
boot call. `SystemSettings` is the first production `SingletonDocument` (`system-settings/`,
System Manager or Administrator only, reads included); `POST boot/` is the guest
`get_context_for_dev` and writes a missing System Settings row again from
`FRAPPE_SYSDEFAULTS` with Administrator as the actor. Country, Language and Currency are
document resources with link search (`<resource>/search/`); Currency is read only by the
CRM and accounting roles. Data migrations write the System Settings row (`0002`) and the
250 countries, the currencies (nine enabled) and the languages (`0004`) from
`configuration/data/`, copies of `backend/crm_app/data/`; they are not dev data. Onboarding
status lives at `onboarding/status/` (GET reads, POST updates the caller's own column).

Its third milestone (§4.3) adds FCRM Settings at `crm-settings/` (everyone reads; the
manager pair or Administrator writes; `access_key` restricted; no list route, PE-11) with
its inline CRM Dropdown Item rows; data migration `0006` writes the row and the six
standard items, and `FCRMSettings.load_or_create(user=...)` adds them only when it
creates the row. `core/http.py` is the one outbound HTTP helper (timeout and retry
policy), ported whole for every later caller. `configuration/exchange_rate.py` serves
`GET exchange-rate/` (PE-10, PE-12); `ENABLE_EXCHANGE_RATE_API` is off in the test
settings. A settings record's `value/` refuses a field it does not list (PE-13). The
`.http` generator serves a singleton's document URLs at its root and marks a list-shaped
read of one `# @retired PE-11`.

Its fourth milestone (§4.4) adds Email Account at `email-accounts/` (System Manager or
Administrator lists, reads, writes, renames and deletes; anyone else gets an empty list
and 403, PE-27; `password` and `api_secret`
encrypted and never served; eleven mail-server fields restricted) and
`email-accounts/setup/` (`create_email_account`, credentials checked before the row
exists). `core/mail.py` holds the server checks (`smtp_settings`, `check_smtp`,
`check_imap`, `validate_email_account`) and reaches saved accounts through
`MAIL_ACCOUNT_PROVIDER = "configuration.mail"` (system check `core.E003`):
`find_outgoing_account` tries a saved account before the config account, `open_backend`
sends a saved account through its own SMTP settings, and `default_signature()` is the
signature fallback `accounts` uses. An Email Account's `save()` links it to the user
whose address it is, as a User Email row on that user's `user_emails`, which only System
Manager writes through User. A non-empty password or API secret sent on create or
update is stored (PE-30), and a rename sets `email_account_name` (PE-31).

Its fifth milestone (§4.5) adds field metadata. `configuration/data/doctype_meta.json` is
the old 39-doctype file, read by `configuration/field_meta.py` (with a model fallback on
`TEXT_LINK_FIELDS`, `DYNAMIC_LINK_FIELDS`, `ATTACH_FIELDS` and choices; since ACTIVITIES
milestone 7 `ATTACH_FIELDS` also connects attach-on-save) and regenerated by
`scripts/generate_field_meta.py`; `tests/test_field_meta.py` compares the two, and CI
checks out upstream frappe/crm so it runs there. `configuration/metadata.py` says what
exists: a declared doctype that is served, or a child of a served resource; a withheld
doctype is 404 (PE-14), a child answers `meta/doctype/` (and, from milestone 6, the
layout calls) but no other field helper (PE-15), and every answer
leaves out the fields the caller may not read (PE-16). Routes: `meta/doctype/`
(`getdoctype`), `meta/fields/`, `meta/sort-options/`, `meta/filterable-fields/`,
`meta/group-by-fields/`, and `user-settings/` (the caller's own `UserSettings` row, a plain
model). `configuration/export_fields.py` gives a resource's export its field labels and
types through `export_field_info_for(model)`. The `.http` generator makes a `meta/` block
about an unbuilt doctype wait for its unit.

Its sixth milestone (§4.6) adds layouts, form scripts and quick filters. Resources:
`fields-layouts/` (everyone reads; Administrator or the manager pair writes),
`form-scripts/` (everyone reads; System Manager or Administrator writes, PE-17) and
`global-settings/` (open to every role). `configuration/layouts.py` holds the rule both
the resource and the layout calls apply: a layout is valid JSON (PE-12c) whose field
lists hold fieldnames (PE-18), refused on save and left out on read.
`configuration/fields_layout.py` serves `fields-layouts/layout/`,
`sidepanel-sections/` and `save/` (the default layout walks the metadata file's breaks;
save is System Manager or Sales Manager by role), and `configuration/quick_filters.py`
serves `meta/quick-filters/` and `meta/quick-filters/update/`. All five check the doctype
through `model_or_404`: a child table answers the layout and its save, nothing else
(PE-15), and fields the caller may not read are left out (PE-16).
`configuration/form_scripts.py` has `get_form_script`, an internal helper for
`get_data`, not a route. The 14 default layouts, 6 quick filters and 3 standard form
scripts are written by the data migration `configuration/0012_default_rows`, from
`configuration/data/default_rows.json` (CONFIGURATION §10; the owner, 20 Nov 2026);
`configuration/restore.py` holds the file's shared constants. The `.http` generator also makes a layout call about an unbuilt doctype
wait, and `WAITS_WITH` names the blocks that read rows an earlier waiting block writes.

Its seventh milestone (§4.7) adds saved views. `view-settings/` is CRM View Settings
(integer names, no `TRACKED_FIELDS`, a guard says so); `configuration/view_settings.py`
holds the read and write rules the resource and the calls share, and the calls:
`create-view/`, `update-view/`, `standard-view/`, `set-as-default/`, and on a view
`delete-view/`, `pin/`, `public/`, `kanban-columns/`; `GET views/` is `get_views`. On
the resource `user`, `public`, `is_standard` and `is_default` are `READONLY_FIELDS` and a
create stamps the caller (PE-19); `public` also applies the read rule (PE-20);
`set_as_default` with a name and the kanban refresh act on the caller's own or readable
view (PE-21); crashes are 417 or 404 (PE-12d). No view call checks the doctype.
`configuration/list_views.py` holds the seam milestone 8 fills: `list_definition_for(dt)`
answers the ViewSet's `list_view_class`, else the base `ListView` (Name and Last
Modified), and nothing for an unknown, child or withheld doctype. A kanban's default
columns come from the metadata file, a Link target's rows through that target's own list
rule. The `.http` generator gained `SPLIT_EXPECTS`, `WAITS_FOR_UNIT` and `WAITS_ALONE`
for `07`'s view blocks.

Its eighth milestone (§4.8) adds the list engine. `configuration/mixins.py`'s
`ListViewMixin` serves `GET` and `POST <resource>/list-view/` (the old `get_data`) on a
resource that opts in; `configuration/list_engine.py` runs it on that resource's
row-ruled queryset and its readable, filterable and sortable lists: the list and
group-by path (the caller's saved standard view, the definition's columns, rows, hidden
fields and `parse`, the `fields` block with the old types, PE-16 last), `is_default`
from a named view under the read rule, group-by options, and the kanban branch (columns
from a served Link target or a field's choices, the definition's kanban defaults, a
manual card order, `all_count`; any number of sent columns). A resource names its definition as
`list_view_class`, a class in its app's `list_views.py` (FOUNDATION Q6): the base
`ListView` is the old fallback, `accounts/list_views.py` holds `UserListView` (User has
no list-view route), `contacts/list_views.py` Contact's and Organization's, and
`tests_support` defines Widget's. A card's four badge counts
come from the module `KANBAN_COUNTS_PROVIDER` names (`configuration/kanban_counts.py`,
check `configuration.E001`), 0 each until ACTIVITIES names its own. `tests_support` and
CONTACTS (milestone 7) opt in so far, so `get_data`'s route-map row stays unbuilt until
SALES and ACTIVITIES opt their resources in; `07` 5.8 runs as the generic 404.

CONTACTS (`specs/CONTACTS.md`) starts with two changes to the shared actions in `core`
(milestone 0, PE-25, PE-26; §2's bulk delete paragraph). Its first milestone adds the
reference data in the `contacts` app: `salutations/` and `genders/` (everyone reads,
System Manager or Administrator writes; the rows written by a data migration) and
`industries/` (a CRM role, PE-29), each with `search/`. The lists are in
`contacts/reference_rows.py`; the salutations and genders come from `contacts/0002`
and the 51 industries from `contacts/0004_industries` (CONFIGURATION §10).
Its second milestone adds `addresses/` (a CRM role reads, writes and creates, PE-29;
System Manager or Administrator deletes) with its Dynamic Link rows (`links`, a polymorphic
child declared on the model). An address is named `<title>-<type>` plus the collision
number, and its save deduplicates its links, stores each linked document's name as its
title (as `backend/`) and clears a preferred
flag on the other addresses linked to the same document. Search reads the old
`address_query` link filters and hides disabled addresses. A record a Dynamic Link row
names cannot be deleted, and the refusal names the row's place ("at Row: <idx>"), as
for every child-table row.

Its third milestone adds `contacts/` (PE-29: a CRM role reads, writes and creates; delete
is the owner's, a System Manager's or Administrator's, with a CRM role) with Contact Email
and Contact Phone inline (`email_ids`, `phone_nos`, the serializer's `CHILD_TABLES`). A
contact is named by its full name (`company_name` when there is none) plus the collision
number; its save recomputes `full_name` and the mirror columns `email_id`, `mobile_no`,
`phone` from the primary rows (only the email rule promotes a lone row), and fills `user`
from the User with that email (PE-35). Row signals re-derive them, with `update()`, when
one row is saved or deleted outside a document write, and stand down while the contact
itself is deleted. `Contact.address` is PROTECT (owner, A-74): every delete door refuses
an Address, Salutation or Gender a contact names (`core.delete.check_static_links_batch`,
PE-34, before the dynamic links). An address created with no links takes the links of the
Contact whose email is its owner's (`Address.link_address`, the old backend's port). It does
nothing today: Contact has no `links` table, so no Dynamic Link row has parenttype Contact;
it runs on create only, where upstream runs it in every `validate` (v15 `address.py:74-89`).
Recorded, as `backend/` (A-79 finding 9). The row signals' "contact is being deleted"
marker is a context variable raised in `pre_delete` and lowered in `post_delete`; a delete
that fails in between leaves it raised for that thread, as in the old backend
(`models.py:2113`; A-79 finding 10). Contact's field metadata appends its two Table rows
(`TABLE_FIELD_LABELS`, read through the routed ViewSet's `CHILD_TABLES`), so its
`getdoctype` bundle is Contact, Contact Email, Contact Phone.

Its fourth milestone adds the contact calls (`contacts/actions.py`):
`<name>/create-new-email-or-phone/` (the first email or number becomes primary, the row
gets the next `idx`, PE-36; one transaction), `<name>/set-as-primary/` (two set-based
flag updates and one derive in a transaction, FINDINGS 67) and `search-emails/` (lists `[full_name, email_id, name]`,
through the Contact list rule). A missing or refused contact is 403 "Not permitted" before
the field is read, never the base 404; a missing argument is 417 (PE-12f). Both writes
re-derive `user` with the mirror columns (PE-35). The row routes
(`contacts/child_rows.py`), `PATCH`/`DELETE <name>/email-ids/<row>/` and
`.../phone-nos/<row>/`, look the row up first: a missing row, one of another contact or
table, or a missing contact is 404 "<DocType> <row> not found"; a refused edit is 403
"Not permitted to write Contact", a refused delete 404 "DocType <DocType> not found".
`PATCH` writes only the row's non-relation columns, never the four caches, saves the
contact again and answers its document; standard fields alone are 417 "Cannot edit
standard fields"; `DELETE` answers null.

Its milestone 6a opts Contact in to the shared actions (§8): rename (PE-24; the email and
phone rows follow their foreign key, Dynamic Link rows `DYNAMIC_LINK_FIELDS`), bulk delete
with `bulk_delete_remove_contact = True` (PE-25), linked documents (PE-26, PE-34), bulk
update and export (`export_field_info_for(Contact)`, the first production provider). Each
takes Contact's own rules: write for rename, bulk update and unlink, the per-item delete
rule for bulk delete, the list rule for export (PE-29).

Its milestone T adds CRM Territory (`contacts.CRMTerritory(TreeDocument)`, migration
`contacts/0006`) at `territories/`: list, create, read, PATCH, delete, `value/`,
`search/`, `permissions/` and `rename/` (PE-31 sets `territory_name`), under PE-29's rule
as CRM Industry. The bounds are rebuilt by `TreeDocument` on every write, including a
rename (the old row's queryset delete) and a delete (PE-37). A territory with children is
refused on delete by the PROTECT parent link through PE-34's static check (417
`LinkExistsError`). A parent and its child deleted together pass the static check, which
skips links within the batch, and are then refused by the PROTECT foreign key itself
(`ProtectedError`); Territory serves no bulk delete, so no route reaches that case
(A-79 finding 4; `tests/test_territory_tree.py` pins it).

Its milestone 5 adds CRM Organization (`contacts.CRMOrganization`, migration
`contacts/0007`) at `organizations/`: list, create, read, PATCH, delete, `value/`,
`search/` (by `name`), `permissions/`, under PE-29's rule as CRM Industry, and
`organizations/directory/` (old `get_organizations`: a CRM role, else 403 "You are not
permitted to access CRM resources."; every column of every organization the list rule
shows, ordered by name, no limit). `industry` and `territory` are PROTECT foreign keys;
`currency` and `address` are text Links, checked on save, and an Address an
Organization names is refused on delete (PE-34). Its `save()` sets the exchange rate
after the Link check unless `update_fields` is passed (FINDINGS 63), and assigns the
name before either, as upstream's `insert`, so a missing name is refused before any
provider is asked. A Currency an Organization names is refused on delete too (PE-34).
Known limit: an organization named exactly `directory`, `value`, `search`, `export`,
`bulk-delete` or `bulk-update` is not reached by its record route, which the collection
action of that name answers first (S25 (8), as on every resource).

Its milestone 6b opts CRM Organization in to the shared actions (§8), as 6a did Contact
but without `bulk_delete_remove_contact`: rename (PE-24; PE-31 sets `organization_name`;
an Address's Dynamic Link rows follow), bulk delete, linked documents, bulk update and
export (`export_field_info_for(CRMOrganization)`), each under PE-29's rule. As for a
Contact, an organization an Address's links name fails in a bulk delete: the clearing
blanks only the linked document's `reference_*` and direct Link fields, so the
Address's Dynamic Link row stays and the dynamic check refuses that item (old
`doc.py:691-715`, upstream `crm/api/doc.py:721-749`, v15 `delete_doc.py:141-153`); since
the Codex follow-up the rest of the batch is deleted, as upstream (PE-40). A Contact's `company_name` is not repointed
on a rename, as upstream (a Data field, no `after_rename`), so the organization page's
Contacts tab is empty after a rename (U-6). An exported `annual_revenue` cell is the
six-place decimal, as the old backend writes it; upstream's is a float.

Its milestone 7 opts Contact and CRM Organization in to the list engine
(`ListViewMixin`, `contacts/list_views.py`): `contacts/list-view/` and
`organizations/list-view/` with `ContactListView` and `OrganizationListView`, the old
`default_list_data` with its widths; Organization's rows also carry upstream's
`currency` (PE-38). The `.http` builder sends `get_data` to the named doctype's own
`list-view/` route, as `search_link` to its `search/`, and makes it wait for that
doctype's unit until the route is built. They are the first production resources to
opt in; `get_data`'s route-map row stays unbuilt until SALES and ACTIVITIES opt theirs in.

NOTIFICATIONS (`specs/NOTIFICATIONS.md`) milestone 1 adds `notifications.CRMNotification`
at `notifications/` with `rename/`. A notification is its recipient's: an ordinary user
lists, reads, updates, renames and deletes only those addressed to them, and creates none;
Administrator and System Manager work on every one. `reference_fields = ("to_user",)`
re-runs the write rule on an update that readdresses one, so a recipient cannot move it
into another user's bell (PE-44). Both User links are PROTECT, so a user named in a
notification, as recipient or sender, cannot be deleted while it exists (PE-45).
`comment` is a plain name column until ACTIVITIES brings Comment. The model carries the
linked-documents dialog's title and reference-clearing hooks. The bell is
`notifications/inbox/` and `notifications/mark-as-read/` (`notifications/services.py`):
both are the caller's own for everyone, Administrator and System Manager included,
whatever the resource's rule lets them see. `services.notify_user(values, user=...)` is
how other units raise a notification: never to the actor, never a second identical one.
Milestone 2 adds realtime: `core/realtime.py`, the `ws/realtime` consumer, the
`ENABLE_REALTIME` switch, a notification's `crm_notification` event on every save, and
bulk delete's upstream `progress` and `msgprint` events to the requester (§2 "Background
work and live events").

ASSIGNMENTS (`specs/ASSIGNMENTS.md`) adds, in `activities`, ToDo (withheld: no route),
whose rows are the assignments and keep each document's `_assign` display cache
(`activities/assignment.py`; permission code reads ToDo, never `_assign`), and whose writes
notify the assignee for Lead, Deal and Task (`activities/todo_notifications.py`). It adds
the Assignment Rule model and its two child tables (withheld with `ROW_RULES` until
ACTIVITIES milestone 10 routed it), `core.templates.render_template`, and the engine
(`activities/engine.py`). The engine's save hook is a `pre_save` and a `post_save` receiver
per eligible model, User included, connected in `ActivitiesConfig.ready()`; the actor is
the saved row's writer stamp. A model that sets `RUNS_ASSIGNMENT_RULES_AFTER_OWNER_SYNC`
calls `engine.run_after_save(instance, by=...)` itself (SALES' Lead and Deal).

SLA (`specs/SLA.md`) milestone 1 adds the `sla` app's seven models: CRM Communication Status
(moved from SALES; `Open` and `Replied` written by `sla/0002`), CRM Holiday List with its
`holidays`, CRM Service Level Agreement with `working_hours` and `priorities`, and CRM Rolling
Response Time, whose parents declare it in `POLYMORPHIC_CHILD_TABLES`. Three resources:
`service-level-agreements/` (Administrator, System Manager and Sales Manager only, reads
included; `core/roles.py`), `holiday-lists/` and `communication-statuses/` (a CRM role,
PE-49). Each serves list, record, `value/`, `search/`, `permissions/` and rename; no shared
bulk action, export, linked documents or list view. An agreement validates its default and
its `condition_json` on a full save; a condition on a doctype with no model answers 404
"DocType {0} not found". A holiday list runs upstream's `validate` (PE-48) on a full save,
which the route repeats after writing the rows.

SLA milestone 2 adds the engine (`sla/engine.py`: `get_sla`, `SLAEngine`, `apply_sla`, ported
line for line from the old `crm_app/sla.py`) and `sla.models.SLAFieldsMixin`, the nine SLA
columns a Lead or Deal carries. A model using it calls `save_with_sla(super().save, validate,
user=..., **kwargs)` from its `save`: on a full save the agreement is selected before the
record's validation and applied just before the write; `update_fields` skips all of it; a
full update of an existing record runs inside `transaction.atomic`, so a rolling-response row
rolls back with a failed parent write. The parent declares
`POLYMORPHIC_CHILD_TABLES = {"rolling_responses": "sla.CRMRollingResponseTime"}`. The engine's
reads are the server's (three reviewed direct reads): the agreements' manager rule limits the
routes, not the engine. `tests_support.SLARecord` stands in for Lead and Deal until SALES.
There is no scheduled SLA job.

SALES (`specs/SALES.md`) milestone 1 adds the `sales` app's five vocabularies: CRM Lead
Status, CRM Deal Status, CRM Lead Source, CRM Lost Reason and CRM Product (which fills a blank
`product_name` from `product_code` on every save). Their default rows (7 lead statuses, 7 deal
statuses, 14 sources, 9 lost reasons) are written by `sales/0002` from `sales/reference_rows.py`.
Each resource (`lead-statuses/`, `deal-statuses/`, `lead-sources/`, `lost-reasons/`,
`products/`) serves list, record, `value/`, `search/`, `permissions/` and rename to a caller with
a CRM role (PE-49), and no shared bulk action, export or list view.

The CRM-role check those resources and CONTACTS, SLA and SALES share is one module,
`core/roles.py` (L-9): `has_crm_role`, `is_manager`, and their list rules
`crm_role_list_rule` and `manager_list_rule`. `lead-sources/` splits it as upstream's role
table does (PE-49 option B, L-11): a CRM role reads, a manager creates, writes, renames and
deletes.

SALES milestone 2 adds the two child tables Lead and Deal share, both polymorphic (string
`parent`/`parenttype`; each parent declares them in `POLYMORPHIC_CHILD_TABLES`): CRM Products,
whose save computes `amount`, `discount_amount` and `net_amount` and then rewrites the
parent's `total` and `net_total` with an `update()` that leaves `modified` alone
(`sales.models.recalculate_parent_totals`, the old server-side port of upstream's form
script), and CRM Status Change Log, whose `from` and `to` columns are installed with
`add_to_class`. `tests_support.ProductHolder` stands in as their parent until Lead and Deal.

SALES milestone 3 adds CRM Lead, withheld until milestone 4 routes it. `sales.models.SalesDocument`
holds what Lead and Deal share, in the old save order: the `Open` communication status default,
then `save_with_sla` (SLA selection; the status default and the record's `run_validate`; the
SLA engine; the write), then the status change log, the owner sync (a ToDo for a new or
changed owner, never removed) and one `engine.run_after_save` (the models set
`RUNS_ASSIGNMENT_RULES_AFTER_OWNER_SYNC`). `save(..., ignore_mandatory=True)` is Frappe's flag
(data import). `sales/signals.py` moves the owner on a ToDo write: a new assignment makes the
assignee the owner, a cancelled one clears it, by `update()`. `sales/permissions.py` is the
row rule, `ROW_RULES` on the model: a CRM role first (PE-50), then the old hierarchy rule,
assignment read from ToDo with Cancelled excluded.

The linked-document scan and its unlink and delete actions take only doctypes that have a
route (`core/mixins/linked.py` `_served_rules`, Codex R-42): `ROW_RULES` declared for the link
scan alone do not admit a doctype there. Assignment Rule (withheld, `ROW_RULES`) was therefore
out of it until ACTIVITIES milestone 10 routed it; the delete refusal for a linked record (`core/delete.py`)
is unaffected.

SALES milestone 5 adds CRM Deal (withheld until milestone 6 routes it) and its `contacts` rows
(CRM Contacts, fetching five fields from the Contact on every save). Deal uses `SalesDocument`'s
save order with its own `run_validate` (on update the primary contact and its details; the
forecasting chain; the lost reason; the exchange rate) and `before_write` (a Won-type status sets
today's `closed_date`). `configuration.exchange_rate.ExchangeRateMixin` is the one
`update_exchange_rate` that CRM Organization and CRM Deal share. The contact-row helpers take the
acting user (`set_primary_contact(..., user=)`, `sync_contact_fields(user=)`).

ACTIVITIES (`specs/ACTIVITIES.md`) milestone 1 adds CRM Task (`activities/models.py`, an
integer key): `tasks/` with the record routes, `search/`, the shared bulk delete, bulk update,
linked documents and export, and the list view (`TaskListView`, the old definition and kanban
settings verbatim); no rename (PE-24). The rule is a CRM role (PE-55, `core/roles.py`) and
nothing more: a task never follows the lead or deal it names. `assigned_to` is an assignment:
a save that sets it assigns, one that changes it cancels the previous user's ToDo and assigns
the new one, one that clears it cancels (`CRMTask.save`, through `activities/assignment.py`).
A bulk action reports a task's name as a string, as the old route does
(`backend/crm_app/api/bulk_update.py:60`).

ACTIVITIES milestone 2 adds FCRM Note (`notes/`): the record routes, `search/` (by `name` and its
`SEARCH_FIELD`, `title`), rename (PE-24), export and the list view (`NoteListView`: no columns,
the old rows). The same rule as Task: a CRM role (PE-55), never the note's lead or deal. A note
keeps no version history, as `backend/`; a new note names a lead by default.

ACTIVITIES milestone 3 adds CRM Call Log (`call-logs/`, migration `activities/0005`): the record
routes, `search/`, rename (PE-24), bulk delete, linked documents, export and the list view
(`CallLogListView`, the old definition; every row goes through `parse_call_log`). Not bulk
update (`CallLogsListView.vue:175-183`). The rule is Task's and Note's: a CRM role (PE-55),
never the call's lead or deal. A call is named by `id`; a blank `id` gets 12 hex characters
and a blank `telephony_medium` "Manual" on create (`CRMCallLog.save`). `links` is the Dynamic
Link table (`POLYMORPHIC_CHILD_TABLES`), so a record a call's link row names is refused on
delete "at Row: <idx>", and the call's linked-document title is "Call from {from} to {to}".
`activities/call_logs.py` holds the links path (`link_with_reference_doc`, idempotent;
`set_reference` by `update()`; `resolve_and_link`, which INTEGRATIONS' `record_call` will
call) and the four actions: `details/` (the old `get_call_log`; `recording_url_path` names the
recording route, PE-82), `create-lead/`, `add-note/`, `add-task/`. A missing call is
404 before any permission question; a caller with no CRM role then gets the record route's
403 "No permission for CRM Call Log {name}", before each action's old write check and its
old sentence. `activities/phone.py` holds the number lookups (`phonenumbers`, region `IN`; a
deal's primary contact, then an unconverted lead, then a plain contact, newest first; not
narrowed by the Lead or Contact rule, as `backend/`), served at
`telephony/contact-by-number/` and `telephony/record-by-number/` to a CRM role only (PE-55,
else 403 "Not permitted"), and `parse_call_log` / `seconds_to_duration`.

ACTIVITIES milestone 4 adds Comment (`comments/`, migration `activities/0006`): the record routes
and `search/`; no rename (PE-24). A comment follows the document it hangs off, with no CRM role
asked first (`activities.permissions.CommentRules`, the old `attachments.py` rule): read with
the parent's read, write, create and delete with the parent's write. By branch, for everyone
but Administrator, who passes all of them: a comment with no reference doctype passes, in the
list and on the record; one naming a doctype whose resource declares a list rule but no record
passes on the record and is dropped from the list, as the old subquery does; one on a doctype with no model, or on another Comment, Communication or
File, passes both (one hop); one on a record of a doctype with a model but no rule passes both
when the record exists, and is listed but refused on the record when it does not; one on a
record of a doctype whose resource declares a list rule is listed only when that record is in
the caller's list (`_ruled_targets`: one subquery per such doctype), so a missing record drops
it from the list and refuses the record.
A PATCH that moves a comment is re-checked at the destination (`reference_fields`). Deleting a
record deletes its comments (`core/children.py`). `activities/signals.py` rebuilds the parent's
`_comments` on every save and delete (by `update()`), queues
`activities.update_modified_background` when a `Comment`-type row is added to a lead or deal and
FCRM Settings' `update_timestamp_on_new_communication` is on, and publishes `docinfo_update`
to the parent's subscribers on every save of a Comment, Like, Assignment or Attachment row; the
event and the queued bump go out when the transaction commits (PE-47, `temp` A-162). A comment
on a task follows the task's rule in the list too: the integer key is compared as text. CRM
Notification's `comment` is the Comment foreign key (SET_NULL; `notifications/0002` clears names
pointing at no comment, `0003` alters the column).

ACTIVITIES milestone 5 adds Communication (`communications/`, migration `activities/0007`): the
record routes and `search/`; no rename (PE-24); the send naming no record is act-9's. A
communication follows the document it hangs off exactly as a comment does
(`activities.permissions.CommunicationRules`: the same deferring list and object rules and the
destination re-check), with no CRM role asked first. Deleting a record clears its
communications' reference and keeps the email (`core/children.py`, `clear`). On every
Communication save on a lead or deal, `activities/signals.py` writes the parent once with
`update()`, inside the save (no save of the parent, so no SLA engine and no `modified_by`; SLA's
seam): `modified` when `update_timestamp_on_new_communication` is on, and `communication_status`
Open for a Received one (`auto_reopen_on_new_communication`) or Replied for a Sent one
(`auto_mark_replied_on_response`), only when it is the parent's latest communication by
`creation` and the status row exists. Every save also publishes `docinfo_update` with key
`communications`, on commit (PE-47). The kanban badge counts come from
`activities/kanban_counts.py`: one grouped query per kind per column, counting Communication
(types Communication and Automated Message), Comment (type Comment), Task and Note rows naming
each card, not filtered by the caller's rules, as `backend/`.

ACTIVITIES milestone 6a adds File (`files/`, migration `activities/0008`): the record routes,
`search/`, `upload/` (a file attached to nothing: `FileViewSet` sets `upload_attaches = False`, so
no record is checked) and `uploader-defaults/` (a constant; `doctype` accepted and not required,
PE-57); no rename (PE-24). A file follows the document it is attached to
(`activities.permissions.FileRules`: the deferring rule on `attached_to_doctype` /
`attached_to_name`) behind three short-circuits: a public file is readable by anyone, the file's
owner passes every operation (the destination re-check included), a private file attached to
nothing is its owner's alone but for create. The list rule is public, or the caller's own, or
attached to a parent the caller may list. The bytes live under `MEDIA_ROOT/files` and
`MEDIA_ROOT/private/files` (`activities/files.py`; `MEDIA_ROOT` is `backend_v2/media/`, ignored by
`backend_v2/.gitignore`, a temporary folder under test; a chunked upload gathers in a temporary
file named with the uploading user as well as the file name, A-182); `File.save` runs the old insert pipeline
(hash, deduplicate, collision-free name, write; the old messages), moves the bytes and repoints the
parent's Attach field on a privacy flip, and writes an `Attachment` comment on a parent that
exists; `File.delete(user=...)` (the record route) writes "Attachment Removed". A pre_delete
receiver (`activities/signals.py`) removes the bytes when no other row shares hash and URL, so the
cleanup table's queryset delete of a parent's files (`core/children.py`, User included) takes them
too. Upstream's on-disk validation is not ported, as `backend/`. `/files/<path>` (public, no
session) and `/private/files/<path>` (bearer header, else the `access_token` cookie, then the File
rule on the rows at that URL, `fid` narrowing them) are plain Django views outside `/api/v1/`
(`activities/file_views.py`, `file_urls.py`). `core.mixins.UploadMixin` holds the upload action;
the other resources opt in with milestone 6b.

ACTIVITIES milestone 6b opts every document resource but the two settings records into
`core.mixins.UploadMixin` (`POST <resource>/upload/`, 34 resources; the guard
`tests/guards/test_upload_opt_in.py` fails a new resource that forgets it): the old
`upload_file`, with the doctype from the URL and the resource's own object rule asked for write
on the record `docname` names, or on an empty candidate when the name is not saved yet
(`upload.py:66-77`), 403 "Not permitted to write {doctype}" otherwise. A record named `upload` on
one of these resources is shadowed by the action, as `value` and `search` already are.

ACTIVITIES milestone 7 adds attach-on-save and `delete-attachment/`. **Attach-on-save**
(`activities/attachments.py`, connected in `activities/signals.py`): after each save of a model
that declares `ATTACH_FIELDS` (User, FCRM Settings, Contact, CRM Organization, CRM Lead, CRM
Product; a test holds the tuple equal to the field metadata), the file each field names becomes
the document's attachment: an attachment already there is left alone, else the first File row
at that URL attached to nothing is claimed by `update()` (document, field, `is_private` from
the URL; no comment), else a URL-only row is saved in `Home/Attachments` as the saver (the
document's `modified_by`; `User.save` keeps the `user` it was handed as `_saved_by`), in a
savepoint, a failure logged and the save left standing. A row attached to another document is
never taken. **`delete-attachment/`** (`core.mixins.DeleteAttachmentMixin`, the old
`delete_attachment`): `POST <resource>/<name>/delete-attachment/` with `file_url` in the body;
a missing record or a refused write is 403 "You don't have permission to delete this
attachment"; the File rows at that URL on that record go by queryset (no "Attachment Removed"
comment; the bytes through the pre_delete receiver); the answer is null; without `file_url`
nothing is deleted (PE-58). Every resource with `UploadMixin` has it, `files/` included
(`tests/guards/test_upload_opt_in.py`).

ACTIVITIES milestone 8 adds the timeline, comments and likes, each a mixin a resource opts in
to (spec §5; `tests/guards/test_activity_opt_ins.py` keeps the sets exact). **The timeline**
(`core.mixins.TimelineMixin`, `GET leads/<name>/activities/` and `GET deals/<name>/activities/`;
the work `activities/timeline.py`, the old `get_activities`): a missing record is 404 "Document
not found", one the resource's rule refuses for read 403 "Not permitted"; the answer is five
lists, `[activities, calls, notes, tasks, attachments]`, with the old entries, fields, order and
grouping (consecutive changes by one owner fold under `other_versions`); a field change is
labelled by the DocField's label, as upstream (PE-62). Comments, emails and files are read whole;
tasks, notes and calls through their resource's list rule. The comments' and the emails' files
are read in one query per list; each call is still parsed on its own (`parse_call_log`, its
lookups per call, as `backend/`). A deal inherits its lead's five
lists first ("converted the lead to this deal") when the Lead rule lets the caller read the
lead, else nothing, silently. **Comments** (`core.mixins.AddCommentMixin`, `POST
<resource>/<name>/comments/` on leads and deals; `activities/comments.py`, the old
`add_comment`): write on the record (the record route's 404 and 403 sentences), one
transaction; the Comment saved as the caller (`comment_email`, `comment_by`), each File named
in `attachments` copied onto it, a Mention
notification per mentioned user but the author and unknown users, not de-duplicated, its
`comment` left null as `backend/`; the answer is the Comment's data; `content` absent saves it
empty (PE-59). **Likes** (`core.mixins.ToggleLikeMixin`, `POST <resource>/<name>/toggle-like/`
on leads, deals, contacts, organizations, tasks and call logs; `activities/likes.py`): read on
the record; `add` "yes", "1" or "true" in any case likes, anything else unlikes; `_liked_by`
written by `update()` (no `modified`), no comment and no event, as `backend/`; the answer is
the new list.

ACTIVITIES milestone 9 adds email. **Email Template** (`email-templates/`, migration
`activities/0009`): the record routes, `search/`, rename (PE-24), the list view
(`EmailTemplateListView`, upstream's override verbatim), `upload/` and `delete-attachment/` (35
resources take them now), and `render/` (GET and POST, the old `get_email_template`;
`activities/email_templates.py`): read on the template with the record route's 404 and 403
sentences, then `subject` and `response_` (`response_html` under `use_html`) rendered through
`core.templates.render_template` with the `doc` dict itself as the context (a string `doc`
JSON-decoded, anything else an empty context). The rule (`activities.permissions.EmailTemplateRules`):
a CRM role first (PE-55), then every caller reads and Administrator or System Manager creates,
writes and deletes; no validation, as `backend/`. **The send** (`activities/mail.py`, the old
`email.make`): `core.mixins.SendEmailMixin` serves `POST leads/<name>/send-email/` and
`POST deals/<name>/send-email/` after read on the record (the record route's sentences);
`POST communications/send-email/` (`CommunicationViewSet`) is the send naming no record and asks
a CRM role first (PE-63). Both take the old inputs but `doctype` and `name`, which the URL supplies
(in the body they are ignored). The row (saved as the caller; `sender` defaults to the caller's
`Full Name <email>`; the addresses checked first, 417 "<addr> is not a valid Email Address") and
its attachments (each named File copied onto the Communication, a stale name skipped) are one
transaction, committed before the account check; with `send_email`, no outgoing account is 417
`OutgoingEmailError` with upstream's sentence and the row stays, else the send is queued
(`activities.send_communication_email`, retried on a transport error) or, with `now`, sent inline
(a transport error 417 "Could not send the email: {exc}"). The account is
`core.mail.find_outgoing_account` in the old order, stamped on the row by `update()` when it is a
saved one; the connection is `core.mail.open_backend` (tests patch `activities.mail.open_backend`).
The send claims the row (`communication_date`, under `select_for_update`) and releases it when the
send raises; the message has the old To/Cc/Bcc rules, the copy to the caller's own address (the
sender's for Administrator), `Message-ID`, `In-Reply-To`, the subject's line breaks joined, HTML
with a text alternative and the attachments on disk. The answer is `{"name", "emails_not_sent_to": ""}`.

ACTIVITIES milestone 10 adds the assignment routes and Assignment Rule's resource.
**Assignment Rule** (`assignment-rules/`, `activities.views.AssignmentRuleViewSet`; no longer
withheld): the record routes, `search/`, rename, `upload/`, `delete-attachment/` and
`assigned-users/` (37 resources take those three now), all for Administrator or System Manager,
reads included (`AssignmentRuleRules`, which the model also keeps as `ROW_RULES`); the
serializer carries every field and the three tables, `last_user` and `current_index` read-only.
`summary/` (`activities/assignment_rules.py`, the old `get_assignment_rules_list`) asks a CRM role
(PE-55, 403 "Not permitted"), then lists every rule on CRM Lead or CRM Deal as `{name,
description, disabled, priority, users_exists}`. `duplicate/` (the old
`duplicate_assignment_rule`): 404 "Assignment Rule {name} not found", then create asked of the
rule (403 "Not permitted to create Assignment Rule"), then the copy through the serializer in one
transaction, `last_user` and `current_index` copied by `update()`. **`assigned-users/`**
(`core.mixins.AssignedUsersMixin`, the old `get_assigned_users`), on every resource that takes an
upload: read, with the record route's sentences; the displayed assignees from ToDo (Closed and
Cancelled left out), else `[default_assigned_to]`. **On leads and deals** (`core.mixins.AssignMixin`):
`assign/` (write; a ToDo per user without an Open one; the assignees after it), `bulk-assign/`
and `bulk-unassign/` (one transaction; write per name, the record route's 404 and 403; null),
`remove-assignments/` (empty or absent `assignees` is null before anything, PE-64; then a missing
record 417, a refused write 403; `ignore_permissions` ignored; the named users' ToDos cancelled,
Closed ones too). **`apply-assignment-rules/`** (`core.mixins.ApplyAssignmentRulesMixin`, the
old `bulk_apply`; `activities.engine.bulk_apply`): five names or fewer inline, each found and
read asked of the resource's rule, no transaction; more than five, one job per name
(`activities.apply_assignment_rules`, the caller's name), which asks the same when it runs. A job
whose user no longer exists: `backend/` ran it as the bare name (`session_user` looks nobody up,
`frappe_core/session.py:60-72`), which has no roles (`permissions/org_hierarchy.py:60-65`), so the
read check refused it with 403 "No permission for {doctype} {name}" (`assignment_rules.py:326-330`)
and nothing was applied; v2 fails the job with `User.DoesNotExist`, logged at warning by
`activities.engine.apply_queued`, and applies nothing. `assign/` naming a user who does not exist
answers as `backend/`: no transaction is open, so the ToDo insert's foreign key fails and the
`IntegrityError` is 409 DuplicateEntryError with the database's text, nothing written. Every
write acts as the caller (`assigned_by`, the saver). `tests/guards/test_activity_opt_ins.py` keeps
the lead-and-deal sets exact, `tests/guards/test_upload_opt_in.py` the `assigned-users/` set.

ACTIVITIES milestone 11 adds **Tag** (`tags/`, migration `activities/0010`,
`activities.views.TagViewSet`): the record routes, `search/`, rename (version-15 `tag.json` sets
`allow_rename`, PE-24), `upload/`, `delete-attachment/` and `assigned-users/` (38 resources take
those three now). A tag is its name alone, the tag text (`Prompt`), ordered by name, as
`backend/`. The rule (`activities.permissions.TagRules`): a CRM role first (PE-55), then every
caller reads, writes and creates a tag and Administrator or System Manager deletes one. A
document's tags are its own `_user_tags` column, read-only to clients on every resource;
`activities/tags.py` keeps the old helpers (`get_tags`, `add_tag`, `remove_tag`,
`remove_all_tags`), which no route calls, as `backend/`: stored with a leading comma (`,a,b`),
de-duplicated, written by `update()` (no `modified`); `add_tag` saves a missing Tag row as the
user it is given; `remove_tag` is case-insensitive and keeps the Tag row. Deleting or renaming a
Tag row leaves every document's `_user_tags` as it was.

ACTIVITIES milestone 12 regenerates the `.http` suite with every ACTIVITIES row built and
fixes what that exposed in `scripts/build_http_suite.py` (`tests/test_http_suite_activities.py`).
A route's URL input, `<name>` or the input's own name (`<call_sid>`, `<docname>`,
`<template_name>`), is filled from the old body as the route map's "`x` in the URL" names it;
a record sent whole (`create_lead_from_call_log`'s `call_log`) gives its `name`; the inputs
listed before it (`doctype`, `reference_doctype`) name the resource the URL now carries and
leave the body, on a collection route (`bulk-assign/`) too; a wrong verb names the record as
well. A name is quoted but its `{{variables}}`, which the runner must see whole (`06` 6.1 sent
`%7B%7Blead_name%7D%7D`). `get_assigned_users`, `toggle_like` and `delete_attachment`, which
the route map writes `/api/v1/<resource>/<name>/...`, are in `SHARED_ACTION_CALLS` and go to
the named doctype's own route; query inputs are read decoded (`13` 10.5 sent `CRM%2520Lead`).
A built doctype whose row names no route (the withheld ToDo) is the generic 404, as a child
table is, so `00` 2.15 and `11` 3.2 run, and `11` 3.4 and 3.7 no longer wait behind 3.2.
`EXPECT_REWRITES` takes an optional status (`13` 5.7: the old code's 404, not the file's 417).
`get_linked_docs_of_document` is a GET whatever the old verb (POST on `linked-documents/`
unlinks; `06` 6.1 answered "success"), and an untitled DELETE taking 200 or 404 is a cleanup
sweep (`08` 8.6b, 8.12, 8.14). `WAITS_WITH` names the readers the resource rewrite hides from `_wait_after_waiting` (the
reader's URL names `{{x_req...}}`, the writer's body `{{x}}`): `08` 2.2, 3.1-3.4, 3.7, 3.12,
`06` 4.7d and `13` 10.10, 10.11, 10.21, inert while their writers run, and `06` 6.3, 6.5, 6.6,
which wait with 6.2 and 6.4 for SHARED_ACTIONS (`remove_linked_doc_reference`), and 7.3 and 7.5,
whose task and note 6.4's call log still links. No block waits
for ACTIVITIES; DASHBOARD (`10`, `11` 6.13), INTEGRATIONS (`12`), SHARED_ACTIONS (`06` 6.2-6.6,
`13` 1.9) and FOUNDATION (`13` 2.3, `insert` naming no doctype) still have waiting blocks.
Replayed against v2 alone on 3 Dec 2026 (`00`, `03`, `05`-`09`, `11`, `13`; the old server was
not run): no failure is a difference from `backend/`. Most are deletes `backend/` refuses too
while a CRM Notification, a task or a call log's link row names the record
(`backend/frappe_core/delete_doc.py:164-178`; the old files predate that check, as `11` 7.9),
the approved PE-39, PE-40 and PE-18, `08` 2.2's `_comments` (a JSON string in both backends),
data of the old database (`00` 3.12, 4.3; `13` 2.9), this machine's outgoing account (`08`
6.22) and leftovers of earlier runs. A replay that sends mail runs the server with
`EMAIL_BACKEND=django.core.mail.backends.locmem.EmailBackend` in that process's environment,
which `.env` does not override.

| File | Failures | Real difference | Stale expectation | Data only | Generator fault | Rerun limit |
|---|---|---|---|---|---|---|
| `00` | 3 | 0 | 1 | 2 | 0 | 0 |
| `03` | 4 | 0 | 1 | 0 | 0 | 3 |
| `05` | 1 | 0 | 1 | 0 | 0 | 0 |
| `06` | 6 | 0 | 3 | 0 | 3 | 0 |
| `07` | 4 | 0 | 4 | 0 | 0 | 0 |
| `08` | 9 | 0 | 5 | 1 | 3 | 0 |
| `09` | 0 | 0 | 0 | 0 | 0 | 0 |
| `11` | 19 | 0 | 17 | 0 | 0 | 2 |
| `13` | 10 | 0 | 9 | 1 | 0 | 0 |
| **All** | **56** | **0** | **41** | **4** | **6** | **5** |

The table is that recorded replay. The six generator faults (`06` 6.1, 7.3, 7.5; `08` 8.6b, 8.12,
8.14) were fixed after it, and a second replay of `06` and `08` showed 6.1 passing, 7.3 and 7.5
waiting with 6.4 and the three sweeps skipping as cleanups (Codex R-67).

DASHBOARD milestone 1 adds **CRM Dashboard** (`dashboards/`, app `dashboard`, migrations
`dashboard/0001` and `0002`, `dashboard.views.CRMDashboardViewSet`): `layout` (text, default
`"[]"`), `title` (the name, `FieldValue("title", label="Name")`), `user` (CASCADE) and `private`,
no validation, ordered by name, every concrete column in the serializer, as `backend/`.
`dashboard/0002` writes the **Manager Dashboard** with upstream's 17-tile layout from its own
frozen copy of `dashboard/layout.py` (`DEFAULT_DASHBOARD_LAYOUT_JSON`); an existing row is kept.
`restore_defaults` runs `dashboard/restore.py` last: a missing row comes back, `--force` sets an
existing row's `layout` back in place and keeps its owner, title, `user` and `private`. The
routes: the record routes, `value/`, `search/` on `name`, `permissions/`, rename (the title
follows the name, PE-31), `upload/`, `delete-attachment/` and `assigned-users/` (as every
document resource). Who may do what (`dashboard.permissions.DashboardRules`, PE-60,
upstream's role table): a Sales User lists, searches, reads, and reads permissions and
assignees (`permissions/` answers read, share, print and email true); Sales Manager, System
Manager and Administrator (by name, with no group) also create, PATCH, rename, upload,
delete attachments and delete; a caller with no CRM role lists nothing and is refused the rest.

DASHBOARD milestones 2 to 5 add `GET dashboard/charts/<name>/` (`dashboard.views.DashboardChartView`,
the old `get_chart`; GET only) and the nineteen builders in `dashboard/charts.py`
(`CHART_BUILDERS`, the old table's order). `charts.get_chart` runs the old order: the role check
(`dashboard.services.require_dashboard_role`: a CRM role, or Administrator by name, PE-60; else
403 "You are not permitted to access this resource.", title "Not Allowed", upstream's, PE-66), the dates (`parse_date`, dateutil, 417 "<strong>v</strong> is not a valid
date string." titled "Invalid Date"; a missing one gives the month of the other or of `_today()`),
the scope (`resolve_scope`: a caller with Sales User and no manager role gets themselves), then the
builder; an unknown name answers `{"error": "Invalid chart name"}` with 200, and `type` is
accepted and never read (PE-61). Each builder is `(from_date, to_date, scope, *, user)` and starts
from `services.lead_queryset` / `deal_queryset`: the caller's own SALES list rule, then the
owner scope. Windows are `creation__date` in the site's zone, inclusive, except the Won counts
and averages and the time to close (`closed_date`), and the forecast, which ignores the chosen
dates and takes every deal expected to close on or after today twelve months ago (`_today()`,
no upper bound); the comparison window is the same length
(`period_before`, half-open); a count's delta is a percentage, an average's or a duration's a
difference; money is `deal_value * exchange_rate`, prefixed with the FCRM Settings currency's
symbol (USD's when none, `""` for a currency without one). Tests: `test_dashboard_periods.py`,
`test_dashboard_charts.py` and `test_dashboard_charts_access.py`, whose module data (built once,
rolled back) gives each kind of record its own count so a caller's figure shows which kinds it
reached. Per caller, that file asserts the count and value cards, the stage and salesperson rows,
the time to close, the sales trend, the status counts and the whole funnel; the source,
territory, lost-reason and forecast charts are checked per caller only through the shared
`lead_queryset` / `deal_queryset` they start from, and on their own in `test_dashboard_charts.py`.

DATA_IMPORT (di-0 to di-4) adds the CSV import in `core`: **Data Import** and the withheld **Data
Import Log** in `core/models.py` (migration `core/0005`; the model guard keeps models in the app's
models module), and the rest in `core/data_import/`. Both doctypes are System Manager or
Administrator by name only (`permissions.is_importer`; the log's `ROW_RULES` names the same rule).
`data-imports/` is a document resource (no rename); `DataImport.save` runs the old save validation
(the six importable doctypes, no Google Sheets, insert only, the stored file parsed for
`payload_count`) unless `update_fields` lies within the job's fields. The parser (`importer.py`)
and the template (`exporter.py`) are the old modules with their seams moved to v2's: field
metadata from `configuration.field_meta`, doctypes from `core.doctypes` (an imported Link to
DocType checks `declared_doctypes()`, PE-80), the template's rows through the routed resource's
own `list_rule` and field lists (`exporter.rule_queryset`). The stored file is read only through
`activities.file_views.find_file_by_url(url, user)` and the folder confinement of
`activities.files.path_for_url`. `<name>/preview/`, `<name>/logs/` and `<name>/start/` use the
old routes' own lookup (`services.get_data_import`: 404, then 403 "Not permitted to read|write
Data Import {name}"); `template/` answers the file, its query inputs decoded by `build_payload`
and bound to the old function's signature, the caller positional only (a missing `doctype` is
PE-81). **The row writer** (`services.write_row`)
resolves the doctype's routed ViewSet through `core.resources.routed_rule_map()`, asks its create
rule on `_candidate_instance(values)` (refusing only on `False`), and saves through
`get_serializer_class()(data=..., context={"user": user})` with `save(user=user)`, never
`get_serializer()` outside a request; `run_import` owns the row transaction (the document, its
success log and the first Partial Success together; a refused row logged after its rollback).
**The job** is `core.tasks.start_data_import(data_import, user_name, claimed_at)` (in
`core/tasks.py`, where Celery finds it): `start/` claims with one conditional update (a
three-hour lease) and queues the claim it took; the task takes a Postgres advisory lock and runs
only under that claim (`v2 only`: the old task ran under any claim; no client sees it). The lock
is held through `services._import_lock`, which gives it back however the delivery ends and closes
a session that cannot run the unlock (`v2 only`, no client sees it). The task refuses a
gone or disabled requester (PE-6) or one who may no longer write as "Error", and otherwise runs
the import as the importing user; every owned run releases its own claim and broadcasts
`data_import_refresh` (the one task event without a user, §2 "Background work"). The old `.http`
suite has no Data Import block, so nothing is generated for it.

INTEGRATIONS (int-1) adds the outside services' ground in `integrations`. Four switches,
`ENABLE_TWILIO`, `ENABLE_EXOTEL`, `ENABLE_FACEBOOK_LEAD_SYNC` and `ENABLE_WHATSAPP`, are read from
the environment and off by default; the test settings turn each off whatever `.env` says. A phone
provider is on when its switch **and** its settings row's `enabled` are (`integrations/telephony.py`);
no provider SDK is imported (`tests/test_integration_isolation.py`). **CRM Twilio Settings** and
**CRM Exotel Settings** are singletons, managers only, whose two rows `integrations/0002` writes
blank; `auth_token`, `api_secret` and `api_token` are stored when sent and never answered (PE-69).
**CRM Telephony Agent** (`telephony-agents/`) is any CRM role's (PE-91); its `save` keeps `mobile_no`
and the phone table in step (PE-92), and its rename sets `user` (PE-31). `telephony/integrations/`,
`telephony/twilio/enabled/`, `telephony/exotel/enabled/` and `telephony/default-medium/` answer any
signed-in account, the last writing its own agent row only. `get_users` fills
`is_telephony_agent`.

INTEGRATIONS int-2 adds Twilio calls (`integrations/twilio.py`). `telephony/twilio/access-token/`
signs the caller's own browser token. The four `webhooks/twilio/` routes are guest form POSTs with
no authentication class; `check_request` asks, in order, that Twilio is on, the signature over the
address Twilio called and the form's fields, the account, and for `voice/` the application.
`voice/` and `incoming-call/` answer TwiML as XML (PE-67). Every provider call is written by
`integrations/calls.py:record_call`, keyed on the provider's call id, as the user passed to it:
`Guest` for a webhook. `call-status/` publishes `twilio_call_status` and sends the same fields to the
call, and a failure to send is logged only (PE-79). Behind a proxy that ends HTTPS the signed address
is right only with `TRUST_PROXY_SSL_HEADER` (PE-90).

INTEGRATIONS int-3 adds Exotel calls (`integrations/exotel.py`). `webhooks/exotel/` is guest and takes
GET (an incoming call: the event is the query string) and POST (a placed call's progress: the body),
each value as it was sent (PE-98); the `key` in the query string is compared with the settings'
`webhook_verify_token` before anything else, a POST's body included, and the server's request lines show
it as `[REDACTED]` (`integrations/request_log.py`). An event is published as `exotel_call` to everyone, then
logged as `Guest`; one that cannot be logged answers `{"ok": false, "reason": "error"}`, not an error.
`telephony/exotel/calls/` places a call from the caller's own agent numbers and logs it as theirs.

INTEGRATIONS int-4 sets the Twilio account up when its settings are saved (PE-78;
`integrations/twilio_account.py`, called by `CRMTwilioSettingsSerializer.update`): with `ENABLE_TWILIO`
on and an `account_sid`, the account is checked before anything is stored; then, in the save's
transaction, an API key is made when the row has none or the account changed, the TwiML application
is found or made, and the applications' names are stored in `twilio_apps` (text: the old column was
280 characters). A failure undoes the row, not what Twilio made. `twilio-settings/fetch-applications/`
does the last step alone.

INTEGRATIONS int-5 adds the Facebook resources, all managers only: **Facebook Page**, **Facebook Lead
Form** with its questions, **Lead Sync Source** and **Failed Lead Sync Log**. `integrations/graph.py` is
the only code that asks Facebook: the token in a header, every page of an answer read, a next page
only on `graph.facebook.com` (PE-89). With `ENABLE_FACEBOOK_LEAD_SYNC` on, creating a source with a token
(`LeadSyncSourceSerializer.create`) first asks what would refuse the source, then fetches the pages
and forms the token can see, then stores them and the source together (PE-77). One source per form:
`LeadSyncSource.check_form` (PE-72).

INTEGRATIONS int-6 adds the lead sync (`integrations/facebook.py`). Six beat entries run
`integrations.sync_leads(frequency)` as Administrator (PE-87); `lead-sync-sources/<name>/sync/` queues
`integrations.sync_lead_source` as the manager who asked. Both run on the **`long` queue**, the first
`backend_v2` tasks to name one, so the worker must read it: `celery -A config worker -Q default,long`.
`sync_source` reads every page before it writes a lead, and the time it asked is the next sync's
starting point (PE-96, PE-97). `create_lead` writes one lead through `CRMLeadSerializer` (PE-84); one
that is refused is a Failed Lead Sync Log, "Duplicate" or "Failure", and the batch goes on.
`failed-lead-sync-logs/<name>/retry/` runs the same step for one log, in one transaction, and
answers the lead.

INTEGRATIONS int-7 adds WhatsApp on stored messages. **Nothing is sent:** there is no provider, so a
message written here is stored and shown, and reaches nobody. **WhatsApp Message** (`whatsapp-messages/`)
follows its record, as Communication does: read with its read, written with its write. The
conversation routes (`integrations/whatsapp.py`) ask a CRM role, or Administrator by name (PE-74), and
only read on the record: `GET` and `POST leads|deals/<name>/whatsapp-messages/`,
`.../whatsapp-template/` and `whatsapp-messages/<name>/react/`. The three that write need
`ENABLE_WHATSAPP`; reading does not. `conversation` answers the keys the screen reads (PE-68) and finds
an original among its own rows, by the provider's id or by name (PE-85). `WhatsAppMessage.save` on a
new message finds its record from the number, notifies the assignees of an incoming one (PE-70) and
broadcasts `whatsapp_message` on commit. `integrations.urls` stands before `sales.urls`.

INTEGRATIONS int-8 regenerates the `.http` suite: `12`'s Twilio, Exotel and Lead Sync Source blocks run
against v2 and nothing in it waits. A route-map row that says "not served (PE-n)" has no REST copy
(`# @not-served`, ERPNext's under PE-83), and `ADDED_AFTER` in the builder holds the four requests the old
file has no counterpart for: a settings record is written and blanked by PATCH, since the API neither
creates nor deletes it (PE-1). They write and blank `account_sid`, `api_key`, `twiml_sid` and `app_name`
for Twilio, `account_sid`, `api_key`, `subdomain` and `webhook_verify_token` for Exotel, and turn both
off; the three secrets are not sent, because the API keeps a stored one (PE-69).

INTEGRATIONS int-9 serves a call's recording (PE-82): `GET /private/files/call-recordings/<call log>/`,
outside `/api/v1/` because the player is an audio element, which carries the cookie kept for
`/private/files` and no header (`integrations/file_urls.py`, included before `activities.file_urls`).
`CallRecordingView` finds the caller as a private file does, then asks the call log's read rule;
`integrations/recordings.py` fetches: every address public and pinned, at each of at most five
requests; the provider's credentials to its own host only, over HTTPS; the machine's proxy and
`.netrc` left out; sound or video answered as itself and anything else as `audio/mpeg`; the bytes
passed on through an async iterator, because daphne reads a plain one to its end first.

DASHBOARD milestone 6 adds `GET dashboard/` (`dashboard.views.DashboardView`, `charts.get_dashboard`,
the old `get_dashboard`; GET only): the same role, date and scope steps as `charts/<name>/`, then the
Manager Dashboard's stored tiles in order, each with `data` from its builder or null (the spacer, an
unknown name); the row is written, as the caller, when it is missing, and a stored layout that is not
JSON fails as in `backend/`. `POST dashboard/reset-to-default/` (`ResetToDefaultView`,
`services.reset_to_default`; POST only) has its own check, System Manager or Administrator by name
(PE-60; else 403 "This action is only allowed for <strong>System Manager</strong>", title "Not
Permitted", upstream `only_for`'s, PE-66), sets the layout back through the restore writer and answers the layout string. The
generated `http/10_dashboard.http` sends both reads as GET with their inputs in the query
(`EXPECT_REWRITES` holds `10` 2.11 and 2.12: the territory and salesperson charts' first series
is `deals`, as `backend/`).

SALES milestone 11 does the same for `CRMDealViewSet` with `DealListView`; a deal in another
document's linked list is titled by its organization, else its name
(`CRMDeal.linked_document_title`). Lead's and Deal's `salutation` and `gender` are checked as
links (`TEXT_LINK_FIELDS`), as Contact's.

SALES milestone 10 gives `CRMLeadViewSet` the shared actions (bulk delete, bulk update, linked
documents, export) and the list view, through the Lead rules (PE-50, then the hierarchy rule);
`sales/list_views.py` holds `LeadListView`, the old definition verbatim, and `CRMLead` leaves
`converted` out of the filter and group-by lists.

SALES milestone 9 adds three explicit routes in `sales/urls.py` (`sales/services.py`):
`deals/create-with-contact/` (the "Create Deal" modal: the Deal create check, then a contact and an
organization made or reused, each new one only past its own resource's create rule, DECISIONS 84),
`onboarding/first-lead/` and `onboarding/first-deal/` (the oldest record the caller may read), and
`contacts/<name>/linked-deals/` (the contact check, then the deals through the Deal row rule).
`config/urls.py` includes `sales.urls` before `contacts.urls`, so that path is not taken by the
contacts record route, which accepts names with slashes.

SALES milestone 8 adds the deal's contacts panel on `CRMDealViewSet` (`sales/deal_contacts.py`):
`add-contact/`, `remove-contact/` and `set-primary-contact/` need write on the deal (a missing or
refused deal answers upstream's sentence, 403) and rewrite the rows through the shared
`replace_children` before saving the deal; `contacts/` needs read and answers the panel's six keys.
PE-51: a Contact's save copies its email and mobile onto the deals where it is the primary row
(`sales/signals.py`, by `update()`).

SALES milestone 7 adds lead conversion: `sales/conversion.py` (the old `crm_app/conversion.py`, one
transaction; the lead is marked converted and moved by `update()`, as upstream's `db_set`, so no
log row) and `POST /api/v1/leads/<name>/convert-to-deal/` on `CRMLeadViewSet` (a missing lead
404 "CRM Lead {name} not found", no write 403 "Not allowed to convert Lead to Deal"; the modal's
`deal` form through the deal serializer). The deal copies the old seven-field SLA block when the
lead was responded to.

SALES milestone 6 routes CRM Deal (`deals/`) as milestone 4 routes Lead: list, record, `value/`,
`search/` (`name` and `organization`), `permissions/` and rename under the row rule, with the
`contacts`, `products`, `status_change_log` and `rolling_responses` rows inline; the shared actions
and the list view come with milestone 11.

SALES milestone 4 routes CRM Lead (`leads/`): list, record, `value/`, `search/` (`name` and
`lead_name`), `permissions/` and rename, under the row rule; `status` may be left out on create
(`AUTO_DEFAULTED_FIELDS`). A writer may set `lead_owner` to anyone, as `backend/`. The shared
actions and the list view come with milestone 10.

Django admin exposes `accounts.User` only for enabling and disabling. Identity fields are
read-only, the Administrator and Guest flags are also read-only, adding and deleting are
disabled, and there are no bulk actions.

The first account migrations create `User`, the four role groups, and the two built-in
users. Both built-ins start with unusable passwords; Administrator belongs to the
Administrator and System Manager groups. The model declares its sensitive, read-only,
email and attachment fields. `core.field_access` now reads every field-access declaration
from the model and applies the global `password` and `last_login` sensitivity rule. User
roles are cached only on that `User` instance and can be cleared explicitly or by
`refresh_from_db()`.

`core.fields` supplies encrypted character and text fields. They encrypt before every
database write and remain ciphertext on the instance; `core.secrets` retains the old
prefix, pass-through migration behavior, key failures and changed-key wording.

`core.filters` and `core.query` now supply the one registry-free list-query layer used
by later resources. It accepts Frappe's filter shapes and operators, recursively resolves
`@me` from the explicitly supplied user, validates all field-naming parameters against
model field access and optional ViewSet allowlists, and projects `.values()` rows with
the three underscore caches converted back to JSON strings. Callers provide an already
row-rule-narrowed queryset; these functions never start from a model manager.

`core.conditions` evaluates the condition editor's JSON as data through `is_empty`,
`validate`, `document_values`, `evaluate`, and `evaluate_safely`, without executing saved
code.

`core.filter_backends.FilterBackend` adapts that layer to DRF and records a validated
projection on its ViewSet. The completed `DocumentViewSet` calls the same query layer
directly with its `readable_fields`, `filterable_fields`, and `sortable_fields` tuples.
`core.pagination.LimitStartPagination` uses `limit_start` and `limit_page_length`, caps
positive lengths at 500, treats zero as unlimited, and returns a bare list for the
envelope renderer.

`core.models.TreeDocument` is the abstract Frappe nested-set base. Concrete trees declare
their parent foreign-key name, inherit indexed `lft`/`rgt`, rebuild all bounds after each
save or delete with siblings ordered by name, and serialize rebuilds with a
per-model PostgreSQL transaction advisory lock taken before reading nodes. Its
`tree_q()` classmethod is the only contract the five tree-filter operators use.
On save, the same transaction takes that lock before checking the requested parent,
writing the row, and rebuilding. A node whose new parent is itself or one of its
descendants raises `NestedSetRecursionError` with upstream's `Item cannot be added to
its own descendants`; serializing the check and write means two concurrent reparents
cannot together form a loop. The parity rebuild walks roots only, retains the
`depth > len(nodes)` guard, and updates only visited nodes. A rootless cycle created by
writing around `save()` therefore keeps its old bounds, as the old backend does.
Instance and queryset deletes both take the same transaction advisory lock before the
tree row is deleted; the post-delete rebuild runs while that lock is still held.
`tests_support.TestTree` and `TreeItem` exercise that generic contract only under test
settings.

S26 renamed every application-owned identifier that formerly carried the framework
name: `FrappeAPIView` → `BaseAPIView`, `FrappeEnvelopeRenderer` →
`EnvelopeRenderer`, `FrappeError` → `APIError`, `frappe_exception_handler` →
`api_exception_handler`, and `frappe_not_found` → `not_found`. Test-only aliases were
also made descriptive: `FrappeNameError` → `DocumentNameError` and
`FrappePermissionError` → `APIPermissionError`; the paginator test's
`frappe_parameters` phrase became `legacy_parameters`. The settings import strings use
the new renderer and handler names. Wire values for the concrete exception subclasses
and every `frappe.exceptions.*` string are unchanged; the base class is not raised.

`core.serializers.DocumentSerializer` is the base for document resources. It keeps each
subclass's explicit `Meta.fields`, applies model field-access declarations, requires the
caller in `context["user"]`, and accepts `save(user=...)` only for that same caller. It
adds `doctype`, renders the three JSON caches as strings, preserves DRF's padded decimal
strings, maps text `null` to `""`, and translates duplicate field-value and prompt names
to the old `DuplicateEntryError` sentence. A sensitive field accidentally included in
`Meta.fields` is silently excluded rather than made readable.

`core.children` implements declared inline child tables. A real-FK table is declared on
its parent serializer; a polymorphic table is declared on the parent model so the same
metadata drives serialization and the post-delete cascade. Every child model declares
its row fields once in `CHILD_FIELDS`; serialization and writes use only those explicit
names, with field-access rules applied on top. Writes validate links and mandatory
values, replace the named table wholesale, assign `idx` from list order, and save every
row with the explicit caller. Update writes rows before the parent; create saves the
parent, writes rows, refreshes it, and saves it again, all atomically.

`core.models.SingletonDocument`, `core.views.SingletonViewSet`, and
`core.routers.SingletonRouter` are the shared settings-record stack. The model pins its
one row to the document type's name and supplies a concurrency-safe `load(user=...)`.
The route exposes the document at the resource root with GET and PATCH only. It has no
name segment and refuses POST, PUT, and DELETE with the standard 405 body.

Every `DocumentViewSet` also exposes `GET <resource>/value/` and
`GET <resource>/<name>/permissions/`. The value lookup uses the same row-rule-narrowed
queryset and field allowlists as list; the permission lookup resolves the record as the
record route does (404 missing, 403 refused, PE-39) and returns the seven old permission
booleans for a record the caller may read. Every `SingletonViewSet` exposes
`GET <settings>/value/`, applying its object rule and the model's sensitive and
restricted field access before returning one value.

`core.access.Access` makes each routed resource declare whether it is row-ruled or
deliberately open. The guards in `tests/guards/` enforce those declarations, require
every production document model to be routed or named in `core.withheld`, reject
unreviewed direct manager reads, keep concrete built route-map entries in lockstep with
the production URLconf, require explicit credential and child-field declarations, and
prove that resource writes stamp the authenticated caller. `Version` is the sole
withheld document type. The served-or-withheld guard covers every model that declares a
`DOCTYPE`, not only `BaseDocument`s, so `User` (routed by ACCOUNTS) is held to it too.
`core.resources.rules_for(model)` now exposes independently callable row rules for a
routed model, or for an unrouted model with an explicit `ROW_RULES` provider.

`seed_dev_data` and `clear_dev_data` run the one explicit step list in
`core.dev_data.STEPS`. FOUNDATION's account step creates or restores Administrator,
ada, grace, and alan from four environment passwords; every seed restores enabled
state, the exact groups, and the password. The seed records each row it creates in
`core.models.DevDataRecord` (`core/dev_records.py`), and clear deletes only recorded rows,
then forgets them: an account that existed before the seed is never deleted. The users
step is the only one: default rows are written by their apps' data migrations, never by
the seed, so `clear_dev_data` never removes one (CONFIGURATION §10; `core/0004` forgot
the retired steps' records). Both commands are atomic and report counts without printing a
password. `--demo` is accepted but deliberately adds nothing until later units append
their own explicit steps.
Both commands refuse to run unless `DEV_DATA_ALLOWED` is true. The base settings read it
from the environment, default off: it belongs in the `.env` of the database it names
(DECISIONS 9). No settings module turns it on, the test settings included: the tests
that run the two commands turn it on for themselves (A-48 group 5 item 7).

`scripts/build_http_suite.py` parses all 15 old `docs/http/*.http` files and deterministically
regenerates their REST copies in `backend_v2/http/` from `PORT_MAP.md`. It keeps waiting
blocks in place, tags wrong-verb and unknown-route negative cases, and records the three
PE-3 blocks as not served. `scripts/run_http.py` replays a generated file with isolated
captured variables, dotenv substitution, status and `# @expect` checks, redacted output,
and explicit pass/fail/skip lines. `scripts/parity_diff.py` gives the old and new runs
separate state, compares status and the complete JSON body, and permits only the
type-preserving value paths documented in `scripts/parity_ignore.json` to differ.

## 2. Recipes

These recipes describe the completed FOUNDATION conventions every later unit follows.
The code remains authoritative when a recipe goes stale.

### Adding a default row

A row every database needs (a status, a source, a factory layout) is written by the
app's data migration: historical models, `create` with every column, the writing code
frozen in the migration, data read only from a shared data file or constant, an existing
row skipped and never updated. A changed default reaches an existing install by a new
migration that updates only the rows still equal to the old value, frozen as a literal
there. Add a restore writer to `core.defaults.RESTORERS` (`(user, force)`, returning
rows added plus rewritten) so `manage.py restore_defaults` puts a deleted one back
(CONFIGURATION §10.3; one transaction, as Administrator, not gated by
`DEV_DATA_ALLOWED`; `--force` rewrites only the 14 default layouts and, in place, the Manager Dashboard's layout (`dashboard/restore.py`, as `backend/`); the two standard
product-details scripts are re-synced to their shipped text on every run). Never a
`seed_dev_data` step. **`configuration/data/default_rows.json` is frozen for
`configuration/0012`:** its keys and shape must not change, and a changed value needs a
follow-up migration as above; a guard test pins the file's hash
(`tests/guards/test_default_rows_frozen.py`) and points here.

### Adding development data

Demo records and test users only (default rows are migrations, above). Put an app's seed
and clear functions in that app (the account example is
`accounts/dev_data.py`). Each accepts `(user, force)` and returns the number of rows it
created or removed; the seed always passes `force=False`. Existing rows are kept.
Document-model saves receive the supplied
user, which the commands resolve to Administrator.

Import both functions in `core/dev_data.py` and append one explicit `DevDataStep` line
to `STEPS`. This is the only step list: there is no app registry or discovery hook.
Clearing runs the same list in reverse, and a clear function must identify only its own
rows and must not remove migrations' built-ins or roles. Add the app's command tests in
the same change, including a hand-made row that proves clearing is narrow.

### Adding a resource

Start the model by subclassing `BaseDocument`, or `AutoIncrementDocument` for a genuine
integer name. Declare `DOCTYPE` and `NAME_STRATEGY` as class attributes. The other
model declarations are `IS_CHILD_TABLE`, `IS_SINGLE`, `FETCH_FROM`, `EMAIL_FIELDS`, and
`TEXT_LINK_FIELDS`; the last maps a text column to `(app_label.Model, label)`. A field
that deliberately keeps a deleted target's name as audit data is also named in
`ALLOW_DANGLING_LINK_FIELDS`.

Creating through Django's ordinary `objects.create()` is intentionally unsupported,
because it cannot supply the required actor. Use `Model(...).save(user=user)`, or
`Model.objects.create_for_user(user=user, ...)`. Updates likewise call
`save(user=user)`. A request passes `request.user`; seeds and scheduled jobs pass
`accounts.roles.ADMINISTRATOR`; an enqueued job passes the user who enqueued it.
Passing `None` or an empty string raises `TypeError` with
`` `user` is required to save a document ``.

Write one `DocumentSerializer` subclass with an explicit `Meta.fields` tuple. Include
every standard or resource field that may appear; the base never adds parent fields.
Sensitive fields are still silently excluded if listed, standard/model read-only fields
are input-ignored, and restricted fields are removed per `context["user"]`. The ViewSet
passes `request.user` in that context and calls `serializer.save(user=request.user)`.
Using the serializer without the context user is a `TypeError`.

For a single-parent child, put its virtual field in `Meta.fields` and declare the child
model label on the serializer:

```python
class WidgetSerializer(DocumentSerializer):
    CHILD_TABLES = {"items": ("widgets.WidgetItem", "parent_widget")}

    class Meta:
        model = Widget
        fields = (*STANDARD_FIELDS, "title", "items")
```

Name the child model and its parent-link field in the declaration. A bare model label
remains supported when the child has exactly one foreign key to the parent; if it has
several, resolving the serializer raises an error listing the fields that can be named.
On the child model, declare `CHILD_FIELDS` as a literal tuple containing every concrete
field the row may show or accept, including the standard document and parent fields:

```python
class WidgetItem(BaseDocument):
    IS_CHILD_TABLE = True
    CHILD_FIELDS = (
        "name", "owner", "modified_by", "creation", "modified", "idx",
        "docstatus", "_assign", "_liked_by", "_comments", "_user_tags",
        "parent_widget", "parentfield", "parenttype", "value",
    )
```

Do not derive this tuple from model metadata. A new concrete column stays off the wire
and is ignored on write until explicitly added. Sensitive and restricted fields are
still hidden per caller, and standard/model read-only fields are ignored on write. A
child model without `CHILD_FIELDS` raises `TypeError` when its table is used. Keep this
policy on the child model so a child embedded by several parents has only one list.
For a child doctype shared by multiple parent types, declare the string parent columns on
the child and put
`POLYMORPHIC_CHILD_TABLES = {"items": "widgets.WidgetItem"}` on each parent model;
again name `items` in the serializer's fields. If the same child model is declared under
two field names, `parentfield` distinguishes them. Neither kind receives its own route.

### Adding a singleton resource

Subclass `core.models.SingletonDocument`, declare `DOCTYPE`, and add ordinary model
fields; do not declare a naming strategy. Create or fetch the one row with
`Model.load(user=user)`. Both `load()` and a direct first save pin its name to `DOCTYPE`,
and two concurrent first loads converge on the same row.

Use an explicit `DocumentSerializer` as for any other document, then subclass
`core.views.SingletonViewSet`. Declare the same serializer, field allowlists, and object
rule a document resource would use. Register it on `SingletonRouter` in the app's
`urls.py`. The router writes only the root GET/PATCH route and collection actions; it
cannot create a list, create, delete, PUT, or name route. The inherited
`GET <settings>/value/?field=<field>` action returns the scalar or `null` and applies the
read object rule before sensitive and restricted field access.

Nothing in the API creates the row, so write it with a data migration and a restore writer
(`integrations/0002`, `integrations/restore.py`).

**A credential the resource takes in and never shows** (PE-30, PE-69): an encrypted model field in
`SENSITIVE_FIELDS`, and `core.serializers.WriteOnlySecretsMixin` before `DocumentSerializer` with
`WRITE_ONLY_SECRETS = {field: upstream's label}` and `SECRET_MAX_LENGTH` (None for no limit). Empty
or null keeps the stored value.

### Adding an action or an endpoint

For an endpoint that is not a resource, subclass `core.views.BaseAPIView`, implement
only the allowed HTTP methods, and write its route explicitly in its app's `urls.py` and
in the route map. `self.get_inputs(request)` merges query and body inputs, JSON-decodes
query values when possible, lets the body win, and drops `cmd`; the view then reads only
the keys it knows. Return `Response(payload)` or `self.envelope(payload)`: successful
responses use `{"message": payload}` with status 200. Return `WithResponseKeys` when
keys such as `docs` must sit beside `message`.

Apply a flat endpoint limit directly to a view method with
`@rate_limit(limit=..., seconds=...)`. For a per-input bucket, pass `key="email"` or a
callable taking the merged input dictionary, plus `normalise` when equivalent spellings
must share a bucket. The decorator resolves the request from the view-method arguments;
named and callable keys receive the same query-plus-body inputs as the view, with the
body winning and `cmd` removed. With `pass_user=True` a callable key is called as
`key(inputs, user)`, `user` being the request's authenticated user or `None`, for a
bucket on the signed-in account (ACCOUNTS' `update_password`). A key that raises falls
back to the IP-wide bucket, never to no limit.

Every view is authenticated by default. A guest endpoint declares
`permission_classes = [AllowAny]`; JWT authentication still runs first when the request
carries a token. No view binds a user into ambient state: pass `request.user` to any
service that needs it. Write both slash forms with one explicit `re_path`, using a final
`/?$`; do not rely on `APPEND_SLASH`, because POST bodies must not be redirected.

For a document resource, subclass `core.views.DocumentViewSet`, set its explicit
`serializer_class`, and declare `readable_fields`, `filterable_fields`,
`sortable_fields`, and `searchable_fields` as tuples. The first three govern list
projection, filters, and both ordering and grouping; an empty tuple permits no fields
for that operation. Register the class explicitly on the app's
`core.routers.DocumentRouter` and include the app's URLconf under `/api/v1/`.

Every resource ViewSet also declares its access decision directly on the class. Use
`access = Access.ruled()` when rows are protected, and define both `list_rule(user)` and
`has_object_rule(user, document, ptype)` on that ViewSet. Both rules are
`@staticmethod`s: a shared mixin can apply another resource's rules through
`core.resources.rules_for(model)` without constructing a ViewSet or inheriting hidden
request or action state. Existing calls through `self` remain valid. Use
`access = Access.open(reason="…")` only after review, with a substantive reason. The
base `DocumentViewSet` deliberately has no declaration, so a subclass that forgets one
fails the access guard. A model with a concrete sensitive or encrypted field cannot be
open. Document types that intentionally have no resource route are recorded once in
`core.withheld.WITHHELD_DOCUMENT_TYPES`, with a reason; `Version` is currently the only
entry because the timeline reads it server-side.

`rules_for(model)` walks the production `config.urls`, including nested resolvers, and
maps each routed `DocumentViewSet` or `SingletonViewSet` by its serializer model. A
caller handling a request under another URLconf passes it explicitly. The map is cached
per URLconf; tests that replace a URLconf's patterns in place call
`clear_rules_cache()`. An unrouted model that needs row rules declares
`ROW_RULES = "<app>.permissions.<name>"`; that dotted object must provide callable
`list_rule` and `has_object_rule` functions. If the provider is a class, both must be
`staticmethod`s; modules and other non-class providers may expose plain functions. The
guard resolves every project model's declaration. There is no implicit fallback.
Django's `core.E001` system check refuses one model served by two different ViewSet
classes; registering the same class at several prefixes is valid.

### Opting a resource in to a shared action

Add the action's mixin before `DocumentViewSet` in the resource ViewSet's bases. The
mixin then uses that ViewSet's `get_queryset()`, access rules, serializer model, and
field allowlists; registering the ViewSet writes the action route explicitly through
the same resource router. Record that concrete route in `PORT_MAP.md` when a production
resource opts in.

For Link autocomplete, add `LinkSearchMixin`. The model may declare `SEARCH_FIELD` and
`SHOW_TITLE_FIELD_IN_LINK` as class attributes. `name`, the search field, and
`modified` must be present in the corresponding readable, filterable, and sortable
allowlists; an `enabled` or `disabled` field must also be filterable. The action accepts
GET and POST at `<resource>/search/`, reads through `get_queryset()`, and deliberately
ignores `ignore_user_permissions`.

`UploadMixin` writes `POST <resource>/upload/` (the old `upload_file`). Every production
document resource but the settings records takes it (`tests/guards/test_upload_opt_in.py`);
a new resource adds it to its bases and its PORT_MAP row. The write check is the resource's
own `has_object_rule(user, record or candidate, "write")`; `upload_attaches = False` (only
`FileViewSet`) attaches to nothing and checks no record.
`DeleteAttachmentMixin` (`POST <resource>/<name>/delete-attachment/`, act-7) goes right after
`UploadMixin` in the same bases, with its own PORT_MAP entry in the row; the guard fails a
resource that has one without the other.

`TimelineMixin` (`GET <resource>/<name>/activities/`), `AddCommentMixin` (`POST
<resource>/<name>/comments/`) and `ToggleLikeMixin` (`POST <resource>/<name>/toggle-like/`) go
after `DeleteAttachmentMixin`; each asks the resource's own `has_object_rule` (read, write,
read). Spec §5 says who opts in, and `tests/guards/test_activity_opt_ins.py` fails a resource
that gains or loses one without the spec changing.

`SendEmailMixin` (`POST <resource>/<name>/send-email/`, act-9) goes after `ToggleLikeMixin` on
leads and deals; it asks the resource's own `has_object_rule` for read and opens no transaction
(the row must survive a refused send). The same guard keeps its set exact.

`AssignedUsersMixin` (`GET <resource>/<name>/assigned-users/`, act-10) goes right after
`DeleteAttachmentMixin` on every resource that uploads (the same guard). `AssignMixin`
(`assign/`, `remove-assignments/`, `bulk-assign/`, `bulk-unassign/`) and
`ApplyAssignmentRulesMixin` (`apply-assignment-rules/`) follow it on leads and deals; a bulk
route checks each name with the resource's own `has_object_rule`
(`AssignMixin._record_for_write`), and `activities.engine.bulk_apply` asks
`core.resources.rules_for(model)`, the same resource, inline and in the job.

Override `search_filters(self, filters, flags, user)` only for a resource's standard
query branch. ACCOUNTS' User override (built) copies `filters`, defaults `enabled` to 1,
and excludes `Website User` unless `flags["ignore_user_type"]` is true and the passed
user is a System User; it does not use ambient request state and does not call the base
disabled filter (`backend/crm_app/api/client.py:45-60,683-691`). A list-shaped `filters`
gets the same two conditions appended (the old code answered 500 there). CONTACTS' Address override must
pop `link_doctype` and `link_name`, find matching Address parents through Dynamic Link
rows, add those names as a `name in [...]` filter, then call the base hook so the normal
disabled rule still applies (`backend/crm_app/api/client.py:63-81,692-696`).

The base serves list, create, retrieve, PATCH, and delete with the client-reference
`{"message": ...}` envelope and status 200, including create. It never serves PUT.
Every serializer receives `request.user` in its context and every save receives the
same user explicitly. Create, PATCH, and delete are transactional; delete checks
declared dynamic links before Django's protected-link check, while the existing
post-delete hook removes polymorphic child rows.

The same registration also writes two read actions. `GET <resource>/value/` keeps the
old `fieldname`, `filters`, `as_dict`, and ignored `parent` inputs; it calls
`get_queryset()` before the shared query layer, so list row rules and field allowlists
cannot be bypassed. `GET <resource>/<name>/permissions/` resolves the record through
`_object_by_name("read")`, as the record route does (a missing row is 404 and one the
caller may not read 403, PE-39), and returns the seven permission booleans from
`has_object_rule()`. Both `list` and `value/` pass their rows through
`present_rows(rows, user, filters)`, a hook a resource whose stored text names other
fields uses to filter it (the CRM Fields Layout and CRM Global Settings resources);
`row_columns` places a row on its record by the row, its name, or, for `value/` only, the
request's filters.

The guards in `tests/guards/` walk both production and test URLconfs to validate every
routed resource declaration, while excluding unrouted `tests_support` scaffolding from
production-model completeness. They also reject stale or overlapping withheld entries,
direct `Model.objects` or `_default_manager` reads in project `views.py`, `viewsets.py`,
and `services.py` unless the exact read has a written reason, malformed or unmatched
`built` route-map rows, production `/api/v1/` patterns absent from the route map, and
resource creates or PATCHes that fail to stamp the authenticated caller. Test-only
routes under `config.test_urls` are not part of production route-map coverage.

### Opting a resource in to a shared action

Add the action mixin before `DocumentViewSet` in the resource's bases. For bulk update,
use `class LeadViewSet(BulkUpdateMixin, DocumentViewSet)`. This writes only that
resource's `POST <resource>/bulk-update/` collection action; the app still registers the
resource explicitly and records the concrete route in `PORT_MAP.md` when it opts in.
No production resource opts in yet; `tests_support.WidgetViewSet` proves the mechanism.

`RenameMixin` writes `POST <resource>/<name>/rename/`. It reads only `new_name` and
`merge`; the URL supplies the old name and surplus body keys are ignored. The lookup
starts from the model's default manager so list-invisible rows still reach the static
object-write rule. Merge, missing, unchanged, taken, and write-denied refusals keep the
old order, 417 status, and wording before `core.naming.validate_name` runs. A resource
that renames its own way overrides four hooks (ACCOUNTS §10): `before_rename(instance,
old, new)` right after the record is found, answering the name every later check uses;
`name_taken(new, old)`; `rename_rule(user, instance)` in place of the write rule;
`check_new_name(new)`, after the rule, which may refuse (CRM Telephony Agent: a user); and
`on_renamed(old, new)`, which `rename_document` calls inside its transaction after the
repointing and before the old row's delete. `core.rename.repoint_json_name_lists(old,
new)` rewrites exact matches in every `_assign` / `_liked_by` list with `update()`. A
resource
opts in where upstream's `allow_rename` is on (PE-24): today Email Account, Currency,
CRM Fields Layout, CRM Form Script, Salutation, Address and CRM Industry.

`core.rename.rename_document` locks the original and completes the rename in one
transaction. It inserts a hook-free copy under the new primary key (with a
`FieldValue` naming field, a link included, set to the new name, PE-31), temporarily parks
non-key unique values, repoints every reverse FK/O2O (including hidden through-table
relations), declared polymorphic child parent, declared `DYNAMIC_LINK_FIELDS` pair, and
(PE-5, approved) every model's declared `TEXT_LINK_FIELDS` column that targets the renamed
model and holds the old name, then deletes the old row and restores the unique values. The dynamic-link declaration
guard scans every concrete, managed model in project apps, including `tests_support`;
like the direct-manager guard, it identifies project apps by their path directly under
`backend_v2/`, excluding Django and third-party apps. It covers the old seven pair shapes
and same-stem `*_doctype` plus `*_name`/`*_docname`/`*_doc` columns;
`Version` declares `ref_doctype`/`docname` while remaining in `IGNORE_LINKS_ON_DELETE`.
No production resource opts in yet; the test
Widget resource proves the action, permission path, slash-bearing names, and every
reference shape.

`LinkedDocumentsMixin` writes `GET` and `POST <resource>/<name>/linked-documents/`.
The GET first uses the resource's `_object_by_name("read")`, then calls the batched
`core.mixins.linked.linked_documents(model, names, user)` scan. A routed or
`ROW_RULES` source is narrowed by its `list_rule`; a child row is admitted without its
own list rule, resolved to its actual FK or polymorphic parent, and kept only when that
parent's object-read rule is not false. The scan combines every FK and declared dynamic
pair for one source model into one query, independent of the number of target names.
Ignored delete-link doctypes and a child table's own parent FK are never links.
The link-scan row-rule guard calls the scanner's own `is_link_source()` discovery, so
FKs, declared dynamic pairs, and conventional reference pairs cannot drift between the
runtime scan and its classification check.

The dialog result deliberately deduplicates by document name alone: the first position
is retained and the last model with that name supplies the value. A model can declare
`linked_document_title(instance)` for its special dialog title; otherwise a truthy
`title`, then the name, is used. POST performs no source-document check. It silently
skips malformed, unknown, missing, unruled, or object-write-denied items, clears generic
reference pairs and direct FKs with plain `update()` calls, and optionally deletes an
item after the ordinary dynamic-link check. A refused delete leaves the item present but
already unlinked, matching the old endpoint. `clear_linked_document_reference(instance)`
is the per-model override for special reference-pair clearing. No production resource
opts in yet; the test Widget resource covers both actions and slash-bearing names.

The batched scan tags its results into the old collection order before that deduplication:
FK sources, parent reference pairs, then child Dynamic Link parents; within each phase it
sorts source models by `doctype_of(model)` and fields by model-field order. Only child
Dynamic Link rows are ordered by primary key. FK and parent-pair rows deliberately retain
their query order because the old PostgreSQL queries have no explicit `order_by()`.

`BulkUpdateMixin` merges query and body inputs through `core.inputs.build_payload`, with
the body winning, and ignores surplus keys. Fewer than 20 names run inline and return
the failed-name list. From 20 through 500, `core.bulk_update_docs` receives the ViewSet's
dotted class path and the requester's name and the response is `{"message": null}`;
above 500 is the old 417 refusal. Both paths use the ViewSet's model lookup, write rule,
serializer and destination re-check. The worker accepts only a `DocumentViewSet` that
also subclasses `BulkUpdateMixin`, reloads an enabled requesting user, and applies the
same plain per-document loop. Every document has its own transaction and save actor.

`BulkDeleteMixin` writes `POST <resource>/bulk-delete/`, item by item (DECISIONS 69,
PE-40; the Codex follow-up). It validates the old `items` input and drops missing names.
Ten existing names or fewer run inline and answer `{"message": {"deleted": [...],
"failed": [{"name", "message"}]}}`; eleven or more queue `core.delete_bulk_docs` and
answer `{"message": "success"}` before any item is tried. Each item is authorized on its
own (it must be in the caller's list and pass `may_delete`; a refusal is "No permission
to delete <DocType> <name>") and deleted in its own transaction, so one refused or
linked item fails alone with its exact message. The worker reloads the requesting user,
treats a disabled one as missing (PE-6, every item fails), accepts only a
`DocumentViewSet` opted in with the mixin, runs the same per-item loop and returns its
result. Its queued URLconf is limited to the production URLconf or the running settings'
URLconf; an omitted value selects production, and any other value is refused first.

Each item's transaction reuses the linked-document scan and clear helpers, skips links
whose resource or actual child-row parent denies object write, optionally deletes a
cleared link only when the caller may delete it and nothing protects it, then checks the
item for remaining static and dynamic links. "May delete" is
`core.delete.may_delete`, the record route's own question: the item's resource is a
routed document ViewSet that serves DELETE and its object rule does not refuse, so a
settings record or a doctype ruled only through `ROW_RULES` is never deleted this way
(PE-26). The linked item is reread first, and deleted in a savepoint, a protected item
skipped. It removes the item's reference rows, stands down per-row reference cleanup,
and deletes the item.
`bulk_delete_remove_contact = True` selects the Contact-specific clearing hook, which
clears a linked document's own `contact` field (when it can be empty) and its
`contacts` table, the one its resource's serializer declares or the model's polymorphic
table of that name, never a reverse relation (PE-25); it defaults off. The unlink
action's `remove_contact` and `delete` use the same two helpers, in one transaction. Contact
opts in (CONTACTS milestone 6a), as does the test Widget resource.

`ListExportMixin` writes `GET` and `POST <resource>/export/`, merges query and body
inputs, reads through the resource queryset and field allowlists, and returns the raw
CSV/XLSX `HttpResponse`. Selection replaces both filter sets; client paging is ignored
and the query fetches every matching row. An opting-in ViewSet must define a callable
`export_field_info(fields)` provider that returns `fieldname`, `label`, and `fieldtype`
for each column. CONFIGURATION's field metadata is intended to supply the production
provider. Django's `core.E002` check rejects a routed production ViewSet with no provider
or with the field-name/`Data` placeholder, which lives only in `tests_support`.

**Export always fetches `owner`**, as the old code does (`backend/crm_app/api/reportview.py`).
Keep `owner` in an opting-in resource's readable fields, or every export of it is refused.

### Carrying a document name with slashes in a route

Use `DocumentRouter`, whose document lookup is `.+?` and whose trailing slash is
optional. It orders collection actions, document actions, and finally the catch-all
document route. Thus `/organizations/R/GA/` reaches the `R/GA` record while
`/organizations/R/GA/convert/` can reach a declared `convert` action. A collection
action wins over a record with exactly the same one-segment name; that record is the
settled S25 (8) known limit.
The same limit holds for the explicit paths written before a router: SALES milestone 9's
`deals/create-with-contact/` shadows a deal named `create-with-contact` (its record GET,
PATCH and DELETE answer 405), and `contacts/<name>/linked-deals/` shadows a contact named
`<name>/linked-deals` (its record GET answers that contact's deals, or 403 "Not permitted").
`tests/test_sales_misc_routes.py` pins both.

### Refusing a list input

`fields`, `filters`, `or_filters`, `order_by` and `group_by` refuse a name in the old order: a
field hidden from the caller first ("Cannot filter on ...", "Field ... is not readable",
"Cannot order by ...", "Cannot group by ..."), then a name the model does not have ("Unknown
field ... for this document type", "Cannot order by unknown field ...", "Cannot group by
unknown field ..."), then a real field the resource has not opted in, which answers the first
kind again (`core/filters.py`, `core/query.py`). A filter refusal is 400, the others 417.

### Declaring field access

Declare access rules as model class attributes. `SENSITIVE_FIELDS` are never readable;
`password` and `last_login` are sensitive on every model without being declared.
`RESTRICTED_FIELDS` are readable only by `System Manager`, `Sales Manager`, and the
literal `Administrator`, unless `RESTRICTED_FIELDS_ROLES` replaces those two role names.
`READONLY_FIELDS` are readable but silently ignored on generic writes.
`PRIVILEGED_WRITE_FIELDS` are readable by everyone but writable only by the restricted
roles, unless `PRIVILEGED_WRITE_ROLES` replaces them. Anonymous callers are never
privileged. Pass the `User` instance to `hidden_from(model, user)`,
`is_hidden(model, field, user)`, and `unwritable_by(model, user)`; none reads ambient
request state.

Declare stored credentials with `core.fields.EncryptedCharField` or
`EncryptedTextField`, and also list the field in `SENSITIVE_FIELDS`. Encryption uses only
`FIELD_ENCRYPTION_KEY`; a missing key refuses the write. Read plaintext explicitly with
`document.get_password("fieldname")`. `core.field_access.encrypted_fields(model)` derives
the encrypted names from field types for the credential guard—there is no second list to
maintain.

Each resource ViewSet declares `readable_fields`, `filterable_fields`,
`sortable_fields`, and `searchable_fields` as explicit tuples. The first three are
passed to the plain query functions; `sortable_fields` also governs `group_by`.
`DocumentViewSet` defaults each tuple to empty, so an operation has no fields until the
resource opts them in. Supplying an allowlist only narrows access and never widens model
field access. A real column outside an allowlist receives the same refusal as a hidden
field, so the response does not disclose that it exists. The standalone
`FilterBackend` uses its adapter name `selectable_fields`; resource ViewSets use
`readable_fields` directly.

`User.get_roles()` memoises on that instance. Call `user.clear_roles_cache()` after a
test changes group membership in place; `user.refresh_from_db()` clears it automatically.

### Writing a row rule

**Before adding any model, decide which of these it is** (owner, 17 Nov 2026; DECISIONS
15, A-10). In the old backend a model with no permission hook was silently *allowed*
(`backend/frappe_core/permissions.py:34-43`) and a missing helper made checks pass
silently (`backend/frappe_core/registry.py:198-205`); here each case has a guard that
fails instead, and this list is how to stay clear of them:

1. **Routed** (it has a ViewSet): write `list_rule(user)` and
   `has_object_rule(user, document, ptype)` as **`@staticmethod`s** on the ViewSet —
   they may not read the request; the user comes in as an argument — and declare
   `access = Access.ruled()` or `Access.open(reason=...)` (D-1).
2. **A child table** (`IS_CHILD_TABLE`): no rules of its own. Its rows are checked
   through the parent's `has_object_rule` (`read` to show, `write` to unlink), never the
   parent's `list_rule`. Declare its parent link so each row's parent can be found.
3. **Neither** (e.g. ToDo, Data Import Log): add it to `IGNORE_LINKS_ON_DELETE` with the
   reason, or declare `ROW_RULES = "<app>.permissions.<name>"` whose `list_rule` and
   `has_object_rule` are static. Also list it in `core/withheld.py` and update the exact
   withheld set in `tests/guards/test_resource_access.py`.
4. **Never two ViewSets for one model** in the production routes (`core.E001`).
5. **Every `*_doctype` + `*_name` column pair** goes in `DYNAMIC_LINK_FIELDS`.
6. **Run `tests/guards/`** before committing.

Write `list_rule(user)` as a static method on the resource ViewSet and return a Django
`Q`, or `None` for no narrowing. `get_queryset()` applies this rule before client filters. Record
lookup instead starts from the model's default manager and then applies the object rule:
list and object rules may intentionally differ, so exclusion from a list is not a 404.

Write `has_object_rule(user, document, ptype)`, also static, for the record decision, returning
`True`, `False`, or `None`; `None` means no additional restriction. The base calls it
with `read`, `write`, `delete`, or `create`. Create receives an unsaved candidate built
from the payload's plain concrete fields, falling back to an empty instance only when
construction fails.

For a resource whose plain fields identify a referenced destination, declare those
names in `reference_fields`. A PATCH changing one copies the current document, applies
the validated values, and runs the `write` object rule again. Refusal answers
`Not permitted to move <DocType> there`. Dynamic-link models declare
`DYNAMIC_LINK_FIELDS` as `(doctype_field, name_field)` pairs so deletion can find them
without a registry.

### Raising an error

Raise a class from `core.exceptions`, or call `throw(message, exc=ValidationError)`.
Messages are copied verbatim into the scalar `message`, the plain-string `messages`
list, and the double-encoded `_server_messages` list. The available classes and statuses
are:

| Class | Status | Title |
|---|---:|---|
| `ValidationError` | 417 | Message |
| `NestedSetRecursionError` | 417 | Message |
| `MandatoryError` | 417 | Message |
| `InvalidEmailAddressError` | 417 | Message |
| `OutgoingEmailError` | 417 | Message |
| `LinkValidationError` | 417 | Message |
| `LinkExistsError` | 417 | Message |
| `PermissionError` | 403 | Not Permitted |
| `SecurityException` | 403 | Message |
| `DoesNotExistError` | 404 | Not Found |
| `AuthenticationError` | 401 | Message |
| `DuplicateEntryError` | 409 | Message (`Duplicate` for a database integrity error) |
| `NameError` | 409 | Message |
| `RateLimitExceededError` | 429 | Message |

`FilterError`, a `ValueError`, is rendered as status 400, `ValidationError`, title
`Invalid Filter`. DRF validation errors become 417 and nested field messages are
flattened. `Http404` and missing Django objects become `DoesNotExistError`; protected
and restricted deletes become `LinkExistsError` before the broader integrity-error
mapping is considered. DRF response headers such as `Retry-After`, `WWW-Authenticate`
and `Allow` are preserved. An exception the handler does not recognize remains a plain
500.

User-facing messages use the identity marker `core.translate._`; translation is
deliberately deferred. Write numbered templates as
`_("DocType {0} not found").format(doctype)`. Use the upstream template verbatim when
one exists, and preserve the old port's wording when it does not. Do not use Django's
`gettext`: activating a Django language must not translate API messages yet. This covers
exception-envelope fragments, naming, links, email validation, lockout, filters,
queries, trees, children, serializers, resource views, and history. Construction that
is not a client message stays ordinary Python: identifiers and query keys, generated
document names, `repr`s, logs, test data, and developer-only programming errors.

A wrong method has this body (shown for `GET`) and an `Allow` header:

```json
{"exception":"frappe.exceptions.MethodNotAllowed: Method \"GET\" not allowed.","exc_type":"MethodNotAllowed","_server_messages":"[\"{\\\"message\\\": \\\"Method \\\\\\\"GET\\\\\\\" not allowed.\\\", \\\"title\\\": \\\"Message\\\"}\"]","message":"Method \"GET\" not allowed.","messages":["Method \"GET\" not allowed."]}
```

`core.views.not_found` decides the response for an unknown non-admin URL. A
final catch-all in `config.urls` makes it apply under `/api/v1/` and elsewhere even
when `DEBUG=True`; `handler404` uses the same function for `Http404` resolution when
`DEBUG=False`. Django admin keeps its own 404 pages. The body is:

This 404 holds for every HTTP method, including unsafe requests without a CSRF token.

```json
{"exception":"frappe.exceptions.DoesNotExistError: Not found.","exc_type":"DoesNotExistError","_server_messages":"[\"{\\\"message\\\": \\\"Not found.\\\", \\\"title\\\": \\\"Not Found\\\"}\"]","message":"Not found.","messages":["Not found."]}
```

### Background work and live events

**Publishing an event.** `core.realtime.publish(event, message=None, user=None)` is the
port of `frappe.publish_realtime(event, message, user=...)`, message second as upstream
has it, so a payload passed positionally never lands in `user`. With `user` (a user's
name) it reaches that user's open tabs; without one, everyone connected.
`core.realtime.publish_to_doc(doctype, name, event, message=None)` reaches whoever has that
document open and subscribed. From a coroutine use `apublish` / `apublish_to_doc`:
`async_to_sync` raises inside a running loop.

- **Never load-bearing.** No channel layer, `ENABLE_REALTIME` off, Redis down, a broken
  layer: the event is dropped and logged and the call answers False. Never branch on the
  answer, and never wrap a publish in a `try` of your own.
- **A payload-less event carries `{}`**, not `null`: frontend handlers destructure it.
- **Event names are the contract** (`API_CONTRACT.md` §10); a new one is a contract change.
- **Don't publish user-less by accident.** Without `user` the event is a broadcast, so a
  publisher whose requester may be missing (a worker) checks for one first, as bulk
  delete does.
- **Group names** come only from `core.realtime.user_group` / `doc_group`, hashed so any
  user or document name is a legal Channels group. Publisher and consumer must agree, and
  a mismatch is silence, not an error.
- **From a model:** publish on commit, through `transaction.on_commit` (CRM Notification's
  `on_update`, PE-47), so no event goes out for a write that rolls back, or before its row
  can be read; outside a transaction it runs at once. In a test that isn't
  `django_db(transaction=True)`, the callbacks run only inside
  `django_capture_on_commit_callbacks(execute=True)`. Bulk delete's `progress` and
  `msgprint` are sent before each item's commit, as upstream sends them.
- **From a Celery task:** call `publish` directly; it uses the synchronous entry point.
  Pass the user who enqueued the job, never a global. **The one exception is
  `data_import_refresh`** (`core.data_import.services._publish_refresh`): a broadcast with no
  user, as the old backend and version-15 send it (`data_import.py:160-176`), so every System
  Manager watching an import refreshes; its payload is the import's name only.

**The socket.** `ws/realtime?token=<access token>` (`notifications/consumers.py`), routed in
`config/routing.py` and served by `config/asgi.py` only with `ENABLE_REALTIME` on. It
authenticates with `accounts.authentication.VersionedJWTAuthentication`, the class HTTP
uses, and closes with 4001 before accepting. `doc_subscribe` finds the doctype's routed
resource through the route map and applies its `list_rule` and then
`has_object_rule(..., "read")`, so a doctype becomes subscribable when it is routed, with
no registration of its own; a child table or an unrouted doctype never is.

**Tests.** The in-memory layer (`config/settings/test.py`) and `WebsocketCommunicator` put
publisher and consumer in one process. Mark socket tests `@pytest.mark.asyncio`
(`asyncio_mode = strict` makes a forgotten marker an error) and
`django_db(transaction=True)`, and reach the ORM through `database_sync_to_async`. To
assert what was published without a socket, monkeypatch `core.realtime.publish`.
**Across two processes**, real `channels_redis`: a subscriber joined a user's group in one
process and received the frame another process sent with `core.realtime.publish` (30 Nov
2026, Redis database 15; the old backend's check in `specs/KNOWN_ISSUES.md` §5 A2,
repeated for this seam). No daphne and no browser were in that run.

## 3. Running it

The local command path uses Django's ASGI-capable `runserver`; `daphne` is installed and
the project points `ASGI_APPLICATION` at `config.asgi.application`, so the HTTP routes
and the realtime WebSocket (with `ENABLE_REALTIME` on, the default) are both served. From the repository root on Windows,
create the isolated Python 3.13 environment and install the pinned dependencies:

```powershell
py -3.13 -m venv backend_v2\.venv
backend_v2\.venv\Scripts\python.exe -m pip install -r backend_v2\requirements.txt
```

Copy the dedicated example and edit the copy. Settings read only `backend_v2/.env`; do
not reuse the repository-root `.env`, which belongs to `backend/`:

```powershell
Copy-Item backend_v2\.env.example backend_v2\.env
```

Set a real `DJANGO_SECRET_KEY`, `FIELD_ENCRYPTION_KEY`, and the PostgreSQL connection
values needed locally. Append all four suite passwords—`ADMIN_PWD`, `SALES_PWD`,
`MANAGER_PWD`, and `SALES2_PWD`—using the values shared with the main checkout so the
two servers can replay the same login blocks. Never commit or print this file.

Start PostgreSQL 17 and Redis before Django. PostgreSQL must contain the configured
database (normally `opencrm_v2`) and accept the `.env` credentials. Redis supplies the
cache, Celery broker/result backend, and channel layer at the four URLs in `.env`.
Then enter `backend_v2`, apply migrations, seed the four suite users, and check the
project:

```powershell
Set-Location backend_v2
.venv\Scripts\python.exe manage.py migrate
.venv\Scripts\python.exe manage.py seed_dev_data
.venv\Scripts\python.exe manage.py check
```

The command reports created and reset counts per explicit seed step plus a created-row
total. It is idempotent: FOUNDATION creates no account on a second run, while every run
restores the four suite users' passwords, enabled flags, and exact groups. It has no
`--force`; default rows come from migrations and `restore_defaults` puts a missing one
back (§2, "Adding a default row"). `--demo` currently adds no rows and says so;
later units use it for upstream records from `crm/demo/`.

Remove only rows owned by those steps with:

```powershell
.venv\Scripts\python.exe manage.py clear_dev_data
```

Today this deletes ada, grace, and alan. It keeps Administrator and its initialized
password, Guest, every role, and all users not named by the account seed step.

Migrations also create SimpleJWT's `token_blacklist` tables. JWT and auth-security settings
may be overridden with `JWT_ACCESS_TOKEN_LIFETIME_MINUTES`,
`JWT_REFRESH_TOKEN_LIFETIME_DAYS`, `TRUSTED_PROXY_COUNT`,
`LOGIN_MAX_CONSECUTIVE_ATTEMPTS`, and `LOGIN_LOCK_INTERVAL_SECONDS`; their defaults are
5 minutes, 7 days, 0 proxies, 10 failures, and 60 seconds respectively.

Start the new backend on port 8001 from `backend_v2/`:

```powershell
.venv\Scripts\python.exe manage.py runserver 8001
```

For pytest, keep only one pytest process alive. Run one file while developing, and the
full suite only when the unit gate calls for it:

```powershell
.venv\Scripts\python.exe -m pytest tests/test_skeleton.py
.venv\Scripts\python.exe -m pytest
```

Regenerate the REST copy of all 15 walkthrough files whenever a unit marks routes built:

```powershell
.venv\Scripts\python.exe scripts\build_http_suite.py
```

The command reads `../docs/http/*.http` and `docs/PORT_MAP.md`, then replaces the
committed files in `http/` deterministically. A block marked `# @waiting UNIT` is kept
in its original position but is not runnable until that unit supplies a concrete New
route, marks the row `built`, and regenerates. A block marked `# @negative` deliberately
exercises a method or URL the REST API does not serve; the runner executes it, while the
old/new body comparison excludes it. `# @not-served PE-3` records the three
`frappe.client.get`-by-filter blocks that have no REST copy. `# @purge-notifications
<doctype> | <name>` stands before each teardown delete (a DELETE of a record as `{{token}}`,
the `{{admin}}` login, taking only 200 or 404; never on a block that expects a refusal): the
runner first lists the CRM Notification rows naming that record by `reference_doctype` /
`reference_name` or by `notification_type_doctype` / `notification_type_doc`, and deletes each
as the block's caller, which may delete every notification; it reports that as its own
`[PURGE]` line, outside the pass/fail/skip counts (A-183). The old files are untouched. Do not
edit generated files by hand.

The generated files use `http://localhost:8001`; `{{$dotenv NAME}}` remains intact and
the runner reads values from `backend_v2/.env`. With the new server already running,
replay one generated file from `backend_v2/`:

```powershell
.venv\Scripts\python.exe scripts\run_http.py http\01_auth.http
```

The runner prints one `PASS`, `FAIL`, or `SKIP` line per request block, checks the title's
status and every `# @expect`, executes tagged negative cases, and skips blocks waiting
for another unit. It exits non-zero if any block fails. `--new` overrides the default
`http://localhost:8001`, and `--timeout` sets the per-request timeout. Values read from
`.env` are redacted from all output.

**Outstanding body diffs.** SALES' old-against-new diff (files `02`, `03`, `04`, `05`, `07`,
`12`) has not run: the owner postponed it until the comparison database of D-16 exists (a fresh,
seeded old-backend database, not `opencrm`). The exact commands are in `specs/SALES.md` §7.
SALES' `.http` blocks are replayed against v2 alone meanwhile.
The generator's `EXPECT_REWRITES` replaces eight expectations the old files took from the
database they were written against with what the old code and its seed answer, each block
naming its source (Codex R-52): `04` 2.1, `07` 5.1, 7.4, 7.6, 9.5, `12` 1.1, and `13` 5.6 and
5.7, written before `backend/` served Assignment Rule (5.7's status too; ACTIVITIES act-12). Generic shared
actions (`rename_doc`, `delete_bulk_docs`, `submit_cancel_or_update_docs`,
`get_linked_docs_of_document`, `export_query`) resolve to the named doctype's own route;
`remove_linked_doc_reference` names no source record and keeps waiting, and `06` 6.3, 6.5
and 6.6 with it. `03` 4.4 (`remove_assignments`) runs since ACTIVITIES act-12, but cancelling
an assignment keeps its notification, in both backends; since the upload and replay fixes the
teardown purges a record's notifications before deleting it, so a run leaves nothing for the
next run's cleanup (`03` 0.3) to trip over.

**Known state of `11` and `13`** (replayed against v2 on 2 Dec 2026; later work L-10, `temp`
A-150). Stale under an approved exception: `11` 2.18 and `13` 1.4, 1.7, 1.11 expect the old
whole-batch bulk delete and its `"success"` (PE-40 answers item by item), and `11` 2.18's
per-item delete removes a lead the rest of that file reads, so its later counts and reads fail
with it; `11`'s `get_doc_permissions` for a refused caller expects the map (PE-39 answers 403).
Stale expectation, same behaviour (read, `temp` Q-95, A-154): `11` 7.9 expects 200 for a
deal whose assignment notification names it; `backend/` refuses that delete too
(`backend/crm_app/async_signals.py:341-377`, `backend/frappe_core/delete_doc.py:39-55`,
`backend/tests/test_delete_link_check.py:137-157`), and the file predates that check. `13` 5.3
expects 1 for EUR to USD; both backends ask the configured provider when
`ENABLE_EXCHANGE_RATE_API` is on and answer the real rate, and the file predates the provider
port; its `EXPECT_REWRITES` entry waits for L-10. Data only: `13` 2.9 pages over "Globex", an
organization of the old database that no file creates. `13` 10.10 and 10.11 wait with 10.9's
bulk edit and 10.21 with 10.19's delete (`WAITS_WITH`, ACTIVITIES act-12); all four run now.

For a body comparison, the old backend must be the `backend/` application in the
**main checkout**, not the `backend/` directory in this rebuild worktree: the worktree's
root environment names the v2 database. Seed that main checkout's old database, run it
on port 8000, keep the new server on 8001, and then run from `backend_v2/`:

```powershell
.venv\Scripts\python.exe scripts\parity_diff.py http\01_auth.http `
  --old http://localhost:8000 --new http://localhost:8001
```

The comparison reports `same`, `differs` with **every** differing path, or `skipped` for
waiting, negative, and PE-3 blocks. Each server has its own response-label and variable
state, so one server's login token is never sent to the other. How it compares (ACCOUNTS,
A-25 and A-26):

- **Status**, then the headers, then the body; a header difference never hides the body.
  `WWW-Authenticate` and `Retry-After` are compared exactly. `Allow` is compared only on a
  405, and only for presence: the method sets differ by design (S7, PE-1).
- **Resource envelope:** a block marked `# @resource-envelope` compares the old
  `{"data": ...}` (201 on create) with the REST `{"message": ...}` (200).
- **Rows by name:** a list whose rows all carry `name` is compared row by row, matched by
  name, with names only one side holds and a change of order reported separately.
- **Timestamps:** only under `creation`, `modified` and keys ending `_at` or `_on`, and
  there only the digits are blanked, so the format (separator, precision, zone) still
  counts. A timestamp anywhere else is compared exactly.
- **Generated names:** a ten-character lowercase hex token with at least one letter a-f is
  normalised, and old and new tokens must pair one-to-one across the response. A wrong
  link to another generated record is therefore still seen when the pairing breaks, but
  not when it is consistent — the limit of the rule.
- Rules in `scripts/parity_ignore.json` ignore only values: the path must exist on both
  sides and its type must match. Two rules today, `$.message.access` and
  `$.message.refresh`. Error `exception` and `_server_messages` values are never ignored.

`99_lockout.http` locks this machine out for 60 seconds. Run it by itself and last; it
runs against each backend in turn, not interleaved, so the failed logins land inside one
server's window. The diff refuses to combine it with other files unless
`--include-lockout` is explicit; with that flag it reorders the lockout file to the end.

`scripts/walk_auth_flow.py` walks onboarding end to end (invite-by-email, the emailed
accept link, set password, log in, forgot password) on its own test database;
`tests/test_walk_auth_flow.py` runs it under pytest. `kombu` is pinned to 5.6.2, the old
backend's version, because 5.7 refuses the pinned redis-py 5.3.1 on a real broker. The
Celery settings (queue `default`, late acknowledgement, prefetch one, JSON, results kept a
day) are the old backend's. The one-off script that reset the old `opencrm` database's
suite roles (A-25) ran once from the main checkout and is not in the tree. Neither script starts or stops a
server, and both report an unreachable configured server without a traceback.

### Traps — read before starting a server or running tests

Each of these has already cost time on this machine:

1. **An old server keeps running.** On Windows, a `runserver` started in the background
   keeps going after its terminal is closed. It holds the port and serves the **old
   code**. Before starting one, check `netstat -ano | findstr :8001` (and `:8000` for the
   old backend) and stop any old process.
2. **Never run pytest twice at once.** Both runs share one test database; when the first
   finishes, it deletes the database under the second.
3. **Don't edit code during a `.http` run.** The server restarts on the change, and the
   rest of the file fails.
4. **Some `.http` files use up limited attempts.** `01_auth.http` and
   `09_users_and_invitations.http` both use "change password", allowed 5 times per 5
   minutes — don't run both close together. `99_lockout.http` locks logins from this
   machine for 60 seconds — run it last.
5. **`.http` files change the database.** They create and delete `ZZ`-prefixed test
   records, and switch two FCRM Settings flags and back.
6. **Queued work needs a Celery worker.** Bulk delete of more than 10 records, bulk update
   of 20 or more, and emails sent without `now` go to a queue. With no worker running,
   nothing happens — it is not a bug. The Facebook lead sync is on the `long` queue, so a worker
   started without `-Q default,long` never runs it.

## 4. Invariants that will bite you

Credential and child-field declarations are closed lists. A credential-shaped concrete
field must be sensitive or have a written exception; every encrypted field is sensitive,
and a sensitive true secret is encrypted unless its reviewed exception says it is hashed
or deliberately restricted-only. Exceptions must still name real fields and give a
substantive reason. Every child model declares `CHILD_FIELDS` directly. Installed models
belong in their app's `models` module or package; temporary test models belong under
`isolate_apps`, never at test-module import time. The four rules and the exception
hygiene are guarded by `tests/guards/test_model_fields.py`.

Every production `BaseDocument` model is either served or explicitly withheld, and a
routed ViewSet declares `Access.ruled()` or a reasoned `Access.open(...)`. Ruled resources
define both list and object rules; a model with a concrete sensitive or encrypted field
cannot be open. `Version` is the only current withheld type. These are guarded by
`tests/guards/test_resource_access.py`; direct manager reads that could bypass the one
resource queryset are rejected by `tests/guards/test_direct_model_access.py`.

Routes and writes remain explicit. Every concrete `built` New route resolves with its
recorded method, every production `/api/v1/` pattern has a built route-map row, malformed
route tables fail loudly, and test-only URLs do not count. Resource creates and PATCHes
must stamp the authenticated caller. The guards are
`tests/guards/test_route_map.py` and `tests/guards/test_write_stamps.py`.

An unsaved document always issues an INSERT (`force_insert=True`). A caller-supplied name
that is already taken therefore raises instead of silently updating the existing row.
Names follow the declared strategy, are never slugified, may contain slashes, and reject
only `<` and `>`. Every document save requires the acting `user`; there is no ambient
current-user state or Guest fallback (`core/tests/test_base_document.py`,
`core/tests/test_naming.py`, `tests/test_name_validation.py`, and
`tests/test_name_lookup.py`).

User tokens carry `token_version`; refresh and authentication reject stale versions, and
every save while disabled bumps the version. User admin bulk actions must stay disabled
because `QuerySet.update()` would skip that save hook. Login failures count against both
the shared IP and account trackers, and only the configured trusted proxy suffix may
supply the client IP (`tests/test_token_version.py`, `tests/test_disable_user.py`,
`tests/test_auth.py`, `tests/test_security.py`, and `tests/test_accounts_user.py`).

An encrypted field's attribute is ciphertext after save and load. Code needing plaintext
calls `get_password()`; a missing or changed key fails with the recorded wording. The
field is also sensitive, so it cannot be selected or inferred through queries
(`core/tests/test_encrypted_fields.py`, `core/tests/test_field_access.py`, and the secret
guard in `tests/guards/test_model_fields.py`).

List-query callers apply the row rule first and pass that queryset to
`build_list_queryset()`, `fetch_rows()`, or `count_rows()`; client filters only narrow
it. Hidden or non-opted-in fields are refused in `fields`, `filters`, `or_filters`,
`order_by`, and `group_by`. Text matching is case-insensitive, nested `@me` resolves from
the explicit user, and the five tree operators accept only `TreeDocument` relations.
Tree saves, reparents, and deletes take the same PostgreSQL advisory lock; a rootless
cycle written around `save()` keeps its old bounds (`core/tests/test_filters.py`,
`core/tests/test_query.py`, `core/tests/test_filter_backend.py`,
`core/tests/test_tree.py`, and `tests/test_field_security.py`).

A serialized document and every inline child row carry `doctype`. Documents render
decimals as padded strings; list projections leave them numeric. `_assign`, `_liked_by`,
and `_comments` are JSON strings in both shapes. Child input replaces only the named
table: update writes children before the parent, while create saves parent, children,
then parent atomically. Child columns remain off the wire until added to `CHILD_FIELDS`
(`core/tests/test_document_serializer.py`, `core/tests/test_child_tables.py`,
`tests/test_child_rows.py`, `tests/test_document_doctype_key.py`, and
`tests/test_wire_shapes.py`).

Lists use the row-rule queryset; record routes intentionally look up by name first and
then apply the object rule. Thus a missing record is 404 and a found denied record is
403. Create checks an unsaved instance carrying payload fields, PATCH re-checks a changed
destination, delete checks dynamic links before protected links, and an invalid integer
lookup is an ordinary 404. The value route keeps the list rule and field policy; the
permissions route returns seven booleans without turning denied read into an exception
(`tests/test_document_viewset.py`, `tests/test_resource_api.py`,
`tests/test_client_get_value.py`, `tests/test_document_value_routes.py`,
`tests/test_delete_link_check.py`, and `tests/test_delete_dependants.py`).

A singleton always has its doctype as its name and is exposed only at the resource root
with GET, PATCH, and `value/`; no list, name route, POST, PUT, or DELETE exists. Its value
route applies the object rule before field access (`tests/test_singleton_names.py` and
`tests/test_document_value_routes.py`).

Change history is opt-in through `TRACKED_FIELDS`; no-op saves and creates write no
Version, a changed save writes one row, and document deletion cleans matching references.
The 00:10 retention task deletes only old `CRM View Settings` versions, never general
history (`core/tests/test_versions.py` and `core/tests/test_version_retention.py`).

Development data has one explicit ordered step list. Seeding is idempotent but restores
the four login accounts each run; clearing reverses the steps and removes only owned
rows. Password values never appear in output (`tests/test_dev_data_commands.py`).

`backend_v2/http/` is generated, not hand-edited. Generation is deterministic and fails
on unknown or malformed mappings; replay keeps variables per runner and redacts dotenv
values; parity comparison keeps old and new state separate and ignores a value only when
the path exists on both sides with the same type (`tests/test_http_parser.py`,
`tests/test_http_suite_builder.py`, `tests/test_run_http.py`, and
`tests/test_parity_diff.py`).
