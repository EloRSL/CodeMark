# tzuntar: Submitting and the SEC-1 check

**Goal:** every submission is stored safely, students never receive hidden test data, and the AI quality test runs against the real AI.

**Read first:** `conventions.md`, `glossary.md`, `data-model.md` (submissions), `types.md` (`api/submissions.ts`, `runner.ts`), `api.md` (#13, #20, #21), `internal-interfaces.md` (section 2 `compare.ts` and `hash.ts`; section 3 submissions; section 6), `flows.md` (section 6), ADR-004, ADR-002, ADR-006 (the quality test), `architecture.md` sections 4 and 6.

**AI agents:** if you work with an AI agent, it MUST read `AGENTS.md` in the repository root before it starts any task (`conventions.md` section 10).

## You own

| Kind | What |
| --- | --- |
| Core | `packages/core/src/hash.ts`; `compare.cases.json` (with timursic2) |
| API | #20 and #21 in `apps/api/src/modules/submissions/`. bjaksic84 owns the module and its tables, so bjaksic84 or butarca approves your pull requests there (G18) |
| Endpoints | #20, #21 |
| Cloudflare | second administrator of the Cloudflare account (D23) |

## You provide

| What | To | By |
| --- | --- | --- |
| `submissions.create`, `submissions.mine` | timursic2 | M2 |
| A shared test helper `expectNoHiddenData(json, exam)` that fails when a hidden test's input or expected output appears (public tests' expected outputs are allowed) | everyone (SEC-1 tests), EloRSL (the Gate 1 script, GT-2) | M2, first |
| The CPU time of `recheck.submit` on the deployed Worker | Rok (`recheckBatchSize`) | M3 |
| The quality-test runs against Workers AI (ADR-006) | lukaazman | M3 |

## You use

| What | From | Until it exists |
| --- | --- | --- |
| `stateOf`, `isOnTime` | butarca | M1 |
| The real runner (`useRunner`) | timursic2 | M1 |
| `recheck.submit` on the deployed Worker | lukaazman | M2 |
| The quality-test script and `quality/README.md` | lukaazman | M3 |

## Tasks in order

### M1, by 2026-11-29

1. `submissions` and `hidden_results` tables.
2. `submissions.create` with every rule in `api.md` #20, in that order.
3. Shared comparison cases with timursic2.

### M2, by 2026-12-06

4. `expectNoHiddenData` first, because everyone's SEC-1 tests and the Gate 1 script (GT-2) use it. Then `submissions.mine`, and the SEC-1 tests for `api.md` #13, #20 and #21.

### M3, by 2026-12-15 (Core)

5. Once lukaazman's `recheck.submit` is deployed, measure it on the deployed Worker with a full batch (`LIMITS.recheckBatchSize` submissions, 20 hidden tests each, outputs near `LIMITS.storedOutputBytes`), as in the limits test (`architecture.md` section 4). If it goes over the 10 ms CPU limit, tell Rok, who lowers `recheckBatchSize`.
6. Test that one program can't change the next one's result through the real runner (ADR-004).
7. Run lukaazman's quality-test script against Workers AI with your Cloudflare login, once per candidate model, as ADR-006 says, and give the output to lukaazman.

## Tests you write

- `submissions.create`: the same retry key returns the first receipt (also when sent concurrently), each exam state, version bounds, an unknown task, the limit of 50 submissions per student per task, the late flag at the end of the grace period, a practice exam is never late.
- `expectNoHiddenData`: fails when a hidden test's input or expected output appears anywhere in the JSON, and passes a public test's expected output.

## MUST NOT

- Return anything but the receipt from `submissions.create`.
- Send a hidden test's input or expected output to a student (SEC-1).
- Call Workers AI for anything but the quality-test runs (G14).

## Done when

Every submission is stored safely and answered with only its receipt, students never receive a hidden test's input or expected output, and lukaazman has the Workers AI output of the quality test.
