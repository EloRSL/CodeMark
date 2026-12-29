# ADR-004: Runner contract and the output comparison rule

**Status:** Accepted · **Owner:** timursic2 · **Affects:** bjaksic84, butarca

## Decision

**Runner contract.** `run(code, inputs, timeLimitMs, language)` runs the code once per input, with the input on standard input, and returns one `RunResult` per input (`types.md`). In Part 1 the runner site implements the contract: a static site on Cloudflare Pages, a different site from the app, embedded as a hidden iframe, with Pyodide in a Web Worker. In Part 2 a server sandbox on a server of the team implements the same contract for the hidden-test check (S44, SEC-14). The runner site stays: it runs the public tests, and the hidden tests while the sandbox is off, doesn't answer or can't run the task's language.

**Languages (S55, S56).** A task without a language is Python. SQL runs inside Python's own SQLite, so the browser and the sandbox need no database server. JavaScript runs in the browser's own engine, each input in a new Web Worker without Pyodide, and in the sandbox with Node (S56). Each runner starts a language with a small program of ours and passes the student's code as a separate value, never as a part of that program's text. The sandbox names the languages it can run every time it asks for work (`api.md` #36), and the server gives it only those: an old sandbox costs no student points.

**Isolation.** The runner site treats student code as if it were arbitrary JavaScript:

- the runner site is a different site from the app (the runner site on `pages.dev`, the app on `workers.dev`), so the browser sends none of the app's cookies to it;
- every runner request (one submission) gets a new Web Worker with a fresh interpreter, replaced again after a timeout;
- the runner site's CSP allows connections only to itself.

**Comparison rule.** Expected and actual output are equal after: (1) line endings become `\n`, (2) spaces and tabs at the end of each line are removed, (3) empty lines at the end are removed. Everything else counts, including inner spaces and letter case. Numbers are compared as text. There is one implementation, `outputsMatch` in `packages/core/src/compare.ts`, and both the browser and the Worker use it.

**Versions and trust.** Hidden tests run only in the professor's browser or, from S44 on, in the server sandbox, after the exam closes, against the final version. The runner gets only the inputs, and the Worker compares the outputs. A test passes when the program finishes with exit code 0, doesn't time out, and its output matches (`testPassed`). Each result stores the version it ran against.

## Rules

- **ADR4-1.** All student code runs through a `Runner` (G13). The protocol is in `internal-interfaces.md` section 6.
- **ADR4-2.** `RunnerRequest` has no field for expected outputs, and MUST NOT get one (SEC-2).
- **ADR4-3.** Nothing a program does may affect the next runner request (SEC-8). Pyodide's Python-level restrictions are not a security boundary; the separate site, the fresh Web Worker and the CSP are.
- **ADR4-4.** The shared cases in `packages/core/src/compare.cases.json` run in CI against `outputsMatch` in both the browser test setup and the Worker test setup. Every bug found becomes a new case. `languages.cases.json` next to it does the same for the languages: every runner gives the same answer to each case.
- **ADR4-5.** `hidden_results` stores the version. The review screen marks submissions without a check result.

## Do not build

- A separate comparison for each side (rejected: the two drift apart on trailing newlines and Windows line endings).
- All comparisons on the server, public tests included (rejected: a server call for every click on the free tier).
- Running hidden tests in students' browsers (rejected: students would see hidden inputs).
- Blocking things at the Python level as the security boundary (rejected: it can be bypassed).

## Consequences

- The Part 2 sandbox can take over the hidden-test check once it passes the same cases.
- Tasks must state their output format exactly. An SQL task must also say how to sort the rows, because their order counts.
- A published task keeps its language: submitted answers would run as another one (`api.md` #17).
- A fresh interpreter adds about 1.8 seconds per submission (timursic2's median in M1, pull request #20).
- A tolerance for decimal outputs and tasks with several correct outputs come after Part 2.

## Action items

| Item | Who | By |
| --- | --- | --- |
| Runner site, protocol, CSP; prove Pyodide loads under the CSP and student code has no network | timursic2 | M1 |
| Security review of the runner | Rok | M1 |
| Shared cases in `compare.cases.json`: line endings, trailing spaces, trailing empty lines, empty output, non-English characters; a crash and a timeout in the `testPassed` tests | timursic2, tzuntar | M1 |
| CI runs both sides against the cases | EloRSL | M1 |
| Test that one program can't change the next one's result | tzuntar | M3 |
| Store each result with its version; `checked` flag for review | lukaazman | M2 |
| Part 2: the server sandbox passes the same cases before it takes over | timursic2 | M6 |
