# Role log: review, results and accounts

What the review, results and accounts code adds to the docs (the `accounts` entries up to 2026-12-09 are in `foundation.md`, and some entries about `submissions` up to 2026-12-16 are here), and where it differs from them. Read it before you use anything from this module. Add the entries of any pull request that changes this code. Rules and format: `conventions.md` G20 and section 11.

## Added

### A warning when the AI and the tests contradict (S33)
- Where: `contradicts` in `apps/web/src/modules/review/SubmissionReviewPage.tsx`.
- What: when fewer than half of the hidden tests pass and the AI's open suggestions are more than half of their points, the page asks the professor to check them before confirming. The rounds of S46 can't show this, because each reads the same code.
- Added: 2026-12-30.

### `identical` and `identicalTo` in `review.queue` (S49)
- Where: `reviewQueue` in `apps/api/src/modules/review/queue.ts`; `getCountedSubmissions` returns `sha256` for it.
- What: how many other students' counted submissions of the same task have the same code, and the first `LIMITS.identicalShown` of them. It compares the stored hashes, so a changed space or name hides a copy. Empty code, and unchanged starter code from any version of the exam (`getStarterCodes` in `exams`), aren't flagged.
- Why: only the queue has them, because it reads the whole exam anyway; `review.submission` must not (CAP-8).
- Added: 2026-12-26.

### `useReviewQueue` and `storeInQueue` (`ReviewQueueList.tsx`)
- Where: `apps/web/src/modules/review/ReviewQueueList.tsx`; the header, the list and an open submission use them.
- What: one page of `review.queue` with the exam's graded counts. After a save, `storeInQueue` puts the new score into the loaded pages, because each read of the queue reads the whole exam (3,229 rows with 50 students and 3 tasks); only a page that was being read while the score was sent, or whose last read failed, is read again, and all of them after the saved submission itself couldn't be read again. The queue is read again when the last item of a page is done, and while the AI grades: after each grading that ended since the last minute, or in an exam with more than 300 submissions every five minutes and after the last one (`showSuggestions` in `ReviewPage.tsx`).
- Added: 2026-12-24.

### `grading` in `review.myResults` (S47)
- Where: `gradingStatus` in `apps/api/src/modules/review/release.ts`.
- What: while the exam is closed, the student's counted submissions, each with `graded`, and never any points. A submission is graded when the professor has confirmed every criterion of its task; neither the AI's suggestions nor removing the task make it graded. A criterion removed on its own without bonus (S50) needs no score. A late submission is listed once the professor accepts it.
- Added: 2026-12-26.

### `review.statistics` and the class statistics screen
- What: `GET /api/exams/{examId}/statistics` (`review/statistics.ts`, `ExamStatistics` in the contracts) and `StatisticsPage.tsx` at `/exams/:examId/statistics`, opened from the header of a closed exam.
- Shared with release: `neededCriteria` and `isConfirmed` in `review/release.ts` say when a submission needs no more confirming.
- Why: the design has the screen (A2-statistika). It is S54 in `scope.md`.
- Added: 2026-12-24.

### `ClassListForm({ examId })` (S3)
- Where: `apps/web/src/modules/accounts/ClassListForm.tsx`, on the exam's Settings tab.
- What: uploads a `.txt` file with one enrolment number per line, or removes the list after a question. A wrong or empty file sends nothing. `exams.classList` has no read, so the form can't show the stored list.
- Added: 2026-12-23.

### The results page's task view
- Where: `apps/web/src/modules/review/ResultsPage.tsx`.
- What: `/exams/:examId/results/:taskId` shows one task: its points, the graded code and the criteria, from the same `review.myResults`. A task with no submission has no link to it.
- Added: 2026-12-22.

### `LanguageSwitch({ segmented? })`
- Where: `apps/web/src/modules/accounts/LanguageSwitch.tsx`.
- What: `segmented` gives the switch the sign-in page's look: both languages in a box, the chosen one on white ("SL" and "EN" on a phone).
- Added: 2026-12-20, pull request #172.

### `SignInDemo`: the editor demo on the sign-in page
- Where: `apps/web/src/modules/accounts/SignInDemo.tsx`.
- What: it loops from 1024 px up. With reduced motion, or when `navigator.webdriver` is set (e2e), it shows only its last frame (`DESIGN.md` section 8). It has `translate="no"`: text React changes on a timer must not be rewritten by a browser's translator.
- Added: 2026-12-20, pull request #172.

### Sign-out reload
- Where: `apps/web/src/components/ui/app-header.tsx`, in `AppFrame`.
- What: Successful sign-out or sign-out from an already expired session loads `/sign-in` as a new page, without `returnTo` (#157), stopping pending submission retries from the previous session (#122).
- Added: 2026-12-17, pull request #149.

### OAuth request timeouts
- Where: `apps/api/src/modules/accounts/oauth.ts`.
- What: Google and GitHub token exchanges and GitHub profile requests have a `LIMITS.requestMs` time limit. A timeout redirects to the existing sign-in error page.
- Added: 2026-12-17, pull request #149.

### `keepOneUserAcrossTabs(client, reload)`: one user in every tab
- Where: `apps/web/src/lib/me.ts`, started once in `App` (`apps/web/src/App.tsx`).
- What: when a tab's user changes (sign-in, sign-out, or a first load with another user), every other open tab of the browser asks `me.get` again and reloads if the session now belongs to someone else, or if it gets no answer (the reloaded page then shows the error), so nothing cached or typed for the old user stays on screen. A screen needs to do nothing for this.
- Added: 2026-12-15, pull request #124.

### The results page's route
- Where: `apps/web/src/modules/review/ResultsPage.tsx`, routed in `apps/web/src/App.tsx`. The student's exam page links to it once the exam is released.
- What: `/exams/:examId/results` shows the caller's `review.myResults`. It loads them again on each notice, and when the status poll says released but they were read before the release.
- Added: 2026-12-07, pull request #80.

### The review screen's routes
- Where: `apps/web/src/modules/review/ReviewPage.tsx`, `ReviewQueueList.tsx` and `SubmissionReviewPage.tsx`, routed in `apps/web/src/App.tsx`. The professor's exam page and exam list link to the first one once the exam is closed.
- What: `ReviewLayout` is one screen (Figma A4): the queue by student on the left, and on the right the hidden-test check, the AI status and the open submission. `/exams/:examId/review` has no submission open, `/exams/:examId/review/:submissionId` has one. Release and the grades CSV are in the header. A link to a submission that passes `{ queue: string[] }` (the queue page's submission IDs) as its location state makes the green button step to the next one.
- Added: 2026-12-07, pull request #79; changed 2026-12-22.

### `MembersPage` at `/exams/:examId/students`
- Where: `apps/web/src/modules/accounts/MembersPage.tsx`, routed in `apps/web/src/App.tsx`. The professor's exam page links to it from publishing on, with a Students button (text `accounts.members.open`) that asks and saves like Back.
- What: the exam's students from `submissions.list`, in its order (enrolment number), each with a form that corrects the number through `members.update` and shows its error next to that field.
- Added: 2026-12-11, pull request #100.

### `StudentHomePage({ me })`
- Where: `apps/web/src/modules/accounts/StudentHomePage.tsx`; `HomePage` in `App.tsx` shows it at `/` to a student.
- What: the join form, then the student's exams from `exams.list`. The form asks for the enrolment number only while `me.enrolmentNo` is null, and opens `/exams/:examId` after `exams.join`. Gate 1 step 5 joins through it.
- Added: 2026-12-10, pull request #94.

### The access tests and `NOT_BUILT`
- Where: `apps/api/src/modules/accounts/access.test.ts`.
- What: every endpoint of the registry answers 401 signed out, 404 to a non-member (a student and a professor), and 403 to the other role, also to a professor who is a student of the exam. The endpoints in `NOT_BUILT` must still answer 501. The pull request that builds one removes it from `NOT_BUILT` (bjaksic84 approves, G18), and its cases then run. `API_MD_ACCESS` in the same file is a copy of api.md's access column, so a pull request that changes an endpoint's access or scope in api.md changes it there too.
- Added: 2026-12-10, pull request #93.

### `review.release`: the `RELEASE_NOT_READY` counts
- Where: `apps/api/src/modules/review/release.ts`.
- What: every case of the error has the counts: a practice exam has no counted submissions, so both are 0, and an exam that isn't closed yet has the counts so far. The `results_released` notice goes out with `notifyOnceQuery`, so a second release at the same time adds none.
- Added: 2026-12-02, pull request #49.

### `review.queue` and `review.submission`: cursor, order and history names
- Where: `apps/api/src/modules/review/queue.ts`.
- What: a `cursor` that isn't base64url JSON of `{ t, e, s }` answers `400 BAD_REQUEST`, like a query that fails its schema (API-6). In the queue order, a student without an enrolment number comes first, as SQLite sorts null. A history row without an actor is `Tests` for the "runs" criterion and `AI` for the others.
- Added: 2026-12-02, pull request #49.

## Changed

### A new suggestion keeps a Confirm button (`SubmissionReviewPage.tsx`)
- Docs: none; scores are saved without a Confirm button (see below).
- Code: a record with `newSuggestion` shows one, which calls `review.confirm` with the current points.
- Why: keeping the points changes no field, so nothing would save, and the submission would stay "Needs review".
- Added: 2026-12-23.

### Scores are saved without a Confirm button
- Docs: `flows.md` has the professor confirm each suggestion.
- Code: changing a criterion's points or comment confirms it (`review.confirm`) when the professor leaves the criterion; the green button under the submission confirms every other suggestion (`review.confirmAll`) and stays at a criterion that still has no points. There is no button per criterion. Leaving the screen with points that weren't stored asks first, and the green button does nothing while a row has points it can't store.
- Why: Figma A4 says changes are saved automatically (lukaazman chose this, 2026-12-22).
- Added: 2026-12-22.

### `flows.md` section 3, step 1: the enrolment number
- Docs: the join form asks for the number only while the account has none.
- Code: when `exams.join` answers `ENROLMENT_NOT_LISTED` or `ENROLMENT_TAKEN`, `StudentHomePage.tsx` shows the field again with the account's number.
- Why: a student whose number was wrong couldn't join at all; #133 asks for the correction.
- Added: 2026-12-22.

### `api.md` #30 and #31: `409 CONFLICT` when a score changed meanwhile
- Docs: the errors of `review.confirm` and `review.confirmAll` list `409 CONFLICT` only for an exam that isn't closed or released, and #31 confirms every suggested record.
- Code: when a record changed between the endpoint's read and its write (a new suggestion, a confirm in another tab: any column a suggestion or a confirm writes), nothing is written and the answer is `409 CONFLICT` "The score changed while it was being confirmed; reload it". A release meanwhile isn't such a change; the record is then released.
- Why: otherwise the write undoes the other one, or confirms a suggestion the professor never saw. Rok asked for it in pull request #49.
- Added: 2026-12-06, pull request #49.
