# CodeMark

CodeMark is a web platform for programming exams in Python. The professor builds the exam: each task's instructions, its rubric, and its public and hidden tests. Students write their code in a browser editor, run the public tests and submit. After the exam closes, the hidden tests run, an AI suggests points for each rubric criterion, and the professor checks and confirms every score before the results and grades are released.

**Live demo:** https://codemark.elorsl.workers.dev runs the current `main`. Sign in with one of the demo accounts on the sign-in page.

> [!NOTE]
> This is Part 1 of the project.
>
> - **For demo and test users only.** Don't use it for a real exam or with real students' data.
> - **Hidden tests run in the professor's browser** until Part 2 adds a server sandbox. Student code never runs on our server.
> - **It assumes a supervised exam**, in a room with someone watching, as for an exam on paper.

## How an exam works

1. The professor creates an exam and writes its tasks: instructions and tips in Markdown, rubric criteria with points, public and hidden tests, and a time limit per test. Then they publish it.
2. Students join with the exam's join code. While the exam is open, they write Python in the browser editor, run the public tests in their own browser and submit. Each submission gets a receipt with its SHA-256.
3. When the exam closes, the professor opens the review screen. The hidden tests run in the professor's browser, and the server compares the outputs with the expected ones.
4. For each submission, the AI suggests points and a reason for each rubric criterion. It never sees names, test inputs or expected outputs.
5. The professor confirms or changes every score, then releases the results. Students see their points, the reasons and their grade, and the professor exports the grades as CSV.

## How it's built

```mermaid
flowchart TB
    pages["Runner site<br/>Cloudflare Pages"] -. "serves the runner" .-> browser
    subgraph browser["Browser"]
        direction LR
        app["React app"] -- "postMessage" --> runner["Runner iframe<br/>Pyodide, no network"]
    end
    browser -- "/api/*" --> worker["Cloudflare Worker<br/>Hono API and cron"]
    worker --> d1[("Cloudflare D1")]
    worker --> ai["Workers AI"]
    worker --> oauth["Google and GitHub sign-in"]
```

| Area                  | What we use                                                      |
| --------------------- | ---------------------------------------------------------------- |
| Language              | TypeScript in strict mode, in a pnpm monorepo                    |
| API                   | Hono on one Cloudflare Worker, on the free plan                  |
| Database              | Cloudflare D1 (SQLite) with Drizzle                              |
| App                   | React, Vite, React Router, TanStack Query, Tailwind, shadcn/ui   |
| Code editor           | CodeMirror 6                                                     |
| Python in the browser | Pyodide, one pinned version served from our own runner site      |
| Shared types          | zod schemas in `packages/contracts`, used by the API and the app |
| Translations          | i18next, in Slovenian and English                                |
| Tests                 | Vitest (also in the Workers runtime) and Playwright              |

The main decisions:

- **Student code runs only in a sandbox in the browser.** The runner is a hidden iframe on a separate site. Its Content Security Policy blocks every network connection, and every run starts a fresh Python interpreter, so one program can't see or change the next.
- **Hidden tests stay hidden.** No response to a student contains a hidden test's input or expected output, and expected outputs never go to the runner or the AI.
- **The AI only suggests.** The professor confirms every score, and grades are calculated from the confirmed scores, never stored.
- **One app, one database, one module per area.** Each module owns its tables, and every shape that crosses a module or the network comes from `packages/contracts`.

The full design is in [`docs/architecture.md`](docs/architecture.md) and the six [architecture decision records](docs/adr/README.md).

## Roadmap

Part 1, the basic platform, was built up to M3 by everyone together. Since 16 December the team works as two teams: the frontend team gives every screen one design, and the backend team finishes the server side of Part 1 and builds Part 2, which adds a server sandbox for the hidden tests, AI drafts of rubrics and tests, and more reliable grading. Everything is handed in at M6. Each bar below is an activity of the project plan. A0, project management, runs the whole time: the risk register, a progress report at every milestone, and the final report. The team takes a break from 24 to 27 December and from 31 December to 1 January.

```mermaid
%%{init: {"gantt": {"useWidth": 800}}}%%
gantt
    title CodeMark roadmap
    dateFormat YYYY-MM-DD
    axisFormat %d %b
    inclusiveEndDates

    section Management
    A0 Project management                   :a0, 2026-11-03, 2027-01-05

    section Part 1
    A11 Requirements and scope              :a11, 2026-11-03, 2026-11-10
    A12 Architecture and interfaces         :a12, 2026-11-11, 2026-11-19
    A13 Project setup and foundations       :a13, 2026-11-20, 2026-11-27
    M1 Start                                :milestone, m1, 2026-11-29, 0d
    A21 Connected system with stand-ins     :a21, 2026-11-30, 2026-12-04
    M2 Connected                            :milestone, m2, 2026-12-06, 0d
    A22 Exam setup and taking the exam      :a22, 2026-12-07, 2026-12-15
    A23 Grading, review and results         :a23, 2026-12-07, 2026-12-15
    M3 Core                                 :milestone, m3, 2026-12-15, 0d
    A24 Finishing Part 1                    :a24, 2026-12-16, 2026-12-30
    M4 Server side of Part 1                :milestone, m4, 2026-12-18, 0d
    A25 Gate 1                              :a25, 2026-12-21, 2026-12-23
    M5 Gate 1                               :milestone, m5, 2026-12-23, 0d

    section Part 2
    A31 Server sandbox                      :a31, 2026-12-16, 2027-01-03
    A32 AI help with exam setup             :a32, 2026-12-16, 2027-01-03
    A33 More reliable grading               :a33, 2026-12-16, 2027-01-03
    A34 Gate 2 and hand-in                  :a34, 2027-01-04, 2027-01-05
    M6 Gate 2 and hand-in                   :milestone, m6, 2027-01-05, 0d

    section Break
    Team break                              :brk1, 2026-12-24, 2026-12-27
    New Year                                :brk2, 2026-12-31, 2027-01-01
```

| Milestone                | Due        | Done when                                                                                                                                                                                                                                                                                    |
| ------------------------ | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M1 Start                 | 2026-11-29 | The repository, demo sign-in and the deployment work. The limits test on the deployed free Worker has passed. `stateOf` and the AI fake exist.                                                                                                                                               |
| M2 Connected             | 2026-12-06 | The [Gate 1 script](docs/gate1.md) runs end to end as an automated test, with stand-ins where a part isn't built yet.                                                                                                                                                                        |
| M3 Core                  | 2026-12-15 | Every Core item works with the real parts, and the Gate 1 script passes with the AI fake.                                                                                                                                                                                                    |
| M4 Server side of Part 1 | 2026-12-18 | The server side of every Part 1 item is done, and the new design is finished.                                                                                                                                                                                                                |
| M5 Gate 1                | 2026-12-23 | The Gate 1 script runs on the deployed platform with the real AI.                                                                                                                                                                                                                            |
| M6 Gate 2 and hand-in    | 2027-01-05 | Every screen is in the new design, and Part 2 works, is frozen and handed in: the server sandbox gives the same results as the browser runner on the shared cases and runs the hidden-test check, the AI drafts rubrics and tests, and repeated grading warns when its suggestions disagree. |

From M4 on, the two teams work side by side, and fixes that a gate needs always come first. The tasks of each milestone, by person, are below; [`docs/scope.md`](docs/scope.md) has one table of who finishes what by when, what we hand in and what can go wrong, and each role file in [`docs/roles/`](docs/roles/) the details and the order.

<details>
<summary><b>M1 Start</b>, by 2026-11-29: A11, A12, A13</summary>

| Who       | Tasks                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| EloRSL    | The monorepo with TypeScript, linting and formatting; CI on every pull request; the shared contracts and the endpoint registry; the database with migrations; request handling, errors and a test clock; sessions and demo sign-in; Slovenian and English with a language switch, the app shell and the sign-in page; jobs, notices, the cron and the exam status endpoint; the deploy workflow; the limits test on the deployed Worker |
| butarca   | The exam states (`lifecycle.ts`); the exam tables and the endpoints to create, list, get, save and publish an exam, with the view a student may see; the exam functions other modules use                                                                                                                                                                                                                                               |
| timursic2 | The runner site with a pinned Pyodide and a strict Content Security Policy, and Playwright tests that student code has no network and leaves nothing for the next run; the interpreter's start-up time; the output comparison and its shared cases; the runner client and the code editor                                                                                                                                               |
| tzuntar   | The submission tables; submitting code (`submissions.create`); the shared comparison cases                                                                                                                                                                                                                                                                                                                                              |
| lukaazman | The AI fake; reading and checking the AI's answer (`grading.ts`); the first quality-test samples with reference scores                                                                                                                                                                                                                                                                                                                  |
| bjaksic84 | The score tables, and `suggest`, which stores a suggestion in one batch                                                                                                                                                                                                                                                                                                                                                                 |

</details>

<details>
<summary><b>M2 Connected</b>, by 2026-12-06: A21</summary>

| Who       | Tasks                                                                                                                                                                                                                                 |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| EloRSL    | The Gate 1 script as an automated test (`e2e/gate1.spec.ts`), run in CI from then on; sign-in with Google and GitHub                                                                                                                  |
| butarca   | Calculating grades (`grade()`); the exam settings and their rules, new versions, closing exams at their deadline and the release step; a first editor page                                                                            |
| timursic2 | The exam page: tasks, editor, Submit button and countdown; `recheck.next`, which gives the professor's browser the hidden-test inputs                                                                                                 |
| tzuntar   | `expectNoHiddenData`, the shared test helper that fails when a response contains hidden test data; `submissions.mine`; the hidden-data tests for opening an exam, submitting and listing one's own submissions                        |
| lukaazman | The grading job with the AI fake; `recheck.submit`, which compares the outputs and stores the results and the grading jobs in one batch                                                                                               |
| bjaksic84 | The submission functions other modules use (which submission counts, and its check results), and the answer to a retry key reused on another task; every write rule of `suggest`; the review endpoints, from the queue to the release |

</details>

<details>
<summary><b>M3 Core</b>, by 2026-12-15: A22, A23</summary>

| Who       | Tasks                                                                                                                                                                                                                                                                   |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| EloRSL    | Reviewing big features; a review of the access rules and hidden-data tests of all 33 endpoints; planning Part 2; starting the frontend with lukaazman and butarca                                                                                                       |
| butarca   | The complete exam editor: up to 10 tasks, Markdown with a preview, rubric criteria, public and hidden tests, time limits; the settings page, "Close now" and the Publish button                                                                                         |
| timursic2 | The hidden-test check in the professor's browser (`HiddenTestCheck`); running the public tests; the submit flow with its receipt; the warnings for unsubmitted changes and late submits; the view before the exam opens, and the task-change banner; the full demo data |
| tzuntar   | A test that one program can't change the next one's result                                                                                                                                                                                                              |
| lukaazman | The Workers AI provider and the prompt; waiting when the daily AI budget is used up; the quality-test script and its report; the AI status panel                                                                                                                        |
| bjaksic84 | The review screen; the Release button; the students' results page; the quality-test scores as the second rater; joining an exam with its join code, and the members page; access tests for every endpoint                                                               |

</details>

<details>
<summary><b>M4 Server side of Part 1</b>, by 2026-12-18: A24</summary>

| Who       | Tasks                                                                                                                                                                                                                                |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| lukaazman | The finished design of every screen, with help from tzuntar                                                                                                                                                                          |
| butarca   | The open bugs of the exam pages; reviewing, fixing and merging the screens from here on                                                                                                                                              |
| timursic2 | Starting the AI quality test against Workers AI; measuring the heaviest requests on the deployed Worker; trial grading (`grading.trial`)                                                                                             |
| bjaksic84 | Accepting and rejecting late work (`submissions.lateDecision`); uploading a class list (`exams.classList`); the Gate 1 script against the deployment; a test that an accepted late submission is graded before and after the release |
| EloRSL    | Approving the design and the contracts of Part 2                                                                                                                                                                                     |

</details>

<details>
<summary><b>M5 Gate 1</b>, by 2026-12-23: A24, A25, A31, A32, A33</summary>

| Who                     | Tasks                                                                                                                                                          |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| lukaazman, then butarca | The shared parts and the screens of the Core items in the new design                                                                                           |
| timursic2               | The AI quality test's report and the switch to Workers AI; the demo data on the deployment; the sandbox program, with the same results as the browser runner   |
| bjaksic84               | The AI drafts of a rubric and tests; repeated grading with its warning                                                                                         |
| EloRSL                  | Run the Gate 1 script on the deployment with Workers AI, record the run for the course professor, and check that the usage stays within Cloudflare's free plan |
| Everyone                | The fixes that Gate 1 needs, before anything else                                                                                                              |

</details>

<details>
<summary><b>M6 Gate 2 and hand-in</b>, by 2027-01-05: A24, A31, A32, A33, A34</summary>

| Who                     | Tasks                                                                                                                                                                                                                                                               |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| lukaazman, then butarca | By 30 December, the Part 1 screens that don't exist yet: the live submissions list with decisions on late work, saving code in the browser, the `.txt` upload, the history of a score, the class list, trial grading and practice exams. Then the screens of Part 2 |
| timursic2               | The sandbox runs the hidden-test check, by 30 December; then later deadlines for one student and re-check requests                                                                                                                                                  |
| bjaksic84               | The smaller Part 2 features, by 30 December                                                                                                                                                                                                                         |
| EloRSL                  | Gate 2 on 4 January, the user guide and the final report                                                                                                                                                                                                            |
| Everyone                | The team test on 2 January, after 3 January only fixes, then the presentation and demo                                                                                                                                                                              |

</details>

## Team

| GitHub                                     | Team       | Area                                                                                        | Role file                                   |
| ------------------------------------------ | ---------- | ------------------------------------------------------------------------------------------- | ------------------------------------------- |
| [lukaazman](https://github.com/lukaazman)  | Frontend   | The design and the code of every screen                                                     | [`frontend.md`](docs/roles/frontend.md)     |
| [butarca](https://github.com/butarca)      | Frontend   | Reviewing, fixing and merging the screens; their bugs                                       | [`frontend.md`](docs/roles/frontend.md)     |
| [timursic2](https://github.com/timursic2)  | Backend    | Submissions, jobs, the code runner, the server sandbox, the deployment, the AI quality test | [`backend.md`](docs/roles/backend.md)       |
| [bjaksic84](https://github.com/bjaksic84)  | Backend    | Accounts, exams, AI grading and drafts, review and results                                  | [`backend.md`](docs/roles/backend.md)       |
| [EloRSL](https://github.com/EloRSL) (lead) |            | Planning, the docs, approving contracts, the gates                                          | [`foundation.md`](docs/roles/foundation.md) |
| [tzuntar](https://github.com/tzuntar)      | Helps both | UI design with lukaazman, reviews when a team needs them                                    | [`frontend.md`](docs/roles/frontend.md)     |

## Getting started

You need Node 22 or newer (CI uses 26) and pnpm 10.34.9 (`npm install -g pnpm@10.34.9`).

```sh
pnpm install
pnpm db:reset
pnpm dev
```

- The local values (`APP_ENV`, `APP_ORIGIN`, `DEMO_MODE`, `AI_PROVIDER=fake` and the rest) are in `[vars]` in `apps/api/wrangler.toml`. `apps/api/.dev.vars` is needed only to try Google or GitHub sign-in locally: it holds `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` from your own OAuth apps, whose callback is `http://localhost:5173/api/auth/{provider}/callback`. Without it, `pnpm dev` warns and the Google and GitHub buttons answer 500; demo sign-in needs none.
- `pnpm db:reset` creates the local database with the demo data. Stop `pnpm dev` before you run it again.
- `pnpm dev` starts the app at http://localhost:5173 (it forwards `/api` to the API), the API at http://localhost:8787 and the runner site at http://localhost:5174.
- Open http://localhost:5173 and pick a demo account under "Demo accounts": Demo Professor, or the students Ana Novak, Bor Kranjc and Cvetka Zupan ([`docs/demo-data.md`](docs/demo-data.md)).

The everyday commands (tests, lint, formatting, migrations) are in [`docs/conventions.md`](docs/conventions.md) section 7.

## Contributing

1. Read [`docs/conventions.md`](docs/conventions.md), then your role file in [`docs/roles/`](docs/roles/) and the [glossary](docs/glossary.md). If you work with an AI agent, it reads [`AGENTS.md`](AGENTS.md) before every task.
2. Start each task on a new branch from `main`, named after its activity, like `A22-runner-timeouts`.
3. Open a pull request titled like `A22 - Add runner timeouts`, and fill in its template. [`docs/review.md`](docs/review.md) says who reviews, fixes and merges it. CI must pass, and every merge to `main` deploys.

Section 12 of `docs/conventions.md` has the details.

## Documentation

| File                                                    | Answers                                                                  |
| ------------------------------------------------------- | ------------------------------------------------------------------------ |
| [`scope.md`](docs/scope.md)                             | what both parts include and exclude, the milestones and the activities   |
| [`architecture.md`](docs/architecture.md)               | the stack, the decisions, the limits, the security rules, the deployment |
| [`adr/`](docs/adr/README.md)                            | the six architecture decisions                                           |
| [`data-model.md`](docs/data-model.md)                   | every table and column                                                   |
| [`types.md`](docs/types.md) and [`api.md`](docs/api.md) | every shared type, and all 33 endpoints                                  |
| [`internal-interfaces.md`](docs/internal-interfaces.md) | the functions modules call on each other, and the runner protocol        |
| [`flows.md`](docs/flows.md)                             | the exam lifecycle and every main flow, step by step                     |
| [`gate1.md`](docs/gate1.md)                             | the Gate 1 script with its expected results                              |
| [`demo-data.md`](docs/demo-data.md)                     | the demo accounts, exams and submissions                                 |
| [`review.md`](docs/review.md)                           | who reviews, fixes and merges a pull request, and the checklist          |
| [`glossary.md`](docs/glossary.md)                       | what each term means                                                     |
| [`conventions.md`](docs/conventions.md)                 | the team, the rules, the commands, pull requests and the deployment      |

## License

MIT, see [`LICENSE`](LICENSE).
