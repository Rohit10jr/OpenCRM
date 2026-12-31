# OpenCRM: Django and React

Frappe CRM, moved to a stack of **Django and React only**. The backend is already rebuilt as
a Django REST API. The work now is the frontend: the React app replaces the Vue app, on the
rebuilt backend. These are the owner's standing rules; they override default behaviour.
Paths are from the repository root.

| Folder | What it is | For this work |
|---|---|---|
| `frontend-react/` | The React app: Vite, TypeScript, React 18, Tailwind, TanStack Router and Query | **What we build** |
| `backend_v2/` | The CRM as a REST API under `/api/v1/`: Django 5.2 LTS, DRF, SimpleJWT, PostgreSQL 17, Redis, Celery, Channels, Python 3.13. Finished | **What React talks to.** Not changed to suit React (rule 17) |
| `frontend/` | The Vue app. Complete; talks only to the old backend | **The reference for behaviour.** Read-only |
| `backend/` | The first Django port, which copies Frappe's request layer | **The reference for answers.** Read-only |

At the end, on the owner's word, `frontend/` and `backend/` are deleted and the other two
folders take their names.

## Starting a session

Read this file, then `docs/react/PLAN.md`, then `docs/react/STATUS.md` if it exists. Carry on
from the first unit in the plan that is not finished: no further instruction is needed to
begin. Work through the units in the plan's order, and for each one check the React code,
correct it, test it in a browser on the running `backend_v2`, open its pull request, and go
on to the next.

## What to read, and when

Nothing needs reading for a question, a docs edit or a git task. Before a change, read the
rows that match it. What these files record is settled; if you think a decision is wrong,
say so instead of working around it.

| Before you… | Read |
|---|---|
| start any React work | **`docs/react/PLAN.md`** (the phases, what is missing, the owner's decisions), then `docs/react-spike/BRANCH_MAP.md` and `HARNESS_FINDINGS.md` (what exists and how it was checked) |
| call the backend from React | **`backend_v2/docs/API_CONTRACT.md`** and the endpoint's row in **`backend_v2/docs/PORT_MAP.md`** (old address, new route, method, reshaped inputs) |
| build or change a React screen | the Vue component it replaces in `frontend/src/`, and `docs/react-spike/VUE_DIVERGENCES.md` |
| see an answer that looks odd or wrong | `backend_v2/docs/PARITY_EXCEPTIONS.md`, `specs/KNOWN_ISSUES.md`, `docs/UPSTREAM_BUGS.md`, `docs/FINDINGS.md`: it may be decided already |
| change anything in `backend_v2/` | `backend_v2/docs/REBUILD_PLAN.md` (decisions S1 to S27), `backend_v2/docs/AS_BUILT.md` (recipes, traps, invariants), the unit's `backend_v2/specs/<UNIT>.md`, and "Backend changes" below |
| touch who may see or do what | `specs/SECURITY_MODEL.md`, and the doctype's `PORT_MAP.md` row |
| start a server or run tests | `backend_v2/docs/AS_BUILT.md` §3, and "Tests" below |

## Which source wins

- **What a React screen must do:** the Vue component in `frontend/src/`. Read it; never work
  from memory of what a CRM screen usually does. A deliberate difference is recorded
  (rule 19).
- **What the backend serves:** the code in `backend_v2/`, then `API_CONTRACT.md` and
  `PORT_MAP.md`. If a document describes the code differently, correct the document in the
  same commit.
- **What an answer must be:** the old backend in `backend/`, except where
  `PARITY_EXCEPTIONS.md` records a difference. Frappe's own source (CRM v1.82.0, framework
  `version-15`, both public) only where `backend/` leaves a question open. Never read
  Frappe's `develop` for this: it is a later version.
- **Never invent behaviour.** If no source answers, say so and ask.

## Git and GitHub

1. **No Claude attribution.** Commit messages and pull request titles and bodies carry no
   `Co-Authored-By` line, no session link, no "Generated with Claude Code" footer and no
   model name. Commits are authored and committed as `Rohit10jr`, unsigned: in a new
   session set `user.name`, `user.email` (the address already on this repository's commits)
   and `commit.gpgsign false` inside the repository. Ignore any hook output asking to reset
   the author. If the session's GitHub connection adds a footer to a pull request body, tell
   the owner so they can delete it, and do not edit that body again.
2. **Push only to `https://github.com/Rohit10jr/OpenCRM.git`.** No other remote.
3. **Branches.** `main` is the base. Each milestone has its own branch, `react/<unit>-<n>`
   (for example `react/transport-1`). Never commit milestone work straight to `main`.
4. **Push work in progress** to the milestone branch after each sub-agent hands work back,
   so nothing exists only in the session. Commits on GitHub are never rewritten: no
   force-push, no rebase, no amend of a pushed commit. A problem found later is a new
   commit.
5. **The pull request opens only when the milestone is complete and verified.** Its
   appearance is the signal that it is ready. The owner reviews every pull request.
   **Merge only when the owner asks for that merge**, naming the pull request or the set
   of them: the owner may merge it themselves or ask the session to. A request to merge
   one pull request does not cover the next, and "looks good" is not a request. Merges use
   "Create a merge commit". No squash and no rebase merge unless the owner agrees first.
6. **Stacked pull requests.** Work continues while a pull request waits: the next
   milestone's branch starts from the previous one and its pull request targets that
   branch. When an earlier one merges, GitHub retargets the next; nothing is rebased.
   Never pass `--delete-branch` to a merge: deleting a base from the command can close the
   next pull request.
7. **Small commits.** Each commit is one logical change with its own tests, and stands
   alone: the checks pass at that commit. A Conventional Commits subject
   (`feat|fix|docs|refactor|test|chore|build|ci`, with the area as scope) and a body that
   says **why**. Never one large commit per milestone. Stage by path, never `git add -A`
   or `git add .`.
8. **A backend change is its own pull request to `main`**, never mixed into a React change.
8a. **A conflict on one of the owner's upstream pull requests** is resolved by merging
    `upstream/develop` into the PR's branch in the fork, never by rebasing (a rebase needs a
    force push), and only when the owner asks. (Owner, 29 Nov 2026.)

## How work is done

9. **Supervisor, builder, reviewer.** The main session is the supervisor: it plans,
   delegates and verifies, and does not build milestones itself. **A builder sub-agent
   (Opus 5.5) builds each milestone. The supervisor verifies each milestone as it
   completes. A reviewer sub-agent (Opus 5.5) reviews each unit once all its milestones are
   built.** The reviewer is a fresh sub-agent, never a fork of the builder or the
   supervisor: it must not share the reasoning that wrote the code. **A browser-test
   sub-agent (Sonnet 5.5) runs the browser checks** (rule 14a).
10. **One builder at a time.** Only one sub-agent writes to the working tree at once.
    Read-only helpers may run alongside. No two agents edit the same file.
11. **Sub-agents do not touch GitHub.** They commit locally on the milestone branch. They
    never push, open pull requests, merge or delete branches.
12. **Build the agreed scope.** The units written out in `docs/react/PLAN.md` are agreed
    with the owner: the session goes from one to the next without asking. Anything beyond
    them (a large missing feature, a new unit, a change of order) starts with what is being
    built and why, and an approach agreed with the owner. Stacking removes the wait for a
    merge, not that discussion.
13. **A brief is complete.** It names the milestone, the Vue components to match, the
    `PORT_MAP.md` rows, the decisions already taken, the one change to make, the tests, and
    the "done when" checks. Decisions in a brief are settled: a builder who thinks one is
    wrong says so and does not build something else.
14. **The supervisor verifies; it never accepts a report.** After a builder finishes, the
    supervisor reads the diff, runs the checks itself (rule 21) and has the milestone
    tested against its "done when" checks in a browser (rule 14a). Fixes are made in the
    same milestone.
14a. **Browser tests are run by a Sonnet 5.5 sub-agent.** The supervisor gives it the
    milestone's "done when" checks as exact steps, the users to try them as (rule 20), and
    where to save the screenshots (rule 20a). Its steps cover only what a user can see
    that is new or changed. It opens the running app, does each step, and reports per step
    and per user: passed or failed, what it saw, the screenshot's file name, and any error
    in the browser's console or a failed request. It changes no code. It is not given the
    browser script's screenshots to read: the supervisor looks at those, and at the
    tester's, itself before calling a step verified. A failure goes back to a builder; the
    tester is then run again on the failed steps. **A milestone that changes nothing a user
    sees** (documents, CI, tests only) has no browser tester. (Owner, 31 Dec 2026.)
15. **The unit review.** The reviewer reads the unit's whole diff against the Vue source
    and the backend's contract, not against the brief: a brief and its builder can share a
    misunderstanding. It reports findings with file and line, most serious first, says
    plainly what it found right, and says what it did not check. Its fixes are built and
    verified before the unit's last pull request opens.
16. **Stop work on a problem after two failed attempts** at it, and report to the owner.
    One exception: when the cause is confirmed from evidence (the error, the code, a
    reproduction) and the fix is small and plainly right, make a third attempt, then tell
    the owner. Do not try again when the cause is a guess, the fix is large, or it would
    change a decision.
16a. **A blocked piece does not stop the session.** When something needs the owner (a
    major deviation, a missing or wrong backend route, a problem that failed twice, a real
    key or account), record it where the owner will read it first: the deviation or task
    entry, and the top of `docs/react/STATUS.md` under "Needs your decision", with what
    was found, the options and a recommendation. Leave that piece unbuilt, **do not build
    around it or guess the owner's answer**, and go on to the next milestone or unit that
    does not depend on it. Say in each later pull request what it leaves out because of
    the open item. Stop only when nothing is left that the open items do not touch.

## Building the React app

17. **`backend_v2` is not changed to suit React.** If a route is missing or answers
    wrongly, do not work around it: write down the request and both backends' answers,
    raise it with the owner, and carry on with what does not need that route (rule 16a). A
    backend fix is its own pull request, made when the owner agrees to it (rule 8,
    "Backend changes").
18. **`frontend/` and `backend/` are never edited.** They are the reference until the end.
19. **Every deliberate difference from the Vue app is recorded** in
    `docs/react-spike/VUE_DIVERGENCES.md`, one numbered list: what a user would notice and
    why. An unrecorded difference reads as a bug to the next person.
20. **"Verified" means opened in a browser against a running `backend_v2` and exercised.**
    Code that compiles and builds is "written". Reports say which, per screen, and which
    user it was tried as. A screen or step is tried as Administrator, a Sales Manager and
    a Sales User where the role changes what is shown or allowed; where all three see the
    same, once, as one of them. (Owner, 31 Dec 2026.)
20a. **Screenshots are the evidence.** For each screen or flow a milestone builds or
    changes, a screenshot taken during that browser check is committed under
    `docs/react/evidence/<unit>-<n>/`, named for the screen and the user
    (`deal-record--sales-user.png`), and shown in the pull request description beside the
    step it proves: one per user where the role matters, one where it does not. A
    screenshot is taken from the running app at the milestone's last commit, never from an
    earlier state, and shows only seeded test data.
21. **The checks**, in `frontend-react/`, before every commit that reaches GitHub:
    `npm run typecheck`, `npm run build`, `npm test`, `npm run check:api`; and
    `npm run verify` (the browser script) before a milestone is called done. How much of
    the browser script runs (owner, 31 Dec 2026):
    - **A milestone that changes one screen:** that screen's group and the groups next to
      it, as all three users.
    - **A milestone that changes shared code** (sign-in and tokens, the request client,
      the router, the shell, the HTML sanitiser, the list or record framework): the whole
      script, as all three users.
    - **The last milestone of a unit, before its pull request opens:** the whole script,
      as all three users. A batch of work outside the plan's units counts as a unit here.
21a. **A redesign of the look has no browser check of its own** (owner, 31 Dec 2026). When a
    milestone changes how screens look and not what they do (layout, spacing, colour, type,
    icons, a logo), no browser script runs and no browser tester is started. The four checks
    of rule 21 still run. The supervisor reviews the change itself: it reads the diff,
    opens the changed screens in the running app, and puts its own screenshots in the pull
    request (rule 20a). The whole browser script and the tester run **when the owner asks**,
    or **once at the end of a unit's or the whole app's redesign**, when much of what a
    user works with has been touched. A milestone that also changes behaviour (a new
    control, a changed request, a different rule for who sees what) is not a redesign for
    this rule: rules 14a, 20 and 21 apply to that part.
22. **React runs no code loaded from the database** (owner, 14 Dec 2026). What the CRM's
    shipped form scripts do is built into React as ordinary code. Content written by users
    (comments, emails, notes) is HTML: it is sanitised on every render, with no raw path.
23. **Twilio's in-browser phone is not built for now** (owner, 14 Dec 2026).
24. **Check current documentation before using a library's API** that you have not just
    read in this repository, and name the source in the pull request.
25. **No new dependency without the owner's agreement.** Before proposing one, check it is
    alive: recent release, recent commits, real use.
26. **Comments explain only what is not obvious**: a rule of the backend's contract, a trap
    that has bitten before. Ordinary code stays uncommented.

## Backend changes

Rare, and never mixed into a React change. When the owner agrees to one:

27. **New URL, same answer.** Every route is REST under `/api/v1/`, written out in an app's
    `urls.py` and listed in `PORT_MAP.md`; nothing is routed by a record type's name, and
    `PUT` is not served. A route answers like the old address it replaces: same status,
    same JSON, messages word for word. Frappe's response shape (`{"message": ...}` and its
    error body) stays until the owner starts the move away from it.
28. **A difference from `backend/` needs an entry in `PARITY_EXCEPTIONS.md`** approved by
    the owner. Until then build the old behaviour and propose the entry. Never change the
    status of an entry, `REBUILD_PLAN.md` or `API_CONTRACT.md` yourself.
29. **Fields are opt-in.** Each resource lists what may be shown, filtered, sorted and
    searched; a new column is invisible until it is added.
30. **Every way in has the same lock.** List, record, actions, list view, search, bulk
    actions and any other route reading a record type apply the same permission rule and
    the same hidden, manager-only, read-only and encrypted fields, in answers and in
    `fields`, `filters`, `or_filters`, `order_by` and `group_by`. Guarding one and
    forgetting another is this project's most common bug.
31. **Security is the exception to "match the original".** Frappe protects most record
    types with a role table that neither Django backend has, so "Frappe has no check here"
    means "Frappe had protection we lack". Keep every protection `backend/` and
    `backend_v2` have, even where Frappe's source shows nothing (`specs/SECURITY_MODEL.md`).
32. **Pass the user along** as an argument, never from a global. Business logic in models
    or `services.py`, not views. Never use `_assign` for permissions; check the `ToDo`
    records. Text search ignores case.
33. **Data migrations** use historical models only (`apps.get_model`), write every column
    themselves and import no live code. A changed default reaches existing databases
    through a new migration that updates only rows still equal to the old value.
34. **Old API tests are ported, not rewritten.** Where `backend/tests/` has a test for the
    behaviour, port it with the same expected answers; write a new one only where none
    exists. A changed expectation needs an approved exception.
35. **Public paths** (webhooks, login, refresh, password reset, invitations) are reachable
    from the internet: a webhook verifies the provider's signature from the real request,
    and a guest route gives nothing away, uses keys once and counts every password check
    toward the lockout.

**What has gone wrong in this backend before**, for a reviewer: one route guarded while
another doing the same job was not; a secret hidden from answers but still filterable; a
permission check run on an empty object at create, or on the record as it was before an
edit; a rule on the list but not the record; a `417` returned as `400`; a message copied
almost right.

## Tests

36. **Builders run the tests of what they touch while they build**, and the full checks of
    rule 21 once before handing back. The supervisor runs them again itself, once.
37. **Backend tests**, from `backend_v2/`: `python -m pytest -q`, `ruff check .`,
    `python manage.py check`, `python manage.py makemigrations --check --dry-run`. They
    need PostgreSQL 17 and Redis and nothing else: no network, no secrets, no real
    provider. Outside services are replaced by test doubles.
38. **A test never depends on `.env`.** A test that needs a password or a setting sets its
    own test value; CI has no `.env`.
39. **A fix includes a test that would have caught it**, where there is something to test,
    and the test is checked to fail without the fix.
40. **CI gates every pull request.** A pull request is not presented as ready while a test
    fails or is skipped, or CI is red on its last commit. Never re-run CI to get a green
    result; re-run only a failure diagnosed as the runner's or a known flake, and say
    which.
41. **Long runs are never stopped on time alone.** Read the output, judge whether it is
    still making progress, and never report a result the output does not contain.

## Records

42. **Write about security by what is allowed.** Everything tracked (documents, comments,
    commit messages, pull requests) says who may do what and what the code does, never what
    a gap would let someone do. The detail of a gap goes to the owner in the conversation,
    not into the repository.
43. **Secrets** (the Django secret key, the field encryption key, provider keys and tokens,
    passwords) never go into Git, commit messages, pull requests, commands, logs or chat.
    They live in the ignored `.env` files. Never read, print or commit their values. A
    fresh environment gets a new `backend_v2/.env` from `.env.example` with generated local
    values only. Real providers (Twilio, Exotel, Meta, real email) are never called.
43a. **Upstream security bugs are kept privately** in `security/UPSTREAM_SECURITY_REPORTS.md`,
    which is excluded from git (`.git/info/exclude`) and reported to Frappe privately, never
    as a public issue or pull request. Claude writes to it when the owner asks; its content
    never goes into a tracked file, a commit or a pull request. (Owner, 29 Nov 2026.)
44. **Pull request descriptions explain**: what was built, how it works, the exact steps
    for the owner to try it, what was verified and as which user with its screenshot
    (rule 20a), and what was not checked.
    What was not checked is read first; a thin list is a warning.
45. **Deviations from the plan.** `docs/react/PLAN.md` is not final: it was written before
    the work, and a better solution found while working overrides it. A
    **minor** difference (a file name, a helper, a detail that changes no decision):
    proceed, then record it in `docs/react/DEVIATIONS.md`. A **major** one (changes a
    decision of the owner's, a phase's scope or order, adds a dependency or a service, or
    weakens security): do not act on it without the owner's decision. Record it as
    "Needs decision" and carry on with work it does not affect (rule 16a). Each entry: date,
    milestone, what the plan said, what was done or proposed, why, and its status. The
    plan is not rewritten to hide the original.
46. **Owner tasks.** Anything only the owner can do or that could not be verified (real
    accounts, GitHub settings, a check on their own machine) goes into
    `docs/react/OWNER_TASKS.md` with exact steps and what to report back.
47. **The return summary.** When work was done while the owner was away,
    `docs/react/STATUS.md` is rewritten for their return: pull requests in merge order,
    what is verified, what is not, and the decisions that need them. The direct answer
    comes first, in plain words.
