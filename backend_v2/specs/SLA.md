# SLA — service level agreements and response deadlines

**Status: Done (merged 2 Dec 2026, PRs #113 to #115; `temp` A-109 spec check, A-111 spec review, A-112).**
Written from `backend/` at
`django-rebuild` `959e8aa`; upstream read at the port's base (`CRM\crm`, tag `port-base`).
Paths are from the repository root.

## 1. Scope

App `sla`. The `PORT_MAP.md` rows under **SLA**, plus one moved in from SALES:

- **Routed doctypes:** CRM Service Level Agreement (ruled: managers only), CRM Holiday List
  (reviewed-open), and **CRM Communication Status** (reviewed-open; moved from SALES, DECISIONS
  81, flagged for the owner: the priority row is a PROTECT link to it, and SLA is built first).
- **Child tables:** CRM Service Day (`working_hours`), CRM Service Level Priority (`priorities`),
  CRM Holiday (`holidays`), and CRM Rolling Response Time, whose parents are Lead and Deal
  (polymorphic: the model is here; each parent declares it, §5).
- **The engine** (`sla/engine.py`): which agreement applies to a record, and what it writes on
  it: `sla_creation`, `response_by`, first and last response times, `sla_status`, rolling
  responses.
- **The SLA fields mixin** (`sla/models.py`, abstract): the nine SLA columns Lead and Deal share,
  with the full-save seams `set_sla` and `apply_sla`. SALES puts it on Lead and Deal.

**No method paths.** The Vue screens use only the generic resource calls: list
(`SlaConfig.vue:15-17`, `SlaHolidays.vue:194-196`, and Communication Status at
`SlaPriorityList.vue:141-146`), get (`SlaPolicyView.vue:281-284`, `SlaPolicyList.vue:202-205`),
insert (`SlaPolicyList.vue:209-210`, `SlaPolicyView.vue:410`), set_value, delete, and rename
(`SlaPolicyView.vue:438-445`). Holiday lists are edited in upstream's Desk form; the Vue screen
lists their names only.

## 2. Depends on

FOUNDATION; SHARED_ACTIONS (`core/conditions.py`, `RenameMixin`); CONFIGURATION (the quick filter
row `configuration/quick_filters.py:31` already names `sla_name`; System Settings' date format).

## 3. What the old backend does

### The models (`crm_app/models/sla.py`, `models/taxonomy.py:104-110`)

- **CRM Holiday List** (`sla.py:34-46`): `holiday_list_name` (the name), `from_date`,
  `to_date`, `total_holidays`, `weekly_off`. No controller logic at all.
- **CRM Holiday** (`:49-65`): `date`, `weekly_off`, `description` (required); parent FK, CASCADE.
- **CRM Service Level Agreement** (`:68-133`): `sla_name` (the name), `enabled`, `default`,
  `condition` (code: stored, never run), `condition_json`, `apply_on` (a Link to DocType),
  `start_date`, `end_date`, `holiday_list` (PROTECT), `rolling_responses`. On a full save:
  - `validate_default` (`:95-104`): "Default Service Level Agreement already exists for
    {apply_on}" (upstream `crm_service_level_agreement.py:53-63`).
  - `validate_condition` (`:106-127`): a malformed `condition_json` → "The Condition
    '{condition}' is invalid: {error}" (upstream `:65-72`); a `condition` with no
    `condition_json` → the code-only message (`:70-73`, the old port's decision, FINDINGS 80);
    an empty JSON returns early; otherwise `registry.get_model(apply_on)` builds a blank
    document and evaluates the JSON on it. An `apply_on` with no model raises
    `DocTypeNotFound` there (`registry.py:211`): 404 `DoesNotExistError`, "DocType {apply_on}
    not found" (`registry.py:32-49`), not wrapped as the condition message.
  - A partial save (`update_fields`) skips both, as Frappe's `db_set` does.
  - Upstream's client-side check that one priority is the default
    (`crm_service_level_agreement.js:20`) is not ported, in `backend/` or here.
- **CRM Service Day** (`:136-152`): `workday`, `start_time`, `end_time`.
- **CRM Service Level Priority** (`:155-174`): `default_priority`, `priority` (Link to CRM
  Communication Status, PROTECT), `first_response_time` (seconds).
- **CRM Rolling Response Time** (`:177-198`): polymorphic (`parenttype`, `parent`),
  `response_time`, `responded_on`, `status` (Fulfilled/Failed).
- **CRM Communication Status** (`taxonomy.py:104-110`): `status` (the name). Default rows
  `Open` and `Replied` (`setup.py:87`, `:438-445`).
- CRM Status Change Log sits in `sla.py` but is a SALES row in `PORT_MAP.md` (`:335`); it stays
  with SALES.

### The engine (`crm_app/sla.py`)

- **`get_sla(doc)`** (`:22-59`): enabled agreements for the doctype whose date window holds
  today (local date); if the record has a communication status, only agreements with a
  priority row for it; no ordering (the model's `-modified` cleared), then defaults last
  (stable); the first whose `condition_json` is empty or true wins. **Only `condition_json` is
  evaluated, as data; `condition` is never run.** A condition the evaluator refuses is logged at
  warning and treated as no match (one stale policy can't block every save).
- **`SLAEngine.apply(doc)`** (`:106-111`): `handle_creation`, `handle_communication_status`,
  `handle_targets`, `handle_sla_status`, `handle_rolling_sla_status`, each a line-for-line port
  of upstream `:74-212`.
- **`calc_time`** (`:270-313`, upstream `:224-261`): business-hours arithmetic, keeping upstream's
  time-of-day quirk across skipped days (UPSTREAM_BUGS 56, *reproduce*) and returning no deadline
  where upstream loops forever (UPSTREAM_BUGS 57, `MAX_DAYS_SKIPPED = 3660`).
- **`calc_elapsed_time`** (`:315-339`): upstream's one-second sampling loop (`:263-293`) computed
  by intersecting daily work windows, same answer.
- Local-naive vs aware: `_convert_datetime` (`:62-74`) is the one boundary; `TIME_ZONE` decides.

### Where Lead and Deal call it (`crm_app/models/core_sales.py:163-260`, SALES)

`SLAFieldsMixin`: `validate_communication_status` (default `Open` when that row exists,
FINDINGS 92), `set_sla` (keep an explicit SLA, else `get_sla`; none found → clear
`first_responded_on` and `first_response_time`), `apply_sla`, and the savepoint around a full
update that may append a rolling-response row (`_sla_save_needs_transaction`). Lead selects at
`:684` and applies at `:694`; Deal selects at `:1008` and applies at `:1028`. All are skipped on a
partial save.

### Who may do what (`crm_app/permissions/metadata_docs.py:135-158`)

- **CRM Service Level Agreement:** Administrator, System Manager and Sales Manager do everything,
  reads included (`:140`, `:154`); every other user's list is empty and every single-record
  action is refused (upstream's role table has no Sales User row,
  `crm_service_level_agreement.json:143-167`). The engine reads agreements through the model, so
  a Sales User's lead save still picks one (`test_route_surface_review.py:114`).
- **CRM Holiday List, CRM Communication Status:** no rule registered; reviewed-open reference
  data (`test_route_surface.py:51-52`).
- Children are inline only; `/api/resource/CRM Holiday` is a 404 (`test_crm_behaviour.py:408`).

### Upstream left out by the old port: Holiday List's controller

Upstream `crm_holiday_list.py:33-87`:

- `validate` calls `validate_days`, then **always** sets `total_holidays = len(holidays)`.
- `validate_days` refuses "To Date cannot be before From Date" when `from_date > to_date`, and,
  for each holiday outside the range, "The holiday on {0} is not between From Date and To Date"
  with `{0}` = `formatdate(day.date)` (the System Settings date format).
- `get_weekly_off_dates` (whitelisted) refuses an empty `weekly_off` ("Please select weekly off
  day"), appends a row for each missing weekday date in the range with `weekly_off = 1`, the
  translated weekday as `description`, and `idx` continuing. **The Vue CRM screen does not call
  it; upstream's Desk form does** (`crm_holiday_list.js:10`).

The old backend has none of it.

## 4. Must not be lost

- **Which agreement applies and the deadline it computes**, holidays and working days
  included, with UPSTREAM_BUGS 56 reproduced and 57 diverged exactly as `crm_app/sla.py` does.
- **With no agreement configured, a save behaves as it does today.**
- **SLA is computed on write; there is no scheduled sweep.** `sla/tasks.py` keeps an empty
  `BEAT_SCHEDULE`; port `test_no_sla_job_exists_in_the_beat_schedule`
  (`test_phase5_async.py:71-83`).
- **Who may do what, on every served route** (list, record, create, update, delete, rename, link
  search, list view where opted in):
  - **CRM Service Level Agreement:** Administrator, System Manager and Sales Manager may do
    everything, reads included; any other user's list is empty and every record action is
    refused. The engine's own reads are not limited by this rule.
  - **CRM Holiday List and CRM Communication Status:** every authenticated user with a CRM role
    may list, read, create, update, delete and rename them; a caller with no CRM role lists nothing and is refused (**PE-49**, a new exception opened here: `backend/` registers no rule for them; PE-29 does not name them. SALES adds its five vocabularies to PE-49, A-110).
- **Saved `condition` code is never run; only `condition_json` is evaluated, as data.** A stale
  condition never blocks a lead or deal save (logged, no match); a new or edited one is validated
  on the agreement's save.
- **An agreement whose `apply_on` has no model here is refused** when it carries a condition,
  with `backend/`'s answer: 404 `DoesNotExistError`, "DocType {apply_on} not found" (§8 Q4).
  `core.doctypes.model_for_doctype` returns `None` for it; it does not raise.
- **Delete refusals** (`frappe_core/exceptions.py:303`), word for word:
  "Cannot delete or cancel because CRM Holiday List {holiday} is linked with CRM Service Level
  Agreement {sla}" and "Cannot delete or cancel because CRM Communication Status {status} is
  linked with CRM Service Level Agreement {sla}".
- **The partial-save path** (`update_fields`) runs neither validation nor the engine.
- **Rename:** Service Level Agreement (SHARED_ACTIONS carried, A-12), Holiday List (upstream
  `allow_rename`, `crm_holiday_list.json:3`) and Communication Status opt in to `RenameMixin`.
- **Holiday List validation (PE-48, DECISIONS 82):** upstream's `validate` exactly, §3; and
  `total_holidays` recomputed on every save.

## 5. Design

- **`sla/models.py`:** the seven models, Frappe names kept. `CRMServiceLevelAgreement` declares
  `DOCTYPE_LINK_FIELDS = ("apply_on",)` (Assignment Rule's precedent, A-104) and validates in
  `save` as Assignment Rule does. `CRMRollingResponseTime` declares its string parent columns;
  **each parent declares `POLYMORPHIC_CHILD_TABLES = {"rolling_responses": ...}`** (AS_BUILT §2,
  `core/children.py:102`): the stand-in now, Lead and Deal in SALES. `SLAFieldsMixin` is
  abstract and holds the nine columns, `set_sla`, `apply_sla` and the full-save savepoint; the
  communication-status link on it is a FK to `sla.CRMCommunicationStatus`.
- **`sla/engine.py`:** `get_sla`, `SLAEngine`, `apply_sla`, copied from `crm_app/sla.py` with
  the old evaluator → `core.conditions`.
- **The unknown `apply_on` check** (`validate_condition`): after the empty-JSON early return,
  `model = model_for_doctype(apply_on)` is checked explicitly; `None` raises
  `core.exceptions.DoesNotExistError(_("DocType {0} not found").format(apply_on))` (404). The
  check sits **outside** the `ConditionError` wrapper, so it is never rewritten as "The Condition
  … is invalid". Only then is the JSON evaluated on a blank instance of `model`.
- **The mixin's save order** (`core_sales.py:203-242`, `:684-697`, `:1008-1029`), layered around
  `BaseDocument.save` (`core/models.py:181-219`: link validation, naming, stamping, the write):
  1. On a full save, default and select the SLA (`set_sla`) **before** the record's validation.
  2. The record's ordinary validation.
  3. `apply_sla` **immediately before** `BaseDocument.save`.
  4. A truthy `update_fields` skips selection, validation and the engine.
  5. **Only a full update of an existing record** runs inside `transaction.atomic`, spanning
     any rolling-response insert and the parent write; a create is not wrapped.
  6. The stand-in follows this order; SALES puts the two calls around Lead's and Deal's own
     validation.
- **`sla/views.py`:** `ServiceLevelAgreementViewSet(RenameMixin, DocumentViewSet)` with the
  manager rule as `list_rule` / `has_object_rule`; `HolidayListViewSet` and
  `CommunicationStatusViewSet` (`RenameMixin`, `LinkSearchMixin`, the CRM-role rule of PE-49).
  The agreement also opts in to `LinkSearchMixin` (Lead and Deal's `sla` link searches it).
  Children inline through `CHILD_FIELDS`. Routes `service-level-agreements/`, `holiday-lists/`,
  `communication-statuses/`, each in `PORT_MAP.md` (the Communication Status row moves from
  SALES to SLA).
- **Default rows by data migration:** `Open` and `Replied` (historical models only, CLAUDE.md
  rule 17).
- **Fields are opt-in** (AS_BUILT §2, `core/children.py:30-52`). `DOCUMENT_FIELDS` is the
  standard set (`name`, `owner`, `modified_by`, `creation`, `modified`, `idx`, `docstatus`, …);
  `CHILD_STANDARD` is the child rows' (`DOCUMENT_FIELDS` with `_assign`, `_liked_by`,
  `_comments`, `_user_tags`). Every model field `backend/` exposes is listed
  (`models/sla.py:34-198`, `taxonomy.py:104-110`):

  | Resource / child | Serializer fields | readable = filterable = sortable | searchable |
  |---|---|---|---|
  | Communication Status | `DOCUMENT_FIELDS`, `status` | the same | `()` |
  | Holiday List | `DOCUMENT_FIELDS`, `holiday_list_name`, `from_date`, `to_date`, `total_holidays`, `weekly_off`, `holidays` | the same without `holidays` | `()` |
  | Service Level Agreement | `DOCUMENT_FIELDS`, `sla_name`, `enabled`, `default`, `condition`, `condition_json`, `apply_on`, `start_date`, `end_date`, `holiday_list`, `rolling_responses`, `working_hours`, `priorities` | the same without `working_hours`, `priorities` | `()` |

  | Child | `CHILD_FIELDS` |
  |---|---|
  | CRM Holiday | `CHILD_STANDARD`, `parent_holiday_list`, `parenttype`, `parentfield`, `date`, `weekly_off`, `description` |
  | CRM Service Day | `CHILD_STANDARD`, `parent_sla`, `parenttype`, `parentfield`, `workday`, `start_time`, `end_time` |
  | CRM Service Level Priority | `CHILD_STANDARD`, `parent_sla`, `parenttype`, `parentfield`, `default_priority`, `priority`, `first_response_time` |
  | CRM Rolling Response Time | `CHILD_STANDARD`, `parent`, `parenttype`, `parentfield`, `response_time`, `responded_on`, `status` |

  The child collections (`holidays`, `working_hours`, `priorities`) are read and written inline
  and are never filter, sort or group fields. No column is read-only beyond the standard ones
  (`total_holidays` is writable and recomputed on every save, PE-48).
- **The route matrix** (each a PORT_MAP row; "withheld" = not opted in, so the route is a 404):

  | Route | Agreement | Holiday List | Communication Status |
  |---|---|---|---|
  | `GET`/`POST` collection; `GET`/`PATCH`/`DELETE` record | served | served | served |
  | `GET value/`, `GET <name>/permissions/` (the base viewset) | served | served | served |
  | `POST <name>/rename/` | served | served | served |
  | `GET`/`POST search/` (link search) | served | served | served |
  | bulk update, bulk delete, export, linked documents, list view | withheld | withheld | withheld |
  | child routes (`CRM Holiday`, `CRM Service Day`, `CRM Service Level Priority`, `CRM Rolling Response Time`) | absent | absent | absent |

  The withheld ones: no screen calls them for these doctypes (§1), and v2's other vocabularies
  (Industry, Territory) don't opt in either; `backend/` served them only through its generic
  doctype routes.
- **The stand-in record** (§8 Q2): a `tests_support` model with a doctype of its own, carrying
  `SLAFieldsMixin`, the condition fields `status` and `organization` (plain text) besides the
  mixin's `communication_status`, the save order above, and its own `POLYMORPHIC_CHILD_TABLES`
  for rolling responses.

### Deferred seams (left for SALES and ACTIVITIES)

- **SALES:** `SLAFieldsMixin` on Lead and Deal, their `POLYMORPHIC_CHILD_TABLES` for rolling
  responses, and the two save calls each (`core_sales.py:684`/`:694`, `:1008`/`:1028`); Lead and
  Deal's links to Communication Status, the `Open` default (FINDINGS 92) and its backfill
  migration (`0012_default_open_communication_status.py`; `test_sla_selection.py:89`, `:96`);
  conversion's carry of the SLA block after a first response (`conversion.py:233-242`) and its
  `Replied` status (`:283-292`); the tests that need a real lead or deal (§6).
- **ACTIVITIES:** the communication-driven `communication_status` update, a hook-free column
  update, so the engine does not run then (`async_signals.py:123`, `:150`).

## 6. Tests to port (S14) and acceptance

Counted as test functions, and as collected cases where parametrised:

| Old test | Functions (cases) | Now | Later |
|---|---|---|---|
| `test_sla_timing.py` | 8 (18) | 7 functions, 17 cases, on the stand-in (fixture change only) | `:233` `test_deal_uses_the_same_sla_engine` (SALES) |
| `test_sla_selection.py` | 11 | 9: `:63` (a settings test, no record), and on the stand-in `:119`, `:134`, `:160`, `:174`, `:182`, `:191`, `:207` (with the stand-in doctype), `:216` | `:89`, `:96` (the `Open` default and migration); the real `CRM Lead` screen-payload case of `:207` (SALES) |
| `test_route_surface_review.py` | 3 (4) | 2 functions (3 cases): `:58`, `:82` (parametrised over two managers) | 1 (1): `:114` (a Sales User's lead gets an SLA; SALES) |
| `test_phase5_async.py` | 1 | `:71` | — |
| `test_crm_behaviour.py` | 6 | `:320`, `:335`, `:349`, `:372` (the child-table cases on a Holiday List: discovered, inline, replaced wholesale, `idx` from position), `:408` (children not routable), `:414` (children inline) | — |
| `test_crm_models.py`, `test_permissions.py`, `test_route_surface.py` | table rows | the v2 guards (route map, served-or-withheld, rules); add the rows | — |
| `test_conversion.py`, `test_document_doctype_key.py`, `test_assignment_engine.py` | SLA fields on Lead/Deal | — | SALES |

**New tests:** the Holiday List validations and `total_holidays` (PE-48); rename on all three
routed doctypes (A-12); the two delete refusals; **the route-matrix guards**, parametrised over
every served route of §5's matrix: Administrator, System Manager and Sales Manager succeed on
every agreement route; a Sales User gets an empty collection and the exact refusal on every
record and action route; the engine's `get_sla` still finds an agreement for a Sales User's
record; a caller with a CRM role succeeds and one without is refused on every Holiday List and
Communication Status route (PE-49); the withheld routes and the four child routes answer 404; the `apply_on` refusal (Q4); the
`Open`/`Replied` migration. The `.http` checks come with SALES (`03_leads.http`,
`04_deals.http`, `07_views_and_metadata.http`).

## 7. Milestones

- **sla-0:** this spec; the PORT_MAP rows (Communication Status moved) with their routes; the
  README row's status **and its dependency cell** (FOUNDATION, SHARED_ACTIONS, CONFIGURATION);
  **PE-48 and PE-49** written in `PARITY_EXCEPTIONS.md` (decided on the owner's behalf,
  DECISIONS 82 and 83, flagged), neither leaning on PE-29.
- **sla-1:** the models and migrations (Communication Status and its rows included), the three
  resources and their routes, the manager rule and the CRM-role rule of PE-49, rename, the agreement and
  Holiday List validations; route and model tests.
- **sla-2:** the engine and the mixin, with the timing and selection tests on the stand-in; the
  beat-schedule test.

## 8. Decided (spec check, `temp` A-109)

| # | Question | Decision |
|---|---|---|
| 1 | CRM Communication Status into SLA? | **Yes** (DECISIONS 81, flagged — owner review): the whole bundle (row, model, migration, resource, rule, rename, default rows, delete-refusal test); Lead/Deal uses stay in SALES and ACTIVITIES (§5) |
| 2 | A stand-in record for the engine before SALES? | **Yes**: `tests_support`, carrying the mixin, the condition fields, the save seams and its own rolling-response declaration |
| 3 | Holiday List's upstream `validate` | **Follow upstream, PE-48** (DECISIONS 82, decided on the owner's behalf under the 29 Nov rule, flagged); `get_weekly_off_dates` stays unported (Desk-only caller) |
| 4 | `apply_on` with no model | **Refuse** with `backend/`'s 404 "DocType {apply_on} not found" when a condition is present; tests use the stand-in doctype |
| 5 | The rule for Holiday List and Communication Status | **A CRM role, PE-49** (new; `temp` A-110): PE-29 does not name them; SALES adds its five vocabularies to PE-49 and starts its own exceptions at PE-50 |
