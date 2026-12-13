# ACTIVITIES — tasks, notes, call logs, comments, email, files, tags, likes, assignments

**Status: Ready (3 Dec 2026; `temp` A-152, A-153, A-155 spec check, Codex SC-ACT, A-157 spec
review).** Read from `backend/` at `django-rebuild` `258a620`. Paths under
`backend/` unless stated; `V2:` is `backend_v2/`. This unit's exceptions are PE-55 to PE-59, PE-62, PE-63 and PE-64
(DASHBOARD holds PE-60 and PE-61). Sections 9-13 are the cases earlier units carried here, each with
the milestone that builds it.

## 1. Scope

App `activities` (ToDo, Assignment Rule and the engine are already there, from ASSIGNMENTS). The
`PORT_MAP.md` rows under **ACTIVITIES**:

- **Records:** CRM Task (integer key), FCRM Note, CRM Call Log (with its `links` Dynamic Link
  rows), Comment, Communication, File, Tag, Email Template, and the **routes** of Assignment Rule
  (its model is ASSIGNMENTS').
- **Method paths (22):** the timeline (`get_activities`); comments (`add_comment`); email
  (`email.make`, `get_email_template`); files (`upload_file`, `delete_attachment`,
  `get_file_uploader_defaults`) and the file-serving URLs `/files/…` and `/private/files/…`;
  likes (`toggle_like`); assignments (`assign_to.add`, `add_multiple`, `remove_multiple`,
  `get_assigned_users`, `remove_assignments`); assignment rules (`get_assignment_rules_list`,
  `duplicate_assignment_rule`, `bulk_apply`); call logs (`get_call_log`,
  `create_lead_from_call_log`, `add_note_to_call_log`, `add_task_to_call_log`,
  `get_contact_by_phone_number`, `get_contact_lead_or_deal_from_number`).
- **The list definitions** of Task, Note and Call Log, and their opt-ins to the shared actions.
- **The delete cleanup** of Comment, File and Communication, and the caches `_comments` and
  `_liked_by`.

**Call logs belong here, not with the phone providers:** a call logged by hand works with no
Twilio or Exotel configured, and calls sit on the timeline beside notes and tasks. The providers,
`get_recording_url` and the webhooks are INTEGRATIONS'.

## 2. Depends on

SALES (Lead and Deal, the parents of nearly everything here), CONTACTS (Contact and Contact Phone
for the phone lookups, Dynamic Link), NOTIFICATIONS (mention and assignment notifications,
realtime), ASSIGNMENTS (ToDo, the engine, `assign_to_user`, `cancel_assignment`),
CONFIGURATION (Email Account, FCRM Settings switches, the list engine, quick filters),
SHARED_ACTIONS (the mixins), FOUNDATION (`core`'s mail lookup, `render_template`, versions).

## 3. What the old backend does

### 3.1 Every record here

- The standard columns and caches (`frappe_core/models.py:121-156`); `owner`, `modified_by`,
  `creation`, `modified`, `_assign`, `_liked_by`, `_comments`, `_user_tags` are read-only to
  clients (`frappe_core/serializers.py:40-66`). None of the nine declares sensitive, restricted or
  extra read-only fields, except Assignment Rule's `last_user`, `current_index`.
- **The caches are written with a plain `update()` that never bumps `modified`**: `_comments`
  (`frappe_core/doc_caches.py:48-91`, rebuilt on every Comment save and delete: rows of type
  `Comment` with content, oldest first, the last 100, each `{comment, by, name}`, the comment cut
  at 97 characters plus "..." when over 100), `_liked_by` (`api/client.py:627-649`), `_assign`
  (rebuilt from ToDo, ASSIGNMENTS). Nothing access-related reads them.
- **The delete cleanup** (`frappe_core/children.py:288-349`, wired for every non-child doctype at
  `apps.py:28-34`): deleting a record deletes its ToDo, Version, **Comment** and **File** rows and
  **clears** the reference of its **Communication** rows (the email stays). **CRM Notification rows
  are not removed** (FINDINGS 19, "Fixed"). A bulk delete cleans all names at once. The cleanup
  is not wired onto Comment, Communication, File, ToDo or Version themselves, so a Comment's own
  File rows stay when the Comment is deleted.
- **The delete link check** (`frappe_core/delete_doc.py:39-180`): Comment, Communication, File,
  ToDo, Version and Tag Link never block a delete; a Task, Note, Call Log (also through a `links`
  row, "at Row: N") or CRM Notification naming the record does block it (`LinkExistsError`).
  V2 already has the check (`V2:core/delete.py`).
- **Linked-document title** (`api/doc.py:461-469`): a Call Log is `Call from {from} to {to}`; Task
  and Note use `title`.

### 3.2 CRM Task (`models/core_sales.py:1135-1242`)

`AutoIncrement`; `title` required, `description`, `priority` (Low, Medium, High, or blank),
`status` (Backlog, Todo, In Progress, Done, Canceled, or blank), `start_date`, `due_date`
(datetime), `assigned_to` (FK User, SET_NULL), `reference_doctype`, `reference_docname`. **Save:**
on create with `assigned_to`, `assign_to_user(..., description=title or description)`; when
`assigned_to` changes, the previous user's ToDo is cancelled and the new user assigned; **when it
is cleared, the previous user's ToDo is cancelled** (`:1203-1242`; UPSTREAM_BUGS 58). FINDINGS
15's "Fixed" paragraph says clearing leaves the assignment: the code is what `backend/` does,
and parity follows the code. An assignment notification for a task lands on the task's own lead
or deal (FINDINGS 18; ASSIGNMENTS built this). **No permission hook** (`permissions/__init__.py`
registers none): every signed-in user reads, writes, creates and deletes. List view
(`:1168-1192`) and kanban (`column_field: status`, `title_field: title`, `kanban_fields:
'["description", "priority", "creation"]'`, `:1194-1201`), verbatim in the build.

### 3.3 FCRM Note (`core_sales.py:1245-1283`)

`Hash`; `title` required (`SEARCH_FIELD`), `content`, `reference_doctype` (default `CRM Lead`),
`reference_docname`. No validation, **no version history** (no `TRACKED_FIELDS`). No permission
hook. List view: no columns (the list engine falls back to Name and Last Modified), rows `name,
title, content, reference_doctype, reference_docname, owner, modified`. Deleting a note sets
`CRMCallLog.note` to null.

### 3.4 CRM Call Log (`models/telephony.py:84-258`)

Named by `id`; `before_insert` fills a blank `id` with 12 hex characters and keeps a supplied
one (a provider's call id), and sets `telephony_medium` to `Manual` when blank (`:177-193`;
`test_crm_behaviour.py:212-233`). `status` (nine call statuses) and `type` (Incoming,
Outgoing) required; `from`, `to` required; `medium`, `telephony_medium`, `start_time`,
`end_time`, `duration`, `recording_url`, `note` (FK FCRM Note, SET_NULL), `receiver`, `caller` (FK
User, SET_NULL), `reference_doctype` (default `CRM Lead`), `reference_docname`, and `links`
(Dynamic Link rows). No permission hook (reviewed-open, PORT_MAP). List view (`:140-175`) with
`parse_list_data`: each row through `parse_call_log` (`:201-258`: `show_recording`, `_duration`,
`activity_type`, `_caller` and `_receiver` as `{label, image}`, a contact found by number or
"Unknown").

### 3.5 Comment, Communication, File: the rule that defers to the parent

`permissions/attachments.py`, registered with `reference_fields` (`__init__.py:254-279`):

- **List rule** (`:93-117`): Administrator sees all; anyone else loses the rows whose parent
  doctype has a row rule and whose parent the caller cannot list. A row with no parent, or whose
  parent has no rule, stays.
- **Object rule** (`:120-151`): Administrator yes; no parent yes; a parent that is itself a
  Comment, Communication, File or WhatsApp Message, or an unregistered doctype: yes (one hop, not
  transitive); a parent that does not exist: no. Otherwise `write`, `create` and `delete` need
  **write** on the parent, everything else **read**.
- **File adds** (`:193-223`): a public file is readable by anyone; **the owner passes for every
  operation**; a file attached to nothing is the owner's alone, for every operation but create
  (FINDINGS 22). List rule: public, or the caller's own, or attached to a parent the caller may
  list.
- **Destination re-check** on update (`frappe_core/views.py:110-147`): moving a row onto a parent
  the caller cannot write is 403 "Not permitted to move <DocType> there".

**Comment** (`frappe_platform/models.py:941-966`): `comment_type` (default `Comment`),
`comment_email`, `comment_by`, `subject`, `content`, `reference_doctype`, `reference_name`,
`published`. Saving a `Comment`-type row on a Lead or Deal queues `update_modified_background`
when `update_timestamp_on_new_communication` is on (`async_signals.py:41-54`, `:110-120`); every
save of type Comment, Like, Assignment or Attachment publishes `docinfo_update` (`:60-107`).
**Mention notifications come only from `add_comment`**, not from a Comment created any other way.

**Communication** (`models.py:881-938`): the email row; `communication_date` doubles as the
"sent" stamp, `message_id` is stored without angle brackets, `in_reply_to` holds the name of the
Communication answered. Every save on a Lead or Deal parent bumps `modified` inline and sets
`communication_status` to Open or Replied per the two FCRM Settings switches, only when it is the
parent's latest Communication (`async_signals.py:123-205`). The Communication row is kept, its
reference cleared, when the parent is deleted.

**File** (`models.py:1015-1378`): `file_name`, `file_url`, `is_private`, `attached_to_doctype`,
`attached_to_name`, `attached_to_field`, `folder`, `file_size`, `content_hash`.

- **Insert** (`_before_insert`, `:1100-1116`): a doctype with no name has the doctype and field
  cleared; the URL is unquoted; the folder is `Home/Attachments` when attached, else `Home`;
  `is_private` follows a `/private` URL; the file name is set and a remote URL localised;
  otherwise the bytes are hashed, deduplicated by `content_hash` and written under
  `MEDIA_ROOT/files` or `MEDIA_ROOT/private/files` with a collision-free name (`:1186-1225`);
  then `_validate_duplicate_entry` (`:1235-1254`).
- **Messages, verbatim:** "The fieldname you've specified in Attached To Field is invalid"
  (`:1121-1123`); "Fields \`file_name\` or \`file_url\` must be set for File" as `MandatoryError`
  (`:1131-1132`); "The File URL you've entered is incorrect", title "Invalid File URL"
  (`:1144-1149`); "URL must start with http:// or https://", title "Invalid URL" (`:1151-1156`);
  "File size exceeded the maximum allowed size of {n} MB" (`:1178-1184`); "There is some problem
  with the file url: {url}" (`:1220-1225`); "Cannot find file {source} on disk" (`:1276-1277`).
- **A privacy change on update** moves or copies the bytes between the public and private
  folders and repoints the parent's Attach field to the new URL (`:1256-1319`).
- **Delete:** the bytes are removed only when no other row shares hash and URL (`pre_delete`,
  `:1321-1331`, `:1371-1378`, queryset deletes included). A direct delete writes an "Attachment
  Removed" Comment on the parent (`:1091-1098`); a queryset delete does not.
- **After insert**, an `Attachment` Comment on the parent (`<a href='{url}' target='_blank'>{name}</a>`,
  a lock icon when private), written only when the parent exists (`:1335-1368`).
- **Not ported, deliberately:** upstream's on-disk validation (`validate_file_on_disk`,
  `:1038-1044`); v2 follows `backend/`.

### 3.6 Tag, Email Template, Assignment Rule

- **Tag** (`models.py:1381-1387`): named by the tag text, no other field. Everyone reads, writes
  and creates; delete is Administrator or System Manager (`permissions/metadata_docs.py:166-180`).
  The `add_tag` / `remove_tag` helpers exist (`doc_caches.py:94-145`) but no route calls them; v2 keeps them, with `get_tags` and `remove_all_tags`, in `activities/tags.py` (act-11), where the ported cases call them.
- **Email Template** (`models.py:969-1012`): `enabled`, `use_html`, `subject`, `response`,
  `response_html`, `reference_doctype`; list view `:991-1012`. No validation (upstream's
  `validate_template` and required `subject` are not in `backend/`). Everyone reads; create, write
  and delete are Administrator or System Manager (`permissions/platform_docs.py:189-212`).
- **Assignment Rule**: the model in V2 matches `backend/` field for field and message for message
  (ASSIGNMENTS). Administrator or System Manager for every operation, reads included
  (`permissions/assignment_rule.py:15-23`; UPSTREAM_BUGS 53: a Sales Manager is refused).

### 3.7 The method paths

Inputs, checks in order, and answers, as `backend/` has them (the PORT_MAP **Old source** column
names each function). Status codes: `throw` / ValidationError 417, PermissionError 403,
DoesNotExist 404.

| Old path | Checks, in order | Answer |
|---|---|---|
| `get_activities` (`api/activities.py:370-469`) | the name as a Deal, else as a Lead, else 404 "Document not found"; read, else 403 "Not permitted" | `[activities, calls, notes, tasks, attachments]`; a deal inherits its lead's five lists first, silently none when the lead is missing or unreadable (`:425-433`). Entries, grouping and fields: `:38-457` |
| `add_comment` (`api/comment.py:117-170`) | unknown doctype 404 "DocType {dt} not found"; missing 404 "{dt} {name} not found"; **write** on the parent, else 403 "No permission for {dt} {name}" | the Comment's data; each named File copied onto the Comment (the source File's own rule is not checked); a Mention notification per mentioned user other than the author |
| `delete_attachment` (`api/misc.py:126-146`) | POST (the registered DELETE never reached the function: the old dispatcher has no delete handler); unknown doctype **417** "DocType {dt} not found"; missing **or** not writable 403 "You don't have permission to delete this attachment" | `null`; File rows at that URL on that record deleted by queryset (no "Attachment Removed" comment) |
| `get_file_uploader_defaults` (`misc.py:152-172`) | `doctype` required, unused | a constant dict |
| `upload_file` (`api/upload.py:59-189`) | `library_file_name` missing or unreadable 403 "Not permitted"; `check_write_permission` (`:59-77`): no doctype, no check (a file attached to nothing); unknown doctype 404; **write** on the record when `docname` names a saved one, else **write on a candidate instance** of the doctype (a name not saved yet, such as `new-crm-lead-1`); refused 403 "Not permitted to write {dt}"; a non-System User outside the allowed types 417; `method` 417 | the File's data; `null` until the last chunk of a chunked upload |
| `/files/<path>`, `/private/files/<path>` (`frappe_core/file_views.py`, `config/urls.py:226-227`) | GET only; private: bearer header, **a stale or invalid header falls back to the `access_token` cookie**, then 403 text "You don't have permission to access this file" unless one File row at that URL is readable (`frappe_platform/files.py:161-175`); the query input **`fid`** narrows that to the one File row named (`file_views.py:91-100`); readable but missing bytes 404 | the bytes |
| `toggle_like` (`api/client.py:626-649`) | POST; read on the record (404/403 as `add_comment`) | the new `_liked_by` list |
| `assign_to.add` (`client.py:520-540`) | POST; write on the record | the record's assignees after the change |
| `assign_to.add_multiple` (`:543-583`) | POST; `name` is a JSON list; one transaction; write on each | `null` |
| `assign_to.remove_multiple` (`:586-623`) | POST; `names` a JSON list; one transaction; write on each; cancels every displayed assignee (no upstream `limit=5`, PARITY_EXCEPTIONS' candidate) | `null` |
| `get_assigned_users` (`api/doc.py:237-268`) | read (404/404/403) | assignee names, or `[default_assigned_to]` when none |
| `remove_assignments` (`doc.py:271-302`) | empty `assignees` answers `null` before any check; unknown doctype 404; missing **417**; write, else 403; **`ignore_permissions` accepted and ignored** | `null`; each ToDo cancelled (Closed ones too); `assignees` absent, `null` (PE-64) |
| `get_assignment_rules_list` (`api/assignment_rule.py:16-29`) | none (UPSTREAM_BUGS 55, copied) | `{name, description, disabled, priority, users_exists}` per rule on CRM Lead or CRM Deal |
| `duplicate_assignment_rule` (`:32-66`) | missing 404 "Assignment Rule {name} not found"; create, else 403 "Not permitted to create Assignment Rule" | the copy's data; `last_user`, `current_index` copied; `new_name` absent, the create route's 417 (PE-64) |
| `bulk_apply` (`assignment_rules.py:472-483`) | more than 5 names: queued per name, no check at request time; 5 or fewer: inline per name, no transaction: unknown doctype 404, missing 404, **read** else 403 | `null`; `docnames` absent, `null` (PE-64) |
| `email.make` (`api/communication.py:76-193`, `crm_app/communication.py`) | POST; **read** (not write) on the reference when one is named; addresses 417; the row is saved **before** the account check; no outgoing account 417 `OutgoingEmailError`; `now`: an inline transport error 417 "Could not send the email: {exc}" | `{"name", "emails_not_sent_to": ""}`; Celery send unless `now`; claim on `communication_date` under `select_for_update`; copy to the session user; `Message-ID`, `In-Reply-To`; a subject's line breaks joined (KNOWN_ISSUES §7, fixed) |
| `get_email_template` (`api/email_template.py:73-103`) | missing 404; read, else 403 | `{subject, message}` rendered in a Jinja2 sandbox; `.__` 417 "Illegal template"; a template error 417 `<pre>{template}</pre>` |
| `get_call_log` (`api/call_log.py:28-79`) | read on the call (404/404/403) | the call's data plus `recording_url_path`, `parse_call_log` keys, `_lead`/`_deal`, `_notes`, `_tasks`. `recording_url_path` is the string `/api/method/crm.integrations.api.get_recording_url?call_log_name=<name>` (`:41-46`), a path `backend/` does not serve (`integrations/api.py:7`; no `recording.py`): v2 answers the same string, unchanged, so no PE; INTEGRATIONS decided the recording route and changed the value with it: `/private/files/call-recordings/<name>/` (PE-82) |
| `create_lead_from_call_log` (`call_log.py:82-141`) | POST; no usable name 417 "A valid call log is required."; **missing 404 before the write check**; write else 403 "You are not permitted to update this call log."; details not a dict 417; standard fields dropped; lead create check 403 "You are not permitted to create leads." | the new lead's name; one Dynamic Link row on the call |
| `add_note_to_call_log` / `add_task_to_call_log` (`integrations/api.py:100-174`) | call missing 404; write on the call, else 403 "Not permitted" | `{name, title, content}` / `{name, title, description, status, priority}`; an existing note has only `content` updated, by `update()` |
| `get_contact_by_phone_number`, `get_contact_lead_or_deal_from_number` (`integrations/phone.py:102-214`) | none | the match by number (`phonenumbers`, region `IN`), in this order (`:130-181`): a contact that is a deal's primary contact, then an unconverted lead, then a plain contact, each the newest first; `[name, doctype]` or `[null, null]` |

## 4. Must not be lost

- **Comment, Communication and File follow their parent**, through every door, with the
  destination re-check on update; a private file attached to nothing is its owner's alone; a
  file's owner may always act on it. Before this rule they leaked content from records the
  caller could not see (KNOWN_ISSUES §3). The timeline (`get_activities`) reads comments,
  communications and attachments of a record the caller may read, unfiltered, as `backend/`.
- **ToDo has no route.** Upstream ships an escalation through it (bug 16).
- **`remove_assignments` accepts `ignore_permissions` and ignores it.**
- **The caches are written with `update()`**, never bumping `modified`.
- **A task's `assigned_to` is a real assignment**: set assigns, change re-assigns, clear cancels.
- **Deleting a record deletes its Comments and Files, clears its Communications, keeps its
  notifications**; a Task, Note or Call Log naming it blocks the delete.
- **`email.make`**: Celery send, `now` inline, the claim under a lock, the copy to the session
  user, threading, the line-break fix, the row saved before the account check, and the outgoing
  account in the old order: the Email Account steps before the settings account
  (`crm_app/communication.py:400-472`; `V2:core/mail.py` has the lookup).
- **Email templates render in the sandbox** (`V2:core/templates.py`, ASSIGNMENTS).
- **Assignment rules:** `last_user` and `current_index` read-only; `bulk_apply` through the same
  engine a save uses; a rule's ToDo records it.
- **`upload_file`**: attaching needs write on the record, or write on a candidate instance when
  the name is not saved yet; a file attached to nothing needs no record check; copying a library
  file needs read on it.
- **The private-file route falls back from a stale bearer header to the cookie**, and keeps
  `fid` as a query input.
- **Task, Note and Call Log never follow their parent.** Upstream's role tables give the three
  CRM roles full use of them, and upstream hooks rows only for Lead, Deal and CRM Notification
  (`crm/hooks.py:135-145`; `crm_task.json:99-134`, `fcrm_note.json:58-93`,
  `crm_call_log.json:168-203`); `backend/` registers no rule. So a caller who may use them reads
  and writes a task, note or call whatever lead or deal it names, a hidden one included. With
  PE-55 that caller needs a CRM role; the parent is still never asked. Tested with a hidden lead
  and a hidden deal.
- **Call logs resolve by phone number with no provider configured.**
  `create_lead_from_call_log` answers 404 for a missing call before checking write, and drops
  standard fields from the lead details.
- **Messages verbatim**, each from the line cited in §3.

## 5. Design

- `activities/models.py` gains Task, Note, Call Log, Comment, Communication, File, Tag, Email
  Template; `activities/permissions.py` the deferring row rule (list rule, object rule,
  `reference_fields`), the File additions, and Tag's, Email Template's and Assignment Rule's
  static rules; `activities/timeline.py`, `activities/comments.py` and `activities/likes.py` the
  timeline, comments and likes; the assignment routes are mixins over ASSIGNMENTS' `activities/assignment.py` (act-10), `activities/assignment_rules.py` the rules' summary and duplicate, `activities/engine.py` `bulk_apply`; `activities/call_logs.py` the call-log calls; `activities/mail.py` the send path (on `core/mail.py`), `activities/email_templates.py` the template render; `activities/tags.py` the tag helpers (no route calls them, §3.6); `activities/files.py` the store
  and the upload, `activities/file_views.py` and `file_urls.py` the serving; `activities/signals.py` the comment and communication receivers and attach-on-save, `activities/attachments.py` its work and `delete_attachment`'s.
- **`core/children.py`**'s cleanup table gains Comment (delete), File (delete) and Communication
  (clear) (FOUNDATION §7, ACCOUNTS §10).
- **The per-record actions are mixins in `core/mixins/`** a resource opts in to (S24: no route
  takes a doctype as data), as SHARED_ACTIONS did for bulk delete. Each gets the resource's own
  rules. **Who opts in** (A-155, Codex SC-ACT answer 2):

  | Action | Resources |
  |---|---|
  | `upload/`, `delete-attachment/`, `assigned-users/` | every served document resource but the two settings records, `files/` included (the old paths took any registered doctype) |
  | `toggle-like/` | leads, deals, contacts, organizations, tasks, call logs (the list screens with a like) |
  | `activities/`, `comments/`, `send-email/`, `assign/`, `remove-assignments/`, `bulk-assign/`, `bulk-unassign/`, `apply-assignment-rules/` | leads, deals |

  The old per-record paths took any doctype as data; v2 serves them on the resources listed,
  as S24 has it, and each PORT_MAP row says so (A-157). Each opted-in resource's PORT_MAP row
  lists its new routes. Opting a resource of an earlier
  unit in adds its rows to that resource's protection tests.
- **PE-55** (DECISIONS 91, decided on the owner's behalf, flagged; A-155): **a CRM role first** on
  Task, Note, Call Log, Tag, Email Template, the two phone lookups and the assignment-rules
  summary, each old rule unchanged behind it. Refused by v2 and let in before: for Task, Note,
  Call Log, the phone lookups and the summary, any signed-in user without a CRM role
  (`backend/`; upstream's role tables already limit Task, Note and Call Log to the CRM roles);
  for Tag, upstream's `All` (read, write, create) and `backend/`'s any signed-in user; for Email
  Template, upstream's Desk User (read) and `backend/`'s any signed-in user. **Not on Comment,
  Communication or File**: they keep the old rule (they follow their parent, whose Lead or Deal
  rule already asks for the role; a file attached to nothing stays its owner's). The checks come
  from `core/roles.py` (`rebuild/crm-role-rule`, under this stack).
- **Routes** (PORT_MAP's New route column, written with this spec; decided in §8):

  | Old path | New route |
  |---|---|
  | `get_activities` | `GET /api/v1/leads/<name>/activities/`, `GET /api/v1/deals/<name>/activities/` |
  | `add_comment` | `POST /api/v1/<res>/<name>/comments/` (`content`, `attachments` in the body) |
  | `delete_attachment` | `POST /api/v1/<res>/<name>/delete-attachment/` (`file_url` in the body) |
  | `get_file_uploader_defaults` | `GET /api/v1/files/uploader-defaults/` (`doctype` kept as an accepted, unused query input) |
  | `upload_file` | `POST /api/v1/<res>/upload/` (the resource from the URL; `docname` stays in the form: a saved name, a name not saved yet, or absent) and `POST /api/v1/files/upload/` for a file attached to nothing; every other multipart input unchanged |
  | `/files/<path>`, `/private/files/<path>` | unchanged, outside `/api/v1/` (stored in `file_url` and in note and comment HTML); `fid` an unchanged query input |
  | `toggle_like` | `POST /api/v1/<res>/<name>/toggle-like/` |
  | `assign_to.add` | `POST /api/v1/<res>/<name>/assign/` |
  | `assign_to.add_multiple` | `POST /api/v1/<res>/bulk-assign/` (`name` list, `assign_to`, `description` in the body) |
  | `assign_to.remove_multiple` | `POST /api/v1/<res>/bulk-unassign/` (`names` in the body) |
  | `get_assigned_users` | `GET /api/v1/<res>/<name>/assigned-users/` |
  | `remove_assignments` | `POST /api/v1/<res>/<name>/remove-assignments/` |
  | `bulk_apply` | `POST /api/v1/<res>/apply-assignment-rules/` (`docnames` in the body) |
  | `get_assignment_rules_list` | `GET /api/v1/assignment-rules/summary/` |
  | `duplicate_assignment_rule` | `POST /api/v1/assignment-rules/<docname>/duplicate/` (`new_name` in the body) |
  | `email.make` | `POST /api/v1/<res>/<name>/send-email/`, and `POST /api/v1/communications/send-email/` for a send naming no record (`test_email_make.py:567-579`; a CRM role first, PE-63); a `doctype` or `name` in the body ignored; every other input unchanged |
  | `get_email_template` | `GET` and `POST /api/v1/email-templates/<template_name>/render/` (`doc`) |
  | `get_call_log` | `GET /api/v1/call-logs/<name>/details/` |
  | `create_lead_from_call_log` | `POST /api/v1/call-logs/<name>/create-lead/` (`lead_details`) |
  | `add_note_to_call_log` | `POST /api/v1/call-logs/<call_sid>/add-note/` (`note`) |
  | `add_task_to_call_log` | `POST /api/v1/call-logs/<call_sid>/add-task/` (`task`) |
  | `get_contact_by_phone_number` | `GET /api/v1/telephony/contact-by-number/` (`phone_number`) |
  | `get_contact_lead_or_deal_from_number` | `GET /api/v1/telephony/record-by-number/` (`number`) |

  The resource routes: `tasks/`, `notes/`, `call-logs/`, `comments/`, `communications/`,
  `files/`, `tags/`, `email-templates/`, `assignment-rules/`. A write that the old path also took
  over GET (`duplicate_assignment_rule`, `remove_assignments`, `bulk_apply`, the call-log adds)
  is POST only: 405 for GET (API_CONTRACT §5, owner, 12 Nov 2026).

## 6. Tests to port (S14)

Function counts (`def test_`; a parametrised test counts once). "Ported" is by name in
`V2:tests/`. About 275 old functions are this unit's: 248 in this table and about 27 in the
carried lists of §9-§13; none is ported except where the "Elsewhere" column says.

| File | Functions | ACTIVITIES | Elsewhere / already ported | Milestone |
|---|---|---|---|---|
| `test_crm_models.py` | 16 | `:260` (Task's integer key) | — | act-1 |
| `test_task_assignment.py` | 9 | all (`:88` is the bulk-update block); all nine ported in act-1 (`V2:tests/test_task_assignment.py`), none calls an assignment route | — | act-1 |
| `test_bulk_edit_fields.py` | 5 | `:26`, `:33`, `:40`, `:51` (CRM Task) | `:61` ported | act-1 |
| `test_export_query.py` | 10 | `:55`, `:68`, `:84`, `:91`, `:100`, `:122`, `:135` (CRM Task) | `:106`, `:127` ported | act-1 |
| `test_kanban_defaults.py` | 3 | the Task part of `:23`; `:36` | Lead and Deal parts ported; `:53` not ported (dropped with the old migration, `CONFIGURATION.md:824-825`) | act-1 |
| `test_name_lookup.py` | 5 | `:35`, `:43` (CRM Task) | `:23` ported | act-1 |
| `test_list_definitions.py` | 6 | all | — | act-1, act-2, act-3 |
| `test_crm_behaviour.py` | 45 | Task `:493`; Call Log `:212`, `:225`, `:233` | the rest SALES, CONTACTS, SLA | act-1, act-3 |
| `test_call_log_endpoints.py` | 10 | all (`:42-173`) | — | act-3 |
| `test_lead_call_tab.py` | 2 | both | — | act-3 |
| `test_telephony_shared.py` | 24 | 20: parse and compare `:64-80`, `get_contact` `:96-212`, links `:298-340` | `record_call` `:221-272` (4): INTEGRATIONS (A-155) | act-3 |
| `test_form_load.py` | — | `:224-238` (Call Log metadata) | the rest ported | act-3, act-5 |
| `test_integration_isolation.py` | — | `:106-120` (a manual call log with the providers off) | the rest INTEGRATIONS | act-3 |
| `test_attachment_access.py` | 16 | all (`:69-263`) | — | act-4, act-5, act-6 (by doctype) |
| `test_doc_caches.py` | 19 | 16: `_comments` `:51-135`, tags `:162-222` | `:235-295` ported (SALES) | act-4, act-11 |
| `test_kanban_counts.py` | 5 | `:69-110` (the counts) | the property is ported | act-5 |
| `test_phase5_async.py` | 41 | `:251`, `:271`, `:290`, `:308`, `:323` (comments bump `modified`), `:344` (a communication does) | — | act-4, act-5 |
| `test_phase6_realtime.py` | 31 | `:411` (comment payload), `:452` (like) | `:531` ported | act-4, act-8 |
| `test_platform_models.py` | 37 | `:335` (Comment), `:328` (Communication), `:319` (File), `:268`, `:275` (Email Template) | — | act-4, act-5, act-6, act-9 |
| `test_permissions.py` | 54 | the registered-rule set `:757-870` gains this unit's doctypes | the 39 SALES functions and the set ported (SALES) | act-4; act-11 (the Tag part) |
| `test_communication_status.py` | 7 | all (`:76-150`; `:132` through `email.make`) | — | act-5, act-9 (`:132`) |
| `test_upload_file.py` | 29 | all (`:47-365`) | — | act-6 |
| `test_attach_on_save.py` | 8 | all (`:42-154`) | — | act-7 |
| `test_phase3_endpoints.py` | 73 | 16: `:556-783` without `:685` (act-8: `:556`, `:569`, `:576`, `:582`, `:601`; act-7: `:701`; act-10: `:619`, `:634`, `:669`, `:728`, `:742`, `:762`, `:1362`); `:905`; `:1334`, `:1348` (`toggle_like`, counted by SALES §6 in its range); `:1362` | `:685` is SHARED_ACTIONS'; `:892`, `:897` CONTACTS' (Dynamic Link) | act-3, act-8, act-10 |
| `test_versions.py` | 13 | `:188`, `:203` (a change reaches the timeline; the `added` variant) | the rest FOUNDATION, CONTACTS, SALES | act-8 |
| `test_version_retention.py` | — | `:79` (the timeline after retention; `:65` ported with FOUNDATION, `core/tests/test_version_retention.py`) | the rest FOUNDATION | act-8 |
| `test_unrouted_doctypes.py` | 8 | `:61` (the timeline gets field changes), `:148` (an assignee reads the record; it calls no assignment route, ported by name in `test_document_assignments.py`) | SALES §6 also names them; not ported by name | act-8, act-10 |
| `test_email_make.py` | 25 | all (`:106-600`) | — | act-9 |
| `test_email_template.py`, `test_email_template_rule.py` | 9, 3 | all | — | act-9 |
| `test_mail_config_account.py` | 14 | `:233`, `:250`, `:262`, `:282` | `:314-341` ported (ACCOUNTS) | act-9 |
| `test_assignment.py` | 18 | — | all 18 ported (ASSIGNMENTS) | — |
| `test_assignment_notifications.py` | 6 | 4, 6 (`:68`, `:98`), ported in act-1 (`V2:tests/test_task_notifications.py`) | 1, 2, 3, 5 ported (SALES) | act-1 |
| `test_assignment_engine.py` | 11 | `:244`, `:267` (`bulk_apply`) | the rest ported (ASSIGNMENTS) | act-10 |
| `test_bulk_actions.py` | 13 | `:83`, `:113`, `:126`, `:157` (`add_multiple`), `:172`, `:210` (`remove_multiple`) | `:233-317` ported (SALES) | act-10 |
| `test_assignment_rule_doctype.py` | 6 | the route halves of `:73`, `:123`, `:175`, `:184`, `:200` (`:60` has none) | model halves of `:60`, `:175`, `:200` ported (ASSIGNMENTS, `V2:tests/test_assignment_rule_model.py`) | act-10 |
| `test_assignment_rule_endpoints.py` | 3 | all | — | act-10 |
| `test_route_surface.py` | 8 | `:139` (Assignment Rule is a ruled route) | — | act-10 |
| `test_route_surface_review.py` | 7 | `:129`, `:155`, `:166` (Tag) | — | act-11 |
| §9-§13 carried files | — | as listed there, each with the milestone of its resource | — | as listed |

**Guards and neighbours that change when this unit routes its doctypes** (LESSONS 9: every test
file naming a doctype the milestone adds or routes is a neighbour): `V2:core/withheld.py` and
`tests/guards/test_resource_access.py:188-190` (Assignment Rule leaves the withheld set) and
`:149-173` (every new model must be served); `tests/test_linked_documents_unrouted.py` (a new
unrouted subject); `tests/test_http_suite_builder.py:670-678`, `:862-866` (they pin ACTIVITIES
markers); `tests/test_assignment_rule_model.py:3-8`; `tests/guards/test_route_map.py`,
`test_link_scan_rules.py`, `test_dynamic_link_declarations.py`; `tests/test_kanban_counts.py`,
`test_contact_rules.py`, `test_lead_assignment.py`, `test_todo_notifications.py`,
`test_assignment_engine.py`, `test_field_helpers.py`, `test_fields_layout_calls.py`,
`test_export_fields.py`, `test_list_views.py`, `test_lead_shared_actions.py`,
`test_deal_shared_actions.py` (each names a case "waiting for ACTIVITIES").

### The protection matrix

**Callers for every route that follows a Lead or Deal** (A-155, Codex SC-ACT F3; the SALES
matrix, `SALES.md` §6): (a) no CRM role; (b) the record's owner, a Sales User; (c) a Sales User
with an Open assignment on it; (d) the same with only a Closed one; (e) only a Cancelled one;
(f) a manager in the hierarchy above the owner; (g) a sibling peer; (h) Sales Manager outside
the hierarchy; (i) System Manager; (j) Administrator. (a), (e) and (g) may not read the
parent; the others may read and write it (the Lead and Deal object rule does not split read
from write). **For File** add (k) its owner with no access to the parent and (l) anyone, on a
public file; and a file attached to nothing. **For Task, Note and Call Log** (they never follow
their parent): (a) and a CRM-role caller, each over a task, note or call naming a hidden lead
and a hidden deal. **Asserted**: status, body, and the database after a write; on lists a
visible and a hidden row per caller; on a PATCH that moves a Comment, Communication or File onto
a parent the caller may not write, 403 "Not permitted to move <DocType> there".

| Route | Milestone | Guard test (parametrised over the callers) |
|---|---|---|
| `tasks/`: record routes, `search/`, rename, the shared actions, list view; a hidden parent | act-1 | `test_task_protection.py` |
| `notes/`: the same | act-2 | `test_note_protection.py` |
| `call-logs/` and its four actions, the two `telephony/` lookups | act-3 | `test_call_log_protection.py` |
| `comments/` record routes and the destination move | act-4 | `test_comment_protection.py` |
| `communications/` record routes and the destination move | act-5 | `test_communication_protection.py` |
| `files/` record routes, `<res>/upload/`, `files/upload/`, `/files/`, `/private/files/` (with `fid`) | act-6 | `test_file_protection.py` |
| `<res>/delete-attachment/` | act-7 | `test_delete_attachment.py` (the floor over every resource and the eleven callers on six targets) |
| `activities/`, `comments/` (add), `toggle-like/` | act-8 | `test_timeline_routes.py` |
| `send-email/`, `communications/send-email/`, `email-templates/`, `render/` | act-9 | `test_email_routes.py` |
| `assign/`, `remove-assignments/`, `bulk-assign/`, `bulk-unassign/`, `assigned-users/`, `apply-assignment-rules/`, `assignment-rules/` and its actions | act-10 | `test_assignment_routes.py` |
| `tags/`: record routes, `search/`, rename, `upload/`, `delete-attachment/`, `assigned-users/`; a tagged lead and deal | act-11 | `test_tag_routes.py` |
| realtime `docinfo_update` for comments, communications, attachments, likes | act-4 to act-8 | in the same files |

## 7. Milestones (small: one resource or one behaviour each)

Each carried case of §9-§13 is built in the milestone that owns its resource (the last column
there says which).

| Milestone | Holds | Proof (tests) |
|---|---|---|
| act-0 | this spec, PORT_MAP rows and routes, README, PE-55 | PORT_MAP readers |
| act-1 | **Task**: model, resource (PE-55), assignment on save, list view and kanban, the shared-action opt-ins | §6 act-1 rows; `test_task_protection.py` |
| act-2 | **Note**: model, resource (PE-55), list view, export | §6 act-2 rows; `test_note_protection.py` |
| act-3 | **Call Log**: model, `links`, resource (PE-55), list view with `parse_call_log`, title; `details/`, `create-lead/`, `add-note/`, `add-task/`; the two phone lookups | §6 act-3 rows; `test_call_log_protection.py` |
| act-4 | **Comment**: model, the deferring rule and destination re-check, the cleanup row, `_comments`, the modified bump, realtime; Notification's `comment` FK | §6 act-4 rows; `test_comment_protection.py` |
| act-5 | **Communication**: model, rule, the clearing cleanup row, the communication-status update (SLA's seam), the modified bump; the activity-count provider | §6 act-5 rows; `test_communication_protection.py` |
| act-6 | **File**: model, store, the File rule, `<res>/upload/` and `files/upload/` (the upload mixin), `/files/` and `/private/files/`, `uploader-defaults/` | §6 act-6 rows; `test_file_protection.py` |
| act-7 | **Attach-on-save** (every `ATTACH_FIELDS` model: User, FCRM Settings, Contact, CRM Organization, CRM Lead, CRM Product) and `<res>/delete-attachment/` | `test_attach_on_save.py`; the delete-attachment cases |
| act-8 | **The timeline, comments and likes**: `activities/`, `comments/`, `toggle-like/` | §6 act-8 rows; `test_timeline_routes.py` |
| act-9 | **Email**: `send-email/`, `communications/send-email/`, Email Template (PE-55) and `render/` | §6 act-9 rows; `test_email_routes.py` |
| act-10 | **Assignments and Assignment Rule routes**: the assignment routes, Assignment Rule (withheld lifted), `summary/` (PE-55), `duplicate/`, `apply-assignment-rules/` | §6 act-10 rows; `test_assignment_routes.py` |
| act-11 | **Tag** (PE-55) | §6 act-11 rows; `test_tag_routes.py` |
| act-12 | the `.http` blocks (`06`, `08`, and the blocks of other files waiting for ACTIVITIES), with the generator fixes below | the `.http` runner against v2 (the old-against-new body diff is postponed until every unit is built, L-15) |

## 8. Decided (spec check, `temp` A-155)

| # | Question | Decision |
|---|---|---|
| 1 | A CRM role on the open resources | **PE-55** (DECISIONS 91, flagged): Task, Note, Call Log, Tag, Email Template, the two phone lookups, the rules summary; not Comment, Communication, File (§5) |
| 2 | Who opts in to the per-record actions | §5's table |
| 3 | `upload_file` | `<res>/upload/` plus `files/upload/`; no S24 exception |
| 4 | `email.make` naming no record | `POST /api/v1/communications/send-email/`; a CRM role first (PE-63) |
| 5 | `get_activities` per resource | Lead and Deal routes (S7) |
| 6 | `/files/`, `/private/files/` | unchanged, outside `/api/v1/`; `fid` kept |
| 7 | Tag | the resource only |
| 8 | `record_call` | INTEGRATIONS; the manual call with providers off stays here (`test_integration_isolation.py:106-120`) |
| 9 | The `.http` suite (act-12) | the generator (`scripts/build_http_suite.py`): a `{{variable}}` in a record name left whole (`_url_name`; `06` 6.1, 6.6); every URL input the route map names filled from the old body, `<call_sid>`, `<docname>` and `<template_name>` included, a record sent whole by its `name`, the resource input (`doctype`, `reference_doctype`) out of the body (`06` 4.4-4.8, `08` 6.27, `13` 5.7, 10.14-10.17); `get_assigned_users`, `toggle_like`, `delete_attachment` on the named doctype's own route, query inputs decoded (`03` 4.3, `08` 4.1-4.5, `09` 7.3, 7.5, `13` 10.5-10.8); a built doctype with no route the generic 404 (ToDo: `00` 2.15, `11` 3.2, so 3.4, 3.7); `get_linked_docs_of_document` a GET (`06` 6.1) and the untitled 200|404 deletes cleanup sweeps (`08` 8.6b, 8.12, 8.14); `WAITS_WITH` for the blocks that read an ACTIVITIES block's state (`08` 2.2, 3.1-3.4, 3.7 with 2.1, 3.12 with 2.10; `06` 4.7d with 4.7c; `13` 10.10, 10.11 with 10.9, 10.21 with 10.19), inert while those run, and for `06` 6.3, 6.5, 6.6, which read what the waiting 6.2 and 6.4 do, and 7.3, 7.5 with 6.4; `EXPECT_REWRITES` for `13` 5.6 (still `[]`, now from the code and seed) and 5.7 (404 "Assignment Rule x not found", the status too), `backend/crm_app/api/assignment_rule.py:16-66` |
| 10 | `recording_url_path` | the old string, unchanged: `backend/` serves no `get_recording_url` (`integrations/api.py:7`); INTEGRATIONS int-9 built its route and changed the value to it (PE-82) |
| 11 | ACCOUNTS' "renamed from" Comment on a rename (`ACCOUNTS.md:633-642`) | not written, as `backend/` (no such comment anywhere in `backend/`); a rename carries the reference pairs of Comment, Communication and File like any other (the Dynamic Link declarations, act-4 to act-6), which covers ACCOUNTS' "attachments" row |

## 9. Carried from FOUNDATION

Each item names the milestone that builds it.

- The reference-cleanup rows: Comment (act-4), Communication, cleared (act-5), File (act-6).
- The file route's stale-token case, `test_token_version.py:236` (act-6).
- The CRM-specific delete cases for Task (act-1), Note (act-2), Call Log (act-3), Comment
  (act-4); WhatsApp and Notification cases stay with INTEGRATIONS and NOTIFICATIONS.
- The tag cases `test_route_surface_review.py:129`, `:155`, `:166` (act-11).

## 10. Carried from SHARED_ACTIONS

- Task opts in to bulk delete, bulk update, linked documents, export (act-1); Call Log to bulk
  delete and linked documents, not bulk update (`CallLogsListView.vue:175-183`) (act-3); FCRM
  Note to export with the real labels (act-2, A-12); Assignment Rule (act-10) and Email Template
  (act-9) to rename.
- The Call Log linked-document title through `linked_document_title` (act-3).
- `test_delete_dialog_links.py`: task unlink (act-1), the Call Log cases (act-3).
  `test_delete_link_check.py`: the Call Log `at Row: 1` case (act-3), Comment cleanup with a
  Deal (act-4). `test_rename.py`: the Comment case (act-4). `test_export_query.py`: the Task
  cases (act-1). `test_task_assignment.py:88`, its bulk-update block (act-1).
- FCRM Note keeps `title` (its `SEARCH_FIELD`) readable and filterable, or link search stops
  matching on it (act-2, A-12).

## 11. Carried from ASSIGNMENTS (`ASSIGNMENTS.md:224-231`)

- **Route Assignment Rule and lift its withholding** (`V2:core/withheld.py`), with its static
  `list_rule` / `has_object_rule` and `access`, matching `backend/`'s rule (act-10).
- **The linked-document scan takes only routed doctypes** (`core/mixins/linked.py`
  `_served_rules`). When the routes land, `tests/test_linked_documents_unrouted.py` changes: the
  scan lists a readable rule naming the user; the delete refusal for a linked rule is unchanged
  (`tests/test_assignment_rule_model.py::test_a_user_named_in_a_rule_cannot_be_deleted`) (act-10).
- **`bulk_apply` and `apply_task`** (v2: `activities.engine.bulk_apply`, `activities.apply_assignment_rules`), the queued job taking the caller (S16), as `backend/`'s
  `crm.assignment_rule.apply` runs under the caller (`assignment_rules.py:466-483`) (act-10).

## 12. Carried from ACCOUNTS, NOTIFICATIONS, CONFIGURATION and SLA

- Mail sent from a document uses the outgoing-account lookup in the old order (§4), with
  `test_mail_config_account.py:233`, `:250`, `:262`, `:282` (act-9).
- **The delete cascade on `User`:** v2's cleanup table holds only ToDo and Version until File and
  Comment join it. Prove then that deleting a `User` cleans up the rows that reference it, as
  `backend/` does (`crm_app/apps.py:30-34`) (act-6).
- **NOTIFICATIONS** (`NOTIFICATIONS.md:201-207`): CRM Notification's `comment` becomes the
  Comment foreign key, and `mark_as_read`'s `comment=doc` branch follows it (act-4).
- **CONFIGURATION** (`CONFIGURATION.md:803-825`): the activity-count provider replaces the zero
  provider, keeping its system check, with `test_kanban_counts.py:69-110` and `test_phase4_metadata.py:374` (act-5).
- **SLA** (`SLA.md:227-236`): a Communication on a Lead or Deal runs SLA's communication update
  (act-5).

## 13. Carried from CONTACTS and SALES

- **Dynamic Link** (CONTACTS milestone 2) is the Call Log's `links` (act-3).
- **Attach-on-save** for `Contact.image` and `CRMOrganization.organization_logo`
  (`frappe_platform/files.py:181-279`, wired at `crm_app/apps.py:42-52`; every `ATTACH_FIELDS` model; `test_attach_on_save.py`, all eight) (act-7).
- `test_phase5_async.py:290-304` (act-4); `test_rename.py:70-92` (act-4).
- **From SALES milestone 10** (A-143, Codex R-50): `test_phase4_metadata.py:374-400`, activity
  badge counts on a Lead kanban card (act-5); `test_delete_dialog_links.py:143-226` (act-3) and
  `test_unlink_linked_docs.py:19` (act-1); `test_reference_doctype_search.py:56-82`, FCRM Note
  (act-2); `test_delete_dependants.py:68` (act-6, once Comment, Communication and File exist).
- **From SALES milestone 11**: `test_rename.py:70`, Comment (act-4); `test_delete_dialog_links.py:55`,
  `:65`, `:82`, Comment and Task (act-4); `test_delete_link_check.py:74`, `:82` (Task, Note, Call
  Log parameters: act-3, when all three exist), `:121` (act-3), `:160` (act-4), `:172`, `:190`,
  `:202`, `:212` (act-1); `:97` and `:104` are WhatsApp Message's (INTEGRATIONS);
  `test_contact_rules.py:183`, a comment on a missing document (act-8); `test_phase4_metadata.py:362`,
  the task status kanban (act-1); the Task, Call Log and Note parameters of `:716` (act-1, act-3,
  act-2), and the Task parameter of `:744` (act-1; `:743` parametrises it over Lead, Deal and Task
  only).
