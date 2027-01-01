# CodeMark

CodeMark is a web platform for programming exams in Python, SQL and JavaScript. Students write and submit their code in the browser. After the exam closes, hidden tests run on it, an AI suggests points for each criterion of the rubric, and the professor confirms or changes every score before the grades are released.

**Live demo:** https://codemark.elorsl.workers.dev runs the current `main`. Sign in with one of the demo accounts on the sign-in page.

> [!NOTE]
> This is a student project.
>
> - **For demo and test users only.** Don't use it for a real exam or with real students' data.
> - **It assumes a supervised exam**, in a room with someone watching, as for an exam on paper.

## How an exam works

1. The professor creates an exam and writes its tasks: the language, instructions and tips in Markdown, rubric criteria with points, public and hidden tests, and a time limit per test. The AI can draft the rubric and the tests. Then the professor publishes the exam.
2. Students join with the exam's join code. While the exam is open, they write their code in the browser editor, run the public tests in their own browser and submit. Each submission gets a receipt with its SHA-256.
3. When the exam closes, the hidden tests run in a sandbox on the team's own server, and the API compares the outputs with the expected ones. If the sandbox doesn't answer, the professor's browser runs them when the professor opens the review screen.
4. The AI suggests points and a reason for each rubric criterion. It grades each submission three times, and the review screen warns when those gradings disagree. It never sees names, test inputs or expected outputs.
5. The professor confirms or changes every score, then releases the results. Students see their points, the reasons and their grade, and the professor exports the grades as CSV.

## How it's built

```mermaid
flowchart TB
    pages["Runner site<br/>Cloudflare Pages"] -. "serves the runner" .-> browser
    subgraph browser["Browser"]
        direction LR
        app["React app"] -- "postMessage" --> runner["Runner iframe<br/>public tests, no network"]
    end
    browser -- "/api/*" --> worker["Cloudflare Worker<br/>Hono API and cron"]
    sandbox["Sandbox on the team's server<br/>hidden tests in Podman containers"] -- "asks for work, sends outputs" --> worker
    worker --> d1[("Cloudflare D1")]
    worker --> ai["Workers AI"]
    worker --> oauth["Google and GitHub sign-in"]
```

| Area                | What we use                                                      |
| ------------------- | ---------------------------------------------------------------- |
| Language            | TypeScript in strict mode, in a pnpm monorepo                    |
| API                 | Hono on one Cloudflare Worker, on the free plan                  |
| Database            | Cloudflare D1 (SQLite) with Drizzle                              |
| App                 | React, Vite, React Router, TanStack Query, Tailwind, shadcn/ui   |
| Code editor         | CodeMirror 6                                                     |
| Code in the browser | Pyodide for Python and SQL, the browser itself for JavaScript    |
| Server sandbox      | Node.js and rootless Podman: a new container for every test      |
| Shared types        | zod schemas in `packages/contracts`, used by the API and the app |
| Translations        | i18next, in Slovenian and English                                |
| Tests               | Vitest (also in the Workers runtime) and Playwright              |

The main decisions:

- **Student code never runs on the Cloudflare Worker or in the app's own page.** Public tests run in a hidden iframe on a separate site, whose Content Security Policy blocks every connection to anywhere else. Hidden tests run on the team's server, each in its own container without a network. Every run starts fresh, so one program can't see or change the next.
- **Hidden tests stay hidden.** No response to a student contains a hidden test's input or expected output, and expected outputs never go to the runner, the sandbox or the AI.
- **The AI only suggests.** The professor confirms every score, and grades are calculated from the confirmed scores, never stored.
- **One app, one database, one module per area.** Each module owns its tables, and every shape that crosses a module or the network comes from `packages/contracts`.

The full design is in [`docs/architecture.md`](docs/architecture.md) and the six [architecture decision records](docs/adr/README.md). What to do when something on the live site breaks is in [`docs/runbook.md`](docs/runbook.md).

## Roadmap

Part 1 is the basic platform, and everyone built it together up to M3. On 16 December we split into a frontend and a backend team, which finished Part 1 and built Part 2: the server sandbox, AI drafts of rubrics and tests, more reliable grading, and tasks in SQL and JavaScript. Gate 1, one whole exam on the live site with the real AI, passed on 30 December. Everything is handed in at M6, on 5 January. Each bar below is an activity of the project plan.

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
    M4 Server side of Part 1                :milestone, m4, 2026-12-23, 0d
    A25 Gate 1                              :a25, 2026-12-28, 2026-12-30
    M5 Gate 1 (passed)                      :milestone, m5, 2026-12-30, 0d

    section Part 2
    A31 Server sandbox                      :a31, 2026-12-16, 2027-01-03
    A32 AI help with exam setup             :a32, 2026-12-16, 2027-01-03
    A33 More reliable grading               :a33, 2026-12-16, 2027-01-03
    A34 Gate 2 and hand-in                  :a34, 2027-01-04, 2027-01-05
    M6 Gate 2 and hand-in                   :milestone, m6, 2027-01-05, 0d

    section Days off
    Everyone                                :off, 2026-12-31, 2027-01-01
```

What each milestone needs is in [`docs/scope.md`](docs/scope.md). Who built what:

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
<summary><b>M4 Server side of Part 1</b>, by 2026-12-23: A24</summary>

| Who       | Tasks                                                                                                                                                                                                                                        |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| lukaazman | The finished design of every screen, with help from tzuntar; the shared parts, sign-in, the home pages, the exam list, the exam editor, the exam overview with the students, the exam page, the review screen and the results in that design |
| butarca   | Reviewing, fixing and merging the screens; the Gate 1 script against the deployment; trial grading (`grading.trial`); finishing an exam early                                                                                                |
| timursic2 | The setup for Workers AI; the AI quality test and its report; measuring the heaviest requests on the deployed Worker                                                                                                                         |
| bjaksic84 | Accepting and rejecting late work; uploading a class list; the AI drafts of a rubric and tests; repeated grading with its warning; the API side of the sandbox                                                                               |
| EloRSL    | Approving the design and the contracts; switching the deployment to Workers AI                                                                                                                                                               |

</details>

<details>
<summary><b>M5 Gate 1</b>, by 2026-12-30: A24, A25, A31, A32, A33</summary>

| Who       | Tasks                                                                                                                                                     |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| lukaazman | The screens of trial grading, the AI drafts, the class statistics and removing a single criterion                                                         |
| butarca   | Reviewing, fixing and merging the screens; the review queue by student; fixes in the exam editor and the exam page; the trial run of the Gate 1 script    |
| timursic2 | The server sandbox, and running it on the team's server                                                                                                   |
| bjaksic84 | Four grading jobs a minute; the reset of the demo data; removing a single criterion; finding identical solutions; showing students what is already graded |
| tzuntar   | A prompt with which the AI gives a valid answer more often                                                                                                |
| EloRSL    | A review of the whole app; SQL and JavaScript tasks; the Gate 1 run                                                                                       |

</details>

<details>
<summary><b>M6 Gate 2 and hand-in</b>, by 2027-01-05: A24, A33, A34</summary>

| Who                     | Tasks                                                                          |
| ----------------------- | ------------------------------------------------------------------------------ |
| lukaazman, then butarca | The last screens of Part 2                                                     |
| timursic2               | Resetting the demo data on the live site                                       |
| EloRSL                  | Gate 2 on 4 January, the user guide and the final report                       |
| Everyone                | The team test on 2 January, the fixes it needs, then the presentation and demo |

</details>

## Team

| GitHub                                     | Team       | Area                                                                                        | Role file                                   |
| ------------------------------------------ | ---------- | ------------------------------------------------------------------------------------------- | ------------------------------------------- |
| [lukaazman](https://github.com/lukaazman)  | Frontend   | The design and the code of every screen, with what it needs from the server                 | [`frontend.md`](docs/roles/frontend.md)     |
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

| File                                                    | Answers                                                                                                                                       |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| [`scope.md`](docs/scope.md)                             | what both parts include and exclude, the milestones, what is left until the hand-in, and Gate 2                                               |
| [`architecture.md`](docs/architecture.md)               | the parts, the stack, decisions D1 to D28, the limits, the environments and the deployment, the security and capacity rules, failure handling |
| [`adr/`](docs/adr/README.md)                            | the six architecture decisions and the rules that follow from them                                                                            |
| [`data-model.md`](docs/data-model.md)                   | every table, column, constraint and owner                                                                                                     |
| [`types.md`](docs/types.md)                             | every shared type: exam content, API bodies and responses, errors, jobs, notices, runner, AI                                                  |
| [`api.md`](docs/api.md)                                 | all 39 endpoints: access, body, response, errors and rules                                                                                    |
| [`internal-interfaces.md`](docs/internal-interfaces.md) | the functions modules call on each other, the cron, the browser code and the runner protocol                                                  |
| [`flows.md`](docs/flows.md)                             | the exam lifecycle and every main flow, step by step                                                                                          |
| [`ai-quality.md`](docs/ai-quality.md)                   | how well the AI grades, what it costs, and why we use this model                                                                              |
| [`runbook.md`](docs/runbook.md)                         | what to do when something on the live site doesn't work, and how to reset the demo                                                            |
| [`gate1.md`](docs/gate1.md)                             | the Gate 1 script with its expected results                                                                                                   |
| [`demo-data.md`](docs/demo-data.md)                     | the demo accounts, exams and submissions                                                                                                      |
| [`glossary.md`](docs/glossary.md)                       | what each term means                                                                                                                          |
| [`conventions.md`](docs/conventions.md)                 | the team, who decides, the rules, the repository layout, the commands, the definition of done, pull requests and merging                      |
| [`review.md`](docs/review.md)                           | who reviews, fixes and merges a pull request, and the checklist                                                                               |
| [`roles/`](docs/roles/)                                 | what each team owns, what it still has to do and what it must not do                                                                          |
| [`log/`](docs/log/)                                     | what the code adds to the other docs, by module                                                                                               |
| [`DESIGN.md`](apps/web/src/DESIGN.md)                   | how every screen looks, with the link to the design in Figma                                                                                  |
| [`apps/sandbox/README.md`](apps/sandbox/README.md)      | how to build, test and run the server sandbox                                                                                                 |

## License

MIT, see [`LICENSE`](LICENSE).
