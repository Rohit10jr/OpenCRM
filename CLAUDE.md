# frappe_django_crm — the rebuild

Frappe CRM, already ported to Django, rebuilt as a conventional **Django REST API in
`backend_v2/`**. This branch (`django-rebuild`) is for that work. Paths are from the
repository root.

| Folder | What it is | For this work |
|---|---|---|
| `backend_v2/` | The same CRM as a REST API under `/api/v1/`: one app per area, ViewSets, routers, serializers. Every new URL answers with exactly the JSON of the old URL it replaces | **What we build** |
| `backend/` | The first Django port. It copies Frappe's request layer (RPC-style URLs, a doctype registry, generic routes), and it works | **The reference**, read-only here. The owner fixes it on its own branches; fixes reach this branch through `main` |
| `frontend/` | The Vue app | Not changed in the rebuild. It moves to `backend_v2` after the whole rebuild is done, by changing only URLs and HTTP methods (REBUILD_PLAN S4, S22) |

**The order of work.** First parity: `backend_v2` answers exactly like `backend/`. Then
`backend_v2/` is renamed `backend/` (S10). The upstream sync (the port's base was 1,083
commits behind upstream `main` on 3 Nov 2026) and translations are separate later stages, not part of parity
(`specs/KNOWN_ISSUES.md` §11; owner, 12 Nov 2026).

**Before the rebuild merges into `main`, split this file and `AGENTS.md`** (owner, 12 Nov
2026). They are written for the owner's machine and workflow — local paths, the
builder/reviewer setup, the long-run rule — which does not belong in a public repository.
The tracked files become short and general: the project, the stack, how to run the tests,
the contract rules. Everything personal moves to gitignored local files: `CLAUDE.local.md`
for Claude, and for Codex/agy whatever local override each CLI supports (agy reads
`AGENTS.md` and `GEMINI.md`; check both CLIs then).

## What to read, and when

Nothing needs reading for a question, a docs edit or a git task. Before a change, read
the rows that match it. What these files record is settled; if you think a decision is
wrong, say so instead of working around it.

| Before you… | Read |
|---|---|
| start a unit of work | **`backend_v2/docs/REBUILD_PLAN.md`** (why, and decisions S1–S25), `backend_v2/specs/README.md` (units, order, status), then your `backend_v2/specs/<UNIT>.md` |
| write or change any route | **`backend_v2/docs/API_CONTRACT.md`** — required — and the endpoint's row in `backend_v2/docs/PORT_MAP.md` |
| make anything answer differently from `backend/` | **`backend_v2/docs/PARITY_EXCEPTIONS.md`** — required |
| extend what is already built | `backend_v2/docs/AS_BUILT.md` §2 (recipes) and §4 (invariants) |
| start a server or run tests | `backend_v2/docs/AS_BUILT.md` §3 (traps), and REBUILD_PLAN §7 for ports, databases and `.env` |
| port a doctype's permissions or hidden fields | its `PORT_MAP.md` row, and `specs/SECURITY_MODEL.md` |
| port `clear_old_versions` or change history | `specs/VERSION_HISTORY.md` — its name invites a change that deletes the timeline |
| port something that looks odd or broken | `specs/KNOWN_ISSUES.md`, `UPSTREAM_BUGS.md`, `docs/FINDINGS.md`: the old backend may have decided it already |
| need the old backend's internals | `specs/AS_BUILT.md` (the old one, at the root) |

## Which source wins

- **What a route must do:** the old backend in `backend/` first. `PORT_MAP.md`'s **Old
  source** column gives each old endpoint's file and line. Frappe's source only where the
  old backend leaves a question open (S13).
- **What exists:** the code in `backend_v2/`, then `backend_v2/docs/AS_BUILT.md`, then the
  unit spec, then `REBUILD_PLAN.md`. A spec is written before the code and goes stale: if
  a document describes the code differently, correct the document in the same commit —
  unless the code answers differently from `backend/`. Then the code is the bug.
- **Decisions the old backend already took** — `specs/SECURITY_MODEL.md`,
  `specs/UNROUTED_DOCTYPES.md`, `specs/KNOWN_ISSUES.md`, `UPSTREAM_BUGS.md` (83 upstream
  bugs, and whether each was copied or fixed), `docs/FINDINGS.md`. Read them; do not
  decide them again. A change goes through `PARITY_EXCEPTIONS.md`.
- **The acceptance suite** will be `backend_v2/http/`: a REST copy of `docs/http/`,
  generated from the route map (S9). The old files stay as they are.

## Upstream source: which copy, and when

Only when `backend/` leaves a question open.

| Copy | Path | Read |
|---|---|---|
| **CRM, the port's base** | `D:\02_Personal\01_OpenSource\03_Applications\CRM\crm\crm` | the working tree (tag `port-base`, upstream v1.82.0). Never switch its branch or pull |
| **Framework** | `D:\02_Personal\01_OpenSource\02_FrameWorks\frappe` | `git show version-15:<path>` only; the checkout is on `develop` |

**Do not read `develop`** in either repository: it is v16 pre-release (`docs/FINDINGS.md`
90). **Never invent semantics** — match the source, or write the open question in your
report. Much of what happens on save, rename or delete is in the framework.

## Rules

**Working here**

1. **Work on `django-rebuild`** or a branch from it, never on `main`.
2. **`main` is merged into `django-rebuild` when the owner asks.** That is how the owner's
   fixes to `backend/` reach the reference here; until then this worktree's `backend/` may
   lag `main`. A brief names the `main` commit its reference was read at.
3. **One commit per meaningful change.** One run once made 25,000-line commits that could
   not be reviewed or reverted. Each commit stands alone, with a message saying what
   changed and **why**.
4. **Stage by path** — never `git add -A` or `git add .`. The owner keeps uncommitted work
   in the tree, and `frontend/auto-imports.d.ts` is never committed.
5. **No two agents edit the same file at the same time.** Split work by app.

**Building `backend_v2`**

6. **Nothing outside `backend_v2/` is edited** unless the owner asks. `backend/`,
   `frontend/`, and the root `docs/` and `specs/` are read-only, and `backend_v2/` never
   imports from `backend/`.
7. **New URL, same answer.** Every route is REST, under `/api/v1/`, and answers exactly
   like the old URL: same status code, same JSON (`API_CONTRACT.md`). No dotted RPC URL,
   no generic `/api/resource/` route. **If something should answer differently:** add a
   `proposed` entry under **Register** in `PARITY_EXCEPTIONS.md`, keep building the old
   behaviour, tell the owner, and change the code only once the entry is `approved`. This
   replaces the old port's `Upstream:` / `Port only:` comments: every difference lives in
   that register.
8. **Same inputs.** Only the resource and the document name move into the URL, and the
   HTTP method says what happens. Any other change is a reshaped input and goes in the
   route map.
9. **No hidden routes.** Every URL is written out in an app's `urls.py` and listed in the
   route map. No decorator, registry or import trick; nothing routed by doctype name.
10. **Fields are opt-in.** Each resource lists the fields that may be shown, filtered,
   sorted and searched; a new column stays invisible until added. The first lists hold
   exactly what `backend/` exposes.
11. **Every way in has the same lock.** A doctype is not `built` until every protection in
   its `PORT_MAP.md` row is enforced and tested — the permission rule on the list **and**
   single records, and each hidden, manager-only, read-only or encrypted field in
   responses and in `fields`, `filters`, `or_filters`, `order_by` and `group_by` — on its
   list, record, action, list-view, search and bulk routes alike.
12. **Pass the user along** as an argument (`create_lead(data, user=...)`), never from a
   hidden global (S16).
13. **Normal Django placement.** Business logic in models or `services.py`, not views. A
   signal only where a direct call cannot reach.
14. **Copy error messages exactly**, word for word from `backend/`. Users see them and the
   frontend reads some.
15. **Security is the exception to "match the original".** Frappe protects most doctypes
   with a role permission table, which neither Django backend has, so "Frappe has no
   permission hook here" means "Frappe had protection we lack". `backend/` has since added
   those protections: **carry them over even where the Frappe source shows nothing.**
   Five security bugs came from this misreading; `specs/SECURITY_MODEL.md` has the detail.
16. **Write about security by what is allowed.** Tracked text says **who may do what and what `backend_v2` does**, never what a gap would let a caller do. That covers specs, parity entries, code comments, commit messages and PR bodies; the detail of a security gap stays in the supervisor's private notes (owner, 29 Nov 2026).
17. **Data migrations.** A data migration uses **historical models only** (`apps.get_model`), writes every column itself and keeps its writing logic inside the migration: it may import data constants, never live code. A changed default reaches an existing database through a **new** migration that updates only the rows still equal to the old value, written as a literal frozen in that migration (owner, 29 Nov 2026).

## Tests

**After each brief, Claude runs the test files it touched and their neighbours**, singly
or in one run, before committing (owner, 15 Nov 2026). **Once per milestone**, before its
review request, Claude runs the full suite in the background with a JUnit file, and
`ruff check .` in `backend_v2/` (CI runs both; owner, 17 Nov 2026); "Long runs" below
applies. Otherwise no tests unasked. **A test never depends on `.env`:** a test that needs a password or a setting sets its own test value, because CI has no `.env` (owner, 29 Nov 2026).

**Old API tests are ported, not rewritten** (S14, changed 12 Nov 2026): about 50 files in
`backend/tests/` call the API, and their expected answers come from the old backend, so a
misreading by the author cannot creep into both code and test. In review, a new test where
an old one exists is a finding, and so is a changed expectation without an approved
exception.

## Long runs: the test suite, reviews and subagents

When Claude runs the full suite, a review (Codex or agy) or a long subagent task, it runs
in the background with output to a log, and Claude reads the log. (Owner, 12 Nov 2026.)

* **Never stop a run abruptly**, and never on time alone.
* **Every 15 minutes, look and decide.** Read the log so far, tell the owner where it is,
  and judge whether it is still making progress.
* **45 minutes is the upper limit for that routine.** Past it, decide from the result and
  the evidence: what the run has done, whether it is still progressing, what stopping
  would lose. Stop only a run that is stuck or has wandered, and say why. A stuck review
  run is re-run once with a narrower prompt before escalating a tier.
* **Do not report a result the log does not contain.**

## Keep shell commands short

The rules are in the global `~/.claude/CLAUDE.md` ("Shell"). Here: commit messages in a
file under `tasks/` and `git commit -F` (in a worktree `.git` is a file, so
`.git/COMMIT_MSG` does not work);
scripts in the session scratchpad; PR bodies through `--body-file`.

## Stack

Django 5.2 LTS (S17) + DRF + SimpleJWT, PostgreSQL 17, Redis, Celery, Django Channels.
No treebeard: trees keep Frappe's `lft`/`rgt` nested set (owner, 13 Nov 2026). Python 3.13. `backend/` runs on port 8000 and `backend_v2/` on 8001,
each with its own database, Redis databases, `.env` and virtualenv (S18, REBUILD_PLAN §7).

---

# Building and reviewing (see the codex skill for the reviewers)

**Claude builds; the supervising session reviews with Codex or agy** (owner, 17 Nov
2026; replaces Codex builder mode of 15 Oct and 12 Nov 2026). In the rebuild session,
Claude writes `backend_v2` from its own briefs in `tasks/`, reviews each diff against
`backend/` and commits. **The rebuild session never runs Codex or agy.** The supervising
session runs every review — spec checks, spec reviews, milestone reviews, second
opinions — with Codex (`gpt-5.6-sol`) or agy (Antigravity CLI, `gemini-3.8-flash-high`),
read-only; how they work together is `temp\RULES.md`. `AGENTS.md` "When reviewing" is
what both reviewers read; its "When building" section is dormant while Claude builds.

- **Each unit starts with a spec check:** the supervising session checks the unit's spec
  against `backend/` (read-only, Codex/agy) and reports what is stale or wrong; ask for it
  as a "Spec check request". Rewrite the spec from the findings, then ask for a "Spec
  review request": **no build brief starts until the supervisor's verdict is in**
  (owner, 17 Nov 2026). The owner gets a summary in `temp\SPEC_REVIEWS.md` and may
  overturn it.
- A brief names the unit and its spec, the `PORT_MAP.md` rows, the old backend's files
  and functions, the decisions already taken, the one change to make, and the tests.
- **Two failures of a brief or a unit's gate (review or tests): stop — unless the cause
  is known.** If the failure's root cause is found and confirmed from the
  evidence (the error, the code, a reproduction) and the fix is small and plainly right,
  make a **third attempt** without waiting: make the fix, then tell the owner and
  record it in `STATUS.md` / the progress report. Stop and report instead when the cause
  is a guess, the fix is large, it would change a decision or the contract, or the
  third attempt fails too. (Owner, 14 Nov 2026: stopping on a known cause with a known
  fix only wastes time.)
- **The unit's pull request description is its progress report**; the list of what it
  holds is in `backend_v2/specs/README.md`.
- **Commits: one concern each, with its own tests, about 250–300 lines at most** (owner,
  13 Nov 2026). Briefs stay feature-sized. Before building a brief, write its **commit
  plan**: file groups in order, **file-disjoint**, each with its message. Review the whole
  diff, then commit group by group, staging by path, and **run each group's tests on its
  own before its commit** — a group that cannot pass alone is merged with the next one
  (owner, 17 Nov 2026: two commits in #67 failed alone). Read each subject before
  committing. One pull request per milestone.
- **Each milestone's gate** includes the full suite (JUnit), `ruff check .` in
  `backend_v2/`, and the supervisor's milestone review; the results go in the PR
  description.
- Review the diff against `backend/`, not against the spec: the spec and the author can
  share a misunderstanding. For a tier-3 review, point the subagent at `backend/` too.
