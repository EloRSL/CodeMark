# Role log: submissions

What the submissions code adds to the docs, and where it differs from them. Read it before you use anything from this module. Add the entries of any pull request that changes this code. Rules and format: `conventions.md` G20 and section 11.

## Added

### Submissions go out by language (S55)
- Where: `nextSandbox` in `sandbox.ts`, `itemsOf` in `recheck-next.ts`.
- What: the sandbox gets only submissions in the languages it names, Python when it names none. Once those are checked, the exam leaves the queue, and the professor's browser checks the rest. An item has `language` only when it isn't Python.
- Added: 2026-12-27.

### `submissions.list` says who checked the hidden tests (S44)
- Where: `SubmissionListResponse.checkedBy`, `list.ts`, and `HiddenTestsCard` in `SubmissionLists.tsx` on the overview of a closed exam.
- Why: the design has the card (A2, "Skriti testi"); no response said who ran the check. A new contract field, so Rok approves it.
- Added: 2026-12-24.

### `SubmissionLists` and `SubmissionCounts` (S31)
- Where: `apps/web/src/modules/submissions/SubmissionLists.tsx`.
- What: the live list from `submissions.list`, with who finished and the late submissions to accept or reject through `submissions.lateDecision`. Polled every `LIMITS.pollIntervalMs` until the exam closes (`closed`); after that it loads with the page and when the tab is shown again, because each read grows with the exam (CAP-8).
- Added: 2026-12-23.

### `queueClosedExam(db, now)` (bjaksic84)
- Where: `apps/api/src/modules/submissions/sandbox.ts`, exported from the module's `index.ts`; `scheduled.ts` and `test.runJobs` pass it to `exams.closeDueExams`.
- What: the `also` of `internal-interfaces.md` section 4: for each exam the run closes, `sandboxQueueQuery` with the condition `closed_at = now`, so only the run that closed it queues it for the server sandbox (S44).
- Added: 2026-12-20, pull request #170.

### `runHiddenTestCheck`'s `sandbox` (bjaksic84)
- Where: `apps/web/src/modules/submissions/runHiddenTestCheck.ts`; `HiddenTestCheck` shows it as one line of text.
- What: `onProgress(done, total, sandbox)` gets `recheck.next`'s `sandbox`. While it is true, the check runs nothing and asks again after `LIMITS.pollIntervalMs` (`api.md` #24 rule 5), so the S44 screen can show which runner checks.
- Added: 2026-12-21, pull request #170.

### `HiddenTestCheck` (timursic2)

- Where: `apps/web/src/modules/submissions/HiddenTestCheck.tsx`.
- What: accepts `examId` and optional `onDone`, checks hidden tests in sequential batches, reports progress, recovers from runner crashes and truncates output to the stored UTF-8 byte limit.
- Added: 2026-12-08, pull request #81.

### `expectNoHiddenData(json: unknown, exam: ExamContent): void` (tzuntar)
- Where: `packages/core/src/hiddenData.ts`, exported from `@codemark/core`, so API tests and the Gate 1 script (GT-2) both use it; it throws an `Error`, so it works in Vitest and Playwright. Call it once per version a student could have seen.
- What: checks every string and key of `json` for a hidden test's input or expected output, after the comparison rule's normalisation. Raw response text that is JSON is parsed first, so escaped newlines and characters are found; other text is checked as it is.
- Added: 2026-12-05, pull request #47.

### `getCountedSubmissions`, `getSubmission`, `getCheckResult`, `submissionExamId` (bjaksic84)
- Where: `apps/api/src/modules/submissions/queries.ts`, exported with `CountedSubmission` and `SubmissionRecord` from the module's `index.ts`. `app.ts` wires `submissionExamId` as the `submission` scope resolver.
- What: as `internal-interfaces.md` section 3 says. Of two submissions by one student for one task that arrive in the same millisecond, the later insert counts, the order `submissions.mine` uses. `getCountedSubmissions` returns the oldest `arrivedAt` first and throws when the exam's current version has no row, also for a practice exam, instead of counting nothing (G21). `getCheckResult` throws when a stored result breaks `CheckResult` (DM-2).
- Added: 2026-12-02, pull request #48.

## Changed

### Decided late submissions don't stay on the professor's list
- Docs: the design (A2, S31) lists accepted and rejected late submissions with who decided.
- Code: the list shows the waiting ones, and a decision made on the page stays there until the tab or the page is left; no name of who decided.
- Why: `submissions.list` returns only the waiting late submissions (`api.md` #22).
- Added: 2026-12-23.

### `roles/submissions.md`, `expectNoHiddenData` (tzuntar)
- Docs: fails when a hidden test's input or expected output appears anywhere in the JSON.
- Code: only as a whole word or number; numbers, booleans, whole UUIDs, SHA-256 hashes and ISO times aren't checked; a string equal to a public test's text passes, and hidden text equal to a public one or empty isn't looked for.
- Why: short hidden outputs like `9` or `36` appear by chance in IDs, times and other numbers (`09:36:00`), so "anywhere" fails clean responses.
- Added: 2026-12-05, pull request #47.
