# INTEGRATIONS — telephony (Twilio, Exotel), Facebook lead sync, the WhatsApp tab

**Status: Built** — int-0 to int-9, 12 and 13 Dec 2026; the spec checked and reviewed 6 to 12 Dec 2026
(`temp` A-196, A-204, A-205). The owner's
decisions: DECISIONS 102-105 (telephony), 110 (Facebook follows upstream), 111 (**ERPNext is not
built**), 113, and the WhatsApp tab on stored messages (no real sending). Read from `backend/` at
`django-rebuild` `25dd711` (its `backend/` last changed at `cdd9cba`). Paths under `backend/` unless
stated; `B:` is `backend/crm_app/`, `V2:` is `backend_v2/`, `U:` is upstream CRM (`CRM\crm\crm`,
tag `port-base`), `US:` is `U:lead_syncing/doctype/lead_sync_source/`. Every PE named here is written
out, with its reason, in `V2:docs/PARITY_EXCEPTIONS.md`; §8 lists them.

## 1. Scope

App `integrations` (an empty shell today: `V2:integrations/urls.py` has `urlpatterns = []`,
`tasks.py` an empty `BEAT_SCHEDULE`, both already wired, `V2:config/celery.py:13,43`). Of the
`PORT_MAP.md` rows under **INTEGRATIONS** this unit builds:

- **Doctypes (10):** CRM Twilio Settings, CRM Exotel Settings (singletons); CRM Telephony Agent;
  Facebook Page, Facebook Lead Form, Lead Sync Source, Failed Lead Sync Log; WhatsApp Message;
  children CRM Telephony Phone, Facebook Lead Form Question.
- **Method paths (17):** telephony 11 (`crm.integrations.api.is_call_integration_enabled`,
  `set_default_calling_medium`; `exotel.handler.handle_request`, `is_integration_enabled`,
  `make_a_call`; `twilio.api.generate_access_token`, `is_enabled`, `voice`,
  `twilio_incoming_call_handler`, `update_call_status_info`, `update_recording_info`); WhatsApp 6
  (`crm.api.whatsapp.*`).
- **Scheduled jobs (6):** the Facebook lead sync (§3.4).
- **Upstream's methods `backend/` does not serve, built here:** Lead Sync Source `sync_leads` and
  Failed Lead Sync Log `retry_sync` (PE-76); the page and form fetch on create (PE-77); what saving
  the Twilio settings does at Twilio, and `fetch_applications` (PE-78); the call status sent to the
  call screen (PE-79); `get_recording_url` (PE-82).
- **Hand-offs from other units:** `get_users`' `is_telephony_agent` (ACCOUNTS §8); `record_call`
  (ACTIVITIES decision 8); the WhatsApp delete-link cases `test_delete_link_check.py:97`, `:104`
  (ACTIVITIES §9, SHARED_ACTIONS); the publishers `exotel_call`, `twilio_call_status`,
  `whatsapp_message` (NOTIFICATIONS §7); `test_settings_access.py:177-190` (CONFIGURATION);
  `recording_url_path` (ACTIVITIES decision 10); CRM Telephony Agent's rename under PE-31.

**Not built (DECISIONS 111, PE-83):** ERPNext CRM Settings, CRM Product Sync Issue, the nine
`erpnext_crm_settings.*` paths, the deal hook, the reconciliation, the events
`crm_customer_created` and `crm_product_sync_complete`, and the flag `ENABLE_ERPNEXT`.
`CRMDeal.erpnext_customer` and `CRMProduct.erpnext_item_code` stay (SALES built them). §3.3 says
where the research is.

**Not in this unit either:** sending a WhatsApp message, and WhatsApp Templates (§3.5).

Already built elsewhere and not repeated: the call log, `add-note/`, `add-task/` and
`telephony/contact-by-number/` (ACTIVITIES); the phone helpers and `resolve_and_link`
(`V2:activities/phone.py`, `call_logs.py`); the outbound helper `V2:core/http.py` (CONFIGURATION
decision 5); `CRMLead.facebook_lead_id` / `facebook_form_id` with their unique constraint and the
"Facebook" lead source (`V2:sales/models.py:559-575`, `sales/reference_rows.py:39`); "WhatsApp
Message" in `DEFERRING_DOCTYPES` (`V2:activities/permissions.py:82`); the WhatsApp notification
type and its `#whatsapp` link (`V2:notifications/models.py:10`, `services.py:38-39`).

**The screens.** Settings shows Telephony only: the Lead Syncing, WhatsApp and ERPNext items are
commented out (the owner, 16 Oct 2026; `Settings.vue:241-259`). So until those lines come back, the
lead-sync routes are reached by a hand-made request only. The WhatsApp tab appears when
`is_whatsapp_enabled` answers true (`composables/whatsapp.js:7-14`).

## 2. Depends on

SALES (leads, deals, statuses), ACTIVITIES (call logs and their links, the deferring rule, the
delete-link mixins, assignments), NOTIFICATIONS (`notify_user`, `publish`), CONFIGURATION
(`core/http.py`, the singleton stack, `core.fields` encryption, PE-30's write-only secrets),
ACCOUNTS (`get_users`). Every one is merged.

## 3. What the old backend does

### 3.1 The flags

Five settings, **off by default** (`config/settings/base.py:355-360`): `ENABLE_TWILIO`,
`ENABLE_EXOTEL`, `ENABLE_ERPNEXT`, `ENABLE_FACEBOOK_LEAD_SYNC`, `ENABLE_WHATSAPP`. V2 has none yet
and adds the four it builds. **A flag gates what leaves the machine and the actions that use a
provider, never the stored records:** the settings, the lead-sync resources and the WhatsApp
resource are read and saved whatever the flag says, and so is a WhatsApp conversation's history.
**A phone provider** is on only when its flag **and** its settings
row's `enabled` are both on (UPSTREAM_BUGS #22; upstream checks the row only,
`U:integrations/api.py:36-43`). **Facebook** has the flag for the schedule, the two actions and the
fetch, and a source's `enabled` for the schedule only. **WhatsApp** has the flag alone. Every module is imported whatever the flags
say (`B:apps.py:78-99`); no provider SDK is a dependency (`test_integration_isolation.py:67` probes
it).

**The off answers, telephony** (A1-6): with the flag off, `twilio.api.is_enabled` and
`exotel.handler.is_integration_enabled` answer `{"message": false}` without reading or creating
the settings row (`B:integrations/twilio/handler.py:32-39`, `exotel/handler.py:51-62`); with the
flag on and the row missing or disabled, the same `false`. `is_call_integration_enabled` reports
each provider the same way, each independent of the other (`B:integrations/api.py:28-47`,
`:63-76`).

### 3.2 Telephony

**Models** (`B:models/telephony.py`):

| Doctype | Fields | Protection |
|---|---|---|
| CRM Twilio Settings (`:305-351`), single | `enabled`, `record_calls`; `account_sid`, `api_key`, `api_secret`, `auth_token`, `twiml_sid`, `twilio_apps` (280 characters), `app_name` (140) | managers only, reads included (`B:permissions/__init__.py:111-120`, `platform_docs.py:239-257`); `api_secret`, `auth_token` sensitive and encrypted (`:332-339`); `api_key`, `twiml_sid` restricted (`:341-348`); `TRACKED_FIELDS` (`:330`) |
| CRM Exotel Settings (`:354-380`), single | `enabled`, `record_call`; `account_sid`, `api_key`, `api_token`, `webhook_verify_token` (280), `subdomain` (140) | managers only; `api_token` sensitive and encrypted (`:364-368`); `webhook_verify_token`, `api_key`, `account_sid` restricted (`:370-377`); `webhook_verify_token` plaintext at rest (SECURITY_MODEL `:328-339`) |
| CRM Telephony Agent (`:261-284`), named by `user` | `user` (one-to-one, CASCADE), `user_name` (fetched from the user's full name), `mobile_no`, `exotel_number`, `twilio_number`, `default_medium` ("", Twilio, Exotel), `call_receiving_device` (Computer, Phone; default Computer), child `phone_nos` | no rule in `backend/`; v2, as upstream: every CRM role reads, writes, creates, deletes (PE-91; REBUILD_PLAN S21; SECURITY_MODEL `:352`; upstream `crm_telephony_agent.json:103-139`) |
| CRM Telephony Phone (`:287-302`), child | `number` (required), `is_primary` (default false) | n/a |

**Managers** are Administrator by name, or a user holding System Manager or Sales Manager;
`MAIL_ADMIN_ROLES` (`platform_docs.py:49-53`) holds the latter two, and the rules admit
Administrator separately (`:239-257`). The same for screens and hand-made requests.

**Credentials over the API.** `backend/` drops every sensitive field on write: the generated
serializer excludes them (`frappe_core/serializers.py:250-257`) and `frappe.client.set_value`
uses that serializer (`B:api/client.py:298-324`). So `auth_token`, `api_secret` and
`api_token` sent by a manager, from the screen or by hand, are discarded; no old test sends
one. v2 stores them: PE-69.

**3.2.1 Fields where upstream differs and v2 keeps `backend/`'s** (A1-3):

| Field | Upstream | `backend/`, and v2 |
|---|---|---|
| Telephony Agent `mobile_no` | read-only (`crm_telephony_agent.json:38-44`) | writable by every CRM role, screen or API |
| Twilio `api_key` | read-only (`crm_twilio_settings.json:37-50`) | writable by managers (restricted, not read-only) |
| Twilio `twilio_apps` | hidden (`crm_twilio_settings.json:115-120`) | served to managers; the settings screen reads it (`TwilioSettings.vue:159-168`) |
| Twilio `account_sid`, `auth_token`; Exotel `account_sid`, `api_key`, `api_token`, `webhook_verify_token`, `subdomain` | `mandatory_depends_on` (screen metadata; Frappe's server check reads `reqd` only, `frappe/model/base_document.py:738-777`) | blanks accepted; no server-side required rule is added |
| Data and Password lengths | 140 | 280 for the credentials listed in the table above, the password fields refused over 140 under PE-69 |
| Telephony Agent `user` | unique, required Link; deleting the user is blocked by the link check (`frappe/model/delete_doc.py:276-352`) | one-to-one, CASCADE: deleting the user deletes the agent |

**Routes** (`/api/method/<dotted>`, GET or POST, query and body merged; `{"message": ...}`).
"Any account" means any authenticated account, with no CRM-role check
(`frappe_core/method_views.py:46-55`); CRM roles reach these from the call screens
(`composables/telephony.js:8-12`, `CallUI.vue:103-106`, `TwilioCallUI.vue:267-306`,
`ExotelCallUI.vue:388-394`), another account only by a hand-made request.

| Path | Caller | Answer |
|---|---|---|
| `is_call_integration_enabled` (`B:integrations/api.py:28-76`) | any account | `{"integrations": {"twilio": bool, "exotel": bool}, "default_calling_medium": <the caller's agent's, or null>}` |
| `set_default_calling_medium(medium)` (`:79-97`) | any account | creates or updates **the caller's own** agent row; answers the stored value or null; the value is not checked; without `medium`, PE-93 |
| `twilio.api.is_enabled`, `exotel.handler.is_integration_enabled` | any account | a bool (§3.1) |
| `generate_access_token` (`twilio/handler.py:263-285`, `client.py:102-136`) | any account | `{}` when off; `{"ok": false, "error": "caller_phone_identity_missing", "detail": "Phone number is not mapped to the caller"}` without a `twilio_number`; else `{"token": <JWT>}`, HS256 with `api_secret`, header `cty: twilio-fpa;v=1`, one hour |
| `make_a_call(to_number, from_number=None, caller_id=None)` (`exotel/handler.py:225-278`, `client.py:106-151`) | any account | 417 in this order, with titles: "Please setup Exotel intergration" ("Integration Not Enabled", `:234-235`); "You do not have Exotel Number set in your Telephony Agent" ("Exotel Number Missing", `:245-249`); "Exotel Number {caller_id} is not valid" ("Invalid Exotel Number", `:251-252`); "You do not have mobile number set in your Telephony Agent" ("Mobile Number Missing", `:254-258`); "Could not reach Exotel" ("Exotel Unreachable", `client.py:131-135`); the provider's `RestException` message or "Exotel request failed" ("Exotel Exception", `:137-146`); success: an Outgoing call log when `Call.Sid` is present, and Exotel's `Call` dict plus `CallSid` |
| `voice` (`twilio/handler.py:303-336`) | guest, signed by Twilio | the request check (account and application), an Outgoing call log, then 200 with **JSON** `{"message": "<Dial TwiML>"}` (PE-67 changes the transport) |
| `twilio_incoming_call_handler` (`:339-373`) | guest, signed | the request check (account), an Incoming call log, then one of three TwiML strings in the same JSON envelope: unavailable (`<Say>Agent is unavailable to take the call, please call after some time.</Say>`), dial the agent's phone (`mobile_no`), dial the agent's browser |
| `update_recording_info` (`:402-420`) | guest, signed | `CallSid`; enriches the log from Twilio's call record, then writes `RecordingUrl`; 404 "Call log not found", title "Not Found"; `{"ok": true}` |
| `update_call_status_info` (`:423-455`) | guest, signed | `ParentCallSid`; enriches and updates that parent's status; publishes `twilio_call_status` with six fields; the same 404; `{"ok": true}` |
| `handle_request` (`exotel/handler.py:186-222`) | guest, `key` token | in order: the token (403 "Unauthorized request", title "Unauthorized", with no token configured or a wrong or missing `key`, `:65-101`); `{"ok": false, "reason": "integration disabled"}` when off; `key` removed, then `exotel_call` published to everyone with the rest; `{"ok": true, "skipped": "free"}` for `Status == "free"`; the call log: `{"ok": true, "call_log": <id>}`, or, **only for an exception in the call-log write**, logged and `{"ok": false, "reason": "error"}`. A failure of the publish or before it propagates |

**Twilio's request check** (`twilio/handler.py:46-102`, `client.py:51-79`; UPSTREAM_BUGS #27;
upstream checks only the account and application SIDs, `U:integrations/twilio/api.py:12-26`):
the `X-Twilio-Signature` header against a base64 HMAC-SHA1, keyed with the decrypted
`auth_token`, of `request.build_absolute_uri()` followed by the parameters sorted by key,
compared with `hmac.compare_digest`; a missing token or header refuses. 403, title "Not
Permitted", in order: "Twilio configuration is missing", "Invalid Twilio signature", "Invalid
Twilio account", "Invalid Twilio application" (`voice` only). The only old HTTP test sends JSON
(`tests/test_twilio.py:222-243`); Twilio posts form fields.

**Exotel's** `key` is compared in constant time and an unset token refuses (UPSTREAM_BUGS #25);
its status callback URL is built as `SITE_URL/api/method/...handle_request?key=<token>`
(`exotel/client.py:87-103`). The old dispatcher takes GET or POST and a `key` in the query or
the body (`frappe_core/method_views.py:31-35`, `:77-88`).

**Call logs** (`B:integrations/call_log.py:134-202`, `record_call`), in one transaction: a new
log is written with the provider's call id as its name, `telephony_medium`, type, status and
the detail fields supplied, then linked by `resolve_and_link` (both reference columns and a
Dynamic Link row, `:90-130`); an existing log always gets the new status, gets the other detail
fields only when non-empty, and never changes type or medium. A webhook delivered twice
therefore writes one row. The old guest request stamps these writes as Guest (`:164-180`).

**Twilio's call record** (`twilio/client.py:228-244`): a failed fetch answers `{}` and the log is
still updated; a fetched record's `start_time` and `end_time` are Twilio's RFC 2822 strings
(`Tue, 31 Aug 2010 20:36:29 +0000`), handed unconverted to a DateTimeField `update()`
(`twilio/handler.py:376-399`, `call_log.py:182-201`, `models/telephony.py:99-100`), which fails
before the recording or the status is written (PE-75). Twilio documents both as RFC 2822, or null
(twilio.com/docs/voice/api/call-resource).

**Outbound** (`B:integrations/http.py`, `V2:core/http.py`): a (5, 20) second timeout, three
attempts, 429/502/503/504 retried, POST included; the reason for retrying POST is the call-log
dedupe on the provider's call id (`http.py:20-25`). Exotel: `GET .../IncomingPhoneNumbers`,
`POST .../Calls/connect.json` with basic auth in `auth=` (UPSTREAM_BUGS #23). Twilio:
`GET api.twilio.com/.../Calls/<sid>.json`.

**Not in `backend/`:** `get_recording_url`, deliberately (`B:integrations/api.py:7-8`;
PROGRESS_PHASE_7 `:194-206`), while the call log's `recording_url_path` still names it
(`B:api/call_log.py:43-46`, `V2:activities/call_logs.py:30`) and both audio players load it
(`CallArea.vue:80-88`, `CallLogDetailModal.vue:96-104`, `:330-336`): PE-82. Twilio's
`user_defined_message`, which the call screen listens for (`TwilioCallUI.vue:395-404`): PE-79. The
Twilio settings' "Refresh Apps" (`fetch_applications`, `TwilioSettings.vue:75-85`, `:146-156`;
upstream `crm_twilio_settings.py:112-125`), and what saving the Twilio settings does at Twilio
(upstream `crm_twilio_settings.py:32-110`): PE-78. The "logged in" check of
`get_the_call_attender` (PROGRESS_PHASE_7 `:95-100`).

### 3.3 ERPNext: not built (DECISIONS 111)

The owner expects not to use it. The research (the models, the nine paths with their check order, the
deal hook, the reconciliation, the differences from upstream) is kept in the private notes, for the
day a need appears: `tasks/integrations_spec/INTEGRATIONS_6dec.md` §3.3 and
`temp/review/FINDINGS_SC-INT-B1.md`.

### 3.4 Facebook lead sync

**Models** (`B:models/lead_syncing.py`), all four managers only, reads included
(`B:permissions/__init__.py:129-142`; upstream's role tables give the same two roles every right):

| Doctype | Fields | Notes |
|---|---|---|
| Facebook Page (`:53-70`), named by `id` | `id`, `page_name` (280), `category`, `account_id`, `access_token` (text) | token sensitive and encrypted (UPSTREAM_BUGS #28; upstream plain text) |
| Facebook Lead Form (`:73-86`), named by `id` | `id`, `form_name`, `page` (FK, CASCADE, null), child `questions` | ruled though it holds no secret (SECURITY_MODEL `:283-304`) |
| Facebook Lead Form Question (`:88-110`), child, hash | `label`, `key`, `type`, `id`, `mapped_to_crm_field` | the form's FK, CASCADE |
| Lead Sync Source (`:114-171`), name given by the user | `type` (Facebook), `enabled` (False), `access_token` (text), `last_synced_at`, `background_sync_frequency` (six choices, ""), `facebook_page`, `facebook_lead_form` (FKs, SET_NULL, null) | token sensitive and encrypted; `validate_same_fb_form_active` (`:146-167`) is never called on save |
| Failed Lead Sync Log (`:174-193`), hash, newest first | `type` (Duplicate, Failure, Synced; ""), `lead_data`, `traceback`, `source` (FK, CASCADE) | holds a person's details; in `ignore_links_on_delete` (FINDINGS 75) |

No method route touches them; the generic resource and `frappe.client.*` do, and both drop an
`access_token` sent to them (§3.2, "Credentials over the API").

**The six schedules** (`config/celery.py:57-86`, `B:tasks.py:134-190`), all on the `long` queue, in
the site's time zone:

| Frequency on the source | Runs |
|---|---|
| Every 5 Minutes, Every 10 Minutes, Every 15 Minutes | `*/5`, `*/10`, `*/15` |
| Hourly | minute 0 |
| Daily | 00:30 |
| Monthly | day 1, 00:45 |

With the flag off each answers `{"skipped": "ENABLE_FACEBOOK_LEAD_SYNC is off", "frequency": ...}`.
Otherwise each source with `enabled` on and that frequency runs, each in its own `try`
(`B:integrations/facebook/sync.py:344-362`).

**One source** (`:328-341`, `:230-241`): a type other than Facebook is skipped; no form is
"Please select a lead gen form before syncing!"; no token is skipped; then `GET /{form}/leads`
(`fields=id,created_time,field_data`, since `last_synced_at` when there is one), each lead in turn,
and `last_synced_at` set to now by a plain update that leaves `modified_by` alone.

**One lead** (`:133-198`): the answers to mapped questions, first value each, unmapped ones
dropped; `source` "Facebook"; `facebook_lead_id`, `facebook_form_id`; **`lead_owner` =
Administrator** always (UPSTREAM_BUGS #29; this is not the document's `owner`). A question mapped to
a Link field that is a foreign key (`lead_owner`, `source`, `status`, `industry`, `territory`,
`lost_reason`) adds its answer as text beside these, which the model refuses, so that lead is logged
as a Failure (PE-84). A lead on that form with the same mapped values that are present is a
duplicate (UPSTREAM_BUGS #30). The lead is created in its own transaction. The job runs with no
signed-in user, so what it writes is stamped Guest (`B:tasks.py:144-160`,
`frappe_core/session.py:24-34`; PE-87).

**Two kinds of failure.** A lead's failure writes a Failed Lead Sync Log with the raw payload
("Duplicate", or "Failure" with the traceback) and the batch goes on. A source's failure (the form
missing, the request refused or cut off) writes **no** log row: it goes to the application log and
the task's result, `last_synced_at` does not move, and the other sources still run.
`last_synced_at` moves only after the whole returned batch was processed.

**The Graph client** (`B:integrations/facebook/graph.py`): `graph.facebook.com/v23.0`, the token in
a Bearer header (UPSTREAM_BUGS #33), 500 rows a page, `paging.next` followed up to 100 pages with
the token stripped from it (upstream reads one page), the shared timeout and retries.

**What upstream does and `backend/` does not** (DECISIONS 110 builds all of it, §5):

- **Fetch on create** (`US:lead_sync_source.py:51-54`, `US:facebook.py:142-217`): a new source of
  type Facebook with a token asks Meta, before it is saved, for the account (`GET /me`), its pages
  (`GET /me/accounts`) and each page's forms (`GET /{page}/leadgen_forms`,
  `fields=id,name,questions`, with that page's own token). A page or form already stored is left as
  it is; a new page is stored with its token and the account's id, a new form with its questions,
  each unmapped. **Any failure refuses the create and stores nothing:** "Please check your access
  token" when the account request fails, "Invalid access token provided for Facebook." when it
  names no account, and an unhandled error when a later request fails (the request's transaction
  rolls back). `backend/` ports the functions and never calls them (`sync.py:249-325`). An update
  never fetches, upstream included.
- **`sync_leads`** (`US:lead_sync_source.py:56-69`): queued on the long queue; inline in upstream's
  developer mode. It does not ask whether the source is enabled. Answers nothing.
- **`retry_sync`** (`U:lead_syncing/doctype/failed_lead_sync_log/failed_lead_sync_log.py:25-40`):
  "Can't retry sync for this without source!" without a source; "Not implemented yet!" for a type
  other than Facebook; then the stored payload through the same one-lead step, raising instead of
  going on; on success the log's type becomes "Synced" and the answer is the CRM Lead. On failure
  the request rolls back, so the log is unchanged and no second one is kept.
- **Defaults, uniqueness, the "Duplicate" label:** PE-71, PE-72, PE-73.

### 3.5 WhatsApp

**WhatsApp Message** (`B:models/whatsapp.py:47-99`), hash-named, oldest first: `type` (Incoming,
Outgoing; Outgoing), `from`, `to`, `message`, `content_type` ("text"), `message_type` (Manual,
Template, Automated; Manual), `attach`, `status` ("", Queued, Sent, Delivered, Read, Failed),
`message_id` ("", the provider's id), `is_reply`, `reply_to_message_id`, `template`,
`use_template`, `template_parameters`, `template_header_parameters`, `reference_doctype`,
`reference_name` (a dynamic link, FINDINGS 76).

**Two doors, two rules** (B1-2, B3a):

- **The resource defers to the message's record** (`B:permissions/attachments.py:55-190`): read on
  the record to read, **write** on it to write, create or delete; a message with no record is open;
  one whose record does not exist is refused; Administrator passes. A PATCH that moves a message
  re-checks the destination ("Not permitted to move WhatsApp Message there", 403,
  `frappe_core/views.py:110-147`).
- **The conversation paths need a CRM role and only read on the record** (upstream the same: it
  inserts with `ignore_permissions`, `U:api/whatsapp.py:255-343`).

| Caller | Conversation, upstream | Conversation, `backend/` | Conversation, v2 | Resource, `backend/` and v2 |
|---|---|---|---|---|
| no CRM role | refused | refused | refused | the record's rule decides |
| Sales User, Sales Manager, System Manager | the role passes; read on the record is still asked | same | same | the record's rule decides |
| Administrator by name | passes (Frappe gives it every role) | the name alone does not pass; a default-seeded one passes as a System Manager | passes (PE-74); read is still asked, which Administrator has | always passes |

The screen uses the conversation paths only (`Activities.vue:547-555`, `:603-614`); the resource is
reached by a hand-made request. Upstream's CRM adds the resource rights for Sales User and Sales
Manager (`U:api/whatsapp.py:370-383`); its System Manager right comes from `frappe_whatsapp`'s own
role table, which this repository does not hold.

**The six paths** (`B:integrations/whatsapp/api.py`), each check in its order:

| Path | Checks | Answer |
|---|---|---|
| `is_whatsapp_enabled` (`:99`), `is_whatsapp_installed` (`:104`) | any signed-in account, nothing else | the flag, a bool |
| `get_whatsapp_messages(reference_doctype, reference_name)` (`:117-162`) | role → the record exists → read on it; for a deal with a lead, the lead exists → read on the lead | the rows (below). **Not** gated by the flag: the history stays readable |
| `create_whatsapp_message(reference_doctype, reference_name, message, to, attach, reply_to, content_type)` (`:189-230`) | flag → role → the record exists → read on it; with `reply_to`: that message exists → read on it → its record exists → read on that | a new Outgoing row (`message or attach`); a reply sets `is_reply` and `reply_to_message_id`; its name |
| `send_whatsapp_template(reference_doctype, reference_name, template, to)` (`:233-251`) | flag → role → the record exists → read on it | a Template row, message "Template message"; its name |
| `react_on_whatsapp_message(emoji, reply_to_name)` (`:254-288`) | flag → role → the message exists → read on it → its record exists → read on that | a "reaction" row to the other party's number; its name |

The sentences: role, 403 "Only sales users can access WhatsApp features."; flag, 403 "WhatsApp is
not enabled for this deployment."; record, 404 "Reference document {0} {1} does not exist." and 403
"Not permitted to access reference document {0} {1}."; message, 404 "Referenced WhatsApp message
does not exist." and 403 "Not permitted to access the referenced WhatsApp message.". Every 403 has
the title "Not Permitted".

**The rows:** the lead's messages first for a deal, each thread by creation; the nineteen stored
fields (`:33-39`); reactions left out; `reply_to_message` and `reply_to_from` on a row whose
`reply_to_message_id` names another row's `message_id`.

**On create** (`B:integrations/whatsapp/signals.py`): a blank reference is resolved from the number
(`from` when Incoming, else `to`; a failure is logged and the message kept); `whatsapp_message`
`{reference_doctype, reference_name}` is broadcast; an Incoming message with a record notifies each
assignee.

**Nothing is sent.** `provider.send_message` raises `NotImplementedError` and nothing calls it
(`B:integrations/whatsapp/provider.py:41-50`): upstream's sending, its accounts and its WhatsApp
Templates live in the separate `frappe_whatsapp` app, which is not ported (PROGRESS_PHASE_7 `:93`,
`:193`). So a message written in the tab is stored and shown with no delivery mark, and reaches
nobody.

## 4. Must not be lost

- **Off by default:** nothing imports a provider SDK; every outbound call has a timeout; with a flag
  off nothing of that integration leaves the machine and its actions refuse. Stored records stay
  readable and savable under their own rules (§3.1).
- **Webhooks check the real request.** Twilio, all four, in this order, each 403 "Not Permitted":
  the stored `auth_token` ("Twilio configuration is missing"), the signature over the absolute URL
  Twilio called and the header ("Invalid Twilio signature"), then `AccountSid` ("Invalid Twilio
  account"), then, on `voice` only, `ApplicationSid` ("Invalid Twilio application")
  (`B:integrations/twilio/handler.py:83-100`). Exotel: the token in constant time, refused when
  none is set.
- **Settings are managers only, reads included.** Password fields (Twilio `api_secret`,
  `auth_token`; Exotel `api_token`; the two Facebook tokens) are sensitive and encrypted, never in
  a response, `fields`, `filters`, `or_filters`, `order_by`, `group_by`, `search/` or `value/`;
  restricted fields are visible only to the managers; `webhook_verify_token` stays plaintext at
  rest as `backend/` records it.
- **Webhook writes are saved as Guest,** passed explicitly (S16), as the old guest request
  stamped them.
- **A call log is keyed on the provider's call id,** so a webhook delivered twice writes one
  row; that is what makes retrying the call POST safe.
- **CRM Telephony Agent stays open to every CRM role** (S21); `set_default_calling_medium`
  writes only the caller's own row.
- **The lead-sync doctypes are managers only,** Failed Lead Sync Log (a person's details) and
  Facebook Lead Form included, through the resources and the two actions alike.
- **One bad lead never stops a batch, one bad source never stops the others,** and
  `last_synced_at` moves only after a whole batch.
- **Every synced lead has a `lead_owner`:** Administrator unless a mapped question names a user
  (UPSTREAM_BUGS #29, PE-84).
- **WhatsApp's two doors keep their two rules** (§3.5); the resource's destination re-check; a
  message's link blocks a delete and can be unlinked (`test_delete_link_check.py:97`, `:104`);
  history stays readable with the flag off.
- **The recorded divergences stand:** UPSTREAM_BUGS #22-#30 and #33 as `backend/` records them.

## 5. Design

- **Files:** the models in `V2:integrations/models.py` (the model guard wants them in the app's
  models module); `permissions.py`; one service module per provider (`telephony.py`, `twilio.py`,
  `exotel.py`, `facebook.py`, `whatsapp.py`); `serializers.py`, `views.py`, `urls.py`, `tasks.py`
  (the six beat entries and the two queued jobs' tasks). Each service takes `user=` (S16). Every
  sentence is a template under `_` (S27). The four flags go in `V2:config/settings/base.py`, off,
  and `.env.example` as `ENABLE_TWILIO`, `ENABLE_EXOTEL`, `ENABLE_FACEBOOK_LEAD_SYNC` and
  `ENABLE_WHATSAPP`; the test settings set them off and each test turns on its own.
- **The two telephony settings rows** are written blank by a data migration, as Administrator, since
  the settings resources create nothing (PE-1) and upstream's singles always exist;
  `restore_defaults` adds a missing one and changes none.
- **CRM Telephony Agent:** a CRM role on the list and the records (PE-91); its numbers kept in step
  (PE-92); a rename only to a user (PE-31).
- **`integrations.urls` is included before `sales.urls`** in `V2:config/urls.py`: the record routes
  take names with slashes, so `leads/<name>/whatsapp-messages/` must be matched first (as
  `sales.urls` stands before `contacts.urls` for `linked-deals/`).

**Credentials (PE-69).** A sensitive encrypted field alone does not make a field writable (the
shared serializer removes sensitive fields, `V2:core/serializers.py:67-70`); each resource needs
its own write-only serializer fields, as `EmailAccountSerializer` has
(`V2:configuration/serializers.py:116-154`), reached only after the rule admits the caller.
It covers Twilio `auth_token` and `api_secret`, Exotel `api_token`, and **Lead Sync Source
`access_token`** (on create and PATCH). An empty value or null keeps the stored one, which the
lead-sync screen relies on: it sends the whole source back with an empty token
(`LeadSyncSourceForm.vue:249-316`). The 140-character refusal is the two phone settings' only: Meta's tokens are
longer, and both `backend/`'s column and Frappe's Password column are unbounded text (version-15
`frappe/database/postgres/database.py:151`). **A Facebook Page's token is written by the fetch
alone**; one sent to `facebook-pages/` is dropped, as `backend/` drops it.

**The webhook contract** (A-196). Twilio's four are POST, form-encoded, `AllowAny` with no
authentication classes (v2 has JWT only, `V2:config/settings/base.py:109-115`, so no session or
CSRF); another body is 415 (`temp` A-207). The signature is computed over the absolute URL as Twilio called it (the
`/api/v1/webhooks/.../` path with its trailing slash and any query string) followed by the POST
form fields sorted by key (not query fields, not JSON), with the header read from the request, the
decrypted `auth_token` and `hmac.compare_digest`. Exotel's takes GET and POST, `key` in the query string
only (`temp` A-207): an incoming call is reported by GET with the event in the query string, by the
Passthru applet and by the Connect applet's popup (support.exotel.com, articles 48283 and 48284), a
placed call's progress by POST, multipart by default or JSON (developer.exotel.com, status-callback).
The event is the query string, with the body over it on POST, each value as it was sent (PE-98); the key is checked before a body is read. The server's request
lines are written with that `key` as `[REDACTED]` (`integrations/request_log.py`). Each webhook service saves as Guest, passed explicitly to the save
and to `resolve_and_link`; the authenticated routes save as the caller.

**Behind a proxy** (PE-90). int-2 documents that Twilio's
signature needs the scheme and host Twilio used, and adds
`SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")` only when `TRUST_PROXY_SSL_HEADER`
is on in the environment: off by default, for a deployment whose proxy always sets that header
itself. Twilio drops a port from an `https` voice address before signing it, so the public address
is best on 443 (twilio.com/docs/usage/security).

**The Twilio account (PE-78).** With `ENABLE_TWILIO` on and an `account_sid` in the row after the
PATCH, saving the settings does what upstream's save does
(`U:fcrm/doctype/crm_twilio_settings/crm_twilio_settings.py:32-125`), in one transaction:

1. Fetch the account with the SID and the decrypted token; any failure is 417 "Invalid Account SID
   or Auth Token.".
2. Save the row.
3. When `api_key` or `api_secret` is missing, or the SID changed: create an API key named "Frappe
   CRM" and store its SID and secret; a failure is 417 "Twilio API credential creation error.".
4. Take the TwiML app named `app_name`, else the one named "Frappe CRM", else create "Frappe CRM"
   with a POST voice URL of `SITE_URL` + `/api/v1/webhooks/twilio/voice/`; store its SID as
   `twiml_sid` and its name as `app_name`.
5. `fetch_applications`: check the account again as in step 1, then store the names of the
   account's apps in `twilio_apps`, comma-separated.

The application is asked for by name, as upstream, the settings' one first and then "Frappe CRM", and
its `friendly_name` is compared here too, because Twilio's page does not say how its filter matches.
The names are then listed in one page of 1,000, as many as an account may hold, so `twilio_apps` is a
text column. What the setup stores is a second history row.

**A failure rolls the row back, not Twilio:** an API key or an app already created there stays, and
the next save makes a new key if the row still has none. Only steps 1, 3 and 5's account check carry
those two sentences; a failed request for the apps is not translated, as upstream, and answers 500.
The two creations are sent once (`attempts=1`), since a repeat would make a second one. An app that
already exists keeps its voice URL, as upstream, so an app made by the old backend is pointed at the
new URL by hand (§9). **With the flag off, or the SID blank, the PATCH only stores** (`backend/`'s
answer; upstream refuses a blank SID at step 1, and §3.2.1 keeps blanks accepted).
`POST twilio-settings/fetch-applications/` is step 5; with the flag off it answers 417 "Twilio
configuration is missing", the sentence the old client uses. The REST paths (`Keys.json`,
`Applications.json`, `Accounts/{sid}.json`) are the ones behind the SDK calls upstream makes
(twilio.com/docs/iam/api-keys/key-resource-v2010, usage/api/applications, iam/api/account).

**The call status on the call screen (PE-79).** `update_call_status_info`, after the log is
written and `twilio_call_status` published, sends the same six fields to Twilio as a
`user_defined_message` on the parent call (`U:integrations/twilio/api.py:168-182`), which the
call screen listens for (`TwilioCallUI.vue:395-404`): `POST
.../Calls/{call}/UserDefinedMessages.json`, the form field `Content`
(twilio.com/docs/voice/api/userdefinedmessage-resource). Sent once. Upstream answers an error when it
fails; v2 logs it and answers `{"ok": true}`, because the status is already stored and an error
would make Twilio report the webhook as failed.

**Facebook.**

- **Create** (`POST lead-sync-sources/`): the create rule, the serializer, then `validate` (PE-72),
  so a refused source sends nothing. With the flag on, type Facebook and a token: the fetch
  (PE-77), all requests first, then one transaction stores the new pages, forms, questions and the
  source; each list is read to its last page. With the flag off the source is stored and nothing is
  fetched. The account request's two
  refusals are 417 with their sentences. A later request's failure is not translated, as upstream:
  500, the server's plain error page, nothing stored.
- **The form is unique** (PE-72): first, for a source being saved **enabled** whose form another
  **enabled** source uses, the old sentence; then, for any other source on a used form, 417,
  `UniqueValidationError`, "Facebook Lead Form must be unique" (version-15 `frappe/model/base_document.py:669-672`), instead of v2's generic 409. A blank form
  is stored as null, so any number of sources may have none.
- **`sync/`** (PE-76): managers (403), then the flag (403 "Facebook lead sync is not enabled for this
  deployment.", title "Not Permitted", the WhatsApp sentence's twin), then "Please select a lead
  gen form before syncing!" (417; upstream's developer mode answers it, its queued job only logs
  it), then `integrations.sync_lead_source(source, user_name)` queued on `long`; the answer is
  null. **Always queued:** v2 has no developer mode, so upstream's inline run, and the errors it
  shows on screen, are what is lost; the eager test setting runs it inline. Not gated by the
  source's `enabled`, as upstream. The job re-resolves its user (PE-6) and stops when they are gone,
  disabled or no longer a manager, when the source is gone, or when the flag is off; otherwise it is
  §3.4's "One source".
- **`retry/`** (PE-76): managers, the flag, the two refusals (417), then, without asking for the form
  (upstream does not), the one-lead step in one transaction with the log set to "Synced"; the answer is the
  CRM Lead, through its serializer. On a failure everything rolls back and the log is unchanged:
  the lead's own refusal as the lead resource answers it, or, for a duplicate, 417 with `exc_type`
  `DuplicateLeadError` and no sentence of its own (upstream raises it without one, and the error
  body then says "Internal Server Error", as upstream's screen does).
- **Who saves what** (PE-87): the scheduled jobs save as Administrator, `sync/` and `retry/` as the
  caller. `lead_owner` does not depend on it.
- **A lead is written through `CRMLeadSerializer`** (PE-84), so an answer mapped to a Link field is
  resolved to its record, and one naming no record is the serializer's refusal, logged as that
  lead's Failure. `source` is always "Facebook", as upstream (`US:facebook.py:41-58`). A mapped
  `lead_owner` wins over the Administrator default (upstream sets none, so the mapped one stands).
  The lead's own save hooks run as before.
- **No lead is passed over:** a later page that fails fails the source, with nothing of that run
  written (PE-96), and `last_synced_at` becomes the time just before the request (PE-97).
- **The insert's unique failure is "Duplicate"** (PE-73): the database's unique violation, not every
  integrity error.
- **The Graph client** sends a source's token to `graph.facebook.com` only (PE-89): a `paging.next`
  on any other host is not requested, and the source fails as it does on a refused request.

**WhatsApp.**

- **The create hooks run from `WhatsAppMessage.save`** (a direct call, rule 13), so the routes and
  the resource share them: resolve a blank reference, save, notify (PE-70), and, on commit, broadcast
  `whatsapp_message`.
- **PE-68, the rows.** The nineteen stored fields, plus upstream's nine where they apply
  (`U:api/whatsapp.py:186-252`); the old-only `reply_to_message` goes.

  | Key | On which rows | Value |
  |---|---|---|
  | `from_name` | every row | "You" when `from` is blank; else the other party's name: a lead's first and last name; a deal's primary contact's full name or mobile number, or, with no contacts, its `lead_name` |
  | `reaction` | a row reacted to | the newest reaction's emoji |
  | `reply_message` | a reply whose original is in the list | the original's message, or its template for a Template |
  | `header`, `footer` | the same replies | the original's, "" here: WhatsApp Templates are not ported |
  | `reply_to`, `reply_to_type` | the same replies | the original's name and type |
  | `reply_to_from` | the same replies | "You" when the original's `from` is blank, else the reply's own record's name, as upstream |
  | `template_name`, and a Template row's own `header`, `footer` | none | upstream fills them from WhatsApp Templates; a Template row keeps its `template` as sent |

  Names are read once per record, not once per row.
- **PE-85, replies and reactions without a provider id.** Upstream links on `message_id`, which Meta
  assigns on sending; with none, upstream matches the first row that has none, and `backend/`
  matches nothing (`B:integrations/whatsapp/api.py:176-186`). Nothing sends here, so every message
  written in the tab has none. v2 stores `message_id`, or the message's name when that is blank, in
  `reply_to_message_id`, and looks an original up by either, **among the rows already collected for
  this record** (and a deal's lead), never in the whole table. Nothing is written into `message_id`
  itself, so a provider could fill it later.
- **Missing inputs (PE-86):** a request without the key `template` or `to` on a template, or `emoji`
  on a reaction, is 417 "template is required", "to is required", "emoji is required", before the
  flag and the access checks, where the old call failed when its inputs were bound. A key sent
  empty goes on as before.

**Routes** (S25; PORT_MAP's New route column, written with this spec). The webhooks move under
`webhooks/` (S25 (6)), which means updating each provider's console (the TwiML App and number URLs,
Exotel's callback) and the Exotel status callback URL `make_a_call` builds:

| Old | New route |
|---|---|
| CRM Twilio Settings, CRM Exotel Settings | `GET`, `PATCH /api/v1/twilio-settings/`, `exotel-settings/`; `value/` (singletons, S25 (3)) |
| CRM Telephony Agent | `GET`, `POST /api/v1/telephony-agents/`; `GET`, `PATCH`, `DELETE .../<name>/`; `value/`, `search/`, `permissions/`, `upload/`, `delete-attachment/`, `assigned-users/`; `POST .../<name>/rename/`, which sets `user` to the new name (PE-31 names this unit for it; A-196) |
| Twilio "Refresh Apps" (`fetch_applications`, a document method) | `POST /api/v1/twilio-settings/fetch-applications/` (PE-78), managers only; answers null |
| Facebook Page, Facebook Lead Form, Lead Sync Source, Failed Lead Sync Log | `facebook-pages/`, `facebook-lead-forms/`, `lead-sync-sources/`, `failed-lead-sync-logs/`, the same document actions; `rename/` on the last three (upstream's `allow_rename`, PE-24; a form's `id` follows its name, PE-31) |
| `sync_leads`, `retry_sync` (document methods) | `POST /api/v1/lead-sync-sources/<name>/sync/`, `POST /api/v1/failed-lead-sync-logs/<name>/retry/` (PE-76) |
| WhatsApp Message | `whatsapp-messages/`, the same document actions, no `rename/`, the destination re-check on PATCH |
| `is_call_integration_enabled` | `GET /api/v1/telephony/integrations/` |
| `set_default_calling_medium` | `POST /api/v1/telephony/default-medium/` (`medium` in the body) |
| `twilio.api.is_enabled`, `generate_access_token` | `GET /api/v1/telephony/twilio/enabled/`, `POST /api/v1/telephony/twilio/access-token/` |
| `exotel.handler.is_integration_enabled`, `make_a_call` | `GET /api/v1/telephony/exotel/enabled/`; `POST /api/v1/telephony/exotel/calls/` (`to_number`, `from_number`, `caller_id` in the body; the last two optional) |
| `voice`, `twilio_incoming_call_handler`, `update_recording_info`, `update_call_status_info` | `POST /api/v1/webhooks/twilio/voice/`, `.../incoming-call/`, `.../recording/`, `.../call-status/` (form-encoded; `X-Twilio-Signature`); GET 405 |
| `exotel.handler.handle_request` | `GET`, `POST /api/v1/webhooks/exotel/?key=<token>` (the event in the query string, or in the body); a `key` in the body is not read |
| `is_whatsapp_enabled`, `is_whatsapp_installed` | `GET /api/v1/whatsapp/enabled/`, `installed/` |
| `get_whatsapp_messages`, `create_whatsapp_message` | `GET`, `POST /api/v1/leads/<name>/whatsapp-messages/` and `deals/<name>/whatsapp-messages/` (body: `message`, `to`, `attach`, `reply_to`, `content_type`). The old paths took any doctype (PE-88) |
| `send_whatsapp_template` | `POST /api/v1/leads/<name>/whatsapp-template/`, `deals/<name>/whatsapp-template/` (body: `template`, `to`) |
| `react_on_whatsapp_message` | `POST /api/v1/whatsapp-messages/<name>/react/` (`reply_to_name` in the URL; body: `emoji`) |
| `get_recording_url` (not in `backend/`; PE-82) | `GET /private/files/call-recordings/<call log>/`, outside `/api/v1/` |

**The recording route (PE-82).** In order: the caller, as a private file finds them (403 "You don't
have permission to access this file" without one); the call log (404 "Call log not found"); its read
rule, `CRMCallLogViewSet.has_object_rule` (403 "No permission for CRM Call Log <name>", title "Not
Permitted", for an account with no CRM role); then upstream's fetch (`U:integrations/api.py:168-299`):
only `http` and `https`; every hop's host resolved, refused unless each address is public, and the
connection pinned to the checked address; at most five fetches, so four redirects followed and a
fifth refused; the provider's credentials sent on the first fetch only, and only to the provider's own
host over HTTPS (Twilio `api.twilio.com`; Exotel the settings' `subdomain` or a host under
`exotel.com` or `exotel.in`); the machine's proxy and `.netrc` settings left out; 30 seconds; the browser's
`Range` passed on and the body streamed with `Accept-Ranges`, `Content-Length` and
`Content-Range`. The type is the provider's when it is `audio/...` or `video/...`, else `audio/mpeg`,
with `X-Content-Type-Options: nosniff`. 404 "Recording URL not found", for a call with none and for a
provider that refuses or cannot be reached (logged with the call's name); 417 "Invalid recording URL", "Recording URL is not
allowed", "Too many redirects while fetching recording". `recording_url_path` becomes this path.
**Why outside `/api/v1/`:** both players are `<audio :src>` elements (`AudioPlayer.vue:72-75`),
which send no bearer header, and the cookie the frontend keeps for such elements is scoped to
`/private/files` (`auth/tokens.js:49-62`). Under that path the route authenticates exactly as a
private file does (`V2:activities/file_views.py:authenticated_user`) and the unchanged screen
plays; under `/api/v1/` it would answer 401. Its pattern stands before the private-file one.

**The resource fields** (rule 10): each resource returns, filters, orders and groups
`DOCUMENT_FIELDS` plus its concrete columns less the sensitive ones, the restricted ones per
caller, as `backend/` exposes them (`frappe_core/serializers.py:244-271`).

## 6. Tests to port (S14)

None of this unit's API is in `test_phase3_endpoints.py`. Most of the old tests call
internals; they are written again against v2's services with their expected values unchanged.

| File | Tests | Over HTTP | Milestone |
|---|---|---|---|
| `test_settings_access.py` | 16; the 10 telephony at `:72`, `:77`, `:84`, `:98`, `:114`, `:188`, `:203`, `:208`, `:216`, `:231` | yes: the settings resources, `get_single_value`, `set_value` | int-1 |
| `test_integration_isolation.py` | 6; five remaining (`:106-120` already carried by ACTIVITIES), without ERPNext's flag | no | int-1 |
| `test_twilio.py` | 35 | 3 (`:238`, `:253`, `:276`; the old one sends JSON, v2's send form fields) | int-2 |
| `test_telephony_shared.py` | 24; the four `record_call` at `:221`, `:230`, `:252`, `:272` (to `:286`) | no | int-2 |
| `test_exotel.py` | 32 | no | int-3 |
| `test_facebook_lead_sync.py` | 28 (`:114` to `:555`); **`:555` (a disabled source may share a form) inverted under PE-72**; the failure log of a database duplicate under PE-73 | no | int-5 (`:486-555`), int-6 |
| `test_phase5_async.py` | Facebook `:94`, `:216`, `:225` | no | int-6 |
| `test_whatsapp.py` | 33 (`:82` to `:449`), less `:91`, `:101`, `:106`, which test a provider stand-in v2 does not have; `:223` (a reply's preview) with PE-68's keys; `:424` (the notification's fields) under PE-70 | no | int-7 |
| `test_delete_link_check.py` | `:97`, `:104` | yes | int-7 |
| `test_phase7_review_fixes.py` | telephony `:50`, `:84`, `:94`, `:104`, `:133`, `:150`, `:165`; WhatsApp `:201`, `:213`, `:222`, `:238`; the lead's unique constraint `:341`, `:367`, `:387` (no v2 test has them yet) | no | int-1, int-2, int-7, int-6 |
| `test_client_get_value.py` | the Twilio singleton row-rule case `:81-93` | yes | int-1 |
| `test_singleton_names.py` | the Twilio singleton's name `:21-24` | no | int-1 |
| `test_route_surface_review.py` | the reviewed-open Telephony Agent case `:187-200` | yes | int-1 |
| `test_permissions.py`, `test_credential_fields.py`, `test_version_retention.py`, `test_crm_models.py`, `test_route_surface.py:121-205` | the integration rows | no | by area; rule-set rows superseded by the guards (named at each milestone) |
| ACCOUNTS: `is_telephony_agent` | new (`B:api/session.py:105`, `:124`) | yes | int-1 |
| **Not ported (PE-83):** `test_erpnext.py` (34) and the ERPNext cases of `test_phase5_async.py`, `test_phase6_realtime.py`, `test_phase7_review_fixes.py`, `test_reference_doctype_search.py:33-36` | | | — |

**New, per exception:** PE-67's transport; PE-69 on the four credentials, empty and null included;
PE-75 with real Twilio strings; Guest stamps on webhook writes; PE-78's four steps, each step's
failure leaving the row unchanged, the flag off and the blank SID; PE-79's message, and its failure
answering ok; PE-76's answers, its states and the rolled-back retry; PE-77's storage, its three
failures storing nothing, the flag off; PE-68's table; PE-85; PE-86; PE-82's hops.

**The matrix** (LESSONS 4), on every route a milestone adds: no CRM role, Sales User, Sales
Manager, System Manager only, Administrator by name with no groups; for WhatsApp also a hierarchy
manager, a sibling, and Open, Closed and Cancelled assignees of the record, and a caller who may
read but not write it, at both doors; a visible and a hidden record per caller on lists. Webhooks: a
real signed, form-encoded POST (the URL as the test client calls it, trailing slash included), a
wrong signature, a missing header, a query field added after signing, GET, the integration off.
Outbound calls faked at `core/http.py`'s session; **a test fails if anything reaches the network**.
Test data built once per module where a test needs many callers (A-189).

## 7. Milestones

| Milestone | Holds | Proof |
|---|---|---|
| int-0 | this spec, PORT_MAP routes, README, the PEs in the register | PORT_MAP readers |
| int-1 | the four flags in both settings files and `.env.example`; the Twilio and Exotel settings (PE-69); CRM Telephony Agent, its phones, `rename/`; `telephony/integrations/`, `default-medium/`, the two `enabled/`; `is_telephony_agent`; their migration | `test_settings_access.py` telephony, `test_integration_isolation.py`, `test_client_get_value.py:81-93`, `test_singleton_names.py:21-24`, `test_route_surface_review.py:187-200`, the matrix |
| int-2 | Twilio calls: `access-token/`, the four webhooks (PE-67, PE-75, Guest), `record_call`, `twilio_call_status`, the status message (PE-79), the proxy opt-in (PE-90) | `test_twilio.py`, `test_telephony_shared.py:221-286` |
| int-3 | Exotel: `calls/`, the webhook, `exotel_call` | `test_exotel.py` |
| int-4 | the Twilio account: the save's five steps and `fetch-applications/` (PE-78) | new cases |
| int-5 | Facebook: the four resources and their migration, the defaults, the checks, the token, the fetch on create (PE-69, PE-71, PE-72, PE-77) | `test_facebook_lead_sync.py:486-555`, the matrix |
| int-6 | Facebook: the six beat entries, the job, `sync/`, `retry/` (PE-73, PE-76, PE-84, PE-87, PE-89) | the rest of `test_facebook_lead_sync.py`, `test_phase5_async.py` |
| int-7 | WhatsApp: the resource and its migration, `integrations.urls` moved before `sales.urls`, the six paths, the hooks, the delete-link cases (PE-68, PE-70, PE-74, PE-85, PE-86, PE-88) | `test_whatsapp.py`, `test_delete_link_check.py:97`, `:104` |
| int-8 | `.http` `12` 0.4-0.7, 2.1-3.4, 3.8-4.2 against v2: the singleton create and delete blocks (2.2, 2.14, 3.1, 4.1, 4.2) expect 405, as CONFIGURATION did (PE-1; `V2:specs/CONFIGURATION.md:841-847`), and 2.2a, 3.1a, 4.1a and 4.2a, added, write by PATCH what they created and blank what they deleted; the ERPNext blocks (0.8, 0.9, 3.5-3.7, 4.3) left out under PE-83 | the runner |
| int-9 | the recording route and `recording_url_path` (PE-82) | upstream's pinning and redirect cases; AS_BUILT and README closed |

**The guards a milestone updates** (`V2:tests/guards/`): every milestone with a route,
`test_route_map.py` through its PORT_MAP rows; with a resource (int-1, int-5, int-7),
`test_model_fields.py`, `test_resource_access.py`, `test_upload_opt_in.py`, `test_link_scan_rules.py`,
`test_field_meta_columns.py`, `test_metadata_names_no_hidden_field.py` and
`tests/test_upload_resources.py`'s list; with a service that reads a model directly,
`test_direct_model_access.py`; with WhatsApp's dynamic link (int-7),
`test_dynamic_link_declarations.py`; `test_write_stamps.py` wherever a service saves.

Each milestone writes its own AS_BUILT paragraph. One review each for int-1 and int-2; int-3 with
int-4, int-5 with int-6, int-7 with int-8 may share one (LESSONS 36).

## 8. Parity exceptions

Each is written out in `V2:docs/PARITY_EXCEPTIONS.md` with the old answer, the new one and the reason.

| # | What | Milestone |
|---|---|---|
| PE-67 | Twilio's call webhooks answer TwiML as `text/xml` | int-2 |
| PE-68 | the WhatsApp rows carry the keys the screen reads | int-7 |
| PE-69 | four credentials are stored when sent | int-1, int-5 |
| PE-70 | WhatsApp notifications go through the notification service | int-7 |
| PE-71 | Lead Sync Source's and Failed Lead Sync Log's defaults | int-5 |
| PE-72 | one source per Facebook Lead Form | int-5 |
| PE-73 | a lead the database already holds is logged "Duplicate" | int-6 |
| PE-74 | Administrator by name passes WhatsApp's role check | int-7 |
| PE-75 | Twilio's call times are converted | int-2 |
| PE-76 | `sync/` and `retry/` | int-6 |
| PE-77 | a new source fetches its pages and forms | int-5 |
| PE-78 | saving the Twilio settings sets the account up | int-4 |
| PE-79 | the call status is also sent to the call | int-2 |
| PE-82 | the call recording route | int-9 |
| PE-83 | ERPNext is not built | int-0 |
| PE-84 | a synced lead resolves its Link answers | int-6 |
| PE-85 | WhatsApp replies and reactions without a provider id | int-7 |
| PE-86 | missing WhatsApp inputs are named | int-7 |
| PE-87 | the scheduled sync writes as Administrator | int-6 |
| PE-88 | WhatsApp conversations on leads and deals only | int-7 |
| PE-89 | Facebook paging stays on Facebook's host | int-6 |
| PE-90 | the proxy opt-in for Twilio's signature address | int-2 |
| PE-91 | CRM Telephony Agent needs a CRM role | int-1 |
| PE-92 | an agent's number and its phone table stay in step | int-1 |
| PE-93 | `default-medium/` names a missing `medium` | int-1 |
| PE-94 | a provider's call by Administrator keeps its caller | int-2, int-3 |
| PE-95 | `telephony/exotel/calls/` names a missing `to_number` | int-3 |
| PE-96 | a later page that fails fails the Facebook sync | int-6 |
| PE-97 | the next Facebook sync starts where this one asked | int-6 |
| PE-98 | an Exotel event's values stay as they were sent | int-3 |

**Kept as `backend/` (recorded here, no PE):**

- Telephony (A2-6, A-196): the deployment flag on top of the row (§3.1); Twilio's signature
  check before the SID checks; the TwiML content (`record-from-answer-dual` /
  `do-not-record`, `B:integrations/twilio/client.py:159-205`; upstream passes the boolean to
  the SDK, `U:integrations/twilio/twilio_handler.py:76-113`); both reference columns and the
  Dynamic Link on a new call log (upstream adds the link only,
  `U:fcrm/doctype/crm_call_log/crm_call_log.py:135-139`); Exotel's `medium` left blank
  (upstream writes the provider number, `U:integrations/exotel/handler.py:49-56`, `:118-125`);
  a failed Twilio fetch still updates the log (upstream answers "Call log not found");
  `key` removed before Exotel's broadcast (upstream publishes everything); the webhooks'
  `{"ok": ...}` bodies (upstream `{}`); `is_enabled` as a bool (upstream 0/1); Exotel's update
  keeping earlier non-empty values and the outgoing status mapping (`busy` → `Ringing`,
  UPSTREAM_BUGS #26); Exotel's own failure sentences; no Integration Request log; Twilio
  ringing the agent's `mobile_no`, and no logged-in check (PROGRESS_PHASE_7 `:95-100`); the
  fields of §3.2.1.
- The Exotel webhook: the old dispatcher also took a `key` in the body
  (`frappe_core/method_views.py:31-35`, `:77-88`); v2 reads it from the query string only, where
  Exotel puts it. An input change, recorded in the route map.
- Facebook: the flag; the token in a header; every page of leads read; blanks accepted where
  upstream marks a field required (`type`, `access_token`, the form's `page`, a question's `key`);
  `last_synced_at` and the log's fields writable by a manager; sources and forms ordered by name
  (upstream newest first); deleting a source deletes its logs; a tolerated payload with no answer
  list.
- WhatsApp: the flag on the three writes, and `is_whatsapp_enabled` / `installed` answering the flag
  (upstream reads its WhatsApp Settings); the reference resolved only on create when blank
  (asserted, `test_whatsapp.py:396`; upstream overwrites it on every save); the broadcast and the
  notification on create only; rows oldest first (upstream's default order; the screen sorts).

## 9. After the build, by hand

- **The provider consoles:** whoever runs each account points the TwiML App, the Twilio number URLs
  and Exotel's callback at the new routes when they move. An app the old backend made keeps its old
  voice URL until then.
- **Access logs outside the application:** a reverse proxy's, and daphne's own when it is started on its
  command line (`--access-log`, or its console output), write the whole address. Each needs the same
  redaction of `key` on `/api/v1/webhooks/exotel/`.
- **The frontend** keeps calling the old URLs until it moves to v2 (REBUILD_PLAN S4).
- **Sending WhatsApp messages** would be its own unit: a provider, its accounts and its templates.
