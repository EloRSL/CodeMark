# Conventions

How the team builds CodeMark, the AI-Assisted Programming Exam Platform: how to read these docs, who decides, who does what, the rules every change follows, the repository layout, the commands and the definition of done. Everyone reads this file before their first task.

## 1. How to read these docs

- **MUST** and **MUST NOT** are hard rules. **SHOULD** means do it unless a doc says otherwise. **MAY** means optional.
- Every rule has an ID, such as `G4` or `SEC-2`. Pull request descriptions name the IDs they implement or rely on.
- Terms have one meaning each, defined in `glossary.md`. Use the exact term and never a synonym: write "hidden-test check", never "re-run" or "verification".
- There are no diagrams. Every flow is written out as numbered steps in `flows.md`.
- If the docs don't say how to do something a task needs, stop. Don't invent an endpoint, a field, a table, a column, an error code, a job type, a notice kind or a library. Ask Rok (section 2), and leave that part undone until Rok answers. Anything else that is new or different inside your own module goes into your role log (G20).

## 2. Who decides

Rok is the PM and architect. He makes every scope and technical decision, and only he changes a contract, an ADR or these docs. The one exception: each role changes its own role log in `docs/log/` (G20). Anyone MAY suggest a change to Rok, but nothing changes just because the team agrees to it.

Every question, to Rok or to a teammate, goes in an issue labelled `question`: assigned to whoever should answer and to you, saying what you need to know and where (file, task or pull request), and linked from the pull request it is for once that exists. Never ask only in a comment or with an @mention: a comment scrolls away, and nobody is reminded of it. The one exception is a question between the author and a reviewer about the pull request under review: it stays in the review, where the other one answers it, and `review.md` section 3 turns one still unanswered at merge into an issue. Whoever is asked answers in the issue within one working day, and the asker closes it once they have read the answer. Before any task, every agent tells its person about their open questions (`AGENTS.md`).

## 3. When two documents disagree

Follow this order and report the conflict to Rok:

1. `docs/conventions.md`
2. `docs/adr/`
3. `docs/types.md` and `docs/api.md`
4. everything else

A role log (`docs/log/`) is merged together with the code it describes, so it describes its module's code as it is now. When a role log and another doc disagree about that module's own code, follow the role log and report the difference, so Rok can move the entry into the main docs. A role log never overrides a contract (G2).

## 4. Team and roles

| GitHub | Area | Role file | Then read |
| --- | --- | --- | --- |
| `EloRSL` (Rok, lead) | Foundation, jobs, notices, translations, deployment; reviews and planning | `roles/foundation.md` | ADR-001, ADR-005 |
| `butarca` | Exam builder, exam lifecycle, grades, CSV | `roles/exams.md` | ADR-002, ADR-003 |
| `timursic2` | Student exam page, editor, code runner, hidden-test check | `roles/student-page.md` | ADR-004, ADR-002 |
| `tzuntar` | Submitting, the SEC-1 check, Workers AI quality runs | `roles/submissions.md` | ADR-004, ADR-002, ADR-006 |
| `lukaazman` | AI grading, storing hidden-test results | `roles/grading.md` | ADR-006, ADR-003, ADR-005, ADR-004 |
| `bjaksic84` | Review screen, release, results page, submissions and late work, accounts | `roles/review.md` | ADR-003, ADR-002, ADR-004 |

Every role also reads `glossary.md`, `types.md`, and the sections of `api.md` and `internal-interfaces.md` that its role file points to. The docs name people by their GitHub name, and `.github/CODEOWNERS` uses the same names.

## 5. Global rules

These apply to every change, in every module.

| ID | Rule |
| --- | --- |
| G1 | TypeScript in strict mode everywhere. Exported functions and types MUST NOT use `any`. |
| G2 | Every request body, response, job payload, notice payload, runner message and AI message MUST use the types in `packages/contracts`, which match `docs/types.md` exactly. MUST NOT define these shapes anywhere else. MUST NOT change a contract to make your code work: stop and tell Rok. |
| G3 | A module writes only its own tables (see `docs/data-model.md`). Other modules use its public functions from its `index.ts`. A query MAY read another module's table in a join by importing the table from `apps/api/src/db/schema.ts`. MUST NOT write another module's table. |
| G4 | Only `stateOf` and `isOnTime` in `packages/core` decide an exam's state or whether a submission is on time. No other code compares the current time with exam times to decide those things. Comparing two given times (for example `closesAt` after `opensAt` in a schema) and the time checks written into the docs (session expiry, a job's `run_after`, storing a past closing time as now in `exams.updateSettings`, and the query in `closeDueExams` that finds exams due to close with the same rule as `stateOf`) are allowed. API code MUST take the current time from the request context (`c.get('now')`) or the job context (`ctx.now`), never from `Date.now()` or `new Date()`, so tests can move the clock. ESLint enforces this in `apps/api/src`: `Date.now()`, `Date()` and `new Date()` without arguments are errors outside `clock.ts` and test files. `new Date(ms)` to format a stored time stays allowed. |
| G5 | Times are stored as UTC milliseconds (integers), sent as ISO 8601 UTC strings, and shown in the Europe/Ljubljana time zone. |
| G6 | IDs are UUIDs from `crypto.randomUUID()`. |
| G7 | MUST NOT send a hidden test's input or expected output to a student. A public test's expected output does go to the student, because the browser itself compares the results of **Run public tests** (ADR-004). MUST NOT send any expected output to the runner or the AI. Every endpoint has a test that checks this (`SEC-1`). |
| G8 | Every route takes its access rule and scope from the endpoint registry in `packages/contracts`. A non-member gets `404 NOT_FOUND`, a member with the wrong role `403 FORBIDDEN`, and a signed-out caller `401 UNAUTHENTICATED`. |
| G9 | Every text a user sees comes from `apps/web/src/i18n/locales/sl.json` and `en.json`, which have the same keys. The API returns error codes, never user-facing text, and the app shows the translation stored under `errors.<CODE>`. |
| G10 | Errors MUST have the shape `{ "error": { "code": "<ErrorCode>", "message": "<English, for developers>" } }`, using only codes from `ErrorCode` in `docs/types.md`. |
| G11 | Writes that belong together go in one `db.batch()`. Every job handler MUST be safe to run twice with the same payload. |
| G12 | Every size or count limit comes from `LIMITS` in `packages/contracts`. MUST NOT hard-code a limit. |
| G13 | Student code runs only inside the runner site (`apps/runner`). MUST NOT run or `eval` student code in the app page or the Worker. |
| G14 | The AI is called only through the `AiProvider` interface. A `GradingRequest` MUST NOT contain a name, an email, an enrolment number, a user ID, a test input or an expected output. Local work and CI use the AI fake; the only exception is tzuntar's quality-test runs (ADR-006). |
| G15 | Each endpoint has tests for: the normal case, each error code it can return, a signed-out caller, a non-member and a member with the wrong role. Tests use the fake clock and the AI fake. |
| G16 | MUST NOT add a runtime dependency (code that ships to the browser, the Worker or the runner site) that isn't in the stack table (`docs/architecture.md` section 2) without Rok's approval. Dev-only tools that serve the stack (`@types/*`, `typescript-eslint`, ESLint and Prettier plugins, test helpers, a script runner for `pnpm dev`) MAY be added as dev dependencies; list them in the pull request. |
| G17 | Secrets go only in `.dev.vars` (local, never committed), Cloudflare secrets (the deployed Worker) and the GitHub environment `production` (for the deploy workflow's Cloudflare credentials, section 12). MUST NOT commit a secret or a real student's data. MUST NOT put either in a GitHub repository variable, an issue or a pull request: the repository is public, and its Actions logs show every repository variable. |
| G18 | Change only files your role owns (see your role file). Your role log in `docs/log/` counts as yours (G20). To change another role's files, open a pull request. A pull request is merged only after the people `.github/CODEOWNERS` names for its files approve it (section 12). Rok's changes to the files only he approves need no approval; his changes in a pair's module need that pair's, like anyone's. |
| G19 | Commits look like a person wrote them. MUST NOT spam commits: one commit per finished, working step, usually 1 to 5 per pull request, and a fix to your own unpushed commit is amended into it instead of added as a new one. Titles are short, plain sentences in the imperative, at most 60 characters, with no prefix (`feat:`, `fix(api):`, `chore:`), no tags in brackets, no emoji and no full stop at the end. A description is optional: only when the title isn't enough, one to three plain sentences on what changed and why, with no headings, no list of every file and no "This commit...". Pull request titles follow the same rule, but start with their activity and ` - `, like `A22 - Add the submit endpoint`; that prefix is the only one allowed. A squash merge turns the pull request's title and description into the commit on `main` (section 12), so `main`'s history shows the activity and what each pull request did. Good commit titles: `Add the submit endpoint`, `Fix the countdown after a tab switch`. Good pull request title: `A22 - Add the submit endpoint`. Bad: `feat(submissions): implement submission endpoint with retry key support`. |
| G20 | Every pull request that adds something other code or people can use, or makes the code differ from a doc, MUST record it in the author's role log (`docs/log/`) in the same pull request (section 11). Before using another module's functions, hooks or components, read that module's role log. |
| G21 | Code fails loudly. A `catch` handles the error or throws it again; MUST NOT catch an error only to make it go away. Code that can't do its job throws (in the API an `ApiError`, which the app shows as `errors.<CODE>`); it MUST NOT return an empty or made-up value that looks like a real result. A wait that could last forever (a message that may never come, a download that may stall) has a time limit from `LIMITS` and fails with an error when it runs out. The one exception is a stand-in (`glossary.md`): every stand-in in `main` is listed in the state at the end of section 12, with what it can't do and what replaces it. |

## 6. Repository layout

```text
CodeMark/
  AGENTS.md                instructions every AI agent reads before a task (section 10)
  apps/
    web/                   React app (Vite); src/modules/<module>/ for each area
    api/                   Cloudflare Worker (Hono); src/modules/<module>/ for each area:
                           schema.ts (Drizzle tables), service.ts (logic),
                           routes.ts (endpoints), index.ts (public functions)
    runner/                runner site on Cloudflare Pages: runner page, Web Worker, Pyodide files
  packages/
    contracts/             zod schemas and types; matches docs/types.md and docs/api.md
    core/                  pure shared code: stateOf, isOnTime, the comparison rule, grade(),
                           runsPoints(), AI answer checks, demo fixtures
  e2e/                     Playwright tests, including the Gate 1 script
  docs/                    these documents; docs/log/ has one role log per role (G20)
  .github/                 CI workflows and CODEOWNERS
```

Every workspace package is named `@codemark/<folder>` (for example `@codemark/contracts`, `@codemark/core`, `@codemark/api`). Internal packages export their TypeScript source directly, with no build step; Vite and Wrangler compile them.

| Area | API module | Web module | Owner |
| --- | --- | --- | --- |
| Jobs, notices, status endpoint | `platform` | `src/lib` (API client, status hook) | EloRSL |
| Users, sessions, membership, access | `accounts` | `accounts` | bjaksic84 (EloRSL until 2026-12-09) |
| Exams, versions, lifecycle, grades | `exams` | `exams` | butarca |
| Student exam page, editor, runner | (none) | `student`, `src/lib/runner`, `src/lib/editor`, plus `apps/runner` | timursic2 |
| Submissions, hidden-test check | `submissions` | `submissions` | bjaksic84; timursic2 and lukaazman write the hidden-test check, tzuntar the submit endpoints |
| AI grading | `grading` | `grading` | lukaazman |
| Score records, review, results | `review` | `review` | bjaksic84 |
| Shared UI components (shadcn/ui) | (none) | `src/components/ui/` | EloRSL; anyone adds a component with the shadcn CLI, EloRSL reviews |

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
| `pnpm mutate` | mutation testing: Stryker changes the code one small step at a time (a mutant) and checks that a test fails, for every mutant in the packages, the API (not its `schema.ts` tables, which CI's `db:generate` check covers) and the web app (its `.ts` files and `src/lib/`; Playwright tests the screens). It takes about 45 minutes and fails below the thresholds in `stryker.config.mjs` and `stryker.api.config.mjs`; the reports are in `coverage/mutation/`. It writes the mutants into the source and test files and puts them back at the end (also on Ctrl+C), so don't edit them while it runs; if it's killed, the originals are in `.cache/backup-*`. To try only your lines, run `pnpm exec stryker run --mutate <file>:<from>-<to>`, with `stryker.api.config.mjs` after `run` for an API file |
| `pnpm e2e` | runs Playwright: the Gate 1 script (`e2e/gate1.spec.ts`) and the runner site's tests (`e2e/runner.spec.ts`). It starts the API on :8787 with `APP_ENV=test` and a fresh local database with the demo seed in `apps/api/.wrangler/e2e` (`pnpm dev`'s database stays as it is), the app on :5173 and the runner site on :5174, so stop `pnpm dev` first. Install Chromium once with `pnpm --filter @codemark/e2e exec playwright install chromium` |
| `pnpm build` | builds the app, then the runner site, then does a dry run of the Worker deploy; CI and the deploy run it |
| `pnpm typecheck`, `pnpm lint`, `pnpm format:check` | the type, lint and formatting checks that CI runs |
| `pnpm format` | fixes formatting with Prettier |
| `pnpm check:i18n` | fails if `sl.json` and `en.json` have different keys |
| `npx --yes shadcn@4.23.0 add <component>` | adds a shadcn/ui component; run it inside `apps/web` (`pnpm dlx shadcn` fails in this workspace) |

## 8. Definition of done for every pull request

- [ ] It implements items from its role file. Its title starts with their activity (`A22 - `, `docs/scope.md`), and its description names the milestone (`M3`), the scope IDs (`S12`) and the rule IDs.
- [ ] Typecheck, lint, formatting, tests with their coverage thresholds, the migration check and the translation check pass.
- [ ] Every new text is in both `sl.json` and `en.json`.
- [ ] A changed `schema.ts` comes with its generated migration. Applied migrations are never edited. If `main` gains a migration after you generated yours, delete your migration (its `.sql`, its snapshot and its journal entry), rebase on `main` and run `pnpm db:generate` again; never renumber or merge migrations by hand.
- [ ] No contract changed unless Rok changed it first in `docs/types.md` or `docs/api.md`.
- [ ] The tests your task lists exist and pass (G15). A new or changed endpoint that reads an exam's rows also has a rows-read test (`expectRowsGrowth`, CAP-8).
- [ ] The Gate 1 script still passes.
- [ ] The Mutation workflow's `changed-lines` job passes: the tests catch at least 80% of the mutants on the code lines you added or changed. It skips a draft, and a pull request that changes only docs, comments or blank lines. A mutant that behaves exactly like the code (an equivalent mutant) gets a `// Stryker disable next-line <mutator>: <why it behaves the same>` comment above its line.
- [ ] Before you opened the pull request, you reviewed it as `docs/review.md` section 1 says and fixed what it found. The description's `Reviews:` line names the reviews and any finding you didn't fix, with why, and a comment holds the report. `pr-format` checks that the line is there.
- [ ] Commit titles, descriptions and the pull request title follow G19.
- [ ] Every addition others can use and every difference from the docs is in your role log (G20), or the pull request description says "Role log: nothing to add".
- [ ] Every approval `.github/CODEOWNERS` asks for is there (G18, section 12).

## 9. Every document and what it answers

| File | Answers |
| --- | --- |
| `docs/glossary.md` | what each term means |
| `docs/scope.md` | what Part 1 includes (S1 to S43, Core items marked), what it excludes, the milestones with their activities, and when Part 2 is planned |
| `docs/architecture.md` | the stack, decisions D1 to D28, limits, security rules, environments, the deployment, failure handling |
| `docs/data-model.md` | every table, column, constraint and owner |
| `docs/types.md` | every shared type: exam content, API bodies and responses, errors, jobs, notices, runner, AI |
| `docs/api.md` | all 33 endpoints: access, body, response, errors and rules |
| `docs/internal-interfaces.md` | the functions modules call on each other, job and notice rules, the runner protocol, the AI interface, the cron |
| `docs/flows.md` | the exam lifecycle and every main flow as numbered steps |
| `docs/adr/` | the six architecture decisions and the rules that follow from them |
| `docs/conventions.md` | how to read the docs, who decides, the team, global rules, layout, commands, definition of done, what is not in git, role logs, access, first-time setup, pull requests, merging and the current state |
| `docs/review.md` | how the author reviews a pull request before opening it, how the reviewer reviews it, what the author checks before merging, and the checklist |
| `docs/roles/` | each role's tasks, inputs, outputs, stand-ins, tests and definition of done (section 4) |
| `docs/gate1.md` | the Gate 1 script step by step, with expected results |
| `docs/demo-data.md` | the demo accounts, exams and submissions the seed creates |
| `docs/log/` | what each role's code adds to the other docs and where it differs from them (G20, section 11) |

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

Each role has one role log in `docs/log/`, named like its role file: `foundation.md`, `exams.md`, `student-page.md`, `submissions.md`, `grading.md`, `review.md`. It tells the other roles and their agents what the role's code adds to the docs and where the code differs from them. You edit only your own role log; it is the one file in `docs/` you MAY change. The one exception is `submissions.md`: bjaksic84, lukaazman, timursic2 and tzuntar all write the `submissions` module, so each of them adds the entries for their part there. An entry is approved together with the pull request that adds it. From time to time, Rok moves entries into the main docs and deletes them from the log.

**What needs an entry**

- **Added:** something another module, page or person can use or needs to know. For example: a function or type exported from a module's `index.ts`, a hook or component other pages may import, an environment variable, a command or script, a dev dependency (G16), a translation key other modules reuse, or a file or folder others must follow. Code used only inside your module needs no entry.
- **Changed:** your code does something different from a doc, or leaves a step of a task undone, because the doc can't be followed as written: it doesn't work, it's impossible, or two docs disagree. Preferring another way is not a reason; ask Rok instead.

**What an entry can't do**

An entry never replaces Rok's approval for what section 1 and G2 reserve to him: a contract, endpoint, field, table, column, error code, job type, notice kind or library. For those, stop and ask.

**Format**

Newest entry first in its section, one entry per item, at most five lines per entry. Each entry ends with the line `- Added: <date>, pull request #<number>.`, with the number of the pull request that adds it; `pr-format` checks every entry a pull request adds (section 12). The entries below only show the format; they are not real entries.

```markdown
## Added

### `exampleFormat(points: number, locale: string): string`
- Where: `apps/web/src/modules/example/format.ts`, exported from the module's `index.ts`.
- What: formats points with one decimal and the locale's decimal sign.
- Added: 2026-11-24, pull request #18.

## Changed

### `flows.md` section 2, step 3 (example)
- Docs: save at most once every 2 seconds while typing.
- Code: saves at most once every 5 seconds.
- Why: at 2 seconds, a full-size draft went over the D1 write limit in the limits test.
- Added: 2026-11-25, pull request #21.
```

## 12. Access, pull requests and the deployment

### Access

- The repository `EloRSL/CodeMark` is public: anyone can read the code, the pull requests and the Actions logs. Rok is its only admin. Teammates are collaborators with write access (D23): they push branches and open pull requests, but can't change settings, secrets or variables.
- The Cloudflare account has two administrators, Rok and tzuntar (D23). Only they run commands against the deployment (`--remote`), read the deployed Worker's logs (`pnpm exec wrangler tail codemark` in `apps/api`, or the Cloudflare dashboard), and set the Worker's Cloudflare secrets. Only Rok changes the GitHub variables and the deploy credentials. Everyone else works locally and asks one of them.

### First-time setup

1. Install Node 22 or newer (CI uses 26) and pnpm 10.34.9 with `npm install -g pnpm@10.34.9`. The root `package.json` pins this pnpm version.
2. Accept the GitHub invitation (from the email, or at `https://github.com/EloRSL/CodeMark/invitations`), then clone with `git clone https://github.com/EloRSL/CodeMark.git`.
3. `AGENTS.md` comes with the clone; any AI agent you use MUST read it before it starts a task. If your agent doesn't read it on its own, like Claude Code (it reads `CLAUDE.md`) or Gemini CLI (`GEMINI.md`), add the line `@AGENTS.md` to that file in the root of your clone, or create the file with only that line. The line loads `AGENTS.md` into every session, and your own instructions in the file stay as they are. Both files are in `.gitignore` (section 10). Also install, once, the plugins the reviews in `docs/review.md` use. In Claude Code: `/plugin marketplace add DietrichGebert/ponytail`, then `/plugin install ponytail@ponytail`; `/plugin install pr-review-toolkit@claude-plugins-official`; `/plugin marketplace add trailofbits/skills`, then `/plugin install differential-review@trailofbits`. For another agent, as each plugin's install guide says (ponytail's is its [`INSTALL.md`](https://github.com/DietrichGebert/ponytail/blob/main/INSTALL.md)).
4. Run `pnpm install`, `pnpm db:reset` and `pnpm dev`, then open `http://localhost:5173`. The sign-in page has a button for each demo account.
5. You need no `wrangler login` and no Cloudflare account: local work uses a local database and the AI fake. `apps/api/.dev.vars` is needed only to try Google or GitHub sign-in locally: it holds the four OAuth secrets (`architecture.md` section 5) of your own Google and GitHub OAuth apps, whose callback is `http://localhost:5173/api/auth/{provider}/callback`. Without it, `pnpm dev` warns, the Google and GitHub buttons answer 500, and demo sign-in still works.
6. Run `pnpm db:reset` again after you pull a new migration (`apps/api/drizzle/`) or a change to the seed (`apps/api/seed/`).

### Branches and pull requests

1. Start every feature from an up-to-date `main` (`git switch main`, then `git pull`) on a new branch named after its activity and the feature: the activity, a hyphen and a few lowercase words joined by hyphens (D19), for example `A22-runner-timeouts`. Git doesn't allow spaces in branch names. One branch and one pull request per feature (one task, or a few small tasks of your role file), never one branch for a whole activity: an activity spans several people and weeks, and its branch could only be reviewed at the end. The activity of a task is in `docs/scope.md`. A fix uses the activity of the feature it fixes; work that belongs to no feature, such as docs, CI or tooling, uses A0.
2. Push the branch and open a pull request into `main`. Its title is the activity, ` - ` and a G19 title, for example `A22 - Add runner timeouts`, at most 60 characters in all. Its description starts with the milestone and the scope and rule IDs, like `M3: S12, S13, SEC-1`, then one to three plain sentences on what the feature adds or changes, with `Closes #N.` when it fixes an issue (GitHub then closes the issue at the merge), and ends with the reviews line and the role log line (section 8). A new pull request starts with this layout from `.github/pull_request_template.md`; replace the `?` and every part in square brackets with your own, because the description becomes the commit description on `main` as it is.
3. CI (`.github/workflows/ci.yml`) runs on every pull request and on every push to it, in two jobs side by side. Job `static-and-unit` runs `pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm check:i18n`, a check that `pnpm db:generate` creates no new migration (so every `schema.ts` change comes with its migration) and `pnpm test --coverage`. Job `e2e` runs `pnpm install --frozen-lockfile`, `pnpm build`, then Chromium for Playwright and `pnpm e2e`. Job `check` passes only when both passed. After a failed check the others still run, so one run shows every failure; a failed `pnpm e2e` keeps its traces and a failed `pnpm test --coverage` its coverage report, both downloadable from the run's summary page for seven days. A newer push cancels the run still going for the older one, and each job stops after 15 minutes. It takes about a minute and a half. A second workflow, `.github/workflows/pr-format.yml` (job `pr-format`), checks the branch name (step 1), the title and description (step 2 and G19), and that each role log entry the pull request adds ends with its number (section 11), when a pull request is opened, edited or pushed to, and names every problem it finds; edit the title or description and it runs again. Dependabot's pull requests skip it. A third workflow, `.github/workflows/mutation.yml`, runs Stryker on the code lines a pull request adds or changes (job `changed-lines`, section 8; its job `plan` skips the run when no code line changed), and every night and from the Actions tab on everything in `main` (job `everything`, about an hour, with the reports kept for 30 days). A fourth workflow, `.github/workflows/merge-check.yml`, sets the `merge-check` status after every push, comment and review (step 5). A pull request can't be merged until `check`, `pr-format` and `merge-check` pass. Once a month Dependabot opens a pull request when an action the workflows use has a new version; Rok merges it.
4. GitHub asks the people `.github/CODEOWNERS` names for a review, and a pull request can't be merged until a name on each matching line approves it. Partners review each other: bjaksic84 and butarca, and timursic2 and lukaazman. Each module belongs to the pair of its owner, so a change in the other pair's module is approved by that pair (G18). Lines without a name (shared code, texts, tests, role logs) need any teammate's approval; ask your partner. tzuntar is the backup and is asked only when needed: when nobody on a line can review within a working day, ask Rok, who adds tzuntar as a reviewer and merges the pull request once tzuntar approves (step 5). Rok approves CI, root config, dependencies, `docs/`, `packages/contracts`, `AGENTS.md`, migrations, `schema.ts`, new modules, the Playwright config and the endpoint registry (`apps/api/src/http/registry.ts`), and a pull request that changes the server code of more than one module asks him too. How the author and the reviewer review is in `docs/review.md`. Never dismiss someone else's review. If the author and the reviewer don't agree within a day, Rok decides.
5. The author merges, after their agent has checked the whole pull request as `docs/review.md` section 3 says and commented `Checked before merging:`. `merge-check` passes only while that comment is the last thing anyone wrote; an approval without text and a new push don't count. Rok can merge without the approvals and `merge-check`, never without `check`, but only on his own pull requests once every pair whose files they change has approved, on one that tzuntar approved as the backup (step 4), on Dependabot's, and in an emergency.

Two rulesets protect `main`. `approvals` requires steps 4 and 5, and Rok can skip it. `main` applies to everyone: nobody can push to it directly, force-push it or delete it. The only way in is a pull request merged with a squash. The pull request must also be up to date with `main`: when `main` has moved since the branch was made, press Update branch on the pull request, and CI runs again on the combined code before it can be merged. The squash makes the pull request one commit on `main`, with the pull request's title and description (GitHub adds ` (#<number>)` to the title); the separate commits on your branch don't reach `main`. So `main` has exactly one commit per pull request. Several features of one activity each get their own pull request and their own commit, like `A22 - Add runner timeouts (#21)` and `A22 - Add the settings page (#24)`; the title and the number tell them apart. A fix to a feature that is already on `main` is a new small pull request with the same activity, like `A22 - Fix the timeout after a page reload (#30)`, so the history shows the fix on its own. After the merge, GitHub deletes the branch. Don't push to it again, because that re-creates it; start the next task on a new branch from `main`.

### What a merge does

Every merge to `main` deploys (`.github/workflows/deploy.yml`, `architecture.md` section 5). About a minute later the change is live at `https://codemark.elorsl.workers.dev`, which is also the demo (D24). One deploy runs at a time; the deploy of a second merge waits until the first one finishes. A failed deploy shows red in the Actions tab and names the step that failed. When a step before the Worker's deploy fails, the version before it stays live; when a later one fails (the runner site's deploy or the check of the deployment), the new version is already live and Rok fixes it with a new pull request.

### State on 2026-12-09

- Merged and deployed:
  - EloRSL: every M1 task of `roles/foundation.md` (pull requests #1 and #2, then `exams.status`, `listStudentMembers`, `getUserNames` and the limits test), `LIMITS.runnerReadyMs` (pull request #22), the shared comparison cases in the web and API tests (pull request #24, ADR4-4), G21 (pull request #27), Workers Logs, logged job failures and the app's error and not-found pages (pull request #28), the exam page split into `ExamSettingsSection`, `ExamVersionsSection` and `TaskEditor` (pull request #34), and the CI and deploy checks in section 12. Since then: the review checks (pull request #60: the Mutation workflow, `expectRowsGrowth` for rows read, and the role log check), task 11, the Gate 1 script in CI, with `exams.join` (pull request #58; `expectNoHiddenData` in it with pull request #69), task 12, Google and GitHub sign-in (pull request #59), which keeps the name from the first sign-in (pull request #68), the pre-PR reviews (pull request #70), and requests that fail while offline instead of waiting (pull request #72).
  - timursic2: every M1 task of `roles/student-page.md`. Pull request #17: `compare.ts` and the shared cases. Pull request #19: `createIframeRunner`, `createFakeRunner`, `useRunner` and `CodeEditor`. Pull request #20: the runner site with Pyodide 314.0.8 and its Playwright tests; a fresh interpreter starts in about 1.8 s. Pull request #38: runner failures are loud and traceable, and a Web Worker that crashes fails only its input (issue #29). Pull request #50: the two runner time limits, with `RunnerNoReplyError`. Pull request #71: the exam page (task 6), with the countdown from `useCountdown`. Pull request #83: the submit flow with its receipt (task 10).
  - butarca: the exam builder (pull request #5: endpoints #11 to #19, `stateOf`, `isOnTime`, `grade()`, `buildStudentView`, `closeDueExams`, `releaseQuery`, the professor's exam list and the editor). Pull request #25: the grades CSV computes each student's points and puts `'` in front of a value that starts like a formula, and two publishes or new versions at once answer `409 CONFLICT`. Pull request #41 (issue #32): closing an exam and its `exam_closed` notice in one batch through `platform.notifyOnceQuery`, Markdown links that open in a new tab, and a missing or broken exam version fails loudly. Pull request #57: the complete exam editor (task 7).
  - lukaazman: the M1 grading work. Pull request #8: `runsPoints`, `buildCheckSummary`, `numberLines`, `checkGradingAnswer`, and the AI fake behind `createAiProvider`. Pull request #10: the `errorType` ending rule, a stand-in `gradeSubmissionJob`, and the 30 quality-test samples with rater A's scores. Pull request #12: rater B's scores and the agreed reference scores. Pull request #33: the stand-in returns `wait`. Pull request #45: the `ai_requests` table and the real `gradeSubmissionJob` with the AI fake, which writes through `review.suggest`. Pull request #46: `recheck.submit`. Pull request #61: `gradeSubmissionJob` reads through `getSubmission`, `getCheckResult` and `isCounted`. Pull request #67: the tests the nightly mutation run found missing in grading (issue #64), `recheck.submit` counts through `getCountedSubmissions` (issue #54), and its SEC-1 test uses `expectNoHiddenData`.
  - bjaksic84: the score records (pull request #7: the `score_records` and `score_history` tables and `review.suggest`). Pull request #44 (issue #31): `shortcut:` comments on the review stand-ins. Pull request #48: the `submissions` module's index functions, the `409 CONFLICT` for a retry key reused on another task, and a submit that reads the version's `student_view`, not its snapshot (CAP-5). Pull request #74: tests for the retry key's exam check and the error messages. Pull request #49: the six review endpoints (task 4), with `getConfirmedScores` and `scoreRecordExamId`.
  - tzuntar: `submissions.create` with the `submissions` and `hidden_results` tables, with the 50-per-task limit checked inside the insert (pull request #36). With it, every role's M1 is in `main`, and M2 is open for everyone. Pull request #47: `expectNoHiddenData` and `submissions.mine`.
- On the deployment, these work: demo sign-in, Google and GitHub sign-in, `me.get`, `me.update` (with the language switch), `auth.logout`, `exams.join`, `exams.status`, the nine exam endpoints, `submissions.create`, `submissions.mine`, `recheck.submit` and the six review endpoints. The other 7 endpoints answer `501 NOT_IMPLEMENTED` until their owners build them: `exams.classList`, `members.update`, `submissions.list`, `submissions.lateDecision`, `recheck.next`, `grading.trial` and `grading.aiStatus`. The test endpoints answer `404`, as they must outside `APP_ENV=test`. The runner site at `https://codemark-runner.pages.dev` runs Python when the app frames it; no page uses it yet. `PROFESSOR_EMAILS` is unset (`architecture.md` section 5).
- The deployment's database has migrations `0000` to `0004` (`0001` adds the exam tables, `0002` the score tables, `0003` the submission tables, `0004` the `ai_requests` table). It holds the four demo accounts and no exams. The full demo seed is foundation task 15 (M3).
- Every teammate has accepted the GitHub invitation and has write access. Rok and tzuntar are the Cloudflare administrators.
- Since 2026-11-29, bjaksic84 owns the `submissions` module, timursic2 writes `recheck.next` and `HiddenTestCheck`, and lukaazman writes `recheck.submit`. tzuntar keeps #20, #21, `expectNoHiddenData`, the ADR-004 isolation test and the runs that need a Cloudflare login: the `recheck.submit` measurement and the quality test.
- Since 2026-12-09, Rok does no development tasks. Rok plans, writes the docs, reviews big features (section 12, step 4), and starts the frontend with lukaazman and butarca (its tasks come in a later docs update). bjaksic84 owns the `accounts` module and builds foundation tasks 13, 17 and the tests of 14 as `review.md` tasks 9, 14 and 10. timursic2 owns `packages/core/src/demo/` and `apps/api/seed/` and builds the full demo seed (foundation task 15) as `student-page.md` task 13.
- The cron closes due exams with butarca's `closeDueExams`, then runs one `grade.submission` job per run (`LIMITS.jobsPerCronRun`, lowered from 2 by the limits test) with lukaazman's `gradeSubmissionJob`.
- Stand-ins in `main` (G21), with what each can't do and what replaces it:
  - `createAiProvider` (`apps/api/src/modules/grading/provider.ts`) has only the AI fake. Any other `AI_PROVIDER`, `workers-ai` included, throws until the Workers AI provider (grading task 6, M3).
- The exam editor is complete (pull request #57), but it shows the schema's English messages in the Slovenian UI (issue #62).
- Issues #63, #65 and #66 list the tests the nightly mutation run found missing in butarca's, timursic2's and bjaksic84's code.
- Next for timursic2, M3 (by 2026-12-15): pull request #76 (task 7, `recheck.next`, from M2), #78 (issue #65), #81 (task 8, `HiddenTestCheck`, which reruns a submission one input per request after a `RunnerNoReplyError`) and #82 (task 9, Run public tests), then tasks 11 to 13 (13 is the full demo seed, from EloRSL).
- Next for lukaazman, M3 (by 2026-12-15): pull requests #84 (task 6, the Workers AI provider), #85 (task 8, the quality-test script) and #86 (task 9, `grading.aiStatus`), then task 7, the budget wait. In the limits test, a stand-in job with 10 D1 queries took about 24 ms of CPU against the 10 ms limit (`architecture.md` section 4); the real `gradeSubmissionJob` still needs measuring on the deployment.
- Next for bjaksic84, M3 (by 2026-12-15): pull requests #75 (part of issue #66), #79 (tasks 5 and 6, the review screen and the Release button) and #80 (task 7, the results page), then task 8 (rater B's scores), tasks 9 and 10 from EloRSL (`members.update` with the student home page and the members page; the access tests for every endpoint), and the rest of issue #66.
- Next for tzuntar, M3 (by 2026-12-15): measure `recheck.submit` on the deployment, the ADR-004 isolation test, and the quality-test runs against Workers AI.
- Next for butarca, M3 (by 2026-12-15): pull request #77 (issue #62), issue #63, then task 8, the settings page.
- Next for EloRSL, M3 (by 2026-12-15): reviewing the open pull requests; task 14, the review of the access rules and SEC-1 tests once bjaksic84's access tests are in; task 16, the plan for Part 2; and starting the frontend with lukaazman and butarca.
