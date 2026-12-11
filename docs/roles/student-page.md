# timursic2: Student exam page, code runner and hidden-test check

**Goal:** give students a calm, reliable place to write and submit code, give the team one trustworthy runner, and check every counted submission against the hidden tests.

**Read first:** `conventions.md`, `glossary.md`, `data-model.md` (submissions), `types.md` (`runner.ts`, `examContent.ts`, `api/exams.ts`, `api/submissions.ts`, `api/platform.ts`), `api.md` (#13, #20, #21, #24, #25), `internal-interfaces.md` (section 2 `compare.ts`; section 3 submissions; section 5; section 6), `flows.md` (sections 3, 4, 5, 7, 10), `demo-data.md`, ADR-004, ADR-002, `architecture.md` SEC-6 to SEC-9.

**AI agents:** if you work with an AI agent, it MUST read `AGENTS.md` in the repository root before it starts any task (`conventions.md` section 10).

## You own

| Kind | What |
| --- | --- |
| Runner site | `apps/runner/` (runner page, Web Worker, pinned Pyodide files, `_headers`) |
| Core | `packages/core/src/compare.ts`, `compare.cases.json` (with tzuntar) |
| Demo data | `packages/core/src/demo/` and `apps/api/seed/` (since 2026-12-09; EloRSL built the demo users) |
| Web | `apps/web/src/lib/runner/`, `apps/web/src/lib/editor/`, `apps/web/src/modules/student/` (exam page, countdown, submit flow, banner, practice); `HiddenTestCheck` in `apps/web/src/modules/submissions/` |
| API | `recheck.next` (#24) in `apps/api/src/modules/submissions/`. bjaksic84 owns that module, its tables and its web folder, so bjaksic84 or butarca approves your pull requests there, `HiddenTestCheck` included (G18) |
| Endpoints | #24 |

## You provide

| What | To | By |
| --- | --- | --- |
| `createFakeRunner`, `Runner` usage | you (`HiddenTestCheck`) | M1 |
| `outputsMatch`, `testPassed`, the shared cases | you, lukaazman (`recheck.submit`), tzuntar (the shared cases) | M1 |
| The real runner (`createIframeRunner`, `useRunner`) | you, tzuntar (the ADR-004 isolation test) | M1 |
| `CodeEditor` | butarca, bjaksic84 | M1 |
| `useCountdown` | you | M2 |
| `recheck.next` | you (`HiddenTestCheck`) | M2 |
| `HiddenTestCheck` | bjaksic84 (review screen) | M3 |
| The full demo seed | everyone | M3 |

## You use

| What | From | Until it exists |
| --- | --- | --- |
| `exams.get` (student view) | butarca | a fixture from `packages/core/src/demo/` |
| `submissions.create`, `submissions.mine` | tzuntar | a stand-in that returns a fake receipt |
| `useExamStatus` | EloRSL | a fixed status |
| `getCountedSubmissions` | bjaksic84 | demo data rows from the seed |
| `getFinalVersion` | butarca | M1 |
| `recheck.submit` | lukaazman | M2 |

## Tasks in order

### M1, by 2026-11-29

1. Runner site on Cloudflare Pages, with the protocol in `internal-interfaces.md` section 6, Pyodide at one pinned version served from the runner site, and the CSP from SEC-7.
2. Prove with Playwright: Pyodide loads under the CSP; `urllib` and `fetch` from student code fail; a program that changes globals, builtins or files doesn't affect the next request; standard input works; a `while True: pass` stops at the time limit.
3. Measure the start-up time of a fresh interpreter and tell Rok (ADR-004 estimate: 1 to 2 s).
4. `compare.ts`, and the shared comparison cases with tzuntar (the list in ADR-004).
5. `createIframeRunner`, `createFakeRunner`, `useRunner`, `CodeEditor` (Python mode, line numbers, auto indentation, autocomplete on or off, read-only mode with highlighted lines).

### M2, by 2026-12-06

6. Exam page skeleton: the tasks with instructions, tips and rubric (Markdown, SEC-9), the editor, a Submit button, the countdown from `useExamStatus` and `serverOffsetMs`, and the line "Don't write your name in your code" (the AI must never see names).
7. `recheck.next` (S22): only inputs go out, never an expected output.

### M3, by 2026-12-15 (Core)

8. `HiddenTestCheck` (S22, S32) with the fake runner, then the real one, for bjaksic84's review screen.
9. **Run public tests** with per-test results and the note that they don't decide the grade (S15).
10. Submit flow: confirmation, `retryKey`, resend on network error, "Submitted at HH:MM", receipt with ID and SHA-256 (S16).
11. The unsubmitted-changes warning, and the "time is up" warning before a late submit (S17).
12. The view for the Scheduled state; reload when the state changes; the task-change banner from `task_changed` notices (S24, student side).

13. From EloRSL (2026-12-09): the full demo seed per `demo-data.md`, generated from `packages/core/src/demo/` (S40). EloRSL applies it to the deployment (D23).
### M4, by 2026-12-18

14. `.txt` upload and drag and drop with the replace confirmation (S13).
15. Autosave to `localStorage` every 5 seconds, key `exam:{examId}:task:{taskId}` (S14).
16. Practice exam page: no countdown, never late (S11).

## Tests you write

- The shared comparison cases (Vitest, browser setup).
- Runner (Playwright): standard input, time limit, crash, exit codes, no network, no state between requests, wrong origin ignored, non-English output.
- Exam page (Playwright): run public tests, submit with retry, countdown with a server offset, banner after a new version.
- `recheck.next`: no expected output in its response.
- `HiddenTestCheck` (Vitest, with a runner whose `run()` rejects with `RunnerNoReplyError`): the submission runs again one input per request, an input that gets no answer again gets the crash result, after two such inputs the rest get it without running, and the batch is submitted. Any other rejection stops without submitting.

## MUST NOT

- Run or `eval` student code anywhere but the runner site (G13).
- Load Pyodide from a CDN, or relax `connect-src` (SEC-7).
- Use `"*"` as a `postMessage` target origin (SEC-6).
- Decide in the browser whether a submission is stored as late. The server decides; the browser only warns.
- Send any expected output to the runner, or a hidden test's expected output to any browser except the professor's exam editor and review screen (SEC-1, SEC-2).
- Run hidden tests anywhere except the professor's browser in Part 1.

## Done when

A student can work through the demo exam, run the public tests and submit without help, the runner passes the shared cases and the isolation tests, and every counted submission gets checked.
