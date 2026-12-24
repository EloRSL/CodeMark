# Conventions

How the team builds CodeMark, the AI-Assisted Programming Exam Platform: how to read these docs, who decides, who does what, the rules every change follows, the repository layout, the commands and the definition of done. Everyone reads this file before their first task.

## 1. How to read these docs

- **MUST** and **MUST NOT** are hard rules. **SHOULD** means do it unless a doc says otherwise. **MAY** means optional.
- Every rule has an ID, such as `G4` or `SEC-2`. Pull request descriptions name the IDs they implement or rely on.
- Terms have one meaning each, defined in `glossary.md`. Use the exact term and never a synonym: write "hidden-test check", never "re-run" or "verification".
- There are no diagrams. Every flow is written out as numbered steps in `flows.md`.
- If the docs don't say how to do something a task needs, choose the simplest way that fits the code around it, write it in a comment on the pull request and go on. Three things need Rok's approval (section 2). A contract: never invent an endpoint, a field, a table, a column, an error code, a job type or a notice kind in the code, but propose it and build on it while Rok looks at it. A new library (G16): ask first, except the frontend team, which adds it in its pull request, where Rok approves it. Anything that loosens a security rule (`architecture.md` section 6): ask first. While you wait, do the rest of the task. What others use, or what differs from a doc, goes into the role log (G20).

## 2. Who decides

Rok is the PM and architect. He decides the scope, the architecture and the contracts. How we work we talk over in the team chat: the dates, the order of the work, the rules for pull requests, and when we stop (SC-6 in `scope.md`). Rok's decision is final there too. Only he changes an ADR or these docs. Three exceptions: a pull request adds its entries to the role logs in `docs/log/` (G20), one that adds a package adds its line to the stack table (G16), and the backend team and the author of a screen write the contract changes their tasks need, with Rok's approval. Anyone MAY suggest a change to any of it.

When Rok is away, he says so beforehand. Until he is back, timursic2 decides for the backend and lukaazman for the frontend, and they write each decision in its issue or pull request. Files that only Rok approves wait for him, and work goes on on the branch meanwhile (section 12, "Nobody waits").

**How a contract changes.** A contract is what two sides rely on: an endpoint, a type or a field, a table or a column, an error code, a job type, a notice kind, a limit.

1. Open the feature's pull request as a draft that changes only the contract: `types.md`, `api.md`, `data-model.md` and `internal-interfaces.md` where they apply, and the same in `packages/contracts`. The description says when the feature is done: three to five things a person can try in the app, with what they should see. Ask Rok to review it (`gh pr edit <N> --add-reviewer EloRSL`).
2. Only Rok approves it. He answers within one working day, usually the same day. Don't wait for him: build on it meanwhile, but he can still change or refuse it.
3. Build the feature on the same branch. If the contract changes again after Rok approved it, ask him again: GitHub keeps the old approval.
4. If other code already uses what you change, name it in the description. The people who own that code check it (`review.md` section 6).

What a screen or a new frontend feature of the design needs from the server beyond the backend team's own tasks, its author builds in the same pull request, a contract change included (`roles/frontend.md`, "Working with the backend team"). Nobody changes a contract only to make finished code pass.

Every question, to Rok or to a teammate, goes in an issue labelled `question`: assigned to whoever should answer and to you, saying what you need to know and where (file, task or pull request), and linked from the pull request it is for once that exists. Never ask only in a comment or with an @mention: a comment scrolls away, and nobody is reminded of it. The one exception is a question between the author and a reviewer about the pull request under review: it stays in the review, where the other one answers it, and `review.md` section 3 turns one still unanswered at merge into an issue. Whoever is asked answers in the issue within one working day. The answer follows the docs, or names the lines that change and the pull request that changes them, and says who does the work. The asker closes the issue once they have read the answer. Before any task, every agent tells its person about their open questions (`AGENTS.md`).

## 3. When two documents disagree

Follow this order and report the conflict to Rok:

1. `docs/conventions.md`
2. `docs/adr/`
3. `docs/types.md` and `docs/api.md`
4. everything else

A role log (`docs/log/`) is merged together with the code it describes, so it describes its module's code as it is now. When a role log and another doc disagree about that module's code, follow the role log and report the difference, so Rok can move the entry into the main docs. A role log never overrides a contract (G2).

## 4. Team and roles

Since 2026-12-16 the team works as two teams:

| GitHub | Team | Does | Role file |
| --- | --- | --- | --- |
| `lukaazman` | Frontend | finishes the design, writes the code of every screen, with what the screen needs from the server, and opens its pull requests | `roles/frontend.md` |
| `butarca` | Frontend | takes those pull requests over: reviews them, fixes what the reviews find, tries them and merges them; fixes the bugs of the screens; takes single backend tasks while no screen waits | `roles/frontend.md` |
| `timursic2` | Backend | submissions, jobs, the runner, the server sandbox, the demo data, and what needs the Cloudflare account | `roles/backend.md` |
| `bjaksic84` | Backend | accounts, exams, grading and review, the AI drafts and repeated grading | `roles/backend.md` |
| `EloRSL` (Rok, lead) | | plans, writes the docs, approves the contracts and the other files `.github/CODEOWNERS` gives him, runs Gate 1 and Gate 2 | `roles/foundation.md` |
| `tzuntar` | helps both | helps lukaazman with the design, reviews when a team needs it (section 12, step 4), and is one of the Cloudflare administrators | `roles/frontend.md`, "Where tzuntar helps" |

The frontend is `apps/web/`, except the few files around student code that `roles/backend.md` lists. Everything else is the backend. It is the backend team's work, except what a screen or a new frontend feature of the design needs beyond that team's own tasks. The docs name people by their GitHub name, and `.github/CODEOWNERS` uses the same names. Who built what until then is in the README's roadmap.

**A name in the docs is a default, not a lock.** It says who does something when nobody has decided otherwise. An issue assigned to you, or Rok telling you, is enough to do work that a doc gives to someone else, and no doc has to change first. Two people who want to swap tasks reassign the issue or tell each other. What a swap never changes: who approves which files (`.github/CODEOWNERS`), what only Rok decides (section 2), who has access to what (section 12), and the global rules.

## 5. Global rules

These apply to every change, in every module.

| ID | Rule |
| --- | --- |
| G1 | TypeScript in strict mode everywhere. Exported functions and types MUST NOT use `any`. |
| G2 | Every request body, response, job payload, notice payload, runner message and AI message MUST use the types in `packages/contracts`, which match `docs/types.md` exactly. MUST NOT define these shapes anywhere else. MUST NOT change a contract to make your code work; a contract a task needs changes as section 2 says. |
| G3 | A module writes only its own tables (see `docs/data-model.md`). Other modules use its public functions from its `index.ts`. A query MAY read another module's table in a join by importing the table from `apps/api/src/db/schema.ts`. MUST NOT write another module's table. |
| G4 | Only `stateOf` and `isOnTime` in `packages/core` decide an exam's state or whether a submission is on time. No other code compares the current time with exam times to decide those things. Comparing two given times (for example `closesAt` after `opensAt` in a schema) and the time checks written into the docs (session expiry, a job's `run_after`, storing a past closing time as now in `exams.updateSettings`, and the query in `closeDueExams` that finds exams due to close with the same rule as `stateOf`) are allowed. API code MUST take the current time from the request context (`c.get('now')`) or the job context (`ctx.now`), never from `Date.now()` or `new Date()`, so tests can move the clock. ESLint enforces this in `apps/api/src`: `Date.now()`, `Date()` and `new Date()` without arguments are errors outside `clock.ts` and test files. `new Date(ms)` to format a stored time stays allowed. |
| G5 | Times are stored as UTC milliseconds (integers), sent as ISO 8601 UTC strings, and shown in the Europe/Ljubljana time zone. |
| G6 | IDs are UUIDs from `crypto.randomUUID()`. |
| G7 | MUST NOT send a hidden test's input or expected output to a student. A public test's expected output does go to the student, because the browser itself compares the results of **Run public tests** (ADR-004). MUST NOT send any expected output to the runner or the AI. Every endpoint has a test that checks this (`SEC-1`). |
| G8 | Every route takes its access rule and scope from the endpoint registry in `packages/contracts`. A non-member gets `404 NOT_FOUND`, a member with the wrong role `403 FORBIDDEN`, and a signed-out caller `401 UNAUTHENTICATED`. |
| G9 | Every text a user sees comes from `apps/web/src/i18n/locales/sl.json` and `en.json`, which have the same keys. The API returns error codes, never user-facing text, and the app shows the translation stored under `errors.<CODE>`. |
| G10 | Errors MUST have the shape `{ "error": { "code": "<ErrorCode>", "message": "<English, for developers>" } }`, using only codes from `ErrorCode` in `docs/types.md`. |
| G11 | Writes that belong together go in one `db.batch()`. Every job handler MUST be safe to run twice with the same payload. |
| G12 | Every size or count limit comes from `packages/contracts`: from `LIMITS`, or, for a limit `types.md` writes on a field, from that field's schema (its `maxLength`, `minValue` and `maxValue`). MUST NOT hard-code a limit. |
| G13 | Student code runs only inside the runner site (`apps/runner`) and, for the hidden-test check, inside the server sandbox (`apps/sandbox`, S44, SEC-14). MUST NOT run or `eval` student code in the app page or the Worker. |
| G14 | The AI is called only through the `AiProvider` interface. A `GradingRequest` MUST NOT contain a name, an email, an enrolment number, a user ID, a test input or an expected output. Local work and CI use the AI fake; the only exception is the quality-test runs, which any Cloudflare administrator may do (ADR-006). |
| G15 | Each endpoint has tests for: the normal case, each error code it can return, a signed-out caller, a non-member and a member with the wrong role. Tests use the fake clock and the AI fake. |
| G16 | MUST NOT add a runtime dependency (code that ships to the browser, the Worker, the runner site or the server sandbox) that isn't in the stack table (`docs/architecture.md` section 2) without Rok's approval. The frontend team doesn't have to ask first (#150): it adds the package and its line in the stack table in one pull request, and Rok approves both there. Dev-only tools that serve the stack (`@types/*`, `typescript-eslint`, ESLint and Prettier plugins, test helpers, a script runner for `pnpm dev`) MAY be added as dev dependencies; list them in the pull request. |
| G17 | Secrets go only in `.dev.vars` (local, never committed), Cloudflare secrets (the deployed Worker) and the GitHub environment `production` (for the deploy workflow's Cloudflare credentials, section 12). MUST NOT commit a secret or a real student's data. MUST NOT put either in a GitHub repository variable, an issue or a pull request: the repository is public, and its Actions logs show every repository variable. |
| G18 | Change only the files your task needs, and the role log of each module you change (G20). When that includes files of the other team (sections 4 and 6), make the change in the same pull request and keep it as small as you can: someone from that team then checks that it breaks nothing of theirs (`review.md` section 6). A pull request is merged only after the people `.github/CODEOWNERS` names for its files approve it (section 12). Rok's changes to the files only he approves need no approval; his changes in a team's files need that team's, like anyone's. |
| G19 | Commits look like a person wrote them. MUST NOT spam commits: one commit per finished, working step, usually 1 to 5 per pull request, and a fix to your own unpushed commit is amended into it instead of added as a new one. Titles are short, plain sentences in the imperative, at most 60 characters, with no prefix (`feat:`, `fix(api):`, `chore:`), no tags in brackets, no emoji and no full stop at the end. A description is optional: only when the title isn't enough, one to three plain sentences on what changed and why, with no headings, no list of every file and no "This commit...". Pull request titles follow the same rule, but start with their activity and ` - `, like `A22 - Add the submit endpoint`; that prefix is the only one allowed. A squash merge turns the pull request's title and description into the commit on `main` (section 12), so `main`'s history shows the activity and what each pull request did. Good commit titles: `Add the submit endpoint`, `Fix the countdown after a tab switch`. Good pull request title: `A22 - Add the submit endpoint`. Bad: `feat(submissions): implement submission endpoint with retry key support`. |
| G20 | Every pull request that adds something other code or people can use, or makes the code differ from a doc, MUST record it in the role log (`docs/log/`) of the module it changes, in the same pull request (section 11). Before using another module's functions, hooks or components, read that module's role log. |
| G21 | Code fails loudly. A `catch` handles the error or throws it again; MUST NOT catch an error only to make it go away. Code that can't do its job throws (in the API an `ApiError`, which the app shows as `errors.<CODE>`); it MUST NOT return an empty or made-up value that looks like a real result. A wait that could last forever (a message that may never come, a download that may stall) has a time limit from `LIMITS` and fails with an error when it runs out. The one exception is a stand-in (`glossary.md`): every stand-in in `main` is listed in the state at the end of section 12, with what it can't do and what replaces it. |

## 6. Repository layout

```text
CodeMark/
  AGENTS.md                instructions every AI agent reads before a task (section 10)
  apps/
    web/                   React app (Vite); src/modules/<module>/ for each area;
                           src/DESIGN.md says how every screen looks
    api/                   Cloudflare Worker (Hono); src/modules/<module>/ for each area:
                           schema.ts (Drizzle tables), service.ts (logic),
                           routes.ts (endpoints), index.ts (public functions)
    runner/                runner site on Cloudflare Pages: runner page, Web Worker, Pyodide files
    sandbox/               server sandbox for the hidden-test check (from S44 on)
  packages/
    contracts/             zod schemas and types; matches docs/types.md and docs/api.md
    core/                  pure shared code: stateOf, isOnTime, the comparison rule, grade(),
                           runsPoints(), AI answer checks, demo fixtures
  e2e/                     Playwright tests, including the Gate 1 script
  docs/                    these documents; docs/log/ has the role logs (G20)
  .github/                 CI workflows and CODEOWNERS
```

Every workspace package is named `@codemark/<folder>` (for example `@codemark/contracts`, `@codemark/core`, `@codemark/api`). Internal packages export their TypeScript source directly, with no build step; Vite and Wrangler compile them.

| Area | API module | Owner of the server side | Web module (frontend team) |
| --- | --- | --- | --- |
| Jobs, notices, status endpoint | `platform` | timursic2 | `src/lib` (API client, status hook) |
| Users, sessions, membership, access | `accounts` | bjaksic84 | `accounts` |
| Exams, versions, lifecycle, grades | `exams` | bjaksic84 | `exams` |
| Submissions, hidden-test check | `submissions` | timursic2 | `submissions`; timursic2 owns `checkSubmission.ts` and `runHiddenTestCheck.ts` |
| AI grading, AI drafts | `grading` | bjaksic84 | `grading` |
| Score records, review, results | `review` | bjaksic84 | `review` |
| Student exam page, editor | (none) | | `student`, `src/lib/editor` |
| Runner, server sandbox | (none) | timursic2: `apps/runner`, `apps/sandbox` and `apps/web/src/lib/runner` | (none) |
| Shared server code, demo data | (none) | timursic2: `http/`, `db/`, `platform/`, `app.ts`, `scheduled.ts`, `apps/api/seed/`, `packages/core/src/demo/` | |
| Translations, shared components (shadcn/ui) | (none) | | `src/i18n`, `src/components/ui/` |

A module's owner answers its questions and gets its issues. An issue about `apps/web/` goes to butarca, except one about a missing screen or the design, which goes to lukaazman.

## 7. Commands

These commands exist since M1. Run them from the repository root. They work the same in PowerShell on Windows and in bash (CI).

| Command | What it does |
| --- | --- |
| `pnpm install` | installs every dependency |
| `pnpm dev` | starts the app on :5173, the API on :8787 and the runner site on :5174, with a local database. It creates an empty `apps/web/dist` when it's missing, because the Worker's static assets point there |
| `pnpm db:reset` | creates a fresh local database with the demo data (`docs/demo-data.md`); stop `pnpm dev` first |
| `pnpm db:generate` | generates a new migration after you change a `schema.ts` |
| `pnpm cron` | triggers one local cron run: it closes due exams, then runs one due job (`LIMITS.jobsPerCronRun`); needs `pnpm dev` running |
| `pnpm test` | runs the unit tests and the API tests (in the Workers runtime). `pnpm test --coverage` also measures coverage and fails below the thresholds in `vitest.config.ts`; CI runs it that way. Raise a threshold when coverage goes up, never lower one |
| `pnpm mutate` | mutation testing: Stryker changes the code one small step at a time (a mutant) and checks that a test fails, for every mutant in the packages, the API (not its `schema.ts` tables, which CI's `db:generate` check covers) and the web app (its `.ts` files and `src/lib/`; Playwright tests the screens). It takes several hours and fails below the thresholds in `stryker.config.mjs` and `stryker.api.config.mjs`; the reports are in `coverage/mutation/`. It writes the mutants into the source and test files and puts them back at the end (also on Ctrl+C), so don't edit them while it runs; if it's killed, the originals are in `.cache/backup-*`. To try only your lines, run `pnpm exec stryker run --mutate <file>:<from>-<to>`, with `stryker.api.config.mjs` after `run` for an API file |
| `pnpm e2e` | runs Playwright: the Gate 1 script (`e2e/gate1.spec.ts`) and the runner site's tests (`e2e/runner.spec.ts`). It starts the API on :8787 with `APP_ENV=test` and a fresh local database with the demo seed in `apps/api/.wrangler/e2e` (`pnpm dev`'s database stays as it is), the app on :5173 and the runner site on :5174, so stop `pnpm dev` first. Install Chromium once with `pnpm --filter @codemark/e2e exec playwright install chromium` |
| `pnpm build` | builds the app, then the runner site, then does a dry run of the Worker deploy; CI and the deploy run it |
| `pnpm typecheck`, `pnpm lint`, `pnpm format:check` | the type, lint and formatting checks that CI runs |
| `pnpm format` | fixes formatting with Prettier |
| `pnpm check:i18n` | fails if `sl.json` and `en.json` have different keys |
| `npx --yes shadcn@4.23.0 add <component>` | adds a shadcn/ui component; run it inside `apps/web` (`pnpm dlx shadcn` fails in this workspace) |

## 8. Definition of done for every pull request

- [ ] It does a task from a role file or an issue. Its title starts with their activity (`A22 - `, `docs/scope.md`), and its description names the scope IDs (`S12`) and the rule IDs.
- [ ] Typecheck, lint, formatting, tests with their coverage thresholds, the migration check and the translation check pass.
- [ ] Every new text is in both `sl.json` and `en.json`.
- [ ] A changed `schema.ts` comes with its generated migration. Applied migrations are never edited. If `main` gains a migration after you generated yours, delete your migration (its `.sql`, its snapshot and its journal entry), rebase on `main` and run `pnpm db:generate` again; never renumber or merge migrations by hand.
- [ ] Rok approved every contract change after its last edit (section 2), and `types.md`, `api.md` and `packages/contracts` say the same.
- [ ] The tests your task lists exist and pass (G15). A new or changed endpoint that reads an exam's rows also has a rows-read test (`expectRowsGrowth`, CAP-8).
- [ ] The Gate 1 script still passes.
- [ ] The Mutation workflow's `changed-lines` job passes: the tests catch at least 80% of the mutants on the code lines you added or changed. It skips a draft, and a pull request that changes only docs, comments or blank lines. A mutant that behaves exactly like the code (an equivalent mutant) gets a `// Stryker disable next-line <mutator>: <why it behaves the same>` comment above its line.
- [ ] It was reviewed and the findings were fixed: by its author before it was opened (`docs/review.md` section 1), or, for lukaazman's pull requests, by butarca after that (section 5). The description's `Reviews:` line names the reviews and any finding that wasn't fixed, with why, and a comment holds the report. `pr-format` checks that the line is there.
- [ ] Commit titles, descriptions and the pull request title follow G19.
- [ ] Every addition others can use and every difference from the docs is in a role log (G20), or the pull request description says "Role log: nothing to add".
- [ ] Every approval `.github/CODEOWNERS` asks for is there (G18, section 12).

## 9. Every document and what it answers

| File | Answers |
| --- | --- |
| `docs/glossary.md` | what each term means |
| `docs/scope.md` | what Part 1 (S1 to S43) and Part 2 (S44 to S53) include, with the Core items marked, who builds what is still open, what is excluded, the milestones with their activities, who finishes what by when, what we hand in, what can go wrong, and Gate 2 |
| `docs/architecture.md` | the stack, decisions D1 to D28, limits, security rules, environments, the deployment, failure handling |
| `docs/data-model.md` | every table, column, constraint and owner |
| `docs/types.md` | every shared type: exam content, API bodies and responses, errors, jobs, notices, runner, AI |
| `docs/api.md` | all 37 endpoints: access, body, response, errors and rules |
| `docs/internal-interfaces.md` | the functions modules call on each other, job and notice rules, the runner protocol, the AI interface, the cron |
| `docs/flows.md` | the exam lifecycle and every main flow as numbered steps |
| `docs/adr/` | the six architecture decisions and the rules that follow from them |
| `docs/conventions.md` | how to read the docs, who decides, the team, global rules, layout, commands, definition of done, what is not in git, role logs, access, first-time setup, pull requests, merging and the current state |
| `docs/review.md` | how each team reviews, fixes and merges its pull requests, what to check when the other team changed your files, what is checked before every merge, and the checklist |
| `docs/roles/` | what each team and Rok own, their tasks in order with dates, the tests they write and what they must not do (section 4) |
| `apps/web/src/DESIGN.md` | how every screen looks: the link to the design in Figma, colours, type, spacing, components, layouts and states. The frontend team keeps it |
| `docs/gate1.md` | the Gate 1 script step by step, with expected results |
| `docs/demo-data.md` | the demo accounts, exams and submissions the seed creates |
| `docs/log/` | what the code adds to the other docs and where it differs from them (G20, section 11) |

## 10. What is not in git

Personal AI agent files stay on each person's computer and are listed in `.gitignore`:

```gitignore
# Personal AI agent files (local only)
CLAUDE.md
CLAUDE.local.md
.claude/
GEMINI.md
.gemini/
.codex/
.cursor/
```

Everything in `docs/` is planning and system design, and it is committed. So is `AGENTS.md` in the repository root, the instructions for AI agents: if you work with an AI agent, it MUST read `AGENTS.md` before it starts any task. Only Rok changes `AGENTS.md`, as with the docs. `AGENTS.md` holds no rules of its own: every rule is in `docs/`, so a change to the rules is a normal commit.

## 11. Role logs (G20)

The role logs in `docs/log/` tell the other people and their agents what the code adds to the docs and where it differs from them. Each one covers the modules below, whoever works on them. They keep the names of the roles the team had until 2026-12-16.

| Role log | Covers |
| --- | --- |
| `foundation.md` | `platform`, the shared server code, `apps/web/src/lib/` (without the runner and the editor), translations, shared components, `e2e/` |
| `exams.md` | `exams`: API, web and `lifecycle.ts`, `grade.ts` and `studentView.ts` |
| `review.md` | `review` and `accounts`: API and web |
| `submissions.md` | `submissions`: API and web |
| `grading.md` | `grading`: API and web, and `grading.ts` |
| `student-page.md` | the student exam page, the editor, the runner, the server sandbox and the demo data |

Add your entry to the log of the module you changed. Anyone MAY change the role logs, and whoever runs the quality test writes `docs/ai-quality.md`; section 2 says who changes the other docs. An entry is approved together with the pull request that adds it. From time to time, Rok moves entries into the main docs and deletes them from the log.

**What needs an entry**

- **Added:** something another module, page or person can use or needs to know. For example: a function or type exported from a module's `index.ts`, a hook or component other pages may import, an environment variable, a command or script, a dev dependency (G16), a translation key other modules reuse, or a file or folder others must follow. Code used only inside your module needs no entry.
- **Changed:** your code does something different from a doc, or leaves a step of a task undone, because the doc can't be followed as written: it doesn't work, it's impossible, or two docs disagree. Preferring another way is not a reason; ask Rok instead.

**What an entry can't do**

An entry never replaces Rok's approval for what section 1 and G2 reserve to him: a contract, endpoint, field, table, column, error code, job type, notice kind or library. Those change as section 2 says.

**Format**

Newest entry first in its section, one entry per item, at most five lines per entry. Each entry ends with the line `- Added: <date>.`; Git shows which pull request added it, so it needs no number (older entries have one). The entries below only show the format; they are not real entries.

```markdown
## Added

### `exampleFormat(points: number, locale: string): string`
- Where: `apps/web/src/modules/example/format.ts`, exported from the module's `index.ts`.
- What: formats points with one decimal and the locale's decimal sign.
- Added: 2026-11-24.

## Changed

### `flows.md` section 2, step 3 (example)
- Docs: save at most once every 2 seconds while typing.
- Code: saves at most once every 5 seconds.
- Why: at 2 seconds, a full-size draft went over the D1 write limit in the limits test.
- Added: 2026-11-25.
```

## 12. Access, pull requests and the deployment

### Access

- The repository `EloRSL/CodeMark` is public: anyone can read the code, the pull requests and the Actions logs. Rok is its only admin. Teammates are collaborators with write access (D23): they push branches and open pull requests, but can't change settings, secrets or variables.
- The Cloudflare account has three administrators: Rok, timursic2 and tzuntar (D23). Any of them may do any work that needs it; timursic2 does it unless they agree otherwise. Only the three run commands against the deployment (`--remote`), read the deployed Worker's logs (`pnpm exec wrangler tail codemark` in `apps/api`, or the Cloudflare dashboard), and set the Worker's Cloudflare secrets. Only Rok changes the GitHub variables and the deploy credentials. Everyone else works locally and asks one of the three.

### First-time setup

1. Install Node 22 or newer (CI uses 26) and pnpm 10.34.9 with `npm install -g pnpm@10.34.9`. The root `package.json` pins this pnpm version.
2. Accept the GitHub invitation (from the email, or at `https://github.com/EloRSL/CodeMark/invitations`), then clone with `git clone https://github.com/EloRSL/CodeMark.git`.
3. `AGENTS.md` comes with the clone; any AI agent you use MUST read it before it starts a task. If your agent doesn't read it on its own, like Claude Code (it reads `CLAUDE.md`) or Gemini CLI (`GEMINI.md`), add the line `@AGENTS.md` to that file in the root of your clone, or create the file with only that line. The line loads `AGENTS.md` into every session, and your own instructions in the file stay as they are. Both files are in `.gitignore` (section 10). Also install, once, the plugins the reviews in `docs/review.md` use (lukaazman needs them only to review). In Claude Code: `/plugin marketplace add DietrichGebert/ponytail`, then `/plugin install ponytail@ponytail`; `/plugin install pr-review-toolkit@claude-plugins-official`; `/plugin marketplace add trailofbits/skills`, then `/plugin install differential-review@trailofbits`. For another agent, as each plugin's install guide says (ponytail's is its [`INSTALL.md`](https://github.com/DietrichGebert/ponytail/blob/main/INSTALL.md)).
4. Run `pnpm install`, `pnpm db:reset` and `pnpm dev`, then open `http://localhost:5173`. The sign-in page has a button for each demo account.
5. You need no `wrangler login` and no Cloudflare account: local work uses a local database and the AI fake. `apps/api/.dev.vars` is needed only to try Google or GitHub sign-in locally: it holds the four OAuth secrets (`architecture.md` section 5) of your own Google and GitHub OAuth apps, whose callback is `http://localhost:5173/api/auth/{provider}/callback`. Without it, `pnpm dev` warns, the Google and GitHub buttons answer 500, and demo sign-in still works.
6. Run `pnpm db:reset` again after you pull a new migration (`apps/api/drizzle/`) or a change to the seed (`apps/api/seed/`).

### Branches and pull requests

1. Start every feature from an up-to-date `main` (`git switch main`, then `git pull`), or from an open branch it needs ("Nobody waits" below), on a new branch named after its activity and the feature: the activity, a hyphen and a few lowercase words joined by hyphens (D19), for example `A22-runner-timeouts`. Git doesn't allow spaces in branch names. Nothing checks the name, so a wrong one is no reason for a new branch or pull request. One branch and one pull request per feature (one screen, one task, or a few small tasks of your role file), never one branch for a whole activity: an activity spans several people and weeks, and its branch could only be reviewed at the end. The activity of a task is in `docs/scope.md`. A fix uses the activity of the feature it fixes; work that belongs to no feature, such as docs, CI or tooling, uses A0.
2. Push the branch and open a pull request into `main`. Its title is the activity, ` - ` and a G19 title, for example `A22 - Add runner timeouts`, at most 60 characters in all. Its description starts with the scope and rule IDs, like `S12, S13, SEC-1`, then one to three plain sentences on what the feature adds or changes, with `Closes #N.` when it finishes an issue (GitHub then closes the issue at the merge) or `Part of #N.` when some of its boxes stay open, and ends with the reviews line and the role log line (section 8). A new pull request starts with this layout from `.github/pull_request_template.md`; replace every part in square brackets with your own, because the description becomes the commit description on `main` as it is.
3. CI (`.github/workflows/ci.yml`) runs on every pull request and on every push to it, in two jobs side by side. Job `static-and-unit` runs `pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm check:i18n`, a check that `pnpm db:generate` creates no new migration (so every `schema.ts` change comes with its migration) and `pnpm test --coverage`. Job `e2e` runs `pnpm install --frozen-lockfile`, `pnpm build`, then Chromium for Playwright and `pnpm e2e`. Job `check` passes only when both passed. After a failed check the others still run, so one run shows every failure; a failed `pnpm e2e` keeps its traces and a failed `pnpm test --coverage` its coverage report, both downloadable from the run's summary page for seven days. A newer push cancels the run still going for the older one, and each job stops after 15 minutes. It takes about four minutes. A second workflow, `.github/workflows/pr-format.yml` (job `pr-format`), checks the title and that the description is filled in (step 2 and G19) when a pull request is opened, edited or pushed to, and names every problem it finds; edit the title or description and it runs again. Dependabot's pull requests and those of GitHub's **Revert** button (branch `revert-...`) skip it. A third workflow, `.github/workflows/mutation.yml`, runs Stryker on the code lines a pull request adds or changes (job `changed-lines`, section 8; its job `plan` skips the run when no code line changed), and every night and from the Actions tab on everything in `main` (job `everything`, in parts that run side by side, each up to about three hours and with its own report, kept for 30 days). A fourth workflow, `.github/workflows/merge-check.yml`, sets the `merge-check` status after every push, comment and review (step 5). A pull request can't be merged until `check`, `pr-format` and `merge-check` pass. Once a month Dependabot opens a pull request when an action the workflows use has a new version; Rok merges it.
4. GitHub asks the people `.github/CODEOWNERS` names for a review, and a pull request can't be merged until a name on each matching line approves it. `docs/review.md` says what each of them does:
   - **Frontend.** lukaazman writes a screen, with what it needs from the server, and opens the pull request. butarca takes all of it over: runs the reviews, fixes what they find on the same branch, tries it, approves it and merges it. butarca's own pull requests (fixes) are approved by lukaazman.
   - **Backend.** timursic2 and bjaksic84 approve each other's pull requests. The author runs the reviews before opening it, fixes what they and the reviewer find, and merges.
   - **Both.** When a pull request changes files of the other team, GitHub asks that team too, and one of them approves. They check only whether the change breaks something of theirs (`review.md` section 6).
   - **Rok** approves CI, root config, dependencies, `docs/`, `packages/contracts`, `AGENTS.md`, migrations, `schema.ts`, new server modules, the Playwright config and the endpoint registry (`apps/api/src/http/registry.ts`), and a pull request that changes the server code of more than one module asks him too.

   Lines without a name (tests, `e2e/`, role logs) need any teammate's approval. When nobody on a line can review within a working day, Rok steps in: he reviews and approves it himself, or asks tzuntar, the backup, and merges it (step 5). Never dismiss someone else's review. If the author and the reviewer don't agree within a day, Rok decides.
5. butarca merges lukaazman's pull requests; everyone else merges their own, the same day it is approved. If the author isn't there, whoever approved it may merge it. Before that, the agent of whoever merges checks the whole pull request as `docs/review.md` section 3 says, fixes, drops or lists everything that was left open, brings the issues up to date, and comments `Checked before merging:`. `merge-check` passes only while that comment is the last thing anyone wrote; an approval without text and a new push don't count. Rok can merge without the approvals and `merge-check`, never without `check`, but only on his own pull requests once every team whose files they change has approved, on one that he or tzuntar approved because nobody on the line could (step 4), on Dependabot's, and in an emergency.

Two rulesets protect `main`. `approvals` requires steps 4 and 5, and Rok can skip it. `main` applies to everyone: nobody can push to it directly, force-push it or delete it. The only way in is a pull request merged with a squash. The pull request must also be up to date with `main`: when `main` has moved since the branch was made, press Update branch on the pull request, and CI runs again on the combined code before it can be merged. The squash makes the pull request one commit on `main`, with the pull request's title and description (GitHub adds ` (#<number>)` to the title); the separate commits on your branch don't reach `main`. So `main` has exactly one commit per pull request. Several features of one activity each get their own pull request and their own commit, like `A22 - Add runner timeouts (#21)` and `A22 - Add the settings page (#24)`; the title and the number tell them apart. A small fix to a feature that is already on `main` goes into the next pull request that changes the same screen or module. One that can't wait for that is a pull request of its own with the same activity, like `A22 - Fix the timeout after a page reload (#30)`. After the merge, GitHub deletes the branch. Don't push to it again, because that re-creates it; start the next task on a new branch from `main`.

### Nobody waits

Waiting costs us more than a conflict or a second look. So waiting is the exception, and it needs a reason that someone wrote down.

1. **First what others wait for.** Start each time you work with the reviews you were asked for, then merge your own approved pull requests, then answer questions. Your agent lists all three before any task (`AGENTS.md`).
2. **Wait only for code you can't work without.** "It changes the same file" is no reason to wait: start now, and whoever merges second solves the conflict. An issue or a pull request that does wait says what exactly it needs from the other one.
3. **Build on a branch that isn't merged yet.** When you need its code, branch from it instead of from `main`, and open yours as a draft that links the first pull request. Once the first one, number `<N>`, is merged, put only your own commits on `main`, then mark yours ready:
   - `git fetch origin main pull/<N>/head:first-<N>`
   - `git rebase --onto origin/main $(git merge-base HEAD first-<N>)`
   - `git push --force-with-lease`

   A plain `git merge` conflicts here, because the squash made one new commit of the first branch.
4. **A contract is enough to start.** Once it is written (section 2), the server and the screen are built at the same time. The screen's tests fake the answers from `packages/contracts`. It is reviewed as usual and merged after its endpoint.
5. **Take the next task.** When your task can't go on without someone else, take the next one on your list that can start.
6. **Small and early.** A pull request holds about a day of work at most. The part others need comes first, in a pull request of its own.
7. **Push every evening.** Push your branch when you stop for the day, finished or not, so someone else can go on with it.
8. **Split the file everyone changes.** When two open pull requests change the same big file, the next one that touches it moves its part into a file of its own.

### What a merge does

Every merge to `main` deploys (`.github/workflows/deploy.yml`, `architecture.md` section 5). About a minute later the change is live at `https://codemark.elorsl.workers.dev`, which is also the demo (D24). One deploy runs at a time; the deploy of a second merge waits until the first one finishes. A failed deploy shows red in the Actions tab and names the step that failed. When a step before the Worker's deploy fails, the version before it stays live; when a later one fails (the runner site's deploy or the check of the deployment), the new version is already live and Rok fixes it with a new pull request.

### When not to merge, and how to undo a merge

- **During a gate run nobody merges.** Every merge changes the site Rok is testing. He writes in the team chat when he starts and when he is done (Gate 1 in the morning of 2026-12-30, Gate 2 on 2027-01-04).
- **After a merge, stay until it's deployed,** about a minute, then open the live site and try what you changed. If it broke something, press **Revert** on your pull request first, and look for the cause afterwards. A revert is an emergency (step 5): Rok merges it without waiting for approvals; if he isn't there, anyone `.github/CODEOWNERS` names approves it at once. A revert doesn't undo a migration, so tell Rok when the pull request had one.
- **When the site can't wait for a revert** (CI and the deploy take about five minutes), a Cloudflare administrator first puts the version before it back, which takes seconds: in the Cloudflare dashboard under Workers & Pages → `codemark` → Deployments → **Rollback** in that version's menu, or with `pnpm exec wrangler rollback` in `apps/api`. This changes neither the database nor the runner site, and the next merge deploys `main` again, so the revert still has to follow.

### State on 2026-12-24

- M1 to M3 are done on the server. The Gate 1 script runs in CI with the AI fake and on the deployment (`gate1.md`), the CSV step included.
- Every endpoint in `main` works. A new one that isn't built yet is listed in `NOT_BUILT` (`apps/api/src/modules/accounts/access.test.ts`) and answers `501 NOT_IMPLEMENTED`. The test endpoints answer `404` on the deployment, as they must outside `APP_ENV=test`.
- Missing in the app: trial grading in the preview (S10) and the screens of the AI drafts (S45). Smaller points of the other screens are in issues #193, #195, #198 and #200.
- The new design (`apps/web/src/DESIGN.md`) is on every screen that exists.
- The deployment grades with Workers AI (issue #91). The full demo seed comes next, with the reset of issue #183. `PROFESSOR_EMAILS` is unset (`architecture.md` section 5).
- The cron runs `LIMITS.cronRunsPerMinute` (4) times a minute (issue #185). Each run closes due exams, then runs one job (`LIMITS.jobsPerCronRun`, lowered from 2 by the limits test). In that test, a stand-in job with 10 D1 queries took about 24 ms of CPU against the 10 ms limit (`architecture.md` section 4); `gradeSubmissionJob` and `recheck.submit` still need measuring on Cloudflare (issue #173).
- There are no stand-ins in the app or the API (G21). The Gate 1 script still calls the API instead of a screen in steps 3, 4 and 10 (`// stand-in` in `e2e/gate1.spec.ts`).
- What comes next, by person, is in `docs/roles/`.
