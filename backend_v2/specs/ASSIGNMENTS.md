# ASSIGNMENTS — ToDo, the Assignment Rule model, and the assignment engine

**Status: Ready** (30 Nov 2026). Rewritten from the provisional spec against `backend/`
and upstream v15; the spec check (`temp` A-101, Codex `temp\review\FINDINGS_SC-ASSIGN.md`)
and the spec review (`temp` A-102, `temp\review\FINDINGS_SR-ASSIGN.md`) found it ready with
changes, all applied here. Paths are from the repository root.

Read for it: `backend/crm_app/assignment_rules.py`, `backend/frappe_core/assignment.py`,
`backend/frappe_core/doc_caches.py`, `backend/frappe_platform/models.py:585-879`,
`backend/crm_app/async_signals.py:229-420`, `backend/crm_app/api/email_template.py:1-70`,
`backend/crm_app/conditions.py` against `backend_v2/core/conditions.py`, the four test files'
tests; upstream v15 `assignment_rule.py`, `hooks.py` (`ignore_links_on_delete`), `user.py`
(`on_trash`); the spec check added `assign_to.py`, `todo.py`, `database.py` and the old
`api/client.py`, `core_sales.py`, `conversion.py`, `permissions/assignment_rule.py`,
`api/assignment_rule.py`.

## 1. Scope

| Old | What | New |
|---|---|---|
| ToDo (`frappe_platform.ToDo`, `Hash`) | the assignment record | `activities.ToDo`. ToDo is internal and has no resource route; assignments are created only by the document assignment services and the model and rule hooks, with their documented authorization (§4) |
| Assignment Rule (`Prompt`), Assignment Rule Day, Assignment Rule User (polymorphic children: `assignment_days`; `users` and `weighted_users`, told apart by `parentfield`) | the rule model and its tables | `activities.AssignmentRule` and its two children; withheld until ACTIVITIES routes it |
| `frappe_core/assignment.py` | `assign_to_user`, `cancel_assignment`, `get_assigned_users(for_permission=...)`, `rebuild_assign_cache`, `parse_assign`, the ToDo -> `_assign` signals | `activities/assignment.py` (A-101 Q3: it needs the ToDo model; it reaches any doctype through `core.doctypes.model_for_doctype`, so `core` imports no product code) |
| `crm_app/assignment_rules.py`, without `bulk_apply` and `apply_task` (ACTIVITIES') | the engine | `activities/engine.py` |
| `crm_app/async_signals.py:229-405` | ToDo's side effects | the notification here (through `notifications.services.notify_user`); the Lead/Deal owner sync is SALES' (A-101 Q2), which connects its own handler; `activities` never imports `sales` |
| `crm_app/api/email_template.py:23-70` | `render_template` (Jinja2 sandbox) | `core/templates.py` |

## 2. Depends on

ACCOUNTS (User, roles). NOTIFICATIONS (`notifications.services.notify_user`).
SHARED_ACTIONS: `core/conditions.py` is the old `crm_app/conditions.py` ported whole
(`ConditionError`, `is_empty`, `validate`, `document_values`, `evaluate`, `evaluate_safely`).
Jinja2 3.1.6 is already pinned (`backend_v2/requirements.txt:41-44`).

## 3. What the old backend does

### ToDo (`frappe_platform/models.py:818-879`)

Fields: `status` (Open/Closed/Cancelled, default Open, indexed), `priority`
(High/Medium/Low, default Medium), `date`, `allocated_to` (FK User, CASCADE, null),
`assigned_by` (FK User, SET_NULL), `description`, `reference_type`/`reference_name`
(indexed), `assignment_rule` (a plain name, read-only, `ALLOW_DANGLING_LINK_FIELDS`: Assignment
Rule is in `ignore_links_on_delete`). Index `(reference_type, reference_name, status)`.
Ordering `-modified`.

### `_assign` and the two "active" definitions (`frappe_core/assignment.py`)

- **Display** (`_assign`, `get_assigned_users`): excludes Closed and Cancelled.
- **Permission** (`for_permission=True`): excludes Cancelled only. Its one consumer is the
  Lead/Deal hierarchy rule, which queries ToDo directly
  (`backend/crm_app/permissions/org_hierarchy.py:123-143,173-188`), so a Closed ToDo grants
  access there and nowhere else. No other doctype takes ToDo permission semantics.
- `_assign` is rebuilt from ToDo rows on every ToDo save or delete, for the new and the
  previous reference (a repointed ToDo), with a plain `update()` (no `modified` bump), in
  the ToDo rows' order.
- `assign_to_user(doctype, name, user, *, description, assignment_rule, date)`: skips
  (False) when the user already has an Open ToDo there; otherwise creates one:
  `description` defaults to "Assignment for {doctype} {name}" when falsy, priority Medium,
  `date` today unless given, `assigned_by` the acting user.
- `cancel_assignment(doctype, name, users, status="Cancelled")`: every ToDo of those users
  not already in `status`, saved row by row; answers the count.
- **What the old helpers leave out of upstream's `assign_to.py`** (`version-15:frappe/desk/
  form/assign_to.py:58-144,159-178,181-241`), and this unit does not add for upstream's sake,
  the old backend being the contract: the HTML-aware empty-description check, a caller's
  priority and `assigned_by`, following the document, sharing it (or the configured
  refusal), the duplicate and shared-user messages, upstream's generic assignment
  notification, the assignee-list answer; and in the status helper, its permission check,
  changing one chosen ToDo, clearing an `assigned_to` field, catching a missing ToDo,
  notifying and answering the displayed assignments. CRM Task's `assigned_to` sync is
  ACTIVITIES' model logic (`core_sales.py:1203-1242`), not the generic helper's.

### ToDo side effects (`async_signals.py:255-405`)

- On insert, unless Cancelled: for CRM Lead, CRM Deal and CRM Task (`_ASSIGNABLE`), notify
  the assignee; for Lead and Deal, owner := assignee (SALES).
- On a change to Cancelled, and only then (closing and reopening do neither): notify the
  removal; for Lead and Deal, owner := None (SALES).

### The engine (`assignment_rules.py`)

- **Rule cache** per doctype (enabled rules by `-priority`; due-date rules), invalidated on
  rule save and delete for the current and the previous `document_type`; inert before the
  table exists.
- **Days**: a rule with days runs only on those weekdays (the `assignment_day` test seam).
- **Conditions**: only `assign_condition_json` and `unassign_condition_json`, evaluated as
  data by `core.conditions`; a `ConditionError` logs "Auto assignment failed: %s" at warning
  and counts as false. Saved Python (`assign_condition`, `unassign_condition`) is stored and
  never run by any assignment path (FINDINGS 80).
- **Rule types** (`:216-288`): Round Robin (after `last_user`, wrapping), Load Balancing
  (fewest Open ToDos for that doctype, ties by `idx`), Based on Field (the document's field,
  if it names a real user), Weighted Distribution (`current_index` under
  `select_for_update`, cumulative weights).
- **`do_assignment`**: cancels the document's ToDos, picks the user, renders the
  description in the sandbox, takes the due date from `due_date_based_on`, then sets
  `last_user` by bare update.
- **`apply`** (`:315-389`): v15's unassign -> assign -> close/reopen order, looking at five
  current assignments at most.
- **`update_due_date`**: when a due-date field changes, the rule's Open ToDos follow.
- **The save hook**: every non-child doctype except ToDo, Assignment Rule and Version;
  skipped for raw saves and a non-empty `update_fields`; Lead and Deal set
  `RUNS_ASSIGNMENT_RULES_AFTER_OWNER_SYNC` and call `run_after_save` themselves (SALES).

### Assignment Rule (`frappe_platform/models.py:632-742`)

Fields as v15 `assignment_rule.json` plus the two CRM JSON conditions; `last_user` (FK
PROTECT) and `current_index` read-only; `Prompt` naming; ordering `-modified`. Save refuses:
document type ToDo ("Assignment Rule is not allowed on document type <strong>ToDo</strong>");
repeated days ("The following Assignment Days have been repeated: ..."); invalid or
code-only conditions (`_CODE_ONLY_MESSAGE`); any `close_condition`; no days after the first
save ("Error: Data missing in table: Assignment Days").

## 4. Must not be lost

- **Who may cause an assignment**, door by door:
  - `assign_to.add` and `add_multiple` (ACTIVITIES' routes): a signed-in caller with write
    permission on each document;
  - a normal Lead or Deal save: the owner sync may create the owner's ToDo (SALES);
  - a normal CRM Task save: its `assigned_to` sync may create or cancel its ToDo (ACTIVITIES);
  - a rule on a document's save: whoever may save the document triggers its configured
    rule;
  - `bulk_apply` (ACTIVITIES): a signed-in caller who can read the named document, as the
    old `apply` checks;
  - Lead-to-Deal conversion (SALES): carries the existing assignees through the authorized
    conversion (`conversion.py:253-257`);
  - no ToDo resource route.
- **ToDo's declarations**: `DYNAMIC_LINK_FIELDS = (("reference_type", "reference_name"),)`;
  `assignment_rule` in `READONLY_FIELDS` and `ALLOW_DANGLING_LINK_FIELDS`; the composite
  index kept. **ToDo and Assignment Rule are both** in `core/withheld.py`
  `WITHHELD_DOCUMENT_TYPES` and the guard's exact withheld set; ACTIVITIES later removes
  only Assignment Rule, when it routes it.
- **The two "active" definitions stay separate**; permission code never reads `_assign`.
- **`_assign` is rebuilt with a plain update**, for the old and the new reference.
- **A user's delete**, when no Assignment Rule user or last-user link blocks it
  (`AssignmentRuleUser.user` and `AssignmentRule.last_user` are PROTECT, and upstream
  ignores ToDo links but not those), deletes the ToDos allocated to them and clears
  `assigned_by` on the others, as the old backend (CASCADE, SET_NULL) and upstream
  (`version-15:frappe/core/doctype/user/user.py:484-501`). **`_assign` is rebuilt** for each
  document a deleted ToDo named, as the old backend's cascade fires ToDo's post-delete
  (`assignment.py:87-89,118-126`); upstream's direct `frappe.db.delete` leaves it stale, and
  old-backend parity wins here (A-101 Q1). No PE.
- **The notification contract** (`backend/crm_app/async_signals.py:255-377`, ported byte
  for byte):
  - Only for a ToDo whose `reference_type` is CRM Lead, CRM Deal or CRM Task; none when the
    reference doctype is unknown or the referenced document is missing.
  - The acting user is the one passed in, falling back to the ToDo's `assigned_by`; the
    `owner` shown is that user's `full_name`, or the user's name when it is empty.
  - `message`, verbatim: assigned, `f"{owner} assigned a {todo.reference_type}
    {todo.reference_name} to you"`; removed, `f"Your assignment on {todo.reference_type}
    {todo.reference_name} has been removed by {owner}"`.
  - `notification_text`: `get_notification_text` (`:266-309`) byte for byte, whitespace and
    `<div>`/`<span>` classes included, with its doctype shortening ("CRM " cut and
    lowercased), the lead/deal name choice (`lead_name`; `organization_id` then
    `lead_name` for a deal) and the task title; `""` for any other doctype.
  - The fields: `type` "Assignment"; `notification_type_doctype` / `notification_type_doc`
    the ToDo's reference; `reference_doctype` / `reference_name` the redirect, which for a
    CRM Task is the task's own `reference_doctype` / `reference_docname`
    (`get_redirect_to_doc`, `:312-316`), else the ToDo's reference.
  - Through `notifications.services.notify_user`: never to the actor, never a duplicate of
    the whole value set.
  - Only an insert (not Cancelled) notifies the assignment, and only a change to Cancelled
    notifies the removal; closing and reopening notify nothing.
- **Assignment Rule's protections**: its future resource is System Manager and
  Administrator only (`backend/crm_app/permissions/assignment_rule.py:1-23`), while
  `get_assignment_rules_list` stays open to any signed-in user (`api/assignment_rule.py:
  16-29`); a duplicate goes through the normal create, its permission and validations
  (`:32-58`); the model refusals above; the cache is invalidated for the current and the
  previous `document_type`.
- **A rule's description renders in the Jinja2 sandbox** (user-authored text):
  `core/templates.py` `render_template(template, context)` is the old one exactly
  (`backend/crm_app/api/email_template.py:23-70`): `SandboxedEnvironment(undefined=
  DebugUndefined, autoescape=False)`, built once, with none of Frappe's filters, globals or
  loader added; an empty template answers `""`; a template holding `".__"` is refused
  before compiling; only `jinja2.TemplateError` becomes the Jinja error answer. Its refusals
  propagate: a template error (417, `<pre>{template}</pre>`, title "Jinja Template Error")
  or `.__` (417 "Illegal template") fails the save of the document being assigned
  (`email_template.py:54-70`, `assignment_rules.py:291-306`). Upstream propagates too, since its
  `try` wraps only `safe_eval` (`version-15:.../assignment_rule.py:200-209`) and
  `render_template` in `do_assignment` (`:92`) is outside it; the error body differs
  (upstream adds a traceback, the old backend leaves it out on purpose). Only the
  propagation is shared.
- **Only `ConditionError` is swallowed** around a condition.

## 5. Design

- **The save hook** (A-101 Q4, A-102): connected per model in `ActivitiesConfig.ready()`,
  as `core.children.connect_cascades()` connects its own (`backend_v2/core/apps.py:7-12`,
  `core/children.py:392-410`), for every non-child model with a `DOCTYPE` except ToDo,
  Assignment Rule and Version, **User included**, as the old connector does
  (`backend/crm_app/assignment_rules.py:503-516`). Two receivers per model, as the old:
  - `pre_save`: `_remember_due_values` (old `:392-411`) skips `raw` and a new row, and
    snapshots only the fields that enabled due-date rules for that doctype name, onto the
    instance, for `update_due_date`;
  - `post_save`: skips `raw` and a non-empty `update_fields`, then `run_after_save` (the
    cached rule lookup first, `apply`, then `update_due_date`).
  The actor is the saved row's `modified_by_id`, which `BaseDocument.save` stamps before
  `post_save` (`core/models.py:181-210`). **User keeps no writer stamp in `backend_v2`**, so
  for a User save the actor is none and a ToDo it creates has an empty `assigned_by`,
  where the old backend stamps the saving user: PE-46 (A-102, DECISIONS 80). Only a rule
  whose document type is User meets it, ToDo has no route, and the assignee's
  notification is raised only for Lead, Deal and Task, so no client sees the difference.
  No other user stands in as the assigner, and User is not excluded; the row itself is
  saved by Administrator, so its `owner` and `modified_by` are Administrator (PE-46).
  Lead and Deal opt out of the post-save call with `RUNS_ASSIGNMENT_RULES_AFTER_OWNER_SYNC`
  and call `run_after_save` themselves after their owner sync (SALES); they keep the
  generic `pre_save` snapshot, so their own call still sees the previous due-date values.
- **Timing.** The hook runs synchronously inside `post_save`, not on commit. A serializer
  write is atomic, so a rule that raises (a sandbox refusal) rolls the whole write back;
  a bare `save()` outside a transaction has already written its row when the hook
  raises. A child-table create saves the parent twice (the serializer writes the
  children after the first save), so the hook runs twice, as the old serializer does
  (`backend/frappe_core/serializers.py:159-185`): intended parity.
- **`assigned_by`** (A-101 Q6): the saving user, passed in explicitly. The signal passes
  `modified_by_id`, and `bulk_apply` (ACTIVITIES) its caller.
- **`assignmentruleuser_set` on User** (A-101 Q5; carried from ACCOUNTS): stays empty and
  not writable, as approved PE-9 already has it (`backend_v2/accounts/serializers.py:81-97`).
  The carried item is closed; no new PE.
- **Reference cleanup**: this unit adds ToDo to `_REFERENCE_CLEANUP` and
  `REFERENCE_DOCTYPES` (`core/children.py:323-327`) and corrects AS_BUILT's wording
  (`AS_BUILT.md:49-54`), so a document's delete clears its ToDos from SALES on. Comment,
  File and Communication stay ACTIVITIES'.

### Deferred seams (what this unit leaves for later units)

- **SALES**: Lead/Deal owner sync on a ToDo write (its own handler); calling
  `run_after_save` after that sync (`RUNS_ASSIGNMENT_RULES_AFTER_OWNER_SYNC`); the
  hierarchy rule's direct ToDo query, excluding only Cancelled; notification tests 1, 2,
  3 and 5.
- **ACTIVITIES**: CRM Task's `assigned_to` sync; notification tests 4 and 6;
  `bulk_apply` / `apply_task` (queued for more than five names, the caller passed
  explicitly, a read check per document, answering `None`); the Assignment Rule and
  assignment routes, and the end of Assignment Rule's withholding.
- **This unit leaves**: the public engine functions (`apply`, `run_after_save`,
  `clear_assignment`, `close_assignments`, `reopen_closed_assignment`, `assign_to_user`,
  `cancel_assignment`, `get_assigned_users`), the status constants
  (`INACTIVE_FOR_DISPLAY`, `INACTIVE_FOR_PERMISSION`), and a notification handler that
  resolves the referenced model through `core.doctypes.model_for_doctype`, so it works
  for Lead, Deal and Task once they exist without importing `sales` or the later
  `activities` models.

## 6. Tests to port (S14) and acceptance

| File | Cases | When |
|---|---|---|
| `test_assignment.py` | 18 functions, 24 cases (`test_parse_assign` has seven parameter sets), all now on `tests_support` Widget; the permission cases call `get_assigned_users(..., for_permission=True)` directly | now |
| `test_assignment_engine.py` | 11: 8 now on Widget (conditions mapped to `status`, `notes`, `widget_owner`, `due_date`; the Deal due-date case is generic); the Lead-owner ordering case with SALES; the two `bulk_apply` cases with ACTIVITIES | 8 now |
| `test_assignment_notifications.py` | 6: tests 1, 2, 3 and 5 need Lead, tests 4 and 6 Task and Lead. No support doctype stands in: `_ASSIGNABLE` is Lead, Deal and Task | all later (SALES, ACTIVITIES) |
| `test_doc_caches.py` | 19: none is this unit's (9 need Comment and Lead, 7 are tag cases whose Tag is ACTIVITIES', 3 need Lead's polymorphic children, one also Deal) | none |

Acceptance: those tests with their expected answers unchanged; new tests for the hook's
skip list (ToDo, Assignment Rule, Version, child tables, raw and partial saves), the
condition-error path, the sandbox's two refusals failing the save, the user-delete
paragraph above (ToDos gone, `assigned_by` cleared, `_assign` rebuilt, refused while a rule
names the user); the hook's two receivers (a due-date change follows into the rule's Open
ToDos; one save never gets both the generic call and a model's own `run_after_save`, on a
`tests_support` model setting the flag); the timing (a serializer write rolls back with a
failing rule; a child-table create runs the hook twice); a User rule's ToDo with an empty
`assigned_by` (PE-46); the guards (ToDo and Assignment Rule in the exact withheld set,
ToDo's dynamic-link declaration); ToDo in the reference-cleanup table. No `.http` block
of its own.

## 7. Milestones

1. ToDo, `_assign` upkeep, `assign_to_user`, `cancel_assignment`, the notification seam,
   the reference cleanup (`test_assignment.py`).
2. The Assignment Rule model and its children, with their save validation; `core`
   `render_template`.
3. The engine and the save hook (`test_assignment_engine.py`'s eight).

## 8. Decided (spec check, `temp` A-101)

| # | Question | Decision |
|---|---|---|
| 1 | A user's delete and their ToDos | parity with the old backend; keep the `_assign` rebuild; refused while a rule names the user; no PE |
| 2 | Lead/Deal owner sync | SALES' own handler; `activities` never imports `sales` |
| 3 | `_assign` upkeep | `activities/assignment.py` |
| 4 | The save hook | per-model `post_save` in `ActivitiesConfig.ready()`; actor `modified_by_id` |
| 5 | `assignmentruleuser_set` | PE-9 as built; closed |
| 6 | `assigned_by` when the engine assigns | the saving user, passed explicitly |
| 7 | User in the save hook | connected, as the old hook; no actor for a User save, so an empty `assigned_by`: PE-46 (spec review, A-102, DECISIONS 80) |
| 8 | The due-date snapshot | a `pre_save` receiver on every eligible model, Lead and Deal included (A-102) |
