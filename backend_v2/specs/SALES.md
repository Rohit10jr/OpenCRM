# SALES — leads, deals, and everything that describes them

**Status: Done (merged 2 Dec 2026, PRs #116 to #120 and #122 to #129; `temp` A-110 spec check, A-114 spec review, A-115); the body diff has not run (§7).** Read from `backend/` at `django-rebuild` `959e8aa`. All paths under `backend/crm_app/` unless stated. SLA holds PE-48 and PE-49; SALES' own exceptions start at PE-50.

## 1. Scope

App `sales`. The `PORT_MAP.md` rows under **SALES** (`:320-349`):

- **Lead and Deal:** CRM Lead (`models/core_sales.py:489-758`), CRM Deal (`:761-1094`).
- **Reference data:** CRM Lead Status, CRM Deal Status, CRM Lead Source, CRM Lost Reason, CRM
  Product (`models/taxonomy.py`). CRM Communication Status is SLA's (DECISIONS 81); CRM
  Territory is CONTACTS' (§11.1).
- **Child tables:** CRM Products (polymorphic, Lead and Deal), CRM Contacts (a deal's contacts,
  FK), CRM Status Change Log (polymorphic). CRM Rolling Response Time's model is SLA's; its rows
  hang off Lead and Deal here.
- **Method paths (9):** `convert_to_deal`, `create_deal`, `add_contact`, `remove_contact`,
  `set_primary_contact`, `get_deal_contacts`, `onboarding.get_first_lead` / `get_first_deal`,
  and `contact.get_linked_deals` (from CONTACTS, DECISIONS 57).
- **The org-hierarchy row rules** for Lead and Deal.
- **The save seams** into SLA (`SLAFieldsMixin`) and ASSIGNMENTS (owner sync, `run_after_save`).
- **The opt-ins** to the SHARED_ACTIONS mixins and CONFIGURATION's list view, and the carried
  tests of every unit before (§9-§12).

## 2. Depends on

ACCOUNTS (the sales hierarchy), CONFIGURATION (FCRM Settings `enable_forecasting`,
`enable_sales_hierarchy`; the list engine; exchange rates), SHARED_ACTIONS, CONTACTS (Contact,
Organization, Territory, Industry), ASSIGNMENTS (the engine, ToDo), NOTIFICATIONS, SLA.

## 3. What the old backend does

### Lead (`core_sales.py:489-758`)

- Name series `CRM-LEAD-.YYYY.-` (`:573`). FKs: `status` PROTECT required (`:530-532`),
  `lead_owner` SET_NULL (`:543-550`), `source`, `industry`, `territory`, `lost_reason` PROTECT
  (`:551-568`); `organization` is free text (`:526-528`). A partial unique constraint on
  (`facebook_form_id`, `facebook_lead_id`) when both are set (`:583-588`).
- Validation (`:613-682`), messages verbatim:
  - full name from salutation, first, middle, last (only when `first_name` is set);
  - `lead_name`: "A Lead requires either a person's name or an organization's name"; fallbacks
    organization, the email's local part, "Unnamed Lead";
  - "Lead Owner cannot be same as the Lead Email Address";
  - "Please specify a reason for losing the lead." / with `Other` and no notes, "Please specify
    the reason for losing the lead.".
- `TRACKED_FIELDS` (`:508-516`, a product decision), `SEARCH_FIELD = "lead_name"`, `image`
  hidden (`:607-609`), `converted` not filterable (`:714-716`).

### Deal (`:761-1094`)

- Name series `CRM-DEAL-.YYYY.-` (`:860`). FKs: `organization` PROTECT, `lead` SET_NULL,
  `deal_owner` SET_NULL, `status` PROTECT required, `territory`/`source`/`industry`/`lost_reason`
  PROTECT, `contact` SET_NULL (`:787-842`); `exchange_rate` default 1; `SEARCH_FIELD =
  "organization"`.
- Validation: the lost-reason pair for "deal"; forecasting when `enable_forecasting`:
  "Expected deal value is required." / "Expected closure date is required." (`MandatoryError`,
  `:887-906`); "Only one Contact can be set as primary." (`:981-1003`); `update_exchange_rate`
  (`:75-96`, CONTACTS' shared exchange-rate piece, A-85 F9).

### The save sequence

Lead (`:684-705`): (1) on a full save, communication status defaults to `Open` and `set_sla`
(SLA); (2) a savepoint on a full update; (3) on create, status `New` if it exists, else the first
`type=Open` status by name (`:267-284`); (4) validation; (5) `apply_sla`; (6) write; (7) the
status change log when the status moved or on create (`:297-373`: closes the open row with
`to`, `to_date`, `duration`; appends a new one; backfills an opening row a minute earlier when
none exists); (8) owner sync: `assign_agent(owner)` on create or owner change (`:468-486`;
`share_with_agent` a no-op, DocShare not ported); (9) `run_after_save` (`:459-466`).

Deal (`:1008-1043`): the same frame, plus on update `set_primary_contact` and
`set_primary_email_mobile_no`; the forecasting chain (`closed_date` by status *name* "Won",
`:914-924`; default probability from the status; `update_expected_deal_value` changes only a set
value, `:938-952`); text-link check; exchange rate on a full save; after `apply_sla`, a status
whose *type* is Won sets `closed_date` to today, overwriting (`:1031-1035`).

**Child rows** (`frappe_core/serializers.py:145-189`): on create, parent insert → children →
refresh → save again; on update, children → refresh → save (FINDINGS 8). A Link given by name is
accepted (FINDINGS 9). Deal contacts fetch five fields from the Contact on every save
(`core_sales.py:1112-1118`). CRM Products computes amounts on the server and writes parent totals
without bumping `modified` (`taxonomy.py:203-322`; upstream computes them in the client).

**No Lead/Deal-specific delete override; the shared document delete hook still cleans up**
(`frappe_core/children.py:253-280`, `:283-326`, `:346-360`): it removes the polymorphic CRM
Products, Status Change Log and Rolling Response rows, and cleans the ToDo, Version, Comment,
File and Communication rows that reference the record. In v2, Lead and Deal declare their
`POLYMORPHIC_CHILD_TABLES`, and the existing generic cascade (`core/children.py:323-329`,
`:386-412`, connected for every installed document model) then removes their products, status
logs and rolling responses, and their ToDos and Versions. SALES ports `test_doc_caches.py:235-295`
(three cases: the polymorphic children). Comment, File and Communication cleanup, and its tests,
wait for ACTIVITIES (`ACTIVITIES.md:129`).

### The row rules (`permissions/org_hierarchy.py`)

Registered for Lead and Deal only (`permissions/__init__.py:29-42`); the owner column is
`lead_owner` / `deal_owner` (`:22-26`). **v2 first requires a CRM role** (owner,
`temp\drafts\5_lists.md` §E: "no CRM role, no access for Lead and Deal"; PE-50): a caller
without one lists nothing and is refused every record action. Then, as `backend/`. List
(`:146-188`): Administrator, then System Manager, see all; a
Sales Manager outside the hierarchy sees all; a user in the hierarchy (FCRM Settings
`enable_sales_hierarchy` and a CRM Sales Hierarchy row) sees records owned by or assigned to
anyone in their subtree (`lft` between theirs and `rgt`, inclusive); anyone else sees their own
and those assigned to them. **Assignment is read from ToDo** (`reference_type`, `allocated_to`,
excluding only Cancelled: Closed still grants), never `_assign` (`:123-143`). Object rule
(`:199-231`): the same order, and **create, or an unsaved document, is allowed** (`:219`).

### Method paths (`/api/method/<path>`)

| Path | Old function | What it answers | Who may |
|---|---|---|---|
| `crm_lead.convert_to_deal` | `api/lead.py:55-77` | the deal's name | write on the lead, else "Not allowed to convert Lead to Deal"; a missing lead "CRM Lead {lead} not found" |
| `crm_deal.create_deal` | `api/deal.py:200-241` | the deal's name | create on Deal, else "Not permitted to create CRM Deal" (title "Not Permitted"); atomic; contact and organization created on the way |
| `crm_deal.add_contact` / `remove_contact` / `set_primary_contact` | `:57-81` | `true` | write on the deal, else "Not allowed to add contact to Deal" / "…remove contact from Deal" / "…set primary contact for Deal"; a missing deal gives the same 403 |
| `crm_deal.api.get_deal_contacts` | `:84-120` | `[{name, image, full_name, email, mobile_no, is_primary}]`, deduplicated | read on the deal (404 / "No permission for CRM Deal {name}"; upstream checks nothing) |
| `onboarding.get_first_lead` / `get_first_deal` | `api/onboarding.py:17-36` | the oldest (unconverted) name or `null` | through the row rule |
| `contact.get_linked_deals` | `api/contact.py:44-72` | the deal rows | CONTACTS §9: the contact check first (403 "Not permitted"), deals through the Deal row rule |

### Conversion (`conversion.py:262-298`, one transaction)

Write check on the lead; `update()` the lead (`converted`, status `Qualified` if it exists,
communication status `Replied` when the lead has an SLA; no log row, no validation, no
`modified`); reuse or create the contact (match email, then phone, then mobile; `:63-149`) and
the organization (`:152-179`); create the deal from the lead's concrete fields minus
`RESTRICTED_MAP_FIELDS` (`lead_owner` → `deal_owner`), add the primary contact row, copy the
lead's assignees except the deal owner (`:182-259`).

- **The SLA block:** when the lead has `first_responded_on`, the old backend copies seven
  fields, `sla`, `sla_creation`, `response_by`, `sla_status`, `communication_status`,
  `first_response_time` and `first_responded_on` (`conversion.py:233-242`); upstream copies
  the response fields but not `sla` (`crm_lead.py:364-374`). v2 copies the old block exactly.
- **Conversion's `contact_exists(lead, throw)`** (`conversion.py:63-94`): looks for a Contact
  Email row equal to the lead's `email`, a Contact Phone row equal to its `phone`, and one
  equal to its `mobile_no`; the first found in that order wins. None: returns `False`. Found
  and `throw`: raises `ValidationError` "Contact already exists with {Email|Phone|Mobile No}:
  {value}" (the label of the field that matched). Found, no `throw` (conversion's call):
  returns the contact's name, which conversion reuses.
- **`create_deal`'s `contact_exists(doc)`** (`api/deal.py:126-145`): the contact holding a
  Contact Email row equal to `doc.email`, else one holding a Contact Phone row equal to
  `doc.mobile_no`; else `False`. It never raises.
- **Custom-field matching** (upstream `crm_lead.py:519-550`) is not in the old backend
  (`conversion.py:182-211`) and is not part of this rebuild.

## 4. Must not be lost

- **`lead_owner` / `deal_owner` are the access columns, not `owner`, and nothing fills them on
  the server** (`docs/AS_BUILT.md` §4). An ownerless Lead **and an ownerless Deal** are invisible
  to an ordinary creator; owner sync does nothing when the column is empty
  (`core_sales.py:468-476`).
- **Who may do what with a saved Lead or Deal:** a CRM role first (PE-50); then the hierarchy
  rule. The object rule does not tell read, write and delete apart (`org_hierarchy.py:199-231`):
  a caller who cannot see a saved record cannot change or delete it either, and an assignment
  (an open or closed ToDo) gives the same access as ownership. Create, and an unsaved document,
  pass. This holds through every door: list, record, actions, list view, search, bulk, export,
  linked documents, the method paths and realtime subscribe.
- **The save order above**, including the double save on create with children (SLA and the
  assignment rules run twice in that request, as `backend/` does).
- **Messages verbatim**, the status-name and status-type `closed_date` quirks, and
  `update_expected_deal_value` never filling an empty value.
- **Field protections, with their real scope:**
  - Lead's `image` is left out of the **list-view columns** only (`core_sales.py:605-609`,
    `frappe_core/api/doc.py:285-302`): it stays in the list view's `rows` and in each row of its
    `data`, and record and resource responses carry it (Codex R-50).
  - Lead's `converted` is left out of the **filter and group-by menus** the metadata offers
    (`core_sales.py:713-716`, `frappe_core/metadata.py:111-171`); filtering on it stays
    available wherever `backend/` accepts it (onboarding filters on it, `api/onboarding.py:20-26`).
- **Field lists** (the old serializer exposes every concrete column and the inline children,
  `frappe_core/serializers.py:244-271`). `DOCUMENT_FIELDS` is v2's standard set (`name`,
  `owner`, `modified_by`, `creation`, `modified`, `idx`, `docstatus`, `_assign`, `_liked_by`,
  `_comments`, `_user_tags`); the standard read-only ones are `owner`, `modified_by`,
  `creation`, `modified`, `_assign`, `_liked_by`, `_comments`, `_user_tags`
  (`core/serializers.py:20-29`). Lead and Deal declare no other read-only column.
  `SLA_FIELDS` = `sla`, `sla_creation`, `sla_status`, `response_by`, `first_response_time`,
  `first_responded_on`, `last_response_time`, `last_responded_on`, `communication_status`
  (`core_sales.py:163-195`).

  | Resource | Serializer fields | Filterable = sortable = readable |
  |---|---|---|
  | Lead | `DOCUMENT_FIELDS`, `naming_series`, `salutation`, `first_name`, `middle_name`, `last_name`, `gender`, `lead_name`, `job_title`, `organization`, `status`, `email`, `website`, `mobile_no`, `phone`, `no_of_employees`, `annual_revenue`, `lead_owner`, `source`, `industry`, `territory`, `image`, `converted`, `total`, `net_total`, `facebook_lead_id`, `facebook_form_id`, `lost_reason`, `lost_notes`, `SLA_FIELDS`; inline `products`, `status_change_log`, `rolling_responses` | the same without the three collections |
  | Deal | `DOCUMENT_FIELDS`, `naming_series`, `organization`, `organization_name`, `probability`, `annual_revenue`, `website`, `next_step`, `lead`, `erpnext_customer`, `deal_owner`, `email`, `mobile_no`, `phone`, `status`, `territory`, `source`, `industry`, `no_of_employees`, `job_title`, `lead_name`, `salutation`, `first_name`, `last_name`, `gender`, `contact`, `currency`, `total`, `net_total`, `deal_value`, `lost_reason`, `lost_notes`, `exchange_rate`, `expected_deal_value`, `expected_closure_date`, `closed_date`, `SLA_FIELDS`; inline `contacts`, `products`, `status_change_log`, `rolling_responses` | the same without the four collections |
  | Lead Status | `DOCUMENT_FIELDS`, `lead_status`, `color`, `position`, `type` | the same |
  | Deal Status | `DOCUMENT_FIELDS`, `deal_status`, `color`, `position`, `probability`, `type` | the same |
  | Lead Source | `DOCUMENT_FIELDS`, `source_name`, `details` | the same |
  | Lost Reason | `DOCUMENT_FIELDS`, `lost_reason`, `description` | the same |
  | CRM Product | `DOCUMENT_FIELDS`, `naming_series`, `product_code`, `product_name`, `disabled`, `erpnext_item_code`, `image`, `description`, `standard_rate` | the same |

  | Child | `CHILD_FIELDS` (`CHILD_STANDARD` = `DOCUMENT_FIELDS`) |
  |---|---|
  | CRM Products (polymorphic) | `CHILD_STANDARD`, `parent`, `parenttype`, `parentfield`, `product_code`, `product_name`, `qty`, `rate`, `amount`, `discount_percentage`, `discount_amount`, `net_amount` |
  | CRM Contacts (FK) | `CHILD_STANDARD`, `parent_deal`, `parenttype`, `parentfield`, `contact`, `full_name`, `email`, `mobile_no`, `phone`, `gender`, `is_primary` |
  | CRM Status Change Log (polymorphic) | `CHILD_STANDARD`, `parent`, `parenttype`, `parentfield`, `from`, `to`, `from_date`, `to_date`, `duration`, `from_type`, `to_type`, `last_status_change_log`, `log_owner` |

  **`searchable_fields = ()`** on every resource. **Link search** (`search/`) matches `name` and
  the `SEARCH_FIELD`: `lead_name` for Lead, `organization` for Deal (`core/mixins/search.py:40-73`).
  **The quick-filter list** is separate metadata, not search: Lead `status`, `email`,
  `lead_name`, `organization`, `converted`; Deal `organization`, `email`, `status`
  (`api/doc.py:126-137`; CONFIGURATION's `quick_filters.py`).
- **Reference data: a CRM role for every action** (**PE-49**, opened in SLA for Communication
  Status and Holiday List; SALES adds Lead Status, Deal Status, Lead Source, Lost Reason and CRM
  Product; DECISIONS 83). `backend/` registers no rule for them. Upstream gives a Sales User read
  only on Lead Source (`crm_lead_source.json:39-70`); that split is not built. Default rows by
  data migration (`5_lists.md` §E: statuses, sources, lost reasons).
- **`create_deal` creates no record its caller could not create through that record's own
  route** (DECISIONS 84). Order: the Deal create check on the candidate payload (403 "Not
  permitted to create CRM Deal", title "Not Permitted"); then, inside the transaction, **only
  when a new Contact is about to be created** (no `contact` given, a name, email or mobile
  given, and `contact_exists` found none), the Contact resource's create decision (403 "Not
  permitted to create Contact"); and **only when a new Organization is about to be created**
  (no `organization`, an `organization_name` with no organization of that name), the
  Organization resource's (403 "Not permitted to create CRM Organization"). Reusing an existing
  contact or organization asks no create check. Old answers and field building otherwise.
- **The stranger primary** (`core_sales.py:961-979`; `test_deal_endpoints.py:119-132`):
  `set-primary-contact/` naming a contact not on the deal answers `true`, demotes every row,
  and the deal's `email` and `mobile_no` are cleared.
- **A contact's save updates the `email` and `mobile_no` of the deals where it is the primary
  contact**, as upstream (`crm/api/contact.py:9-26`; owner's answer, CONTACTS §6 row E, A-48
  "Carried forward"). A difference from `backend/`: **PE-51**; CONTACTS §5's "neither does
  backend_v2" line is corrected in the same commit.

## 5. Design

- `sales/models.py` (Lead, Deal, the children), the vocabularies in the same app;
  `sales/permissions.py` (the CRM-role check and the hierarchy rule as `list_rule` /
  `has_object_rule`, and `ROW_RULES` for the link scan); `sales/services.py` (conversion,
  `create_deal`, the deal-contact calls, `get_linked_deals`, the contact-to-deal sync);
  `sales/views.py`, `sales/urls.py`.
- Lead and Deal carry `SLAFieldsMixin` (SLA), declare `POLYMORPHIC_CHILD_TABLES` for products,
  the status change log and rolling responses, and call the ASSIGNMENTS seams; owner sync is
  SALES' own handler (ASSIGNMENTS "Deferred seams").
- **The assignment seam:** both models set `RUNS_ASSIGNMENT_RULES_AFTER_OWNER_SYNC = True`
  (so the generic `post_save` hook skips them, `activities/engine.py:403-412`) and call
  `engine.run_after_save(instance, by=user)` once, after the owner sync, on each full save
  (`core_sales.py:453-466`, `:701-704`, `:1037-1042`). A create with children is two model
  saves, so two runs in all, never the generic hook as well.
- **CRM Product** fills a blank `product_name` from `product_code` on every save
  (`taxonomy.py:191-200`; `test_crm_behaviour.py:243-250`).
- **Routes** (Codex SC-SALES Q4; `API_CONTRACT.md` §1), each a PORT_MAP row with its reshaping:

  | Old path | New route |
  |---|---|
  | `crm_lead.convert_to_deal` | `POST /api/v1/leads/<name>/convert-to-deal/` |
  | `crm_deal.create_deal` | `POST /api/v1/deals/create-with-contact/` |
  | `crm_deal.add_contact` | `POST /api/v1/deals/<name>/add-contact/` |
  | `crm_deal.remove_contact` | `POST /api/v1/deals/<name>/remove-contact/` |
  | `crm_deal.set_primary_contact` | `POST /api/v1/deals/<name>/set-primary-contact/` |
  | `crm_deal.api.get_deal_contacts` | `GET /api/v1/deals/<name>/contacts/` |
  | `onboarding.get_first_lead` | `GET /api/v1/onboarding/first-lead/` |
  | `onboarding.get_first_deal` | `GET /api/v1/onboarding/first-deal/` |
  | `contact.get_linked_deals` | `GET /api/v1/contacts/<name>/linked-deals/` |

  The resource routes: `leads/`, `deals/`, `lead-statuses/`, `deal-statuses/`, `lead-sources/`,
  `lost-reasons/`, `products/`.

## 6. Tests to port (S14)

Function counts (Codex SC-SALES F6):

| File | Functions | SALES | Elsewhere |
|---|---|---|---|
| `test_conversion.py` | 22 | 22 | — |
| `test_lead_endpoints.py` | 8 | 8 | — |
| `test_deal_endpoints.py` | 16 | 16 (`:119-132` pins the unknown primary contact) | — |
| `test_status_lifecycle.py` | 12 | 12 | — |
| `test_owner_assignment.py` | 10 | 10 | — |
| `test_deal_forecasting.py` | 21 | 21 | — |
| `test_child_rows.py` | 9 | 9 | — |
| `test_crm_behaviour.py` | 45 | 31 | Call Log `:212-240`, Task `:493-498` (ACTIVITIES); `test_select_options_match_the_json_exactly` (`:282-314`) waits until every doctype it scans exists |
| `test_permissions.py` | 54 | 39: the Lead/Deal matrix and routes `:115-328`, Lead create `:423`, query and list-view protection `:538-699`, the registered-rule set `:757-870` and registration `:873-884`, owner columns `:892-918` (recounted with `:757-870`: still 39; no part of it is another unit's) | ACCOUNTS tree `:712-749` (4); NOTIFICATIONS `:358-509` (10, without `:423`); `:887-890` obsolete under PE-29 |
| `test_phase3_endpoints.py` | 73 | 28: products `:800-874`, bulk actions `:935-1017`, Lead metadata `:1054-1106`, Lead/Deal client and shared actions `:1181-1359`, `:1376`, `:1413-1432` | ACTIVITIES `:556-762`, `:892-905`, `:1362-1374`; DASHBOARD `:1152-1179` |
| `test_unrouted_doctypes.py` | 8 | 4: `:44-57`, `:61-73`, `:109-141`, `:148-160` | — |
| `test_list_definitions.py` | 6 | 0 | all Task, Note, Call Log (ACTIVITIES) |
| `test_doc_caches.py` | — | `:235-295` (3, from ASSIGNMENTS) | — |
| `test_sla_selection.py`, `test_sla_timing.py` | 11, 8 | `:89`; `:233` | the rest is SLA's (`:207` included: it saves a policy only). **Not ported: `:96`**, the old `0012` backfill of `Open` onto existing leads and deals: v2's Lead and Deal tables start empty, so there is nothing to backfill (DECISIONS 86) |
| `test_assignment_notifications.py` | 6 | 1, 2, 3, 5 | 4, 6 (ACTIVITIES) |
| `test_hierarchy_access.py` | 7 | none (the hierarchy doctype's, ACCOUNTS) | — |

**The row-rule matrix** is `test_permissions.py:115-328`, ported; SALES adds the route-by-caller
matrix below on top of it, and the CRM-role cases of PE-50.

### The protection matrix (Lead and Deal)

**Callers:** (a) no CRM role; (b) the record's owner; (c) a manager in the hierarchy over the
owner (a subordinate's record); (d) a peer in the hierarchy; (e) a user with an Open ToDo on the
record; (f) one whose ToDo is Closed; (g) one whose ToDo is Cancelled; (h) a Sales Manager
outside the hierarchy; (i) System Manager; (j) Administrator. **Expected:** (a) and (d) and (g)
see nothing: an empty list, and 403 "No permission for CRM Lead {name}" / "…CRM Deal {name}" on
every record route (rename: 417 "You need write permission on … to rename"); (b), (c), (e),
(f), (h), (i), (j) see and use the record. Create: (a) is refused ("Not permitted to create CRM
Lead"); any CRM role may create, the candidate payload passing the object rule (`:219`). A
PATCH that moves `lead_owner` / `deal_owner` is **not** refused: `backend/` declares no destination check for Lead or Deal (`permissions/__init__.py:278` is attachments only), so a caller who may write the record may set its owner to anyone; the guard pins it (A-115). No new refusal without a PE.

| Route | Milestone | Guard test (parametrised over callers (a)-(j)) |
|---|---|---|
| list; record GET, PATCH, DELETE; `value/`; `permissions/`; create (candidate payload); PATCH changing the owner | sales-4 (Lead), sales-6 (Deal) | `test_lead_protection.py::test_every_record_route`, `test_deal_protection.py::test_every_record_route`; `::test_create_and_owner_change` |
| `search/`; rename | sales-4 / sales-6 | same files, `::test_search_and_rename` |
| list view, bulk update, bulk delete, export, linked documents | sales-10 (Lead), sales-11 (Deal) | `test_lead_protection.py::test_every_shared_action_for_each_caller`, `test_deal_protection.py::test_every_shared_action_for_each_caller`; the carried old cases in `test_lead_shared_actions.py`, `test_deal_shared_actions.py` |
| `convert-to-deal/` | sales-7 | `test_conversion_routes.py::test_conversion_for_each_caller` |
| `add-contact/`, `remove-contact/`, `set-primary-contact/`, `contacts/` | sales-8 | `test_deal_contact_routes.py::test_each_action_for_each_caller` |
| `create-with-contact/`, onboarding, `contacts/<name>/linked-deals/` | sales-9 | `test_sales_misc_routes.py::test_create_with_contact_for_each_caller`, `::test_onboarding_answers_only_what_the_caller_may_read`, `::test_linked_deals_for_each_caller` |
| realtime `doc_subscribe` to a Lead / Deal | sales-4 / sales-6 | `test_realtime_socket.py` Lead and Deal cases (NOTIFICATIONS §7) |

## 7. Milestones (small: one resource or one behaviour each)

| Milestone | Holds | Proof (tests) |
|---|---|---|
| sales-0 | this spec, PORT_MAP rows and routes, README, PE-49's SALES part, PE-50, PE-51, CONTACTS §5's line | PORT_MAP readers |
| sales-1 | the vocabularies and their default rows; CRM Product's `product_name` fill | `test_crm_behaviour.py:243-250`; new `test_sales_vocabularies.py` (PE-49 per route, rows by migration); `test_seed_defaults.py` status/source cases |
| sales-2 | the shared child models: CRM Products (amounts, parent totals), CRM Status Change Log | `test_phase3_endpoints.py:800-874` (model parts), `test_child_rows.py` product cases |
| sales-3 | **Lead model and save**: fields, naming, validation, status default and change log, SLA seam, owner sync, `run_after_save`, delete cleanup | `test_status_lifecycle.py` (Lead), `test_owner_assignment.py` (Lead), `test_crm_behaviour.py` Lead cases, `test_assignment_notifications.py` 1, 2, 3, 5, `test_doc_caches.py:235-295`, `test_sla_selection.py:89`, `:96`, `test_route_surface_review.py:114` |
| sales-4 | **Lead routes and protection**: resource, PE-50, hierarchy rule, search, rename, realtime subscribe | `test_permissions.py:115-328` (Lead), `:423`, `:538-699` (Lead), `:757-884`, `:892-918`; `test_lead_endpoints.py`; `test_lead_protection.py` |
| sales-5 | **Deal model and save**: fields, forecasting, exchange rate, CRM Contacts (fetch, primary), SLA seam, owner sync, `run_after_save` | `test_deal_forecasting.py`, `test_status_lifecycle.py` (Deal), `test_owner_assignment.py` (Deal), `test_child_rows.py` Deal cases, `test_sla_timing.py:233`, `test_exchange_rate.py:176` |
| sales-6 | **Deal routes and protection** | `test_permissions.py` Deal parts, `test_deal_endpoints.py` record cases, `test_deal_protection.py` |
| sales-7 | conversion and `convert-to-deal/` | `test_conversion.py` (22), `test_conversion_routes.py` |
| sales-8 | the deal-contact actions and `contacts/`; the contact-to-deal sync (PE-51) | `test_deal_endpoints.py:119-132` and the contact actions, `test_deal_contact_routes.py`, `test_contact_rules.py:121-191` parts |
| sales-9 | `create-with-contact/`, onboarding, `linked-deals/` | `test_deal_endpoints.py` create cases (`test_create_deal_endpoint.py`), `test_sales_misc_routes.py` |
| sales-10 | Lead's shared actions and list view, with their carried tests | §9, §11 Lead parts; `test_lead_protection.py::test_every_shared_action_for_each_caller`, `test_lead_shared_actions.py` |
| sales-11 | Deal's shared actions and list view, with their carried tests | §9, §10, §11 Deal parts; `test_deal_shared_actions.py` |
| sales-12 | the `.http` blocks (`03`, `04`, `02`, and the waiting blocks of `05`, `07`, `12`) and the body diff | the `.http` runner against v2; **the old-against-new body diff is outstanding** (below) |

**Outstanding: SALES' body diff** (`temp` A-145, A-147). The owner postponed the old-against-new
body diff: it needs the comparison database D-16 decided on (a fresh old-backend database filled
by its own migrations and seed commands, not `opencrm`, which this work no longer touches) and
one line in the main checkout's `backend/.env`, the owner's. Once that database exists, with
the old backend from the main checkout on 8000 and v2 on 8001, run from `backend_v2/`, one file
at a time:

```powershell
.venv\Scripts\python.exe scripts\parity_diff.py http\02_resource_grammar.http --old http://localhost:8000 --new http://localhost:8001
.venv\Scripts\python.exe scripts\parity_diff.py http\03_leads.http --old http://localhost:8000 --new http://localhost:8001
.venv\Scripts\python.exe scripts\parity_diff.py http\04_deals.http --old http://localhost:8000 --new http://localhost:8001
.venv\Scripts\python.exe scripts\parity_diff.py http\05_contacts_organizations.http --old http://localhost:8000 --new http://localhost:8001
.venv\Scripts\python.exe scripts\parity_diff.py http\07_views_and_metadata.http --old http://localhost:8000 --new http://localhost:8001
.venv\Scripts\python.exe scripts\parity_diff.py http\12_settings_singletons.http --old http://localhost:8000 --new http://localhost:8001
```

## 8. Decided (spec check, `temp` A-110)

| # | Question | Decision |
|---|---|---|
| 1 | `create_deal`'s nested creates | Keep the old answers; ask the Contact and Organization CRM-role decision first (DECISIONS 84) |
| 2 | An unknown primary contact | Keep (old and upstream); pinned by `test_deal_endpoints.py:119-132` |
| 3 | The two `contact_exists` | Keep both |
| 4 | Routes | Codex's nine, §5 |
| 5 | The matrix | Port `test_permissions.py:115-328`; the rest is wider route coverage |
| 6 | The vocabularies' rule | A CRM role, PE-49 (not PE-29; DECISIONS 83) |
| 7 | Lead and Deal without a CRM role | No access (owner, `5_lists.md` §E), PE-50 |
| 8 | Contact-to-deal email and mobile sync | Built, as upstream (owner's answer), PE-51 |
| 9 | `CRMContacts.contact` CASCADE, `CRMDeal.contact` SET_NULL | As `backend/`; no PE (A-114) |
| 10 | Assignment runs | `RUNS_ASSIGNMENT_RULES_AFTER_OWNER_SYNC = True`; one `run_after_save` per full save (A-114) |

## 9. Carried from FOUNDATION and SHARED_ACTIONS

- `test_child_rows.py` Deal cases (products, contacts); `test_unrouted_doctypes.py` Deal and
  assignment cases.
- Lead and Deal opt in to bulk delete, linked documents, bulk update, search, rename, export;
  `test_delete_dialog_links.py` / `test_unlink_linked_docs.py` (Deal comments and tasks with
  ACTIVITIES; Contact-on-Deal unlink; Deal-Organization unlink/delete; write-denied Deal;
  converted Lead-Deal unlink); the Deal linked-document title (`organization_id`,
  `api/doc.py:465-466`); `test_rename.py` Lead unique columns and Deal links;
  `test_bulk_actions.py` Lead bulk update; `test_export_query.py` Lead row-rule cases;
  `test_reference_doctype_search.py:56-82` (with ACTIVITIES); `test_conditions.py:279-295`;
  `test_delete_link_check.py` a hidden CRM Notification blocking a Deal; Lead `lead_name` and
  Deal `organization` stay readable and filterable (A-12).

## 10. Carried from CONTACTS (`CONTACTS.md` §9)

`get_linked_deals`; `CRMContacts.contact` CASCADE and `CRMDeal.contact` SET_NULL, as `backend/`
(no PE: they match the old backend; upstream refuses the contact's delete); `CRMDeal.organization` PROTECT and
the PROTECT FKs to CRM Industry; the contact-to-deal sync (§4, PE-51); `test_rename.py` (all),
`test_contact_rules.py:121-133`, `:136-147`, `:183-191`, `test_salutation_gender.py:76-87`,
`:128-140`; `.http` `05` 0.2-0.4, 4.1-4.5, 5.2, 5.5, 8.1.

## 11. Carried from CONFIGURATION, NOTIFICATIONS, ASSIGNMENTS and SLA

- CONFIGURATION: `refresh_exchange_rates` and `test_exchange_rate.py:176` (`CONFIGURATION.md`
  :251, :266); the shared exchange-rate piece for Organization and Deal (A-85 F9); the Lead and
  Deal list-view opt-ins and the cases `test_phase4_metadata.py:562`, `:223`, `:900-940` (the
  named-view defaults); the SALES part of `test_kanban_defaults.py:23-33` (`:36-50` is
  ACTIVITIES'); the Lead/Deal status, source, quick-filter and seeded-script cases of
  `test_seed_defaults.py` (`CONFIGURATION.md:98-106`, `:567-579`); `.http` `12` 1.13, `07`
  9.1-9.5, 9.8, 9.10, 9.15; Lead and Deal versions.
- NOTIFICATIONS (§7): the Lead and Deal realtime and subscribe cases; `test_permissions.py:423`
  (`test_leads_are_still_creatable`); `test_delete_link_check.py:137-157`.
- ASSIGNMENTS ("Deferred seams"): owner sync on a ToDo write; `run_after_save` after it; the
  hierarchy rule's direct ToDo query; notification tests 1, 2, 3, 5; the engine cases on Lead;
  `test_doc_caches.py:235-295`.
- SLA (`SLA.md` §5 "Deferred seams"): the mixin and `POLYMORPHIC_CHILD_TABLES` on Lead and Deal,
  the two save calls each, the links to Communication Status, the `Open` default and its backfill
  (`test_sla_selection.py:89`, `:96`), conversion's SLA block and `Replied`,
  `test_route_surface_review.py:114`, `test_deal_uses_the_same_sla_engine`.
