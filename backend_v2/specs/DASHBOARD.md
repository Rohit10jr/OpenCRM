# DASHBOARD — the dashboard layout and its charts

**Status: Done (merged 5 Dec 2026, PRs #147 to #154; `temp` A-153 item 3, A-156 spec check, Codex SC-DASH, A-158 spec review).** Read from `backend/` at
`django-rebuild` `258a620`. Paths under `backend/` unless stated; `V2:` is `backend_v2/`.
Committed in dash-0 on `rebuild/dashboard-0`, from `django-rebuild` `4b3e1b8` (ACTIVITIES
merged). Its exceptions are PE-60 and PE-61.

## 1. Scope

App `dashboard` (an empty shell today: `V2:dashboard/urls.py` has no route, `tasks.py` an empty
schedule). The `PORT_MAP.md` rows under **DASHBOARD**:

- **Doctype:** CRM Dashboard, and its one default row "Manager Dashboard".
- **Method paths (3):** `crm.api.dashboard.get_dashboard`, `get_chart`, `reset_to_default`.
- **The nineteen chart builders** (`api/dashboard.py:779-799`).

## 2. Depends on

SALES (Lead, Deal, the statuses and the status change log, the hierarchy row rule),
CONFIGURATION (FCRM Settings `currency`, Currency `symbol`), FOUNDATION (`restore_defaults`'s
writers, S20). Not on ACTIVITIES: the two units could run side by side, but they run one after
the other (DECISIONS 87; A-153).

## 3. What the old backend does

### 3.1 CRM Dashboard (`models/metadata.py:146-161`)

`layout` (text, default `"[]"`), `title` (named by it, unique, `allow_rename`), `user` (FK User,
null, CASCADE), `private`. No validation; `mandatory_depends_on` on `user` is metadata only
(`data/doctype_meta.json:258-263`; neither the model nor the serializer enforces it, Codex
SC-DASH). **No permission rule**:
every signed-in user may use the generic resource route on it (`tests/test_route_surface.py:53`,
reviewed-open "chart definitions, not data"): any signed-in caller may list, read, create,
update, delete and rename (`frappe.client.rename_doc`) a dashboard by a hand-made request
(`frappe_core/views.py:150-239`, `api/client.py:298-324`, `:462-495`). **The shipped screen
offers Edit and Save only to a System Manager** (`Dashboard.vue:14-39`, `stores/users.js:136-142`),
and saves the layout with `frappe.client.set_value` on this doctype (`Dashboard.vue:274-296`);
nothing on screen creates, deletes or renames one. Upstream's role table
(`crm_dashboard.json:62-95`): System Manager and Sales Manager read, create, write, delete (and so
rename); Sales User reads; Administrator all.

**The default row:** "Manager Dashboard", upstream's 17-tile layout verbatim
(`DEFAULT_DASHBOARD_LAYOUT_JSON`, `dashboard.py:49-84`), created lazily by
`create_default_manager_dashboard(force)` (`:802-816`) from `get_dashboard`, `reset_to_default`
and `seed_defaults`. In v2 the row is written by the app's own data migration and
`restore_defaults --force` rewrites its layout (S20, REBUILD_PLAN); `get_dashboard` still
creates it when missing, as `backend/`.

### 3.2 The three paths (`api/dashboard.py:89-866`)

Common to `get_dashboard` and `get_chart` (not `reset_to_default`), in order: **a caller with none of System Manager, Sales Manager, Sales User gets 403
"Not permitted"** (`sales_user_only`, `:96-100`; roles are the user's groups, so the literal
Administrator passes only through a System Manager group, `frappe_platform/models.py:295-304`);
then the dates: an unparseable one is **417 "`<strong>{value}</strong> is not a valid date
string.`", title "Invalid Date"** (`:113-129`, FINDINGS 21); a missing one gives the first day of
the month of `from_date` (or today) to the last day of the month of `to_date` (or today)
(`:132-140`); then the scope (`resolve_scope`, `:143-150`): a Sales User who is not also a
manager always gets their own figures, whatever `user` says; a manager may pass any `user` or
none.

| Path | Verbs | Inputs | Answer |
|---|---|---|---|
| `get_dashboard` (`:829-843`) | GET/POST | `from_date`, `to_date`, `user` | `{"message": [<tile>, ...]}`: the default row's tiles, each with `data` from its builder, `null` for a name not in the table (spacer, unknown) |
| `get_chart` (`:846-866`) | GET/POST | `name`, `type` (required, never read), `from_date`, `to_date`, `user` | `{"message": <the builder's answer>}`; an unknown name is **200 `{"message": {"error": "Invalid chart name"}}`**; a missing `name` or `type` is a 500 (`TypeError`) |
| `reset_to_default` (`:819-826`) | POST | none | only its own check: 403 "Not permitted" without a System Manager group (no Sales Manager; no date or scope step); rewrites the default layout and answers **`{"message": "<the layout JSON string>"}`** (upstream answers nothing) |

### 3.3 The charts

Every builder starts from the caller's Lead or Deal list rule (`base_queryset`, `:215`, `:238`,
`:434`, `:631`, `:760`; narrower than upstream's raw query, docstring `:14-19`), then `user`
filters `lead_owner` / `deal_owner`. Upstream's direct `get_chart("deal_status_change_counts")`
passes `user` into an unused argument and so counts every qualifying deal, while its funnel is
scoped (`crm/api/dashboard.py:783`, `:1158-1201`); `backend/` scopes both, and v2 follows
`backend/`. Windows are `creation__date` between the dates inclusive,
except won deals and time to close, on `closed_date`. **The comparison period is the same length
as the chosen one** (`_period_before`, `:160-205`; UPSTREAM_BUGS 13, diverged and fixed),
half-open. Deltas: count cards a percentage (0 with no previous), value and duration cards a
difference. Money: `deal_value * Coalesce(exchange_rate, 1)`; the symbol is the FCRM Settings
currency's `Currency.symbol`, "" when none (`:293-296`, `:363-379`).

| # | Name | Computes (cite) |
|---|---|---|
| 1 | `total_leads` | lead count on `creation`, % delta (`:213-234`) |
| 2 | `ongoing_deals` | deals whose status type is neither Won nor Lost, on `creation`, % delta (`:244-262`) |
| 3 | `won_deals` | deals of type Won on `closed_date`, % delta (`:265-286`) |
| 4 | `average_deal_value` | average converted value of deals **not Lost**, on `creation`; the delta is an amount difference with the erroneous `deltaSuffix` "%" (UPSTREAM_BUGS 51, reproduced) (`:299-344`) |
| 5 | `average_won_deal_value` | Won only, on `closed_date`; no `deltaSuffix` (`:347-352`) |
| 6 | `average_ongoing_deal_value` | neither Won nor Lost, on `creation` (`:355-360`) |
| 7-8 | `deals_by_stage_donut`, `deals_by_stage_axis` | count per status with its `status_type`, by count descending; the donut and the axis envelopes differ as `:398-429` writes them |
| 9-10 | `leads_by_source`, `deals_by_source` | count per source, a null source as "Empty" (`:387-454`) |
| 11 | `deals_by_territory` | count and converted value per territory, a null as "Empty", ordered by count then value descending; an axis with `y2Axis` "Deal value (<symbol>)" and two series (FINDINGS 88; `:457-493`) |
| 12 | `deals_by_salesperson` | the same per `deal_owner`, labelled with the user's full name or the id (`:496-520`) |
| 13 | `lost_deal_reasons` | count per reason of Lost deals; a null or empty reason dropped, not "Empty" (`:523-550`) |
| 14-15 | `average_time_to_close_a_lead`, `_a_deal` | deals **currently** Won with a `closed_date` in the window (and the previous one for the delta); whole days, truncated, from `Coalesce(lead.creation, deal.creation)` (14) or `deal.creation` (15) to `closed_date` midnight in the site's time zone; suffix " days", `deltaSuffix` " days", `negativeIsBetter` (`:562-626`) |
| 16 | `sales_trend` | per day of `creation`: leads, deals, and "won" = deals created that day whose status is **currently** Won (not deals closed that day); days with nothing absent (`:629-675`) |
| 17 | `forecasted_revenue` | every deal with `expected_closure_date >= today - 12 months` (**no upper bound**; the chosen dates are ignored), by expected-closure month: forecast = Lost deals' full expected value, other deals' expected value × probability / 100, each × rate; actual = Won deals' `deal_value` × rate; a zero becomes `""` (`:678-724`) |
| 18 | `deal_status_change_counts` | counts status-change-log rows (so a deal moved twice to a status counts twice) of deals created in the window, excluding deals currently Lost and targets that are not a known deal status; ordered by status position, **a status with no position first**; a bare list `[{stage, count}]`; scoped through the caller's Deal rule (`:727-755`) |
| 19 | `funnel_conversion` | `[{"stage": "Leads", "count": <lead count>}]` followed by #18's rows; axis with `swapXY` (`:758-774`) |

Every title, subtitle and axis string is copied from the cited lines.

## 4. Must not be lost

- **All nineteen charts** (FINDINGS 20), each with its exact keys and strings.
- **Who sees which numbers:** only the three CRM roles and Administrator by name (PE-60) call
  the dashboard; a Sales User always
  gets their own figures; a manager may ask for anyone's; every figure goes through the
  caller's Lead or Deal row rule.
- **`reset_to_default` is System Manager only** (a System Manager group; Administrator by name under PE-60) and answers the layout string.
- **An unparseable date is 417** with the old sentence, never a 500.
- **The comparison period is the same length as the chosen one.**
- **The funnel puts a status with no position first.**
- **An unknown chart name is 200 `{"message": {"error": "Invalid chart name"}}`.**
- **Administrator is let in by name** on the resource and the three method routes (PE-60), where
  `backend/` refused the literal account without a System Manager group.

## 5. Design

- `dashboard/models.py` (CRM Dashboard), `dashboard/charts.py` (the builders, each a function of
  `(from_date, to_date, scope, user=)`, S16), `dashboard/services.py` (dates, scope, the default
  row), `dashboard/views.py`, `dashboard/urls.py`; a data migration for the default row and a
  `restore_defaults` writer (`V2:core/defaults.py`).
- **PE-60** (DECISIONS 92, decided on the owner's behalf, flagged; A-156): **CRM Dashboard follows
  upstream's role table**: a Sales User reads; Sales Manager, System Manager and Administrator
  read, create, PATCH, delete and rename; a caller with no CRM role is refused (v2 refuses the
  callers without a CRM role whom `backend/` let do everything). **Administrator is let in by
  name** through `core/roles.py` on the resource and on the three method routes (upstream admits
  Administrator; `backend/` refused the literal account without a System Manager group). A
  System Manager without a sales role keeps `backend/`'s answer (all figures), not upstream's
  refusal.
- **PE-61** (A-156; it replaces a 500 with an answer): `get_chart`'s `type` is accepted and not
  required; a missing `type` no longer fails. `name` moves into the URL (S7).
- **PE-66** (the owner, 5 Dec 2026; DECISIONS 101): the refusal texts follow upstream. The two
  reads answer "You are not permitted to access this resource.", title "Not Allowed"
  (`crm/utils/__init__.py:127-141`); `reset-to-default/` answers "This action is only allowed for
  <strong>System Manager</strong>", title "Not Permitted" (version-15 `frappe/__init__.py:947-969`).
  Who is let in does not change.
- **The resource fields** (rule 10; `backend/` exposes every concrete column,
  `frappe_core/serializers.py:244-271`): returned, filtered, ordered and grouped = `DOCUMENT_FIELDS`
  (`SALES.md` §4), `title`, `layout`, `user`, `private`; `searchable_fields = ()`, link search
  on `name` only (no `SEARCH_FIELD`, `models/metadata.py:146-161`). PATCH replaces the page's
  `frappe.client.set_value` and answers `{"message": <document>}`, 200 (`API_CONTRACT.md:139-142`).
- **Routes** (S25 (6), an area; PORT_MAP's New route column, written with this spec):

  | Old | New route |
  |---|---|
  | `get_dashboard` | `GET /api/v1/dashboard/` (`from_date`, `to_date`, `user` as query); POST 405 |
  | `get_chart` | `GET /api/v1/dashboard/charts/<name>/` (`type`, `from_date`, `to_date`, `user` as query); POST 405 |
  | `reset_to_default` | `POST /api/v1/dashboard/reset-to-default/` |
  | `/api/resource/CRM Dashboard`, `frappe.client.set_value` / `rename_doc` on it | `GET`, `POST /api/v1/dashboards/`; `GET`, `PATCH`, `DELETE /api/v1/dashboards/<name>/`; `value/`, `search/`, `permissions/`; `POST /api/v1/dashboards/<name>/rename/`; `upload/`, `<name>/delete-attachment/`, `<name>/assigned-users/` (every document resource takes the three, ACTIVITIES §5; the old paths took any doctype) |

  GET only for the two reads (S25 (4), A-156): the old POST answers 405, recorded in PORT_MAP,
  and the `.http` generator turns the old POST blocks of `10` into GET.

## 6. Tests to port (S14)

| File | Functions | DASHBOARD | Milestone |
|---|---|---|---|
| `test_dashboard_charts.py` | 11 | all (`:116-255`) | dash-3 to dash-6 |
| `test_dashboard_periods.py` | 9 | all (`:41-132`) | dash-2 |
| `test_dashboard_layout.py` | 8 | `:49`, `:57`, `:65`, `:70`, `:85` (the frozen default); `:111`, `:117`, `:123` not ported: they test the old `0009` repair, and v2 has no migration history that wrote the old default (a hand-made request can still store any layout; no repair service, A-156) | dash-1, dash-6 |
| `test_phase3_endpoints.py` | 73 | `:1152`, `:1166`, `:1171`; the dashboard rows of the route and signature tables `:188-190`, `:283-290` | dash-2, dash-6 |
| `test_exchange_rate.py` | 13 | `:197`, `:216`, `:228` (`V2:tests/test_exchange_rate.py:6-7` leaves them here) | dash-3 |
| `test_currency.py` | 9 | `:103` (`:82` is already ported, `V2:tests/test_settings_access.py:101-108`; the comment at `V2:tests/test_currency.py:8-12` is stale and is corrected in dash-2) | dash-2 |
| `test_route_surface.py`, `test_crm_models.py` | — | the CRM Dashboard rows (`:121-135`, `:120-154`): superseded by the guards (`tests/guards/test_resource_access.py`, `test_route_map.py`) and `test_dashboard_protection.py` | dash-1 |
| `test_seed_defaults.py` | 14 | the dashboard lines of `:46-65`, `:131-149`, `:192-200`, into `V2:tests/test_restore_defaults.py` | dash-1 |

**Figures by caller** (A-156, Codex SC-DASH F1). Expected in v2 = `backend/`, with PE-60's
Administrator; upstream shown for the record:

| Caller | Upstream | `backend/` | v2 |
|---|---|---|---|
| No CRM role | refused | refused | refused |
| Plain Sales User | own owner-filtered figures; `user` ignored | own figures within the Lead/Deal row rule | as `backend/` |
| Hierarchy parent holding only Sales User | own figures | own figures | as `backend/` |
| Hierarchy parent holding Sales Manager | company figures, or the named user | the subtree's; `user=` outside it gives none | as `backend/` |
| Sibling Sales User | own, not the sibling's | own, not the sibling's | as `backend/` |
| Sales Manager | all, or the named user | outside the hierarchy all; inside it the subtree | as `backend/` |
| System Manager only | refused | all | as `backend/` |
| Administrator | all | refused without a System Manager group | **all** (PE-60) |

**The data set** holds, per caller, a lead and a deal they own, one assigned by an Open ToDo, one
by only a Closed ToDo and one by only a Cancelled ToDo (the row rule reads ToDo,
`permissions/org_hierarchy.py:123-188`), and records they may not see; chart 18 called directly
and through the funnel. **Every route** (the three method routes, every `dashboards/` action) is
parametrised over the callers; plus a missing `type` (PE-61), an unparseable date (the 417 body),
an unknown chart name (the 200 body).

## 7. Milestones

| Milestone | Holds | Proof |
|---|---|---|
| dash-0 | this spec, PORT_MAP rows and routes, README, PE-60, PE-61 | PORT_MAP readers |
| dash-1 | CRM Dashboard model, the default row by data migration, the restore writer, the resource `dashboards/` under PE-60 | `test_dashboard_layout.py:49`, `:57`, `:85`; restore cases; `test_dashboard_protection.py` |
| dash-2 | the plumbing: role gate (PE-60), dates (417), range, scope, the period, the symbol, `charts/<name>/` with #1-#3, the unknown name and PE-61 | `test_dashboard_periods.py`, `test_phase3_endpoints.py:1152`, `:1166`, `test_currency.py:103` |
| dash-3 | value cards #4-#6 | `test_exchange_rate.py:197`, `:216`, `:228` |
| dash-4 | category charts #7-#13 | `test_dashboard_charts.py` parts |
| dash-5 | time charts #14-#17, #18 and the funnel #19 | `test_dashboard_charts.py` parts |
| dash-6 | `GET dashboard/` and `reset-to-default/`; the `.http` blocks (`10` 32 blocks, `11` 6.13) | `test_dashboard_layout.py:65`, `:70`, `test_phase3_endpoints.py:1171`, `:188-190`, `:283-290`; the runner |

## 8. Decided (spec check, `temp` A-156)

| # | Question | Decision |
|---|---|---|
| 1 | CRM Dashboard's rule | **PE-60** (DECISIONS 92, flagged): upstream's role table; Administrator by name |
| 2 | `get_chart`'s `type` | `name` in the URL; `type` accepted, not required: **PE-61** |
| 3 | The literal Administrator without a System Manager group | let in by name (PE-60), on the resource and the three method routes |
| 4 | The resource | `dashboards/`: list, create, read, PATCH, delete, rename; fields in §5 |
| 5 | Verbs for the two reads | GET only; POST 405, recorded in PORT_MAP |
| 6 | The `0009` tests | `:111-123` not ported (no migration history wrote the old default); `:85` kept; no repair service |
| 7 | `.http` 1.9, 1.11 | PATCH |
| 8 | The refusal texts (the owner, after the build) | upstream's: **PE-66** |
