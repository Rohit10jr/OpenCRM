# DATA_IMPORT — CSV import of new records, and the import template

**Status: Built (6 Dec 2026, di-0 to di-4; `temp` A-197; spec check Q-134, A-198, Codex R-75;
spec review Q-135, A-199, Codex R-76, every finding applied; the milestones' reviews R-77 and
R-78, A-201, A-202; DECISIONS 106 to 109).** Read from `backend/` at
`django-rebuild` `25dd711`, and the version-15 originals (`git show
version-15:frappe/core/doctype/data_import/{importer,exporter,data_import}.py`). Paths under
`backend/` unless stated; `B:` is `backend/crm_app/`, `V2:` is `backend_v2/`. **Two
DATA_IMPORT parity exceptions, PE-80 and PE-81** (§8 B); the approved exceptions
an imported document shows are listed in §8 A. The routes are PORT_MAP rows and the task follows
PE-6. Committed in di-0 on
`rebuild/data-import-0`.

## 1. Scope

`core/data_import/` (REBUILD_PLAN's `core` row: "Data Import in `core/data_import/`"). The
`PORT_MAP.md` rows under **DATA_IMPORT** (`V2:docs/PORT_MAP.md:404-424`):

- **Doctypes (2):** Data Import (routed, System Manager only), Data Import Log (withheld: no
  route; `specs/UNROUTED_DOCTYPES.md`).
- **Method paths (4):** `frappe.core.doctype.data_import.data_import.download_template`,
  `get_preview_from_template`, `get_import_logs`, `form_start_import`.
- **The job:** `crm.data_import.start` (`B:data_import/run.py:206-234`).

What parity means: **an uploaded CSV, inserting new records only**, into the six importable
doctypes `CRM Lead`, `CRM Deal`, `Contact`, `CRM Organization`, `CRM Task`, `CRM Call Log`
(`IMPORTABLE_DOCTYPES`, `B:data_import/documents.py:16-25`). Google Sheets, Excel uploads and
"Update Existing Records" are refused on save; failed rows cannot be downloaded
(`specs/KNOWN_ISSUES.md` §8). The template download offers CSV and Excel.

V2 holds the whole unit: the two models in `V2:core/models.py` (migration `core/0005`), the
naming strategy `DataImportTimestamp` (`V2:core/naming.py:73-79`), the rest in
`V2:core/data_import/`, and the task in `V2:core/tasks.py` (§5; `V2:docs/AS_BUILT.md`).

**The screen** is the framework's `DataImport` component (`frontend/src/pages/DataImport.vue`,
`@framework/ui/components/DataImport`, aliased to `CRM\frappe\ui\src`). Besides the four paths
it uses the Data Import list (fields `name`, `reference_doctype`, `import_type`, `status`,
`creation`, `mute_emails`, `import_file`, `google_sheets_url`, `template_options`; filters on
`name` and `status`; ordered `modified desc`; `DataImport.vue:80-95`, `DataImportList.vue:157-164`),
`insert` and `set_value` (`DataImportList.vue:168-176`, `UploadStep.vue:258-270`,
`MappingStep.vue:100`, `:157`), `getdoctype` for the target doctype (`DataImport.vue:97`),
`upload_file` for a file attached to nothing (`UploadStep.vue:224-248`), and the socket event
`data_import_refresh` (`PreviewStep.vue:202`). In v2 those are `data-imports/` (this unit),
`GET /api/v1/meta/doctype/` (CONFIGURATION, built) and `POST /api/v1/files/upload/`
(ACTIVITIES, built). The template download is a plain `fetch` GET (`TemplateModal.vue:164-181`,
`UploadStep.vue:318-340`); the global fetch interceptor adds the bearer header to any
same-origin `/api/` URL (`frontend/src/main.js:45-53`, `frontend/src/auth/interceptor.js:22-51`),
so the new `/api/v1/` route authenticates the unchanged screen with no server accommodation.

## 2. Depends on

SALES (Lead, Deal), CONTACTS (Contact, Organization), ACTIVITIES (Task, Call Log, File and
`files/upload/`), ASSIGNMENTS (the rules an imported Lead or Deal runs), NOTIFICATIONS
(`publish`), CONFIGURATION (`meta/doctype/`), SHARED_ACTIONS (`core/mixins/export.py`'s
`to_xlsx_bytes`). All merged (`V2:specs/README.md:30-34`).

## 3. What the old backend does

### 3.1 The models (`frappe_platform/models.py:745-815`)

**Data Import**, named `DataImportTimestamp()` ("<doctype> Import on <time>", generation time,
`:787-790`), ordered `-modified`; version-15 has no `allow_rename` (`data_import.json:179-195`):

| Field | Type, default | Notes |
|---|---|---|
| `reference_doctype` | char 140 | link to DocType |
| `import_type` | char 50, "" | "" becomes "Insert New Records" on save |
| `import_file` | char 500, "" | an attach field: a file URL |
| `template_options` | text, "" | JSON: `column_to_field_map` and per-column options |
| `status` | char 20: Pending, Success, Partial Success, Error, Timed Out; default Pending | read-only |
| `template_warnings` | text, "" | read-only |
| `mute_emails` | bool, True | stored, never read |
| `google_sheets_url` | char 500, "" | refused when non-blank |
| `payload_count` | int, 0 | read-only |
| `submit_after_import`, `show_failed_logs` | bool, False | stored |
| `job_claimed_at` | datetime, null | sensitive: never served (`Port only:`, `:776-778`) |

Deleting an import deletes its logs in the same transaction (`:792-796`).

**Data Import Log** (`:799-815`), withheld, hash-named, ordered `log_index`:

| Field | Type, default |
|---|---|
| `data_import` | char 140, indexed |
| `log_index` | integer, 0 |
| `success` | boolean, False |
| `row_indexes` | text, blank, "" (JSON list) |
| `docname` | char 140, blank, "" |
| `messages` | text, null, blank (JSON list) |
| `exception` | text, blank, "" (traceback) |

**Who:** System Manager, or Administrator by name, for every operation on both doctypes
(`B:permissions/data_import.py:18-26`; `platform_docs.py:47`, `:71-72`;
`B:permissions/__init__.py:212-220`); everyone else an empty list and a refusal, on the generic
resource and every `frappe.client.*` door (`Port only:` the role, not the target doctype's
`import` right, UPSTREAM_BUGS 68). Version-15's role tables give System Manager every operation
on both (`data_import.json:179-188`, `data_import_log.json:67-76`); Administrator's access is
the old backend's name check. The screen offers Import only to them (`ViewControls.vue:203-215`,
`:364`).

### 3.2 Save validation (`B:data_import/validation.py`, a `pre_save` signal)

1. A save touching only the job's fields (`status`, `template_warnings`, `job_claimed_at`,
   `modified`, `modified_by`) skips everything (`:14-26`, `Port only:`: upstream's job uses
   `db_set`).
2. No file, or a changed file: `template_options` and `template_warnings` cleared (`:28-37`).
3. 417, title "Message" (`throw`'s default, `frappe_core/exceptions.py:44-56`): "Data Import is
   not allowed for {0}. Enable 'Allow Import' in DocType settings." for a doctype outside the six
   (`:39-44`).
4. 417, title "Message": "Google Sheets imports are not supported"; "Updating existing records
   is not supported" (`:49-52`, `Port only:`, UPSTREAM_BUGS 76); a blank `import_type` becomes
   Insert.
5. With a file: it is found and read (§3.3), parsed (§3.4) and `payload_count` set to the number
   of payloads; warnings do not refuse the save (`:56-60`); a file error (not CSV, unreadable)
   does.

### 3.3 Finding and reading the file (`B:data_import/documents.py:35-65`)

Only the stored `import_file`: the first File row at that URL the **current user may read**
(`frappe_platform/files.py:161-176`), else 417 "Invalid template file for import", title
"Message" (the default; no explicit title is supplied); an extension other than `.csv` is 417
"Import template should be of type .csv, .xlsx or .xls", title "Template Error" (`Port only:`,
UPSTREAM_BUGS 76); the path must resolve under `/files` or `/private/files` (`files.py:72-95`),
else, and on a read error, the same 417 "Invalid template file for import", title "Message". No route reads a path or URL the caller chose, and nothing goes outside this machine.
V2's helpers do the same with an explicit user: `V2:activities/file_views.py:58-71`
(`find_file_by_url(url, user)`) and `V2:activities/files.py:110-134` (the confinement).

### 3.4 Parsing (`B:data_import/importer.py`, version-15 `importer.py` name for name)

- **Decoding:** utf-8, windows-1250, windows-1252 in turn, else "Unknown file encoding. Tried
  utf-8, windows-1250, windows-1252."; a leading byte-order mark removed (`:134-137`, `Port
  only:`); cells stripped, a `'` guarding a formula character (`= + - @ \t \r`) removed, empty
  cells `None`; a CSV error is "Not a valid Comma Separated Value (CSV File)".
- **Template:** blank rows skipped (row numbers still count them); the first row is the header;
  no header or no data row is 417 "Import template should contain a Header and atleast one
  row.", title "Template Error" (upstream crashes). **Column validation receives `raw_data[1:]`
  exactly** (`:175-185`, `:476-478`): when blank rows precede the header, the header row itself
  is among each column's values used for format and value validation.
- **The matching dictionary** (`:746-813`): each parent field by label (first wins), fieldname
  and "Label (fieldname)"; each child field by "Label (Table Label)" and `table.fieldname`;
  `name` / `ID`, child `table.name` / "ID (Table)"; the standard parent fields Owner and Document
  Status; the standard child fields Parent, Parent Type, Parent Field and Row Index; a `field:`
  autoname adds "ID (label)" and maps `ID` and `name` to that field; no-value fieldtypes left out;
  rebuilt on every lookup (no cache).
- **Columns** (`:537-622`): `column_to_field_map[str(index)]` overrides the header; "Don't
  Import", duplicates, untitled and unknown columns are skipped with a warning; on insert an ID /
  `name` column is skipped (`Port only:`, `:595-598`); Contact's `email_id`, `phone`,
  `mobile_no` go to its child tables (`Port only:`, `:543-555`).
- **Values** (`:365-442`, `:624-709`): Select against its options; Link by primary key (an
  unregistered target passes); **Date and Datetime** parsed by a per-column majority format
  guess, a tie to the format seen first (`Port only:`, `:637-639`), and emitted as ISO text;
  **Time** takes part in the format guess but its cell passes through as text; Check from
  t/f/true/false/yes/no/y/n then integer; Int; Float, Currency, Percent (commas removed);
  Duration "d h m s" to seconds, an invalid one a warning and the cell dropped (`Port only:`,
  `:414-416`).
- **Rows** (`:229-361`, `:455-458`): a short row padded (`Port only:`) with "Row has less values
  than columns"; a long one "Row has more values than columns"; a row with parent values starts a
  document, following rows with blank parent columns add child rows; no defaults from `new_doc`.
- **Contact** (`:261-273`, `:308-349`, `Port only:`): a row's `email_id` becomes an `email_ids`
  row; its `phone` and `mobile_no` become `phone_nos` rows — **two rows when the numbers differ**
  (`is_primary_phone` on the phone's, `is_primary_mobile_no` on the mobile's), **one row carrying
  both flags when they are equal**. If no email row has `is_primary`, it is set on the first email
  row; **independently** for `is_primary_phone` and for `is_primary_mobile_no`, if no phone row
  has that flag, it is set on the first phone row (`:261-273`, `:335-349`;
  `test_data_import_parsing.py:315-331`).
- **Warnings** and their exact key sets: Appendix A. Only warnings whose `type` is `info` are
  advisory; any other (no `type`, or `warning`) stops the import (§3.6).
- **The preview** (`:196-227`, `:711-743`; `documents.py:68-80`):
  - `columns`: first `{"header_title": "Sr. No", "skip_import": true}`; then each column with
    `index`, `column_number`, `doctype`, `header_title`, `map_to_field`, `date_format`, `df`,
    `skip_import`, `warnings`; a child-table column adds `is_child_table_field` and
    `child_table_df`. `df` and `child_table_df` each hold `fieldtype`, `fieldname`, `label`,
    `options`, `parent`, `reqd`, `default`, `read_only`.
  - `data`: `[row_number, *cells]` per row, at most 10; the cells are each row's unchanged
    `Row.as_list()`, the stripped CSV cells: no conversion and no short-row padding show here
    (`:275-281`, `:463-464`).
  - **only when there are more than ten rows:** `max_rows_exceeded`, `max_rows_in_preview`,
    `total_number_of_rows`.
  - `warnings`: every warning, flat, in this order: the import file's, then each column's in
    header order, then each row's in data order.
  - `import_log`: always present from the route, ordered by `log_index` ascending, at most 10
    `{row_indexes (JSON string), success}`.

### 3.5 The four paths (`B:api/data_import.py`)

All authenticated (401 otherwise). Preview, logs and start answer `{"message": ...}`; the
template answers the file itself.

| Path | Verbs | Inputs | Checks, in order | Answer |
|---|---|---|---|---|
| `download_template` (`:26-68`) | GET/POST | `doctype`, `export_fields` (JSON `{doctype or table field: [fields]}`), `export_records` (`blank_template`, `5_records`, else all), `export_filters`, `file_type` (CSV), any other ignored (the screen also sends `export_page_length`) | `only_for(["System Manager"])`: 403 "Not permitted" (Administrator by name passes, `B:api/user.py:28-34`; `Port only:`, UPSTREAM_BUGS 82); 403 "{doctype} is not available for data import", title "Not Permitted"; a permission-filtered one-row read, an empty result accepted (`:53`, `frappe_core/query.py:228-251`) (the registry refusal at `:49-52` cannot be reached after the six-doctype check, and is not carried); 417 "File type must be CSV or Excel" (`Port only:`, UPSTREAM_BUGS 83) | a raw file response, not JSON: `text/csv` or the xlsx type, `attachment; filename="{doctype}.csv"` / `.xlsx` (`B:data_import/exporter.py:314-327`) |
| `get_preview_from_template` (`:71-91`) | GET/POST | `data_import`; `import_file`, `google_sheets_url` accepted and **ignored** (`Port only:`, UPSTREAM_BUGS 77) | 404 "Data Import {name} not found"; read on the import, else 403 "Not permitted to read Data Import {name}" | `null` without a file; else the preview (§3.4) |
| `get_import_logs` (`:94-102`) | GET/POST | `data_import` | the same 404 and read check | up to 5000 `{success, docname, messages, exception, row_indexes}` by `log_index` (`run.py:33-38`) |
| `form_start_import` (`:105-126`) | POST | `data_import` | the 404; write on the import, else 403 "Not permitted to write Data Import {name}" | the claim (§3.6): `false` if already claimed, else the job queued and `true`; a queueing failure releases the claim and raises |

**The template** (`B:data_import/exporter.py:120-327`): fields per `export_fields` (unknown keys
and display or no-value fields dropped; `name` first as "ID"); data through the
permission-filtered list read ordered `creation desc`, child columns checked against the field
allowlist (`:241-252`) and children read in `idx` order; header labels, child "Label (Table
Label)", a clashing label falling back to the fieldname; continuation rows for extra child rows;
a blank template ends with two empty rows; CSV UTF-8 with `QUOTE_NONNUMERIC` and the formula
guard; booleans 0/1 and decimals as floats (`Port only:`, `:73-80`); Excel through
`to_xlsx_bytes`.

### 3.6 The job (`B:data_import/run.py`)

1. **Claim** (`:41-51`): one conditional UPDATE sets `job_claimed_at` where it is null or older
   than three hours (`Port only:`, UPSTREAM_BUGS 78).
2. **Task** `crm.data_import.start(data_import, user)`, soft limit 10,000 s (`:206-234`): as the
   user (`session_user`); a Postgres advisory lock on the import's name, else return (`Port
   only:`, UPSTREAM_BUGS 79); no claim, return; **write on the import re-checked**, else status
   Error; then `run_import`. A soft time limit sets Timed Out; any other exception is logged and
   sets Error. Finally, when it got past the claim check, the claim is released and
   `data_import_refresh` `{"data_import": <name>}` is published **with no user, to everyone**
   (as version-15, `data_import.py:160-176`); the lock is released.
3. **`run_import`** (`:101-190`, version-15 `import_data`): warnings cleared; the file parsed;
   any warning not of type `info` is saved to `template_warnings` and the run stops. On a rerun
   of a Partial Success or Error with every row logged, the failed logs are deleted and only
   their rows retried; rows already logged are skipped. **Each payload in one transaction**
   (`:140-156`): the document is written (§3.7), its success log and, the first time, status
   Partial Success, all committed together; on an exception the row's transaction rolls back and
   the failure is logged afterward with the traceback and the messages (`FrappeError.messages`,
   or DRF's flattened detail, else `[]`; stored as `[{"message": ...}]`, `:79-86`,
   `:157-171`). A soft time limit is re-raised, not logged (`Port only:`, UPSTREAM_BUGS 81).
   Final status: Error (all failed), Partial Success (some), Success (all), else Pending. No
   per-row progress event (`Port only:`, UPSTREAM_BUGS 80).

### 3.7 How a row is written

`client_insert` (`B:api/client.py:328-357`) = `frappe.client.insert`: a JSON object with a
doctype; the target's create rule on a candidate built from the row, as the importing user
("Not permitted to create {doctype}", 403); the registry serializer's `is_valid`; `save()` in
its own nested transaction. The shared serializer writes child rows and saves the parent again
(`frappe_core/serializers.py:145-177`). So every save hook of the six runs, no mandatory check
is skipped, and assignment rules apply to imported rows (version-15 inserts with `insert()`,
`importer.py:250-273`; its `apply` skips only patches, installs and the setup wizard).

## 4. Must not be lost

- **System Manager, or Administrator by name, on every door** of both doctypes; the log
  withheld; the four routes checked as §3.5 says.
- **Each row through its doctype's own create path** (§5): its create rule as the importing
  user, its serializer, its save hooks; the document, its success log and the first Partial
  Success in one transaction; a failure logged after its row rolled back, never aborting the
  import.
- **A start is claimed once** (one conditional update, the three-hour lease), a redelivered
  job never runs twice (the advisory lock), the worker re-checks write, and a rerun skips rows
  already imported.
- **Only the stored file, read with the caller's File permission**, confined to the file
  folders; the preview ignores a file or URL in the request; nothing leaves the machine.
- **Every message, warning, key set and status matches `backend/` verbatim;** its departures
  from version-15 are exactly the recorded UPSTREAM_BUGS behaviour summarized in §8 C.
- **The field protections:** `status`, `template_warnings` and `payload_count` sent by a client
  are silently ignored on create and PATCH; `job_claimed_at` is in no answer, `fields`,
  `filters`, `or_filters`, `order_by`, `group_by` or search.
- **The task owns one claim:** a delivery runs only under the claim it was given, and releases
  only that claim (§5).
- **Assignment rules apply to imported rows;** no import skip is added.
- **`data_import_refresh` is a broadcast** reaching the screen after every run.

## 5. Design

- **Where:** the two models in `core/models.py` (the app's models module, which the model guard
  requires; a `core` migration); the rest in `core/data_import/` — `permissions.py`,
  `importer.py`, `exporter.py`, `documents.py` (the importable set, the file), `validation.py`
  (called from the model's save, not a signal, rule 13), `serializers.py`, `services.py`
  (`get_data_import`, `preview`, `get_logs`, `claim`, `release`, `start`, `run_task` (the six
  states), `write_row`, `run_import`), `views.py`, `urls.py` (included from `core/urls.py`).
  The task is `core.tasks.start_data_import`, in `core/tasks.py`, because Celery discovers only
  an app's `tasks` module (A-201); it calls `services.run_task`. Services take `user=` (S16).
- **The row writer** (A-198, A-199; DI-2 finding 3, SR-DI-1 finding 3). Resolve the routed
  `DocumentViewSet` for the doctype's model through `routed_rule_map()` (`V2:core/resources.py:57-61`;
  `routed_viewsets()` is an unordered set), then:

  ```python
  viewset = viewset_class()
  candidate = viewset._candidate_instance(values)          # V2:core/views.py:179-190
  if viewset.has_object_rule(user, candidate, "create") is False:   # as DocumentViewSet.create, :344-350
      raise <the resource's 403 "Not permitted to create {doctype}">
  serializer = viewset.get_serializer_class()(data=values, context={"user": user})
  serializer.is_valid(raise_exception=True)
  document = serializer.save(user=user)   # its own atomic block is a savepoint inside run_import's
  ```

  And in `run_import`, the one authoritative transaction per row:

  ```python
  try:
      with transaction.atomic():
          document = write_row(doctype, values, user=user)
          create_log(..., success=True, docname=document.name, ...)
          if status != "Partial Success": save_job_field(import_, "status", "Partial Success")
  except SoftTimeLimitExceeded:
      raise
  except Exception as exc:
      create_log(..., success=False, ...)   # after the row rolled back
  ```

  Never `viewset.get_serializer()` outside a request (its context reads `self.request.user`,
  `V2:core/views.py:176-177`); the precedent is `V2:core/mixins/bulk_update.py:42-47`. Never
  `sales/services.py:create_deal`, which also creates contacts and organizations. None of the six
  viewsets overrides `create`, `perform_create`, `get_serializer` or `get_serializer_context`, so
  this keeps every rule, serializer and save hook. **`run_import` owns the row transaction**: it
  opens it around `write_row`, the success log and the first Partial Success update; a caught
  failure is logged after that transaction rolled back. `core` reaches the six through the URL
  configuration, not by importing the apps.
- **The job** (A-199, DECISIONS 106, 107): `@shared_task(name="core.data_import.start")`
  taking `data_import`, `user_name` and **`claimed_at`**, the timestamp `claim` returned to
  `start/`. The old task only checked that some claim existed (`B:data_import/run.py:214-218`),
  so a late delivery of an expired claim could run under a newer one; v2's delivery owns only its
  own claim (a `v2 only` step, written in AS_BUILT; no client can see it, so no PE). The user is
  re-resolved and a gone or disabled one refused, as every v2 task under PE-6
  (`V2:core/tasks.py:27-82`). **The worker's states, in order, each tested:**

  | # | State | What the task does |
  |---|---|---|
  | 1 | the advisory lock is not available | return; touch nothing |
  | 2 | the import row is gone | release the lock, return (no claim, status or event to write) |
  | 3 | `job_claimed_at` is null or differs from `claimed_at` (a stale or redelivered delivery) | release the lock, return |
  | 4 | the user is gone or disabled | no import; status "Error"; release the owned claim; broadcast `data_import_refresh`; release the lock (the outcome the old worker gives a user who may no longer write, `run.py:219-222`) |
  | 5 | the user may not write the import | status "Error"; release the owned claim; broadcast; release the lock (as the old code) |
  | 6 | otherwise | `run_import`; Timed Out on the soft limit, Error (logged) on any other exception; release the owned claim; broadcast; release the lock |

  "Release the owned claim" is the conditional update on `job_claimed_at = claimed_at`
  (`B:data_import/run.py:54-58`). The lock is held through a context manager that gives it back
  however the delivery ends (A-202; `v2 only`, in AS_BUILT).
- **The event:** `core.realtime.publish("data_import_refresh", {"data_import": name},
  user=None)` from the task: **the one task event not sent to the enqueuing user**, because the
  old backend and version-15 broadcast it (`data_import.py:160-176`); AS_BUILT's rule
  (`V2:docs/AS_BUILT.md:1498-1511`) gets that exception written beside it.
- **The file:** `find_file_by_url(url, user)` and the confinement (§3.3); the upload is
  `POST /api/v1/files/upload/` (built).
- **Excel template:** `V2:core/mixins/export.py:73` `to_xlsx_bytes` (XlsxWriter is already a
  dependency, `V2:requirements.txt:18`).
- **Routes** (S25; PORT_MAP's New route column, written in di-0; route moves, not exceptions):

  | Old | New route |
  |---|---|
  | `/api/resource/Data Import`, `frappe.client.*` on it | `GET`, `POST /api/v1/data-imports/`; `GET`, `PATCH`, `DELETE /api/v1/data-imports/<name>/`; `value/`, `search/`, `permissions/`; `upload/`, `delete-attachment/`, `assigned-users/` (ACTIVITIES §5: every document resource); no `rename/` (no `allow_rename` in version-15) |
  | `download_template` | `GET /api/v1/data-imports/template/` (`doctype`, `export_fields`, `export_records`, `export_filters`, `file_type` as query, each JSON-decoded as the old dispatcher did; `file_type` is CSV only when not sent; others ignored; a `doctype` not sent is refused, PE-81); POST 405 |
  | `get_preview_from_template` | `GET /api/v1/data-imports/<name>/preview/` (`import_file`, `google_sheets_url` accepted, ignored); POST 405 |
  | `get_import_logs` | `GET /api/v1/data-imports/<name>/logs/`; POST 405 |
  | `form_start_import` | `POST /api/v1/data-imports/<name>/start/`; GET 405 |
  | Data Import Log | no route (withheld) |

- **Fields** (rule 10). The old generic resource served and accepted every concrete column but
  the sensitive ones (a denylist, `frappe_core/field_security.py:1-40`,
  `frappe_core/serializers.py:244-271`, `frappe_core/query.py:74`), so v2 lists them all:
  - **readable:** `DOCUMENT_FIELDS` (`SALES.md` §4), `reference_doctype`, `import_type`,
    `import_file`, `template_options`, `status`, `template_warnings`, `mute_emails`,
    `google_sheets_url`, `payload_count`, `submit_after_import`, `show_failed_logs`;
  - **filterable:** the same (the screen filters on `name` and `status`);
  - **sortable:** the same (the screen orders by `modified`);
  - **searchable:** `()`; link search on `name` only (no search field);
  - `status`, `template_warnings`, `payload_count`: read-only, **silently ignored on create and
    PATCH** (the old serializer ignored read-only inputs, `frappe_core/serializers.py:244-267`;
    `test_data_import_doctypes.py` for `status`);
  - `job_claimed_at`: in no answer, `fields`, `filters`, `or_filters`, `order_by`, `group_by`
    or search.

## 6. Tests to port (S14)

72 functions in five Data Import files, plus one shared test.

| File | Tests (start lines) | Kind | Milestone |
|---|---|---|---|
| `test_data_import_parsing.py` | 23: `:21`, `:36`, `:42`, `:48`, `:53`, `:72`, `:103`, `:111`, `:128`, `:156`, `:181`, `:217`, `:223`, `:232`, `:249`, `:266`, `:279`, `:300`, `:315`, `:324`, `:334`, `:351`, `:362` | internal: written again against v2's parser, expected values unchanged | di-1 |
| `test_data_import_doctypes.py` | 9: `:57`, `:68`, `:91`, `:97`, `:129`, `:146`, `:174`, `:217`, `:233` | API (resource, `frappe.client.*`, `getdoctype`); `:57` the model | di-2 |
| `test_data_import_validation.py` | 16: `:79`, `:94`, `:119`, `:134`, `:144`, `:185`, `:191`, `:212`, `:220`, `:226`, `:252`, `:260`, `:284`, `:293`, `:304`, `:326` | API (upload, insert, `set_value`, preview); `:144` internal | di-2 |
| `test_data_import_run.py` | 15: `:114`, `:152`, `:163`, `:171`, `:189`, `:214`, `:228`, `:239`, `:257`, `:278`, `:308`, `:351`, `:365`, `:374`, `:392` | API (upload, insert, start, logs) and the task | di-3 |
| `test_data_import_template.py` | 9: `:49`, `:59`, `:108`, `:117`, `:184`, `:218`, `:250`, `:275`, `:291` | API (template; upload, insert, preview, start) | di-4 |
| `test_phase3_endpoints.py` | 1 shared: `:115` (`test_every_library_dotted_path_resolves`, scanning the framework component's calls, `:73-84`, `:96-115`) | superseded by the route-map guard (`V2:tests/guards/test_route_map.py`), each new route a built row | di-2 to di-4 |
| `test_permissions.py:848-852`, `test_unrouted_doctypes.py:25` | the two rule rows; the withheld log | superseded by the guards (`V2:tests/guards/`) | di-2 |

**New, per milestone:** the caller matrix on every route (no CRM role, Sales User, Sales
Manager, System Manager with no sales role, Administrator by name with no groups, as R-69
taught); each of the six doctypes imported once through the row writer, with one refused row
each (its own sentence, §8 A); Contact's split and merged phone rows and PE-35's `user`; an
assignment rule firing on an imported Lead; the row transaction (a failure leaves no document
and no success log); each of the worker's six states (§5), a stale delivery under a newer claim
included; the broadcast event; the read-only fields ignored and `job_claimed_at` refused in
every field-naming input. Test data built once per module where many callers are needed
(A-189). The Playwright file `frontend/tests/e2e/data-import.spec.js` (3 tests) waits for the
frontend move.

## 7. Milestones (re-cut, A-198)

| Milestone | Holds | Proof |
|---|---|---|
| di-0 | this spec, PORT_MAP's New route column (draft), README (Ready) | PORT_MAP readers |
| di-1 | the parser (`core/data_import/importer.py`) | `test_data_import_parsing.py` |
| di-2 | the two models and migration, the rule, `data-imports/` with the whole save validation, file finding, the delete cascade, `preview/`; Data Import Log in the withheld set (`V2:tests/guards/test_resource_access.py:176-190`, today `{"Version", "ToDo"}`) and the model and field guards; PORT_MAP rows built | `test_data_import_doctypes.py`, `test_data_import_validation.py`, the matrix |
| di-3 | claim, lock, task (§5's six states), row writer, `start/`, `logs/`, `data_import_refresh`; the reviewed direct-model-access guard entries for the services and the task (`V2:tests/guards/test_direct_model_access.py:726-802`); PORT_MAP rows built | `test_data_import_run.py`, the six-doctype cases, the six worker states |
| di-4 | the exporter and `template/`; AS_BUILT (the `v2 only` claim ownership, the broadcast exception), README Done, PORT_MAP final state and the route-map guard; the `.http` suite: **no old `docs/http/` file calls Data Import** (searched: none), so nothing is generated | `test_data_import_template.py` |

di-1 and di-2 may share a review; so may di-3 and di-4 (LESSONS 36). `restore_defaults`: not
applicable, the unit writes no default rows.

## 8. Differences an import could show

**A. The six create paths** (settled, A-198; DI-2 answer 3). A System Manager with no sales role,
and Administrator by name, may create all six (`V2:core/roles.py:17-26`;
`V2:sales/permissions.py:69-78`, `:103-111`; `V2:contacts/views.py:200-209`, `:340-346`;
`V2:activities/views.py:80-86`, `:136-142`). No difference outside approved exceptions:

| Doctype | Old import and v2 writer |
|---|---|
| CRM Lead | Same `CRM-LEAD-.YYYY.-` naming; a missing status defaults to `New` when that status exists, else the same failure; "A Lead requires either a person's name or an organization's name"; owner is the importer, `lead_owner` the row's value or blank until owner or rule assignment sets it; SLA, owner assignment and assignment rules run in both. PE-50 (no effect for the importer); PE-47 (notification timing) |
| CRM Deal | Same `CRM-DEAL-.YYYY.-` naming and `Qualification` default; with forecasting on, "Expected deal value is required." then "Expected closure date is required."; `deal_owner` as `lead_owner`; SLA and assignment rules in both. PE-50; PE-47 |
| Contact | Same full-name or company naming, collision suffix and "No Name Specified for Contact"; the child rows of §3.4, the parent saved again so the primary mirrors settle; v2 also fills `user` from the primary email (PE-35); PE-51's deal sync runs but changes nothing for a new contact; PE-29 |
| CRM Organization | Same field-value name and "Organization Name is required"; same defaults and exchange-rate save. PE-29 |
| CRM Task | Same integer name; `title` required ("title: This field is required."); priority and status blank unless supplied; `assigned_to` creates the same ToDo. PE-55; PE-47 |
| CRM Call Log | Same required `status`, `type`, `from`, `to` ("<field>: This field is required."); a blank `id` gets 12 hex characters and a blank `telephony_medium` becomes "Manual" in both. PE-55 |

Generated names, hashes and timestamps differ between servers (`V2:docs/API_CONTRACT.md:14-16`).

**B. Parity exceptions:** two. **PE-80** (decided on the owner's behalf, flagged; A-201,
DECISIONS 108): an imported Link to DocType passes when it names a doctype the rebuild
declares (`declared_doctypes()`), where the old parser accepted any doctype its registry held;
a doctype only the old backend had gets the "do not exist" warning and the cell is dropped.
**PE-81** (decided on the owner's behalf; A-202, DECISIONS 109): `template/` refuses a `doctype`
that is not sent, or is a list or an object, with 403 "{doctype} is not available for data
import", where the old call answered 500. The
approved exceptions an imported document shows are in §8 A. The four route moves are PORT_MAP rows
(`V2:docs/API_CONTRACT.md:42-60`); the task's name and `user_name` follow PE-6; its claim
ownership is a `v2 only` step no client sees (§5).

**C. Kept as `backend/`:** every `Port only:` of §3 (UPSTREAM_BUGS 68, 76-83; the byte-order mark,
short rows, Contact's primary flags and child columns, the skipped ID column, the Duration
warning, the date-format tie, the template's 0/1 and floats); the broadcast `data_import_refresh`
(UPSTREAM_BUGS 80); `mute_emails` stored and never read.

## 9. Decided (spec check A-198, spec review A-199)

| # | Question | Decision |
|---|---|---|
| 1 | `data_import_refresh`'s audience | a broadcast, `user=None`, as `backend/` and version-15; written in AS_BUILT as the one exception to the enqueuing-user rule |
| 2 | How the template download authenticates | the global fetch interceptor's bearer header (`frontend/src/auth/interceptor.js:38-51`); nothing on the server |
| 3 | The spec check's first two candidates (then numbered PE-80 and PE-81) | withdrawn: route-map rows and PE-6; the two numbers are used in §8 B |
| 4 | The row writer | §5, as DI-2 finding 3; `run_import` owns the row transaction |
| 5 | Milestones | re-cut: the parser first (§7) |
| 6 | Rename | none (no `allow_rename` in version-15) |
| 7 | Anything for the owner | nothing: no route reads a caller-chosen path or URL, nothing leaves the machine, no protection changes |
| 8 | The task and its claim (spec review, A-199, DECISIONS 106) | the task takes `claimed_at` and owns only that claim; `v2 only`, in AS_BUILT |
| 9 | A gone or disabled user at the worker (A-199, DECISIONS 107) | no import; "Error"; the owned claim released; the refresh broadcast (§5 state 4) |
| 10 | An imported Link to DocType naming a doctype only the old backend had (review R-77b, A-201, DECISIONS 108, flagged) | **PE-80**: checked against `declared_doctypes()`; the "do not exist" warning, the cell dropped |
| 11 | `template/` without a `doctype` (review R-78b1, A-202, DECISIONS 109) | **PE-81**: 403 "None is not available for data import", where the old call answered 500 |

## Appendix A. Warnings and errors (`B:data_import/importer.py`), with their key sets

How each inserted value is formatted (`:368-410`, `:558-706`): row Select options strong-wrapped,
not escaped; row Link value escaped and strong-wrapped, its doctype strong-wrapped, not escaped;
row date or duration value escaped and strong-wrapped, the format strong-wrapped; the mapping
header escaped and strong-wrapped, the mapped label strong-wrapped, not escaped; the failed-map
field neither; duplicate, skipped and unmatched headers escaped and strong-wrapped; the missing
Link values of the column warning escaped, not strong-wrapped; invalid Select values escaped
and strong-wrapped, the allowed options strong-wrapped, not escaped.

**Errors (raised, not warnings):** `:132` "Unknown file encoding. Tried utf-8, windows-1250,
windows-1252."; `:151` "Not a valid Comma Separated Value (CSV File)"; `:166` "Invalid template
file for import"; `:168` "Invalid or corrupted content for import"; `:191` "Import template
should contain a Header and atleast one row." (title "Template Error").

**Row warnings (no `type`: they stop the import):**

| Line | Sentence | Keys |
|---|---|---|
| `:296`, `:297` (appended `:299`) | "Row has less values than columns" / "Row has more values than columns" | `row`, `message` |
| `:369-373` | "Value must be one of {opts}" | `row`, `field`, `message` |
| `:378-382` | "Value {v} missing for {doctype}" | `row`, `field`, `message` |
| `:389-396` | "Value {v} must in {fmt} format" | `row`, `col`, `field`, `message` |
| `:403-410` | "Value {v} must be in the valid duration format: d h m s" | `row`, `col`, `field`, `message` |

**Column warnings:**

| Line | Sentence | Keys |
|---|---|---|
| `:558-564` | "Mapping column {h, or <i>Untitled Column</i>} to field {label}" | `message`, `type` "info" (no `col`) |
| `:568-571` | "Could not map column {n} to field {f}" | `message`, `type` "info" (no `col`) |
| `:577-581` | "Skipping Duplicate Column {h}" | `col`, `message`, `type` "info" |
| `:588-592`, `:602-606` | "Skipping column {h}" | `col`, `message`, `type` "info" |
| `:610-614` | "Cannot match column {h} with any field" | `col`, `message`, `type` "info" |
| `:618-619` | "Skipping Untitled Column" | `col`, `message`, `type` "info" |
| `:648-656` | "The column {0} has {1} different date formats. Automatically setting {2} as the default format as it is the most common. Please change other values in this column to this format." | `col`, `message`, `type` "info" |
| `:668-675` | "The following values do not exist for {doctype}: {vals}" | `col`, `message`, `type` "warning" |
| `:685-692` | "{fieldtype} format could not be determined from the values in this column. Defaulting to {yyyy-mm-dd or HH:mm:ss}." | `col`, `message`, `type` "info" |
| `:699-703` | "The following values are invalid: {0}. Values must be one of {1}" | `col`, `message` — **no `type`**, as version-15 (kept) |
