# NOTIFICATIONS — in-app notifications and the realtime WebSocket

**Status: Rewritten, waiting for the spec check** (30 Nov 2026, against `AS_BUILT.md`, the
PORT_MAP rows, `backend/` at `django-rebuild` `dca8398` and upstream `CRM\crm` at
`port-base`). Paths are from the repository root.

## 1. Scope

App `notifications` (the empty app FOUNDATION made: `notifications/urls.py`,
`notifications/tasks.py`). The `PORT_MAP.md` rows under **NOTIFICATIONS**:

| Old | What | New |
|---|---|---|
| CRM Notification (doctype, `Hash(10)`) | the model, its rule, its generic resource | `notifications.CRMNotification`; resource `/api/v1/notifications/` |
| `crm.api.notifications.get_notifications` | the caller's bell | `GET /api/v1/notifications/inbox/` (proposed) |
| `crm.api.notifications.mark_as_read` | mark the caller's unread ones read, optionally one thread's | `POST /api/v1/notifications/mark-as-read/` (proposed; `doc` stays an input) |
| `ws/realtime?token=<access>` | the WebSocket | `config/routing.py`'s placeholder replaced by the real consumer |
| `crm_app/realtime.py` | the publishing seam (`frappe.publish_realtime`) | `core/realtime.py` (proposed: every app calls it, so it is not this app's) |
| `crm_notification.py:notify_user` | create one notification, never to yourself, never twice | `notifications/services.py` `notify_user(...)` |

Not in this unit: the publishers that belong to other units (§7) and the notifications
other units raise (a mention: ACTIVITIES; an assignment: ASSIGNMENTS; WhatsApp:
INTEGRATIONS). They call `notify_user` and `publish`.

## 2. Depends on

ACCOUNTS (users, roles, the JWT authentication class). SHARED_ACTIONS (the linked-document
and delete hooks). FOUNDATION wired Channels (`config/asgi.py`, `CHANNEL_LAYERS`,
in-memory in tests: `config/settings/test.py:35`).

## 3. The old backend, read

| File | What it holds |
|---|---|
| `backend/crm_app/models/metadata.py:38-40,164-222` | the model: `type` (Mention, Task, Assignment, WhatsApp), `from_user` (FK, null), `to_user` (FK, not null, indexed), `read`, `comment` (FK to Comment, null, SET_NULL), `message`, `notification_text`, `reference_doctype`/`reference_name`, `notification_type_doctype`/`notification_type_doc`; ordering `-creation`; `Hash` naming; `on_update` publishes `crm_notification` to `to_user` after every save |
| `backend/crm_app/permissions/notification.py` | list rule: unrestricted for Administrator and System Manager, else `to_user = user`; object rule: the same two pass, `create` is refused for everyone else, a blank `to_user` is refused (upstream allows it; unreachable on a saved row), else `to_user == user` |
| `backend/crm_app/api/notifications.py` | `get_notifications` (filters `to_user = caller` explicitly: FINDINGS 61), the `hash` rule, the `deal`/`lead` and `Deal`/`Lead` rewrites; `mark_as_read` (explicit `to_user = caller, read = False`, `doc` matches `comment` or `notification_type_doc`, saved row by row so each publishes) |
| `backend/crm_app/realtime.py` | `publish(event, message=None, user=None)`, `publish_to_doc`, `apublish`, `apublish_to_doc`; group names hashed (`user_<sha256[:32]>`, `doc_<sha256[:32]>`, `crm_broadcast`); a missing message is `{}`; never raises, answers False when dropped; `ENABLE_REALTIME` checked at the transport |
| `backend/crm_app/consumers.py` | token from the query string through the same versioned JWT class as HTTP; close 4001 before accept; joins the user group and the broadcast group; `doc_subscribe` (permission-checked, same refusal text for missing and unreadable), `doc_unsubscribe` (always acked), `ping`/`pong`, unknown events ignored, malformed ones answered `error` |
| `backend/config/routing.py`, `backend/config/asgi.py` | one route `ws/realtime`; with `ENABLE_REALTIME` off the ASGI app is plain HTTP |
| `backend/config/settings/base.py:338-350` | `ENABLE_REALTIME = env.bool(..., default=True)`, `CHANNEL_LAYERS` |
| `backend/crm_app/async_signals.py:319-338` | `notify_user` |
| `backend/crm_app/api/doc.py:467-468,530-534` | the linked-document title (`message`, else the name) and the reference clearing |

Upstream: `crm/api/notifications.py`, `crm/fcrm/doctype/crm_notification/crm_notification.py`
(read at `port-base`; the old backend matches them except where noted in §4).

**Tests to port** (S14): `backend/tests/test_notification_scope.py` (4),
`backend/tests/test_phase6_realtime.py` (31; the ones that need a Comment, a Like or the
ERPNext sync move to the unit that builds those, §7), this unit's cases in
`test_phase3_endpoints.py` (`:191-192`, `:282`, `:1246-1250`), the Notification case in
`test_rename.py`, and the notification part of `test_permissions.py` (`:353-354`). The
spec check confirms the list. `test_assignment_notifications.py` is ASSIGNMENTS'
(it needs ToDo).

## 4. Must not be lost

- **A user may not create a notification for someone else.** The resource's create is
  refused for anyone but Administrator and System Manager (`docs/http/13_bulk_and_misc.http`
  2.4, `08_...http` 3.5: 403). `notify_user` is the server's own door and is not a route.
- **A user reads, marks, updates and deletes only their own notifications**; the bell and
  "mark all as read" are filtered by `to_user = caller` for everyone, Administrator
  included (FINDINGS 61).
- **A write is checked against the new values too** (to be confirmed by the spec check):
  the old backend checks the stored row, and re-checks a moved row only for the
  attachment doctypes (`backend/frappe_core/views.py:118-147`), so a recipient may be able
  to `PUT` `to_user` and move a notification they wrote the message of into another
  user's bell. Upstream refuses it (the object rule runs on the saved document). If the
  check confirms it, this unit refuses it, and the finding goes to the owner for
  `backend/`.
- **The socket closes with code 4001** on a missing, invalid, refresh, blacklisted,
  version-bumped or disabled user's token, before accepting; the route does not exist when
  `ENABLE_REALTIME` is off.
- **`doc_subscribe` is permission-checked** with the resource's own list rule and object
  rule (the `DocumentViewSet` of that doctype, found through the route map), and refuses a
  missing document and an unreadable one with the same text.
- **An event with no payload carries `{}`, never `null`.**
- **Publishing never fails the request that publishes**: no layer, Redis down, a running
  event loop — the event is dropped and logged, `publish` answers False, the save
  succeeds.
- **The event names and payloads on the wire are unchanged** (`API_CONTRACT.md` §10).
- **The bell's answer is the old one exactly**: key order aside, the twelve keys, `hash`,
  the `deal`/`lead` rewrite, `from_user.full_name` (`None` for a missing sender).

## 5. Design

- **Model** `notifications.CRMNotification(BaseDocument)`, `DOCTYPE = "CRM Notification"`,
  the old fields and choices. `DYNAMIC_LINK_FIELDS` declares both pairs (the guard
  `tests/guards/test_dynamic_link_declarations.py` requires it). `comment`: see open
  question 1. `save(user=...)` then publishes `crm_notification` to `to_user`, after the
  transaction commits (open question 3).
- **Resource** `CRMNotificationViewSet(DocumentViewSet)` at `/api/v1/notifications/`: list,
  record, create, update, delete, with the rules above; the fields lists hold what
  `backend/` exposes. Its `linked_document_title` and `clear_linked_document_reference`
  hooks are the old `doc.py` cases.
- **`notify_user`** in `notifications/services.py`, the user passed as an argument (S16),
  writing as the actor (`from_user`); never to yourself, never a duplicate.
- **The two routes** as actions on the resource. The bell reads through the resource's list
  rule *and* `to_user = caller`; mark-as-read saves row by row.
- **`core/realtime.py`** (ported whole) and **`notifications/consumers.py`**; the consumer
  authenticates with the same class HTTP uses (ACCOUNTS: `token_version`).
- **`ENABLE_REALTIME`** added to settings (default on); `config/asgi.py` drops the
  WebSocket half when off, as the old one.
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

- **From FOUNDATION:** the WebSocket stale-token case; replace AS_BUILT's stub.
- **From SHARED_ACTIONS:** the linked-document title and reference clearing (§5); the
  `test_rename.py` Notification case. The `test_delete_link_check.py` hidden notification
  blocking a Deal goes with SALES.
- **From CONTACTS / the Codex follow-up (PE-40, A-91 F7):** upstream's bulk delete answers
  through realtime: a `progress` event per item when five or more are deleted, and a
  `msgprint` "Failed to delete {n} documents: {names}" (title "Bulk Operation Failed") or
  "Deleted all documents successfully" (v15 `frappe/desk/reportview.py:627-664`). **This
  frontend listens to neither** (`frontend/src/socket.js` dispatches by event name and no
  component registers `msgprint` or `progress`; the listeners are `crm_notification`,
  `docinfo_update`, `whatsapp_message`, `exotel_call`, `crm_customer_created`,
  `crm_product_sync_complete`, plus `refetch_resource` inside `socket.js`). Open
  question 4.
- **Publishers in other units:** `docinfo_update` on Comment, Like, Assignment and
  Attachment writes (ACTIVITIES, ASSIGNMENTS; the like toggle's half where it is built),
  `crm_customer_created` and `crm_product_sync_complete` (INTEGRATIONS, ERPNext),
  `exotel_call`, `twilio_call_status`, `whatsapp_message` (INTEGRATIONS). Each unit ports
  its own publisher and its `test_phase6_realtime.py` cases (`:411`, `:452`, `:484`,
  `:506`).

## 8. Open questions (for the spec check)

1. **`comment` before Comment exists.** Comment arrives with ACTIVITIES. Options: (a) add
   the `comment` FK and `mark_as_read`'s `comment = doc` half in ACTIVITIES, with a
   migration; (b) a plain name column now, made an FK later. Recommendation: (a). Nothing
   before ACTIVITIES creates a notification with a comment, so nothing observable changes.
2. **The two method routes' URLs.** `inbox/` and `mark-as-read/` under the resource, or
   their own paths. Recommendation: under the resource (the CONTACTS `directory/`
   pattern).
3. **Publish on commit.** The old `save()` publishes before its transaction commits, so a
   client that reloads on the event can read the old state. `transaction.on_commit` is
   the proper Django form, and clients can't observe the difference except as that race.
   Recommendation: on commit, with a PE line if the check thinks it observable.
4. **The bulk-delete messages (§7).** Options: (a) publish `msgprint` and `progress` as
   upstream does, though no screen shows them; (b) publish nothing and record that the
   frontend has no listener, keeping PE-40's answer as the only report; (c) also deliver
   the queued batch's `{deleted, failed}` as a CRM Notification. Recommendation: (a), as
   upstream, with a test; the frontend move (REBUILD_PLAN S22) decides whether a screen
   listens.
5. **The `realtime` module's home**: `core/realtime.py` (every app publishes) or
   `notifications/realtime.py`. Recommendation: `core`.
