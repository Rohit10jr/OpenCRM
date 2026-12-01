# ACTIVITIES — comments, email, notes, tasks, call logs, files, tags, likes, assignments

**Status: Provisional** — the scope is right, the details are guesses. **Rewrite against
`backend_v2/docs/AS_BUILT.md` before building.** Paths are from the repository root.

## 1. Scope

App `activities`: everything that hangs off a lead or a deal and appears on its timeline.
The `PORT_MAP.md` rows under **ACTIVITIES**:

- **Doctypes:** Comment, Communication, FCRM Note, CRM Task (integer key), **CRM Call
  Log**, File, Tag, Email Template, and the **routes** of Assignment Rule (its model, its
  child tables Assignment Rule Day and Assignment Rule User, and ToDo — withheld, no
  route — are built by ASSIGNMENTS)
- **Method paths (22):** `upload_file`;
  `frappe.automation.doctype.assignment_rule.assignment_rule.bulk_apply`;
  `crm.api.activities.get_activities`,
  `crm.api.comment.add_comment`, `crm.api.delete_attachment`,
  `crm.api.get_file_uploader_defaults`, `crm.api.doc.get_assigned_users`,
  `crm.api.doc.remove_assignments`, `crm.api.assignment_rule.*` (2),
  `frappe.desk.form.assign_to.add`, `add_multiple`, `remove_multiple`,
  `frappe.desk.like.toggle_like`, `frappe.core.doctype.communication.email.make`,
  `frappe.email.doctype.email_template.email_template.get_email_template`; and the call-log
  calls `get_call_log`, `create_lead_from_call_log`, `crm.integrations.api.add_note_to_call_log`,
  `add_task_to_call_log`, `get_contact_by_phone_number`,
  `get_contact_lead_or_deal_from_number`
- **The list definitions** for Task, Note and Call Log

**Call logs belong here, not with the phone providers:** logging a call by hand works with
no Twilio or Exotel configured, the Call Logs page is core CRM, and calls sit on the
timeline beside notes and tasks. The providers are in INTEGRATIONS.

**Assignment rules' routes live here; their models and engine do not.** ASSIGNMENTS (unit 7,
in this same `activities` app) builds ToDo, the Assignment Rule doctype and its Day/User
rows, `assign_to_user` and the engine, because SALES calls the engine on save and is built
before this unit (A-7, 16 Nov 2026). This unit adds the Assignment Rule routes,
`bulk_apply`, the assign/unassign routes and the rules' route access, on top of them.
The Email Template doctype stays here; its rendering calls `core`'s `render_template`.

## 2. Depends on

SALES (the records activities hang off), NOTIFICATIONS (mentions and assignments create
notifications), SHARED_ACTIONS (the mixins), ASSIGNMENTS (ToDo, Assignment Rule, the
engine).

## 3. Read in `backend/` first

- `frappe_platform/models.py` — Comment, Communication, File, Tag, Email Template, ToDo
- `crm_app/models/core_sales.py` — CRM Task, FCRM Note; `crm_app/models/telephony.py` —
  CRM Call Log
- `crm_app/permissions/attachments.py` — the rule that defers to the parent record
- `frappe_core/assignment.py`, `frappe_core/doc_caches.py`, `crm_app/async_signals.py`
- Assignment rules: `frappe_platform/models.py` (Assignment Rule and its rows),
  `crm_app/permissions/assignment_rule.py`, `crm_app/api/assignment_rule.py`,
  `crm_app/assignment_rules.py` (`bulk_apply`; the engine is ASSIGNMENTS')
- Uploads: `crm_app/api/upload.py`, `frappe_platform/files.py`, `frappe_core/file_views.py`
- `crm_app/api/activities.py`, `api/comment.py`, `api/client.py` (assign and like),
  `api/assignment_rule.py`, `api/misc.py`, `api/communication.py`,
  `crm_app/communication.py`, `api/email_template.py`, `crm_app/tasks.py`
- Call logs: `crm_app/api/call_log.py`, the call-log parts of `crm_app/integrations/api.py`,
  `integrations/call_log.py`, `integrations/phone.py`
- `specs/UNROUTED_DOCTYPES.md` (ToDo), `specs/VERSION_HISTORY.md` (the timeline reads the
  change history), `specs/KNOWN_ISSUES.md` §3 and §7
- `docs/FINDINGS.md` entries 15, 16, 18, 19 and 22
- Tests to read and write again: `test_assignment.py`,
  `test_assignment_notifications.py`, `test_task_assignment.py`, `test_doc_caches.py`,
  `test_email_make.py`, `test_versions.py`, `test_telephony_shared.py`
- **Tests to port** (REBUILD_PLAN S14): `test_attachment_access.py`,
  `test_assignment_rule_doctype.py`, `test_assignment_rule_endpoints.py`,
  `test_call_log_endpoints.py`, `test_email_template.py`, `test_email_template_rule.py`,
  `test_lead_call_tab.py`, `test_upload_file.py`, and this unit's routes in
  `test_phase3_endpoints.py`. The spec check confirms the list.

## 4. Must not be lost

- **Comment, Communication and File read if you can read their record and write if you
  can write it**, through every door, with the destination re-check on update. Before
  this rule they leaked content from records the caller could not see (KNOWN_ISSUES §3,
  which took three mechanisms to close).
- **A private file attached to nothing is readable only by its owner** (finding 22).
- **ToDo has no route.** Upstream ships an escalation through it (bug #16).
- **`remove_assignments` accepts `ignore_permissions` and ignores it** — upstream lets a
  caller skip the check.
- **The `_assign`, `_comments` and `_liked_by` caches are written with a plain update**
  that never bumps `modified`, and nothing access-related ever reads them.
- **A task's `assigned_to` is a real assignment** (finding 15), and **assigning notifies
  the assignee** (finding 18).
- **Deleting a record removes its comments, communications, ToDos and notifications**
  (finding 19).
- **`email.make`** queues the send on Celery, honours `now` to send inside the request,
  claims the row under a lock before sending so it cannot go twice, copies to the session
  user's own address, and threads with `message_id` / `in_reply_to`.
- **An email subject with a line break is a 417 `ValidationError`, not a 500**, on the
  inline send path too (KNOWN_ISSUES §7, fixed in `backend/`).
- **Email templates render in a Jinja2 sandbox** — template text is user-authored.
- **Assignment rules:** the rule's access as `crm_app/permissions/assignment_rule.py`
  decides it; `last_user` and `current_index` are read-only; `bulk_apply` applies the
  rules to the documents named, through the same engine a save uses. A ToDo created by a
  rule records it (`ToDo.assignment_rule`, read-only).
- **`upload_file`** (multipart, from the CRM's uploader and the editor's image button):
  attaching to a record needs **write** permission on that record, and copying an
  existing file needs **read** permission on it (`check_write_permission` and the source
  check in `crm_app/api/upload.py`).
- **Call logs:** a call resolves to its lead, deal or contact by phone number (the
  `phonenumbers` library — it runs with no provider configured).
  **`create_lead_from_call_log` answers 404 for a missing call before checking write
  permission**, and ignores standard fields in the lead details.
- **Task and Note boards are company-wide by design.** CRM Call Log is open to every CRM
  role, reviewed and kept as upstream's role table grants; **Tag and Email Template now
  have a list rule and an object rule** in `backend/` (REBUILD_PLAN S21). Carry each over
  as `PORT_MAP.md` records it.

## 5. Acceptance

- pytest: every test in the port list passing with its expected answers unchanged; new
  tests for each item in section 4 no old test covers; the attachment rule as a matrix
  over readable and unreadable parents, through every door.
- `docs/http/08_activities_comments_notifications.http` and `06_tasks_notes_calls.http` in
  full.
- The body comparison over the same blocks.

## 6. Open questions

None. The line-break 500 was fixed in `backend/`, so parity copies the fix; the one
remaining KNOWN_ISSUES §7 candidate (`remove_multiple`) is in `PARITY_EXCEPTIONS.md`.

## 7. Carried from FOUNDATION

- Add Comment, File, and Communication to the reference-cleanup table in
  `core/children.py` (ToDo is added by ASSIGNMENTS); Communication clears its reference
  rather than deleting the email.
- Port the file route's stale-token case.
- Port the CRM-specific delete cases for Task, Note, Call Log, WhatsApp, Notification,
  and Comment.
- Port the tag cases from `backend/tests/test_route_surface_review.py`.

## 8. Carried from SHARED_ACTIONS

Opt the resources below in to the `core/mixins/` actions (AS_BUILT §2, "Opting a
resource in to a shared action"), write each generated route's row in `PORT_MAP.md`,
and port the real-doctype cases SHARED_ACTIONS left (its §3 table). Their generic
mechanism is tested on `tests_support`; the cases below prove it on real records.

- Task and Call Log opt in to bulk delete and linked documents; Task to bulk update
  (Call Log hides it, `CallLogsListView.vue:175-183`); Assignment Rule and Email
  Template to rename; export once CONFIGURATION supplies field labels.
- The Call Log linked-document title (`Call from <from> to <to>`,
  `backend/crm_app/api/doc.py:463-464`) through `linked_document_title`.
- From `test_delete_dialog_links.py`: task unlink and the Call Log cases (with SALES).
  From `test_delete_link_check.py`: the Call Log child-row `at Row: 1` case and
  Comment cleanup with a Deal. From `test_rename.py`: the Comment case. From
  `test_export_query.py`: the Task cases. From `test_task_assignment.py`: its
  bulk-update block.
- FCRM Note opts in to export only after CONFIGURATION supplies the real field labels (see CONFIGURATION),
  with the route rows and real-doctype export tests (A-12).
- FCRM Note keeps `title` (its `SEARCH_FIELD`) in its readable and filterable
  fields, or link search stops matching on it (A-12).

## 9. Carried from ASSIGNMENTS

- **Route Assignment Rule and lift its temporary withholding** (owner, 17 Nov 2026):
  ASSIGNMENTS lists Assignment Rule in `core/withheld.py` with `ROW_RULES` or an explicit
  link-scan ignore, because its routes are this unit's. When this unit adds the routes,
  remove that entry and the guard's withheld-set member, and give the ViewSet its static
  `list_rule` / `has_object_rule` and `access` declaration (AS_BUILT "Writing a row
  rule"), matching `backend/`'s permission rule for Assignment Rule.
- **The linked-document scan and its unlink and delete actions take only routed doctypes**
  (`core/mixins/linked.py` `_served_rules`, Codex R-42, SALES milestone 3). Until this unit
  routes Assignment Rule, a rule that names a user is left out of that user's linked
  documents (`tests/test_linked_documents_unrouted.py`); the delete refusal for a linked rule
  is unchanged (`tests/test_assignment_rule_model.py::test_a_user_named_in_a_rule_cannot_be_deleted`).
  When the routes land, add a case that the scan lists a readable rule.

## 10. Carried from ACCOUNTS

- Mail sent from a document goes through the outgoing-account lookup in the old order:
  the Email Account steps (CONFIGURATION) before the settings-configured account ACCOUNTS
  built in `core` (`backend/crm_app/communication.py:find_outgoing_account`, `:400-440`).
- `test_token_version.py:236` (the file route) is this unit's, and
  `test_mail_config_account.py:233`, `:250`, `:282` (they need a lead or a Communication).
- **The delete cascade on `User`:** ACCOUNTS connects it, but v2's cleanup table holds only
  `Version` until File, Comment and ToDo join it here. Prove then that deleting a `User`
  cleans up the rows that reference it, as `backend/` does (`crm_app/apps.py:30-34`).

## 11. Carried from CONTACTS

From CONTACTS' spec rewrite (`temp` A-42); `CONTACTS.md` §9.

- **Dynamic Link** is built by CONTACTS (milestone 2, with Address); CRM Call Log's
  `links` uses it (`backend/frappe_platform/models.py:1574-1575`).
- **Attach-on-save** for `Contact.image` and `CRMOrganization.organization_logo`
  (`backend/crm_app/api/files.py:202-272`; `test_attach_on_save.py:44-47`).
- **Tests** `CONTACTS.md` §3 hands on: `test_attach_on_save.py:44-47`,
  `test_phase5_async.py:292-304`, `test_rename.py:70-92` (with SALES).
- **From SALES milestone 10** (`temp` A-143, Codex R-50): the Lead cases that need this unit's
  models, `test_phase4_metadata.py:374-400` (activity badge counts on a Lead kanban card),
  `test_delete_dialog_links.py:143-226` and `test_unlink_linked_docs.py:19` (Call Log, Task),
  `test_reference_doctype_search.py:56-82` (FCRM Note), `test_delete_dependants.py:68`.
- **From SALES milestone 11**: the Deal cases that need this unit's models,
  `test_rename.py:70` (Comment), `test_unlink_linked_docs.py:19` (Task),
  `test_delete_dialog_links.py:55`, `:65`, `:82` (Comment, Task), `test_delete_link_check.py:74`,
  `:82`, `:97`, `:104`, `:121`, `:160`, `:172`, `:190`, `:202`, `:212`, `test_contact_rules.py:183`,
  `test_phase4_metadata.py:362`, and the Task, Call Log and Note parameters of `:716` and `:744`.
