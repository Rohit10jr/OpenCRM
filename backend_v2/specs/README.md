# Unit specs — index, order and status

**This table is the one home of unit status.** Per-row status (each method path and
doctype) lives in `backend_v2/docs/PORT_MAP.md`. **Paths are from the repository root.**

A **unit** is one piece of the rebuild with its own gate and pull request: usually one
Django app, built as a series of briefs. Units are named for what they build, never
numbered — the order below can change without renaming anything.

## Status values

| Status | Meaning |
|---|---|
| **Provisional** | Written before the code it depends on exists. Its scope is right; its details are guesses. **Rewrite it against `AS_BUILT.md` before building it** |
| **Ready** | Rewritten against what exists, spec-checked, and reviewed by the supervising session (with Codex/agy); the owner gets a summary in `temp\SPEC_REVIEWS.md` and may overturn it (owner, 17 Nov 2026). Its briefs can be written |
| **Running** | Its briefs are being built by Claude and reviewed |
| **Done** | Gate passed. `AS_BUILT.md` updated, `PORT_MAP.md` rows marked, the unit's pull request merged with its progress report |

Flip the status in this table in the same commit that changes the fact. A spec whose
status is wrong is worse than no status at all.

## Units

| Unit | Spec | Apps | Depends on | Status |
|---|---|---|---|---|
| FOUNDATION | [`FOUNDATION.md`](FOUNDATION.md) | `core`, and the first part of `accounts` | — | **Done** — gate passed 16 Nov 2026 (PRs #64, #65, #66) |
| ACCOUNTS | [`ACCOUNTS.md`](ACCOUNTS.md) | `accounts` | FOUNDATION, SHARED_ACTIONS | **Done** — milestones 1-3 (PRs #74, #75, #76, 20 Nov 2026); the owner's review follow-ups: who may do what (#89) and the User and CRM Invitation rename, ACCOUNTS section 10 (#91); the Codex review fixes (#101, 29 Nov 2026) |
| CONFIGURATION | [`CONFIGURATION.md`](CONFIGURATION.md) | `configuration` | FOUNDATION, SHARED_ACTIONS, ACCOUNTS | **Done** — milestones 1-8 (PRs #77 to #84); the owner's review follow-ups: match Frappe (#90) and default rows by migration with `restore_defaults`, CONFIGURATION section 10 (#92); the Codex review fixes (#101, 29 Nov 2026). The real resources opt in to the list view with their own units (CONTACTS has; SALES and ACTIVITIES will) |
| SHARED_ACTIONS | [`SHARED_ACTIONS.md`](SHARED_ACTIONS.md) | `core` (the mixins in `core/mixins/`, the conditions evaluator) | FOUNDATION | **Done** — gate passed 16 Nov 2026 (PRs #67, #68; #67 landed via #71) |
| CONTACTS | [`CONTACTS.md`](CONTACTS.md) | `contacts` | ACCOUNTS, SHARED_ACTIONS, CONFIGURATION | **Done** — spec and milestone 0 (PR #85), 1 (#86), 2 (#87), 3 (#93), 4 (#94), 6a (#95), T, CRM Territory (#96), 5 (#97), 6b (#98) and 7 (#99); the Codex review fixes (#101, 29 Nov 2026). What waits for SALES, ACTIVITIES and DATA_IMPORT is named in the spec |
| NOTIFICATIONS | [`NOTIFICATIONS.md`](NOTIFICATIONS.md) | `notifications` | ACCOUNTS, SHARED_ACTIONS | **Done** — spec (PR #105), milestone 1, the model, resource and bell (#106), milestone 2, realtime (#107), 30 Nov 2026, open for the owner's review; the four small fixes before it (#104). What waits for SALES, ACTIVITIES and INTEGRATIONS is named in the spec (§7) |
| ASSIGNMENTS | [`ASSIGNMENTS.md`](ASSIGNMENTS.md) | `activities` (ToDo, Assignment Rule, the engine), `core` (`render_template`) | ACCOUNTS, NOTIFICATIONS, SHARED_ACTIONS | **Done** — spec (PR #108), milestone 1, ToDo and `_assign` (#109), milestone 2, Assignment Rule and `render_template`, and milestone 3, the engine (their PRs opened 30 Nov 2026), all open for the owner's review. What waits for SALES and ACTIVITIES is the spec's "Deferred seams" |
| SALES | [`SALES.md`](SALES.md) | `sales` | ACCOUNTS, CONFIGURATION, SHARED_ACTIONS, CONTACTS, ASSIGNMENTS, NOTIFICATIONS, SLA | **Ready** — spec checked and reviewed 30 Nov 2026 (`temp` A-110, A-114, A-115); thirteen milestones, sales-0 to sales-12 (§7); milestones 1, the vocabularies, 2, the shared child tables, 3, the Lead model and save, 4, the Lead routes and protection, built 30 Nov 2026; 5, the Deal model and save, 6, the Deal routes and protection, 7, lead conversion, 8, the deal contacts panel, 9, create-with-contact, onboarding and a contact's deals, 10, Lead's shared actions and list view, 11, Deal's, and 12, the `.http` blocks against v2 (the old-against-new body diff outstanding), built 2 Dec 2026 |
| ACTIVITIES | [`ACTIVITIES.md`](ACTIVITIES.md) | `activities` | SALES, NOTIFICATIONS, SHARED_ACTIONS, ASSIGNMENTS | **Done** — spec checked and reviewed 3 Dec 2026 (`temp` A-155, A-157); thirteen milestones, act-0 to act-12 (§7), merged as PRs #131 to #145, with the upload and replay fixes (#146, PE-65) |
| DASHBOARD | [`DASHBOARD.md`](DASHBOARD.md) | `dashboard` | SALES | **Ready** — spec checked and reviewed 3 Dec 2026 (`temp` A-156, A-158); seven milestones, dash-0 to dash-6 (§7); PE-60 and PE-61 |
| SLA | [`SLA.md`](SLA.md) | `sla` (and CRM Communication Status, moved from SALES, DECISIONS 81) | FOUNDATION, SHARED_ACTIONS, CONFIGURATION | **Ready** — spec checked and reviewed 30 Nov 2026 (`temp` A-109, A-111, A-112); milestone 1, the models and the three resources (PR #114), and milestone 2, the engine and the SLA fields mixin, built 30 Nov 2026. What waits for SALES and ACTIVITIES is the spec's "Deferred seams" |
| INTEGRATIONS | [`INTEGRATIONS.md`](INTEGRATIONS.md) | `integrations` | SALES, ACTIVITIES, NOTIFICATIONS, CONFIGURATION, ACCOUNTS | **Ready** — spec checked and reviewed 12 Dec 2026 (`temp` A-196, A-204, A-205); ten milestones, int-0 to int-9 (§7); PE-67 to PE-79 and PE-82 to PE-98; milestones int-1, the switches, the phone settings and the agents, int-2, Twilio calls, int-3, Exotel calls, int-4, the Twilio account, int-5, the Facebook resources, int-6, the lead sync, int-7, WhatsApp, and int-8, the `.http` blocks, built 13 Dec 2026; ERPNext is not built (PE-83) |
| DATA_IMPORT | [`DATA_IMPORT.md`](DATA_IMPORT.md) | `core` (`core/data_import/`) | SALES, CONTACTS, ACTIVITIES | **Done** — spec checked and reviewed 6 Dec 2026 (`temp` A-198, A-199); five milestones, di-0 to di-4 (§7), built 6 Dec 2026 (di-0 to di-2 as PRs #156 to #158), open for the owner's review; PE-80 and PE-81 |

**Units and apps are a starting point, not final** (REBUILD_PLAN section 4). Work may be
merged, split or moved with a proper reason — raised in the spec check before the code,
**flagged to the owner when decided**, and recorded in the progress report after — and
this table, `PORT_MAP.md` and REBUILD_PLAN section 4 are updated with it.

### Build order

One unit at a time, one brief at a time: this machine runs one heavy job at a time, so
nothing is built in parallel. Each unit depends only on units above it.

| # | Unit | Why here |
|---|---|---|
| 1 | FOUNDATION | It sets the conventions every other unit copies, and writes every shared file |
| 2 | SHARED_ACTIONS | The mixins every resource opts in to, and the conditions evaluator that SLA and the assignment engine call |
| 3 | ACCOUNTS | `User`'s rules, roles and the sales hierarchy, which most later rules read |
| 4 | CONFIGURATION | The list engine and settings every screen reads |
| 5 | CONTACTS | Needs ACCOUNTS, and opts in to the rename mixin |
| 6 | NOTIFICATIONS | Comments, assignments and WhatsApp messages all create notifications, so it comes before them |
| 7 | ASSIGNMENTS | ToDo, the Assignment Rule doctype and the engine that SALES calls on save; it needs NOTIFICATIONS (a ToDo notifies its assignee). Split out of SHARED_ACTIONS on 16 Nov 2026 (A-7): the engine cannot run without these models |
| 8 | SLA | Saving a lead or deal calls it, so it comes before SALES |
| 9 | SALES | The largest unit. Lead and Deal reference nearly everything above |
| 10 | ACTIVITIES | Hangs off leads and deals; adds the assignment-rule routes on the models from ASSIGNMENTS |
| 11 | DASHBOARD | Counts and sums over leads and deals |
| 12 | INTEGRATIONS | Off by default; the phone providers need the call logs from ACTIVITIES |
| 13 | DATA_IMPORT | Writes Leads, Deals, Contacts, Organizations, Tasks and Call Logs through their normal create path, so it needs all of them |

**Resource units opt in to the mixins** (REBUILD_PLAN S24): each adds the shared-action
and list-view mixins it needs to its own ViewSets, and its gate proves those routes on
its own records.

**When a spec names a file in `docs/http/`**, the unit runs its REST copy in
`backend_v2/http/` (REBUILD_PLAN S9), and the body comparison checks it against the
original. **When a file turns green** is tabled in `PORT_MAP.md`: a file passes in full
only once every unit it touches is done. A unit's gate names the blocks it owns; blocks
waiting on a later unit are listed in its progress report, not hidden.

## How a unit is run

```
spec (Provisional)
        ──►  spec check            the supervising session, read-only with Codex/agy,
                                   checks the spec against backend/ and reports what is
                                   stale or wrong
        ──►  rewrite               the rebuild session rewrites the spec against AS_BUILT
                                   and the findings
        ──►  spec review (Ready)   the supervising session reviews the rewrite; the owner
                                   gets a summary in temp\SPEC_REVIEWS.md
        ──►  briefs in tasks/      one per commit plan, written by Claude from the spec
        ──►  Claude builds each brief, reviews it against backend/ and commits; the
             supervisor reads each commit's diff
        ──►  gate: tests, ruff, the unit's .http blocks, the body diff, review
        ──►  pull request          its description is the unit's progress report
```

**Claude builds; the supervising session reviews with Codex or agy** (root `CLAUDE.md`,
"Building and reviewing"; owner, 17 Nov 2026). Briefs are git-ignored.

**The spec check comes first because specs go stale.** In the old backend, the check
before each phase found four or five false claims in its spec; finding none is more
likely a sign of not looking. Each finding is fixed in the spec, or settled with the
owner, before the first build brief.

**If the gate fails twice, stop** and report to the owner — unless the second failure's
cause is confirmed and its fix is small and plainly right; then make a third attempt and
report it (root `CLAUDE.md`, "Building and reviewing"). A unit with a known hole,
honestly reported, costs less than every later unit built on one believed sound.

**The progress report is the unit's pull request description:** what was built, by app;
the tests and the commands run; each gate item with its result; the review tier, findings,
and what was applied or declined; decisions taken without the owner; deviations from the
spec; what is not done and the unit it now belongs to; `.http` blocks left for a later
unit; and **concerns** — what was not checked. Concerns are read first; a thin list is a
warning sign.

## What every spec contains

1. **Scope** — the app, and the `PORT_MAP.md` rows the unit owns
2. **Depends on** — what must exist first
3. **Read in `backend/` first** — the old implementation, the tests to read and write
   again, and **the tests to port** (REBUILD_PLAN S14)
4. **Must not be lost** — protections and behaviours with a history
5. **Acceptance** — the ported tests passing with their expected answers unchanged, new
   tests where none existed, `.http` files or blocks, the body diff
6. **Questions for the owner** — answered after the spec check, before the spec becomes
   Ready; the builder builds what is decided and decides nothing itself
