# NOTIFICATIONS — in-app notifications and the realtime WebSocket

**Status: Ready** (30 Nov 2026; spec review `temp` A-97, with its five text changes).
Rewritten against `AS_BUILT.md`, the PORT_MAP rows, `backend/` at `django-rebuild`
`dca8398` and upstream `CRM\crm` at `port-base`; the spec check (`temp` A-95, Codex) decided
the open questions. Paths are from the repository root.

## 1. Scope

App `notifications` (the empty app FOUNDATION made: `notifications/urls.py`,
`notifications/tasks.py`). The `PORT_MAP.md` rows under **NOTIFICATIONS**:

| Old | What | New |
|---|---|---|
| CRM Notification (doctype, `Hash(10)`) | the model, its rule, its generic resource | `notifications.CRMNotification`; resource `/api/v1/notifications/` |
| `crm.api.notifications.get_notifications` | the caller's bell | `GET /api/v1/notifications/inbox/` |
| `crm.api.notifications.mark_as_read` | mark the caller's unread ones read, optionally one thread's | `POST /api/v1/notifications/mark-as-read/` (`doc` stays an input) |
| `ws/realtime?token=<access>` | the WebSocket | `config/routing.py`'s placeholder replaced by the real consumer |
| `crm_app/realtime.py` | the publishing seam (`frappe.publish_realtime`) | `core/realtime.py` (every app publishes through it) |
| `crm_notification.py:notify_user` | create one notification, never to yourself, never twice | `notifications/services.py` `notify_user(...)` |

Not in this unit: the publishers that belong to other units (§7) and the notifications
other units raise (a mention: ACTIVITIES; an assignment: ASSIGNMENTS; WhatsApp:
INTEGRATIONS). They call `notify_user` and `publish`.

## 2. Depends on

ACCOUNTS (users, roles, the versioned JWT authentication class). SHARED_ACTIONS (the
linked-document and delete hooks, bulk delete). FOUNDATION wired Channels
(`config/asgi.py`, `CHANNEL_LAYERS`, in-memory in tests: `config/settings/test.py:35`).

## 3. The old backend, read

| File | What it holds |
|---|---|
| `backend/crm_app/models/metadata.py:38-40,164-222` | the model: `type` (Mention, Task, Assignment, WhatsApp), `from_user` (FK, null), `to_user` (FK, not null, indexed), `read`, `comment` (FK to Comment, null, SET_NULL), `message`, `notification_text`, `reference_doctype`/`reference_name`, `notification_type_doctype`/`notification_type_doc`; ordering `-creation`; `Hash` naming; `save()` publishes `crm_notification` to `to_user` straight after `super().save()` |
| `backend/crm_app/permissions/notification.py`, registered at `backend/crm_app/permissions/__init__.py:43-47` | list rule: unrestricted for Administrator and System Manager, else `to_user = user`; object rule: the same two pass, `create` is refused for everyone else, a blank `to_user` is refused (upstream allows it; unreachable on a saved row), else `to_user == user`. No destination fields are registered for it |
| the generic resource: `backend/config/urls.py:6-8`, `backend/frappe_core/urls.py:23-26`, `backend/frappe_core/views.py:118-147,202-232`, `backend/frappe_core/serializers.py:179-186,244-267` | how notification writes reach the model: the detail route checks the **stored** row, `check_destination` re-checks a moved row only for registered destination fields, and the generated serializer makes every concrete field but the audit ones writable, `to_user` and `message` included |
| `backend/crm_app/api/notifications.py` | `get_notifications` (filters `to_user = caller` explicitly: FINDINGS 61), the `hash` rule, the `deal`/`lead` and `Deal`/`Lead` rewrites; `mark_as_read` (explicit `to_user = caller, read = False`, `doc` matches `comment` or `notification_type_doc`, saved row by row so each publishes) |
| `backend/crm_app/realtime.py` | `publish(event, message=None, user=None)`, `publish_to_doc`, `apublish`, `apublish_to_doc`; group names hashed (`user_<sha256[:32]>`, `doc_<sha256[:32]>`, `crm_broadcast`); a missing message is `{}`; never raises, answers False when dropped; `ENABLE_REALTIME` checked at the transport |
| `backend/crm_app/consumers.py` | token from the query string through the same versioned JWT class as HTTP; close 4001 before accept; joins the user group and the broadcast group; `doc_subscribe` (permission-checked, same refusal text for missing and unreadable), `doc_unsubscribe` (always acked), `ping`/`pong`, unknown events ignored, malformed ones answered `error` |
| `backend/config/routing.py`, `backend/config/asgi.py` | one route `ws/realtime`; with `ENABLE_REALTIME` off the ASGI app is plain HTTP |
| `backend/config/settings/base.py:339-353` | `ENABLE_REALTIME = env.bool(..., default=True)`, `CHANNEL_LAYERS` |
| `backend/crm_app/async_signals.py:319-338` | `notify_user` |
| `backend/crm_app/api/doc.py:467-468,524-547` | the linked-document title (`message`, else the name) and the reference clearing |
| `backend/crm_app/api/client.py:462-495` | `frappe.client.rename_doc`, which renames a CRM Notification as any doctype; upstream marks it `allow_rename: 1` (`crm_notification.json:3`) |

Upstream: `crm/api/notifications.py`, `crm/fcrm/doctype/crm_notification/crm_notification.py`
and `.json` (read at `port-base`); the framework's `version-15:frappe/realtime.py` and
`frappe/desk/reportview.py`. The old backend matches upstream except where §4 says so.

**Tests to port** (S14), with what each needs:

| File | Cases | When |
|---|---|---|
| `test_notification_scope.py` | 4 | now |
| `test_permissions.py:358-530` | 10 notification tests (`test_leads_are_still_creatable` between them is SALES') | now |
| `test_crm_models.py:145-304` | 8 parametrized CRM Notification cases (registration, fields, layout exclusion, routability, naming, Link targets; the child-column case skips) | now, as their v2 equivalents |
| `test_phase3_endpoints.py` | 4: the two registrations (`:191-192`), the signature (`:282`), the client-insert refusal (`:1245-1252`) | now, against the route map and the resource's create |
| `test_rename.py:95` | 1 (the Contact case) | now |
| `test_phase5_async.py:758-772` | 1, `test_publishing_is_never_load_bearing` | now |
| `test_token_version.py:254-270` | 1, the stale-token WebSocket case (ACCOUNTS built the authentication; the socket case is this unit's) | now |
| `test_phase6_realtime.py` | 31: 26 now; five go to the unit that builds what they need (§7): the ERPNext Celery task (`:221`), the comment and like `docinfo_update` (`:411`, `:452`) and the two sync events (`:484`, `:506`). The subscribe cases (`:275-378`) use a CRM Notification where they make a CRM Lead (SALES adds the lead cases back): a Sales User reads every Contact (PE-29), so no CONTACTS record is readable by one user and not another | now, except those five |
| `test_delete_link_check.py:137-157`, `:212-225` | a hidden notification blocks a Deal delete; a task a notification points at is skipped | SALES, ACTIVITIES |
| new | the rename route (PE-24); PE-44 on every update route; PE-45 for each User link | now |
| `test_assignment_notifications.py` | 6 | ASSIGNMENTS (needs ToDo) |

## 4. Must not be lost

- **Who may do what, three rules said apart:**
  - an ordinary signed-in user lists, reads, updates and deletes the notifications
    addressed to them, through the resource;
  - Administrator and System Manager work on every notification through the resource
    (list, record, create, update, delete), as in the old backend and upstream;
  - the bell (`inbox/`) and `mark-as-read/` are the caller's own for everyone,
    Administrator and System Manager included (FINDINGS 61).
- **Nobody else may create a notification for someone else.** The resource's create is
  refused for anyone but Administrator and System Manager (`docs/http/13_bulk_and_misc.http`
  2.4, `08_...http` 3.5: 403). `notify_user` is the server's own door, not a route.
- **An update is checked on the updated document too** (PE-44, decided by the supervisor
  on the owner's behalf, A-95): an ordinary recipient may not change `to_user` to someone
  else. Upstream checks write permission on the updated in-memory document before writing
  (`version-15:frappe/model/document.py:380-405`), so it refuses; the old backend checks
  the stored row only (§3).
- **A user named in a notification cannot be deleted** while it exists, as recipient
  (`to_user`) or as sender (`from_user`) (PE-45, A-96): upstream refuses, both being Link
  fields to User and CRM Notification not in `ignore_links_on_delete`; the old backend
  deletes the notifications with the user (CASCADE). The answer is 417 "You can disable
  this User instead of deleting it." (`core/delete.py:218-221`, User having `enabled`).
- **`notify_user` never notifies the actor** (`owner == assigned_to` is skipped,
  `async_signals.py:323-324`) and **never writes a duplicate**: the duplicate check
  compares the whole value set (from, to, type, message, text, both pairs; `:325-338`).
- **The socket closes with code 4001 before accepting** on a missing, malformed, refresh,
  stale-version or expired token and for a disabled user. An access token already issued
  keeps working after its refresh token is blacklisted, until it expires or the token
  version is bumped (`backend/tests/test_phase6_realtime.py:131-144` asserts it connects;
  its name says otherwise, and the expectation is kept). The route does not exist when
  `ENABLE_REALTIME` is off.
- **`doc_subscribe` is permission-checked** with the doctype resource's list rule and
  object rule (its `DocumentViewSet`, found through the route map), and refuses a missing
  document and an unreadable one with the same text.
- **An event with no payload carries `{}`, never `null`.**
- **Publishing never fails the request that publishes**: no layer, Redis down, a running
  event loop — the event is dropped and logged, `publish` answers False, the save
  succeeds.
- **The event names and payloads on the wire are unchanged** (`API_CONTRACT.md` §10).
- **The bell's answer is the old one exactly**: the twelve keys, `hash`, the `deal`/`lead`
  rewrite, `from_user.full_name` (`None` for a missing sender).

## 5. Design

- **Model** `notifications.CRMNotification(BaseDocument)`, `DOCTYPE = "CRM Notification"`,
  the old fields and choices. `comment` is a nullable plain name column (`CharField`) for
  now, answered as the old field; ACTIVITIES turns it into the Comment FK with a
  migration (A-95 Q1). `to_user` and `from_user` are `on_delete=PROTECT` (PE-45, A-96;
  the old model's CASCADE is not kept). `DYNAMIC_LINK_FIELDS` declares both pairs (the
  guard `tests/guards/test_dynamic_link_declarations.py` requires it).
- **Publishing on save:** `save(user=...)` publishes `crm_notification` to `to_user` **on
  commit** (`transaction.on_commit`; at once outside a transaction): PE-47, the owner's
  decision of 30 Nov 2026 (`temp` DECISIONS 77), as upstream's current code does
  (`after_commit=True`, commit `328f20ef7`). The old backend and upstream at the port's
  base publish straight after the write, before the commit. So an event is never sent
  for a write that rolled back, nor before the row can be read. Bulk delete's messages
  are not this event and stay as upstream sends them, before each commit.
- **Resource** `CRMNotificationViewSet(RenameMixin, DocumentViewSet)` at
  `/api/v1/notifications/`, with the rules of §4 and the routes in its PORT_MAP row: list,
  create, `value/`, record, `PATCH`, `DELETE`, `permissions/`, and `rename/` (PE-24:
  upstream allows the rename; the mixin's default rule is the `write` object rule, so a
  recipient renames their own and Administrator and System Manager any). No bulk
  delete, bulk update, export, linked-documents or list-view action: no screen or `.http`
  block uses one on this doctype.
  - **Field declarations.** The serializer's `Meta.fields` holds the standard fields and
    every model field, as the old generated serializer exposed every concrete field
    (`backend/frappe_core/serializers.py:244-267`). `readable_fields`,
    `filterable_fields` and `sortable_fields` are that whole tuple; `searchable_fields =
    ()`, and no `search/` route: no screen or `.http` block searches this doctype.
  - **PE-44's check.** `reference_fields = ("to_user",)`: `core/views.py`
    `_check_destination` copies the stored row, applies the changed `to_user` and runs the
    `write` object rule again, refusing with 403 "Not permitted to move CRM Notification
    there". Every route that accepts notification field changes goes through it: today
    only `PATCH` (and a bulk update, should one ever be added:
    `core/mixins/bulk_update.py:38-49` already calls it). `value/` only reads, `rename/`
    changes only the name, and `mark-as-read/` takes no recipient.
  - Its `linked_document_title` and `clear_linked_document_reference` hooks are the old
    `doc.py` cases.
- **`notify_user`** in `notifications/services.py`, the user passed as an argument (S16),
  writing as the actor (`from_user`).
- **The two routes** as collection actions on the resource, recorded in `PORT_MAP.md`.
  The bell reads through the resource's list rule *and* `to_user = caller`; mark-as-read
  saves row by row.
- **`core/realtime.py`** (ported whole) and **`notifications/consumers.py`**; the consumer
  authenticates with the same class HTTP uses (ACCOUNTS: `token_version`).
- **`ENABLE_REALTIME`** added to settings (default on); `config/asgi.py` drops the
  WebSocket half when off, as the old one.
- **Bulk delete's realtime messages** (PE-40; A-95 Q4), as upstream
  (`version-15:frappe/desk/reportview.py:631-666`): in each pass, after each **successful**
  deletion and only when that pass holds five or more items, a `progress` event to the
  caller, `{"progress": [<position in the pass, from 1>, <items in the pass>], "title": "Deleting
  {doctype}", "description": <name>}`,
  sent before that item's commit; failed items send none. The failed items are retried
  while a pass deletes something (PE-40). Then one `msgprint` event to the caller,
  published once, in the last pass (after its last successful commit, or after every
  failed item of that pass is rolled back), with exactly `{"message": <text>, "title":
  <title>}` and no other key (upstream's `msgprint` adds `indicator` and the rest only
  when asked, `version-15:frappe/__init__.py` `msgprint`): either "Failed to delete {n}
  documents: {names}", the failed names joined with `", "`, title "Bulk Operation
  Failed"; or "Deleted all documents successfully", title "Bulk Operation Successful".
  This frontend listens to neither event (§7); they are sent for parity. The messages
  count upstream's list of every name sent, where a refused item is undeleted and named
  and a missing name counts as deleted, while the HTTP answer keeps PE-40's lists, where
  a missing name is in neither and a refused one is in `failed` (supervisor, 30 Nov 2026).
  A queued batch's worker gets every name sent, as upstream's.
- **AS_BUILT §2 "Background work and live events"** written: how to publish, to a user, to
  a document, from a task.

## 6. Acceptance

- pytest: every ported test passing with its expected answers unchanged; new tests for
  each item in §4 that no old test covers, including a WebSocket test that authenticates,
  subscribes to a readable and an unreadable record and receives an event, with the async
  plugin really running the coroutine.
- The notification blocks of `docs/http/08_activities_comments_notifications.http`
  (0.13, 3.1-3.11, 8.10-8.13) and `13_bulk_and_misc.http` 2.4 have REST copies; the files
  go green with ACTIVITIES.
- Realtime checked across two processes (KNOWN_ISSUES §5), not only in-process.

## 7. Carried, and left to other units

- **From ACCOUNTS and FOUNDATION:** the stale-token WebSocket case (§3); replace AS_BUILT's
  stub.
- **From SHARED_ACTIONS:** the linked-document title and reference clearing (§5); the
  `test_rename.py` Notification case.
- **From the Codex follow-up (PE-40, A-91 F7):** the bulk-delete messages, built here (§5).
  **This frontend listens to neither `msgprint` nor `progress`**: `frontend/src/socket.js`
  dispatches by event name and special-cases only `refetch_resource`, and the listeners are
  `crm_notification`, `docinfo_update`, `whatsapp_message`, `exotel_call`,
  `crm_customer_created` and `crm_product_sync_complete`. Whether a screen shows them is
  for the frontend move (REBUILD_PLAN S22). **Carried further:** the queued batch's
  `{deleted, failed}` reaching the requester (more than ten items run in a worker, and its
  result reaches no one); not built now (A-95 Q4).
- **Publishers in other units:** `docinfo_update` on Comment, Like, Assignment and
  Attachment writes (ACTIVITIES, ASSIGNMENTS, and the unit that owns the like toggle's
  publish), `crm_customer_created` and `crm_product_sync_complete` (INTEGRATIONS, ERPNext),
  `exotel_call`, `twilio_call_status`, `whatsapp_message` (INTEGRATIONS). Each unit ports
  its own publisher and its `test_phase6_realtime.py` cases.
- **ACTIVITIES:** `comment` becomes the Comment FK; `mark_as_read`'s `comment = doc` half
  then matches the FK.

## 8. Decided (spec check, `temp` A-95)

| # | Question | Decision |
|---|---|---|
| 1 | `comment` before Comment exists | a nullable plain name column now; the FK with ACTIVITIES |
| 2 | The method URLs | `GET /api/v1/notifications/inbox/`, `POST /api/v1/notifications/mark-as-read/` |
| 3 | Publish timing | on commit: PE-47, the owner's decision of 30 Nov 2026 (DECISIONS 77), as upstream's current code; the old backend publishes before the commit |
| 4 | The bulk-delete messages | as upstream (§5); the queued result carried (§7) |
| 5 | The realtime module | `core/realtime.py` |
| 6 | The recipient's update to `to_user` | refused, as upstream: PE-44 (DECISIONS 76), through `reference_fields` |
| 7 | Deleting a user named in a notification | refused, as upstream: PROTECT on both links, PE-45 (A-96, DECISIONS 78) |
| 8 | Rename | served, PE-24 (spec review, A-97) |
