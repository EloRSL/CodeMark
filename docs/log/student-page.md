
# Role log: student exam page, editor, runner, server sandbox and demo data

What this code adds to the docs, and where it differs from them. Read it before you use anything from this module. Add the entries of any pull request that changes this code. Rules and format: `conventions.md` G20 and section 11.

## Added

### The server sandbox runs SQL and JavaScript (S55, S56)
- Where: `apps/sandbox/src/languages.ts`, `bootstrap.ts`, `apps/sandbox/Containerfile`.
- What: `commandFor` gives the container's command for each language, with the student's code as an argument: Python for Python and SQL, Node for JavaScript. When the sandbox starts, `workingLanguages` runs a small program in each language and names only those that work, so an image without Node still checks Python and SQL. `SANDBOX_IMAGE` is the digest of the image built from the `Containerfile`. `SANDBOX_TEST_PYTHON` runs the Python and SQL tests without a container, `SANDBOX_TEST_IMAGE` runs all of them in one.
- `PODMAN_MS` (`runner.ts`): a program gets half a second more than its time limit, because the clock also counts how long Podman takes to report its end. Without it, a program that needed almost its whole limit sometimes timed out.
- Where it allows more than the browser runner: JavaScript can recurse deeper and `import()` Node's modules, and SQL has the functions of a newer SQLite (`concat`, `string_agg`). Such a program already fails the student's public tests in the browser, but its hidden tests pass here and fail in the professor's browser. Blocking them needs a parser and an SQLite of our own, which isn't worth it.
- Added: 2026-12-27.

### JavaScript in the runner (S56)
- Where: `JS_PROGRAM` in `packages/core/src/languages.ts`, `apps/runner/src/jsWorker.ts`; `createOutputBuffer` moved to `outputBuffer.ts`.
- What: `main.ts` starts `jsWorker.ts` for JavaScript, a new one for every input, and `worker.ts` for the others. The runner site's CSP has `'unsafe-eval'` for it (SEC-7); an escape test in `e2e/runner.spec.ts` tries to get out.
- Added: 2026-12-27.

### SQL in the runner and the editor (S55)
- Where: `SQL_PROGRAM` and `languages.cases.json` in `packages/core/src/`, `apps/runner/src/worker.ts`, `CodeEditor`'s `language`.
- What: the runner site runs SQL with `SQL_PROGRAM`; a new case goes into `languages.cases.json`, which runs in `e2e/runner.spec.ts`. In `CodeEditor.tsx` a language needs an entry in `languages`, or it doesn't compile.
- Added: 2026-12-27.

### Server sandbox (S44, timursic2)

- Where: `apps/sandbox/`.
- What: a TypeScript service running on Node.js and rootless Podman, using a digest-pinned CPython 3.14.2 slim image. It executes hidden tests in fresh containers and connects to the sandbox API.
- Why: S44, SEC-14 and the implementation approved in issue #174.
- Added: 2026-12-27.

### Sandbox resource limits and isolation

- Where: `packages/contracts/src/limits.ts`, `apps/sandbox/src/container.ts`, `runner.ts`, `bootstrap.ts`.
- What: 256 MiB memory, one CPU, 32 processes and threads, a 16 MiB temporary filesystem, bounded output, an independent container watchdog and execution deadline enforcement. Python source is transferred in bounded Base64 arguments.
- Why: bounded and isolated execution of untrusted code, including source at the maximum allowed size.
- Added: 2026-12-27.

### Sandbox polling and failure handling

- Where: `apps/sandbox/src/api.ts`, `batch.ts`, `poll.ts`, `main.ts`, `lifecycle.ts`, `startup.ts`.
- What: authenticated polling, sequential batch execution, omission of infrastructure failures, retry of pending results, dropping a batch that `sandbox.submit` refuses (400, 404 or 409), and process termination on other permanent API failures and container cleanup failures. Startup verifies rootless Podman and required cgroup controllers and removes stale labelled containers.
- Added: 2026-12-27.

### The editor indents as the code does, and a tab saves only its own code
- Where: `apps/web/src/lib/editor/CodeEditor.tsx`, `useCodeAutosave.ts`.
- What: `indentUnit` is the indentation of the code's first block, else four spaces in Python and two in JavaScript; CodeMirror's fixed two broke pasted and uploaded code. `useCodeAutosave` takes only the code typed in this tab, and saves each change once, so an idle tab doesn't put older code back.
- Added: 2026-12-24.

### `demoResetSql(r)` and `seed/generate-reset.ts` (bjaksic84)
- Where: `apps/api/seed/demoReset.ts`, with `DEMO_EXAM_CLOSES_AT`; `generate-reset.ts` writes `seed/demo-reset.sql` (git-ignored).
- What: the demo reset of `demo-data.md` (issue #183): a guard that stops the reset while a job of a demo submission runs, 14 `DELETE` statements for the exams of the demo professor, then `demoSeedSql(r)`, then the Demo exam's closing time. It replaces "a one-time initialization" in the entry of pull request #98. A new table with an `exam_id`, `submission_id` or `score_record_id` column fails `test/demoReset.test.ts` until it is in the list; one that finds its exam another way (as `jobs` does through its payload) needs its own line there and a row in that test's `used`.
- Added: 2026-12-22, pull request #190.

### Test results in the finish overview
- Where: `apps/web/src/modules/student/FinishExam.tsx`, `StudentExamPage.tsx`, `PublicTests.tsx` (`onTested`, `TestRun`).
- What: a task with public tests shows the result of its last run, or that it wasn't checked: no run, a change of code or task since, or a reload. Nothing stores the result (#194).
- Added: 2026-12-22.

### Finishing early, late decisions and `.txt` upload
- Where: `FinishExam.tsx`, `ReceiptDetails.tsx`, `useLateDecisions.ts` and `CodeFileDrop.tsx` in `apps/web/src/modules/student/`.
- What: The finish overview and the finished page (S53); the receipt, also with a late decision, which is read from the student's notices with `since=0` (S31); upload or drop of a `.txt` file (S13).
- Added: 2026-12-22.

### `PYTHON_COLOURS`
- Where: `apps/web/src/lib/editor/pythonColours.ts`.
- What: the editor's syntax colours (`DESIGN.md` section 2), for code shown outside `CodeEditor`, such as the sign-in demo.
- Added: 2026-12-20, pull request #172.

### The example box of the instructions
- Where: `apps/web/src/modules/exams/Instructions.tsx`, used by the student page and the preview.
- What: a line of a task's instructions that starts with "Primer:" or "Example:" is shown as the grey box of A3, the rest of the line in the code font and not as Markdown; the backticks of inline code are dropped. A line inside a code block stays in it (#194).
- Added: 2026-12-23.

### Full demo seed
- Where: `packages/core/src/demo/`, exported through `@codemark/core/demo`, and `apps/api/seed/sql.ts`.
- What: Shared demo exams, tasks, submissions and hidden-test results for the seed and Gate 1; the separate export keeps hidden demo fixtures out of the web bundle.
- Added: 2026-12-10, pull request #98.

### Student exam refresh
- Where: `StudentExamPage.tsx` and `ExamPage.tsx`.
- What: The student page reloads exam details when the polled state or version differs. Temporary connection failures preserve edited code. Recovery triggers identity revalidation, with task panels and receipt queries scoped by user ID. New submissions are disabled until recovery and identity verification complete.
- Added: 2026-12-10, pull request #96.

### Student exam page
- Where: `apps/web/src/modules/student/StudentExamPage.tsx` and `StudentTaskPanel.tsx`.
- What: `StudentExamPage` receives `ExamForStudent` from `ExamPage`.
- Added: 2026-12-05, pull request #71.

### `@types/node` in `e2e`
- Where: `e2e/package.json` (dev dependency, G16), with `"types": ["node"]` in `e2e/tsconfig.json`.
- What: Node's types for the e2e tests.
- Added: 2026-11-28, pull request #20.

## Changed

### Native sandbox process exit codes

- Docs: `internal-interfaces.md` section 6, `types.md`, `api.md` #36.
- Code: `apps/sandbox/src/runner.ts` and `runner.cases.ts`.
- What: the sandbox preserves native exit codes and bounded output before a crash. Each remaining input runs in a fresh container.
- Why: native OS exit codes differ from the browser runner's synthetic crash result. Rok approved keeping the native behaviour on 2026-12-27.
- Added: 2026-12-27.

### Gate 1 step 10
- Docs: gate1.md, step 10.
- Code: The test also verifies late submission confirmation and receipt.
- Why: Regression coverage for the late submission warning (S17, S18).
- Added: 2026-12-14, pull request #95.

### Hidden-test check progress
- Docs: internal-interfaces.md, section 5.
- Code: HiddenTestCheck hides the progress counter when total is 0.
- Why: Avoid showing "0 of 0" when there is nothing to check (#114).
- Added: 2026-12-14, pull request #119.

### Demo seed initialization

- Docs: architecture.md, section 5; demo-data.md.
- Code: The demo seed preserves existing users by ID. Unexpected email conflicts and conflicts in other tables still fail.
- Why: The deployment already contains the four demo accounts. The full seed remains a one-time initialization.
- Added: 2026-12-15, pull request #98.
